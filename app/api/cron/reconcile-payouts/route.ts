import { NextResponse } from "next/server";

import { query } from "@/lib/database/sql";
import { sendNtfyNotification } from "@/lib/services/ntfy";
import { getPayoutCutoffAt, hasDuePayouts, reconcileProcessingPayouts } from "@/lib/services/payouts";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function isAuthorized(request: Request): boolean {
    const cronSecret = process.env.CRON_SECRET?.trim();
    return Boolean(
        cronSecret &&
            request.headers.get("authorization") === "Bearer " + cronSecret
    );
}

async function checkDailyPayout(now = new Date()): Promise<void> {
    const day = new Intl.DateTimeFormat("sv-SE", { timeZone: "America/Sao_Paulo" }).format(now);
    // Match the existing VPS schedule: daily payout 14:30 UTC, reconciliation 15:05 UTC.
    if (now < new Date(`${day}T15:05:00Z`)) return;

    const { rows } = await query<{
        status: string;
        error_message: string | null;
        processing: number;
        failed: number;
        cancelled: number;
        pending: number;
    }>(
        `SELECT run.status, run.error_message,
                COUNT(*) FILTER (WHERE p.status = 'processing')::int AS processing,
                COUNT(*) FILTER (WHERE p.status = 'failed')::int AS failed,
                COUNT(*) FILTER (WHERE p.status = 'cancelled')::int AS cancelled,
                COUNT(*) FILTER (WHERE p.status = 'pending')::int AS pending
         FROM public.payout_automation_runs run
         LEFT JOIN public.payouts p ON p.automation_run_id = run.id
              AND p.order_count > 0 AND p.amount_cents > 0
         WHERE run.run_date = $1
         GROUP BY run.id, run.status, run.error_message`,
        [day]
    );
    const run = rows[0];
    let reason: string;
    // A restaurant notice does not settle a payout or replace the daily operator alarm.
    if (run && run.processing + run.failed + run.cancelled + run.pending > 0) {
        reason = `Em processamento: ${run.processing} · Falhas: ${run.failed} · Cancelados: ${run.cancelled} · Pendentes: ${run.pending}`;
        if (run.error_message) reason += `\n${run.error_message}`;
    } else {
        if (run?.status === "completed") return;
        const cutoff = getPayoutCutoffAt(new Date(`${day}T14:30:00Z`));
        if (!(await hasDuePayouts(cutoff))) return;
        reason = run
            ? `Status: ${run.status}. ${run.error_message || "O repasse automático não foi concluído."}`
            : "O repasse automático não foi executado e ainda há pagamentos elegíveis.";
    }

    await sendNtfyNotification({
        source: "cron/reconcile-payouts",
        operation: "Verificação do repasse diário",
        trigger: "alarm",
        incidentKey: `payout:daily-reconciliation:${day}`,
        title: "ALARM TRIGGER - iMenu: repasse diário não concluído",
        message: `Data: ${day}\n${reason}`,
    });
}

export async function GET(request: Request) {
    if (!isAuthorized(request)) {
        return NextResponse.json({ error: "Não autorizado." }, { status: 401 });
    }

    try {
        try {
            await reconcileProcessingPayouts();
        } finally {
            await checkDailyPayout();
        }
        return NextResponse.json({ success: true });
    } catch (error) {
        console.error("[PAYOUT_RECONCILIATION] Falha", error);
        return NextResponse.json(
            {
                success: false,
                error:
                    error instanceof Error ? error.message : "Erro interno.",
            },
            { status: 500 }
        );
    }
}
