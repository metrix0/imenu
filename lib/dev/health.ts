import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { query } from "@/lib/database/sql";
import { SCAN_REPORTING_EXCLUDED_RESTAURANTS } from "@/lib/dev/scanReporting";
import { hasIMenuPlusAccess } from "@/lib/addons/access";

export const INTEGRATIONS = [
    { id: "asaas", name: "Asaas", priority: 1 },
    { id: "mercadopago", name: "Mercado Pago", priority: 1 },
    { id: "supabase", name: "Supabase / Auth / Storage", priority: 1 },
    { id: "waha", name: "WhatsApp / WAHA", priority: 2 },
    { id: "waha_webhooks", name: "WAHA / Entrega de webhooks", priority: 2 },
    { id: "openai", name: "OpenAI", priority: 2 },
    { id: "gemini", name: "Google Gemini (Importação de Cardápio)", priority: 2 },
    { id: "jina", name: "Jina Reader", priority: 2 },
    { id: "posthog", name: "PostHog", priority: 2 },
    { id: "google", name: "Google Geocoding", priority: 3 },
    { id: "tomtom", name: "TomTom", priority: 3 },
    { id: "arcgis", name: "ArcGIS", priority: 3 },
    { id: "nominatim", name: "OpenStreetMap", priority: 3 },
    { id: "ibge", name: "IBGE / CNEFE", priority: 1 },
    { id: "brasilapi", name: "BrasilAPI / CEP", priority: 2 },
    { id: "viacep", name: "ViaCEP / CEP", priority: 2 },
    { id: "ntfy", name: "Ntfy", priority: 2 },
] as const;

export type AlertTrigger = "notification" | "alarm" | "blast" | "none";
export type DevAlertInput = {
    source: string;
    title: string;
    message: string;
    severity?: string;
    notification?: boolean;
    trigger?: AlertTrigger;
    operation?: string;
    httpStatus?: number | null;
    incidentKey?: string;
    deliveryKey?: string;
    notificationDelayMinutes?: number;
};

export function isProductionAlertRuntime(): boolean {
    try {
        // The VPS release workflow writes this into the read-only standalone release.
        return readFileSync(".imenu-deployment-environment", "utf8").trim() === "production";
    } catch {
        return false;
    }
}

// The host updater and production app share this existing persistent cache mount.
const WAHA_MAINTENANCE_FILE = ".next/cache/waha-maintenance-started";
const WAHA_MONITOR_LINE = /^(?:host:container:imenu-kinghost-waha|operation:wa_(?:webhooks_stuck|webhooks_failed|delivery_failures|outbound_failed))(?: \(\d+\))?$/;

function wahaMaintenanceStart(input: DevAlertInput, source: string): number | null {
    const monitorLines = input.message.split("\n").map(line => line.trim())
        .filter(line => line && line !== "TRIGGER ALARM");
    if (!["waha", "waha_webhooks", "waha-webhook-delivery"].includes(source) &&
        !(source === "vps-monitor" && monitorLines.length > 0 && monitorLines.every(line => WAHA_MONITOR_LINE.test(line)))) return null;
    try {
        const start = Number(readFileSync(WAHA_MAINTENANCE_FILE, "utf8").trim());
        const elapsed = Date.now() - start * 1000;
        return Number.isSafeInteger(start) && start > 0 && elapsed >= 0 && elapsed < 3600000 ? start : null;
    } catch {
        return null;
    }
}

export type DevAlertResult = { phoneNotified: boolean; deliveryError: string | null; maintenanceSuppressed?: boolean };

