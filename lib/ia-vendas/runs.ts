import { dispatchableAnalysesSql } from "./automaticAnalysis";
import {
  aiAccess,
  FREE_AI_MESSAGE_TOKENS,
  IaImageLimitReached,
  IaPlusRequired,
} from "./access";
import type { PoolClient } from "pg";
import { query, withTransaction } from "@/lib/database/sql";
import { hasIMenuPlusAccess } from "@/lib/addons/access";
import { ANALYSIS_REQUEST_CARD, LIMITS, MODELS } from "./config";
import { monthlyAllowanceRemaining } from "./creditMath";
import { ANALYSIS_REQUEST_COOLDOWN_DAYS, ASSISTANT_CONVERSATION_LIMIT_MESSAGE, SalesError, type AnalysisReadiness } from "./types";
import { formatAiResetAt } from "./usageReset";
export async function readAnalysisReadiness(restaurant: string, client?: Pick<PoolClient, "query">): Promise<AnalysisReadiness> {
  const sql = `SELECT EXISTS(
      SELECT 1 FROM public.items WHERE restaurant_id=$1
      AND NULLIF(btrim(name),'') IS NOT NULL
      AND is_available IS DISTINCT FROM false
      AND (stock_enabled IS DISTINCT FROM true OR stock_quantity>0)
    ) AS has_available_items,
    (SELECT count(*)::int FROM public.orders WHERE restaurant_id=$1 AND status='done'
      AND created_at>=now()-interval '28 days' AND created_at<now()) AS completed_orders`;
  const result = client ? await client.query(sql, [restaurant]) : await query(sql, [restaurant]);
  const row = result.rows[0];
  const has_available_items = row?.has_available_items === true;
  const completed_orders = Number(row?.completed_orders || 0);
  return { has_available_items, completed_orders, can_request: has_available_items || completed_orders > 0 };
}

export async function assistantConversationLimit(
  restaurant: string,
  conversation: string,
  client?: Pick<PoolClient, "query">,
): Promise<string | null> {
  const statement = `SELECT r.error FROM public.ia_vendas_runs r
    JOIN public.ia_vendas_conversations c ON c.id=r.conversation_id AND c.restaurant_id=r.restaurant_id
    WHERE r.restaurant_id=$1 AND r.conversation_id=$2 AND c.kind='chat'
      AND r.kind='chat' AND r.status='failed' AND r.error=$3 LIMIT 1`;
  const params = [restaurant, conversation, ASSISTANT_CONVERSATION_LIMIT_MESSAGE];
  const result = client ? await client.query(statement, params) : await query(statement, params);
  return result.rows[0]?.error ?? null;
}

