import { expectedAsaasPlusCents, startAsaasCouponSubscription } from "./asaasCoupon";
import { createSupportCoupon } from "./supportCoupon";
import { asaasRequest, formatAsaasDate } from "@/lib/qr-table/asaas";
import type { QrTableAddon } from "@/lib/qr-table/types";

jest.mock("@/lib/qr-table/asaas", () => ({ asaasRequest: jest.fn(), formatAsaasDate: (d: Date) => d.toISOString().slice(0, 10) }));
const addon = { id: "addon-1", restaurant_id: "restaurant-1", price_cents: 4999, asaas_subscription_id: "sub-1" } as QrTableAddon;
const original = process.env.SUPABASE_SERVICE_ROLE_KEY;
beforeEach(() => { jest.clearAllMocks(); process.env.SUPABASE_SERVICE_ROLE_KEY = "test-secret"; });
afterAll(() => { if (original === undefined) delete process.env.SUPABASE_SERVICE_ROLE_KEY; else process.env.SUPABASE_SERVICE_ROLE_KEY = original; });

test("only the signed first invoice is discounted; ordinary cards and renewals remain full price", () => {
    const coupon = createSupportCoupon(addon.restaurant_id, 50);
    const date = formatAsaasDate(new Date());
    const payment = { subscription: "sub-1", billingType: "CREDIT_CARD", dueDate: date, externalReference: `addon-1:coupon:${coupon}:${date}` };
    expect(expectedAsaasPlusCents(addon, payment)).toBe(2500);
    expect(expectedAsaasPlusCents(addon, { ...payment, subscription: "other" })).toBeNaN();
    expect(expectedAsaasPlusCents(addon, { ...payment, billingType: "PIX" })).toBeNaN();
    expect(expectedAsaasPlusCents(addon, { ...payment, dueDate: "2099-01-01" })).toBeNaN();
    expect(expectedAsaasPlusCents({ ...addon, restaurant_id: "other" }, payment)).toBeNaN();
    expect(expectedAsaasPlusCents(addon, { ...payment, externalReference: `addon-1:coupon:${coupon}` })).toBe(4999);
    expect(expectedAsaasPlusCents(addon, { externalReference: "addon-1" })).toBe(4999);
});

test("creates a full-price recurrence, discounts only its first invoice, tokenizes, then captures that invoice", async () => {
    const coupon = createSupportCoupon(addon.restaurant_id, 50);
    const today = formatAsaasDate(new Date());
    const ref = `addon-1:coupon:${coupon}`;
    const payment = { id: "pay-1", subscription: "sub-1", customer: "cus-1", billingType: "CREDIT_CARD", status: "PENDING", value: 49.99, dueDate: today, externalReference: ref };
    const discounted = { ...payment, value: 25, externalReference: ref + ":" + today };
    const request = asaasRequest as jest.Mock;
    request.mockResolvedValueOnce({ id: "sub-1", customer: "cus-1", billingType: "CREDIT_CARD", cycle: "MONTHLY", status: "ACTIVE", value: 49.99, externalReference: ref })
        .mockResolvedValueOnce({ data: [payment] }).mockResolvedValueOnce(discounted)
        .mockResolvedValueOnce({ creditCardToken: "token" }).mockResolvedValueOnce({})
        .mockResolvedValueOnce(discounted).mockResolvedValueOnce({ ...discounted, status: "CONFIRMED" });
    const saveSubscription = jest.fn().mockResolvedValue(undefined);
    expect(await startAsaasCouponSubscription({ addon, coupon, discountedCents: 2500, customerId: "cus-1", name: "Plus", card: { creditCard: {}, creditCardHolderInfo: {}, remoteIp: "192.0.2.1" }, saveSubscription })).toBe("sub-1");
    expect(JSON.parse(request.mock.calls[0][1].body)).toMatchObject({ value: 49.99 });
    expect(JSON.parse(request.mock.calls[0][1].body)).not.toHaveProperty("creditCard");
    expect(saveSubscription).toHaveBeenCalledWith("sub-1");
    expect(request.mock.calls[2][0]).toBe("/payments/pay-1");
    expect(JSON.parse(request.mock.calls[2][1].body)).toMatchObject({ value: 25 });
    expect(request.mock.calls[4][0]).toBe("/subscriptions/sub-1/creditCard");
    expect(request.mock.calls[6][0]).toBe("/payments/pay-1/payWithCreditCard");
    expect(JSON.parse(request.mock.calls[6][1].body)).toMatchObject({ creditCardToken: "token" });
});

test("does not modify or charge a renewal", async () => {
    const coupon = createSupportCoupon(addon.restaurant_id, 50);
    const ref = `addon-1:coupon:${coupon}`;
    const existing = { id: "sub-1", customer: "cus-1", billingType: "CREDIT_CARD", cycle: "MONTHLY", status: "ACTIVE", value: 49.99, externalReference: ref };
    (asaasRequest as jest.Mock).mockResolvedValueOnce({ data: [{ dueDate: "2026-01-01" }, { dueDate: formatAsaasDate(new Date()) }] });
    await expect(startAsaasCouponSubscription({ addon, coupon, discountedCents: 2500, customerId: "cus-1", name: "Plus", existing, card: { creditCard: {}, creditCardHolderInfo: {}, remoteIp: "192.0.2.1" }, saveSubscription: async () => {} })).rejects.toThrow("primeira cobrança");
    expect(asaasRequest).toHaveBeenCalledTimes(1);
});
