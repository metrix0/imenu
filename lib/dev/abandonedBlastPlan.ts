import { createHash } from "node:crypto";

import { CHURN_BLAST_AUTOMATIONS, ABANDONED_BLAST_MESSAGE, PLUS_ABANDONED_BLAST_MESSAGE, SINGLE_ORDER_DAY_RECOVERY_MESSAGE, NO_FIRST_ORDER_RECOVERY_MESSAGE, RECOVERY_DAILY_LIMIT, RECOVERY_COOLDOWN_DAYS, RECOVERY_MESSAGES } from "@/lib/dev/abandonedBlast";
import { PLUS_FIRST_MONTH_FEEDBACK_MESSAGE, PLUS_FIRST_MONTH_FEEDBACK_MESSAGES } from "@/lib/dev/plusFeedbackBlast";
import { query } from "@/lib/database/sql";
import { automationPhones, normalizeAutomationPhone } from "@/lib/services/automationRecipient";
import { getRecentInvalidBlastPhones } from "@/lib/services/supportBlastCooldown";
import { getPlusChurnRecoveryCandidates, RECOVERY_CUTOFF } from "./plusChurn";

type NewlyAbandoned = {
    account_id: string;
    restaurant_name: string;
    owner_phone: string | null;
    store_phone: string | null;
    has_plus?: boolean;
    message?: string;
};

type FirstMonthCandidate = {
    addon_id: string;
    account_id: string;
    restaurant_name: string;
    owner_phone: string | null;
    store_phone: string | null;
    pix_first: boolean;
};

export function brazilClock(date: Date): { day: string; hour: number } {
    const parts = new Intl.DateTimeFormat("en-US", {
        timeZone: "America/Sao_Paulo",
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
        hour: "2-digit",
        hourCycle: "h23",
    }).formatToParts(date);
    const part = (name: string) => parts.find((item) => item.type === name)?.value || "";
    return { day: [part("year"), part("month"), part("day")].join("-"), hour: Number(part("hour")) };
}

export function dailyCampaignId(day: string, kind: "abandoned" | "abandoned_plus" | "abandoned_imenu" | "single_day" | "no_first_order" | "plus_feedback" = "abandoned"): string {
    const key = kind === "abandoned" ? "imenu:abandoned-blast:" + day
        : "imenu:abandoned-blast:" + kind + ":" + day;
    const hash = createHash("sha256").update(key).digest("hex");
    return [hash.slice(0, 8), hash.slice(8, 12), "4" + hash.slice(13, 16), "8" + hash.slice(17, 20), hash.slice(20, 32)].join("-");
}


export const FIRST_MONTH_FEEDBACK_WINDOW = `a.current_period_ends_at <= a.activated_at + INTERVAL '35 days'
                  AND (a.current_period_ends_at AT TIME ZONE 'America/Sao_Paulo')::date BETWEEN
                      (NOW() AT TIME ZONE 'America/Sao_Paulo')::date + 1 AND
                      (NOW() AT TIME ZONE 'America/Sao_Paulo')::date + 7
                  AND public.imenu_plus_has_access(a, NOW())`;

