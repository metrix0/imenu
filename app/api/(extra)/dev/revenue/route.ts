import { NextResponse } from "next/server";
import { authorize } from "@/lib/dev/authorize";
import { query } from "@/lib/database/sql";
import { PLUS_CHURN_EVENTS } from "@/lib/dev/plusChurn";
import { PLUS_FIRST_MONTH_FEEDBACK_MESSAGES } from "@/lib/dev/plusFeedbackBlast";
import { churnBlastJoin } from "@/lib/dev/crm";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const PAGE_SIZE = 10;

// Every confirmed Plus payment, with its sequence within the subscription.
const confirmedPurchases = `
    WITH RECURSIVE paid AS (
        SELECT payment.id::text AS id,
            addon.id AS addon_id,
            addon.restaurant_id::text AS restaurant_id,
            restaurant.name AS restaurant_name,
            restaurant.created_at AS restaurant_created_at,
            payment.paid_at,
            payment.amount_cents,
            addon.payment_provider,
            addon.acquisition_source AS origin,
            CASE
                WHEN UPPER(COALESCE(NULLIF(payment.billing_type, ''), NULLIF(addon.payzu_payment_method, ''), '')) = 'PIX' THEN 'Pix'
                WHEN UPPER(COALESCE(NULLIF(payment.billing_type, ''), NULLIF(addon.payzu_payment_method, ''), '')) IN ('CREDIT_CARD', 'CREDIT CARD', 'CARD') THEN 'Cartão'
                ELSE 'Outro'
            END AS method,
            ROW_NUMBER() OVER (
                PARTITION BY payment.addon_id ORDER BY payment.paid_at, payment.id
            ) AS purchase_rank
        FROM public.restaurant_addon_payments payment
        JOIN public.restaurant_addons addon ON addon.id = payment.addon_id AND addon.product_key = 'ia_plus'
        JOIN public.restaurants restaurant ON restaurant.id = addon.restaurant_id
        WHERE payment.paid_at IS NOT NULL
          AND payment.amount_cents > 0
          AND UPPER(payment.status) IN ('CONFIRMED', 'RECEIVED', 'RECEIVED_IN_CASH', 'PAID', 'COMPLETED', 'APPROVED')
    )
`;

type SummaryRow = {
    purchases30: number | string;
    new30: number | string;
    renewals30: number | string;
    gross30: number | string;
    pix30: number | string;
    pix_gross30: number | string;
    card30: number | string;
    card_gross30: number | string;
    other30: number | string;
    new_month: number | string;
    renewal_opportunities: number | string;
    renewed_opportunities: number | string;
    pix_opportunities: number | string;
    pix_renewed: number | string;
    card_opportunities: number | string;
    card_renewed: number | string;
};
type PurchaseRow = {
    id: string;
    restaurant_id: string;
    restaurant_name: string;
    paid_at: string | null;
    event_at: string;
    purchase_elapsed_seconds: number | null;
    amount_cents: number | string | null;
    method: string;
    payment_provider: string | null;
    origin: string | null;
    total: number | string;
    purchase_rank: number | string;
    notification_status: string | null;
    is_cancellation: boolean;
    purchase_total: number | string;
    churn_status: string | null;
    feedback_status: string | null;
    feedback_at: string | null;
    feedback_error: string | null;
    expiry_at: string | null;
    expiry_error: string | null;
    renewal_status: string | null;
    renewal_at: string | null;
    renewal_error: string | null;
    renewal_expected: boolean;
};

