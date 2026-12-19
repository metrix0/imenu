import { query } from "@/lib/database/sql";
import { AI_FAILURE_DELIVERY_PREFIX, AI_FINAL_FAILURE_OPERATION_PREFIX, AI_FUNCTIONAL_LABELS as labels, IMAGE_GENERATION_FAILURE_OPERATION, isProductionAlertRuntime, recordDevAlert, type AiFunctionalFailure } from "@/lib/dev/health";

const failureEvents = `WITH bounds AS (
    SELECT COALESCE($3::timestamptz, now() - interval '24 hours') AS since,
           COALESCE($4::timestamptz, now()) AS through
), recent_events AS (
    SELECT CASE WHEN fingerprint LIKE $5 || 'direct:%' THEN substring(fingerprint from char_length($5::text) + 1)
                ELSE 'alert:' || id::text END AS failure_id,
           CASE WHEN operation = $1 THEN 'images'
                ELSE substring(operation from char_length($2::text) + 1) END AS feature,
           created_at AS failed_at, message AS detail, http_status
    FROM public.dev_alerts, bounds
    WHERE source = 'openai' AND severity IN ('info', 'critical')
      AND created_at BETWEEN bounds.since AND bounds.through
      AND (operation = $1 OR operation LIKE $2 || '%')
), recent_runs AS (
    SELECT r.id, r.kind, r.status, r.finished_at, r.result, c.kind AS conversation_kind
    FROM public.ia_vendas_runs r
    LEFT JOIN public.ia_vendas_conversations c ON c.id = r.conversation_id AND c.restaurant_id = r.restaurant_id
    CROSS JOIN bounds
    WHERE r.kind IN ('analysis', 'chat') AND r.status IN ('completed', 'failed')
      AND r.finished_at BETWEEN bounds.since AND bounds.through
), last_tool AS (
    SELECT DISTINCT ON (r.id, cycle.value->>'name') r.id, r.finished_at, cycle.value
    FROM recent_runs r
    CROSS JOIN LATERAL jsonb_array_elements(
        CASE WHEN jsonb_typeof(r.result->'cycles') = 'array' THEN r.result->'cycles' ELSE '[]'::jsonb END
    ) WITH ORDINALITY AS cycle(value, ordinality)
    WHERE cycle.value->>'phase' = 'tool'
      AND cycle.value->>'name' IN ('read_report', 'read_data', 'read_proposals', 'propose_action',
        'sales_metrics', 'measure_actions', 'search_imenu_knowledge', 'estimate_revenue')
    ORDER BY r.id, cycle.value->>'name', (cycle.value->>'status' = 'retry_failed') DESC NULLS LAST, cycle.ordinality DESC
), failures AS (
    SELECT * FROM recent_events
    UNION ALL
    SELECT 'tool:' || id::text || ':' || (value->>'name'), 'tool:' || (value->>'name'),
           finished_at, NULL::text, NULL::integer
    FROM last_tool WHERE value->>'status' IN ('failed', 'retry_failed')
    UNION ALL
    SELECT 'run:' || id::text, CASE WHEN kind = 'analysis' THEN 'analysis'
                WHEN conversation_kind = 'analysis' OR result->>'report_id' IS NOT NULL THEN 'salesChat'
                ELSE 'assistant' END, finished_at, NULL::text, NULL::integer
    FROM recent_runs WHERE status = 'failed'
    UNION ALL
    SELECT 'scan:' || id::text, 'menuScan', COALESCE(analysis_finished_at, created_at), NULL::text, NULL::integer
    FROM public.menu_scan_events, bounds
    WHERE COALESCE(analysis_finished_at, created_at) BETWEEN bounds.since AND bounds.through
      AND (analysis_finished_at IS NOT NULL OR (attempt_id IS NULL AND elapsed_ms > 0))
      AND reused_from_attempt_id IS NULL AND outcome IS DISTINCT FROM 'success'
      AND nullif(trim(openai_error), '') IS NOT NULL
)`;

