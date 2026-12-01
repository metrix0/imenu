import { createHmac, timingSafeEqual } from "node:crypto";
import { IA_PLUS } from "@/lib/addons/products";
import { getCouponPriceCents, isSupportCoupon, parseSupportCoupon, PROMO_QR_CODE, PROMO_QR_PRICE_CENTS, SUPPORT_COUPON_DEFAULT_DAYS, SUPPORT_COUPON_MAX_DAYS } from "@/lib/addons/promoQr";

function signature(restaurantId: string, discount: number, expiry: number, version: number, validityDays: number) {
    // Shared across iMenu environments; CRON_SECRET differs by environment.
    // Domain separation keeps coupon signatures independent of other signatures.
    const secret = version === 1 ? process.env.CRON_SECRET : process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();
    if (!secret) throw new Error("Support coupon signing is not configured");
    const digest = createHmac("sha256", secret)
        .update(`imenu-plus-support-v${version}:${restaurantId.toLowerCase()}:${discount}:${expiry}${version === 3 ? ":" + validityDays : ""}`)
        .digest("hex").toUpperCase();
    return version === 1 ? digest : digest.slice(0, 24);
}

export function createSupportCoupon(restaurantId: string, discount: number, now = Date.now(), validityDays = SUPPORT_COUPON_DEFAULT_DAYS) {
    if (!Number.isInteger(discount) || discount < 1 || discount > 98) throw new Error("Invalid discount");
    if (!Number.isInteger(validityDays) || validityDays < 1 || validityDays > SUPPORT_COUPON_MAX_DAYS) throw new Error("Invalid validity");
    const expiry = Math.floor(now / 1000) + validityDays * 86400;
    return `SD${String(discount).padStart(2, "0")}${expiry.toString(36).toUpperCase().padStart(6, "0")}${validityDays.toString(36).toUpperCase()}${signature(restaurantId, discount, expiry, 3, validityDays)}`;
}

export function verifySupportCoupon(coupon: string, restaurantId: string, now = Date.now(), allowExpired = false) {
    const parsed = parseSupportCoupon(coupon);
    if (!parsed || !restaurantId || (!allowExpired && parsed.expiresAt <= now)) return false;
    const expected = signature(restaurantId, parsed.discount, parsed.expiresAt / 1000, parsed.version, parsed.validityDays);
    return timingSafeEqual(Buffer.from(expected), Buffer.from(parsed.signature));
}

// The linked provider payment can be confirmed after the coupon's redemption deadline.
export function getPlusPixExpectedCents(reference: string | null | undefined, restaurantId: string) {
    const coupon = reference?.split(":")[2];
    if (coupon === PROMO_QR_CODE) return PROMO_QR_PRICE_CENTS;
    if (coupon && isSupportCoupon(coupon)) {
        return verifySupportCoupon(coupon, restaurantId, Date.now(), true) ? getCouponPriceCents(coupon)! : NaN;
    }
    return IA_PLUS.priceCents;
}
