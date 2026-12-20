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
jest.mock("@/lib/database/sql", () => ({ query: jest.fn(), withAdvisoryLock: (_key: string, callback: () => Promise<unknown>) => callback() }));
jest.mock("@/lib/auth/restaurantOwner", () => ({
    requireRestaurantOwner: jest.fn(async () => ({
        user: { email: "owner@example.com", phone: "+5511987654321" },
        restaurant: { name: "Restaurant" },
    })),
    RestaurantOwnerAuthError: class extends Error {},
}));
jest.mock("@/lib/payments/types", () => ({ getCreditCardPaymentDataError: jest.fn() }));
jest.mock("@/lib/payments/mercadoPagoPix", () => ({ createMercadoPagoPixCharge: jest.fn(), getMercadoPagoPixPayment: jest.fn(), isMercadoPagoPixFailureStatus: () => false, MercadoPagoPixApiError: class extends Error {} }));
jest.mock("@/lib/payments/payzu", () => ({ getPayZuPixCharge: jest.fn(), PayZuApiError: class extends Error {} }));
jest.mock("@/lib/qr-table/asaas", () => ({ asaasRequest: jest.fn(), formatAsaasDate: () => new Date(Date.now()).toISOString().slice(0, 10), AsaasApiError: class extends Error {} }));
jest.mock("@/lib/qr-table/payzuBilling", () => ({ QR_TABLE_PRICE_CENTS: 500, savePayZuQrTablePayment: jest.fn(), activatePayZuQrTablePrepaid: jest.fn() }));
jest.mock("@/lib/qr-table/mercadoPagoBilling", () => ({ setMercadoPagoQrTablePending: jest.fn(), saveMercadoPagoQrTablePayment: jest.fn(), activateMercadoPagoQrTablePrepaid: jest.fn() }));
const addonId = "10000000-0000-4000-8000-000000000001";
const initial = { id: addonId, price_cents: 4999, status: "pending", payment_provider: null, payzu_payment_method: null };
const send = (body = {}) => POST(new Request("https://example.com/api/qr-table/checkout", { method: "POST", body: JSON.stringify({ restaurantId: "restaurant", paymentMethod: "pix", ...body }) }));
beforeEach(() => {
    jest.clearAllMocks();
    (asaasRequest as jest.Mock).mockReset();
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

// Card validation and every provider request are mocked in this suite.
const card = {
    number: "", holderName: "Mock Owner", expiry: "12/30", ccv: "",
    cpfCnpj: "", email: "owner@example.com", postalCode: "",
    addressNumber: "1", mobilePhone: "",
};
const payCard = (coupon?: string, extra = {}) => iaPlusCheckout(new Request("https://example.com/api/ia-plus/checkout", {
    method: "POST", headers: { "x-forwarded-for": "192.0.2.1" },
    body: JSON.stringify({ restaurantId: "restaurant", paymentMethod: "credit_card", card, coupon, ...extra }),
}));

async function expectDiscountedCard(coupon: string) {
    (query as jest.Mock).mockResolvedValueOnce({ rows: [{ eligible: true }] });
    const reference = addonId + ":coupon:" + coupon;
    const today = new Date(Date.now()).toISOString().slice(0, 10);
    const first = { id: "pay-1", subscription: "sub-1", customer: "cus-1", billingType: "CREDIT_CARD",
        status: "PENDING", value: 49.99, dueDate: today, externalReference: reference };
    const discounted = { ...first, value: 25, externalReference: reference + ":" + today };
    const request = asaasRequest as jest.Mock;
    request.mockResolvedValueOnce({ data: [] })
        .mockResolvedValueOnce({ data: [{ id: "cus-1" }] })
        .mockResolvedValueOnce({ data: [] })
        .mockResolvedValueOnce({ id: "sub-1", customer: "cus-1", billingType: "CREDIT_CARD", cycle: "MONTHLY",
            status: "ACTIVE", value: 49.99, externalReference: reference })
        .mockResolvedValueOnce({ data: [first] }).mockResolvedValueOnce(discounted)
        .mockResolvedValueOnce({ creditCardToken: "mock-token" }).mockResolvedValueOnce({})
        .mockResolvedValueOnce(discounted).mockResolvedValueOnce({ ...discounted, status: "CONFIRMED" });
    const response = await payCard(coupon);
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ recurring: true, transactionId: "sub-1" });
    expect(request.mock.calls[3][0]).toBe("/subscriptions");
    expect(JSON.parse(request.mock.calls[3][1].body)).toMatchObject({ value: 49.99, externalReference: reference });
    expect(JSON.parse(request.mock.calls[3][1].body)).not.toHaveProperty("creditCard");
    expect(request.mock.calls[5][0]).toBe("/payments/pay-1");
    expect(JSON.parse(request.mock.calls[5][1].body)).toMatchObject({ value: 25 });
    expect(request.mock.calls[9][0]).toBe("/payments/pay-1/payWithCreditCard");
    expect(JSON.parse(request.mock.calls[6][1].body)).toMatchObject({ creditCardHolderInfo: { phone: "11987654321" } });
    expect(request).toHaveBeenCalledTimes(10);
    expect(createMercadoPagoPixCharge).not.toHaveBeenCalled();
}

