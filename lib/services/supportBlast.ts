import { automationPhones, resolveAutomationRecipient, type AutomationContact } from "@/lib/services/automationRecipient";
import { getRecentInvalidBlastPhones, INVALID_BLAST_PHONE_ERROR } from "@/lib/services/supportBlastCooldown";
import { isSupportContactExcluded } from "@/lib/services/supportExclusions";
import { randomUUID } from "node:crypto";
import { PLUS_CHECKOUT_RECOVERY_MESSAGE, checkoutRecoveryCampaignId, getCheckoutRecoveryCandidates, getFreeCheckoutRestaurants, isCheckoutRecoveryEnabled, isCheckoutRecoveryReady, type CheckoutRecoveryCandidate } from "@/lib/dev/plusCheckoutRecovery";
import { SALES_POTENTIAL_BLAST_MESSAGE, buildSalesPotentialBlastMessage, getSalesPotentialBlastCandidates, meetsSalesPotentialBlastMinimum, ANALYSIS_OUTREACH_MESSAGE, buildAnalysisOutreachMessage, getAnalysisOutreachCandidates, isAnalysisOutreachEnabled, meetsAnalysisOutreachMinimum } from "@/lib/dev/analysisOutreach";
import { ABANDONED_BLAST_MESSAGE, LEGACY_PLUS_ABANDONED_BLAST_MESSAGE, PLUS_ABANDONED_BLAST_MESSAGE, PLUS_EXPIRY_BLAST_MESSAGES, SINGLE_ORDER_DAY_RECOVERY_MESSAGE, NO_FIRST_ORDER_RECOVERY_MESSAGE, RECOVERY_DAILY_LIMIT, RECOVERY_COOLDOWN_DAYS, RECOVERY_MESSAGES, PLUS_CHURN_MESSAGES, ABANDONED_MESSAGES } from "@/lib/dev/abandonedBlast";
import { getPlusChurnRecoveryCandidates } from "@/lib/dev/plusChurn";
import { FIRST_MONTH_FEEDBACK_WINDOW } from "@/lib/dev/abandonedBlastPlan";
import { PLUS_FIRST_MONTH_FEEDBACK_MESSAGES, PLUS_CONVERSION_MESSAGE_COOLDOWN_DAYS } from "@/lib/dev/plusFeedbackBlast";
import { PLUS_ACTIVATION_MESSAGE, PLUS_ACTIVATION_KEY_PREFIX, getPlusActivationCandidates } from "@/lib/dev/plusActivationBlast";
import { MANUAL_BLAST_COOLDOWN_DAYS } from "@/lib/dev/supportBulk";
import { query, withTransaction } from "@/lib/database/sql";
import { createSupabaseServerClient } from "@/lib/database/supabaseServerClient";
import {
    checkWahaPhoneExists,
    isWahaHttpErrorStatus,
    sendWahaText,
    sendWahaImage,
    sendWahaVideo,
} from "@/lib/services/wahaClient";

export type BlastRecipientInput = { phone: string; message: string };

const PLUS_OUTREACH_MESSAGES = [
    ANALYSIS_OUTREACH_MESSAGE, PLUS_CHECKOUT_RECOVERY_MESSAGE,
];
const PLUS_LIFECYCLE_MESSAGES = [...PLUS_CHURN_MESSAGES, ...PLUS_FIRST_MONTH_FEEDBACK_MESSAGES, SALES_POTENTIAL_BLAST_MESSAGE, PLUS_ACTIVATION_MESSAGE];
const AUTOMATIC_GROUP_MESSAGES = [...RECOVERY_MESSAGES, ...PLUS_OUTREACH_MESSAGES, ...PLUS_LIFECYCLE_MESSAGES];

export type BlastCooldownGroup = "recovery" | "plus-analysis" | "plus-checkout" | "manual";

export async function hasRecentGroupBlast(group: BlastCooldownGroup, phone: string, restaurantIds: string[]) {
    const messages = group === "recovery" ? RECOVERY_MESSAGES
        : group === "plus-analysis" ? [ANALYSIS_OUTREACH_MESSAGE]
        : group === "plus-checkout" ? [PLUS_CHECKOUT_RECOVERY_MESSAGE] : AUTOMATIC_GROUP_MESSAGES;
    const days = group === "recovery" ? RECOVERY_COOLDOWN_DAYS
        : group === "plus-analysis" || group === "plus-checkout" ? PLUS_CONVERSION_MESSAGE_COOLDOWN_DAYS : MANUAL_BLAST_COOLDOWN_DAYS;
    const recent = await query(
        `WITH group_campaigns AS (
            SELECT id FROM support_blast_campaigns WHERE message = ANY($5::text[])
            UNION
            SELECT c.id FROM support_blast_campaigns c
            JOIN whatsapp_outbound_messages credited
              ON split_part(credited.dedupe_key, ':', 4)=c.id::text
            WHERE $4='plus-analysis' AND credited.status='sent'
              AND credited.context->>'analysis_outreach_credit_run_id' IS NOT NULL
        )
        SELECT 1 FROM whatsapp_outbound_messages
        WHERE dedupe_key LIKE 'support:bulk:%'
          AND CASE WHEN $4 = 'manual' THEN
              dedupe_key NOT LIKE 'support:bulk:abandoned:%'
              AND split_part(dedupe_key, ':', 4) NOT IN (SELECT id::text FROM group_campaigns)
              ELSE split_part(dedupe_key, ':', 4) IN (SELECT id::text FROM group_campaigns)
          END
          AND status = 'sent'
          AND updated_at >= NOW() - ($6::int * INTERVAL '1 day')
          AND (
              chat_id = $2
              OR restaurant_id = ANY($1::uuid[])
              OR ($4 <> 'manual' AND EXISTS (
                  SELECT 1 FROM restaurants contacted
                  JOIN restaurants candidate ON COALESCE(contacted.user_id, contacted.id) = COALESCE(candidate.user_id, candidate.id)
                  WHERE contacted.id = whatsapp_outbound_messages.restaurant_id
                    AND candidate.id = ANY($1::uuid[])
              ))
          )
        UNION ALL
        SELECT 1 FROM support_blast_recipients
        WHERE phone = $3 AND status = 'sent'
          AND CASE WHEN $4 = 'manual' THEN campaign_id NOT IN (SELECT id FROM group_campaigns)
                   ELSE campaign_id IN (SELECT id FROM group_campaigns) END
          AND sent_at >= NOW() - ($6::int * INTERVAL '1 day')
        LIMIT 1`,
        [restaurantIds, phone + "@c.us", phone, group, messages, days]
    );
    return Boolean(recent.rowCount);
}

