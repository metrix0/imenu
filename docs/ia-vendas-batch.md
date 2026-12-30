# IA Vendas analysis execution

Deep analysis uses immediate OpenAI Responses API inference with `IA_VENDAS_ANALYSIS_MODEL` (default `gpt-6.2-sol`). The normal customer chat endpoint continues to reject deep analysis. Reports use the existing restaurant snapshot, verification tools, structured report format and proposal review.

The first tool round diagnoses and ranks commercial opportunities, then retrieves the evidence needed to verify them. The second revises priorities, prepares proposals and can request the joint estimate in the same response; the server processes proposals before the estimate. Analysis receives ranked cart suggestions with projected ranges based on completed-order cohorts, current prices and observed demand. The final report uses the verified estimate or the server calculates potential from referenced proposals against frozen sales, including the existing visibility profile for proven combos. Independent presentation and cart gains are combined conservatively with no duplicate product gains. If that yields no estimate, the server validates requested revenue opportunities against the finished report and real catalog and sales, then checks product reviews if needed. The estimate is the calculated range, including low or zero values. Insufficient order history or invalid sales data retains an explicit reason. A normal analysis uses three model rounds.

The final synthesis can estimate a revenue range for linked pending proposals without a dedicated calculation. The model supplies the observed metric and value, commercial effect and assumptions. The server verifies the frozen basis, conservative range and proposal, excludes gains already covered by the existing calculator, and combines overlapping estimates using the stronger range for each effect. The customer receives one projected total and the ordinary calculation breakdown.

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

## Automatic reports

The hourly `/api/cron/ia-plus-analysis-watch` checks overdue first reports, refreshes and incomplete owner requests. It sends one alert per missed threshold (2, 3, 12 and 13 hours), catching up at the latest threshold. Only the cron secret also starts the automatic sweep after the response. The legacy watch token can only check alerts.

`GET /api/cron/ia-vendas-analysis` runs the same sweep as a daily fallback. Each sweep selects up to two paid restaurants with ten completed orders or an owner request since activation. It rechecks access, report age and active work under the restaurant lock before immediate inference. First reports are due upon eligibility, refreshes 25 days after completion. A failed automatic report is retried immediately, with at most two retries per report cycle. The 28-day sales window and seven-day owner cooldown are unchanged.

## Legacy Batch processing (inactive)

Legacy Batch jobs remain disabled and never resume in either scheduler. Each model round is a separate Batch request to `/v1/responses` with a 24-hour completion window. An analysis can take several rounds, so 24 hours is per round, not a promise for the entire report. Results are matched by `custom_id`. Tools run locally after a completed round, then their complete outputs go into the next Batch round. The last round forces synthesis. There is no automatic fallback to synchronous inference.

`ia_vendas_runs.result.batch` stores private snapshots, input, provider IDs, completed responses and tool results until synthesis. The customer API returns only Batch status/round. Cross-process locks prevent concurrent replay, stable action IDs prevent duplicate proposals, and model usage is recorded once per response. On completion, private processing checkpoints are removed; the structured report, coverage, selected evidence, action links, snapshots and token-cycle diagnostics remain. On provider failure or expiry without usable output, the partial report and prepared proposals remain available.

No schema changes or monthly analysis token quota were added. The immediate analysis has a 200,000 input and 16,000 output token budget per run, including verification and final synthesis. Image generation is excluded from analysis tools. Apply/reject/undo retain their existing behavior and conflict checks.
