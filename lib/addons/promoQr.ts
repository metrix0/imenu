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
export function parseSupportCoupon(coupon?: string | null) {
    const match = /^SUPPORT-([1-9][0-9]?)-(\d{10})-([A-F0-9]{64})$/.exec(coupon || "");
    if (!match || Number(match[1]) > 98) return null;
    return { discount: Number(match[1]), expiresAt: Number(match[2]) * 1000, issuedAt: (Number(match[2]) - SUPPORT_COUPON_VALID_SECONDS) * 1000, signature: match[3] };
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