export async function beginRun(
  restaurant: string,
  conversation: string,
  id: string,
  kind: "chat" | "analysis" | "image",
  initialResult?: Record<string, unknown>,
) {
  return withTransaction(async (c) => {
    await c.query("SELECT pg_advisory_xact_lock(hashtextextended($1,1))", [
      restaurant,
    ]);
    const old = (
      await c.query(
        "SELECT id,status,result FROM public.ia_vendas_runs WHERE restaurant_id=$1 AND id=$2",
        [restaurant, id],
      )
    ).rows[0];
    if (old) return old;
    if (kind === "chat") {
      const limit = await assistantConversationLimit(restaurant, conversation, c);
      if (limit) throw new SalesError(limit, 409);
    }
    const expired = await c.query(
      "UPDATE public.ia_vendas_runs SET status='failed',error='Processamento interrompido.',finished_at=now(),reserved_input=0,reserved_output=0 WHERE restaurant_id=$1 AND status='running' AND created_at<now()-interval '6 minutes' AND coalesce(result->'batch'->>'mode','')<>'batch' RETURNING credit_input_reserved,credit_output_reserved,credit_included_input,credit_included_output,input_tokens,output_tokens",
      [restaurant],
    );
    for (const oldRun of expired.rows) {
      const inputAdjustment = Number(oldRun.credit_input_reserved) > 0
        ? Number(oldRun.credit_input_reserved) - Math.max(0, Number(oldRun.input_tokens) - Number(oldRun.credit_included_input))
        : 0;
      const outputAdjustment = Number(oldRun.credit_output_reserved) > 0
        ? Number(oldRun.credit_output_reserved) - Math.max(0, Number(oldRun.output_tokens) - Number(oldRun.credit_included_output))
        : 0;
      if (inputAdjustment || outputAdjustment) {
        await c.query(
          "UPDATE public.ia_vendas_credit_balances SET input_tokens=input_tokens+$2,output_tokens=output_tokens+$3,updated_at=NOW() WHERE restaurant_id=$1",
          [restaurant, inputAdjustment, outputAdjustment],
        );
      }
    }
    if (kind === "analysis" && initialResult?.automatic === true) {
      // Recheck eligibility under the same restaurant lock as owner/API requests.
      const due = await c.query(
        `SELECT 1 FROM (${dispatchableAnalysesSql}) eligible WHERE restaurant_id=$1`, [restaurant],
      );
      if (!due.rowCount) return { id, status: "skipped" };
    }
    const ownerRequested = kind === "analysis" && initialResult?.owner_requested === true;
    if (ownerRequested) {
      if (!(await hasIMenuPlusAccess(restaurant, c))) throw new IaPlusRequired();
      const existingAnalysis = (await c.query(
        `SELECT id,status FROM public.ia_vendas_runs
         WHERE restaurant_id=$1 AND kind='analysis' AND (
           status='running' OR (status='completed' AND result->>'detached_at' IS NULL
             AND result->'report'->>'status'='complete'
             AND coalesce(finished_at,created_at)>now()-($2::int * interval '24 hours')))
         ORDER BY (status='running') DESC,created_at DESC LIMIT 1`,
        [restaurant, ANALYSIS_REQUEST_COOLDOWN_DAYS],
      )).rows[0];
      if (existingAnalysis) return existingAnalysis;
      if (!(await readAnalysisReadiness(restaurant, c)).can_request)
        throw new SalesError("Cadastre um produto disponível no cardápio ou conclua um pedido para solicitar a análise.", 422);
    }
    if (
      (
        await c.query(
          "SELECT 1 FROM public.ia_vendas_runs WHERE restaurant_id=$1 AND status='running' AND ($2='analysis' OR coalesce(result->'batch'->>'mode','')<>'batch')",
          [restaurant, kind],
        )
      ).rowCount
    )
      throw new SalesError("Aguarde a resposta em andamento.", 409);
    const usage = (
      await c.query(
        "SELECT coalesce(sum(greatest(input_tokens,CASE WHEN status='running' THEN reserved_input ELSE 0 END)) FILTER (WHERE kind=$2),0)::float input,coalesce(sum(greatest(output_tokens,CASE WHEN status='running' THEN reserved_output ELSE 0 END)) FILTER (WHERE kind=$2),0)::float output,count(*) FILTER(WHERE created_at>now()-interval '1 minute')::int recent FROM public.ia_vendas_runs WHERE restaurant_id=$1 AND created_at>=date_trunc('month',now())",
        [restaurant, kind],
      )
    ).rows[0];
    const access = kind === "analysis" ? null : await aiAccess(restaurant, c);
    const free = !!access && !access.plus;
    const inputReservation = kind === "analysis" ? LIMITS.analysisInput :
      kind === "image" ? 0 : free ? FREE_AI_MESSAGE_TOKENS : LIMITS.runInput;
    const outputReservation = kind === "analysis" ? LIMITS.analysisOutput :
      kind === "image" ? 0 : LIMITS.chatOutput;
    const inputUsed = Number(usage.input || 0), outputUsed = Number(usage.output || 0);
    // Preserve the existing free allowance: the last free request may exceed
    // its small remaining balance. Purchased credits take over afterwards.
    const freeExhausted = free && Number(access.base_tokens_remaining) <= 0;
    if (kind === "image" && freeExhausted && Number(access?.purchased_credits.images || 0) <= 0) {
      throw new IaPlusRequired(
        "Seu limite gratuito foi atingido. Adquira iMenu Plus para continuar.",
      );
    }
    const includedInput = kind !== "chat" ? 0 : free
      ? (freeExhausted || inputUsed + inputReservation > LIMITS.monthlyChatInput ? 0 : inputReservation)
      : Math.min(inputReservation, monthlyAllowanceRemaining(LIMITS.monthlyChatInput, inputUsed));
    const includedOutput = kind !== "chat" ? 0 : free
      ? (freeExhausted || outputUsed + outputReservation > LIMITS.monthlyChatOutput ? 0 : outputReservation)
      : Math.min(outputReservation, monthlyAllowanceRemaining(LIMITS.monthlyChatOutput, outputUsed));
    const purchasedInput = kind !== "chat" ? 0 : inputReservation - includedInput;
    const purchasedOutput = kind !== "chat" ? 0 : outputReservation - includedOutput;

    if (purchasedInput || purchasedOutput) {
      const wallet = await c.query(
        `UPDATE public.ia_vendas_credit_balances
          SET input_tokens=input_tokens-$2, output_tokens=output_tokens-$3, updated_at=NOW()
          WHERE restaurant_id=$1 AND input_tokens >= $2 AND output_tokens >= $3
          RETURNING restaurant_id`,
        [restaurant, purchasedInput, purchasedOutput],
      );
      if (!wallet.rowCount) {
        if (free) {
          throw new IaPlusRequired(
            "Seu limite gratuito foi atingido. Adquira iMenu Plus para continuar.",
          );
        }
        const resetAt = formatAiResetAt(access?.tokens_reset_at);
        throw new SalesError(
          `Limite mensal de IA atingido.${resetAt ? ` Limites serão reiniciados em ${resetAt}.` : ""}`,
          429,
        );
      }
    }
    if ((kind !== "analysis" || ownerRequested) && usage.recent >= 5)
      throw new SalesError(
        "A IA atingiu a capacidade disponível. Tente novamente mais tarde. Caso precise de mais limite ou ajuda, entre em contato com o suporte.",
        429,
      );
    await c.query(
      `INSERT INTO public.ia_vendas_runs
         (id,restaurant_id,conversation_id,kind,model,reserved_input,reserved_output,result,
          credit_input_reserved,credit_output_reserved,credit_included_input,credit_included_output)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8::jsonb,$9,$10,$11,$12)`,
      [
        id, restaurant, conversation, kind,
        kind === "image" ? MODELS.image : MODELS[kind],
        inputReservation,
        kind === "chat" && free ? 0 : outputReservation,
        initialResult ? JSON.stringify(initialResult) : null,
        purchasedInput, purchasedOutput, includedInput, includedOutput,
      ],
    );
    if (ownerRequested) {
      // Retain the existing request marker for the analysis watchdog.
      await c.query(
        "INSERT INTO public.ia_vendas_messages (restaurant_id,conversation_id,role,content,cards) VALUES ($1,$2,'user','Solicitar análise',$3::jsonb)",
        [restaurant, conversation, ANALYSIS_REQUEST_CARD],
      );
    }
    return null;
  });
}
// Only extend a fully included Assistant run. Never draw on purchased credits.
export async function reserveAssistantRetryInput(restaurant: string, id: string, extra: number) {
  if (!Number.isSafeInteger(extra) || extra <= 0 || extra > LIMITS.assistantRetryInput) return false;
  return withTransaction(async c => {
    await c.query("SELECT pg_advisory_xact_lock(hashtextextended($1,1))", [restaurant]);
    const result = await c.query(
      `UPDATE public.ia_vendas_runs r
       SET reserved_input=reserved_input+$3, credit_included_input=credit_included_input+$3::int
       WHERE r.restaurant_id=$1 AND r.id=$2 AND r.kind='chat' AND r.status='running'
         AND r.created_at>=date_trunc('month',now())
         AND r.reserved_input=$4 AND r.credit_included_input=$4::int AND r.credit_input_reserved=0
         AND (SELECT coalesce(sum(greatest(input_tokens,CASE WHEN status='running' THEN reserved_input ELSE 0 END)),0)
              FROM public.ia_vendas_runs WHERE restaurant_id=$1 AND kind='chat'
              AND created_at>=date_trunc('month',now())) + $3::int <= $5`,
      [restaurant, id, extra, LIMITS.runInput, LIMITS.monthlyChatInput],
    );
    return result.rowCount === 1;
  });
}

