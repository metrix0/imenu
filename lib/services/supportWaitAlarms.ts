import { query } from "@/lib/database/sql";
import { isProductionAlertRuntime, recordDevAlert } from "@/lib/dev/health";
import { SUPPORT_CONVERSATION_BLACKLISTED_SQL } from "@/lib/services/supportExclusions";

const OVERDUE_WAITS_SQL = `
    WITH pending AS (
        SELECT c.id, r.name,
               CASE WHEN reply.at IS NULL OR reply.at < c.human_started_at THEN
                   COALESCE((
                       SELECT MAX(m.created_at) FROM support_messages m
                       WHERE m.conversation_id = c.id AND m.direction = 'inbound'
                         AND m.created_at > c.handoff_prompted_at AND m.created_at <= c.human_started_at
                   ), c.human_started_at)
               ELSE (
                   SELECT MIN(m.created_at) FROM support_messages m
                   WHERE m.conversation_id = c.id AND m.direction = 'inbound' AND m.created_at > reply.at
               ) END AS waiting_since
        FROM support_conversations c
        JOIN restaurants r ON r.id = c.restaurant_id
        JOIN restaurant_addons a ON a.restaurant_id = r.id AND a.product_key = 'ia_plus'
        CROSS JOIN LATERAL (
            SELECT GREATEST(c.last_human_reply_at, MAX(m.created_at)) AS at
            FROM support_messages m
            WHERE m.conversation_id = c.id AND m.created_at >= c.human_started_at
              AND m.direction = 'outbound' AND m.send_status = 'sent' AND m.model IS NULL
              AND (m.dedupe_key LIKE 'support:human:%' OR m.dedupe_key LIKE 'support:draft:%')
        ) reply
        WHERE c.mode = 'human' AND c.human_started_at IS NOT NULL
          AND NOT ${SUPPORT_CONVERSATION_BLACKLISTED_SQL} AND NOT c.blocked_handoff
          AND public.imenu_plus_has_access(a, NOW())
    )
    SELECT p.name, alarm.delivery_key
    FROM pending p
    CROSS JOIN LATERAL (
        SELECT p.waiting_since AT TIME ZONE 'America/Sao_Paulo' AS local_wait
    ) arrival
    CROSS JOIN LATERAL (
        SELECT arrival.local_wait::date + TIME '09:00' AS opens_at,
               arrival.local_wait::date + TIME '18:00' AS closes_at
    ) business
    CROSS JOIN LATERAL (
        SELECT LEAST(GREATEST(arrival.local_wait, business.opens_at), business.closes_at)
               + INTERVAL '3 hours' AS due_at
    ) deadline
    CROSS JOIN LATERAL (
        SELECT 'support-wait:' || p.id || ':' || EXTRACT(EPOCH FROM p.waiting_since) AS delivery_key
    ) alarm
    WHERE NOW() >= (
        CASE WHEN deadline.due_at <= business.closes_at THEN deadline.due_at
             ELSE business.opens_at + INTERVAL '1 day' + (deadline.due_at - business.closes_at)
        END AT TIME ZONE 'America/Sao_Paulo'
    )
      AND NOT EXISTS (
          SELECT 1 FROM public.dev_alerts a WHERE a.fingerprint = alarm.delivery_key AND a.phone_notified
      )
`;

export async function checkPlusSupportWaits(): Promise<number> {
    if (!isProductionAlertRuntime()) return 0;

    const { rows } = await query<{ name: string; delivery_key: string }>(OVERDUE_WAITS_SQL);
    const deliveries = await Promise.all(rows.map(wait => recordDevAlert({
        source: "support",
        severity: "critical",
        trigger: "alarm",
        title: "ALARM TRIGGER · iMenu Plus aguardando atendimento humano",
        message: `${wait.name} ultrapassou o prazo de atendimento humano. Abra /dev/support para responder.`,
        operation: "Atendimento humano",
        deliveryKey: wait.delivery_key,
    })));
    if (deliveries.some(delivery => delivery.deliveryError)) {
        throw new Error("Falha ao enviar alarme de atendimento humano.");
    }
    return deliveries.filter(delivery => delivery.phoneNotified).length;
}
