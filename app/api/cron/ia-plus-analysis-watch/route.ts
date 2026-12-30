import { after, NextResponse } from "next/server";

import { dueAnalysesSql } from "@/lib/ia-vendas/automaticAnalysis";
import { processDueAnalyses } from "@/lib/ia-vendas/analysis";
import { query } from "@/lib/database/sql";
import { sendNtfyNotification } from "@/lib/services/ntfy";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Allow the initial analysis and up to two immediate retries.
export const maxDuration = 780;

const ALERT_HOURS = [13, 12, 3, 2];

type Candidate = {
    addon_id: string;
    restaurant_id: string;
    restaurant_name: string;
    owner_email: string | null;
    activated_at: string | Date;
    reason: "first" | "refresh" | "owner";
    requested_at: string | Date;
    delay_hours: number | string;
    latest_status: string;
    latest_error: string | null;
    latest_report_status: string | null;
};

async function isAuthorized(request: Request): Promise<boolean> {
    const authorization = request.headers.get("authorization");
    const secret = process.env.CRON_SECRET?.trim();

    if (secret && authorization === `Bearer ${secret}`) {
        return true;
    }

    const token = authorization?.startsWith("Bearer ")
        ? authorization.slice(7)
        : "";

    if (!token) {
        return false;
    }

    try {
        return Boolean(
            (
                await query(
                    "SELECT 1 FROM vault.decrypted_secrets WHERE name = 'ia_plus_analysis_watch_token' AND decrypted_secret = $1 LIMIT 1",
                    [token]
                )
            ).rowCount
        );
    } catch {
        return false;
    }
}

function formatDate(value: string | Date): string {
    return new Intl.DateTimeFormat("pt-BR", {
        timeZone: "America/Sao_Paulo",
        dateStyle: "short",
        timeStyle: "medium",
    }).format(new Date(value));
}

function buildMessage(row: Candidate, delayHours: number): string {
    return [
        row.reason === "owner"
            ? `Análise solicitada há ${delayHours}h e ainda sem relatório concluído.`
            : `${row.reason === "first" ? "Primeira análise" : "Atualização automática"} em atraso há ${delayHours}h.`,
        `Restaurante: ${row.restaurant_name}`,
        row.owner_email ? `E-mail: ${row.owner_email}` : null,
        `Restaurante ID: ${row.restaurant_id}`,
        `Ativado em: ${formatDate(row.activated_at)}`,
        `${row.reason === "owner" ? "Solicitada" : "Prevista"} em: ${formatDate(row.requested_at)}`,
        `Última análise: ${row.latest_status}`,
        row.latest_report_status ? `Status do relatório: ${row.latest_report_status}` : null,
        row.latest_error ? `Erro: ${row.latest_error.slice(0, 500)}` : null,
    ]
        .filter(Boolean)
        .join("\n");
}

export async function GET(request: Request) {
    if (!(await isAuthorized(request))) {
        return NextResponse.json({ error: "Não autorizado." }, { status: 401 });
    }

    const candidates = await query<Candidate>(
        `
        WITH due AS (${dueAnalysesSql}), pending AS (
          SELECT addon.id AS addon_id, addon.restaurant_id, restaurant.name AS restaurant_name,
                 owner.email AS owner_email, addon.activated_at,
                 COALESCE(due.reason, 'owner') AS reason,
                 COALESCE(due.due_at, latest.created_at) AS requested_at,
                 COALESCE(latest.status, 'não iniciada') AS latest_status,
                 latest.error AS latest_error, latest.report_status AS latest_report_status
          FROM public.restaurant_addons addon
          JOIN public.restaurants restaurant ON restaurant.id = addon.restaurant_id
          LEFT JOIN auth.users owner ON owner.id = restaurant.user_id
          LEFT JOIN due ON due.addon_id = addon.id
          LEFT JOIN LATERAL (
            SELECT run.status, run.created_at, run.error, run.result->'report'->>'status' AS report_status,
                   run.result->>'owner_requested' = 'true' AS owner_requested
            FROM public.ia_vendas_runs run
            WHERE run.restaurant_id = addon.restaurant_id AND run.kind = 'analysis'
              AND run.created_at >= COALESCE(due.due_at, addon.activated_at)
              AND run.result->>'detached_at' IS NULL
            ORDER BY run.created_at DESC LIMIT 1
          ) latest ON TRUE
          WHERE addon.product_key = 'ia_plus' AND public.imenu_plus_has_access(addon)
            AND (due.addon_id IS NOT NULL OR (latest.owner_requested AND
              (latest.status IN ('failed','running') OR latest.report_status IS DISTINCT FROM 'complete')))
        )
        SELECT *, FLOOR(EXTRACT(EPOCH FROM (NOW() - requested_at)) / 3600)::int AS delay_hours
        FROM pending WHERE requested_at <= NOW() - INTERVAL '2 hours'
        ORDER BY requested_at
        `,
    );

    let sent = 0;
    let skipped = 0;
    let failed = 0;

    for (const candidate of candidates.rows) {
        const delayHours = Number(candidate.delay_hours);

        // Catch up after a missed tick without sending four notifications at once.
        const threshold = ALERT_HOURS.find(hour => delayHours >= hour);
        if (!threshold) {
            skipped += 1;
            continue;
        }

        const claim = await query(
            `
            INSERT INTO public.ia_plus_analysis_alerts (
                addon_id,
                delay_hours
            )
            VALUES ($1, $2)
            ON CONFLICT (addon_id, delay_hours) DO UPDATE SET sent_at=EXCLUDED.sent_at
            WHERE ia_plus_analysis_alerts.sent_at < $3::timestamptz
            RETURNING addon_id
            `,
            [candidate.addon_id, threshold, candidate.requested_at]
        );

        if (claim.rowCount === 0) {
            skipped += 1;
            continue;
        }

        try {
            await sendNtfyNotification({
                source: "cron/ia-plus-analysis-watch",
                title: `ALARM TRIGGER - Análise Vendas IA não concluída (${delayHours}h)`,
                message: buildMessage(candidate, delayHours),
            });
            sent += 1;
        } catch (error) {
            await query(
                `
                DELETE FROM public.ia_plus_analysis_alerts
                WHERE addon_id = $1
                  AND delay_hours = $2
                `,
                [candidate.addon_id, threshold]
            );

            console.error("[IA_PLUS_ANALYSIS_WATCH] Falha ao enviar alerta", {
                addonId: candidate.addon_id,
                restaurantId: candidate.restaurant_id,
                delayHours,
                error:
                    error instanceof Error ? error.message : String(error),
            });
            failed += 1;
        }
    }

    // Only the VPS cron secret can start inference. The legacy watch token stays alert-only.
    const secret = process.env.CRON_SECRET?.trim();
    if (secret && request.headers.get("authorization") === `Bearer ${secret}`) {
        after(async () => { await processDueAnalyses(); });
    }

    return NextResponse.json({
        checked: candidates.rowCount,
        sent,
        skipped,
        failed,
    });
}
