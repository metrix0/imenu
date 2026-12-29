export type ManualRenewalKind = "pix" | "card";
export type RenewalNoticeKind = ManualRenewalKind | "card_renewal";
export const PLUS_RENEWAL_NOTICE_HOURS = 72;

export type PlusRenewalNotice = {
    action: "renew" | "regularize";
    detail: string;
    href: string;
};

// Use the same verified payment eligibility for renewal, billing and reminders.
// Both queries refer to public.restaurant_addons without an alias.
export const manualRenewalEligibilitySql = `(
    (
        (
            payment_provider = 'mercadopago'
            OR (
                payment_provider = 'payzu'
                AND UPPER(COALESCE(payzu_payment_method, '')) = 'PIX'
                AND payzu_recurrence_id IS NULL
            )
        )
        AND status IN ('active', 'canceled', 'past_due')
    )
    OR (
        payment_provider = 'asaas'
        AND status = 'canceled'
        AND asaas_subscription_id IS NOT NULL
        AND EXISTS (
            SELECT 1
            FROM public.restaurant_addon_payments payment
            WHERE payment.addon_id = restaurant_addons.id
              -- A card renewal scheduled during a paid Pix period may be canceled
              -- before the card's first charge. That paid period remains renewable.
              AND UPPER(COALESCE(payment.billing_type, '')) IN ('CREDIT_CARD', 'PIX')
              AND (
                  payment.paid_at IS NOT NULL
                  OR UPPER(COALESCE(payment.status, '')) IN
                      ('CONFIRMED', 'RECEIVED', 'RECEIVED_IN_CASH', 'APPROVED', 'COMPLETED')
              )
        )
    )
)`;

export const manualRenewalKindSql = `CASE WHEN ${manualRenewalEligibilitySql}
    THEN CASE WHEN payment_provider = 'asaas' THEN 'card' ELSE 'pix' END
END`;

const saoPauloDate = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Sao_Paulo", year: "numeric", month: "2-digit", day: "2-digit",
});

export function saoPauloDateKey(date: Date): string {
    return saoPauloDate.format(date);
}

export function getCardRenewalChargeDate(
    periodEndsAt: string | null | undefined,
    previousMethod: ManualRenewalKind,
    now = new Date(),
): string | null {
    if (!periodEndsAt) return null;
    const end = new Date(periodEndsAt);
    if (!Number.isFinite(end.getTime()) || end <= now) return null;

    // Asaas card periods can encode the provider's date-only due date at UTC midnight.
    const chargeDate = previousMethod === "card" && end.toISOString().endsWith("T00:00:00.000Z")
        ? end.toISOString().slice(0, 10)
        : saoPauloDateKey(end);
    return chargeDate > saoPauloDateKey(now) ? chargeDate : null;
}

export function formatRenewalChargeDate(date: string): string {
    return new Intl.DateTimeFormat("pt-BR", {
        timeZone: "UTC", day: "2-digit", month: "2-digit", year: "numeric",
    }).format(new Date(date));
}

export function getRenewalDays(periodEndsAt: string | null | undefined, now: Date): number | null {
    if (!periodEndsAt) return null;
    const end = new Date(periodEndsAt);
    if (!Number.isFinite(end.getTime()) || end <= now) return null;

    const days = (Date.parse(saoPauloDate.format(end)) - Date.parse(saoPauloDate.format(now))) / 86_400_000;
    return days >= 0 && days <= 3 ? days : null;
}

export function getPlusRenewalNotice(
    periodEndsAt: string | null | undefined,
    active: boolean,
    kind: RenewalNoticeKind | null | undefined,
    now: Date,
): PlusRenewalNotice | null {
    if (!kind || !periodEndsAt) return null;

    const renewHref = "/painel/planos?checkout=renew";
    if (active) {
        if (kind === "card_renewal") return null;
        const days = getRenewalDays(periodEndsAt, now);
        if (days === null) return null;
        const detail = days === 0 ? "Vence hoje" : `Vence em ${days} ${days === 1 ? "dia" : "dias"}`;
        return { action: "renew", detail, href: renewHref };
    }

    const elapsed = now.getTime() - Date.parse(periodEndsAt);
    if (!(elapsed >= 0 && elapsed < PLUS_RENEWAL_NOTICE_HOURS * 60 * 60 * 1000)) return null;

    return kind === "card_renewal"
        ? { action: "regularize", detail: "Pagamento pendente", href: "/painel/planos" }
        : { action: "renew", detail: "Plus vencido", href: renewHref };
}
