import { createSupportCoupon } from "@/lib/addons/supportCoupon";
import { hasIMenuPlusAccess } from "@/lib/addons/access";
import { POST } from "./route";
import { POST as iaPlusCheckout } from "@/app/api/ia-plus/checkout/route";
import { query } from "@/lib/database/sql";
import { createMercadoPagoPixCharge, getMercadoPagoPixPayment } from "@/lib/payments/mercadoPagoPix";
import { getPayZuPixCharge } from "@/lib/payments/payzu";
import { asaasRequest } from "@/lib/qr-table/asaas";
import { setMercadoPagoQrTablePending } from "@/lib/qr-table/mercadoPagoBilling";

jest.mock("@/lib/addons/access", () => ({ hasIMenuPlusAccess: jest.fn() }));
jest.mock("@/lib/database/sql", () => ({ query: jest.fn() }));
jest.mock("@/lib/auth/restaurantOwner", () => ({
    requireRestaurantOwner: jest.fn(async () => ({
        user: { email: "owner@example.com" },
        restaurant: { name: "Restaurant" },
    })),
    RestaurantOwnerAuthError: class extends Error {},
}));
jest.mock("@/lib/payments/types", () => ({ getCreditCardPaymentDataError: jest.fn() }));
jest.mock("@/lib/payments/mercadoPagoPix", () => ({ createMercadoPagoPixCharge: jest.fn(), getMercadoPagoPixPayment: jest.fn(), isMercadoPagoPixFailureStatus: () => false, MercadoPagoPixApiError: class extends Error {} }));
jest.mock("@/lib/payments/payzu", () => ({ getPayZuPixCharge: jest.fn(), PayZuApiError: class extends Error {} }));
jest.mock("@/lib/qr-table/asaas", () => ({ asaasRequest: jest.fn(), AsaasApiError: class extends Error {} }));
jest.mock("@/lib/qr-table/payzuBilling", () => ({ QR_TABLE_PRICE_CENTS: 500, savePayZuQrTablePayment: jest.fn(), activatePayZuQrTablePrepaid: jest.fn() }));
jest.mock("@/lib/qr-table/mercadoPagoBilling", () => ({ setMercadoPagoQrTablePending: jest.fn(), saveMercadoPagoQrTablePayment: jest.fn(), activateMercadoPagoQrTablePrepaid: jest.fn() }));
const addonId = "10000000-0000-4000-8000-000000000001";
const initial = { id: addonId, status: "pending", payment_provider: null, payzu_payment_method: null };
const send = (body = {}) => POST(new Request("https://example.com/api/qr-table/checkout", { method: "POST", body: JSON.stringify({ restaurantId: "restaurant", paymentMethod: "pix", ...body }) }));
beforeEach(() => {
    jest.clearAllMocks();
    (hasIMenuPlusAccess as jest.Mock).mockResolvedValue(false);
    (query as jest.Mock).mockResolvedValue({ rows: [initial] });
    (createMercadoPagoPixCharge as jest.Mock).mockImplementation(async input => ({ id: "123", status: "pending", amount: 5, paymentMethodId: "pix", externalReference: input.externalReference, qrCodeText: "pix-payload", qrCodeBase64: "image" }));
});

it.each([false,true])("QR checkout always rejects new payment, renew=%s", async (renew) => {
    const response = await send({ renew });
    expect(response.status).toBe(410);
    expect((await response.json()).error).toContain("gratuito");
    expect(createMercadoPagoPixCharge).not.toHaveBeenCalled();
    expect(asaasRequest).not.toHaveBeenCalled();
});

it("iMenu Plus checkout uses its server price and an isolated addon/payment reference", async () => {
    (createMercadoPagoPixCharge as jest.Mock).mockImplementation(async input => ({ id: "plus-payment", status: "pending", amount: input.amount, paymentMethodId: "pix", externalReference: input.externalReference, qrCodeText: "pix-plus" }));
    const response = await iaPlusCheckout(new Request("https://example.com/api/ia-plus/checkout", { method: "POST", body: JSON.stringify({ restaurantId: "restaurant", paymentMethod: "pix", priceCents: 500, productKey: "qr_code_mesa" }) }));
    expect(response.status).toBe(200);
    expect((query as jest.Mock).mock.calls[0][1]).toEqual(["restaurant", 4999, "mesas", "ia_plus"]);
    expect(createMercadoPagoPixCharge).toHaveBeenCalledWith(expect.objectContaining({ amount: 49.99, externalReference: expect.stringMatching(/^ia-plus:/) }));
});

afterEach(() => {
    jest.restoreAllMocks();
});

it("applies PROMOQR to a first-month Pix charge without checking QR purchase history", async () => {
    jest.spyOn(Date, "now").mockReturnValue(Date.parse("2026-10-30T12:00:00-03:00"));
    (query as jest.Mock).mockResolvedValueOnce({ rows: [{ eligible: true }] });
    (createMercadoPagoPixCharge as jest.Mock).mockImplementation(async input => ({
        id: "promo-payment", status: "pending", amount: input.amount,
        paymentMethodId: "pix", externalReference: input.externalReference,
        qrCodeText: "promo-pix"
    }));

    const response = await iaPlusCheckout(new Request("https://example.com/api/ia-plus/checkout", {
        method: "POST",
        body: JSON.stringify({ restaurantId: "restaurant", paymentMethod: "pix", coupon: "PROMOQR" }),
    }));

    expect(response.status).toBe(200);
    expect((query as jest.Mock).mock.calls[0][0]).not.toMatch(/qr_code_mesa|legacy_payment/);
    expect((query as jest.Mock).mock.calls[0][1]).toEqual(["restaurant", 2500]);
    expect(createMercadoPagoPixCharge).toHaveBeenCalledWith(
        expect.objectContaining({ amount: 25, externalReference: expect.stringContaining(":PROMOQR:") })
    );
});

