import { createHmac, timingSafeEqual } from "node:crypto";
import { IA_PLUS } from "@/lib/addons/products";
import { getCouponPriceCents, parseSupportCoupon, PROMO_QR_CODE, PROMO_QR_PRICE_CENTS, SUPPORT_COUPON_VALID_SECONDS } from "@/lib/addons/promoQr";

function signature(restaurantId: string, discount: number, expiry: number) {
    const secret = process.env.CRON_SECRET;
    if (!secret) throw new Error("Support coupon signing is not configured");
    return createHmac("sha256", secret)
        .update(`imenu-plus-support-v1:${restaurantId.toLowerCase()}:${discount}:${expiry}`)
        .digest("hex").toUpperCase();
}

export function createSupportCoupon(restaurantId: string, discount: number, now = Date.now()) {
    if (!Number.isInteger(discount) || discount < 1 || discount > 98) throw new Error("Invalid discount");
    const expiry = Math.floor(now / 1000) + SUPPORT_COUPON_VALID_SECONDS;
    return `SUPPORT-${discount}-${expiry}-${signature(restaurantId, discount, expiry)}`;
}

export function verifySupportCoupon(coupon: string, restaurantId: string, now = Date.now(), allowExpired = false) {
    const parsed = parseSupportCoupon(coupon);
    if (!parsed || !restaurantId || (!allowExpired && parsed.expiresAt <= now)) return false;
    const expected = signature(restaurantId, parsed.discount, parsed.expiresAt / 1000);
    return timingSafeEqual(Buffer.from(expected), Buffer.from(parsed.signature));
}

// The linked provider payment can be confirmed after the coupon's redemption deadline.
export function getPlusPixExpectedCents(reference: string | null | undefined, restaurantId: string) {
    const coupon = reference?.split(":")[2];
    if (coupon === PROMO_QR_CODE) return PROMO_QR_PRICE_CENTS;
    if (coupon?.startsWith("SUPPORT-")) {
        return verifySupportCoupon(coupon, restaurantId, Date.now(), true) ? getCouponPriceCents(coupon)! : NaN;
    }
    return IA_PLUS.priceCents;
}