// Plus lifecycle events have no campaign cap or cooldown; keep their event eligibility and deduplication.

export function normalizeBlastPhone(value: string): string | null {
    let digits = String(value || "").replace(/\D/g, "");
    if (digits.startsWith("0055")) digits = digits.slice(2);
    if (digits.startsWith("055") && digits.length >= 13) digits = digits.slice(1);
    if (!digits.startsWith("55") && (digits.length === 10 || digits.length === 11)) {
        digits = "55" + digits;
    }
    return /^55\d{10,11}$/.test(digits) ? digits : null;
}

export async function createSupportBlast(input: {
    sender: "blast" | "support";
    message: string;
    dailyLimit: number | null;
    skipRecent: boolean;
    recipients: BlastRecipientInput[];
    campaignId?: string;
    // Legacy column name; the stored path may refer to a JPEG or MP4.
    imagePath?: string | null;
    initialDelaySeconds?: number;
}): Promise<string> {
    if ((!input.message.trim() && !input.imagePath) || !input.recipients.length || input.recipients.length > 10000) {
        throw new Error("Informe uma mensagem e de 1 a 10.000 destinatários.");
    }
    // Only capped recovery types share the daily quota, regardless of caller cadence.
    const dailyLimit = (PLUS_LIFECYCLE_MESSAGES.includes(input.message.trim()) || PLUS_OUTREACH_MESSAGES.includes(input.message.trim()))
        ? null : input.sender === "blast" && RECOVERY_MESSAGES.includes(input.message.trim())
            ? RECOVERY_DAILY_LIMIT : input.dailyLimit;
    if (dailyLimit !== null &&
        (!Number.isInteger(dailyLimit) || dailyLimit < 1 || dailyLimit > 10000)) {
        throw new Error("A cadência deve ser de 1 a 10.000 mensagens por dia.");
    }

    const seen = new Set<string>();
    const rows = input.recipients.map((recipient) => {
        const normalized = normalizeBlastPhone(recipient.phone);
        const phone = normalized || recipient.phone.trim().replace(/\D/g, "");
        if (!phone || seen.has(phone)) return null;
        seen.add(phone);
        return {
            phone,
            message: String(recipient.message || "").trim(),
            valid: Boolean(normalized && (recipient.message?.trim() || input.imagePath)),
        };
    }).filter((recipient): recipient is NonNullable<typeof recipient> => recipient !== null);

    if (!rows.length) throw new Error("Nenhum destinatário válido no lote.");

    const connection = await query<{ desired_state: string; status: string }>(
        "SELECT desired_state, status FROM support_whatsapp_connection WHERE id = $1 LIMIT 1",
        [input.sender === "support" ? "default" : "blast"]
    );
    if (connection.rows[0]?.desired_state !== "connected" ||
        connection.rows[0]?.status !== "WORKING") {
        throw new Error("O WhatsApp selecionado não está conectado.");
    }

    const id = input.campaignId || randomUUID();
    await withTransaction(async (client) => {
        const inserted = await client.query(
            "INSERT INTO support_blast_campaigns (id, sender, message, daily_limit, skip_recent, total, image_path, status) VALUES ($1, $2, $3, $4, $5, $6, $7, 'running') ON CONFLICT (id) DO NOTHING RETURNING id",
            [id, input.sender, input.message.trim(), dailyLimit, PLUS_FIRST_MONTH_FEEDBACK_MESSAGES.includes(input.message.trim()) ? false : input.skipRecent, rows.length, input.imagePath || null]
        );
        if (!inserted.rowCount) return; // Cron retry: leave the existing campaign untouched.
        // Assign one slot to every recipient. Cadenced sends are distributed over
        // 08:00-21:00 São Paulo time; the launch day's remaining window is used.
        // Without cadence, preserve roughly 25-second spacing between messages.
        await client.query(
            `
            WITH incoming AS (
                SELECT item.phone, item.message, item.valid, item.ordinality AS ord,
                       (item.ordinality - 1)::bigint AS idx
                FROM ROWS FROM(
                    jsonb_to_recordset($2::jsonb)
                    AS (phone text, message text, valid boolean)
                ) WITH ORDINALITY AS item
            ),
            clock AS (
                SELECT NOW() AT TIME ZONE 'America/Sao_Paulo' AS local_now
            ),
            starts AS (
                SELECT
                    CASE WHEN local_now::time >= TIME '21:00'
                         THEN local_now::date + 1 ELSE local_now::date END AS base_day,
                    CASE WHEN local_now::time >= TIME '21:00'
                         THEN (local_now::date + 1) + TIME '08:00'
                         ELSE GREATEST(local_now, local_now::date + TIME '08:00')
                    END AS first_start
                FROM clock
            ),
            slots AS (
                SELECT incoming.*,
                       CASE WHEN $3::integer IS NULL THEN 0
                            ELSE (idx / $3::integer)::integer END AS day_offset,
                       CASE WHEN $3::integer IS NULL THEN 0
                            ELSE (idx % $3::integer)::integer END AS day_slot
                FROM incoming
            )
            INSERT INTO support_blast_recipients
                (campaign_id, phone, message, scheduled_at, status, error)
            SELECT $1::uuid, s.phone, s.message,
                CASE WHEN $3::integer IS NULL
                     THEN NOW() + ($5::int + s.idx * 25) * INTERVAL '1 second'
                     ELSE (
                         CASE WHEN s.day_offset = 0 THEN starts.first_start
                              ELSE (starts.base_day + s.day_offset) + TIME '08:00'
                         END
                         +
                         (CASE WHEN s.day_offset = 0
                               THEN (starts.base_day + TIME '21:00') - starts.first_start
                               ELSE INTERVAL '13 hours'
                          END)
                         * (s.day_slot::double precision /
                            GREATEST(1, LEAST($3::integer, $4::integer - s.day_offset * $3::integer)))
                     ) AT TIME ZONE 'America/Sao_Paulo'
                END,
                CASE WHEN s.valid THEN 'pending' ELSE 'failed' END,
                CASE WHEN s.valid THEN NULL ELSE 'Número ou mensagem inválido.' END
            FROM slots s CROSS JOIN starts
            ORDER BY s.ord
            `,
            [id, JSON.stringify(rows), dailyLimit, rows.length, input.initialDelaySeconds ?? 0]
        );
    });
    return id;
}