it("applies PROMOQR to the first card invoice only during the campaign", async () => {
    jest.spyOn(Date, "now").mockReturnValue(Date.parse("2026-11-01T12:00:00-03:00"));
    await expectDiscountedCard("PROMOQR");
});

it("rejects expired PROMOQR and coupon renewals on card", async () => {
    jest.spyOn(Date, "now").mockReturnValue(Date.parse("2026-11-28T12:00:00-03:00"));
    expect((await payCard("PROMOQR")).status).toBe(400);
    jest.spyOn(Date, "now").mockReturnValue(Date.parse("2026-11-01T12:00:00-03:00"));
    expect((await payCard("PROMOQR", { renew: true })).status).toBe(400);
    expect(asaasRequest).not.toHaveBeenCalled();
});

it("keeps regular card checkout at full price without coupon tokenization", async () => {
    const request = asaasRequest as jest.Mock;
    request.mockResolvedValueOnce({ data: [] })
        .mockResolvedValueOnce({ data: [{ id: "cus-1" }] })
        .mockResolvedValueOnce({ id: "regular-sub", status: "ACTIVE" });
    const response = await payCard();
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ recurring: true, transactionId: "regular-sub" });
    expect(request).toHaveBeenCalledTimes(3);
    expect(request.mock.calls[2][0]).toBe("/subscriptions");
    expect(JSON.parse(request.mock.calls[2][1].body)).toMatchObject({ value: 49.99, externalReference: addonId, creditCard: { number: card.number } });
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

    it("rejects another restaurant, tampering and expiry on Pix and card", async () => {
        const coupon = createSupportCoupon("restaurant", 50, now);
        expect((await pay(coupon, { restaurantId: "other" })).status).toBe(400);
        expect((await pay(coupon.replace(/^SD50/, "SD80"))).status).toBe(400);
        expect((await pay(createSupportCoupon("restaurant", 50, now - 30 * 86400000))).status).toBe(400);
        expect((await payCard(coupon, { restaurantId: "other" })).status).toBe(400);
        expect((await payCard(coupon.replace(/^SD50/, "SD80"))).status).toBe(400);
        expect((await payCard(createSupportCoupon("restaurant", 50, now - 30 * 86400000))).status).toBe(400);
        expect((await payCard(coupon, { renew: true })).status).toBe(400);
        expect(asaasRequest).not.toHaveBeenCalled();
        expect(createMercadoPagoPixCharge).not.toHaveBeenCalled();
    });

    it("applies the signed support coupon to the first card invoice only", async () => {
        await expectDiscountedCard(createSupportCoupon("restaurant", 50, now));
    });

    it("rejects an already redeemed support coupon on card", async () => {
        (query as jest.Mock).mockResolvedValueOnce({ rows: [{ eligible: false }] });
        expect((await payCard(createSupportCoupon("restaurant", 50, now))).status).toBe(403);
        expect(asaasRequest).not.toHaveBeenCalled();
    });

    it("rejects an already redeemed coupon or active Plus", async () => {
        (query as jest.Mock).mockResolvedValueOnce({ rows: [{ eligible: false }] });
        expect((await pay(createSupportCoupon("restaurant", 50, now))).status).toBe(403);
        expect(createMercadoPagoPixCharge).not.toHaveBeenCalled();
    });
});