export async function recordDevAlert(input: DevAlertInput): Promise<DevAlertResult> {
    const source = input.source.trim() || "unknown";
    const severity = input.severity || "error";
    if (!isProductionAlertRuntime()) {
        console.warn("[DEV_HEALTH]", { source, severity, title: input.title.slice(0, 200) });
        return { phoneNotified: false, deliveryError: null };
    }
    const alarm = input.trigger === "alarm" ||
        (input.trigger === undefined && (severity === "critical" || /(?:ALARM TRIGGER|TRIGGER ALARM)/.test(input.title)));
    const trigger: AlertTrigger = input.trigger || (alarm ? "alarm" :
        input.notification || ["warning", "error"].includes(severity) ? "notification" : "none");
    const title = alarm && !/(?:ALARM TRIGGER|TRIGGER ALARM)/.test(input.title)
        ? `TRIGGER ALARM · ${input.title}` : input.title;
    const maintenance = trigger === "alarm" || trigger === "notification" ? wahaMaintenanceStart(input, source) : null;
    if (maintenance !== null) {
        // Diagnostic-only fingerprint: never claim the real incident or prevent escalation after maintenance.
        const scope = input.incidentKey || input.operation || input.title + ":" + input.message.replace(/ \(\d+\)$/gm, "");
        const fingerprint = "waha-maintenance:" + createHash("sha256").update(source + ":" + maintenance + ":" + scope).digest("hex");
        try {
            await query(
                `INSERT INTO public.dev_alerts
                    (source,title,message,severity,fingerprint,phone_notified,alarm_triggered,trigger_type,operation,http_status,last_seen_at)
                 VALUES ($1,$2,$3,'info',$4,false,false,'none',$5,$6,NOW())
                 ON CONFLICT (fingerprint) DO UPDATE SET occurrences=dev_alerts.occurrences+1,
                    last_seen_at=NOW(),message=excluded.message,http_status=excluded.http_status`,
                [source, ("Manutenção WAHA · " + input.title.replace(/^(?:ALARM TRIGGER|TRIGGER ALARM)\s*[·-]?\s*/, "")).slice(0,200),
                    input.message.slice(0,4000), fingerprint, input.operation?.slice(0,150) || null, input.httpStatus ?? null]
            );
        } catch (error) {
            console.error("[WAHA_MAINTENANCE] Falha ao registrar diagnóstico", error instanceof Error ? error.name : "unknown");
        }
        return { phoneNotified: false, deliveryError: null, maintenanceSuppressed: true };
    }
    // Only incident-producing failures are grouped. Explicit outbound events remain distinct.
    const incidentKey = input.incidentKey ||
        (!input.deliveryKey && !input.notification && ["warning", "error", "critical"].includes(severity)
            ? createHash("sha256").update(`${source}:${input.operation || input.title}:${new Date().toISOString().slice(0, 10)}`).digest("hex")
            : null);
    const delayedNotification = trigger === "notification" && Boolean(incidentKey) &&
        input.notificationDelayMinutes !== undefined;
    // These alarms must ring on every qualifying detection. Keep existing
    // incident/fingerprint grouping for history and recovery, without using it
    // to suppress delivery. Scheduled business alarms retain their own rules.
    const repeatedAlarm = trigger === "alarm" && ["waha", "openai", "menu-scan", "ibge"].includes(source);
    let alertId: string | undefined;
    let storageFailed = false;
    try {
        // Record the first failure silently; atomically claim the same incident
        // once the delay expires, without creating duplicate notifications.
        const conflict = delayedNotification ? `ON CONFLICT (incident_key) WHERE incident_key IS NOT NULL AND resolved_at IS NULL DO UPDATE SET
                trigger_type='notification',delivery_error=NULL,last_seen_at=NOW(),
                occurrences=dev_alerts.occurrences+1,message=excluded.message,http_status=excluded.http_status
            WHERE dev_alerts.phone_notified IS NOT TRUE
              AND dev_alerts.created_at <= NOW() - ($10::int * INTERVAL '1 minute')
              AND (dev_alerts.trigger_type IS DISTINCT FROM 'notification'
                   OR dev_alerts.delivery_error IS NOT NULL
                   OR dev_alerts.last_seen_at < NOW() - INTERVAL '2 minutes')`
            : input.deliveryKey && !repeatedAlarm ? `ON CONFLICT (fingerprint) DO UPDATE SET
                delivery_error=NULL, last_seen_at=NOW(), occurrences=dev_alerts.occurrences+1
            WHERE NOT dev_alerts.phone_notified
              AND (dev_alerts.delivery_error IS NOT NULL OR dev_alerts.last_seen_at < NOW() - INTERVAL '2 minutes')`
            : "ON CONFLICT DO NOTHING";
        const insert = `INSERT INTO public.dev_alerts
              (source,title,message,severity,fingerprint,phone_notified,alarm_triggered,trigger_type,operation,http_status,incident_key,last_seen_at)
             VALUES ($1,$2,$3,$4,$9,false,false,$5,$6,$7,$8,NOW())`;
        const params = [source, title.slice(0, 200), input.message.slice(0, 4000), severity, delayedNotification ? "none" : trigger,
            input.operation?.slice(0, 150) || null, input.httpStatus ?? null, incidentKey, input.deliveryKey ?? null,
            ...(delayedNotification ? [input.notificationDelayMinutes] : [])];
        const claimed = await query<{ id: string; trigger_type?: AlertTrigger }>(`${insert} ${conflict} RETURNING id,trigger_type`, params);
        alertId = claimed.rows[0]?.id;
        if (delayedNotification && alertId && claimed.rows[0]?.trigger_type !== "notification") {
            return { phoneNotified: false, deliveryError: null };
        }
        if (!alertId && repeatedAlarm) {
            const existing = await query<{ id: string }>(
                `UPDATE public.dev_alerts SET occurrences=occurrences+1,last_seen_at=NOW(),message=$2,http_status=$3,
                    incident_key=COALESCE(incident_key,$1)
                 WHERE resolved_at IS NULL AND id=(SELECT id FROM public.dev_alerts WHERE resolved_at IS NULL
                   AND (incident_key=$1 OR fingerprint=$4)
                   ORDER BY (incident_key IS NOT DISTINCT FROM $1) DESC,id DESC LIMIT 1)
                 RETURNING id`,
                [incidentKey, input.message.slice(0, 4000), input.httpStatus ?? null, input.deliveryKey ?? null]
            );
            alertId = existing.rows[0]?.id;
            // A resolved incident can share the old hourly fingerprint. Allow a
            // new incident in the same hour, using its active incident key.
            if (!alertId && incidentKey) {
                const reopened = await query<{ id: string }>(
                    `${insert} ON CONFLICT (incident_key) WHERE incident_key IS NOT NULL AND resolved_at IS NULL
                     DO UPDATE SET occurrences=dev_alerts.occurrences+1,last_seen_at=NOW(),message=excluded.message,http_status=excluded.http_status
                     RETURNING id`,
                    [...params.slice(0, 8), null]
                );
                alertId = reopened.rows[0]?.id;
            }
        } else if (!alertId && incidentKey) {
            await query(
                `UPDATE public.dev_alerts SET occurrences=occurrences+1,last_seen_at=NOW(),message=$2,http_status=$3
                 WHERE incident_key=$1 AND resolved_at IS NULL`,
                [incidentKey, input.message.slice(0, 4000), input.httpStatus ?? null]
            );
            return { phoneNotified: false, deliveryError: null };
        }
    } catch (error) {
        if (input.deliveryKey && !repeatedAlarm) throw error;
        // Without persistent evidence of the delay, do not notify early.
        if (delayedNotification) return { phoneNotified: false, deliveryError: null };
        // If PostgreSQL is unavailable, still attempt the urgent notification.
        storageFailed = true;
        console.error("[DEV_HEALTH] Não foi possível registrar alerta:", error instanceof Error ? error.name : "unknown");
    }
    if (!alertId && !storageFailed && !repeatedAlarm) return { phoneNotified: false, deliveryError: null };

    let phoneNotified = false;
    let deliveryError: string | null = null;
    if (source !== "ntfy" && (trigger === "notification" || trigger === "alarm")) {
        try {
            const topic = process.env.NTFY_TOPIC?.trim();
            if (!topic) throw new Error("NTFY_TOPIC não configurado.");
            const response = await fetch(`https://ntfy.sh/${encodeURIComponent(topic)}`, {
                method: "POST",
                headers: { "Content-Type": "text/plain; charset=utf-8", Title: title.slice(0, 200),
                    Priority: trigger === "alarm" ? "5" : "4" },
                body: input.message.slice(0, 4000),
                cache: "no-store",
                signal: AbortSignal.timeout(6000),
            });
            if (!response.ok) throw new Error(`ntfy HTTP ${response.status}`);
            await response.body?.cancel();
            phoneNotified = true;
        } catch (error) {
            deliveryError = error instanceof Error ? error.message : "Falha ao notificar.";
        }
    }
    try {
        if (alertId) await query(
            "UPDATE public.dev_alerts SET phone_notified=$2,alarm_triggered=$3,delivery_error=$4 WHERE id=$1",
            [alertId, phoneNotified, phoneNotified && trigger === "alarm", deliveryError]
        );
    } catch { /* Do not affect the original operation. */ }
    return { phoneNotified, deliveryError };
}