export async function listSupportBlasts() {
    return (await query<{
        id: string; sender: string; message: string; image_path: string | null; daily_limit: number | null;
        status: string; total: number; created_at: string; completed_at: string | null;
        sent: number; failed: number; skipped: number; pending: number;
    }>(
        `
        SELECT c.id, c.sender, c.message, c.image_path, c.daily_limit, c.status, c.total,
               c.created_at, c.completed_at,
               COUNT(r.id) FILTER (WHERE r.status = 'sent')::int AS sent,
               COUNT(r.id) FILTER (WHERE r.status = 'failed')::int AS failed,
               COUNT(r.id) FILTER (WHERE r.status IN ('skipped_recent', 'skipped_monthly', 'skipped_30d', 'skipped_60d', 'skipped_reactivated'))::int AS skipped,
               COUNT(r.id) FILTER (WHERE r.status IN ('pending', 'processing'))::int AS pending
        FROM (SELECT * FROM support_blast_campaigns ORDER BY created_at DESC LIMIT 40) c
        LEFT JOIN support_blast_recipients r ON r.campaign_id = c.id
        GROUP BY c.id, c.sender, c.message, c.image_path, c.daily_limit, c.status, c.total,
                 c.created_at, c.completed_at
        ORDER BY c.created_at DESC
        `
    )).rows;
}

export async function getSupportBlastRecipients(id: string) {
    return (await query<{
        id: number; phone: string; status: string; error: string | null;
        scheduled_at: string; sent_at: string | null;
    }>(
        `SELECT r.id, r.phone, r.status, r.error, r.scheduled_at, r.sent_at FROM support_blast_recipients r WHERE r.campaign_id = $1 ORDER BY r.scheduled_at, r.id LIMIT 500`,
        [id]
    )).rows;
}

export async function setSupportBlastStatus(id: string, action: "pause" | "resume" | "cancel") {
    await withTransaction(async (client) => {
        const next = action === "pause" ? "paused" : action === "resume" ? "running" : "cancelled";
        const allowed = action === "pause" ? ["running"] :
            action === "resume" ? ["paused"] : ["running", "paused"];
        const changed = await client.query(
            "UPDATE support_blast_campaigns SET status = $2 WHERE id = $1 AND status = ANY($3::text[]) RETURNING id",
            [id, next, allowed]
        );
        if (!changed.rowCount) throw new Error("Este envio não permite essa ação.");
        if (action === "cancel") {
            await client.query(
                "UPDATE support_blast_recipients SET status = 'cancelled' WHERE campaign_id = $1 AND status = 'pending'",
                [id]
            );
        }
    });
}

type ClaimedRecipient = {
    id: number;
    campaign_id: string;
    phone: string;
    message: string;
    sender: "support" | "blast";
    skip_recent: boolean;
    campaign_message: string;
    campaign_image_path: string | null;
    campaign_day: string;
};

async function finishRecipient(id: number, status: string, error: string | null = null) {
    await query(
        "UPDATE support_blast_recipients SET status = $2, error = $3, sent_at = CASE WHEN $2 = 'sent' THEN NOW() ELSE NULL END WHERE id = $1",
        [id, status, error]
    );
}

async function finishCampaigns() {
    await query(
        `UPDATE support_blast_campaigns c
         SET status = 'completed', completed_at = NOW()
         WHERE c.status = 'running'
           AND NOT EXISTS (
               SELECT 1 FROM support_blast_recipients r
               WHERE r.campaign_id = c.id AND r.status IN ('pending','processing')
           )`
    );
}

async function expireStaleRecoveryRecipients() {
    // A daily recovery campaign must never spill into the following day.
    // Older uncapped campaigns used to send at midnight and consume today's shared quota.
    await query(
        `UPDATE support_blast_recipients r
         SET status = 'cancelled', error = 'Campanha de recuperação expirada.'
         FROM support_blast_campaigns c
         WHERE r.campaign_id = c.id
           AND c.sender = 'blast'
           AND c.message = ANY($1::text[])
           AND r.status = 'pending'
           AND (c.created_at AT TIME ZONE 'America/Sao_Paulo')::date
               < (NOW() AT TIME ZONE 'America/Sao_Paulo')::date`,
        [ABANDONED_MESSAGES]
    );
}

