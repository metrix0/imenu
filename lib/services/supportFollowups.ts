import { query, withAdvisoryLock, withTransaction } from "@/lib/database/sql";
import { SUPPORT_CONVERSATION_BLACKLISTED_SQL } from "@/lib/services/supportExclusions";
import { generateSupportFollowup } from "@/lib/services/supportAgent";
import { isSupportConversationBlacklisted } from "@/lib/services/supportWhatsApp";
import { sendWahaText, SUPPORT_WAHA_SESSION_NAME } from "@/lib/services/wahaClient";

import { SUPPORT_FOLLOWUP_DAILY_LIMIT, SUPPORT_FOLLOWUP_HOURLY_LIMIT } from "@/lib/dev/supportFollowupPolicy";

type EligibleFollowup = {
    id: string;
    chat_id: string;
    followup_anchor_inbound_at: string;
    followup_last_ai_at: string;
};

// Count durable reservations, including pending/failed sends, not just deliveries.
const DAY_START = "(date_trunc('day', NOW() AT TIME ZONE 'America/Sao_Paulo') AT TIME ZONE 'America/Sao_Paulo')";
const REMAINING_QUOTA_SQL = `
    SELECT GREATEST(0, LEAST(
        ${SUPPORT_FOLLOWUP_DAILY_LIMIT} - COUNT(*) FILTER (WHERE created_at >= ${DAY_START}),
        ${SUPPORT_FOLLOWUP_HOURLY_LIMIT} - COUNT(*) FILTER (WHERE created_at >= NOW() - INTERVAL '1 hour')
    ))::int AS remaining
    FROM support_messages
    WHERE direction = 'outbound' AND dedupe_key LIKE 'support:followup:%'
      AND created_at >= LEAST(${DAY_START}, NOW() - INTERVAL '1 hour')`;

// The existing support-blast pg_cron runs every 10 minutes.
export async function processSupportFollowups(): Promise<number> {
    const stopStartingAt = Date.now() + 20_000; // Leave time for generation and sending within the 60s route budget.
    const result = await query<EligibleFollowup>(
        `SELECT c.id, c.chat_id,
                c.followup_anchor_inbound_at::text AS followup_anchor_inbound_at,
                c.followup_last_ai_at::text AS followup_last_ai_at
         FROM support_conversations c
         WHERE c.mode = 'ai'
           AND NOT ${SUPPORT_CONVERSATION_BLACKLISTED_SQL} AND NOT c.blocked_handoff
           AND c.handoff_prompted_at IS NULL
           AND (c.ai_paused_until IS NULL OR c.ai_paused_until <= NOW())
           AND (c.last_human_reply_at IS NULL
                OR c.last_human_reply_at < c.followup_anchor_inbound_at)
           AND c.chat_id NOT LIKE 'imenu-blast:%'
           AND c.followup_state = 'awaiting_customer'
           AND c.followup_attempted_at IS NULL
           AND c.followup_anchor_inbound_at = c.last_inbound_at
           AND c.followup_last_ai_at = c.last_outbound_at
           AND c.followup_last_ai_at <= NOW() - INTERVAL '1 hour'
           AND c.followup_last_ai_at >= NOW() - INTERVAL '4 days'
           AND EXTRACT(ISODOW FROM NOW() AT TIME ZONE 'America/Sao_Paulo') BETWEEN 1 AND 5
           AND (NOW() AT TIME ZONE 'America/Sao_Paulo')::time >= TIME '09:00'
           AND (NOW() AT TIME ZONE 'America/Sao_Paulo')::time < TIME '18:00'
           AND EXISTS (
               SELECT 1 FROM support_whatsapp_connection conn
               WHERE conn.session_name = $1
                 AND conn.desired_state = 'connected'
                 AND conn.status = 'WORKING'
                 AND conn.bot_enabled
           )
         ORDER BY c.followup_last_ai_at, c.id
         LIMIT (${REMAINING_QUOTA_SQL})`,
        [SUPPORT_WAHA_SESSION_NAME]
    );
    let sent = 0;
    for (const candidate of result.rows) {
        if (Date.now() >= stopStartingAt) break;
        sent += await processCandidate(candidate);
    }
    return sent;
}

