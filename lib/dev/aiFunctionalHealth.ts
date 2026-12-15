import { query } from "@/lib/database/sql";
import { AI_FINAL_FAILURE_OPERATION_PREFIX, IMAGE_GENERATION_FAILURE_OPERATION, type AiFunctionalFailure } from "@/lib/dev/health";

const labels: Record<string, string> = {
    assistant: "Chat do assistente",
    salesChat: "Chat da análise",
    analysis: "Análise de vendas",
    images: "Geração de imagens",
    menuScan: "Importação de cardápio",
    support: "Suporte IA",
    supportFollowup: "Acompanhamento do suporte",
    supportAudio: "Transcrição de áudio",
    whatsapp: "Robô WhatsApp",
    "tool:read_report": "Leitura de relatório",
    "tool:read_data": "Consulta de dados",
    "tool:read_proposals": "Leitura de propostas",
    "tool:propose_action": "Criação de propostas",
    "tool:sales_metrics": "Consulta de vendas",
    "tool:measure_actions": "Medição de ações",
    "tool:search_imenu_knowledge": "Consulta de ajuda",
    "tool:estimate_revenue": "Estimativa de receita",
};

// Compare each feature independently. Five daily failures qualify only while
// at least one is recent.
export async function readAiFunctionalFailures(): Promise<AiFunctionalFailure[]> {
    const result = await query<{ feature: string; last_hour: number; last_day: number }>(
        `WITH recent_events AS (
    SELECT CASE WHEN operation = $1 THEN 'images'
                ELSE substring(operation from char_length($2::text) + 1) END AS feature,
           count(*) FILTER (WHERE created_at >= now() - interval '1 hour')::int AS last_hour,
           count(*)::int AS last_day
    FROM public.dev_alerts
    WHERE source = 'openai' AND severity = 'info'
      AND created_at >= now() - interval '24 hours'
      AND (operation = $1 OR operation LIKE $2 || '%')
    GROUP BY 1
), recent_cycles AS (
    SELECT r.id, r.created_at, cycle.value, cycle.ordinality
    FROM public.ia_vendas_runs r
    CROSS JOIN LATERAL jsonb_array_elements(
        CASE WHEN jsonb_typeof(r.result->'cycles') = 'array' THEN r.result->'cycles' ELSE '[]'::jsonb END
    ) WITH ORDINALITY AS cycle(value, ordinality)
    WHERE r.created_at >= now() - interval '24 hours'
      AND cycle.value->>'phase' = 'tool'
), last_tool AS (
    SELECT DISTINCT ON (id, value->>'name') id, created_at, value
    FROM recent_cycles
    WHERE value->>'name' IN ('read_report', 'read_data', 'read_proposals', 'propose_action',
        'sales_metrics', 'measure_actions', 'search_imenu_knowledge', 'estimate_revenue')
    ORDER BY id, value->>'name', ordinality DESC
), tool_errors AS (
    SELECT 'tool:' || (value->>'name') AS feature,
           count(*) FILTER (WHERE created_at >= now() - interval '1 hour')::int AS last_hour,
           count(*)::int AS last_day
    FROM last_tool WHERE value->>'status' = 'failed'
    GROUP BY 1
), image_errors AS (
    SELECT 'images' AS feature,
           count(*) FILTER (WHERE created_at >= now() - interval '1 hour')::int AS last_hour,
           count(*)::int AS last_day
    FROM recent_cycles
    WHERE value->>'name' = 'image_example' AND value->>'status' = 'failed'
      AND value->>'error' ~* '^[45][0-9]{2}[ :]|connection error|request timed out|timeout|ECONNRESET|fetch failed'
), run_errors AS (
    SELECT CASE WHEN r.kind = 'analysis' THEN 'analysis'
                WHEN c.kind = 'analysis' OR r.result->>'report_id' IS NOT NULL THEN 'salesChat'
                ELSE 'assistant' END AS feature,
           count(*) FILTER (WHERE r.finished_at >= now() - interval '1 hour')::int AS last_hour,
           count(*)::int AS last_day
    FROM public.ia_vendas_runs r
    LEFT JOIN public.ia_vendas_conversations c ON c.id = r.conversation_id AND c.restaurant_id = r.restaurant_id
    WHERE r.kind IN ('analysis', 'chat') AND r.status = 'failed'
      AND r.finished_at >= now() - interval '24 hours'
    GROUP BY 1
), scan_errors AS (
    SELECT 'menuScan' AS feature,
           count(*) FILTER (WHERE created_at >= now() - interval '1 hour')::int AS last_hour,
           count(*)::int AS last_day
    FROM public.menu_scan_events
    WHERE created_at >= now() - interval '24 hours' AND outcome IS DISTINCT FROM 'success'
      AND nullif(trim(openai_error), '') IS NOT NULL
)
SELECT feature, max(last_hour)::int AS last_hour, max(last_day)::int AS last_day
FROM (
    SELECT * FROM recent_events UNION ALL SELECT * FROM tool_errors
    UNION ALL SELECT * FROM image_errors UNION ALL SELECT * FROM run_errors
    UNION ALL SELECT * FROM scan_errors
) failures
GROUP BY feature
HAVING max(last_day) > 0
ORDER BY feature`,
        [IMAGE_GENERATION_FAILURE_OPERATION, AI_FINAL_FAILURE_OPERATION_PREFIX]
    );
    // Only terminal operation outcomes qualify; raw provider attempts remain diagnostic.
    // Run/cycle records and final telemetry may describe the same error.
    // Use the greater count rather than their sum. Count only the final outcome
    // of each tool per run so successful retries do not create an outage.
    return result.rows.flatMap(row => {
        const lastHour = Number(row.last_hour), lastDay = Number(row.last_day);
        return Object.hasOwn(labels, row.feature) && (lastHour >= 3 || (lastHour >= 1 && lastDay >= 5))
            ? [{ feature: row.feature, label: labels[row.feature], lastHour, lastDay }]
            : [];
    });
}