async function claimNextRecipient(checkoutReadyIds: string[]): Promise<ClaimedRecipient | null> {
    const result = await query<ClaimedRecipient>(
        `
        WITH claimed AS (
            SELECT r.id
            FROM support_blast_recipients r
            JOIN support_blast_campaigns c ON c.id = r.campaign_id
            WHERE c.status = 'running'
              AND r.status = 'pending'
              AND r.scheduled_at <= NOW()
              AND (c.message <> $4 OR $5::boolean)
              AND (c.message <> $6 OR (c.sender = 'support' AND c.id = ANY($7::uuid[])))
              AND (c.message <> $9 OR ($5::boolean AND c.sender = 'support'))
              AND (
                c.sender <> 'blast' OR c.message <> ALL($1::text[])
                OR (
                    (c.created_at AT TIME ZONE 'America/Sao_Paulo')::date =
                        (NOW() AT TIME ZONE 'America/Sao_Paulo')::date
                    AND (NOW() AT TIME ZONE 'America/Sao_Paulo')::time >= TIME '08:00'
                    AND (NOW() AT TIME ZONE 'America/Sao_Paulo')::time < TIME '21:00'
                )
              )
              AND (c.message <> ALL($3::text[]) OR (
                (NOW() AT TIME ZONE 'America/Sao_Paulo')::time >= TIME '08:00'
                AND (NOW() AT TIME ZONE 'America/Sao_Paulo')::time < TIME '21:00'
              ))
              AND (
                c.daily_limit IS NULL OR c.message = ANY($3::text[]) OR c.message IN ($4, $6)
                OR (
                    (NOW() AT TIME ZONE 'America/Sao_Paulo')::time >= TIME '08:00'
                    AND (NOW() AT TIME ZONE 'America/Sao_Paulo')::time < TIME '21:00'
                    AND (
                        SELECT COUNT(*) FROM support_blast_recipients today
                        WHERE today.campaign_id = c.id
                          AND today.attempted_at >= (
                            (NOW() AT TIME ZONE 'America/Sao_Paulo')::date
                            + TIME '00:00'
                          ) AT TIME ZONE 'America/Sao_Paulo'
                    ) < c.daily_limit
                )
              )
              AND (
                CASE
                  WHEN c.message = ANY($8::text[]) THEN (
                    SELECT COUNT(*)
                    FROM support_blast_recipients today
                    JOIN support_blast_campaigns counted ON counted.id = today.campaign_id
                    WHERE counted.message = ANY($8::text[])
                      AND today.attempted_at >= (
                        (NOW() AT TIME ZONE 'America/Sao_Paulo')::date + TIME '00:00'
                      ) AT TIME ZONE 'America/Sao_Paulo'
                  ) < $2::int
                  ELSE TRUE
                END
              )
            ORDER BY CASE WHEN c.sender='support' AND c.message=$4 THEN 0 WHEN c.sender='support' AND c.message=$6 THEN 1 ELSE 2 END, r.scheduled_at, r.id
            LIMIT 1
            FOR UPDATE OF r, c SKIP LOCKED
        )
        UPDATE support_blast_recipients r
        SET status = 'processing', attempted_at = NOW(), attempts = attempts + 1
        FROM claimed, support_blast_campaigns c
        WHERE r.id = claimed.id AND c.id = r.campaign_id
        RETURNING r.id, r.campaign_id, r.phone, r.message, c.sender, c.skip_recent, c.message AS campaign_message, c.image_path AS campaign_image_path,
                  to_char(c.created_at AT TIME ZONE 'America/Sao_Paulo', 'YYYY-MM-DD') AS campaign_day
        `,
        [ABANDONED_MESSAGES, RECOVERY_DAILY_LIMIT,
         PLUS_LIFECYCLE_MESSAGES,
         ANALYSIS_OUTREACH_MESSAGE, isAnalysisOutreachEnabled(), PLUS_CHECKOUT_RECOVERY_MESSAGE, checkoutReadyIds, RECOVERY_MESSAGES, SALES_POTENTIAL_BLAST_MESSAGE]
    );
    return result.rows[0] || null;
}

