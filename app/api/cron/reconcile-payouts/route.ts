import { NextResponse } from "next/server";

import { query } from "@/lib/database/sql";
import { sendNtfyNotification } from "@/lib/services/ntfy";
import { alarmUnnotifiedPayoutFailures } from "@/lib/services/payoutNotifications";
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

    const { rows } = await query<{ status: string; failed_count: number; error_message: string | null; has_pending_payouts: boolean; failed_payout_ids: string[] }>(
        `SELECT run.status, run.failed_count, run.error_message,
                EXISTS (SELECT 1 FROM public.payouts p
                        WHERE p.automation_run_id = run.id
                          AND p.status = 'pending'
                          AND p.order_count > 0 AND p.amount_cents > 0) AS has_pending_payouts,
                ARRAY(SELECT p.id FROM public.payouts p
                      WHERE p.automation_run_id = run.id
                        AND p.status IN ('failed', 'cancelled')
                        AND p.order_count > 0 AND p.amount_cents > 0) AS failed_payout_ids
         FROM public.payout_automation_runs run WHERE run.run_date = $1`,
        [day]
    );
    const run = rows[0];
    let reason: string;
    if (!run) {
        reason = "O repasse automático não foi executado e ainda há pagamentos elegíveis.";
    } else {
        const incomplete = ["failed", "partial", "blocked", "running"].includes(run.status) ||
            (run.status === "processing" && (Number(run.failed_count) > 0 || Boolean(run.error_message)));
        if (!incomplete) return;
        // Individual failures use the existing notice-aware alarm and incident key.
        await alarmUnnotifiedPayoutFailures(run.failed_payout_ids);
        reason = `Status: ${run.status}. ${run.error_message || "O repasse automático não foi concluído."}`;
    }

    // Reserved failed payouts are handled above; only pending or unreserved payments need a run-level alarm.
    const cutoff = getPayoutCutoffAt(new Date(`${day}T14:30:00Z`));
    if (!run?.has_pending_payouts && !(await hasDuePayouts(cutoff))) return;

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
