import { sendNtfyNotification } from "@/lib/services/ntfy";
import { alarmUnnotifiedPayoutFailures, notifyPayoutProblem } from "@/lib/services/payoutNotifications";
import { NextResponse } from "next/server";

import { query } from "@/lib/database/sql";
import { calculateOnePercentPayout } from "@/lib/services/payoutSafety";
import { getPayoutPixProblem } from "@/lib/services/payoutAutomation";
import {
    createPayoutPlan,
    failRecentPendingPayouts,
    getAsaasBalance,
    getPayoutCutoffAt,
    PayoutValidationError,
    type SendPayoutResult,
    reconcileProcessingPayouts,
    sendPayouts,
    withPayoutReservation,
} from "@/lib/services/payouts";
import { transferMercadoPagoToAsaas, isMercadoPagoPayoutComplete, reconcileMercadoPagoFunding, assertMercadoPagoPayoutConfigured, MercadoPagoPayoutError } from "@/lib/services/mercadoPagoPayout";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;

const BUSINESS_TIME_ZONE = "America/Sao_Paulo";
const ASAAS_BALANCE_WAIT_MS = 210_000;
const ASAAS_BALANCE_POLL_MS = 5_000;

type AutomationStep = "preflight" | "payzu" | "adjustment" | "comparison" | "payout";

function getBusinessDate(date: Date): string {
    const parts = new Intl.DateTimeFormat("en-US", {
        timeZone: BUSINESS_TIME_ZONE,
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
    }).formatToParts(date);
    const value = Object.fromEntries(parts.map((part) => [part.type, part.value]));
    return `${value.year}-${value.month}-${value.day}`;
}

function isAuthorized(request: Request): boolean {
    const cronSecret = process.env.CRON_SECRET?.trim();
    if (!cronSecret) return false;
    return request.headers.get("authorization") === `Bearer ${cronSecret}`;
}

function sleep(ms: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, ms));
}

async function waitForAsaasBalance(requiredCents: number): Promise<number> {
    let balanceCents = 0;
    const deadline = Date.now() + ASAAS_BALANCE_WAIT_MS;

    while (true) {
        balanceCents = await getAsaasBalance();
        if (balanceCents >= requiredCents) return balanceCents;

        const remainingMs = deadline - Date.now();
        if (remainingMs <= 0) return balanceCents;
        await sleep(Math.min(ASAAS_BALANCE_POLL_MS, remainingMs));
    }
}

async function notifyPayoutAlarm({
    runId,
    runDate,
    status,
    step,
    message,
    trigger,
}: {
    runId?: string;
    runDate: string;
    status: string;
    step: AutomationStep;
    message: string;
    trigger?: "alarm" | "none";
}): Promise<void> {
    if (!process.env.NTFY_TOPIC?.trim()) {
        console.error("[DAILY_PAYOUT] NTFY_TOPIC não configurado; alerta não enviado.", {
            runId,
            runDate,
            status,
            step,
        });
        return;
    }

    try {
        await sendNtfyNotification({
            source: "cron/daily-payout",
            operation: step,
            trigger: trigger ?? "alarm",
            incidentKey: trigger !== "none" && runId ? "payout:unnotified:" + runId : undefined,
            title: (trigger === "none" ? "" : "ALARM TRIGGER - ") +
                (status === "blocked" ? "iMenu: repasse automático bloqueado" : "iMenu: repasse automático não concluído"),
            message: [
                "Pagamento automático não foi concluído.",
                `Data: ${runDate}`,
                `Status: ${status}`,
                `Etapa: ${step}`,
                `Motivo: ${message}`,
                `Run: ${runId || "não iniciado"}`,
            ].join("\n"),
        });
    } catch (error) {
        console.error("[DAILY_PAYOUT] Falha ao enviar alerta ntfy", {
            runId,
            runDate,
            status,
            step,
            error: error instanceof Error ? error.message : String(error),
        });
    }
}

