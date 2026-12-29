import { query } from "@/lib/database/sql";
import { devPage, paged } from "./pagination";
import {
    ABANDONED_BLAST_MESSAGE,
    NO_FIRST_ORDER_RECOVERY_MESSAGE,
    PLUS_ABANDONED_BLAST_MESSAGE,
    PLUS_EXPIRY_BLAST_MESSAGES,
    SINGLE_ORDER_DAY_RECOVERY_MESSAGE,
} from "./abandonedBlast";
import { brazilClock, dailyCampaignId, getTodayRecoveryForecast } from "./abandonedBlastPlan";
import { PLUS_CHURN_EVENTS, RECOVERY_CUTOFF } from "./plusChurn";
import { PLUS_FIRST_MONTH_FEEDBACK_MESSAGES } from "./plusFeedbackBlast";
import { formatSignupOrigin } from "@/lib/analytics/signupOrigin";

const CRM_PAGE_SIZE = 10;

// Payouts store the cutoff and verified totals, but do not store the order IDs.
const LAST_PAYOUT_ORDER = `(
    SELECT CASE
        WHEN modern.last_order_at IS NULL THEN legacy.last_order_at
        WHEN legacy.last_order_at IS NULL OR modern.last_order_at = legacy.last_order_at
            THEN modern.last_order_at
    END
    FROM (
        SELECT COALESCE(MAX(previous.created_at), '-infinity'::timestamptz) AS cutoff_at
        FROM payouts previous
        WHERE previous.restaurant_id=p.restaurant_id AND previous.created_at<p.created_at
    ) boundary
    LEFT JOIN LATERAL (
        SELECT MAX(o.created_at) AS last_order_at
        FROM orders o
        WHERE o.restaurant_id=p.restaurant_id
          AND o.payment_method='pix' AND o.payment_ref ~ '^[0-9]+$'
          AND o.status IN ('paid','preparing','delivering','done')
          AND o.created_at <= p.created_at
          AND GREATEST(o.created_at, COALESCE(o.payment_paid_at,o.created_at)) > boundary.cutoff_at
          AND GREATEST(o.created_at, COALESCE(o.payment_paid_at,o.created_at)) <= p.created_at
        HAVING COUNT(*)=p.order_count AND SUM(o.total_cents)=p.gross_cents
    ) modern ON TRUE
    -- Payzu batches used order creation time and a fixed fee of 10 cents per order.
    LEFT JOIN LATERAL (
        SELECT MAX(o.created_at) AS last_order_at
        FROM orders o
        WHERE p.payzu_fee_cents=p.order_count::bigint*10
          AND o.restaurant_id=p.restaurant_id
          AND o.payment_method='pix' AND o.payment_ref ~* '^(PAYZU|PIX)'
          AND o.status IN ('paid','preparing','delivering','done')
          AND o.created_at > boundary.cutoff_at AND o.created_at <= p.created_at
        HAVING COUNT(*)=p.order_count AND SUM(o.total_cents)=p.gross_cents
    ) legacy ON TRUE
    WHERE p.order_count > 0 AND p.gross_cents > 0
)`;

const PAID = `EXISTS(SELECT 1 FROM restaurant_addons a JOIN restaurant_addon_payments p ON p.addon_id=a.id
    WHERE a.restaurant_id=r.id AND p.amount_cents>0 AND p.paid_at IS NOT NULL
    AND UPPER(p.status) IN ('CONFIRMED','RECEIVED','RECEIVED_IN_CASH','PAID','COMPLETED','APPROVED'))
    OR EXISTS(SELECT 1 FROM restaurant_addons a WHERE a.restaurant_id=r.id AND a.activated_at IS NOT NULL
        AND UPPER(a.payzu_payment_status) IN ('PAID','COMPLETED','CONFIRMED'))`;
const PLUS_SINCE = `(SELECT MIN(a.activated_at) FROM restaurant_addons a WHERE a.restaurant_id=r.id AND a.product_key='ia_plus')`;
const PLUS = `EXISTS(SELECT 1 FROM restaurant_addons a WHERE a.restaurant_id=r.id AND a.product_key='ia_plus'
    AND (a.status='active' OR (a.status IN ('canceled','past_due') AND a.current_period_ends_at>NOW())))`;