export async function GET(request: Request) {
    try {
        const authError = await authorize(request);
        if (authError) return authError;

        const params = new URL(request.url).searchParams;
        const summaryOnly = params.get("summaryOnly") === "1";
        const group = params.get("group");
        if (group !== null && group !== "new" && group !== "activity") {
            return NextResponse.json({ error: "Grupo inválido." }, { status: 400 });
        }
        const groupFilter = group === "new" ? "WHERE NOT is_cancellation AND purchase_rank = 1"
            : group === "activity" ? "WHERE is_cancellation OR purchase_rank > 1" : "";
        const pageParam = params.get("page") || "0";
        if (!/^\d+$/.test(pageParam) || Number(pageParam) > 10000) {
            return NextResponse.json({ error: "Página inválida." }, { status: 400 });
        }
        const page = Number(pageParam);
        const [summaryResult, purchasesResult] = await Promise.all([
            query<SummaryRow>(`${confirmedPurchases},
                payment_cycles AS (
                    SELECT paid.*, payment.due_date, public.imenu_plus_effective_end(addon) AS effective_period_end,
                        LEAD(paid.paid_at) OVER (PARTITION BY paid.addon_id ORDER BY paid.purchase_rank) AS next_paid_at,
                        CASE WHEN payment.asaas_payment_id LIKE 'pay_%' AND payment.due_date IS NOT NULL
                            THEN payment.due_date::timestamp AT TIME ZONE 'UTC' + INTERVAL '1 month'
                            ELSE NULL END AS asaas_end
                    FROM paid
                    JOIN restaurant_addon_payments payment ON payment.id::text = paid.id
                    JOIN restaurant_addons addon ON addon.id = paid.addon_id
                ), periods AS (
                    SELECT addon_id, purchase_rank, next_paid_at,
                        COALESCE(asaas_end, paid_at + INTERVAL '1 month 1 day') AS period_end
                    FROM payment_cycles WHERE purchase_rank = 1
                    UNION ALL
                    SELECT p.addon_id, p.purchase_rank, p.next_paid_at,
                        CASE WHEN p.asaas_end IS NOT NULL THEN GREATEST(previous.period_end, p.asaas_end)
                             WHEN p.paid_at < previous.period_end THEN previous.period_end + INTERVAL '30 days'
                             ELSE p.paid_at + INTERVAL '1 month 1 day' END
                    FROM periods previous
                    JOIN payment_cycles p ON p.addon_id = previous.addon_id AND p.purchase_rank = previous.purchase_rank + 1
                ), renewal_opportunities AS (
                    SELECT periods.next_paid_at, payment_cycles.method,
                        CASE WHEN periods.next_paid_at IS NULL
                            THEN COALESCE(payment_cycles.effective_period_end, periods.period_end)
                            ELSE periods.period_end END AS expires_at
                    FROM periods
                    JOIN payment_cycles USING (addon_id, purchase_rank)
                ), first_customers AS (
                    SELECT MIN(CASE WHEN paid.asaas_end IS NOT NULL AND (paid.paid_at AT TIME ZONE 'UTC')::time = TIME '00:00'
                        THEN (paid.paid_at AT TIME ZONE 'UTC')::date
                        ELSE (paid.paid_at AT TIME ZONE 'America/Sao_Paulo')::date END) AS first_paid_date
                    FROM payment_cycles paid JOIN restaurants r ON r.id::text = paid.restaurant_id
                    GROUP BY COALESCE(r.user_id, r.id)
                ), renewal_totals AS (
                    SELECT COUNT(*) FILTER (WHERE expires_at <= NOW())::int AS opportunities,
                        COUNT(*) FILTER (WHERE expires_at <= NOW() AND next_paid_at <= NOW())::int AS renewed,
                        COUNT(*) FILTER (WHERE expires_at <= NOW() AND method = 'Pix')::int AS pix_opportunities,
                        COUNT(*) FILTER (WHERE expires_at <= NOW() AND next_paid_at <= NOW() AND method = 'Pix')::int AS pix_renewed,
                        COUNT(*) FILTER (WHERE expires_at <= NOW() AND method = 'Cartão')::int AS card_opportunities,
                        COUNT(*) FILTER (WHERE expires_at <= NOW() AND next_paid_at <= NOW() AND method = 'Cartão')::int AS card_renewed
                    FROM renewal_opportunities
                )
                SELECT
                    COUNT(*) FILTER (WHERE paid_at >= NOW() - INTERVAL '30 days')::int AS purchases30,
                    COUNT(*) FILTER (WHERE paid_at >= NOW() - INTERVAL '30 days' AND purchase_rank = 1)::int AS new30,
                    COUNT(*) FILTER (WHERE paid_at >= NOW() - INTERVAL '30 days' AND purchase_rank > 1)::int AS renewals30,
                    COALESCE(SUM(amount_cents) FILTER (WHERE paid_at >= NOW() - INTERVAL '30 days'), 0)::bigint AS gross30,
                    COUNT(*) FILTER (WHERE paid_at >= NOW() - INTERVAL '30 days' AND method = 'Pix')::int AS pix30,
                    COALESCE(SUM(amount_cents) FILTER (WHERE paid_at >= NOW() - INTERVAL '30 days' AND method = 'Pix'), 0)::bigint AS pix_gross30,
                    COUNT(*) FILTER (WHERE paid_at >= NOW() - INTERVAL '30 days' AND method = 'Cartão')::int AS card30,
                    COALESCE(SUM(amount_cents) FILTER (WHERE paid_at >= NOW() - INTERVAL '30 days' AND method = 'Cartão'), 0)::bigint AS card_gross30,
                    COUNT(*) FILTER (WHERE paid_at >= NOW() - INTERVAL '30 days' AND method = 'Outro')::int AS other30,
                    (SELECT COUNT(*) FROM first_customers WHERE first_paid_date >= date_trunc('month', NOW() AT TIME ZONE 'America/Sao_Paulo')::date AND first_paid_date <= (NOW() AT TIME ZONE 'America/Sao_Paulo')::date)::int AS new_month,
                    (SELECT opportunities FROM renewal_totals) AS renewal_opportunities,
                    (SELECT renewed FROM renewal_totals) AS renewed_opportunities,
                    (SELECT pix_opportunities FROM renewal_totals) AS pix_opportunities,
                    (SELECT pix_renewed FROM renewal_totals) AS pix_renewed,
                    (SELECT card_opportunities FROM renewal_totals) AS card_opportunities,
                    (SELECT card_renewed FROM renewal_totals) AS card_renewed
                FROM paid
            `),
            summaryOnly ? Promise.resolve({ rows: [] as PurchaseRow[] }) : query<PurchaseRow>(`${confirmedPurchases},
                churn_bounds AS (
                    SELECT '-infinity'::timestamptz AS start_at, NOW() AS end_at
                ), events AS (
                    SELECT paid.*, FALSE AS is_cancellation, paid.paid_at AS event_at FROM paid
                    UNION ALL
                    SELECT 'churn:' || churn.restaurant_id::text || ':' || churn.event_at::text AS id,
                        churn.addon_id, r.id::text AS restaurant_id, r.name AS restaurant_name,
                        r.created_at AS restaurant_created_at, last_payment.paid_at,
                        last_payment.amount_cents, addon.payment_provider, addon.acquisition_source AS origin,
                        last_payment.method, NULL::bigint AS purchase_rank, TRUE AS is_cancellation, churn.event_at
                    FROM (${PLUS_CHURN_EVENTS}) churn
                    JOIN restaurants r ON r.id = churn.restaurant_id
                    JOIN restaurant_addons addon ON addon.id = churn.addon_id
                    LEFT JOIN LATERAL (
                        SELECT paid.paid_at, paid.amount_cents, paid.method
                        FROM paid
                        WHERE paid.addon_id = churn.addon_id AND paid.paid_at < churn.event_at
                        ORDER BY paid.paid_at DESC, paid.id DESC
                        LIMIT 1
                    ) last_payment ON TRUE
                ), page_rows AS (
                    SELECT *, COUNT(*) OVER()::int AS total,
                        COUNT(*) FILTER (WHERE NOT is_cancellation) OVER()::int AS purchase_total
                    FROM events
                    ${groupFilter}
                    ORDER BY event_at DESC, id DESC
                    LIMIT $1 OFFSET $2
                )
                SELECT p.*,
                    CASE WHEN p.paid_at >= p.restaurant_created_at
                        THEN EXTRACT(EPOCH FROM p.paid_at - p.restaurant_created_at)::double precision
                    END AS purchase_elapsed_seconds,
                    CASE WHEN p.purchase_rank = 1 THEN (
                        SELECT outbound.status
                        FROM public.whatsapp_outbound_messages outbound
                        WHERE outbound.dedupe_key = 'support:addon-purchase:' || p.addon_id::text
                    ) END AS notification_status,
                    expiry.status AS churn_status, expiry.updated_at AS expiry_at, expiry.last_error AS expiry_error,
                    feedback_blast.status AS feedback_status, feedback_blast.event_at AS feedback_at,
                    feedback_blast.error AS feedback_error,
                    renewal.status AS renewal_status, renewal.updated_at AS renewal_at, renewal.last_error AS renewal_error,
                    (addon.asaas_subscription_id IS NOT NULL AND addon.canceled_at IS NULL
                        AND p.method = 'Cartão') AS renewal_expected
                FROM page_rows p
                LEFT JOIN restaurant_addons addon ON p.is_cancellation AND addon.id = p.addon_id
                LEFT JOIN public.whatsapp_outbound_messages expiry ON p.is_cancellation AND
                    expiry.dedupe_key = 'support:addon-expiry:' || p.restaurant_id || ':' ||
                        to_char((p.event_at AT TIME ZONE 'America/Sao_Paulo')::date - 1, 'YYYY-MM-DD')
                LEFT JOIN public.whatsapp_outbound_messages renewal ON p.is_cancellation AND
                    renewal.dedupe_key = 'support:addon-renewal-failure:' || p.restaurant_id || ':' ||
                        p.addon_id::text || ':' || public.imenu_plus_card_due_date(addon)::text
                LEFT JOIN restaurants r ON p.is_cancellation AND r.id::text = p.restaurant_id
                LEFT JOIN auth.users u ON u.id = r.user_id
                LEFT JOIN LATERAL (SELECT p.event_at AS event_at) churn ON p.is_cancellation
                ${churnBlastJoin(3)}
                ORDER BY p.event_at DESC, p.id DESC
            `, [PAGE_SIZE, page * PAGE_SIZE,
                [...PLUS_FIRST_MONTH_FEEDBACK_MESSAGES]]),
        ]);
        const summary = summaryResult.rows[0];
        const total = Number(purchasesResult.rows[0]?.total || 0);
        return NextResponse.json({
            summary: {
                purchases30: Number(summary?.purchases30 || 0),
                new30: Number(summary?.new30 || 0),
                renewals30: Number(summary?.renewals30 || 0),
                gross30: Number(summary?.gross30 || 0),
                pix30: Number(summary?.pix30 || 0),
                pixGross30: Number(summary?.pix_gross30 || 0),
                card30: Number(summary?.card30 || 0),
                cardGross30: Number(summary?.card_gross30 || 0),
                other30: Number(summary?.other30 || 0),
                newMonth: Number(summary?.new_month || 0),
                renewalOpportunities: Number(summary?.renewal_opportunities || 0),
                renewedOpportunities: Number(summary?.renewed_opportunities || 0),
                pixOpportunities: Number(summary?.pix_opportunities || 0),
                pixRenewed: Number(summary?.pix_renewed || 0),
                cardOpportunities: Number(summary?.card_opportunities || 0),
                cardRenewed: Number(summary?.card_renewed || 0),
            },
            purchases: {
                rows: purchasesResult.rows.map(row => ({
                    id: row.id,
                    restaurantId: row.restaurant_id,
                    restaurantName: row.restaurant_name,
                    paidAt: row.paid_at,
                    cancellationAt: row.is_cancellation ? row.event_at : null,
                    purchaseElapsedSeconds: row.purchase_elapsed_seconds,
                    amountCents: row.amount_cents == null ? null : Number(row.amount_cents),
                    method: row.method || "—",
                    provider: row.payment_provider,
                    origin: row.origin,
                    isRenewal: Number(row.purchase_rank) > 1,
                    notificationStatus: row.notification_status,
                    isCancellation: row.is_cancellation,
                    churnNotificationSent: row.churn_status === "sent",
                    feedbackNotificationSent: row.feedback_status === "sent",
                    feedback: { status: row.feedback_status, at: row.feedback_at, error: row.feedback_error },
                    expiry: { status: row.churn_status, at: row.expiry_at, error: row.expiry_error },
                    renewal: { status: row.renewal_status, at: row.renewal_at, error: row.renewal_error },
                    expectsRenewalNotice: Boolean(row.renewal_expected || row.renewal_status),
                })),
                purchaseTotal: Number(purchasesResult.rows[0]?.purchase_total || 0),
                total, page, pageCount: Math.max(1, Math.ceil(total / PAGE_SIZE)),
            },
        }, { headers: { "Cache-Control": "no-store" } });
    } catch (error) {
        console.error("[DEV_REVENUE]", error);
        return NextResponse.json({ error: "Não foi possível carregar a receita." }, { status: 500 });
    }
}
