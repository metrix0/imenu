import { NextResponse } from "next/server";
import { authorize } from "@/lib/dev/authorize";
import { query } from "@/lib/database/sql";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const measuredFeatures = [
    "marketing", "nfce", "assistant", "sales", "whatsapp_ai", "menu_media",
    "automatic_upsell", "order_notifications", "dark_menu",
] as const;

type Feature = typeof measuredFeatures[number];
type UsageRow = { id: string; name: string; activated_at: string | null; gmv: string | number; previous_gmv: string | number }
    & Record<Feature, number | null>
    & { marketing_ready: boolean; bot_ready: boolean; notifications_ready: boolean; sales_views: number; sales_messages: number; sales_applied: number };

const usageSql = `
WITH plus AS (
    SELECT DISTINCT ON (a.restaurant_id) a.restaurant_id, a.activated_at, r.name,
        r.dark_menu_enabled,
        GREATEST(NOW() - INTERVAL '30 days', COALESCE(a.activated_at, NOW() - INTERVAL '30 days')) AS usage_start
    FROM public.restaurant_addons a
    JOIN public.restaurants r ON r.id = a.restaurant_id
    JOIN auth.users owner_account ON owner_account.id = r.user_id
    WHERE a.product_key = 'ia_plus'
      AND ($1::uuid IS NULL OR a.restaurant_id = $1::uuid)
      AND NULLIF(TRIM(owner_account.email), '') IS NOT NULL
      AND LOWER(SPLIT_PART(TRIM(owner_account.email), '@', 2)) NOT IN ('johnvitor.com', 'imenuapp.com.br')
      AND (a.status = 'active' OR (a.status IN ('canceled', 'past_due') AND a.current_period_ends_at > NOW()))
    ORDER BY a.restaurant_id, a.activated_at DESC NULLS LAST, a.id DESC
)
SELECT p.restaurant_id::text AS id, p.name, p.activated_at,
    COALESCE(o.gmv, 0) AS gmv, COALESCE(o.previous_gmv, 0) AS previous_gmv,
    COALESCE(w.marketing, 0)::int AS marketing,
    COALESCE(w.bot, 0)::int AS whatsapp_ai,
    COALESCE(w.notifications, 0)::int AS order_notifications,
    COALESCE(wc.status = 'WORKING' AND wc.desired_state = 'connected' AND
        (ws.automations->'cart'->>'enabled' = 'true' OR ws.automations->'habit'->>'enabled' = 'true' OR ws.automations->'reactivation'->>'enabled' = 'true'), false) AS marketing_ready,
    COALESCE(wc.status = 'WORKING' AND wc.desired_state = 'connected' AND ws.automations->>'ai_enabled' = 'true', false) AS bot_ready,
    COALESCE(wc.status = 'WORKING' AND wc.desired_state = 'connected' AND ws.automations->>'order_notifications_enabled' = 'true', false) AS notifications_ready,
    COALESCE(m.assistant, 0)::int AS assistant,
    (COALESCE(m.sales, 0) + COALESCE(v.views, 0) + COALESCE(ap.applied, 0))::int AS sales,
    COALESCE(m.sales, 0)::int AS sales_messages,
    COALESCE(v.views, 0)::int AS sales_views,
    COALESCE(ap.applied, 0)::int AS sales_applied,
    CASE WHEN EXISTS (SELECT 1 FROM public.nfce_issuers i WHERE i.restaurant_id = p.restaurant_id)
          OR COALESCE(f.notes, 0) > 0 THEN COALESCE(f.notes, 0)::int ELSE NULL END AS nfce,
    (SELECT COUNT(*)::int FROM public.items i WHERE i.restaurant_id = p.restaurant_id
      AND i.is_available IS TRUE AND jsonb_array_length(CASE WHEN jsonb_typeof(i.gallery_media::jsonb) = 'array' THEN i.gallery_media::jsonb ELSE '[]'::jsonb END) > 0) AS menu_media,
    CASE WHEN EXISTS (SELECT 1 FROM public.automatic_upsell u WHERE u.restaurant_id = p.restaurant_id AND u.enabled IS TRUE) THEN 1 ELSE 0 END AS automatic_upsell,
    CASE WHEN p.dark_menu_enabled IS TRUE THEN 1 ELSE 0 END AS dark_menu
FROM plus p
LEFT JOIN public.whatsapp_bot_settings ws ON ws.restaurant_id = p.restaurant_id
LEFT JOIN public.whatsapp_connections wc ON wc.restaurant_id = p.restaurant_id
LEFT JOIN LATERAL (
    SELECT SUM(total_cents) FILTER (WHERE created_at >= NOW() - INTERVAL '30 days') AS gmv,
        SUM(total_cents) FILTER (WHERE created_at < NOW() - INTERVAL '30 days') AS previous_gmv
    FROM public.orders WHERE restaurant_id = p.restaurant_id
      AND created_at >= NOW() - INTERVAL '60 days' AND created_at < NOW()
      AND status IS DISTINCT FROM 'canceled' AND status IS DISTINCT FROM 'pending_online_payment'
) o ON TRUE
LEFT JOIN LATERAL (
    SELECT COUNT(*) FILTER (WHERE automation_type IN ('cart','habit','reactivation')) AS marketing,
        COUNT(*) FILTER (WHERE dedupe_key LIKE '%:ai' AND COALESCE(sent_at, updated_at, created_at) >= NOW() - INTERVAL '48 hours') AS bot,
        COUNT(*) FILTER (WHERE dedupe_key LIKE 'order:%:ready' OR dedupe_key LIKE 'order:%:arrival') AS notifications
    FROM public.whatsapp_outbound_messages WHERE restaurant_id = p.restaurant_id
      AND status = 'sent' AND COALESCE(sent_at, updated_at, created_at) >= p.usage_start
      AND COALESCE(sent_at, updated_at, created_at) < NOW()
) w ON TRUE
LEFT JOIN LATERAL (
    SELECT COUNT(*) FILTER (WHERE c.kind = 'chat') AS assistant,
        COUNT(*) FILTER (WHERE c.kind = 'analysis'
            AND NOT COALESCE(m.cards @> '[{"type":"analysis_request"}]'::jsonb, false)
            AND NOT EXISTS (SELECT 1 FROM public.ia_vendas_runs generated
                WHERE generated.restaurant_id = p.restaurant_id AND generated.kind = 'analysis'
                AND generated.result->>'user_message_id' = m.id::text)) AS sales
    FROM public.ia_vendas_messages m JOIN public.ia_vendas_conversations c ON c.id = m.conversation_id
    WHERE m.restaurant_id = p.restaurant_id AND m.role = 'user'
      AND m.created_at >= p.usage_start AND m.created_at < NOW()
) m ON TRUE
LEFT JOIN LATERAL (
    SELECT COUNT(*) AS views FROM public.ia_vendas_runs run
    WHERE run.restaurant_id = p.restaurant_id AND run.kind = 'analysis'
      AND run.status = 'completed' AND run.result->>'detached_at' IS NULL
      AND run.result->'report'->>'status' = 'complete'
      AND CASE WHEN jsonb_typeof(run.result->'last_viewed_at_ms') = 'number'
          THEN (run.result->>'last_viewed_at_ms')::numeric >= EXTRACT(EPOCH FROM p.usage_start) * 1000
               AND (run.result->>'last_viewed_at_ms')::numeric < EXTRACT(EPOCH FROM NOW()) * 1000
          ELSE false END
) v ON TRUE
LEFT JOIN LATERAL (
    SELECT COUNT(*) AS applied FROM public.ia_vendas_actions action
    JOIN public.ia_vendas_conversations c ON c.id = action.conversation_id
    WHERE action.restaurant_id = p.restaurant_id AND c.kind = 'analysis'
      AND action.applied_at >= p.usage_start AND action.applied_at < NOW()
) ap ON TRUE
LEFT JOIN LATERAL (
    SELECT COUNT(*) AS notes FROM public.nfce_documents
    WHERE restaurant_id = p.restaurant_id AND environment = 1 AND status = 'authorized'
      AND issued_at >= p.usage_start AND issued_at < NOW()
) f ON TRUE
ORDER BY p.restaurant_id
`;

export async function GET(request: Request) {
    try {
        const authError = await authorize(request);
        if (authError) return authError;
        const restaurantId = new URL(request.url).searchParams.get("restaurant_id");
        if (restaurantId !== null && !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(restaurantId)) {
            return NextResponse.json({ error: "Restaurante inválido." }, { status: 400 });
        }
        const { rows } = await query<UsageRow>(usageSql, [restaurantId]);
        return NextResponse.json({ restaurants: rows.map(row => ({
            id: row.id,
            name: row.name,
            activatedAt: row.activated_at,
            gmvCents: Number(row.gmv),
            previousGmvCents: Number(row.previous_gmv),
            ready: { marketing: row.marketing_ready, whatsapp_ai: row.bot_ready, order_notifications: row.notifications_ready },
            salesEngagement: { views: Number(row.sales_views), messages: Number(row.sales_messages), applied: Number(row.sales_applied) },
            usage: Object.fromEntries(measuredFeatures.map(key => [key, row[key] === null ? null : Number(row[key])])),
        })) });
    } catch (error) {
        console.error("[DEV_PLUS_USAGE]", error);
        return NextResponse.json({ error: "Não foi possível carregar a adoção do iMenu Plus." }, { status: 500 });
    }
}