async function sendRecipient(item: ClaimedRecipient, checkoutReady: Map<string, CheckoutRecoveryCandidate>): Promise<"sent" | "skipped" | "failed" | "disconnected"> {
    if (await isSupportContactExcluded({ phone: item.phone })) {
        await finishRecipient(item.id, "skipped_reactivated");
        return "skipped";
    }
    const conn = await query<{ session_name: string; status: string; desired_state: string }>(
        "SELECT session_name, status, desired_state FROM support_whatsapp_connection WHERE id = $1",
        [item.sender === "blast" ? "blast" : "default"]
    );
    const session = conn.rows[0];
    if (!session || session.desired_state !== "connected" || session.status !== "WORKING") {
        await query(
            "UPDATE support_blast_recipients SET status = 'pending', attempted_at = NULL, attempts = GREATEST(0, attempts - 1) WHERE id = $1",
            [item.id]
        );
        return "disconnected";
    }
    const running = await query(
        "SELECT 1 FROM support_blast_campaigns WHERE id = $1 AND status = 'running'",
        [item.campaign_id]
    );
    if (!running.rowCount) {
        await query(
            "UPDATE support_blast_recipients SET status = 'pending', attempted_at = NULL WHERE id = $1 AND status = 'processing'",
            [item.id]
        );
        return "skipped";
    }

    let phone = item.phone;
    const automatic = [...ABANDONED_MESSAGES, ...AUTOMATIC_GROUP_MESSAGES].includes(item.campaign_message);
    let automationContact: AutomationContact | undefined;
    const localPhone = phone.slice(2);
    const matched = await query<{ restaurant_id: string; account_id: string; restaurant_name: string; owner_phone: string | null; store_phone: string | null }>(
        `
        SELECT DISTINCT r.id AS restaurant_id,
               COALESCE(r.user_id, r.id)::text AS account_id,
               COALESCE(NULLIF(BTRIM(r.name), ''), 'Restaurante') AS restaurant_name,
               u.raw_user_meta_data->>'phone' AS owner_phone, r.store_whatsapp AS store_phone
        FROM restaurants r LEFT JOIN auth.users u ON u.id = r.user_id
        WHERE regexp_replace(COALESCE(u.raw_user_meta_data->>'phone', ''), '[^0-9]', '', 'g') = ANY($1::text[])
           OR regexp_replace(COALESCE(r.phone, ''), '[^0-9]', '', 'g') = ANY($1::text[])
           OR regexp_replace(COALESCE(r.store_whatsapp, ''), '[^0-9]', '', 'g') = ANY($1::text[])
        ORDER BY r.id
        `,
        [automatic ? [phone, localPhone, "00" + phone, "0" + phone] : [phone, localPhone]]
    );
    const restaurantIds = matched.rows.map((row) => row.restaurant_id);
    let restaurantId = restaurantIds[0] || null;
    const isAnalysisOutreach = item.campaign_message === ANALYSIS_OUTREACH_MESSAGE;
    if (isAnalysisOutreach) {
        const [candidate] = isAnalysisOutreachEnabled() ? await getAnalysisOutreachCandidates(item.campaign_id) : [];
        if (candidate && !meetsAnalysisOutreachMinimum(candidate.potential)) {
            await finishRecipient(item.id, "skipped_reactivated", "Potencial abaixo do mínimo ou indisponível.");
            return "skipped";
        }
        const currentPhones = automationPhones(candidate);
        if (item.sender !== "support" || !candidate || !currentPhones.includes(phone) || buildAnalysisOutreachMessage(candidate) !== item.message) {
            await finishRecipient(item.id, "skipped_reactivated", "Análise ou destinatário não está mais elegível.");
            return "skipped";
        }
        restaurantId = candidate.restaurant_id;
        automationContact = candidate;
    }

    let analysisOutreachCreditRunId: string | null = null;
    const isSalesPotential = item.campaign_message === SALES_POTENTIAL_BLAST_MESSAGE;
    if (isSalesPotential) {
        const [candidate] = isAnalysisOutreachEnabled() ? await getSalesPotentialBlastCandidates(item.campaign_id) : [];
        const currentPhones = automationPhones(candidate);
        if (item.sender !== "support" || !candidate || !meetsSalesPotentialBlastMinimum(candidate.potential) || !currentPhones.includes(phone) || buildSalesPotentialBlastMessage(candidate) !== item.message) {
            await finishRecipient(item.id, "skipped_reactivated", "Análise ou destinatário não está mais elegível.");
            return "skipped";
        }
        restaurantId = candidate.restaurant_id;
        automationContact = candidate;
        if (!restaurantIds.includes(restaurantId)) restaurantIds.push(restaurantId);
        if (candidate.first_contact) analysisOutreachCreditRunId = candidate.run_id;
    }

    const isCheckoutRecovery = item.campaign_message === PLUS_CHECKOUT_RECOVERY_MESSAGE;
    if (isCheckoutRecovery) {
        const candidate = checkoutReady.get(item.campaign_id);
        const [current] = candidate && isCheckoutRecoveryEnabled() && isCheckoutRecoveryReady(candidate.last_open)
            ? await getFreeCheckoutRestaurants([candidate]) : [];
        const currentPhones = automationPhones(current);
        if (item.sender !== "support" || !current || !currentPhones.includes(phone) || item.message !== PLUS_CHECKOUT_RECOVERY_MESSAGE) {
            await finishRecipient(item.id, "skipped_reactivated", "Checkout ou destinatário não está mais elegível.");
            return "skipped";
        }
        restaurantId = current.restaurant_id;
        automationContact = current;
    }

    // A restaurant that resumed ordering after scheduling must not be contacted.
    if (item.campaign_message === ABANDONED_BLAST_MESSAGE ||
        item.campaign_message === LEGACY_PLUS_ABANDONED_BLAST_MESSAGE) {
        const reactivated = await query(
            `SELECT 1 FROM orders WHERE restaurant_id = ANY($1::uuid[])
              AND table_id IS NULL AND status = 'done'
              AND created_at >= NOW() - INTERVAL '14 days' LIMIT 1`,
            [restaurantIds]
        );
        if (reactivated.rowCount) {
            await finishRecipient(item.id, "skipped_reactivated");
            return "skipped";
        }
    }

    // Retire the old queued pre-expiry templates; direct 15:00 reminders are independent.
    if (PLUS_EXPIRY_BLAST_MESSAGES.includes(item.campaign_message)) {
        await finishRecipient(item.id, "skipped_reactivated", "Campanha de vencimento substituída.");
        return "skipped";
    }
    if (item.campaign_message === PLUS_ABANDONED_BLAST_MESSAGE) {
        const candidates = await getPlusChurnRecoveryCandidates(restaurantIds);
        const candidate = candidates.find(row => automationPhones(row).includes(phone) && row.message === item.message);
        if (item.sender !== "blast" || !candidate) {
            await finishRecipient(item.id, "skipped_reactivated", "Assinatura, recursos ou destinatário não está mais elegível.");
            return "skipped";
        }
        restaurantId = candidate.id;
        automationContact = candidate;
    }

    if (item.campaign_message === SINGLE_ORDER_DAY_RECOVERY_MESSAGE ||
        item.campaign_message === NO_FIRST_ORDER_RECOVERY_MESSAGE) {
        const accountIds = [...new Set(matched.rows.map((row) => row.account_id))];
        if (!accountIds.length) {
            await finishRecipient(item.id, "skipped_reactivated");
            return "skipped";
        }
        const stillEligible = item.campaign_message === SINGLE_ORDER_DAY_RECOVERY_MESSAGE
            ? await query(`SELECT 1 FROM orders o
JOIN restaurants r ON r.id = o.restaurant_id
WHERE COALESCE(r.user_id::text, r.id::text) = ANY($1::text[])
  AND o.table_id IS NULL
  AND o.created_at >= NOW() - INTERVAL '14 days'
GROUP BY o.restaurant_id
HAVING COUNT(DISTINCT (o.created_at AT TIME ZONE 'America/Sao_Paulo')::date) = 1
LIMIT 1`, [accountIds])
            : await query(`SELECT 1 FROM orders o
JOIN restaurants r ON r.id = o.restaurant_id
WHERE COALESCE(r.user_id::text, r.id::text) = ANY($1::text[])
LIMIT 1`, [accountIds]);
        const shouldSkip = item.campaign_message === SINGLE_ORDER_DAY_RECOVERY_MESSAGE
            ? !stillEligible.rowCount : Boolean(stillEligible.rowCount);
        if (shouldSkip) {
            await finishRecipient(item.id, "skipped_reactivated");
            return "skipped";
        }
    }

    const isPlusActivation = item.campaign_message === PLUS_ACTIVATION_MESSAGE;
    let plusActivationAccountId: string | null = null;
    if (isPlusActivation) {
        const [candidate] = await getPlusActivationCandidates(item.campaign_day, item.campaign_id);
        if (item.sender !== "support" || !candidate || !automationPhones(candidate).includes(phone) || candidate.message !== item.message) {
            await finishRecipient(item.id, "skipped_reactivated", "Adoção, assinatura ou destinatário não está mais elegível.");
            return "skipped";
        }
        restaurantId = candidate.restaurant_id;
        automationContact = candidate;
        plusActivationAccountId = candidate.account_id;
    }

    const isAbandonedBlast = ABANDONED_MESSAGES.includes(item.campaign_message);
    // Do not send a stale first-month check-in if the subscription has changed.
    if (PLUS_FIRST_MONTH_FEEDBACK_MESSAGES.includes(item.campaign_message)) {
        const stillFirstMonth = await query(
            `SELECT 1 FROM public.restaurant_addons addon
             WHERE addon.restaurant_id = ANY($1::uuid[])
               AND addon.product_key = 'ia_plus'
               AND addon.activated_at IS NOT NULL
               AND addon.current_period_ends_at > NOW()
               AND addon.current_period_ends_at <= addon.activated_at + INTERVAL '35 days'
               AND (addon.current_period_ends_at AT TIME ZONE 'America/Sao_Paulo')::date =
                   (NOW() AT TIME ZONE 'America/Sao_Paulo')::date + 7
               AND public.imenu_plus_has_access(addon, NOW())
             LIMIT 1`, [restaurantIds]
        );
        if (!stillFirstMonth.rowCount) {
            await finishRecipient(item.id, "skipped_reactivated");
            return "skipped";
        }
    }

    if (automatic && !automationContact) {
        // Legacy queued phone is only an identity anchor. Never redirect a shared
        // number to an arbitrary restaurant or a different account.
        const accounts = new Set(matched.rows.map(row => row.account_id));
        const named = matched.rows.filter(row =>
            item.campaign_message.replaceAll("{{Nome Restaurante}}", row.restaurant_name) === item.message);
        const selected = named.length === 1 ? named[0] : matched.rows.length === 1 ? matched.rows[0] : undefined;
        if (accounts.size !== 1 || !selected) {
            await finishRecipient(item.id, "skipped_reactivated", "Destinatário automático não identificado com segurança.");
            return "skipped";
        }
        restaurantId = selected.restaurant_id;
        automationContact = selected;
    }
    const isFeedback = PLUS_FIRST_MONTH_FEEDBACK_MESSAGES.includes(item.campaign_message);
    if (isFeedback) {
        const eligible = await query(
            `SELECT 1 FROM restaurant_addons a WHERE a.restaurant_id = $1
             AND a.product_key = 'ia_plus' AND ${FIRST_MONTH_FEEDBACK_WINDOW} LIMIT 1`, [restaurantId]);
        if (!eligible.rowCount) {
            await finishRecipient(item.id, "skipped_reactivated", "Período de feedback encerrado.");
            return "skipped";
        }
    }
    let coolingDown: Set<string> | undefined;
    if (automatic && automationContact) {
        coolingDown = await getRecentInvalidBlastPhones();
        const availablePhone = automationPhones(automationContact, coolingDown)[0];
        if (!availablePhone) {
            await finishRecipient(item.id, "skipped_recent", "Número sem WhatsApp em período de espera.");
            return "skipped";
        }
        // A previously queued number may have entered cooldown since scheduling.
        // Record the current available number so its own failure starts its cooldown.
        if (availablePhone !== phone) {
            const updated = await query("UPDATE support_blast_recipients SET phone=$2 WHERE id=$1 AND status='processing' RETURNING id", [item.id, availablePhone]);
            if (!updated.rowCount) return "skipped";
            phone = availablePhone;
        }
    }
    const chatId = phone + "@c.us";
    const cooldownGroup = RECOVERY_MESSAGES.includes(item.campaign_message) ? "recovery"
        : isAnalysisOutreach ? "plus-analysis"
        : isCheckoutRecovery ? "plus-checkout"
        : PLUS_LIFECYCLE_MESSAGES.includes(item.campaign_message) ? null : "manual";
    if ((isAnalysisOutreach || isCheckoutRecovery) && restaurantId && !restaurantIds.includes(restaurantId)) restaurantIds.push(restaurantId);
    if (cooldownGroup && (cooldownGroup !== "manual" || item.skip_recent) &&
        await hasRecentGroupBlast(cooldownGroup, phone, restaurantIds)) {
        await finishRecipient(item.id, "skipped_recent", isAnalysisOutreach || isCheckoutRecovery
            ? "O contato recebeu este tipo de blast nos últimos 60 dias."
            : "O contato recebeu um blast recente do mesmo grupo.");
        return "skipped";
    }

    // One stable key per account and daily campaign, including cron retries.
    // Cooldowns apply only within the same group.
    const dedupeKey = plusActivationAccountId ? PLUS_ACTIVATION_KEY_PREFIX + plusActivationAccountId : isAbandonedBlast
        ? "support:bulk:abandoned:" + item.campaign_id + ":" +
            (matched.rows[0]?.account_id || "phone:" + phone)
        : "support:bulk:" + item.sender + ":" + item.campaign_id +
            ":" + (restaurantId || "phone:" + phone);
    const isVideo = item.campaign_image_path?.endsWith(".mp4");
    const messageType = isVideo ? "video" : item.campaign_image_path ? "image" : "text";
    const outbound = await query(
        "INSERT INTO whatsapp_outbound_messages (dedupe_key, restaurant_id, chat_id, message_type, status, updated_at, context) VALUES ($1,$2,$3,$4,'sending',NOW(),$5::jsonb) ON CONFLICT (dedupe_key) DO NOTHING RETURNING dedupe_key",
        [dedupeKey, restaurantId, chatId, messageType, JSON.stringify(analysisOutreachCreditRunId ? { analysis_outreach_credit_run_id: analysisOutreachCreditRunId } : {})]
    );
    if (!outbound.rowCount) {
        await finishRecipient(item.id, "skipped_recent", isAbandonedBlast
            ? "Este contato já foi processado nesta campanha."
            : null);
        return "skipped";
    }

    let dispatchStarted = false;
    try {
        let resolvedChatId: string;
        if (automatic && automationContact) {
            const resolved = await resolveAutomationRecipient(session.session_name, automationContact, coolingDown);
            if (!resolved) throw new Error(INVALID_BLAST_PHONE_ERROR);
            if (resolved.phone !== phone) {
                if (cooldownGroup && await hasRecentGroupBlast(cooldownGroup, resolved.phone, restaurantIds)) {
                    await query("UPDATE whatsapp_outbound_messages SET status='failed', last_error='Contato já abordado.', updated_at=NOW() WHERE dedupe_key=$1", [dedupeKey]);
                    await finishRecipient(item.id, "skipped_recent", "O contato recebeu um blast recente do mesmo grupo.");
                    return "skipped";
                }
                const updated = await query("UPDATE support_blast_recipients SET phone=$2 WHERE id=$1 AND status='processing' RETURNING id", [item.id, resolved.phone]);
                if (!updated.rowCount) {
                    await query("UPDATE whatsapp_outbound_messages SET status='failed', last_error='Envio cancelado.', updated_at=NOW() WHERE dedupe_key=$1", [dedupeKey]);
                    return "skipped";
                }
                phone = resolved.phone;
            }
            resolvedChatId = resolved.chatId;
            await query("UPDATE whatsapp_outbound_messages SET chat_id=$2, updated_at=NOW() WHERE dedupe_key=$1", [dedupeKey, resolvedChatId]);
        } else {
            const contact = await checkWahaPhoneExists(session.session_name, phone);
            if (!contact.numberExists) throw new Error(INVALID_BLAST_PHONE_ERROR);
            resolvedChatId = contact.chatId || chatId;
        }
        // Deletion may cancel a recipient after the queue worker claimed it.
        const active = await query(
            "SELECT 1 FROM support_blast_recipients WHERE id = $1 AND status = 'processing'",
            [item.id]
        );
        if (!active.rowCount) {
            await query(
                "UPDATE whatsapp_outbound_messages SET status = 'failed', last_error = 'Envio cancelado.', updated_at = NOW() WHERE dedupe_key = $1",
                [dedupeKey]
            );
            return "skipped";
        }
        if (await isSupportContactExcluded({ phone, chatId: resolvedChatId })) {
            await query("UPDATE whatsapp_outbound_messages SET status = 'failed', last_error = 'Contato bloqueado.', updated_at = NOW() WHERE dedupe_key = $1", [dedupeKey]);
            await finishRecipient(item.id, "skipped_reactivated", "Contato bloqueado.");
            return "skipped";
        }
        if (item.campaign_image_path) {
            // Sign just before dispatch: multi-day campaigns must not use expired URLs.
            const { data, error } = await createSupabaseServerClient().storage
                .from("support-blast-media")
                .createSignedUrl(item.campaign_image_path, 120);
            if (error || !data?.signedUrl) {
                throw new Error("Não foi possível acessar o anexo do envio.");
            }
            // One attempt only: ambiguous WAHA errors must not duplicate media sends.
            dispatchStarted = true;
            const sendMedia = isVideo ? sendWahaVideo : sendWahaImage;
            await sendMedia(session.session_name, resolvedChatId, data.signedUrl, item.message);
        } else {
            try {
                dispatchStarted = true;
                await sendWahaText(session.session_name, resolvedChatId, item.message);
            } catch (firstError) {
                // A 500 response may still mean WhatsApp delivered the message.
                // Never retry abandonment outreach: at-most-once is more important.
                if (automatic || !isWahaHttpErrorStatus(firstError, 500)) {
                    throw firstError;
                }
                await new Promise((resolve) => setTimeout(resolve, 1000));
                if (await isSupportContactExcluded({ phone, chatId: resolvedChatId })) throw new Error("Contato bloqueado.");
                await sendWahaText(session.session_name, resolvedChatId, item.message);
            }
        }
        await query(
            "UPDATE whatsapp_outbound_messages SET chat_id=$2, status='sent', last_error=NULL, updated_at=NOW() WHERE dedupe_key=$1",
            [dedupeKey, resolvedChatId]
        );
        await finishRecipient(item.id, "sent");

        // Preserve the exact sent blast in an existing AI conversation, if any.
        // LID chat IDs cannot be matched against the sending phone's @c.us ID.
        // New conversations are populated on the first incoming reply instead.
        try {
            await query(
                `INSERT INTO support_messages (conversation_id, direction, body, dedupe_key, send_status, created_at)
                 SELECT c.id, 'outbound', $3, 'support:blast-recipient:' || r.id::text, 'sent', r.sent_at
                 FROM support_conversations c
                 JOIN support_blast_recipients r ON r.id = $4
                 WHERE c.phone = $1
                   AND (c.chat_id LIKE 'imenu-blast:%') = $2
                   AND NOT EXISTS (
                       SELECT 1 FROM support_messages m
                       WHERE m.conversation_id = c.id AND m.direction = 'outbound' AND m.body = $3
                         AND m.created_at BETWEEN r.sent_at - INTERVAL '5 minutes' AND r.sent_at + INTERVAL '5 minutes'
                   )
                 ON CONFLICT (dedupe_key) WHERE dedupe_key IS NOT NULL DO NOTHING`,
                [phone, item.sender === "blast", item.message, item.id]
            );
        } catch (error) {
            // A history recording failure must never mark a delivered blast as failed.
            console.warn("[SUPPORT_BLAST] sent_message_history_failed:", error);
        }
        return "sent";
    } catch (error) {
        const message = error instanceof Error ? error.message.slice(0, 500) : "WAHA send failed";
        if ((isPlusActivation && !dispatchStarted) || (isFeedback && (!dispatchStarted || isWahaHttpErrorStatus(error, 429)))) {
            // Confirmed pre-send failure: no WhatsApp dispatch occurred, so a later day can retry.
            await query("DELETE FROM whatsapp_outbound_messages WHERE dedupe_key = $1 AND status = 'sending'", [dedupeKey]);
        } else {
            await query(
                "UPDATE whatsapp_outbound_messages SET status='failed', last_error=$2, updated_at=NOW() WHERE dedupe_key=$1",
                [dedupeKey, message]
            );
        }
        await finishRecipient(item.id, "failed", message);
        return "failed";
    }
}

