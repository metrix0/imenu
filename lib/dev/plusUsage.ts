export const measuredFeatures = [
    "marketing", "nfce", "assistant", "sales", "whatsapp_ai", "menu_media",
    "automatic_upsell", "order_notifications", "dark_menu",
] as const;

type Feature = typeof measuredFeatures[number];
export type UsageRow = { id: string; name: string; activated_at: string | null; gmv: string | number; previous_gmv: string | number }
    & Record<Feature, number | null>
    & { marketing_ready: boolean; bot_ready: boolean; notifications_ready: boolean; sales_views: number; sales_messages: number; sales_applied: number };

export type DashboardUsageRow = UsageRow & {
    onboarding_completed_at: string | null;
    menu_brand_color: string | null;
    menu_watermark: number | null;
    conversas: number | null;
    menu_ordering: number;
};

const activeUsageSource = `
WITH plus AS (
    SELECT DISTINCT ON (a.restaurant_id) a.restaurant_id, a.activated_at, r.name,
        r.dark_menu_enabled, r.onboarding_completed_at, r.menu_brand_color, r.menu_watermark_disabled,
        NOW() AS usage_end, NOW() - INTERVAL '48 hours' AS bot_usage_start,
        GREATEST(NOW() - INTERVAL '30 days', COALESCE(a.activated_at, NOW() - INTERVAL '30 days')) AS usage_start
    FROM public.restaurant_addons a
    JOIN public.restaurants r ON r.id = a.restaurant_id
    JOIN auth.users owner_account ON owner_account.id = r.user_id
    WHERE a.product_key = 'ia_plus'
      AND ($1::uuid[] IS NULL OR a.restaurant_id = ANY($1::uuid[]))
      AND NULLIF(TRIM(owner_account.email), '') IS NOT NULL
      AND LOWER(SPLIT_PART(TRIM(owner_account.email), '@', 2)) NOT IN ('johnvitor.com', 'imenuapp.com.br')
      AND public.imenu_plus_has_access(a, NOW())
    ORDER BY a.restaurant_id, a.activated_at DESC NULLS LAST, a.id DESC
)`;

export function buildPlusUsageSql(source = activeUsageSource, extraColumns = "", includeGmv = true) {
    return `${source}
SELECT p.restaurant_id::text AS id, p.name, p.activated_at, ${extraColumns}
    ${includeGmv ? "COALESCE(o.gmv, 0) AS gmv, COALESCE(o.previous_gmv, 0) AS previous_gmv," : ""}
    COALESCE(w.marketing, 0)::int AS marketing,
    COALESCE(w.bot, 0)::int AS whatsapp_ai,
    COALESCE(w.notifications, 0)::int AS order_notifications,
    COALESCE(wc.status = 'WORKING' AND wc.desired_state = 'connected' AND
        (ws.automations->'cart'->>'enabled' = 'true' OR ws.automations->'habit'->>'enabled' = 'true' OR ws.automations->'reactivation'->>'enabled' = 'true' OR ws.automations->'loyalty'->>'enabled' = 'true'), false) AS marketing_ready,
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
${includeGmv ? `LEFT JOIN LATERAL (
    SELECT SUM(total_cents) FILTER (WHERE created_at >= p.usage_end - INTERVAL '30 days') AS gmv,
        SUM(total_cents) FILTER (WHERE created_at < p.usage_end - INTERVAL '30 days') AS previous_gmv
    FROM public.orders WHERE restaurant_id = p.restaurant_id
      AND created_at >= p.usage_end - INTERVAL '60 days' AND created_at < p.usage_end
      AND status IS DISTINCT FROM 'canceled' AND status IS DISTINCT FROM 'pending_online_payment'
) o ON TRUE` : ""}
LEFT JOIN LATERAL (
    SELECT COUNT(*) FILTER (WHERE automation_type IN ('cart','habit','reactivation','loyalty','campaign')) AS marketing,
        COUNT(*) FILTER (WHERE dedupe_key LIKE '%:ai' AND COALESCE(sent_at, updated_at, created_at) >= p.bot_usage_start) AS bot,
        COUNT(*) FILTER (WHERE dedupe_key LIKE 'order:%:ready' OR dedupe_key LIKE 'order:%:arrival') AS notifications
    FROM public.whatsapp_outbound_messages WHERE restaurant_id = p.restaurant_id
      AND status = 'sent' AND COALESCE(sent_at, updated_at, created_at) >= p.usage_start
      AND COALESCE(sent_at, updated_at, created_at) < p.usage_end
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
      AND m.created_at >= p.usage_start AND m.created_at < p.usage_end
) m ON TRUE
LEFT JOIN LATERAL (
    SELECT COUNT(*) AS views FROM public.ia_vendas_runs run
    WHERE run.restaurant_id = p.restaurant_id AND run.kind = 'analysis'
      AND run.status = 'completed' AND run.result->>'detached_at' IS NULL
      AND run.result->'report'->>'status' = 'complete'
      AND CASE WHEN jsonb_typeof(run.result->'last_viewed_at_ms') = 'number'
          THEN (run.result->>'last_viewed_at_ms')::numeric >= EXTRACT(EPOCH FROM p.usage_start) * 1000
               AND (run.result->>'last_viewed_at_ms')::numeric < EXTRACT(EPOCH FROM p.usage_end) * 1000
          ELSE false END
) v ON TRUE
LEFT JOIN LATERAL (
    SELECT COUNT(*) AS applied FROM public.ia_vendas_actions action
    JOIN public.ia_vendas_conversations c ON c.id = action.conversation_id
    WHERE action.restaurant_id = p.restaurant_id AND c.kind = 'analysis'
      AND action.applied_at >= p.usage_start AND action.applied_at < p.usage_end
) ap ON TRUE
LEFT JOIN LATERAL (
    SELECT COUNT(*) AS notes FROM public.nfce_documents
    WHERE restaurant_id = p.restaurant_id AND environment = 1 AND status = 'authorized'
      AND issued_at >= p.usage_start AND issued_at < p.usage_end
) f ON TRUE
ORDER BY p.restaurant_id
`;
}