async function alarmOverduePayoutFailures(runId: string, runDate: string): Promise<void> {
    try {
        const { rows } = await query<{
            restaurant_name: string;
            amount_cents: number;
            payout_date: string;
            total: number;
        }>(
            `SELECT COALESCE(NULLIF(BTRIM(r.name), ''), 'Restaurante') AS restaurant_name,
                    p.amount_cents, to_char(p.created_at AT TIME ZONE $2, 'DD/MM/YYYY') AS payout_date,
                    COUNT(*) OVER ()::int AS total
             FROM public.payouts p
             LEFT JOIN public.restaurants r ON r.id = p.restaurant_id
             WHERE p.status IN ('failed', 'cancelled')
               AND p.order_count > 0
               AND p.amount_cents > 0
               AND p.created_at < ($1::date::timestamp AT TIME ZONE $2)
             ORDER BY p.created_at, p.id
             LIMIT 10`,
            [runDate, BUSINESS_TIME_ZONE]
        );
        if (rows.length === 0) return;

        const amount = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });
        const details = rows.map(row =>
            row.payout_date + " · " + row.restaurant_name + " · " + amount.format(row.amount_cents / 100)
        );
        const total = rows[0].total;
        if (total > rows.length) details.push("+ " + (total - rows.length) + " repasse(s)");

        await sendNtfyNotification({
            source: "cron/daily-payout",
            operation: "Repasses antigos com falha",
            trigger: "alarm",
            incidentKey: "payout:overdue:" + runId,
            title: "ALARM TRIGGER - iMenu: repasses antigos com falha",
            message: total + " repasse(s) de dias anteriores com pedidos seguem em falha.\n" + details.join("\n"),
        });
    } catch (error) {
        console.error("[DAILY_PAYOUT] Falha ao verificar ou alertar sobre repasses antigos:", error);
    }
}

async function markRunFailed(
    runId: string,
    step: AutomationStep,
    message: string
): Promise<void> {
    await query(
        `
        UPDATE public.payout_automation_runs
        SET
            status = 'failed',
            payzu_step_status = CASE WHEN $2 = 'payzu' THEN 'failed' ELSE payzu_step_status END,
            adjustment_step_status = CASE WHEN $2 = 'adjustment' THEN 'failed' ELSE adjustment_step_status END,
            comparison_step_status = CASE WHEN $2 = 'comparison' THEN 'failed' ELSE comparison_step_status END,
            payout_step_status = CASE WHEN $2 = 'payout' THEN 'failed' ELSE payout_step_status END,
            error_message = $3,
            finished_at = NOW(),
            updated_at = NOW()
        WHERE id = $1
        `,
        [runId, step, message]
    );
}

