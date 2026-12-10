import { getCouponPriceCents, isSupportCoupon, isPromoQrDate, PROMO_QR_CODE } from "./promoQr";
import { verifySupportCoupon } from "./supportCoupon";
import { asaasRequest, formatAsaasDate } from "@/lib/qr-table/asaas";
import type { QrTableAddon } from "@/lib/qr-table/types";

type Payment = {
    id?: string; subscription?: string; customer?: string; billingType?: string;
    value?: number; status?: string; dueDate?: string; externalReference?: string;
};
type Subscription = {
    id?: string; customer?: string; value?: number; status?: string;
    billingType?: string; cycle?: string; externalReference?: string;
};
type CardDetails = { creditCard: object; creditCardHolderInfo: object; remoteIp: string };
const TIMEOUT = 65_000;

export const couponSubscriptionReference = (addonId: string, coupon: string) => `${addonId}:coupon:${coupon}`;
export const isCouponSubscriptionReference = (reference?: string | null) => Boolean(reference?.includes(":coupon:"));

// Only the individually marked first invoice can have a reduced amount.
// Recurring invoices inherit the subscription reference, without the due-date suffix.
export function expectedAsaasPlusCents(addon: Pick<QrTableAddon, "id" | "restaurant_id" | "price_cents" | "asaas_subscription_id">, payment: Payment) {
    const parts = payment.externalReference?.split(":") || [];
    if (parts.length !== 4 || parts[1] !== "coupon") return addon.price_cents;
    const [id, , coupon, date] = parts;
    if (id !== addon.id || !addon.asaas_subscription_id || payment.subscription !== addon.asaas_subscription_id
        || payment.billingType !== "CREDIT_CARD" || date !== payment.dueDate || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return NaN;
    const valid = coupon === PROMO_QR_CODE ? isPromoQrDate(Date.parse(date + "T00:00:00-03:00"))
        : isSupportCoupon(coupon) && verifySupportCoupon(coupon, addon.restaurant_id, Date.now(), true);
    return valid ? getCouponPriceCents(coupon) ?? NaN : NaN;
}

export async function findCouponSubscription(reference: string) {
    const result = await asaasRequest<{ data?: Subscription[] }>(`/subscriptions?externalReference=${encodeURIComponent(reference)}&status=ACTIVE&limit=100`);
    const matches = (result.data || []).filter(s => s.id && s.externalReference === reference);
    if (matches.length > 1) throw new Error("Mais de uma assinatura encontrada. Contate o suporte.");
    return matches[0];
}

export async function startAsaasCouponSubscription(options: {
    addon: QrTableAddon; coupon: string; discountedCents: number; customerId: string;
    name: string; card: CardDetails; saveSubscription: (id: string) => Promise<void>;
    existing?: Subscription;
}) {
    const { addon, coupon, discountedCents, customerId, card } = options;
    const reference = couponSubscriptionReference(addon.id, coupon);
    const today = formatAsaasDate(new Date());
    // Create without card credentials: the recurrence always has the regular price.
    // No card can be charged before the first invoice is discounted.
    const subscription = options.existing || await asaasRequest<Subscription>("/subscriptions", {
        method: "POST", body: JSON.stringify({
            customer: customerId, billingType: "CREDIT_CARD", value: addon.price_cents / 100,
            nextDueDate: today, cycle: "MONTHLY", description: options.name, externalReference: reference,
        }),
    }, TIMEOUT);
    if (!subscription.id || subscription.customer !== customerId || subscription.externalReference !== reference
        || Math.round(Number(subscription.value) * 100) !== addon.price_cents
        || subscription.billingType !== "CREDIT_CARD" || subscription.cycle !== "MONTHLY" || subscription.status !== "ACTIVE") {
        throw new Error("Assinatura Asaas divergente do cupom.");
    }
    const subscriptionId = subscription.id;
    await options.saveSubscription(subscriptionId);
    const result = await asaasRequest<{ data?: Payment[]; hasMore?: boolean }>(`/payments?subscription=${encodeURIComponent(subscriptionId)}&limit=100`);
    const payments = result.data || [];
    // Never discount a renewal or an existing regular subscription.
    const first = payments.find(p => p.dueDate === today);
    if (result.hasMore || payments.length !== 1 || !first?.id || first.subscription !== subscriptionId
        || first.customer !== customerId || first.billingType !== "CREDIT_CARD") {
        throw new Error("A primeira cobrança do cupom ainda não está disponível. Tente novamente ou contate o suporte.");
    }
    const paymentReference = `${reference}:${today}`;
    const paymentPath = `/payments/${encodeURIComponent(first.id)}`;
    const isDiscounted = (p: Payment) => p.id === first.id && p.subscription === subscriptionId
        && p.customer === customerId && p.billingType === "CREDIT_CARD" && p.dueDate === today
        && p.externalReference === paymentReference && Math.round(Number(p.value) * 100) === discountedCents;
    if (isDiscounted(first) && ["CONFIRMED", "RECEIVED", "AWAITING_RISK_ANALYSIS", "AUTHORIZED"].includes(first.status || "")) return subscriptionId;
    if (first.status !== "PENDING" || (first.externalReference !== reference && first.externalReference !== paymentReference)) {
        throw new Error("Cobrança do cupom em processamento ou indisponível.");
    }
    if (!isDiscounted(first)) {
        if (first.externalReference !== reference || Math.round(Number(first.value) * 100) !== addon.price_cents) {
            throw new Error("Valor da primeira cobrança Asaas divergente.");
        }
        const updated = await asaasRequest<Payment>(paymentPath, { method: "PUT", body: JSON.stringify({ value: discountedCents / 100, externalReference: paymentReference }) });
        if (!isDiscounted(updated) || updated.status !== "PENDING") throw new Error("Não foi possível confirmar o desconto da primeira cobrança.");
    } else if (options.existing) {
        // A previously marked invoice may already be processing after an uncertain response.
        // Reuse it without issuing another capture request.
        return subscriptionId;
    }
    const token = await asaasRequest<{ creditCardToken?: string }>("/creditCard/tokenizeCreditCard", {
        method: "POST", body: JSON.stringify({ customer: customerId, ...card }),
    }, TIMEOUT);
    if (!token.creditCardToken) throw new Error("O Asaas não retornou o token do cartão.");
    const tokenCard = { creditCardToken: token.creditCardToken, remoteIp: card.remoteIp };
    // Attach the card to the full-price subscription without making an immediate charge.
    await asaasRequest(`/subscriptions/${encodeURIComponent(subscriptionId)}/creditCard`, {
        method: "PUT", body: JSON.stringify(tokenCard),
    }, TIMEOUT);
    const current = await asaasRequest<Payment>(paymentPath);
    if (!isDiscounted(current)) throw new Error("Cobrança do cupom divergente após vincular o cartão.");
    if (current.status === "PENDING") {
        // Pay the existing invoice by ID, never create a second charge.
        await asaasRequest(`${paymentPath}/payWithCreditCard`, {
            method: "POST", body: JSON.stringify(tokenCard),
        }, TIMEOUT);
    }
    return subscriptionId;
}