export async function resolveDevIncident(incidentKey: string) {
    if (!isProductionAlertRuntime()) return;
    try {
        await query(
            "UPDATE public.dev_alerts SET resolved_at=NOW(),last_seen_at=NOW() WHERE incident_key=$1 AND resolved_at IS NULL",
            [incidentKey]
        );
    } catch { /* Monitoring must be non-disruptive. */ }
}


// The legacy prefix identifies individual request attempts, including historical telemetry.
export const AI_FUNCTIONAL_FAILURE_OPERATION_PREFIX = "OpenAI: falha funcional:";
export const AI_FINAL_FAILURE_OPERATION_PREFIX = "OpenAI: falha final:";

// Record failures only; never persist prompts, response bodies or credentials.
export async function recordAiRequestFailure(feature: string, detail: string, status: number | null, terminal = false): Promise<void> {
    if (!isProductionAlertRuntime()) return;
    try {
        await recordDevAlert({
            source: "openai", title: terminal ? "Falha final de IA" : "Falha de tentativa de IA", message: detail,
            severity: "info", trigger: "none",
            operation: (terminal ? AI_FINAL_FAILURE_OPERATION_PREFIX : AI_FUNCTIONAL_FAILURE_OPERATION_PREFIX) + feature, httpStatus: status,
        });
    } catch {
        console.error("[AI_FUNCTIONAL_HEALTH] Não foi possível registrar a falha.");
    }
}

