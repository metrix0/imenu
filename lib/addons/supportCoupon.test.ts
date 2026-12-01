import { createHmac } from "node:crypto";
import { createSupportCoupon, getPlusPixExpectedCents, verifySupportCoupon } from "./supportCoupon";
import { getCouponDiscount, getCouponPriceCents, parseSupportCoupon } from "./promoQr";

const now = Date.parse("2026-12-01T12:00:00Z");
const restaurant = "10000000-0000-4000-8000-000000000001";
const other = "10000000-0000-4000-8000-000000000002";
const previous = process.env.SUPABASE_SERVICE_ROLE_KEY;
const previousCron = process.env.CRON_SECRET;
beforeEach(() => { process.env.SUPABASE_SERVICE_ROLE_KEY = "unit-test-signing-secret"; process.env.CRON_SECRET = "preview-cron"; });
afterEach(() => {
    if (previous === undefined) delete process.env.SUPABASE_SERVICE_ROLE_KEY; else process.env.SUPABASE_SERVICE_ROLE_KEY = previous;
    if (previousCron === undefined) delete process.env.CRON_SECRET; else process.env.CRON_SECRET = previousCron;
});

test("default discount, restaurant binding and expiry", () => {
    const coupon = createSupportCoupon(restaurant, 50, now);
    expect(coupon).toHaveLength(35);
    expect(parseSupportCoupon(coupon)?.issuedAt).toBe(now);
    expect(parseSupportCoupon(coupon)?.expiresAt).toBe(now + 7 * 86400000);
    expect(getCouponDiscount(coupon)).toBe(50);
    expect(getCouponPriceCents(coupon)).toBe(2500);
    expect(verifySupportCoupon(coupon, restaurant, now)).toBe(true);
    expect(verifySupportCoupon(coupon, other, now)).toBe(false);
    expect(verifySupportCoupon(coupon.replace(/^SD50/, "SD80"), restaurant, now)).toBe(false);
    expect(verifySupportCoupon(coupon, restaurant, now + 7 * 86400000 - 1)).toBe(true);
    expect(verifySupportCoupon(coupon, restaurant, now + 7 * 86400000)).toBe(false);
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

test("compact coupons remain valid with a different environment's cron secret", () => {
    const coupon = createSupportCoupon(restaurant, 50, now);
    process.env.CRON_SECRET = "production-cron";
    expect(verifySupportCoupon(coupon, restaurant, now)).toBe(true);
    process.env.SUPABASE_SERVICE_ROLE_KEY = "different-project-key";
    expect(verifySupportCoupon(coupon, restaurant, now)).toBe(false);
});

test("old coupons and linked payments remain verifiable with their original cron secret", () => {
    const expiry = Math.floor(now / 1000) + 2592000;
    const sig = createHmac("sha256", process.env.CRON_SECRET!)
        .update(`imenu-plus-support-v1:${restaurant}:50:${expiry}`).digest("hex").toUpperCase();
    const coupon = `SUPPORT-50-${expiry}-${sig}`;
    expect(verifySupportCoupon(coupon, restaurant, now)).toBe(true);
    expect(getPlusPixExpectedCents("ia-plus:addon:" + coupon + ":cycle", restaurant)).toBe(2500);
});

test("custom validity is signed and legacy compact coupons retain their original issuance date", () => {
    const coupon = createSupportCoupon(restaurant, 50, now, 14);
    expect(parseSupportCoupon(coupon)?.issuedAt).toBe(now);
    expect(parseSupportCoupon(coupon)?.expiresAt).toBe(now + 14 * 86400000);
    expect(verifySupportCoupon(coupon.slice(0, 10) + "7" + coupon.slice(11), restaurant, now)).toBe(false);
    expect(() => createSupportCoupon(restaurant, 50, now, 0)).toThrow();
    expect(() => createSupportCoupon(restaurant, 50, now, 31)).toThrow();
    const expiry = Math.floor(now / 1000) + 30 * 86400;
    const sig = createHmac("sha256", process.env.SUPABASE_SERVICE_ROLE_KEY!)
        .update(`imenu-plus-support-v2:${restaurant}:50:${expiry}`).digest("hex").slice(0, 24).toUpperCase();
    const old = `SC50${expiry.toString(36).toUpperCase()}${sig}`;
    expect(parseSupportCoupon(old)?.issuedAt).toBe(now);
    expect(verifySupportCoupon(old, restaurant, now + 8 * 86400000)).toBe(true);
    expect(getPlusPixExpectedCents("ia-plus:addon:" + old + ":cycle", restaurant)).toBe(2500);
});
