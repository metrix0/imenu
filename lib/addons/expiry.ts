export type ManualRenewalKind = "pix" | "card";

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
              AND UPPER(COALESCE(payment.billing_type, '')) = 'CREDIT_CARD'
              AND (
                  payment.paid_at IS NOT NULL
                  OR UPPER(COALESCE(payment.status, '')) IN
                      ('CONFIRMED', 'RECEIVED', 'RECEIVED_IN_CASH')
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

export function getRenewalDays(periodEndsAt: string | null | undefined, now: Date): number | null {
    if (!periodEndsAt) return null;
    const end = new Date(periodEndsAt);
    if (!Number.isFinite(end.getTime()) || end <= now) return null;

    const days = (Date.parse(saoPauloDate.format(end)) - Date.parse(saoPauloDate.format(now))) / 86_400_000;
    return days >= 0 && days <= 3 ? days : null;
}
