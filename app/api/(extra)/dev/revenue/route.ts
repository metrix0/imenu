import { NextResponse } from "next/server";
import { authorize } from "@/lib/dev/authorize";
import { query } from "@/lib/database/sql";
import { PLUS_CHURN_EVENTS } from "@/lib/dev/plusChurn";
import { PLUS_EXPIRY_BLAST_MESSAGES } from "@/lib/dev/abandonedBlast";
import { PLUS_FIRST_MONTH_FEEDBACK_MESSAGES } from "@/lib/dev/plusFeedbackBlast";
import { normalizedBlastMessage, blastMessagePattern, churnBlastJoin } from "@/lib/dev/crm";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const PAGE_SIZE = 10;

// Every confirmed Plus payment, with its sequence within the subscription.
const confirmedPurchases = `
    WITH paid AS (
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
};

export async function GET(request: Request) {
    try {
        const authError = await authorize(request);
        if (authError) return authError;

        const pageParam = new URL(request.url).searchParams.get("page") || "0";
        if (!/^\d+$/.test(pageParam) || Number(pageParam) > 10000) {
            return NextResponse.json({ error: "Página inválida." }, { status: 400 });
        }
        const page = Number(pageParam);
        const [summaryResult, purchasesResult] = await Promise.all([
            query<SummaryRow>(`${confirmedPurchases}
                SELECT
                    COUNT(*) FILTER (WHERE paid_at >= NOW() - INTERVAL '30 days')::int AS purchases30,
                    COUNT(*) FILTER (WHERE paid_at >= NOW() - INTERVAL '30 days' AND purchase_rank = 1)::int AS new30,
                    COUNT(*) FILTER (WHERE paid_at >= NOW() - INTERVAL '30 days' AND purchase_rank > 1)::int AS renewals30,
                    COALESCE(SUM(amount_cents) FILTER (WHERE paid_at >= NOW() - INTERVAL '30 days'), 0)::bigint AS gross30,
                    COUNT(*) FILTER (WHERE paid_at >= NOW() - INTERVAL '30 days' AND method = 'Pix')::int AS pix30,
                    COALESCE(SUM(amount_cents) FILTER (WHERE paid_at >= NOW() - INTERVAL '30 days' AND method = 'Pix'), 0)::bigint AS pix_gross30,
                    COUNT(*) FILTER (WHERE paid_at >= NOW() - INTERVAL '30 days' AND method = 'Cartão')::int AS card30,
                    COALESCE(SUM(amount_cents) FILTER (WHERE paid_at >= NOW() - INTERVAL '30 days' AND method = 'Cartão'), 0)::bigint AS card_gross30,
                    COUNT(*) FILTER (WHERE paid_at >= NOW() - INTERVAL '30 days' AND method = 'Outro')::int AS other30
                FROM paid
            `),
            query<PurchaseRow>(`${confirmedPurchases},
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
                    churn_blast.status AS churn_status,
                    feedback_blast.status AS feedback_status
                FROM page_rows p
                LEFT JOIN restaurants r ON p.is_cancellation AND r.id::text = p.restaurant_id
                LEFT JOIN auth.users u ON u.id = r.user_id
                LEFT JOIN LATERAL (SELECT p.event_at AS event_at) churn ON p.is_cancellation
                ${churnBlastJoin(3, 4)}
                ${churnBlastJoin(5)}
                ORDER BY p.event_at DESC, p.id DESC
            `, [PAGE_SIZE, page * PAGE_SIZE,
                PLUS_EXPIRY_BLAST_MESSAGES.map(normalizedBlastMessage),
                PLUS_EXPIRY_BLAST_MESSAGES.map(message => blastMessagePattern(normalizedBlastMessage(message))),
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