async function queueAnalysisOutreach() {
    if (!isAnalysisOutreachEnabled()) return;
    const candidates = await getAnalysisOutreachCandidates();
    if (!candidates.length) return;
    const coolingDown = await getRecentInvalidBlastPhones();
    for (const candidate of candidates) {
        if (!meetsAnalysisOutreachMinimum(candidate.potential)) {
            continue;
        }
        const phone = automationPhones(candidate, coolingDown)[0];
        if (!phone || await isSupportContactExcluded({ phone })) continue;
        if (await hasRecentGroupBlast("plus-analysis", phone, [candidate.restaurant_id])) continue;
        // Run UUID is the stable campaign ID; campaign creation is atomic and idempotent.
        await createSupportBlast({
            campaignId: candidate.run_id,
            sender: "support",
            message: ANALYSIS_OUTREACH_MESSAGE,
            dailyLimit: null,
            skipRecent: true,
            recipients: [{ phone, message: buildAnalysisOutreachMessage(candidate) }],
        });
    }
}

async function queueSalesPotentialBlast() {
    if (!isAnalysisOutreachEnabled()) return;
    const candidates = await getSalesPotentialBlastCandidates();
    if (!candidates.length) return;
    const coolingDown = await getRecentInvalidBlastPhones();
    for (const candidate of candidates) {
        if (!meetsSalesPotentialBlastMinimum(candidate.potential)) continue;
        const phone = automationPhones(candidate, coolingDown)[0];
        if (!phone || await isSupportContactExcluded({ phone })) continue;
        await createSupportBlast({
            campaignId: candidate.campaign_id, sender: "support", message: SALES_POTENTIAL_BLAST_MESSAGE,
            dailyLimit: null, skipRecent: false,
            recipients: [{ phone, message: buildSalesPotentialBlastMessage(candidate) }],
        });
    }
}