const LAST_SUPPORT_JOIN = `LEFT JOIN LATERAL (
    SELECT c.id AS conversation_id, c.mode, c.phone, message.body AS last_message, message.created_at AS last_message_at
    FROM support_conversations c
    JOIN LATERAL (
        SELECT sm.id, sm.body, sm.created_at
        FROM support_messages sm
        WHERE sm.conversation_id=c.id AND (sm.direction='inbound' OR sm.send_status='sent')
        ORDER BY sm.created_at DESC, sm.id DESC LIMIT 1
    ) message ON TRUE
    WHERE c.restaurant_id=r.id AND c.chat_id NOT LIKE 'imenu-blast:%'
    ORDER BY message.created_at DESC, message.id DESC LIMIT 1
) support ON TRUE`;

const ACCOUNT = "COALESCE(r.user_id,r.id)";
const OWNED_ACCOUNT = "COALESCE(owned.user_id,owned.id)";
const PURCHASE_DAY = "(o.created_at AT TIME ZONE 'America/Sao_Paulo')::date";
// Use grouped account ID sets so pagination and counts do not run per-row scans.
// The recovery sets match the daily 19:00 SP eligibility snapshot.
const ACCOUNT_PLUS = [
    ACCOUNT + " IN (SELECT " + OWNED_ACCOUNT + " FROM restaurant_addons addon",
    "JOIN restaurants owned ON owned.id=addon.restaurant_id",
    "WHERE addon.product_key = 'ia_plus'",
    "AND (addon.status='active' OR (addon.status IN ('canceled','past_due') AND addon.current_period_ends_at>NOW())))",
].join(" ");
const doneOrders = (asOf: string, having: string) => [
    ACCOUNT + " IN (SELECT " + OWNED_ACCOUNT + " FROM orders o JOIN restaurants owned ON owned.id=o.restaurant_id",
    "WHERE o.table_id IS NULL AND o.status='done'",
    "AND o.created_at >= " + asOf + " - INTERVAL '30 days' AND o.created_at < " + asOf,
    "GROUP BY " + OWNED_ACCOUNT + " HAVING " + having + ")",
].join(" ");
const ABANDONED = doneOrders(RECOVERY_CUTOFF, [
    "COUNT(DISTINCT " + PURCHASE_DAY + ") >= 2",
    "AND MAX(o.created_at) >= " + RECOVERY_CUTOFF + " - INTERVAL '15 days'",
    "AND MAX(o.created_at) < " + RECOVERY_CUTOFF + " - INTERVAL '14 days'",
].join(" "));
const SINGLE_DAY_ACTIVITY = `
    SELECT ${OWNED_ACCOUNT} AS account_id, MAX(o.created_at) AS event_at
    FROM restaurants owned JOIN orders o ON o.restaurant_id=owned.id
    WHERE owned.creation_step>=4 AND owned.first_time=false
      AND o.table_id IS NULL AND o.created_at >= ${RECOVERY_CUTOFF} - INTERVAL '14 days'
      AND o.created_at < ${RECOVERY_CUTOFF}
    GROUP BY owned.id, ${OWNED_ACCOUNT}
    HAVING COUNT(DISTINCT ${PURCHASE_DAY})=1
`;
const ACTIVITY: Record<string, string> = {
    active: doneOrders("NOW()", [
        "COUNT(DISTINCT " + PURCHASE_DAY + ") >= 2",
        "AND COUNT(DISTINCT " + PURCHASE_DAY + ") FILTER (WHERE o.created_at >= NOW() - INTERVAL '14 days') >= 1",
    ].join(" ")),
    active_customers: [
        ACCOUNT + " IN (SELECT " + OWNED_ACCOUNT + " FROM orders o JOIN restaurants owned ON owned.id=o.restaurant_id",
        "CROSS JOIN LATERAL (SELECT regexp_replace(COALESCE(o.customer_phone,''),'[^0-9]','','g') AS digits) raw",
        "CROSS JOIN LATERAL (SELECT CASE WHEN raw.digits LIKE '55%' AND length(raw.digits) IN (12,13)",
        "THEN substring(raw.digits FROM 3) ELSE raw.digits END AS phone) normalized",
        "WHERE o.table_id IS NULL",
        "AND o.status IS DISTINCT FROM 'canceled' AND o.status IS DISTINCT FROM 'pending_online_payment'",
        "AND o.created_at >= NOW() - INTERVAL '30 days' AND o.created_at < NOW()",
        "GROUP BY " + OWNED_ACCOUNT,
        "HAVING COUNT(*) FILTER (WHERE length(normalized.phone) >= 10) >= 4",
        "AND COUNT(DISTINCT normalized.phone) FILTER (WHERE length(normalized.phone) >= 10) >= 4)",
    ].join(" "),
    abandoned_plus: "(" + ABANDONED + " AND " + ACCOUNT_PLUS + ")",
    abandoned_imenu: "(" + ABANDONED + " AND NOT " + ACCOUNT_PLUS + ")",
    single_day: `${ACCOUNT} IN (SELECT account_id FROM (${SINGLE_DAY_ACTIVITY}) single_day)`,
    no_first_order: [
        ACCOUNT + " IN (SELECT " + OWNED_ACCOUNT + " FROM restaurants owned",
        "WHERE owned.creation_step>=4 AND owned.first_time=false",
        "AND owned.onboarding_completed_at >= " + RECOVERY_CUTOFF + " - INTERVAL '48 hours'",
        "AND owned.onboarding_completed_at < " + RECOVERY_CUTOFF + " - INTERVAL '24 hours'",
        "AND NOT EXISTS (SELECT 1 FROM orders o JOIN restaurants other ON other.id=o.restaurant_id",
        "WHERE COALESCE(other.user_id,other.id)=" + OWNED_ACCOUNT + "))",
    ].join(" "),
};

