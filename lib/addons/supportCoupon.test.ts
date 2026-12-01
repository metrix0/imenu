import { createSupportCoupon, getPlusPixExpectedCents, verifySupportCoupon } from "./supportCoupon";
import { getCouponDiscount, getCouponPriceCents } from "./promoQr";

const now = Date.parse("2026-12-01T12:00:00Z");
const restaurant = "10000000-0000-4000-8000-000000000001";
const other = "10000000-0000-4000-8000-000000000002";
const previous = process.env.CRON_SECRET;
beforeEach(() => { process.env.CRON_SECRET = "unit-test-signing-secret"; });
afterEach(() => { if (previous === undefined) delete process.env.CRON_SECRET; else process.env.CRON_SECRET = previous; });

test("default discount, restaurant binding and expiry", () => {
    const coupon = createSupportCoupon(restaurant, 50, now);
    expect(getCouponDiscount(coupon)).toBe(50);
    expect(getCouponPriceCents(coupon)).toBe(2500);
    expect(verifySupportCoupon(coupon, restaurant, now)).toBe(true);
    expect(verifySupportCoupon(coupon, other, now)).toBe(false);
    expect(verifySupportCoupon(coupon.replace("SUPPORT-50-", "SUPPORT-80-"), restaurant, now)).toBe(false);
    expect(verifySupportCoupon(coupon, restaurant, now + 30 * 86400000)).toBe(false);
    expect(getPlusPixExpectedCents("ia-plus:addon:" + coupon + ":cycle", restaurant)).toBe(2500);
    expect(getPlusPixExpectedCents("ia-plus:addon:" + coupon + ":cycle", other)).toBeNaN();
});

test("other discounts and legacy reconciliation", () => {
    const coupon = createSupportCoupon(restaurant, 20, now);
    expect(getCouponPriceCents(coupon)).toBe(3999);
    expect(getPlusPixExpectedCents("ia-plus:addon:" + coupon + ":cycle", restaurant)).toBe(3999);
    expect(getPlusPixExpectedCents("ia-plus:addon:PROMOQR:cycle", restaurant)).toBe(2500);
    expect(getPlusPixExpectedCents("ia-plus:addon:cycle", restaurant)).toBe(4999);
    expect(() => createSupportCoupon(restaurant, 100, now)).toThrow();
});