async function queueCheckoutRecovery(): Promise<Map<string, CheckoutRecoveryCandidate>> {
    const ready = new Map<string, CheckoutRecoveryCandidate>();
    if (!isCheckoutRecoveryEnabled()) return ready;
    const candidates = await getCheckoutRecoveryCandidates();
    const currentIds = candidates.map(candidate => checkoutRecoveryCampaignId(candidate.restaurant_id, candidate.last_open));
    // Only clean up after a successful analytics read. Recent reopens are kept
    // pending until their new one-hour wait expires; paid/expired ones are not.
    await query(
        `UPDATE support_blast_recipients r
         SET status='skipped_reactivated', error='Checkout não está mais elegível.'
         FROM support_blast_campaigns c
         WHERE r.campaign_id=c.id AND c.message=$1 AND c.sender='support'
           AND c.status='running' AND r.status='pending' AND NOT(c.id=ANY($2::uuid[]))`,
        [PLUS_CHECKOUT_RECOVERY_MESSAGE, currentIds]
    );
    for (const candidate of candidates) {
        if (isCheckoutRecoveryReady(candidate.last_open)) ready.set(checkoutRecoveryCampaignId(candidate.restaurant_id, candidate.last_open), candidate);
    }
    if (!ready.size) return ready;
    const prior = await query<{ id: string }>(
        "SELECT id FROM support_blast_campaigns WHERE id=ANY($1::uuid[])",
        [[...ready.keys()]]
    );
    const existing = new Set(prior.rows.map(row => row.id));
    const coolingDown = await getRecentInvalidBlastPhones();
    // One stable ID per checkout opening permits another eligible opening after the interval.
    // The existing support queue sends at most three messages per execution.
    const sendable = [...ready].flatMap(([id, candidate]) => {
        const phone = automationPhones(candidate, coolingDown)[0];
        return !existing.has(id) && phone ? [{ id, candidate, phone }] : [];
    });
    for (const { id, candidate, phone } of sendable.slice(0, 10)) {
        if (await isSupportContactExcluded({ phone })) continue;
        if (await hasRecentGroupBlast("plus-checkout", phone, [candidate.restaurant_id])) continue;
        try {
            await createSupportBlast({
                campaignId: id, sender: "support", message: PLUS_CHECKOUT_RECOVERY_MESSAGE,
                dailyLimit: null, skipRecent: true,
                recipients: [{ phone, message: PLUS_CHECKOUT_RECOVERY_MESSAGE }],
            });
        } catch (error) {
            // Leave already queued recipients eligible; a disconnected sender
            // or transient insertion failure must not break other Blast groups.
            console.error("[PLUS_CHECKOUT_RECOVERY] Failed to queue:", error);
            break;
        }
    }
    return ready;
}