const CHURN_PERIOD_BOUNDS = `WITH churn_bounds AS (
    SELECT $2::date::timestamp AT TIME ZONE 'America/Sao_Paulo' AS start_at,
           LEAST(NOW(), ($3::date + 1)::timestamp AT TIME ZONE 'America/Sao_Paulo') AS end_at
)`;

const CHURN_ACTIVITY = {
    churned_plus: PLUS_CHURN_EVENTS,
    churned_imenu: `
        WITH daily_orders AS (
            SELECT DISTINCT ON (${OWNED_ACCOUNT}, ${PURCHASE_DAY})
                ${OWNED_ACCOUNT} AS account_id, owned.id AS restaurant_id, o.created_at AS last_order_at,
                MIN(o.created_at) OVER (PARTITION BY ${OWNED_ACCOUNT}, ${PURCHASE_DAY}) AS first_order_at
            FROM orders o
            JOIN restaurants owned ON owned.id = o.restaurant_id
            CROSS JOIN churn_bounds bounds
            WHERE o.table_id IS NULL AND o.status = 'done'
              AND o.created_at >= bounds.start_at - INTERVAL '30 days'
              AND o.created_at < bounds.end_at
            ORDER BY ${OWNED_ACCOUNT}, ${PURCHASE_DAY}, o.created_at DESC, o.id
        ), activity_gaps AS (
            SELECT account_id, restaurant_id, last_order_at + INTERVAL '14 days' AS churned_at,
                   LAG(last_order_at) OVER account_days AS previous_day_order,
                   LEAD(first_order_at) OVER account_days AS next_order
            FROM daily_orders
            WINDOW account_days AS (PARTITION BY account_id ORDER BY last_order_at)
        )
        SELECT DISTINCT ON (account_id) restaurant_id, churned_at AS event_at
        FROM activity_gaps CROSS JOIN churn_bounds bounds
        WHERE churned_at >= bounds.start_at AND churned_at < bounds.end_at
          AND previous_day_order >= churned_at - INTERVAL '30 days'
          AND (next_order IS NULL OR next_order > churned_at)
        ORDER BY account_id, churned_at DESC, restaurant_id
    `,
    not_activated: `
        SELECT DISTINCT ON (${OWNED_ACCOUNT})
               owned.id AS restaurant_id, owned.onboarding_completed_at AS event_at
        FROM restaurants owned CROSS JOIN churn_bounds bounds
        WHERE owned.creation_step >= 4 AND owned.first_time = false
          AND owned.onboarding_completed_at >= bounds.start_at
          AND owned.onboarding_completed_at < bounds.end_at
          AND owned.onboarding_completed_at < NOW() - INTERVAL '24 hours'
          AND NOT EXISTS (
              SELECT 1 FROM orders o JOIN restaurants other ON other.id = o.restaurant_id
              WHERE COALESCE(other.user_id, other.id) = ${OWNED_ACCOUNT}
          )
        ORDER BY ${OWNED_ACCOUNT}, owned.onboarding_completed_at DESC, owned.id
    `,
};