const MENU_SCAN_RATE_INCIDENT = "menu-scan:success-rate";

// The integration-health timer runs at minutes 02, 17, 32 and 47.
// Sample only its first invocation of the hour, with no additional cron.
export async function checkMenuScanSuccessRate(now = new Date()): Promise<void> {
    if (now.getUTCMinutes() >= 15 || !isProductionAlertRuntime()) return;
    const { rows } = await query<{ total: number; successful: number }>(
        `SELECT count(*)::int AS total,
                count(*) FILTER (WHERE outcome = 'success')::int AS successful
         FROM public.menu_scan_events
         WHERE created_at >= now() - interval '6 hours'
           AND (analysis_finished_at IS NOT NULL OR (attempt_id IS NULL AND elapsed_ms > 0))
           AND reused_from_attempt_id IS NULL
           AND outcome IN ('success', 'failed', 'empty')
           AND coalesce(error_code, '') NOT IN ('invalid_files', 'invalid_link_input', 'scan_result_unavailable')
           AND (restaurant_id IS NULL OR restaurant_id <> ALL($1::uuid[]))`,
        [SCAN_REPORTING_EXCLUDED_RESTAURANTS]
    );
    const total = Number(rows[0]?.total ?? 0);
    const successful = Number(rows[0]?.successful ?? 0);
    // Small samples neither trigger a new alarm nor imply recovery.
    if (total < 5) return;
    if (successful * 2 >= total) {
        await resolveDevIncident(MENU_SCAN_RATE_INCIDENT);
        return;
    }
    const previous = await query<{ fingerprint: string | null }>(
        "SELECT fingerprint FROM public.dev_alerts WHERE incident_key=$1 AND resolved_at IS NULL LIMIT 1",
        [MENU_SCAN_RATE_INCIDENT],
    );
    await recordDevAlert({
        source: "menu-scan",
        title: "ALARM TRIGGER - Baixa taxa de sucesso do scanner",
        message: `Últimas 6 horas: ${successful}/${total} scans bem-sucedidos (${(100 * successful / total).toFixed(1)}%). Limite: 50%. Consulte /dev/health.`,
        severity: "critical", trigger: "alarm", operation: "Importação de cardápio",
        incidentKey: MENU_SCAN_RATE_INCIDENT,
        deliveryKey: previous.rows[0]?.fingerprint ?? `${MENU_SCAN_RATE_INCIDENT}:${now.toISOString().slice(0, 13)}`,
    });
}

export type AiFunctionalFailure = { feature: string; label: string; lastHour: number; lastDay: number };