export async function GET(request: Request) {
    const preflightRunDate = getBusinessDate(new Date());

    if (!isAuthorized(request)) {
        return NextResponse.json({ error: "Não autorizado." }, { status: 401 });
    }

    if (process.env.PAYOUT_CRON_ENABLED !== "true") {
        await notifyPayoutAlarm({
            runDate: preflightRunDate,
            status: "blocked",
            step: "preflight",
            trigger: "none",
            message: "Cron desativado: PAYOUT_CRON_ENABLED não está definido como true.",
        });
        return NextResponse.json({ error: "Cron desativado." }, { status: 403 });
    }

    const startedAt = new Date();
    const cutoffAt = getPayoutCutoffAt(startedAt);
    const runDate = getBusinessDate(startedAt);
    const clientReference = `imenu-mp-daily-payout-${runDate}`;
    const inserted = await query<{ id: string }>(
        `
        INSERT INTO public.payout_automation_runs (
            run_date,
            status,
            cutoff_at,
            payzu_step_status,
            adjustment_step_status,
            comparison_step_status,
            payout_step_status,
            payzu_client_reference
        )
        VALUES ($1, 'running', $2, 'running', 'pending', 'pending', 'pending', $3)
        ON CONFLICT (run_date) DO NOTHING
        RETURNING id
        `,
        [runDate, cutoffAt.toISOString(), clientReference]
    );
    const runId = inserted.rows[0]?.id;

    if (!runId) {
        const existing = await query(
            `SELECT * FROM public.payout_automation_runs WHERE run_date = $1 LIMIT 1`,
            [runDate]
        );
        return NextResponse.json({
            success: true,
            skipped: true,
            reason: "already_ran_today",
            run: existing.rows[0] || null,
        });
    }

    let currentStep: AutomationStep = "preflight";

    try {
        const failedPendingPayouts = await failRecentPendingPayouts();
        if (failedPendingPayouts.length > 0) {
            const totalCents = failedPendingPayouts.reduce(
                (sum, payout) => sum + Number(payout.amount_cents || 0),
                0
            );
            const details = failedPendingPayouts
                .slice(0, 10)
                .map(
                    (payout) =>
                        `${payout.restaurant_name}: R$ ${(
                            Number(payout.amount_cents || 0) / 100
                        ).toFixed(2)}`
                )
                .join(", ");
            const remainingCount = Math.max(
                0,
                failedPendingPayouts.length - 10
            );

            for (const payout of failedPendingPayouts) await notifyPayoutProblem(payout.restaurant_id, "failed");
            await alarmUnnotifiedPayoutFailures(failedPendingPayouts.map(payout => payout.id));
            await notifyPayoutAlarm({
                runId,
                runDate,
                status: "failed",
                step: currentStep,
                trigger: "none",
                message:
                    `${failedPendingPayouts.length} repasse(s) pendente(s) dos últimos 3 dias foram movidos para failed. ` +
                    `Total: R$ ${(totalCents / 100).toFixed(2)}. ` +
                    details +
                    (remainingCount > 0
                        ? ` (+${remainingCount} outros)`
                        : ""),
            });
        }

        currentStep = "payzu";
        await reconcileProcessingPayouts();
        await alarmOverduePayoutFailures(runId, runDate);

        currentStep = "adjustment";
        const plan = await createPayoutPlan({
            cutoffAt,
            discountPercent: 1,
            adjustToOnePercent: true,
        });
        // Reserve verified amounts with incomplete PIX details as retryable failures.
        const missingPixFailures: SendPayoutResult["results"] = [];
        const missingPixPayoutIds: string[] = [];
        for (const row of plan.payables) {
            const pixProblem = getPayoutPixProblem(row);
            if (!pixProblem) continue;
            const grossCents = Number(row.gross_cents) || 0;
            const orderCount = Number(row.pix_order_count) || 0;
            const { netCents, payzuFeeCents, discountCents } = calculateOnePercentPayout(
                grossCents, row.provider_fee_cents
            );
            const reservation = await withPayoutReservation(row, cutoffAt, client => client.query<{ id: string }>(
                `INSERT INTO public.payouts (
                    restaurant_id, amount_cents, gross_cents, payzu_fee_cents, discount_cents,
                    pix_address_key, status, created_at, order_count, automation_run_id, failure_reason
                ) VALUES ($1, $2, $3, $4, $5, NULL, 'failed', $6, $7, $8, $9)
                ON CONFLICT (automation_run_id, restaurant_id)
                    WHERE automation_run_id IS NOT NULL DO NOTHING RETURNING id`,
                [row.restaurant_id, netCents, grossCents, payzuFeeCents, discountCents,
                    cutoffAt.toISOString(), orderCount, runId, pixProblem.reason]
            ));
            const payoutId = reservation?.rows[0]?.id;
            if (!payoutId) continue;
            missingPixPayoutIds.push(payoutId);
            await notifyPayoutProblem(row.restaurant_id, pixProblem.kind);
            missingPixFailures.push({
                restaurantId: row.restaurant_id,
                restaurantName: row.restaurant_name,
                amountCents: netCents,
                status: "failed",
                message: pixProblem.reason,
            });
        }
        if (missingPixPayoutIds.length > 0) await alarmUnnotifiedPayoutFailures(missingPixPayoutIds);
        const missingPixFailedCount = missingPixFailures.length;
        const verifiedRestaurantIds = new Set(plan.payables.map((row) => row.restaurant_id));
        const skippedRestaurantCount = plan.payables.length - plan.sendable.length - missingPixFailedCount +
            new Set(plan.validationErrors.filter((error) => !verifiedRestaurantIds.has(error.restaurantId))
                .map((error) => error.restaurantId)).size;
        const skippedOrderCount = plan.validationErrors.length;
        const restaurantCount = new Set([
            ...verifiedRestaurantIds,
            ...plan.validationErrors.map((error) => error.restaurantId),
        ]).size;
        const validationSummary = plan.validationErrors
            .map((error) => `${error.restaurantName} (pedido ${error.orderId}): ${error.message}`)
            .join(" | ").slice(0, 1900);

        if (plan.sendable.length === 0) {
            const hasMissingPixFailures = missingPixFailedCount > 0;
            const message = [
                hasMissingPixFailures ? `${missingPixFailedCount} restaurante(s) com chave ou tipo de PIX pendente.` : "",
                validationSummary,
            ].filter(Boolean).join(" | ") || "Nenhum restaurante com valor e chave PIX válidos para pagar.";
            await query(
                `
                UPDATE public.payout_automation_runs
                SET
                    status = $3,
                    adjustment_step_status = CASE WHEN $4::integer > 0 THEN 'failed' ELSE 'blocked' END,
                    comparison_step_status = 'skipped',
                    payout_step_status = CASE WHEN $4::integer > 0 THEN 'failed' ELSE 'skipped' END,
                    failed_count = $4,
                    error_message = $2,
                    finished_at = NOW(),
                    updated_at = NOW()
                WHERE id = $1
                `,
                [runId, message, hasMissingPixFailures ? "failed" : "blocked", missingPixFailedCount]
            );
            await notifyPayoutAlarm({
                runId,
                runDate,
                status: hasMissingPixFailures ? "failed" : "blocked",
                step: currentStep,
                trigger: skippedRestaurantCount > 0 || skippedOrderCount > 0 ? "alarm" : "none",
                message,
            });
            return NextResponse.json({ success: false, blocked: !hasMissingPixFailures, failedCount: missingPixFailedCount, error: message });
        }

        await query(
            `
            UPDATE public.payout_automation_runs
            SET
                adjustment_step_status = 'completed',
                gross_cents = $2,
                payzu_fee_cents = $3,
                discount_cents = $4,
                payout_cents = $5,
                restaurant_count = $6,
                error_message = $7,
                failed_count = $8,
                updated_at = NOW()
            WHERE id = $1
            `,
            [
                runId,
                plan.grossCents,
                plan.payzuFeeCents,
                plan.discountCents,
                plan.totalNetCents,
                restaurantCount,
                validationSummary || null,
                missingPixFailedCount,
            ]
        );

        currentStep = "payzu"; // Existing DB column stores the funding step for either provider.
        await reconcileMercadoPagoFunding(runId);
        const asaasBeforeCents = await getAsaasBalance();
        const shortfallCents = Math.max(0, plan.totalNetCents - asaasBeforeCents);
        const fundingCents = shortfallCents > 0 ? Math.max(100, shortfallCents) : 0;
        if (fundingCents > 0) assertMercadoPagoPayoutConfigured();
        // Persist intent before submitting. A timeout must never lead to a new transfer key.
        await query(`UPDATE public.payout_automation_runs SET transferred_cents = $2, payzu_step_status = $3, updated_at = NOW() WHERE id = $1`,
            [runId, fundingCents, fundingCents ? "running" : "skipped"]);
        let fundingAccepted = false;
        const funding = await transferMercadoPagoToAsaas({ amountCents: fundingCents, clientReference,
            onCreated: async transfer => {
                fundingAccepted = true;
                await query(`UPDATE public.payout_automation_runs SET payzu_step_status = 'processing', payzu_transaction_id = $2, payzu_transaction_status = $3, updated_at = NOW() WHERE id = $1`,
                    [runId, `${transfer.payoutId}/${transfer.transactionId}`, transfer.transactionStatus]);
            }
        }).catch(async error => {
            if (!fundingAccepted && error instanceof MercadoPagoPayoutError && [400, 401, 403].includes(error.status)) {
                await query("UPDATE public.payout_automation_runs SET transferred_cents = 0 WHERE id = $1", [runId]);
            }
            throw error;
        });
        if (funding) {
            const completed = isMercadoPagoPayoutComplete(funding.transactionStatus, funding.statusDetail || "");
            await query(`UPDATE public.payout_automation_runs SET payzu_step_status = $2, payzu_transaction_status = $3, updated_at = NOW() WHERE id = $1`,
                [runId, completed ? "completed" : "processing", `${funding.transactionStatus}:${funding.statusDetail || ""}`]);
            if (!completed) throw new Error("Transferência Mercado Pago ainda não confirmada. Nenhum repasse foi enviado; consulte o payout registrado antes de tentar novamente.");
        }

        currentStep = "comparison";
        const transferredCents = funding?.amountCents || 0;
        const asaasBalanceCents = await waitForAsaasBalance(plan.totalNetCents);
        const differenceCents = asaasBalanceCents - plan.totalNetCents;

        await query(
            `
            UPDATE public.payout_automation_runs
            SET
                asaas_balance_before_payout_cents = $2,
                payzu_step_status = CASE
                    WHEN payzu_step_status = 'skipped' THEN 'skipped'
                    WHEN $2::integer >= $3::integer THEN 'completed'
                    ELSE 'processing'
                END,
                updated_at = NOW()
            WHERE id = $1
            `,
            [runId, asaasBalanceCents, plan.totalNetCents]
        );

        if (asaasBalanceCents < plan.totalNetCents) {
            const message =
                `Saldo Asaas insuficiente após aguardar a transferência Mercado Pago: ${asaasBalanceCents} centavos disponíveis; ` +
                `${plan.totalNetCents} centavos necessários. Nenhum repasse foi enviado.`;
            await query(
                `
                UPDATE public.payout_automation_runs
                SET
                    status = 'blocked',
                    comparison_step_status = 'blocked',
                    payout_step_status = 'skipped',
                    difference_cents = $2,
                    error_message = $3,
                    finished_at = NOW(),
                    updated_at = NOW()
                WHERE id = $1
                `,
                [runId, differenceCents, message]
            );
            await notifyPayoutAlarm({
                runId,
                runDate,
                status: "blocked",
                step: currentStep,
                message,
            });
            return NextResponse.json({
                success: false,
                blocked: true,
                error: message,
                differenceCents,
                asaasBalanceCents,
            });
        }

        await query(
            `
            UPDATE public.payout_automation_runs
            SET comparison_step_status = 'completed', difference_cents = $2, updated_at = NOW()
            WHERE id = $1
            `,
            [runId, differenceCents]
        );

        currentStep = "payout";
        await query(
            `UPDATE public.payout_automation_runs SET payout_step_status = 'running', updated_at = NOW() WHERE id = $1`,
            [runId]
        );

        const payoutResult = await sendPayouts({
            cutoffAt,
            discountPercent: 1,
            adjustToOnePercent: true,
            automationRunId: runId,
            expectedTotalCents: plan.totalNetCents,
        });
        const failedCount = payoutResult.failedCount + missingPixFailedCount;
        const status =
            payoutResult.processingCount > 0
                ? "processing"
                : failedCount > 0 && payoutResult.paidCount > 0
                  ? "partial"
                  : failedCount > 0
                    ? "failed"
                    : skippedRestaurantCount > 0 || skippedOrderCount > 0
                      ? "partial"
                      : "completed";
        const payoutStepStatus =
            payoutResult.processingCount > 0
                ? "processing"
                : failedCount > 0
                  ? "failed"
                  : "completed";

        await query(
            `
            UPDATE public.payout_automation_runs
            SET
                status = $2,
                payout_step_status = $3,
                paid_count = $4,
                processing_count = $5,
                failed_count = $6,
                finished_at = CASE WHEN $2 = 'processing' THEN NULL ELSE NOW() END,
                updated_at = NOW()
            WHERE id = $1
            `,
            [
                runId,
                status,
                payoutStepStatus,
                payoutResult.paidCount,
                payoutResult.processingCount,
                failedCount,
            ]
        );

        const skippedPayouts = skippedRestaurantCount > 0 || skippedOrderCount > 0;
        if (skippedPayouts || (status !== "completed" && status !== "processing")) {
            const message = `Execução terminou com status ${status}. Pagos: ${payoutResult.paidCount}; em processamento: ${payoutResult.processingCount}; falhas: ${failedCount} (sem PIX: ${missingPixFailedCount}); restaurantes ignorados: ${skippedRestaurantCount}; pedidos excluídos: ${skippedOrderCount}. ${validationSummary}`;
            await notifyPayoutAlarm({
                runId,
                runDate,
                status,
                step: currentStep,
                trigger: skippedPayouts ? "alarm" : "none",
                message,
            });
        }

        return NextResponse.json({
            success: failedCount === 0 && plan.validationErrors.length === 0,
            runId,
            transferredCents,
            payoutCents: plan.totalNetCents,
            differenceCents,
            asaasBalanceCents,
            skippedRestaurantCount,
            skippedOrderCount,
            ...payoutResult,
            failedCount,
            results: [...payoutResult.results, ...missingPixFailures],
        });
    } catch (error) {
        const message = error instanceof Error ? error.message : "Erro interno.";
        await notifyPayoutAlarm({
            runId,
            runDate,
            status: "failed",
            step: currentStep,
            message,
        });
        await markRunFailed(runId, currentStep, message);

        console.error("[DAILY_PAYOUT] Falha", {
            runId,
            runDate,
            step: currentStep,
            message,

        });

        return NextResponse.json(
            {
                success: false,
                error: message,
                ...(error instanceof PayoutValidationError
                    ? error.details
                    : {}),
            },
            { status: error instanceof PayoutValidationError ? error.status : 500 }
        );
    }
}