export async function getFirstMonthFeedbackRecipients(day: string) {
    const campaignId = dailyCampaignId(day, "plus_feedback");
    const [prior, candidates] = await Promise.all([
        query<{ total: number | string }>(
            "SELECT COUNT(*)::int AS total FROM support_blast_recipients WHERE campaign_id = $1",
            [campaignId]
        ),
        query<FirstMonthCandidate>(`
            WITH first_month AS (
                SELECT DISTINCT ON (COALESCE(r.user_id, r.id))
                    a.id::text AS addon_id,
                    COALESCE(r.user_id, r.id)::text AS account_id,
                    COALESCE(NULLIF(BTRIM(r.name), ''), 'Restaurante') AS restaurant_name,
                    u.raw_user_meta_data->>'phone' AS owner_phone, r.store_whatsapp AS store_phone,
                    (UPPER(COALESCE(NULLIF(first_paid.billing_type, ''), NULLIF(a.payzu_payment_method, ''), '')) = 'PIX'
                        OR a.payment_provider = 'mercadopago') AS pix_first,
                    a.activated_at,
                    a.current_period_ends_at
                FROM public.restaurant_addons a
                JOIN public.restaurants r ON r.id = a.restaurant_id
                LEFT JOIN auth.users u ON u.id = r.user_id
                JOIN LATERAL (
                    SELECT payment.billing_type
                    FROM public.restaurant_addon_payments payment
                    WHERE payment.addon_id = a.id
                      AND payment.paid_at IS NOT NULL
                      AND payment.amount_cents > 0
                      AND UPPER(payment.status) IN ('CONFIRMED', 'RECEIVED', 'RECEIVED_IN_CASH', 'PAID', 'COMPLETED', 'APPROVED')
                    ORDER BY payment.paid_at, payment.id
                    LIMIT 1
                ) first_paid ON TRUE
                WHERE a.product_key = 'ia_plus'
                  AND a.activated_at IS NOT NULL
                  AND ${FIRST_MONTH_FEEDBACK_WINDOW}
                ORDER BY COALESCE(r.user_id, r.id), pix_first DESC, a.activated_at, a.id
            )
            SELECT addon_id, account_id, restaurant_name, owner_phone, store_phone, pix_first
            FROM first_month
            ORDER BY pix_first DESC, current_period_ends_at, activated_at, addon_id
        `),
    ]);
    // The daily campaign ID is immutable; retries must not recreate its recipients.
    if (Number(prior.rows[0]?.total || 0) > 0 || !candidates.rows.length) return [];

    const coolingDown = await getRecentInvalidBlastPhones();
    const unique = new Set<string>();
    const eligible = candidates.rows.flatMap(row => {
        const phone = automationPhones(row, coolingDown)[0];
        if (!phone || unique.has(phone)) return [];
        unique.add(phone);
        return [{ phone, phones: automationPhones(row), accountId: row.account_id, message: PLUS_FIRST_MONTH_FEEDBACK_MESSAGE.replaceAll("{{Nome Restaurante}}", row.restaurant_name) }];
    });
    if (!eligible.length) return [];
    // Never request first-month feedback twice, even if the period end date changes.
    const priorFeedback = await query<{ phone: string; account_id?: string }>(
        `SELECT DISTINCT recipient.phone, NULL::text AS account_id
         FROM support_blast_recipients recipient
         JOIN support_blast_campaigns campaign ON campaign.id = recipient.campaign_id
         WHERE campaign.message = ANY($1::text[]) AND recipient.phone = ANY($2::text[])
           AND (recipient.status NOT IN ('failed','skipped_recent','pending','processing') OR
                (recipient.status IN ('pending','processing') AND campaign.status IN ('running','paused')))
         UNION
         SELECT NULL::text AS phone, COALESCE(owned.user_id, owned.id)::text AS account_id
         FROM whatsapp_outbound_messages outbound
         JOIN support_blast_campaigns campaign ON campaign.id::text = split_part(outbound.dedupe_key, ':', 4)
         JOIN restaurants owned ON owned.id = outbound.restaurant_id
         WHERE outbound.dedupe_key LIKE 'support:bulk:%' AND (outbound.status IN ('sending','sent') OR
              (outbound.status = 'failed' AND COALESCE(outbound.last_error, '') NOT IN
                  ('Contato já abordado.', 'Número não existe no WhatsApp.','Contato bloqueado.','Envio cancelado.')))
           AND campaign.message = ANY($1::text[])
           AND COALESCE(owned.user_id, owned.id)::text = ANY($3::text[])`,
        [PLUS_FIRST_MONTH_FEEDBACK_MESSAGES, [...new Set(eligible.flatMap(row => row.phones))], eligible.map(row => row.accountId)]
    );
    const alreadyContacted = new Set(priorFeedback.rows.map(row => row.phone));
    const contactedAccounts = new Set(priorFeedback.rows.map(row => row.account_id));
    const selected = eligible.filter(row => !contactedAccounts.has(row.accountId) && !row.phones.some(phone => alreadyContacted.has(phone))).map(({ phone, message }) => ({ phone, message }));
    return selected;
}