it("allows PROMOQR before October 29 without a start-date gate", async () => {
    jest.spyOn(Date, "now").mockReturnValue(Date.parse("2026-10-27T12:00:00-03:00"));
    (query as jest.Mock).mockResolvedValueOnce({ rows: [{ eligible: true }] });
    (createMercadoPagoPixCharge as jest.Mock).mockImplementation(async input => ({
        id: "promo-early", status: "pending", amount: input.amount,
        paymentMethodId: "pix", externalReference: input.externalReference, qrCodeText: "pix"
    }));
    const response = await iaPlusCheckout(new Request("https://example.com/api/ia-plus/checkout", {
        method: "POST",
        body: JSON.stringify({ restaurantId: "restaurant", paymentMethod: "pix", coupon: "PROMOQR" }),
    }));
    expect(response.status).toBe(200);
    expect(createMercadoPagoPixCharge).toHaveBeenCalledWith(
        expect.objectContaining({ amount: 25 })
    );
});

it("rejects PROMOQR after November 27", async () => {
    jest.spyOn(Date, "now").mockReturnValue(Date.parse("2026-11-28T00:00:00-03:00"));
    const response = await iaPlusCheckout(new Request("https://example.com/api/ia-plus/checkout", {
        method: "POST",
        body: JSON.stringify({ restaurantId: "restaurant", paymentMethod: "pix", coupon: "PROMOQR" }),
    }));
    expect(response.status).toBe(400);
    expect(createMercadoPagoPixCharge).not.toHaveBeenCalled();
});

it("rejects PROMOQR when Plus is active or the coupon was already redeemed", async () => {
    jest.spyOn(Date, "now").mockReturnValue(Date.parse("2026-11-01T12:00:00-03:00"));
    (query as jest.Mock).mockResolvedValueOnce({ rows: [{ eligible: false }] });
    const response = await iaPlusCheckout(new Request("https://example.com/api/ia-plus/checkout", {
        method: "POST",
        body: JSON.stringify({ restaurantId: "restaurant", paymentMethod: "pix", coupon: "PROMOQR" }),
    }));
    expect(response.status).toBe(403);
    expect(createMercadoPagoPixCharge).not.toHaveBeenCalled();
});

it("never uses PROMOQR for a recurring credit-card subscription", async () => {
    jest.spyOn(Date, "now").mockReturnValue(Date.parse("2026-11-01T12:00:00-03:00"));
    const response = await iaPlusCheckout(new Request("https://example.com/api/ia-plus/checkout", {
        method: "POST",
        body: JSON.stringify({ restaurantId: "restaurant", paymentMethod: "credit_card", card: {}, coupon: "PROMOQR" }),
    }));
    expect(response.status).toBe(400);
    expect(asaasRequest).not.toHaveBeenCalled();
});

describe("restaurant-bound support coupons", () => {
    const originalSecret = process.env.SUPABASE_SERVICE_ROLE_KEY;
    const now = Date.parse("2026-12-01T12:00:00Z");
    beforeEach(() => {
        process.env.SUPABASE_SERVICE_ROLE_KEY = "support-test-secret";
        jest.spyOn(Date, "now").mockReturnValue(now);
        (createMercadoPagoPixCharge as jest.Mock).mockImplementation(async input => ({
            id: "support-pix", status: "pending", amount: input.amount, paymentMethodId: "pix",
            externalReference: input.externalReference, qrCodeText: "pix",
        }));
    });
    afterEach(() => {
        if (originalSecret === undefined) delete process.env.SUPABASE_SERVICE_ROLE_KEY;
        else process.env.SUPABASE_SERVICE_ROLE_KEY = originalSecret;
    });
    const pay = (coupon: string, extra = {}) => iaPlusCheckout(new Request("https://example.com/api/ia-plus/checkout", {
        method: "POST",
        body: JSON.stringify({ restaurantId: "restaurant", paymentMethod: "pix", coupon, ...extra }),
    }));

    it("uses the signed discount, existing payment history, and isolated reference", async () => {
        const coupon = createSupportCoupon("restaurant", 20, now);
        (query as jest.Mock).mockResolvedValueOnce({ rows: [{ eligible: true }] });
        const result = await pay(coupon);
        expect(result.status).toBe(200);
        expect((query as jest.Mock).mock.calls[0][1]).toEqual(["restaurant", 3999, new Date(now).toISOString()]);
        expect(createMercadoPagoPixCharge).toHaveBeenCalledWith(expect.objectContaining({
            amount: 39.99, externalReference: expect.stringContaining(":" + coupon + ":"), idempotencyKey: expect.stringMatching(/^[0-9a-f]{64}$/),
        }));
    });

    it("rejects another restaurant, tampering, expiry and recurring card", async () => {
        const coupon = createSupportCoupon("restaurant", 50, now);
        expect((await pay(coupon, { restaurantId: "other" })).status).toBe(400);
        expect((await pay(coupon.replace(/^SD50/, "SD80"))).status).toBe(400);
        expect((await pay(createSupportCoupon("restaurant", 50, now - 30 * 86400000))).status).toBe(400);
        expect((await pay(coupon, { paymentMethod: "credit_card", card: {} })).status).toBe(400);
        expect(createMercadoPagoPixCharge).not.toHaveBeenCalled();
    });

    it("rejects an already redeemed coupon or active Plus", async () => {
        (query as jest.Mock).mockResolvedValueOnce({ rows: [{ eligible: false }] });
        expect((await pay(createSupportCoupon("restaurant", 50, now))).status).toBe(403);
        expect(createMercadoPagoPixCharge).not.toHaveBeenCalled();
    });
});