function failureParams(since: string | null, through: string | null) {
    return [IMAGE_GENERATION_FAILURE_OPERATION, AI_FINAL_FAILURE_OPERATION_PREFIX, since, through, AI_FAILURE_DELIVERY_PREFIX];
}

// Historical counts are displayed for diagnostics. Image generation uses its
// own terminal telemetry; the same error in a tool cycle must not count again.
export async function readAiFunctionalFailures(): Promise<AiFunctionalFailure[]> {
    const result = await query<{ feature: string; last_hour: number; last_day: number }>(
        `${failureEvents}
        SELECT feature, count(*) FILTER (WHERE failed_at >= now() - interval '1 hour')::int AS last_hour,
               count(*)::int AS last_day
        FROM failures GROUP BY feature ORDER BY feature`,
        failureParams(null, null)
    );
    return result.rows.flatMap(row => Object.hasOwn(labels, row.feature)
        ? [{ feature: row.feature, label: labels[row.feature], lastHour: Number(row.last_hour), lastDay: Number(row.last_day) }]
        : []);
}

const cursorSource = "openai:functional-failure-alarms";
type FailureEvent = {
    failure_id: string;
    feature: string;
    failed_at: string;
    detail: string | null;
    http_status: number | null;
};

export async function checkAiFunctionalFailureAlarms(): Promise<void> {
    if (!isProductionAlertRuntime()) return;

    // Start at the previous production probe when upgrading, so the old
    // historical failure counters cannot replay alarms on activation.
    await query(
        `INSERT INTO public.dev_integration_status (source, ok, checked_at, check_kind, state, operation, detail)
         SELECT $1, true, baseline, 'probe', 'connected', 'Alarmes de falha de IA', baseline::text
         FROM (SELECT COALESCE((SELECT checked_at FROM public.dev_integration_status WHERE source='openai'), now()) AS baseline) initial
         ON CONFLICT (source) DO NOTHING`, [cursorSource]
    );
    const { rows: [cursor] } = await query<{ since: string; through: string }>(
        `SELECT GREATEST(checked_at - interval '15 minutes', detail::timestamptz)::text AS since,
                clock_timestamp()::text AS through
         FROM public.dev_integration_status WHERE source=$1`, [cursorSource]
    );
    if (!cursor) throw new Error("Cursor de alarmes de IA indisponível.");

    const { rows } = await query<FailureEvent>(
        `${failureEvents}
         SELECT failure_id, feature, failed_at::text, detail, http_status FROM failures f
         WHERE NOT EXISTS (SELECT 1 FROM public.dev_alerts a
             WHERE a.fingerprint = $5 || f.failure_id AND a.phone_notified)
         ORDER BY failed_at, failure_id`,
        failureParams(cursor.since, cursor.through)
    );

    const deliveries = await Promise.allSettled(rows.filter(failure => Object.hasOwn(labels, failure.feature)).map(failure => {
        const label = labels[failure.feature];
        return recordDevAlert({
            source: "openai", severity: "critical", trigger: "alarm", repeatAlarm: false,
            title: `ALARM TRIGGER - IA: falha em ${label}`,
            message: `${label}: falha final em ${failure.failed_at}.\n${failure.detail ? failure.detail + "\n" : ""}Referência: ${failure.failure_id}. Consulte /dev/health.`,
            operation: label, httpStatus: failure.http_status,
            deliveryKey: AI_FAILURE_DELIVERY_PREFIX + failure.failure_id,
        });
    }));

    // Advancing only after successful delivery keeps unfinished notifications
    // eligible. Stable fingerprints also protect the overlap and concurrent probes.
    if (deliveries.every(delivery => delivery.status === "fulfilled" && delivery.value.phoneNotified)) {
        await query("UPDATE public.dev_integration_status SET checked_at=GREATEST(checked_at,$2::timestamptz) WHERE source=$1",
            [cursorSource, cursor.through]);
    }
    await query(`UPDATE public.dev_alerts SET resolved_at=NOW(),last_seen_at=NOW()
                 WHERE source='openai' AND incident_key LIKE 'integration:openai:feature:%' AND resolved_at IS NULL`);
}