async function processCandidate(candidate: EligibleFollowup): Promise<number> {
    if (await isSupportConversationBlacklisted(candidate.id)) return 0;

    const text = await generateSupportFollowup(candidate.id);
    if (!text) return 0;

    return withAdvisoryLock("support-reply:" + candidate.chat_id, async () => {
        if (await isSupportConversationBlacklisted(candidate.id)) return 0;
        // Serialize quota reservations across processes in a short DB transaction.
        // No network or model calls are made while holding the global lock.
        const messageId = await withTransaction(async client => {
            await client.query("SELECT pg_advisory_xact_lock(hashtext('imenu:support-followup-quota'))");
            const quota = await client.query<{ remaining: number }>(REMAINING_QUOTA_SQL);
            if (!(Number(quota.rows[0]?.remaining) > 0)) return null;
            // Recheck the original anchor and eligibility atomically.
            const reserved = await client.query(
                `UPDATE support_conversations c
                 SET followup_attempted_at = NOW()
                 WHERE c.id = $1
                   AND c.chat_id = $2
                   AND c.mode = 'ai'
                   AND NOT ${SUPPORT_CONVERSATION_BLACKLISTED_SQL} AND NOT c.blocked_handoff
                   AND c.handoff_prompted_at IS NULL
                   AND (c.ai_paused_until IS NULL OR c.ai_paused_until <= NOW())
                   AND (c.last_human_reply_at IS NULL
                        OR c.last_human_reply_at < $3::timestamptz)
                   AND c.followup_state = 'awaiting_customer'
                   AND c.followup_attempted_at IS NULL
                   AND c.last_inbound_at = $3::timestamptz
                   AND c.followup_anchor_inbound_at = $3::timestamptz
                   AND c.last_outbound_at = $4::timestamptz
                   AND c.followup_last_ai_at = $4::timestamptz
                   AND c.followup_last_ai_at <= NOW() - INTERVAL '1 hour'
                   AND c.followup_last_ai_at >= NOW() - INTERVAL '4 days'
                   AND EXTRACT(ISODOW FROM NOW() AT TIME ZONE 'America/Sao_Paulo') BETWEEN 1 AND 5
                   AND (NOW() AT TIME ZONE 'America/Sao_Paulo')::time >= TIME '09:00'
                   AND (NOW() AT TIME ZONE 'America/Sao_Paulo')::time < TIME '18:00'
                   AND EXISTS (
                       SELECT 1 FROM support_whatsapp_connection conn
                       WHERE conn.session_name = $5
                         AND conn.desired_state = 'connected'
                         AND conn.status = 'WORKING'
                         AND conn.bot_enabled
                   )
                 RETURNING c.id`,
                [candidate.id, candidate.chat_id, candidate.followup_anchor_inbound_at,
                 candidate.followup_last_ai_at, SUPPORT_WAHA_SESSION_NAME]
            );
            if (!reserved.rowCount) return null;

            const dedupeKey = "support:followup:" + candidate.id + ":" +
                new Date(candidate.followup_anchor_inbound_at).getTime();
            const logged = await client.query<{ id: string }>(
                `INSERT INTO support_messages (conversation_id, direction, body, dedupe_key, send_status)
                 VALUES ($1, 'outbound', $2, $3, 'pending')
                 ON CONFLICT (dedupe_key) WHERE dedupe_key IS NOT NULL DO NOTHING
                 RETURNING id`,
                [candidate.id, text, dedupeKey]
            );
            return logged.rows[0]?.id ?? null;
        });
        if (!messageId) return 0;

        try {
            if (await isSupportConversationBlacklisted(candidate.id)) {
                await query("DELETE FROM support_messages WHERE id = $1 AND send_status = 'pending'", [messageId]);
                return 0;
            }
            await sendWahaText(SUPPORT_WAHA_SESSION_NAME, candidate.chat_id, text);
            await query("UPDATE support_messages SET send_status = 'sent', error = NULL WHERE id = $1", [messageId]);
            await query("UPDATE support_conversations SET last_outbound_at = NOW(), updated_at = NOW() WHERE id = $1", [candidate.id]);
            return 1;
        } catch (error) {
            await query(
                "UPDATE support_messages SET send_status = 'failed', error = $2 WHERE id = $1",
                [messageId, error instanceof Error ? error.message.slice(0, 500) : "WAHA send failed"]
            );
            console.warn("[SUPPORT_FOLLOWUP] send_unconfirmed_or_failed:", error);
            return 0;
        }
    });
}