async function syncAiFunctionalIncidents(failures: AiFunctionalFailure[]): Promise<void> {
    const prefix = "integration:openai:feature:";
    const previous = await query<{ incident_key: string; fingerprint: string | null }>(
        "SELECT incident_key,fingerprint FROM public.dev_alerts WHERE source='openai' AND incident_key LIKE $1 AND resolved_at IS NULL",
        [prefix + "%"]
    );
    const keys = new Set(failures.map(failure => prefix + failure.feature));
    const results = await Promise.allSettled([
        ...failures.map(async failure => {
            const key = prefix + failure.feature;
            const existing = previous.rows.find(row => row.incident_key === key);
            // Reuse the immediate aggregate image alarm key to avoid a duplicate.
            const deliveryKey = existing?.fingerprint || (failure.feature === "images"
                ? `openai:image:aggregate:${Math.floor(Date.now() / 3_600_000)}`
                : `${key}:${Date.now()}`);
            await recordDevAlert({
                source: "openai",
                title: `ALARM TRIGGER - IA: ${failure.label} indisponível`,
                message: `${failure.label}: ${failure.lastHour} falhas na última hora, ${failure.lastDay} nas últimas 24 horas. Consulte /dev/health.`,
                operation: failure.label, severity: "critical", trigger: "alarm",
                incidentKey: key, deliveryKey,
            });
        }),
        ...previous.rows.filter(row => !keys.has(row.incident_key)).map(row => resolveDevIncident(row.incident_key)),
    ]);
    if (results.some(result => result.status === "rejected"))
        console.error("[AI_FUNCTIONAL_HEALTH] Falha ao atualizar incidentes.");
}

export const IMAGE_GENERATION_FAILURE_OPERATION = "Vendas IA: falha na geração de imagem";
export const IMAGE_GENERATION_FAILURE_THRESHOLD = 3;

// Record every real generation failure, including failures in otherwise successful chats.
// Plus alarms are per restaurant; platform alarms count all failures over a rolling hour.
export async function recordImageGenerationFailure(restaurant: string, error: unknown): Promise<void> {
    if (!isProductionAlertRuntime()) return;
    try {
        const reason = (error instanceof Error ? error.message : String(error)).slice(0, 500);
        const detail = `Restaurante ID: ${restaurant}\nErro: ${reason}`;
        const hour = Math.floor(Date.now() / 3_600_000);
        await recordDevAlert({
            source: "openai",
            title: "Falha na geração de imagem",
            message: detail,
            severity: "info",
            trigger: "none",
            operation: IMAGE_GENERATION_FAILURE_OPERATION,
        });
        const results = await Promise.allSettled([
            (async () => {
                if (!await hasIMenuPlusAccess(restaurant)) return;
                await recordDevAlert({
                    source: "openai",
                    title: "ALARM TRIGGER - iMenu Plus: falha na geração de imagem",
                    message: detail,
                    severity: "critical",
                    trigger: "alarm",
                    operation: "Vendas IA: imagem Plus",
                    deliveryKey: `openai:image:plus:${restaurant}:${hour}`,
                });
            })(),
            (async () => {
                const result = await query<{ total: number }>(
                    "SELECT COUNT(*)::int AS total FROM public.dev_alerts WHERE source='openai' AND operation=$1 AND severity='info' AND created_at >= NOW() - INTERVAL '1 hour'",
                    [IMAGE_GENERATION_FAILURE_OPERATION]
                );
                const total = Number(result.rows[0]?.total || 0);
                if (total < IMAGE_GENERATION_FAILURE_THRESHOLD) return;
                await recordDevAlert({
                    source: "openai",
                    title: "ALARM TRIGGER - iMenu: falhas recorrentes na geração de imagens",
                    message: `${total} falhas na geração de imagens na última hora.\n${detail}`,
                    severity: "critical",
                    trigger: "alarm",
                    operation: "Vendas IA: falhas acumuladas de imagem",
                    deliveryKey: `openai:image:aggregate:${hour}`,
                });
            })(),
        ]);
        if (results.some(result => result.status === "rejected"))
            console.error("[IMAGE_GENERATION_MONITOR] Falha ao verificar alarmes.");
    } catch {
        console.error("[IMAGE_GENERATION_MONITOR] Não foi possível registrar a falha.");
    }
}

export const GEMINI_FALLBACK_OPERATION = "Importação de cardápio: fallback OpenAI";
export const GEMINI_FALLBACK_INCIDENT = "integration:gemini:menu-fallback";
export const GEMINI_FALLBACK_THRESHOLD = 3;