export const usageSql = buildPlusUsageSql(activeUsageSource, "p.onboarding_completed_at,");

const dashboardUsageColumns = `
    p.onboarding_completed_at,
    CASE WHEN p.usage_end >= NOW() THEN p.menu_brand_color END AS menu_brand_color,
    CASE WHEN p.usage_end >= NOW() THEN (p.menu_watermark_disabled IS TRUE)::int END AS menu_watermark,
    CASE WHEN p.usage_start >= NOW() - INTERVAL '60 days' THEN (
        SELECT COUNT(*)::int FROM public.whatsapp_messages inbox
        WHERE inbox.restaurant_id = p.restaurant_id AND inbox.actor = 'human'
          AND inbox.request_id IS NOT NULL AND inbox.send_status = 'sent'
          AND inbox.created_at >= p.usage_start AND inbox.created_at < p.usage_end
    ) END AS conversas,
    (SELECT COUNT(*)::int FROM imenu_private.menu_order_visitors visit
        WHERE visit.restaurant_id = p.restaurant_id AND visit.variant IN ('sales', 'revenue')
          AND visit.viewed_at >= p.usage_start AND visit.viewed_at < p.usage_end) AS menu_ordering,
`;

export const dashboardUsageSql = buildPlusUsageSql(activeUsageSource, dashboardUsageColumns);

// The individual restaurant profile also includes the last confirmed paid period.
const profileUsageSource = `
WITH plus AS (
    SELECT DISTINCT ON (a.restaurant_id) a.restaurant_id, a.activated_at, r.name,
        r.dark_menu_enabled, r.onboarding_completed_at, r.menu_brand_color, r.menu_watermark_disabled,
        period.usage_end,
        period.usage_end - INTERVAL '48 hours' AS bot_usage_start,
        GREATEST(period.usage_end - INTERVAL '30 days', COALESCE(a.activated_at, period.usage_end - INTERVAL '30 days')) AS usage_start
    FROM public.restaurant_addons a
    JOIN public.restaurants r ON r.id = a.restaurant_id
    JOIN auth.users owner_account ON owner_account.id = r.user_id
    CROSS JOIN LATERAL (
        SELECT public.imenu_plus_has_access(a, NOW()) AS active
    ) access
    CROSS JOIN LATERAL (
        SELECT CASE WHEN access.active THEN NOW() ELSE public.imenu_plus_effective_end(a) END AS usage_end
    ) period
    WHERE a.product_key = 'ia_plus'
      AND a.restaurant_id = ANY($1::uuid[])
      AND NULLIF(TRIM(owner_account.email), '') IS NOT NULL
      AND LOWER(SPLIT_PART(TRIM(owner_account.email), '@', 2)) NOT IN ('johnvitor.com', 'imenuapp.com.br')
      AND (access.active OR (
          public.imenu_plus_effective_end(a) <= NOW()
          AND (EXISTS (
              SELECT 1 FROM public.restaurant_addon_payments payment
              WHERE payment.addon_id = a.id AND payment.paid_at < public.imenu_plus_effective_end(a)
                AND payment.amount_cents > 0
                AND UPPER(payment.status) IN ('CONFIRMED','RECEIVED','RECEIVED_IN_CASH','PAID','COMPLETED','APPROVED')
          ) OR (a.activated_at < public.imenu_plus_effective_end(a)
              AND UPPER(a.payzu_payment_status) IN ('PAID','COMPLETED','CONFIRMED')))
      ))
    ORDER BY a.restaurant_id, access.active DESC NULLS LAST,
        CASE WHEN NOT access.active THEN public.imenu_plus_effective_end(a) END DESC NULLS LAST,
        a.activated_at DESC NULLS LAST, a.id DESC
)`;

export const profileUsageSql = buildPlusUsageSql(profileUsageSource, dashboardUsageColumns);

// The owner route already authenticated the restaurant and selected its expiring add-on.
// Unlike developer reporting, this includes test accounts and plans ending earlier today.
const expiryUsageSource = `
WITH plus AS (
    SELECT a.restaurant_id, a.activated_at, r.name, r.dark_menu_enabled,
        NOW() AS usage_end, NOW() - INTERVAL '48 hours' AS bot_usage_start,
        GREATEST(NOW() - INTERVAL '30 days', COALESCE(a.activated_at, NOW() - INTERVAL '30 days')) AS usage_start
    FROM public.restaurant_addons a
    JOIN public.restaurants r ON r.id = a.restaurant_id
    WHERE a.restaurant_id = $1::uuid AND a.product_key = 'ia_plus'
      AND a.id::text = ANY($2::text[])
)`;

export const expiryUsageSql = buildPlusUsageSql(expiryUsageSource, "", false);

type FeatureUsageRow = Pick<UsageRow, Feature | "marketing_ready" | "bot_ready" | "notifications_ready">;

export function getUsedPlusFeatures(row: FeatureUsageRow | undefined): Feature[] {
    if (!row) return [];
    const ready: Partial<Record<Feature, boolean>> = {
        marketing: row.marketing_ready,
        whatsapp_ai: row.bot_ready,
        order_notifications: row.notifications_ready,
    };
    return measuredFeatures.filter(key => Number(row[key] ?? 0) > 0 || ready[key] === true);
}