export async function recordTokens(
  restaurant: string,
  id: string,
  input: number,
  output: number,
  cycle?: Record<string, unknown>,
) {
  await query(
    "UPDATE public.ia_vendas_runs SET input_tokens=input_tokens+$3,output_tokens=output_tokens+$4,result=CASE WHEN $5::jsonb IS NULL THEN result ELSE coalesce(result,'{}'::jsonb)||jsonb_build_object('cycles',coalesce(result->'cycles','[]'::jsonb)||$5::jsonb) END WHERE restaurant_id=$1 AND id=$2 AND status='running' AND ($6::text IS NULL OR NOT coalesce(result->'cycles','[]'::jsonb) @> jsonb_build_array(jsonb_build_object('response_id',$6::text)))",
    [restaurant, id, input, output, cycle ? JSON.stringify([cycle]) : null, cycle?.response_id || null],
  );
}
export async function reserveImage(restaurant: string, run: string): Promise<boolean | undefined> {
  return withTransaction(async (c) => {
    await c.query("SELECT pg_advisory_xact_lock(hashtextextended($1,1))", [restaurant]);
    const n = Number((
      await c.query(
        "SELECT coalesce(sum(image_count),0) n FROM public.ia_vendas_runs WHERE restaurant_id=$1 AND created_at>=date_trunc('month',now())",
        [restaurant],
      )
    ).rows[0].n);
    const access = await aiAccess(restaurant, c);
    const baseAvailable = n < LIMITS.images &&
      (access.plus || Number(access.base_images_remaining) > 0);
    let purchased = false;
    if (!baseAvailable) {
      const wallet = await c.query(
        `UPDATE public.ia_vendas_credit_balances SET images=images-1,updated_at=NOW()
         WHERE restaurant_id=$1 AND images>0 RETURNING restaurant_id`,
        [restaurant],
      );
      if (!wallet.rowCount) throw new IaImageLimitReached(access.plus, access.images_reset_at);
      purchased = true;
    }
    if (!(await c.query(
      "UPDATE public.ia_vendas_runs SET image_count=image_count+1 WHERE id=$1 AND restaurant_id=$2 AND status='running'",
      [run, restaurant],
    )).rowCount) throw new SalesError("Geração expirada.", 409);
    return purchased || undefined;
  });
}
export async function releaseImage(restaurant: string, run: string, purchased = false) {
  await withTransaction(async (c) => {
    await c.query("SELECT pg_advisory_xact_lock(hashtextextended($1,1))", [restaurant]);
    const changed = await c.query(
      "UPDATE public.ia_vendas_runs SET image_count=image_count-1 WHERE restaurant_id=$1 AND id=$2 AND image_count>0 RETURNING id",
      [restaurant, run],
    );
    if (purchased && changed.rowCount) {
      await c.query(
        "UPDATE public.ia_vendas_credit_balances SET images=images+1,updated_at=NOW() WHERE restaurant_id=$1",
        [restaurant],
      );
    }
  });
}
export async function finishRun(
  restaurant: string,
  id: string,
  result: any,
  error?: string,
  client?: PoolClient,
) {
  const execute = client
    ? (sql: string, params: any[]) => client.query(sql, params)
    : query;
  await execute(
    `WITH finished AS (
       UPDATE public.ia_vendas_runs
       SET status=$3,
           result=(coalesce(result,'{}'::jsonb)-'batch')||coalesce($4::jsonb,'{}'::jsonb)||
             CASE WHEN result->'batch'->>'mode'='batch' THEN
               jsonb_build_object('batch',jsonb_build_object('mode','batch','id',
                 result->'batch'->>'id','round',result->'batch'->'round','status',$3::text))
             ELSE '{}'::jsonb END,
           error=$5, finished_at=now(),reserved_input=0,reserved_output=0
       WHERE restaurant_id=$1 AND id=$2 AND status='running'
       RETURNING restaurant_id,credit_input_reserved,credit_output_reserved,
                 credit_included_input,credit_included_output,input_tokens,output_tokens
     ), refunded AS (
       UPDATE public.ia_vendas_credit_balances b
       SET input_tokens=b.input_tokens + CASE WHEN f.credit_input_reserved>0
             THEN f.credit_input_reserved-GREATEST(0,f.input_tokens-f.credit_included_input) ELSE 0 END,
           output_tokens=b.output_tokens + CASE WHEN f.credit_output_reserved>0
             THEN f.credit_output_reserved-GREATEST(0,f.output_tokens-f.credit_included_output) ELSE 0 END,
           updated_at=NOW()
       FROM finished f WHERE b.restaurant_id=f.restaurant_id
       RETURNING b.restaurant_id
     ) SELECT count(*) FROM finished`,
    [restaurant,id,error ? "failed" : "completed",JSON.stringify(result),error || null],
  );
}

