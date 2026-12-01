import { IA_PLUS } from "@/lib/addons/products";

export const PROMO_QR_CODE = "PROMOQR";
// São Paulo time: coupon available through November 27, 2026.
const END = Date.parse("2026-11-28T00:00:00-03:00");

export const PROMO_QR_PRICE_CENTS = Math.round(IA_PLUS.priceCents / 2);
export const PROMO_QR_PRICE_LABEL = new Intl.NumberFormat("pt-BR", {
    style: "currency", currency: "BRL",
}).format(PROMO_QR_PRICE_CENTS / 100);

export function isPromoQrDate(now = Date.now()): boolean {
    return now < END;
}

export const SUPPORT_COUPON_VALID_SECONDS = 30 * 86400;

// Shared display helpers. Server checkout separately verifies support coupon signatures.
export function isSupportCoupon(coupon?: string | null): boolean {
    return Boolean(coupon && (coupon.startsWith("SUPPORT-") || coupon.startsWith("SC")));
}

export function parseSupportCoupon(coupon?: string | null) {
    const compact = /^SC(\d{2})([0-9A-Z]{6})([A-F0-9]{24})$/.exec(coupon || "");
    const legacy = /^SUPPORT-([1-9][0-9]?)-(\d{10})-([A-F0-9]{64})$/.exec(coupon || "");
    const match = compact || legacy;
    if (!match) return null;
    const discount = Number(match[1]);
    const expiry = compact ? parseInt(match[2], 36) : Number(match[2]);
    if (discount < 1 || discount > 98 || !Number.isSafeInteger(expiry)) return null;
    return { discount, expiresAt: expiry * 1000, issuedAt: (expiry - SUPPORT_COUPON_VALID_SECONDS) * 1000, signature: match[3], legacy: !compact };
}

export function getCouponDiscount(coupon?: string | null): number | null {
    return coupon === PROMO_QR_CODE ? 50 : parseSupportCoupon(coupon)?.discount ?? null;
}

export function getCouponPriceCents(coupon?: string | null): number | null {
    const discount = getCouponDiscount(coupon);
    return discount === null ? null : Math.round(IA_PLUS.priceCents * (100 - discount) / 100);
}

export function getCouponPriceLabel(coupon?: string | null): string | null {
    const cents = getCouponPriceCents(coupon);
    return cents === null ? null : new Intl.NumberFormat("pt-BR", {
        style: "currency", currency: "BRL",
    }).format(cents / 100);
}