function isCalendarDate(value: string): boolean {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
    const parsed = new Date(value + "T00:00:00Z");
    return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

const CHURN_BLAST_TEMPLATES = {
    churned_plus: [PLUS_ABANDONED_BLAST_MESSAGE, ...PLUS_EXPIRY_BLAST_MESSAGES],
    churned_imenu: [ABANDONED_BLAST_MESSAGE],
    single_day: [SINGLE_ORDER_DAY_RECOVERY_MESSAGE],
    not_activated: [NO_FIRST_ORDER_RECOVERY_MESSAGE],
};

export function normalizedBlastMessage(message: string): string {
    return message.trim().replace(/\s+/g, " ");
}

export function blastMessagePattern(message: string): string {
    return "^" + message.split("{{Nome Restaurante}}")
        .map(part => part.replace(/[.*+?^$(){}|[\]\\]/g, "\\$&")).join(".{1,200}") + "$";
}

export function churnBlastJoin(templatesParam: number, patternsParam?: number, plusRecovery = false): string {
    const feedback = patternsParam === undefined;
    // Keep legacy pre-expiry reminders and recovery history within this paid cycle.
    const sameExpiry = (source: string) => plusRecovery
        ? `AND (${source}.created_at AT TIME ZONE 'America/Sao_Paulo')::date
               - (churn.event_at AT TIME ZONE 'America/Sao_Paulo')::date BETWEEN -1 AND 3`
        : "";
    return `LEFT JOIN LATERAL (
    WITH contact_phones AS (
        SELECT DISTINCT CASE
            WHEN digits ~ '^55[0-9]{10,11}$' THEN digits
            WHEN digits ~ '^0055[0-9]{10,11}$' THEN SUBSTRING(digits FROM 3)
            WHEN digits ~ '^055[0-9]{10,11}$' THEN SUBSTRING(digits FROM 2)
            WHEN digits ~ '^[0-9]{10,11}$' THEN '55' || digits
        END AS phone
        FROM restaurants owned
        CROSS JOIN LATERAL (VALUES (owned.phone), (u.raw_user_meta_data->>'phone')) contact(raw)
        CROSS JOIN LATERAL (SELECT regexp_replace(COALESCE(contact.raw, ''), '[^0-9]', '', 'g') AS digits) normalized
        WHERE owned.id = r.id OR owned.user_id = r.user_id
    ), matching_campaigns AS (
        SELECT campaign.id, campaign.status
        FROM support_blast_campaigns campaign
        WHERE ${feedback
            ? `campaign.sender = 'support' AND campaign.message = ANY($${templatesParam}::text[])
              AND campaign.created_at <= churn.event_at`
            : `campaign.sender = 'blast'
              AND regexp_replace(BTRIM(campaign.message), '\\s+', ' ', 'g') = ANY($${templatesParam}::text[])`}
        ${sameExpiry("campaign")}
    ), history AS (
        SELECT CASE
            WHEN recipient.status = 'pending' AND campaign.status = 'paused' THEN 'paused'
            WHEN recipient.status = 'pending' THEN 'scheduled'
            ELSE recipient.status
        END AS status,
        CASE
            WHEN recipient.status = 'sent' THEN recipient.sent_at
            WHEN recipient.status = 'pending' THEN recipient.scheduled_at
            ELSE recipient.attempted_at
        END AS event_at,
        COALESCE(recipient.sent_at, recipient.attempted_at, recipient.scheduled_at, recipient.created_at) AS sort_at,
        recipient.error
        FROM matching_campaigns campaign
        JOIN support_blast_recipients recipient ON recipient.campaign_id = campaign.id
        WHERE (
            recipient.phone IN (SELECT phone FROM contact_phones)
            OR EXISTS (
                SELECT 1 FROM whatsapp_outbound_messages outbound
                WHERE ${feedback
                    ? `outbound.dedupe_key = 'support:bulk:support:' || campaign.id::text || ':' || outbound.restaurant_id::text
                      AND EXISTS (
                          SELECT 1 FROM restaurants contacted
                          WHERE contacted.id = outbound.restaurant_id
                            AND (contacted.id = r.id OR contacted.user_id = r.user_id)
                      )`
                    : `outbound.dedupe_key =
                        'support:bulk:abandoned:' || campaign.id::text || ':' || COALESCE(r.user_id, r.id)::text`}
                  AND outbound.chat_id = recipient.phone || '@c.us'
            )
        ) AND (
            recipient.status IN ('sent', 'failed', 'cancelled', 'skipped_60d', 'skipped_recent', 'skipped_reactivated')
            OR (recipient.status IN ('pending', 'processing') AND campaign.status IN ('running', 'paused'))
        )
        ${feedback ? `UNION ALL
        SELECT 'sent', COALESCE(outbound.sent_at, outbound.updated_at),
               COALESCE(outbound.sent_at, outbound.updated_at), NULL::text
        FROM matching_campaigns campaign
        JOIN restaurants contacted ON (contacted.id = r.id OR contacted.user_id = r.user_id)
        JOIN whatsapp_outbound_messages outbound
          ON outbound.dedupe_key = 'support:bulk:support:' || campaign.id::text || ':' || contacted.id::text
         AND outbound.restaurant_id = contacted.id
         AND outbound.status = 'sent'
        ` : `UNION ALL
        SELECT 'sent', message.created_at, message.created_at, NULL::text
        FROM support_messages message
        JOIN support_conversations c ON c.id = message.conversation_id
        WHERE c.chat_id LIKE 'imenu-blast:%' AND message.direction = 'outbound'
          AND message.send_status = 'sent' AND message.dedupe_key IS NULL
          ${sameExpiry("message")}
          AND regexp_replace(BTRIM(message.body), '\\s+', ' ', 'g') ~ ANY($${patternsParam}::text[])
          AND (c.phone IN (SELECT phone FROM contact_phones)
               OR EXISTS (
                   SELECT 1 FROM restaurants contacted
                   WHERE contacted.id = c.restaurant_id
                     AND (contacted.id = r.id OR contacted.user_id = r.user_id)
               ))`}
    )
    SELECT status, event_at, error
    FROM history
    ORDER BY ${feedback ? "(status = 'sent') DESC, " : ""}sort_at DESC NULLS LAST, (status = 'sent') DESC
    LIMIT 1
) ${feedback ? "feedback_blast" : "churn_blast"} ON TRUE`;
}

// The WhatsApp address can differ from the queued phone. Verify sends independently
// of phone and template text using the scheduler's campaign ID for each visible row.
async function getSentPlusRecoveries(page: { id: string; recovery_day: string }[]) {
    const targets = page.filter(row => row.recovery_day);
    if (!targets.length) return new Map<string, string>();
    const { rows } = await query<{ restaurant_id: string; sent_at: string }>(`
        SELECT target.restaurant_id, MAX(COALESCE(outbound.sent_at, outbound.updated_at)) AS sent_at
        FROM unnest($1::uuid[], $2::uuid[]) AS target(restaurant_id, campaign_id)
        JOIN whatsapp_outbound_messages outbound
          ON outbound.restaurant_id = target.restaurant_id
         AND outbound.dedupe_key LIKE 'support:bulk:abandoned:' || target.campaign_id::text || ':%'
         AND outbound.status = 'sent'
        GROUP BY target.restaurant_id
    `, [targets.map(row => row.id), targets.map(row => dailyCampaignId(row.recovery_day, "abandoned_plus"))]);
    return new Map(rows.map(row => [row.restaurant_id, row.sent_at]));
}

export async function getCrm(params: URLSearchParams) {
    const page = devPage(params);
    const id = params.get("restaurant_id");
    if (id) {
        if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) throw new Error("Restaurante inválido.");
        const section = params.get("section");
        if (section === "payments" || section === "payouts") {
            const from = section === "payments" ? "restaurant_addon_payments p JOIN restaurant_addons a ON a.id=p.addon_id" : "payouts p";
            const condition = section === "payments" ? "a.restaurant_id=$1" : "p.restaurant_id=$1";
            const columns = section === "payments" ? "p.id,p.amount_cents,p.status,p.paid_at,p.created_at,p.billing_type,a.product_key" : `p.id,p.amount_cents,p.status,p.paid_at,p.created_at,p.failure_reason,${LAST_PAYOUT_ORDER} AS last_order_at`;
            const [rows, count] = await Promise.all([
                query(`SELECT ${columns} FROM ${from} WHERE ${condition} ORDER BY p.created_at DESC,p.id LIMIT $2 OFFSET $3`, [id, CRM_PAGE_SIZE, page * CRM_PAGE_SIZE]),
                query<{ total: number }>(`SELECT COUNT(*)::int total FROM ${from} WHERE ${condition}`, [id]),
            ]);
            return paged(rows.rows, count.rows[0].total, page, CRM_PAGE_SIZE);
        }
        const [restaurant, metrics, analysis] = await Promise.all([
            query(`SELECT r.id,r.name,r.url_slug,r.created_at,COALESCE(NULLIF(TRIM(u.raw_user_meta_data->>'phone'),''),r.phone) phone,r.store_whatsapp AS store_phone,
                COALESCE(NULLIF(TRIM(u.raw_user_meta_data->>'phone'),''),NULLIF(TRIM(r.phone),'')) AS owner_phone,(${PLUS_SINCE}) AS plus_since,r.payment_info,r.payment_info_type,u.email,
                r.creation_step,r.first_time,r.onboarding_completed_at,r.address->>'city' AS city,r.address->>'state' AS state,
                r.pickup_enabled,r.delivery_disabled,r.preorder_only,u.raw_app_meta_data->'signup_origin' AS signup_origin,
                (${PAID}) AS has_paid,(${PLUS}) AS plus,support.conversation_id AS support_conversation_id,support.mode AS support_mode,support.phone AS support_phone,support.last_message,support.last_message_at FROM restaurants r LEFT JOIN auth.users u ON u.id=r.user_id ${LAST_SUPPORT_JOIN} WHERE r.id=$1`, [id]),
            query(`SELECT COUNT(*)::int orders,COALESCE(SUM(total_cents),0)::bigint gmv_cents,
                COALESCE(SUM(total_cents) FILTER(WHERE payment_method IN ('pix','cartao')),0)::bigint online_cents,
                COALESCE(SUM(total_cents) FILTER(WHERE created_at >= date_trunc('month',NOW() AT TIME ZONE 'America/Sao_Paulo') AT TIME ZONE 'America/Sao_Paulo'),0)::bigint monthly_gmv_cents
                FROM orders WHERE restaurant_id=$1 AND status IS DISTINCT FROM 'canceled' AND status IS DISTINCT FROM 'pending_online_payment'`, [id]),
            query(`SELECT id,finished_at,result->'report'->'potential_estimate' AS potential,
                COALESCE(result->'report'->>'summary',result->>'summary') AS summary
                FROM ia_vendas_runs WHERE restaurant_id=$1 AND kind='analysis' AND status='completed'
                ORDER BY created_at DESC LIMIT 1`, [id]),
        ]);
        const row = restaurant.rows[0];
        if (!row) return { restaurant: null, metrics: metrics.rows[0], analysis: analysis.rows[0] || null };
        const { signup_origin, ...profile } = row;
        return { restaurant: { ...profile, origin: formatSignupOrigin(signup_origin) }, metrics: metrics.rows[0], analysis: analysis.rows[0] || null };
    }
    const paidOnly = params.get("paid") === "1";
    const search = params.get("q")?.trim().slice(0, 200) || "";
    const plan = params.get("plan");
    const activityKey = params.get("activity") || "";
    const isChurn = Object.hasOwn(CHURN_ACTIVITY, activityKey);
    const hasChurnDate = activityKey === "churned_imenu" || activityKey === "churned_plus";
    const includeBlast = params.get("includeBlast") === "1";
    const churnJoin = isChurn
        ? `JOIN (${CHURN_ACTIVITY[activityKey as keyof typeof CHURN_ACTIVITY]}) churn ON churn.restaurant_id=r.id`
        : activityKey === "single_day" && includeBlast
            ? `JOIN (
                SELECT account_id, MAX(event_at) AS event_at
                FROM (${SINGLE_DAY_ACTIVITY}) single_day GROUP BY account_id
            ) churn ON churn.account_id=${ACCOUNT}`
            : "";
    const activity = activityKey === "churned_imenu" ? `NOT ${ACCOUNT_PLUS}`
        : !churnJoin && Object.hasOwn(ACTIVITY, activityKey) ? ACTIVITY[activityKey] : undefined;
    const startDate = params.get("startDate") || "";
    const endDate = params.get("endDate") || "";
    if (isChurn && (!isCalendarDate(startDate) || !isCalendarDate(endDate) || startDate > endDate)) {
        return paged([], 0, page, CRM_PAGE_SIZE);
    }
    const bounds = isChurn ? CHURN_PERIOD_BOUNDS : "";
    const listParams = isChurn ? [search, startDate, endDate] : [search];
    const limit = listParams.length + 1;
    const offset = limit + 1;
    const blastTemplates = includeBlast && Object.hasOwn(CHURN_BLAST_TEMPLATES, activityKey)
        ? CHURN_BLAST_TEMPLATES[activityKey as keyof typeof CHURN_BLAST_TEMPLATES].map(normalizedBlastMessage)
        : null;
    const rowParams: (string | number | string[])[] = [...listParams, CRM_PAGE_SIZE, page * CRM_PAGE_SIZE];
    const includeFeedback = includeBlast && activityKey === "churned_plus";
    const recoveryDay = "(churn.event_at AT TIME ZONE 'America/Sao_Paulo')::date + 3";
    if (blastTemplates) rowParams.push(blastTemplates, blastTemplates.map(blastMessagePattern));
    if (includeFeedback) rowParams.push([...PLUS_FIRST_MONTH_FEEDBACK_MESSAGES]);
    const conditions = [
        `($1='' OR r.name ILIKE '%'||$1||'%' OR u.email ILIKE '%'||$1||'%' OR r.phone ILIKE '%'||$1||'%' OR r.store_whatsapp ILIKE '%'||$1||'%' OR u.raw_user_meta_data->>'phone' ILIKE '%'||$1||'%')`,
        ...(paidOnly ? [`(${PAID})`] : []),
        ...(plan === "plus" ? [`(${PLUS})`] : plan === "historical" ? [`(${PAID}) AND NOT (${PLUS})`] : plan === "free" ? [`NOT (${PAID})`] : []),
        ...(activity ? [activity] : []),
    ];
    const where = conditions.join(" AND ");
    // Only allow known SQL expressions; sorting must happen before LIMIT/OFFSET.
    const sortColumns: Record<string, string> = {
        name: "LOWER(r.name)",
        status: `CASE WHEN (${PLUS}) THEN 2 WHEN (${PAID}) THEN 1 ELSE 0 END`,
        store: "NULLIF(BTRIM(r.store_whatsapp), '')",
        owner: "COALESCE(NULLIF(BTRIM(u.raw_user_meta_data->>'phone'), ''), NULLIF(BTRIM(r.phone), ''))",
        created: "r.created_at",
        ...(hasChurnDate ? { churned_at: "churn.event_at" } : {}),
        gmv: "gmv.gmv_cents",
        last_message: "support.last_message_at",
    };
    const sortKey = params.get("sort") || "";
    const sortColumn = Object.prototype.hasOwnProperty.call(sortColumns, sortKey) ? sortColumns[sortKey] : null;
    const direction = params.get("direction") === "asc" ? "ASC" : "DESC";
    const orderBy = sortColumn ? `${sortColumn} ${direction} NULLS LAST, r.id`
        : churnJoin ? "churn.event_at DESC, r.id" : "r.created_at DESC,r.id";
    const from = `FROM restaurants r LEFT JOIN auth.users u ON u.id=r.user_id ${churnJoin}`;
    const [rows, count, forecast] = await Promise.all([
        query(`${bounds} SELECT r.id,r.name,r.url_slug,r.created_at,COALESCE(NULLIF(TRIM(u.raw_user_meta_data->>'phone'),''),r.phone) phone,r.store_whatsapp AS store_phone,
            COALESCE(NULLIF(TRIM(u.raw_user_meta_data->>'phone'),''),NULLIF(TRIM(r.phone),'')) AS owner_phone,(${PLUS_SINCE}) AS plus_since,u.email,(${PAID}) AS has_paid,(${PLUS}) AS plus,
            COALESCE(gmv.gmv_cents,0) AS gmv_cents,support.conversation_id AS support_conversation_id,support.mode AS support_mode,support.phone AS support_phone,support.last_message,support.last_message_at
            ${hasChurnDate ? ",churn.event_at AS churned_at" : ""}
            ${blastTemplates ? ",churn_blast.status AS blast_status,churn_blast.event_at AS blast_at,churn_blast.error AS blast_error,COALESCE(r.user_id,r.id)::text AS blast_account_id" : ""}
            ${includeFeedback ? `,feedback_blast.status AS feedback_blast_status,feedback_blast.event_at AS feedback_blast_at,feedback_blast.error AS feedback_blast_error,
                (${recoveryDay})::text AS recovery_day,
                ((${recoveryDay}) + TIME '19:00') AT TIME ZONE 'America/Sao_Paulo' AS recovery_due_at` : ""}
            ${from}
            LEFT JOIN LATERAL (
                SELECT COALESCE(SUM(o.total_cents),0)::bigint AS gmv_cents
                FROM orders o WHERE o.restaurant_id=r.id
                  AND o.status IS DISTINCT FROM 'canceled'
                  AND o.status IS DISTINCT FROM 'pending_online_payment'
            ) gmv ON true
            ${LAST_SUPPORT_JOIN}
            ${blastTemplates ? churnBlastJoin(offset + 1, offset + 2, includeFeedback) : ""}
            ${includeFeedback ? churnBlastJoin(offset + 3) : ""}
            WHERE ${where}
            ORDER BY ${orderBy} LIMIT $${limit} OFFSET $${offset}`, rowParams),
        query<{ total: number }>(`${bounds} SELECT COUNT(*)::int total ${from} WHERE ${where}`, listParams),
        blastTemplates ? getTodayRecoveryForecast(activityKey).catch(error => {
            console.error("[CHURN_BLAST_FORECAST]", error);
            return null;
        }) : null,
    ]);
    const sentRecoveries = includeFeedback ? await getSentPlusRecoveries(rows.rows) : null;
    const now = Date.now();
    const results = blastTemplates ? rows.rows.map(({ blast_account_id, recovery_day, recovery_due_at, ...row }) => {
        const sentAt = sentRecoveries?.get(row.id);
        if (sentAt) return { ...row, blast_status: "sent", blast_at: sentAt, blast_error: null };
        if (!row.blast_status && recovery_due_at && new Date(recovery_due_at).getTime() > now) {
            return { ...row, blast_status: "expected", blast_at: recovery_due_at };
        }
        const hasTodayStatus = row.blast_at && brazilClock(new Date(row.blast_at)).day === forecast?.day;
        return forecast?.accounts.has(blast_account_id) && !hasTodayStatus
            ? { ...row, blast_status: "predicted", blast_at: null, blast_error: null }
            : row;
    }) : rows.rows;
    return paged(results, count.rows[0].total, page, CRM_PAGE_SIZE);
}
