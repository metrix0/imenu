import { randomUUID } from "crypto";
import { after } from "next/server";
import { analysisPreview } from "@/lib/ia-vendas/paywall";
import { aiAccess, requireIaPlus, IaPlusRequired, IaImageLimitReached, saveImageLimitNotice } from "@/lib/ia-vendas/access";
import { analysisConversation } from "@/lib/ia-vendas/analysis";
import { runChat } from "@/lib/ia-vendas/chat";
import { assistantConversationLimit, beginRun, finishRun, readAnalysisReadiness } from "@/lib/ia-vendas/runs";
import { query, withTransaction } from "@/lib/database/sql";
import { authorize, failure } from "@/lib/ia-vendas/http";
import { SalesError, supportsIndividualReview, type Action } from "@/lib/ia-vendas/types";
import { isUuid } from "@/lib/ia-vendas/catalog";
import { signedAttachment } from "@/lib/ia-vendas/files";
import { execute, reviewOperation } from "@/lib/ia-vendas/actions";
import { applyProposal } from "@/lib/ia-vendas/application";
import { imageUrl } from "@/lib/ia-vendas/data";
import { ANALYSIS_REQUEST_CARD, LIMITS } from "@/lib/ia-vendas/config";
import { hasIMenuPlusAccess, readIMenuPlusAccess } from "@/lib/addons/access";
export const runtime = "nodejs";
export const maxDuration = 300;
async function latestCompletedAnalysisAt(restaurant: string): Promise<string | null> {
  const result = await query<{ finished_at: string }>(
    "SELECT finished_at FROM public.ia_vendas_runs WHERE restaurant_id=$1 AND kind='analysis' AND status='completed' AND finished_at IS NOT NULL AND result->>'detached_at' IS NULL AND result->'report'->>'status'='complete' ORDER BY finished_at DESC LIMIT 1",
    [restaurant],
  );
  return result.rows[0]?.finished_at || null;
}
export async function GET(request: Request) {
  try {
    const url = new URL(request.url),
      restaurant = await authorize(
        request,
        url.searchParams.get("restaurant_id"),
      );
    if (url.searchParams.get("plus_only") === "1") {
      const entitlement = await readIMenuPlusAccess(restaurant);
      return Response.json(entitlement, { headers: { "Cache-Control": "no-store" } });
    }
    if (url.searchParams.get("analysis_only") === "1") {
      return Response.json({ latest_analysis_finished_at: await latestCompletedAnalysisAt(restaurant) }, { headers: { "Cache-Control": "no-store" } });
    }
    if (url.searchParams.get("usage_only") === "1") {
      const [access, latest_analysis_finished_at] = await Promise.all([
        aiAccess(restaurant),
        latestCompletedAnalysisAt(restaurant),
      ]);
      return Response.json({ access, latest_analysis_finished_at }, { headers: { "Cache-Control": "no-store" } });
    }
    await query(
      "INSERT INTO public.ia_vendas_conversations (restaurant_id,kind,title) VALUES ($1,'analysis','Análise') ON CONFLICT(restaurant_id) WHERE kind='analysis' DO NOTHING",
      [restaurant],
    );
    const conversations = (
      await query(
        "SELECT id,kind,title,updated_at FROM public.ia_vendas_conversations WHERE restaurant_id=$1 AND NOT archived ORDER BY (kind='analysis') DESC,updated_at DESC LIMIT 100",
        [restaurant],
      )
    ).rows;
    const id = url.searchParams.get("conversation_id") || conversations[0].id;
    if (!isUuid(id) || !conversations.some((c) => c.id === id))
      throw new SalesError("Conversa não encontrada.", 404);
    const analysisConversation =
      conversations.find((c) => c.id === id)?.kind === "analysis";
    const before = url.searchParams.get("before");
    if (before && !Number.isFinite(Date.parse(before)))
      throw new SalesError("Cursor inválido.");
    const [messages, actions, memory, running, refs, analyses, conversation_limit] =
      await Promise.all([
        query(
          analysisConversation
            ? "SELECT m.*, (SELECT r.result->>'report_id' FROM public.ia_vendas_runs r WHERE r.restaurant_id=$1 AND (r.result->>'message_id'=m.id::text OR r.result->>'user_message_id'=m.id::text) LIMIT 1) report_id, (SELECT r.result->>'opportunity_id' FROM public.ia_vendas_runs r WHERE r.restaurant_id=$1 AND (r.result->>'message_id'=m.id::text OR r.result->>'user_message_id'=m.id::text) LIMIT 1) opportunity_id FROM public.ia_vendas_messages m WHERE restaurant_id=$1 AND conversation_id=$2 AND NOT (m.cards @> $5::jsonb) AND ($3::timestamptz IS NULL OR created_at<$3) AND ($4::boolean=false OR NOT EXISTS(SELECT 1 FROM public.ia_vendas_runs r WHERE r.restaurant_id=$1 AND r.kind='analysis' AND (r.result->>'message_id'=m.id::text OR r.result->>'user_message_id'=m.id::text))) ORDER BY created_at DESC,(role='assistant') DESC,id DESC LIMIT 51"
            : "SELECT * FROM public.ia_vendas_messages WHERE restaurant_id=$1 AND conversation_id=$2 AND ($3::timestamptz IS NULL OR created_at<$3) ORDER BY created_at DESC,(role='assistant') DESC,id DESC LIMIT 51",
          analysisConversation
            ? [restaurant, id, before, true, ANALYSIS_REQUEST_CARD]
            : [restaurant, id, before],
        ),
        query<Action>(
          `SELECT * FROM public.ia_vendas_actions WHERE restaurant_id=$1 AND conversation_id=$2 AND NOT EXISTS(SELECT 1 FROM public.ia_vendas_runs r WHERE r.restaurant_id=$1 AND r.id=ia_vendas_actions.run_id AND r.kind='analysis' AND (r.status<>'completed' OR r.result->'report'->>'status' IS DISTINCT FROM 'complete')) ORDER BY created_at DESC ${analysisConversation ? "" : "LIMIT 300"}`,
          [restaurant, id],
        ),
        query(
          "SELECT instructions FROM public.ia_vendas_memory WHERE restaurant_id=$1",
          [restaurant],
        ),
        query(
          "SELECT id,conversation_id,created_at,kind,result->'batch'->>'mode' mode FROM public.ia_vendas_runs WHERE restaurant_id=$1 AND status='running' AND (created_at>now()-interval '6 minutes' OR result->'batch'->>'mode'='batch') ORDER BY (kind='chat') DESC,created_at DESC",
          [restaurant],
        ),
        query(
          "SELECT id,name FROM public.items WHERE restaurant_id=$1 UNION ALL SELECT id,name FROM public.categories WHERE restaurant_id=$1 UNION ALL SELECT g.id,g.name FROM public.item_subcategories g JOIN public.items i ON i.id=g.item_id WHERE i.restaurant_id=$1 UNION ALL SELECT s.id,s.name FROM public.subitems s JOIN public.item_subcategories g ON g.id=s.item_subcategory_id JOIN public.items i ON i.id=g.item_id WHERE i.restaurant_id=$1 UNION ALL SELECT u.id,i.name FROM public.upsell u JOIN public.items i ON i.id=u.item_id WHERE u.restaurant_id=$1 UNION ALL SELECT p.id,i.name FROM public.promotions p JOIN public.items i ON i.id=p.item_id WHERE p.restaurant_id=$1",
          [restaurant],
        ),
        analysisConversation
          ? query(
              "SELECT id,status,(result-'batch')||CASE WHEN result->'batch'->>'mode'='batch' THEN jsonb_build_object('batch',jsonb_build_object('mode','batch','status',result->'batch'->>'status','round',result->'batch'->'round')) ELSE '{}'::jsonb END result,created_at,finished_at FROM public.ia_vendas_runs WHERE restaurant_id=$1 AND conversation_id=$2 AND kind='analysis' AND status='completed' AND result->>'detached_at' IS NULL AND result->'report'->>'status'='complete' ORDER BY created_at DESC",
              [restaurant, id],
            )
          : Promise.resolve({ rows: [] }),
        analysisConversation ? null : assistantConversationLimit(restaurant, id),
      ]);
    const activeRuns = new Set(running.rows.map(run => run.id));
    const readyImages = new Set(actions.rows.filter(action => !!action.image).map(action => action.id));
    const hydrated = await Promise.all(
      messages.rows
        .slice(0, 50)
        .reverse()
        .map(async (m) => {
          const pending = m.cards.filter((card: any) => card.type === "image_pending" && !activeRuns.has(card.run_id));
          // A completed run can race the initial read of its message. Re-read
          // the final card state before deciding a preview was interrupted.
          const latest = pending.length ? (await query(
            "SELECT cards FROM public.ia_vendas_messages WHERE restaurant_id=$1 AND conversation_id=$2 AND id=$3",
            [restaurant, id, m.id],
          )).rows[0]?.cards : null;
          const messageCards = m.cards.map((card: any) => {
            if (card.type === "item") return { ...card, image_url: imageUrl(card.image_path) };
            if (card.type !== "image_pending") return card;
            if (readyImages.has(card.id)) return { type: "action", id: card.id };
            if (activeRuns.has(card.run_id)) return card;
            const updated = latest?.find((entry: any) => entry.id === card.id);
            if (updated?.type === "image_failed") return updated;
            // The action query may have preceded the final message update.
            if (updated?.type === "action") return card;
            return { ...card, type: "image_failed", error: "Geração interrompida. Peça uma nova prévia." };
          });
          return {
            ...m,
            attachments: await Promise.all(m.attachment_ids.map((a: string) => signedAttachment(restaurant, a))),
            cards: messageCards,
          };
        }),
    );
    const hydratedActions = await Promise.all(
      actions.rows.map(async (a) => ({
        ...a,
        image: a.image
          ? {
              ...a.image,
              after: (await signedAttachment(restaurant, a.image.attachment_id))
                .url,
            }
          : undefined,
      })),
    );
    const benchmarkMenus = analyses.rows.flatMap(
      (analysis: any) =>
        analysis.result?.report?.benchmark_snapshot?.public_menus || [],
    );
    const benchmarkSlugs = [
      ...new Set<string>(
        benchmarkMenus
          .map((menu: any) => {
            try {
              return decodeURIComponent(
                new URL(String(menu.url)).pathname.split("/").filter(Boolean).join("/"),
              );
            } catch {
              return "";
            }
          })
          .filter(Boolean),
      ),
    ];
    const benchmarkLogoRows = benchmarkSlugs.length
      ? (
          await query(
            "SELECT url_slug,logo_url FROM public.restaurants WHERE url_slug=ANY($1::text[])",
            [benchmarkSlugs],
          )
        ).rows
      : [];
    const benchmarkLogos = new Map(
      benchmarkLogoRows.map((row) => [
        row.url_slug,
        imageUrl(row.logo_url, "restaurant-logos"),
      ]),
    );
    const hydratedAnalyses = analyses.rows.map((analysis: any) => {
      const report = analysis.result?.report,
        benchmark = report?.benchmark_snapshot;
      if (!benchmark?.public_menus?.length) return analysis;
      return {
        ...analysis,
        result: {
          ...analysis.result,
          report: {
            ...report,
            benchmark_snapshot: {
              ...benchmark,
              public_menus: benchmark.public_menus.map((menu: any) => {
                try {
                  const slug = decodeURIComponent(
                    new URL(String(menu.url)).pathname.split("/").filter(Boolean).join("/"),
                  );
                  return { ...menu, logo_url: benchmarkLogos.get(slug) || null };
                } catch {
                  return menu;
                }
              }),
            },
          },
        },
      };
    });
    // Vendas IA does not display quota balances. Actual AI actions still enforce quota on the server.
    const access = url.searchParams.get("surface") === "analysis" ? null : await aiAccess(restaurant);
    const plus = access?.plus ?? await hasIMenuPlusAccess(restaurant);
    const visibleAnalyses = plus ? hydratedAnalyses : hydratedAnalyses.map(analysisPreview);
    const [latest_analysis_finished_at, analysis_readiness] = await Promise.all([
      latestCompletedAnalysisAt(restaurant),
      analysisConversation && plus ? readAnalysisReadiness(restaurant) : null,
    ]);
    const activeAnalysis = running.rows.find((run) => run.kind === "analysis");
    const analysis_requestable = !!(analysisConversation && plus && !activeAnalysis && analysis_readiness?.can_request);
    const analysisFailure = analysis_requestable && url.searchParams.get("surface") === "analysis"
      ? (await query(
          `SELECT coalesce(error,'O processamento da análise foi interrompido. Solicite uma nova análise.') AS error
           FROM public.ia_vendas_runs WHERE restaurant_id=$1 AND kind='analysis'
             AND result->>'owner_requested'='true'
             AND created_at>coalesce($2::timestamptz,'-infinity'::timestamptz)
             AND (status='failed' OR (status='running' AND created_at<now()-interval '6 minutes'))
           ORDER BY created_at DESC LIMIT 1`,
          [restaurant, latest_analysis_finished_at],
        )).rows[0]?.error
      : null;
    const visibleIds = new Set(visibleAnalyses.flatMap(a => [...(a.result?.report?.opportunities || []), ...(a.result?.report?.review_items || [])].flatMap(o => o.action_ids || [])));
    return Response.json(
      {
        access,
        plus,
        restaurant_id: restaurant,
        conversation_id: id,
        conversation_limit,
        conversations,
        messages: analysisConversation && !plus ? [] : hydrated,
        analyses: analysisConversation ? visibleAnalyses : [],
        actions: analysisConversation && !plus ? hydratedActions.filter(a => visibleIds.has(a.id)) : hydratedActions,
        instructions: memory.rows[0]?.instructions || "",
        analysis_available_at: null,
        analysis_requestable,
        analysis_readiness,
        analysis_requested_at: analysisConversation && plus ? activeAnalysis?.created_at ?? null : null,
        ...(analysisFailure ? { error: analysisFailure } : {}),
        latest_analysis_finished_at,
        running: (analysisConversation ? activeAnalysis || running.rows[0] : running.rows[0]) || null,
        has_more: messages.rows.length > 50,
        references: Object.fromEntries(refs.rows.map((r) => [r.id, r.name])),
      },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (e) {
    return failure(e);
  }
}
export async function POST(request: Request) {
  try {
    const body = await request.json(),
      restaurant = await authorize(request, body.restaurant_id);
    if (body.command === "view_analysis") {
      // Free owners can view their report preview; tracking does not unlock any actions.
      if (!isUuid(body.analysis_id)) throw new SalesError("Análise inválida.");
      // Analytics only: update the report metadata, never its contents or conversation.
      await query(
        `UPDATE public.ia_vendas_runs
          SET result = jsonb_set(result, '{last_viewed_at_ms}', to_jsonb(floor(EXTRACT(EPOCH FROM NOW()) * 1000)), true)
          WHERE restaurant_id=$1 AND id=$2 AND kind='analysis' AND status='completed'
            AND result->>'detached_at' IS NULL AND result->'report'->>'status'='complete'
            AND CASE WHEN jsonb_typeof(result->'last_viewed_at_ms')='number'
              THEN (result->>'last_viewed_at_ms')::numeric < EXTRACT(EPOCH FROM NOW() - INTERVAL '1 hour') * 1000
              ELSE true END`,
        [restaurant, body.analysis_id],
      );
      return Response.json({ ok: true });
    }
    if (body.command === "request_analysis" || body.command === "start_analysis") {
      await requireIaPlus(restaurant);
      const conversation = await analysisConversation(restaurant);
      const run = randomUUID();
      const existing = await beginRun(restaurant, conversation, run, "analysis", { owner_requested: true });
      if (existing) return Response.json({
        requested: true, status: existing.status, run_id: existing.id, conversation_id: conversation,
      });
      // Persist the run before responding so reloads and concurrent requests see it.
      // Inference starts with the normal Responses API after the short HTTP response.
      try {
        after(async () => {
          try {
            await runChat({
              restaurant, conversation, run,
              text: "Analise meu restaurante e priorize as melhorias com maior impacto.",
              attachments: [], deep: true, immediate: true, reservedRun: true, send: () => {},
            });
          } catch {
            await finishRun(restaurant, run, null, "Não foi possível concluir a análise. Solicite uma nova análise.");
          }
        });
      } catch (error) {
        await finishRun(restaurant, run, null, "Não foi possível iniciar a análise. Solicite uma nova análise.");
        throw error;
      }
      return Response.json({
        requested: true,
        status: "running",
        run_id: run,
        conversation_id: conversation,
      }, { status: 202 });
    }
    if (body.command === "create_conversation") {
      const row = (
        await query(
          "INSERT INTO public.ia_vendas_conversations (restaurant_id) VALUES ($1) RETURNING id",
          [restaurant],
        )
      ).rows[0];
      return Response.json(row);
    }
    if (
      ["rename_conversation", "archive_conversation"].includes(body.command)
    ) {
      if (!isUuid(body.conversation_id))
        throw new SalesError("Conversa inválida.");
      if (
        body.command === "rename_conversation" &&
        (typeof body.title !== "string" ||
          !body.title.trim() ||
          body.title.length > 80)
      )
        throw new SalesError("Use um título de até 80 caracteres.");
      const r = await query(
        `UPDATE public.ia_vendas_conversations SET ${body.command === "rename_conversation" ? "title=$3" : "archived=true"},updated_at=now() WHERE restaurant_id=$1 AND id=$2 AND kind='chat'`,
        body.command === "rename_conversation"
          ? [restaurant, body.conversation_id, body.title.trim()]
          : [restaurant, body.conversation_id],
      );
      if (!r.rowCount) throw new SalesError("A conversa Análise é fixa.", 409);
      return Response.json({ ok: true });
    }
    if (body.command === "save_instructions") {
      if (
        typeof body.instructions !== "string" ||
        body.instructions.length > 12000
      )
        throw new SalesError("Use até 12.000 caracteres.");
      await query(
        "INSERT INTO public.ia_vendas_memory (restaurant_id,instructions) VALUES ($1,$2) ON CONFLICT(restaurant_id) DO UPDATE SET instructions=excluded.instructions,updated_at=now()",
        [restaurant, body.instructions],
      );
      return Response.json({ ok: true });
    }
    if (
      !["apply", "undo", "reject"].includes(body.command) ||
      !Array.isArray(body.ids) ||
      body.ids.length < 1 ||
      body.ids.length > 15 ||
      !body.ids.every(isUuid)
    )
      throw new SalesError("Ação inválida.");
    const operationIndex = body.operation_index;
    if (operationIndex !== undefined &&
        (body.ids.length !== 1 || !["apply", "reject"].includes(body.command) ||
          !Number.isSafeInteger(operationIndex) || operationIndex < 0))
      throw new SalesError("Alteração inválida.");
    const selected = (
      await query<Action>(
        "SELECT * FROM public.ia_vendas_actions WHERE restaurant_id=$1 AND id=ANY($2::uuid[]) AND NOT EXISTS(SELECT 1 FROM public.ia_vendas_runs r WHERE r.restaurant_id=$1 AND r.id=ia_vendas_actions.run_id AND r.result->>'detached_at' IS NOT NULL) AND NOT EXISTS(SELECT 1 FROM public.ia_vendas_runs r WHERE r.restaurant_id=$1 AND r.id=ia_vendas_actions.run_id AND r.kind='analysis' AND (r.status<>'completed' OR r.result->'report'->>'status' IS DISTINCT FROM 'complete'))",
        [restaurant, body.ids],
      )
    ).rows;
    if (selected.length) {
      const analysisAction = (
        await query(
          "SELECT 1 FROM public.ia_vendas_conversations WHERE restaurant_id=$1 AND kind='analysis' AND id=ANY($2::uuid[]) LIMIT 1",
          [restaurant, selected.map((a) => a.conversation_id)],
        )
      ).rowCount;
      if (analysisAction)
        await requireIaPlus(restaurant);
    }
    if (selected.length !== new Set(body.ids).size)
      throw new SalesError("Proposta não encontrada.", 404);
    if (
      body.command === "apply" &&
      selected.reduce((n, a) => n + (a.image_jobs?.length || 0), 0) > LIMITS.imageBatch
    )
      throw new SalesError("Aplique um lote de imagens por vez.");
    const results = [];
    for (const id of [...new Set<string>(body.ids)]) {
      const a = selected.find((x) => x.id === id)!;
      try {
        if (operationIndex !== undefined || (body.command === "reject" && supportsIndividualReview(a))) {
          await reviewOperation(restaurant, id, body.command as "apply" | "reject", operationIndex);
          results.push({ id, ok: true });
          continue;
        }
        if (body.command === "reject") {
          await query(
            "UPDATE public.ia_vendas_actions SET status='rejected' WHERE restaurant_id=$1 AND id=$2 AND status IN ('pending','failed','conflict')",
            [restaurant, id],
          );
          results.push({ id, ok: true });
          continue;
        }
        if (body.command === "undo") {
          if (a.image_jobs) {
            await withTransaction(async (c) => {
              const current = (
                await c.query(
                  "SELECT * FROM public.ia_vendas_actions WHERE restaurant_id=$1 AND id=$2 FOR UPDATE",
                  [restaurant, id],
                )
              ).rows[0];
              if (current.status !== "applied")
                throw new SalesError("Lote indisponível.", 409);
              await c.query(
                "UPDATE public.ia_vendas_actions SET status='rejected' WHERE restaurant_id=$1 AND id=ANY($2::uuid[]) AND status IN ('pending','failed')",
                [restaurant, current.generated_actions],
              );
              await c.query(
                "UPDATE public.ia_vendas_actions SET status='undone',undone_at=now() WHERE restaurant_id=$1 AND id=$2",
                [restaurant, id],
              );
            });
          } else await execute(restaurant, id, true);
        } else await applyProposal(restaurant, id);
        results.push({ id, ok: true });
      } catch (e) {
        if (e instanceof IaPlusRequired) throw e;
        if (e instanceof IaImageLimitReached) {
          await saveImageLimitNotice(restaurant, a.conversation_id);
          results.push({ id, ok: false, image_limit_notice: true });
          continue;
        }
        results.push({
          id,
          ok: false,
          error:
            e instanceof SalesError
              ? e.message
              : "Não foi possível concluir esta ação.",
        });
      }
    }
    return Response.json({ results });
  } catch (e) {
    return failure(e);
  }
}