export async function getRecoveryPlan(day: string) {
    const candidates = await query<NewlyAbandoned>(
        `WITH clock AS (
            SELECT ${RECOVERY_CUTOFF} AS as_of
        ),
        completed AS (
            SELECT
                COALESCE(r.user_id::text, r.id::text) AS account_id,
                r.id AS restaurant_id,
                o.created_at
            FROM orders o
            JOIN restaurants r ON r.id = o.restaurant_id
            CROSS JOIN clock
            WHERE o.table_id IS NULL
              AND o.status = 'done'
              AND o.created_at >= clock.as_of - INTERVAL '30 days'
              AND o.created_at < clock.as_of
        ),
        qualified AS (
            SELECT account_id, MAX(created_at) AS last_done_at
            FROM completed
            GROUP BY account_id
            HAVING COUNT(DISTINCT (created_at AT TIME ZONE 'America/Sao_Paulo')::date) >= 2
               AND MAX(created_at) >= (SELECT as_of - INTERVAL '15 days' FROM clock)
               AND MAX(created_at) < (SELECT as_of - INTERVAL '14 days' FROM clock)
        ),
        activity AS (
            SELECT account_id, restaurant_id, MAX(created_at) AS last_restaurant_order
            FROM completed
            GROUP BY account_id, restaurant_id
        )
        SELECT DISTINCT ON (q.account_id)
            q.account_id,
            EXISTS (
                SELECT 1 FROM public.restaurant_addons addon
                JOIN public.restaurants owned ON owned.id = addon.restaurant_id
                WHERE COALESCE(owned.user_id, owned.id)::text = q.account_id
                  AND addon.product_key = 'ia_plus'
                  AND public.imenu_plus_has_access(addon, ${RECOVERY_CUTOFF})
            ) AS has_plus,
            COALESCE(NULLIF(BTRIM(r.name), ''), 'Restaurante') AS restaurant_name,
            u.raw_user_meta_data->>'phone' AS owner_phone, r.store_whatsapp AS store_phone
        FROM qualified q
        JOIN activity a ON a.account_id = q.account_id
        JOIN restaurants r ON r.id = a.restaurant_id
        LEFT JOIN auth.users u ON u.id = r.user_id
        ORDER BY q.account_id, a.last_restaurant_order DESC, r.created_at DESC`
    );

    const [plusChurnCandidates, singleDayCandidates, noOrderCandidates] = await Promise.all([
        getPlusChurnRecoveryCandidates().then(rows => ({ rows })),
        query<NewlyAbandoned>(`WITH clock AS (
SELECT ${RECOVERY_CUTOFF} AS as_of
), per_restaurant AS (
SELECT
    COALESCE(r.user_id::text, r.id::text) AS account_id,
    COALESCE(NULLIF(BTRIM(r.name), ''), 'Restaurante') AS restaurant_name,
    u.raw_user_meta_data->>'phone' AS owner_phone, r.store_whatsapp AS store_phone,
    EXISTS (
        SELECT 1 FROM public.restaurant_addons addon
        JOIN public.restaurants owned ON owned.id = addon.restaurant_id
        WHERE COALESCE(owned.user_id, owned.id) = COALESCE(r.user_id, r.id)
          AND addon.product_key = 'ia_plus'
          AND public.imenu_plus_has_access(addon, NOW())
    ) AS has_plus,
    MAX(o.created_at) AS last_order_at
FROM restaurants r
JOIN orders o ON o.restaurant_id = r.id
CROSS JOIN clock
LEFT JOIN auth.users u ON u.id = r.user_id
WHERE r.creation_step >= 4 AND r.first_time = false
  AND o.table_id IS NULL
  AND o.created_at >= clock.as_of - INTERVAL '14 days'
  AND o.created_at < clock.as_of
GROUP BY r.id, r.user_id, r.name, r.store_whatsapp, u.raw_user_meta_data
HAVING COUNT(DISTINCT (o.created_at AT TIME ZONE 'America/Sao_Paulo')::date) = 1
)
SELECT DISTINCT ON (account_id) account_id, restaurant_name, owner_phone, store_phone, has_plus
FROM per_restaurant
ORDER BY account_id, last_order_at DESC`),
        query<NewlyAbandoned>(`WITH clock AS (
SELECT ${RECOVERY_CUTOFF} AS as_of
)
SELECT DISTINCT ON (COALESCE(r.user_id, r.id))
COALESCE(r.user_id::text, r.id::text) AS account_id,
COALESCE(NULLIF(BTRIM(r.name), ''), 'Restaurante') AS restaurant_name,
u.raw_user_meta_data->>'phone' AS owner_phone, r.store_whatsapp AS store_phone
FROM restaurants r
CROSS JOIN clock
LEFT JOIN auth.users u ON u.id = r.user_id
WHERE r.creation_step >= 4 AND r.first_time = false
  AND r.onboarding_completed_at >= clock.as_of - INTERVAL '48 hours'
  AND r.onboarding_completed_at < clock.as_of - INTERVAL '24 hours'
  AND NOT EXISTS (
  SELECT 1 FROM orders o
  JOIN restaurants other ON other.id = o.restaurant_id
  WHERE COALESCE(other.user_id, other.id) = COALESCE(r.user_id, r.id)
  )
ORDER BY COALESCE(r.user_id, r.id), r.onboarding_completed_at DESC`),
    ]);

    const plans = [
        { kind: "abandoned_plus" as const, rows: plusChurnCandidates.rows, message: PLUS_ABANDONED_BLAST_MESSAGE },
        { kind: "abandoned_imenu" as const, rows: candidates.rows.filter(row => !row.has_plus), message: ABANDONED_BLAST_MESSAGE },
        { kind: "single_day" as const, rows: singleDayCandidates.rows, message: SINGLE_ORDER_DAY_RECOVERY_MESSAGE },
        { kind: "no_first_order" as const, rows: noOrderCandidates.rows, message: NO_FIRST_ORDER_RECOVERY_MESSAGE },
    ];
    const eligible = plans.reduce((total, plan) => total + plan.rows.length, 0);
    const accounts = [...new Set(plans.flatMap(plan => plan.rows.map(row => row.account_id)))];
    const gmv = await (
        accounts.length ? query<{ account_id: string; gmv_cents: number | string }>(
        `SELECT COALESCE(restaurant.user_id, restaurant.id)::text AS account_id,
                COALESCE(SUM(GREATEST(COALESCE(orders.subtotal_cents, 0), 0)), 0)::bigint AS gmv_cents
         FROM public.orders orders
         JOIN public.restaurants restaurant ON restaurant.id = orders.restaurant_id
         WHERE COALESCE(restaurant.user_id, restaurant.id)::text = ANY($1::text[])
           AND orders.status = 'done' AND orders.table_id IS NULL
           AND orders.created_at >= NOW() - INTERVAL '30 days'
         GROUP BY 1`, [accounts]
        ) : Promise.resolve({ rows: [] })
    );
    const gmvByAccount = new Map(gmv.rows.map(row => [row.account_id, Number(row.gmv_cents)]));
    const ranked = plans.flatMap(plan => plan.rows.map(row => {
        const ownerPhone = plan.kind === "abandoned_imenu" ? normalizeAutomationPhone(row.owner_phone) : null;
        const sharedPhone = ownerPhone !== null && ownerPhone === normalizeAutomationPhone(row.store_phone);
        return {
            ...row, kind: plan.kind, priority: CHURN_BLAST_AUTOMATIONS[plan.kind].priority, template: plan.message,
            gmv: gmvByAccount.get(row.account_id) || 0,
            sharedPhone,
        };
    })).sort((a, b) =>
        (a.priority ?? 0) - (b.priority ?? 0) ||
        Number(a.sharedPhone) - Number(b.sharedPhone) ||
        b.gmv - a.gmv || a.account_id.localeCompare(b.account_id)
    );
    const seenAccounts = new Set<string>();
    const uniquePhones = new Set<string>();
    const coolingDown = await getRecentInvalidBlastPhones();
    const recipients = ranked.flatMap(row => {
        const phone = automationPhones(row, coolingDown)[0];
        const group = row.kind === "abandoned_plus" ? "plus-lifecycle" : "recovery";
        const accountKey = group + ":" + row.account_id;
        const phoneKey = group + ":" + phone;
        if (!phone || seenAccounts.has(accountKey) || uniquePhones.has(phoneKey)) return [];
        seenAccounts.add(accountKey);
        uniquePhones.add(phoneKey);
        return [{ kind: row.kind, accountId: row.account_id, phone, message: row.message ?? row.template.replaceAll("{{Nome Restaurante}}", row.restaurant_name) }];
    });
    if (!recipients.length) {
        return { plans, eligible, recipients, sendable: [] };
    }

    // Only recovery-group history blocks recovery campaigns.
    const recoveryRecipients = recipients.filter(row => row.kind !== "abandoned_plus");
    const existing = recoveryRecipients.length ? await query<{ phone: string }>(
        `WITH recovery_campaigns AS (
             SELECT id FROM support_blast_campaigns WHERE message = ANY($3::text[])
         )
         SELECT DISTINCT phone FROM support_blast_recipients
         WHERE phone = ANY($1::text[])
           AND campaign_id IN (SELECT id FROM recovery_campaigns)
           AND (
               status IN ('pending', 'processing')
               OR (status = 'sent' AND sent_at >= NOW() - ($4::int * INTERVAL '1 day'))
           )
         UNION
         SELECT split_part(chat_id, '@', 1) AS phone
         FROM whatsapp_outbound_messages
         WHERE chat_id = ANY($2::text[])
           AND dedupe_key LIKE 'support:bulk:%'
           AND split_part(dedupe_key, ':', 4) IN (SELECT id::text FROM recovery_campaigns)
           AND status = 'sent'
           AND updated_at >= NOW() - ($4::int * INTERVAL '1 day')`,
        [recoveryRecipients.map(r => r.phone), recoveryRecipients.map(r => r.phone + "@c.us"),
            RECOVERY_MESSAGES, RECOVERY_COOLDOWN_DAYS]
    ) : { rows: [] };
    const blocked = new Set(existing.rows.map(row => row.phone));
    // Shared daily quota excludes Plus expiry recovery.
    // Include legacy campaign IDs so a mid-day release cannot double the quota.
    const campaignIds = [...plans.filter(plan => plan.kind !== "abandoned_plus").map(plan => dailyCampaignId(day, plan.kind)), dailyCampaignId(day, "abandoned")];
    const prior = await query<{ total: number | string }>(
        "SELECT COUNT(*)::int AS total FROM support_blast_recipients WHERE campaign_id = ANY($1::uuid[])",
        [campaignIds]
    );
    const remaining = Math.max(0, RECOVERY_DAILY_LIMIT - Number(prior.rows[0]?.total || 0));
    const eligibleRecipients = recipients.filter(recipient => recipient.kind === "abandoned_plus" || !blocked.has(recipient.phone));
    const sendable = [
        ...eligibleRecipients.filter(recipient => recipient.kind === "abandoned_plus"),
        ...eligibleRecipients.filter(recipient => recipient.kind !== "abandoned_plus").slice(0, remaining),
    ];

    return { plans, eligible, recipients, sendable };
}

const recoveryActivity = {
    abandoned_plus: "churned_plus",
    abandoned_imenu: "churned_imenu",
    single_day: "single_day",
    no_first_order: "not_activated",
} as const;

async function loadTodayRecoveryForecast(day: string) {
    const { sendable } = await getRecoveryPlan(day);
    return sendable;
}

let forecastInFlight: { day: string; recipients: ReturnType<typeof loadTodayRecoveryForecast> } | undefined;

export async function getTodayRecoveryForecast(activity: string) {
    const { day, hour } = brazilClock(new Date());
    if (hour >= 19) return null;
    // The four tables load concurrently. Share only the in-flight plan.
    if (forecastInFlight?.day !== day) {
        const recipients = loadTodayRecoveryForecast(day).finally(() => {
            if (forecastInFlight?.recipients === recipients) forecastInFlight = undefined;
        });
        forecastInFlight = { day, recipients };
    }
    const sendable = await forecastInFlight.recipients;
    return {
        day,
        accounts: new Set(sendable.filter(row => recoveryActivity[row.kind] === activity).map(row => row.accountId)),
    };
}