// Every actual fallback is recorded separately; only repeated use notifies.
// Monitoring failures must never block a customer's menu import.
export async function recordGeminiMenuFallback(reason: string): Promise<void> {
    try {
        await recordDevAlert({
            source: "gemini",
            title: "Importação de cardápio usou OpenAI",
            message: reason,
            severity: "info",
            trigger: "none",
            operation: GEMINI_FALLBACK_OPERATION,
        });
        if (!isProductionAlertRuntime()) return;
        const result = await query<{ total: number }>(
            "SELECT COUNT(*)::int AS total FROM public.dev_alerts WHERE source='gemini' AND operation=$1 AND severity='info' AND created_at >= NOW() - INTERVAL '1 hour'",
            [GEMINI_FALLBACK_OPERATION]
        );
        const total = Number(result.rows[0]?.total || 0);
        if (total >= GEMINI_FALLBACK_THRESHOLD) {
            await recordDevAlert({
                source: "gemini",
                title: "Fallback recorrente: importação de cardápio",
                message: `${total} importações usaram OpenAI em vez do Gemini na última hora. Último motivo: ${reason}`,
                severity: "warning",
                trigger: "notification",
                operation: "Importação de cardápio",
                incidentKey: GEMINI_FALLBACK_INCIDENT,
            });
        }
    } catch {
        console.error("[GEMINI_FALLBACK_MONITOR] Não foi possível registrar o fallback.");
    }
}

export type ProbeResult = {
    id: string;
    state: "connected" | "degraded" | "failed" | "unverified";
    operation: string;
    detail: string;
    status: number | null;
    // Undefined means telemetry was unavailable; [] means no threshold exceeded.
    functionalFailures?: AiFunctionalFailure[];
};

export async function recordIntegrationProbe(result: ProbeResult) {
    if (!isProductionAlertRuntime()) return result;
    try {
        const previous = await query<{ state: string | null; check_kind: string }>(
            "SELECT state,check_kind FROM public.dev_integration_status WHERE source=$1", [result.id]
        );
        const last = previous.rows[0];
        // A single failing check is degraded; only repeated full failures become an outage.
        const functionalOutage = Boolean(result.functionalFailures?.length);
        const state = !functionalOutage && result.id !== "ibge" && result.state === "failed" && !(last?.check_kind === "probe" && ["degraded", "failed"].includes(last.state || ""))
            ? "degraded" : result.state;
        await query(
            `INSERT INTO public.dev_integration_status(source,ok,http_status,checked_at,check_kind,state,operation,detail)
             VALUES($1,$2,$3,NOW(),'probe',$4,$5,$6)
             ON CONFLICT(source) DO UPDATE SET ok=excluded.ok,http_status=excluded.http_status,
             checked_at=excluded.checked_at,check_kind=excluded.check_kind,state=excluded.state,
             operation=excluded.operation,detail=excluded.detail`,
            [result.id, state === "connected", result.status, state, result.operation, result.detail.slice(0, 250)]
        );
        const key = `integration:${result.id}`;
        if (result.functionalFailures !== undefined) {
            try { await syncAiFunctionalIncidents(result.functionalFailures); }
            catch { console.error("[AI_FUNCTIONAL_HEALTH] Falha ao consultar incidentes."); }
        }
        // Start the one-hour timer at the first failed probe, even while degraded.
        const delayedNotification = result.id === "posthog" || result.id === "brasilapi" || result.id === "viacep" || result.id === "jina";
        if ((state === "failed" || (delayedNotification && result.state === "failed")) && !functionalOutage) {
            await recordDevAlert({
                source: result.id,
                operation: result.operation,
                title: `Integração indisponível: ${INTEGRATIONS.find(item => item.id === result.id)?.name || result.id}`,
                message: result.detail,
                httpStatus: result.status,
                incidentKey: key,
                severity: result.id === "ibge" ? "critical" : "warning",
                ...(delayedNotification ? { notificationDelayMinutes: 60 } : {}),
                trigger: result.id === "ibge" ? "alarm" :
                    (INTEGRATIONS.find(item => item.id === result.id)?.priority || 3) <= 2 ? "notification" : "none",
            });
        } else if (state === "connected") {
            await resolveDevIncident(key);
        }
        return { ...result, state };
    } catch {
        return result;
    }
}
