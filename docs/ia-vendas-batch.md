# IA Vendas analysis execution

Deep analysis uses immediate OpenAI Responses API inference with `IA_VENDAS_ANALYSIS_MODEL` (default `gpt-6.2-sol`). The normal customer chat endpoint continues to reject deep analysis. Reports use the existing restaurant snapshot, verification tools, structured report format and proposal review.

Before final synthesis, if the model has skipped the joint revenue estimate, the server runs the existing projection calculator against measurable, pending proposals from this run and the frozen sales snapshot. The final report includes the projection or an explicit reason why there is insufficient evidence, with no extra model round.

## Owner requests

`POST /api/ia-vendas` with `command: "request_analysis"` (legacy alias `"start_analysis"`) reserves the run immediately for an authenticated restaurant owner with active iMenu Plus. It returns HTTP 202 and starts synchronous model inference through Next's `after()` callback. The workspace polls the persisted run. A restaurant-scoped run lock serializes requests and returns an existing running or recently completed report. A new owner-requested report is available seven days after the last completed analysis. The previous report stays visible while a new one runs.

## Start an analysis

`POST /api/ia-vendas/analysis`

Authorization: `Bearer <IA_VENDAS_ANALYSIS_SECRET>` (falls back to `CRON_SECRET`). The secret is server-only. Body:

```json
{
  "restaurant_id": "restaurant UUID",
  "run_id": "optional UUID used as an idempotency key",
  "text": "optional analysis instructions"
}
```

Returns HTTP 200 with `run_id`, `conversation_id`, `mode: "immediate"`, `status: "completed"` after generation. Repeating an existing run ID returns its status without creating another run. Reports and actions appear in the existing Análise workspace.

## Immediate test

`POST /api/ia-vendas/analysis/test`

This legacy alias calls the same protected immediate entry point. Both routes create proposals for review; publication and application still require owner approval.

## Legacy Batch processing (inactive)

`GET /api/cron/ia-vendas-analysis`, authorized with `Bearer <CRON_SECRET>`.

The endpoint remains inert (`API_ANALYSIS_BATCH_ENABLED = false`) so enabling on-demand inference cannot automatically resume old paid Batch jobs. The checkpoint and polling implementation is retained for compatibility with historical records; new analyses never queue Batch jobs.

Each model round is a separate Batch request to `/v1/responses` with a 24-hour completion window. An analysis can take several rounds, so 24 hours is per round, not a promise for the entire report. Results are matched by `custom_id`. Tools run locally after a completed round, then their complete outputs go into the next Batch round. The last round forces synthesis. There is no automatic fallback to synchronous inference.

`ia_vendas_runs.result.batch` stores private snapshots, input, provider IDs, completed responses and tool results until synthesis. The customer API returns only Batch status/round. Cross-process locks prevent concurrent replay, stable action IDs prevent duplicate proposals, and model usage is recorded once per response. On completion, private processing checkpoints are removed; the structured report, coverage, selected evidence, action links, snapshots and token-cycle diagnostics remain. On provider failure or expiry without usable output, the partial report and prepared proposals remain available.

No schema changes or monthly analysis token quota were added. The immediate analysis has a 120,000 input and 16,000 output token budget per run, including verification and final synthesis. Image generation is excluded from analysis tools. Apply/reject/undo retain their existing behavior and conflict checks.
