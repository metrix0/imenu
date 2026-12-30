import { ANALYSIS_PROJECTION_MIN_ORDERS } from "./types";

export const AUTOMATIC_ANALYSIS_DAYS = 25;
export const MAX_AUTOMATIC_ANALYSIS_ATTEMPTS = 3;

// Eligibility is independent of attempts. The watchdog must also see work that never started.
export const dueAnalysesSql = `
  SELECT addon.id AS addon_id, addon.restaurant_id, addon.activated_at,
         CASE WHEN report.finished_at IS NULL OR report.finished_at < addon.activated_at
              THEN 'first' ELSE 'refresh' END AS reason,
         eligibility.due_at,
         GREATEST(addon.activated_at, report.finished_at) AS cycle_started_at
  FROM public.restaurant_addons addon
  JOIN public.restaurants r ON r.id = addon.restaurant_id
  JOIN auth.users u ON u.id = r.user_id
  LEFT JOIN LATERAL (
    SELECT COALESCE(v.finished_at, v.created_at) AS finished_at
    FROM public.ia_vendas_runs v
    WHERE v.restaurant_id = addon.restaurant_id AND v.kind = 'analysis'
      AND v.status = 'completed' AND v.result->>'detached_at' IS NULL
      AND v.result->'report'->>'status' = 'complete'
    ORDER BY COALESCE(v.finished_at, v.created_at) DESC LIMIT 1
  ) report ON TRUE
  LEFT JOIN LATERAL (
    SELECT GREATEST(o.created_at, o.updated_at AT TIME ZONE 'UTC') AS completed_at
    FROM public.orders o
    WHERE o.restaurant_id = addon.restaurant_id AND o.status = 'done'
    ORDER BY 1, o.id OFFSET ${ANALYSIS_PROJECTION_MIN_ORDERS - 1} LIMIT 1
  ) ready ON TRUE
  LEFT JOIN LATERAL (
    SELECT MIN(m.created_at) AS requested_at
    FROM public.ia_vendas_messages m
    JOIN public.ia_vendas_conversations c ON c.id=m.conversation_id AND c.restaurant_id=m.restaurant_id
    WHERE m.restaurant_id=addon.restaurant_id AND c.kind='analysis' AND m.role='user'
      AND m.cards @> '[{"type":"analysis_request"}]'::jsonb AND m.created_at >= addon.activated_at
  ) request ON TRUE
  CROSS JOIN LATERAL (
    SELECT GREATEST(addon.activated_at, LEAST(ready.completed_at, request.requested_at),
      CASE WHEN report.finished_at >= addon.activated_at
           THEN report.finished_at + INTERVAL '${AUTOMATIC_ANALYSIS_DAYS} days' END) AS due_at
  ) eligibility
  WHERE addon.product_key = 'ia_plus' AND addon.activated_at IS NOT NULL
    AND (ready.completed_at IS NOT NULL OR request.requested_at IS NOT NULL)
    AND public.imenu_plus_has_access(addon) AND eligibility.due_at <= NOW()
    AND u.deleted_at IS NULL AND LOWER(split_part(u.email,'@',2)) NOT IN ('johnvitor.com','imenuapp.com.br')
`;

// beginRun rechecks the active lease and the attempt limit under the restaurant lock.
export const dispatchableAnalysesSql = `
  SELECT due.* FROM (${dueAnalysesSql}) due
  WHERE NOT EXISTS (
    SELECT 1 FROM public.ia_vendas_runs v WHERE v.restaurant_id = due.restaurant_id
      AND v.status = 'running'
      AND (v.created_at >= NOW() - INTERVAL '6 minutes' OR v.result->'batch'->>'mode' = 'batch')
  ) AND (
    SELECT COUNT(*) FROM public.ia_vendas_runs v WHERE v.restaurant_id = due.restaurant_id
      AND v.kind = 'analysis' AND v.result->>'automatic' = 'true'
      AND v.created_at >= due.cycle_started_at
  ) < ${MAX_AUTOMATIC_ANALYSIS_ATTEMPTS}
`;
