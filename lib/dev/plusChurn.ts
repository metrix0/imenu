import { query } from "@/lib/database/sql";
import { PLUS_ABANDONED_BLAST_MESSAGE } from "./abandonedBlast";
import { getUnusedPlusFeatureBlocks } from "./plusActivationBlast";
import { buildPlusUsageSql, type UsageRow } from "./plusUsage";

export const ACTIVE_PLUS_FOR_ACCOUNT = (at = "NOW()") => `SELECT 1 FROM restaurant_addons addon
    JOIN restaurants owned ON owned.id = addon.restaurant_id
    WHERE addon.product_key = 'ia_plus'
      AND (addon.status = 'active'
        OR (addon.status IN ('canceled','past_due') AND addon.current_period_ends_at > ${at}))`;

export const RECOVERY_CUTOFF = "((date_trunc('day', NOW() AT TIME ZONE 'America/Sao_Paulo') + INTERVAL '19 hours') AT TIME ZONE 'America/Sao_Paulo')";

// Legacy pre-expiry campaign bounds retained for historical references.
export const PLUS_EXPIRY_REMINDER_BOUNDS = `
    SELECT ((NOW() AT TIME ZONE 'America/Sao_Paulo')::date + 1)::timestamp AT TIME ZONE 'America/Sao_Paulo' AS start_at,
           ((NOW() AT TIME ZONE 'America/Sao_Paulo')::date + 2)::timestamp AT TIME ZONE 'America/Sao_Paulo' AS end_at
`;

export const PLUS_CHURN_EVENTS = `
    SELECT DISTINCT ON (COALESCE(owned.user_id, owned.id))
           owned.id AS restaurant_id, addon.current_period_ends_at AS event_at, addon.id AS addon_id
    FROM restaurant_addons addon
    JOIN restaurants owned ON owned.id = addon.restaurant_id
    CROSS JOIN churn_bounds bounds
    WHERE addon.product_key = 'ia_plus'
      AND addon.current_period_ends_at >= bounds.start_at
      AND addon.current_period_ends_at < bounds.end_at
      AND (
          EXISTS (
              SELECT 1 FROM restaurant_addon_payments payment
              WHERE payment.addon_id = addon.id
                AND payment.paid_at < addon.current_period_ends_at AND payment.amount_cents > 0
                AND UPPER(payment.status) IN ('CONFIRMED','RECEIVED','RECEIVED_IN_CASH','PAID','COMPLETED','APPROVED')
          )
          OR (addon.activated_at < addon.current_period_ends_at
              AND UPPER(addon.payzu_payment_status) IN ('PAID','COMPLETED','CONFIRMED'))
      )
      AND NOT EXISTS (
          SELECT 1 FROM restaurant_addons renewed
          JOIN restaurants other ON other.id = renewed.restaurant_id
          WHERE COALESCE(other.user_id, other.id) = COALESCE(owned.user_id, owned.id)
            AND renewed.product_key = 'ia_plus'
            AND (renewed.status = 'active' OR renewed.status IN ('canceled','past_due'))
            AND (renewed.current_period_ends_at >= bounds.end_at
                 OR (renewed.status = 'active' AND renewed.current_period_ends_at IS NULL))
      )
    ORDER BY COALESCE(owned.user_id, owned.id), addon.current_period_ends_at DESC, owned.id
`;

// Reuse paid-period and renewal safeguards without treating the expiring period as a renewal.
export const PLUS_EXPIRY_REMINDER_EVENTS = `
    SELECT churn.* FROM (${PLUS_CHURN_EVENTS}) churn
    JOIN restaurants r ON r.id = churn.restaurant_id
    CROSS JOIN churn_bounds bounds
    WHERE NOT EXISTS (${ACTIVE_PLUS_FOR_ACCOUNT("bounds.end_at")} AND COALESCE(owned.user_id, owned.id) = COALESCE(r.user_id, r.id))
`;

type ChurnUsageRow = UsageRow & { account_id: string; restaurant_name: string; owner_phone: string | null };

// Calendar day D+3 in São Paulo, not a rolling backlog of expired accounts.
export const PLUS_CHURN_RECOVERY_BOUNDS = `
    SELECT ((NOW() AT TIME ZONE 'America/Sao_Paulo')::date - 3)::timestamp AT TIME ZONE 'America/Sao_Paulo' AS start_at,
           ((NOW() AT TIME ZONE 'America/Sao_Paulo')::date - 2)::timestamp AT TIME ZONE 'America/Sao_Paulo' AS end_at
`;

export const plusChurnRecoveryUsageSql = buildPlusUsageSql(`
WITH churn_bounds AS (${PLUS_CHURN_RECOVERY_BOUNDS}), plus AS (
    SELECT r.id AS restaurant_id, r.name, a.activated_at, r.dark_menu_enabled,
           churn.event_at AS usage_end,
           COALESCE(a.activated_at, churn.event_at - INTERVAL '30 days') AS usage_start,
           COALESCE(a.activated_at, churn.event_at - INTERVAL '30 days') AS bot_usage_start,
           COALESCE(r.user_id, r.id)::text AS account_id,
           COALESCE(NULLIF(BTRIM(r.name), ''), 'Restaurante') AS restaurant_name,
           COALESCE(NULLIF(regexp_replace(COALESCE(r.phone, ''), '[^0-9]', '', 'g'), ''),
                    NULLIF(regexp_replace(COALESCE(u.raw_user_meta_data->>'phone', ''), '[^0-9]', '', 'g'), '')) AS owner_phone
    FROM (${PLUS_CHURN_EVENTS}) churn
    JOIN public.restaurants r ON r.id = churn.restaurant_id
    JOIN public.restaurant_addons a ON a.id = churn.addon_id
    JOIN auth.users u ON u.id = r.user_id
    WHERE ($1::uuid[] IS NULL OR r.id = ANY($1::uuid[]))
      AND NULLIF(TRIM(u.email), '') IS NOT NULL
      AND LOWER(SPLIT_PART(TRIM(u.email), '@', 2)) NOT IN ('johnvitor.com', 'imenuapp.com.br')
      AND NOT EXISTS (${ACTIVE_PLUS_FOR_ACCOUNT()} AND COALESCE(owned.user_id, owned.id) = COALESCE(r.user_id, r.id))
)
`, "p.account_id, p.restaurant_name, p.owner_phone,");

export function buildPlusChurnRecoveryMessage(restaurantName: string, usage: Partial<UsageRow>): string {
    const blocks = getUnusedPlusFeatureBlocks(usage);
    const template = blocks.length ? PLUS_ABANDONED_BLAST_MESSAGE : PLUS_ABANDONED_BLAST_MESSAGE
        .replace(", mas ainda ficaram alguns recursos incríveis que vocês não exploraram!", ".")
        .replace("{{Recursos}}\n\nAlém disso, com o", "Com o")
        .replace("configurar esses recursos e aproveitar", "aproveitar");
    return template.replaceAll("{{Nome Restaurante}}", restaurantName).replace("{{Recursos}}", blocks.join("\n\n"));
}

export async function getPlusChurnRecoveryCandidates(restaurantIds: string[] | null = null) {
    if (restaurantIds && !restaurantIds.length) return [];
    const { rows } = await query<ChurnUsageRow>(plusChurnRecoveryUsageSql, [restaurantIds]);
    return rows.map(row => ({ ...row, message: buildPlusChurnRecoveryMessage(row.restaurant_name, row) }));
}
