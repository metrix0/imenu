import { randomUUID, timingSafeEqual } from "crypto";
import { query, withTransaction } from "@/lib/database/sql";
import { runChat } from "./chat";
import { dispatchableAnalysesSql, MAX_AUTOMATIC_ANALYSIS_ATTEMPTS } from "./automaticAnalysis";
import { beginRun, finishRun } from "./runs";
import { isUuid } from "./catalog";
import { failure } from "./http";
import { SalesError } from "./types";

// New analyses run immediately. Do not resume old paid Batch jobs automatically.
const API_ANALYSIS_BATCH_ENABLED = false;

export function authorizeAnalysis(request: Request, cron = false) {
  const secret = (cron ? process.env.CRON_SECRET : process.env.IA_VENDAS_ANALYSIS_SECRET || process.env.CRON_SECRET)?.trim();
  const provided = request.headers.get("authorization") || "";
  const expected = secret ? `Bearer ${secret}` : "";
  if (!expected || Buffer.byteLength(provided) !== Buffer.byteLength(expected) ||
      !timingSafeEqual(Buffer.from(provided), Buffer.from(expected)))
    throw new SalesError("Não autorizado.", 401);
}

export async function analysisConversation(restaurant: string) {
  if (!(await query("SELECT id FROM public.restaurants WHERE id=$1", [restaurant])).rowCount)
    throw new SalesError("Restaurante não encontrado.", 404);
  return (await query(
    "INSERT INTO public.ia_vendas_conversations (restaurant_id,kind,title) VALUES ($1,'analysis','Análise') ON CONFLICT(restaurant_id) WHERE kind='analysis' DO UPDATE SET archived=false RETURNING id",
    [restaurant],
  )).rows[0].id as string;
}

export async function processAnalysisBatches() {
  if (!API_ANALYSIS_BATCH_ENABLED) return [];
  const jobs = (await query(
    "SELECT id,restaurant_id FROM public.ia_vendas_runs WHERE status='running' AND kind='analysis' AND result->'batch'->>'mode'='batch' ORDER BY coalesce(result->'batch'->>'polled_at',created_at::text) LIMIT 3",
  )).rows;
  const processed: string[] = [];
  const deadline = Date.now() + 180000;
  for (const job of jobs) {
    if (Date.now() >= deadline) break;
    // Cross-process lock protects checkpoint replay and final report persistence.
    // No run row is locked while tools use their own transactions.
    await withTransaction(async (c) => {
      const locked = (await c.query("SELECT pg_try_advisory_xact_lock(hashtextextended($1,9)) locked", [job.id])).rows[0].locked;
      if (!locked) return;
      const current = (await query(
        "SELECT result,created_at FROM public.ia_vendas_runs WHERE restaurant_id=$1 AND id=$2 AND status='running'",
        [job.restaurant_id, job.id],
      )).rows[0];
      if (!current) return;
      const batch = current.result.batch;
      if (!batch.checkpoint) {
        if (Date.now() - Date.parse(current.created_at) > 360000)
          await finishRun(job.restaurant_id, job.id, { report: current.result.report || null }, "A preparação da análise foi interrompida. Inicie uma nova análise.");
        return;
      }
      await query(
        "UPDATE public.ia_vendas_runs SET result=jsonb_set(result,'{batch,polled_at}',to_jsonb(now())) WHERE restaurant_id=$1 AND id=$2 AND status='running'",
        [job.restaurant_id, job.id],
      );
      await runChat({ ...batch.args, resume: batch.checkpoint, batchLocked: true, send: () => {} });
      processed.push(job.id);
    });
  }
  return processed;
}

const analysisPrompt = "Analise meu restaurante e priorize as melhorias com maior impacto.";

export async function processDueAnalyses() {
  const { rows } = await query<{ restaurant_id: string; reason: string }>(
    `${dispatchableAnalysesSql} ORDER BY due_at, restaurant_id LIMIT 2`,
  );
  return Promise.all(rows.map(async ({ restaurant_id: restaurant, reason }) => {
    let lastFailure: { restaurant: string; run: string; status: "failed" } | undefined;
    for (let attempt = 0; attempt < MAX_AUTOMATIC_ANALYSIS_ATTEMPTS; attempt += 1) {
      const run = randomUUID();
      let reserved = false;
      try {
        const conversation = await analysisConversation(restaurant);
        const existing = await beginRun(restaurant, conversation, run, "analysis", { automatic: true, reason });
        if (existing) return lastFailure ?? { restaurant, status: "skipped" };
        reserved = true;
        await runChat({
          restaurant, conversation, run, text: analysisPrompt, attachments: [],
          deep: true, immediate: true, reservedRun: true, send: () => {},
        });
        const { rows: [saved] } = await query(
          `SELECT status, result->'report'->>'status' AS report_status
           FROM public.ia_vendas_runs WHERE restaurant_id=$1 AND id=$2`, [restaurant, run],
        );
        if (saved?.status !== "completed" || saved.report_status !== "complete")
          throw new Error("Análise automática incompleta.");
        return { restaurant, run, status: "completed" };
      } catch (error) {
        console.error("[IA_VENDAS_AUTO]", restaurant, run, error);
        lastFailure = { restaurant, run, status: "failed" };
        if (!reserved) return lastFailure;
        await finishRun(restaurant, run, null, "Não foi possível concluir a análise automática.");
      }
    }
    return lastFailure;
  }));
}

// Internal on-demand entry point. Both protected routes use immediate inference.
export async function startAnalysis(request: Request) {
  try {
    authorizeAnalysis(request);
    const body = await request.json();
    if (!isUuid(body.restaurant_id) || (body.run_id != null && !isUuid(body.run_id)) ||
        (body.text != null && (typeof body.text !== "string" || !body.text.trim() || body.text.length > 8000)))
      throw new SalesError("Análise inválida.");
    const conversation = await analysisConversation(body.restaurant_id);
    const run = body.run_id || randomUUID();
    let error: string | undefined;
    let duplicateStatus: string | undefined;
    let duplicateRun: string | undefined;
    await runChat({ restaurant: body.restaurant_id, conversation, run,
      text: body.text?.trim() || analysisPrompt,
      attachments: [], deep: true, immediate: true,
      send: (event, data) => {
        if (event === "error") error = data.message;
        if (data.duplicate) {
          duplicateStatus = data.status;
          duplicateRun = data.run_id;
        }
      },
    });
    return Response.json({ run_id: duplicateRun || run, conversation_id: conversation,
      mode: "immediate",
      status: error ? "failed" : duplicateStatus || "completed",
      ...(error ? { error } : {}),
    }, { status: error ? 500 : 200 });
  } catch (e) { return failure(e); }
}
