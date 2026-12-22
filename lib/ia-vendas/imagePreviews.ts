import { withTransaction } from "@/lib/database/sql";
import { LIMITS } from "./config";
import type { prepareImagePreview } from "./images";
import { recordTokens } from "./runs";
import { SalesError, type Action, type Data } from "./types";

export type ImagePreviewJob = {
  card: Data;
  target: string;
  round: number;
  callId: string;
  arguments: string;
  prepared: Awaited<ReturnType<typeof prepareImagePreview>>;
};

export async function completeImagePreviews(
  restaurant: string,
  conversation: string,
  run: string,
  messageId: string,
  jobs: ImagePreviewJob[],
  send: (event: string, data: any) => void,
) {
  async function updateCard(card: Data, action?: Action) {
    await withTransaction(async c => {
      if (action) await c.query(
        "UPDATE public.ia_vendas_actions SET message_id=$3 WHERE restaurant_id=$1 AND id=$2 AND conversation_id=$4 AND run_id=$5",
        [restaurant, action.id, messageId, conversation, run],
      );
      await c.query(
        `UPDATE public.ia_vendas_messages SET cards=(
          SELECT jsonb_agg(CASE WHEN entry->>'id'=$4 AND entry->>'type'='image_pending'
            THEN $5::jsonb ELSE entry END ORDER BY ordinal)
          FROM jsonb_array_elements(cards) WITH ORDINALITY AS elements(entry,ordinal)
        ) WHERE restaurant_id=$1 AND conversation_id=$2 AND id=$3`,
        [restaurant, conversation, messageId, card.id, JSON.stringify(card)],
      );
    });
    send("image", { message_id: messageId, card, ...(action ? { action } : {}) });
  }

  async function complete(job: ImagePreviewJob) {
    const startedAt = new Date().toISOString();
    const started = Date.now();
    let card: Data, action: Action | undefined, error: unknown;
    try {
      await updateCard({ ...job.card, started_at: startedAt });
      action = await job.prepared.generate({ id: job.card.id, notifyLimit: false, startedAt });
      card = { type: "action", id: action.id };
    } catch (e) {
      error = e;
      await job.prepared.cancel();
      card = {
        ...job.card,
        type: "image_failed",
        error: e instanceof SalesError ? e.message : "Não foi possível gerar a imagem. Peça uma nova prévia.",
      };
    }
    await updateCard(card, action);
    await recordTokens(restaurant, run, 0, 0, {
      round: job.round,
      phase: "tool",
      name: "image_example",
      call_id: job.callId,
      duration_ms: Date.now() - started,
      status: error ? "failed" : "completed",
      ...(error ? { error: error instanceof Error ? error.message : String(error), arguments: job.arguments } : {}),
    });
  }

  // Preserve the order of repeated targets and the established concurrency limit.
  let remaining = jobs;
  const failures: unknown[] = [];
  while (remaining.length) {
    const targets = new Set<string>();
    const batch = remaining.filter(job => {
      if (targets.size >= LIMITS.imageBatch || targets.has(job.target)) return false;
      targets.add(job.target);
      return true;
    });
    remaining = remaining.filter(job => !batch.includes(job));
    const results = await Promise.allSettled(batch.map(complete));
    for (const result of results) {
      if (result.status === "rejected") failures.push(result.reason);
    }
  }
  if (failures.length) throw failures[0];
}