async function queuePlusActivationBlast() {
    const hour = new Intl.DateTimeFormat("en-US", {
        timeZone: "America/Sao_Paulo", hour: "numeric", hourCycle: "h23",
    }).format(new Date());
    if (hour !== "18") return;
    const candidates = await getPlusActivationCandidates();
    if (!candidates.length) return;
    const pending = await query<{ phone: string }>(`
        SELECT DISTINCT r.phone FROM support_blast_recipients r
        JOIN support_blast_campaigns c ON c.id = r.campaign_id
        WHERE c.message = $1 AND r.status IN ('pending','processing')
    `, [PLUS_ACTIVATION_MESSAGE]);
    const seen = new Set(pending.rows.map(row => row.phone));
    const coolingDown = await getRecentInvalidBlastPhones();
    let slot = 0;
    for (const candidate of candidates) {
        const phone = automationPhones(candidate, coolingDown)[0];
        if (!phone || seen.has(phone)) continue;
        seen.add(phone);
        await createSupportBlast({
            sender: "support", campaignId: candidate.campaign_id,
            message: PLUS_ACTIVATION_MESSAGE, dailyLimit: null, skipRecent: false,
            initialDelaySeconds: slot++ * 25,
            recipients: [{ phone, message: candidate.message }],
        });
    }
}

export async function processSupportBlastQueue(): Promise<{
    sent: number; failed: number; skipped: number; disconnected: boolean;
}> {
    const stopAt = Date.now() + 45_000; // Include checkout discovery in the existing route budget.
    // Do not automatically retry ambiguous interrupted sends: WAHA might have
    // delivered the message before a serverless timeout.
    await query(
        `UPDATE support_blast_recipients SET status='failed',
           error='Envio interrompido; verifique o WhatsApp antes de reenviar.'
         WHERE status='processing' AND attempted_at < NOW() - INTERVAL '20 minutes'`
    );
    await expireStaleRecoveryRecipients();
    try {
        await queuePlusActivationBlast();
    } catch (error) {
        console.error("[PLUS_ACTIVATION_BLAST] Failed to queue:", error);
    }
    try {
        await queueSalesPotentialBlast();
    } catch (error) {
        console.error("[SALES_POTENTIAL_BLAST] Failed to queue:", error);
    }
    try {
        await queueAnalysisOutreach();
    } catch (error) {
        console.error("[ANALYSIS_OUTREACH] Failed to queue:", error);
    }
    const result = { sent: 0, failed: 0, skipped: 0, disconnected: false };
    let checkoutReady = new Map<string, CheckoutRecoveryCandidate>();
    try {
        checkoutReady = await queueCheckoutRecovery();
    } catch (error) {
        // Fail closed for checkout recovery, but keep other Blast groups working.
        console.error("[PLUS_CHECKOUT_RECOVERY] Failed to discover candidates:", error);
    }
    for (let i = 0; i < 3; i++) {
        if (i > 0) {
            const pauseMs = 3_000 + Math.floor(Math.random() * 2_001);
            if (Date.now() + pauseMs >= stopAt) break;
            await new Promise((resolve) => setTimeout(resolve, pauseMs));
        }
        // Never claim a new message when the worker is out of time.
        // Do not abort an in-flight send: WhatsApp may already have delivered it.
        if (Date.now() >= stopAt) break;
        const item = await claimNextRecipient([...checkoutReady.keys()]);
        if (!item) break;
        try {
            const status = await sendRecipient(item, checkoutReady);
            if (status === "sent") result.sent += 1;
            if (status === "failed") result.failed += 1;
            if (status === "skipped") result.skipped += 1;
            if (status === "disconnected") {
                result.disconnected = true;
                break;
            }
        } catch (error) {
            await finishRecipient(item.id, "failed",
                error instanceof Error ? error.message.slice(0, 500) : "Falha de envio.");
            result.failed += 1;
        }
    }
    await finishCampaigns();
    return result;
}
