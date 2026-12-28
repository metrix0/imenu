import { createHash, randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { query } from "@/lib/database/sql";
import { SCAN_REPORTING_EXCLUDED_RESTAURANTS } from "@/lib/dev/scanReporting";
import { menuLinkErrors } from "@/lib/menu/menuLinkErrors";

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
    repeatAlarm?: boolean;
    maxAlarmOccurrences?: number;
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
const SAO_PAULO_HOUR = new Intl.DateTimeFormat("en-GB", {
    timeZone: "America/Sao_Paulo",
    hour: "2-digit",
    hourCycle: "h23",
});

function overnightMaintenanceDay(): string | null {
    const now = new Date(Date.now());
    return SAO_PAULO_HOUR.format(now) === "03" ? now.toISOString().slice(0, 10) : null;
}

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

export type DevAlertResult = {
    phoneNotified: boolean;
    deliveryError: string | null;
    maintenanceSuppressed?: boolean;
    overnightSuppressed?: boolean;
};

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
    const phoneTrigger = trigger === "alarm" || trigger === "notification";
    const overnightDay = phoneTrigger ? overnightMaintenanceDay() : null;
    const wahaStart = phoneTrigger && overnightDay === null ? wahaMaintenanceStart(input, source) : null;
    if (overnightDay !== null || wahaStart !== null) {
        const overnight = overnightDay !== null;
        const prefix = overnight ? "overnight-maintenance" : "waha-maintenance";
        const label = overnight ? "Manutenção programada" : "Manutenção WAHA";
        const scope = input.incidentKey || input.deliveryKey || input.operation || input.title + ":" + input.message.replace(/ \(\d+\)$/gm, "");
        const fingerprint = prefix + ":" + createHash("sha256").update(source + ":" + (overnightDay ?? wahaStart) + ":" + scope).digest("hex");
        try {
            await query(
                `INSERT INTO public.dev_alerts
                    (source,title,message,severity,fingerprint,phone_notified,alarm_triggered,trigger_type,operation,http_status,last_seen_at,read_at)
                 VALUES ($1,$2,$3,'info',$4,false,false,'none',$5,$6,NOW(),CASE WHEN $7::boolean THEN NOW() END)
                 ON CONFLICT (fingerprint) DO UPDATE SET occurrences=dev_alerts.occurrences+1,
                    last_seen_at=NOW(),message=excluded.message,http_status=excluded.http_status,
                    read_at=COALESCE(excluded.read_at,dev_alerts.read_at)`,
                [source, (label + " · " + input.title.replace(/^(?:ALARM TRIGGER|TRIGGER ALARM)\s*[·-]?\s*/, "")).slice(0,200),
                    input.message.slice(0,4000), fingerprint, input.operation?.slice(0,150) || null, input.httpStatus ?? null, overnight]
            );
        } catch (error) {
            console.error("[ALERT_MAINTENANCE] Falha ao registrar diagnóstico", error instanceof Error ? error.name : "unknown");
        }
        return {
            phoneNotified: false, deliveryError: null, maintenanceSuppressed: true,
            ...(overnight ? { overnightSuppressed: true } : {}),
        };
    }
    // Only incident-producing failures are grouped. Explicit outbound events remain distinct.
    const incidentKey = input.incidentKey ||
        (!input.deliveryKey && !input.notification && ["warning", "error", "critical"].includes(severity)
            ? createHash("sha256").update(`${source}:${input.operation || input.title}:${new Date().toISOString().slice(0, 10)}`).digest("hex")
            : null);
    const delayedNotification = trigger === "notification" && Boolean(incidentKey) &&
        input.notificationDelayMinutes !== undefined;
    // Repeated monitoring alarms ring on each qualifying detection. Individual
    // AI failures opt out and use an event-specific delivery key instead.
    const repeatedAlarm = input.repeatAlarm !== false && trigger === "alarm" && ["waha", "openai", "menu-scan", "ibge"].includes(source);
    const cappedAlarm = repeatedAlarm && Boolean(incidentKey) && input.maxAlarmOccurrences !== undefined;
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
            : cappedAlarm ? `ON CONFLICT (incident_key) WHERE incident_key IS NOT NULL AND resolved_at IS NULL
                DO UPDATE SET occurrences=dev_alerts.occurrences+1,last_seen_at=NOW(),message=excluded.message,http_status=excluded.http_status
                WHERE dev_alerts.occurrences < $10::int`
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
            ...(delayedNotification ? [input.notificationDelayMinutes] : cappedAlarm ? [input.maxAlarmOccurrences] : [])];
        const claimed = await query<{ id: string; trigger_type?: AlertTrigger }>(`${insert} ${conflict} RETURNING id,trigger_type`, params);
        alertId = claimed.rows[0]?.id;
        if (delayedNotification && alertId && claimed.rows[0]?.trigger_type !== "notification") {
            return { phoneNotified: false, deliveryError: null };
        }
        if (!alertId && cappedAlarm) return { phoneNotified: false, deliveryError: null };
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
        // Delayed and capped deliveries require persistent evidence before sending.
        if (delayedNotification || cappedAlarm) return { phoneNotified: false, deliveryError: null };
        // If PostgreSQL is unavailable, still attempt the urgent notification.
        storageFailed = true;
        console.error("[DEV_HEALTH] Não foi possível registrar alerta:", error instanceof Error ? error.name : "unknown");
    }
    if (!alertId && !storageFailed && !repeatedAlarm) return { phoneNotified: false, deliveryError: null };

    let phoneNotified = false;
    let deliveryError: string | null = null;
    if (source !== "ntfy" && phoneTrigger) {
        // Database work can span the start of the maintenance window.
        if (overnightMaintenanceDay() !== null) {
            try {
                if (alertId) await query(
                    "UPDATE public.dev_alerts SET delivery_error=$2 WHERE id=$1 AND NOT phone_notified",
                    [alertId, "Manutenção programada"]
                );
            } catch { /* The maintenance window still takes priority. */ }
            return { phoneNotified: false, deliveryError: null, maintenanceSuppressed: true, overnightSuppressed: true };
        }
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
export const AI_FAILURE_DELIVERY_PREFIX = "openai:final-failure:";
export const AI_FUNCTIONAL_LABELS: Record<string, string> = {
    assistant: "Chat do assistente",
    salesChat: "Chat da análise",
    analysis: "Análise de vendas",
    images: "Geração de imagens",
    menuScan: "Importação de cardápio",
    support: "Suporte IA",
    supportFollowup: "Acompanhamento do suporte",
    supportAudio: "Transcrição de áudio",
    whatsapp: "Robô WhatsApp",
    "tool:read_report": "Leitura de relatório",
    "tool:read_data": "Consulta de dados",
    "tool:read_proposals": "Leitura de propostas",
    "tool:propose_action": "Criação de propostas",
    "tool:sales_metrics": "Consulta de vendas",
    "tool:measure_actions": "Medição de ações",
    "tool:search_imenu_knowledge": "Consulta de ajuda",
    "tool:estimate_revenue": "Estimativa de receita",
};

async function recordFinalAiFailure(feature: string, detail: string, status: number | null, operation: string) {
    const label = AI_FUNCTIONAL_LABELS[feature];
    await recordDevAlert({
        source: "openai", title: `ALARM TRIGGER - IA: falha em ${label}`,
        message: detail, severity: "critical", trigger: "alarm",
        operation, httpStatus: status, repeatAlarm: false,
        deliveryKey: AI_FAILURE_DELIVERY_PREFIX + "direct:" + randomUUID(),
    });
}

// Record failures only; never persist prompts, response bodies or credentials.
export async function recordAiRequestFailure(feature: string, detail: string, status: number | null, terminal = false): Promise<void> {
    if (!isProductionAlertRuntime()) return;
    try {
        if (terminal && Object.hasOwn(AI_FUNCTIONAL_LABELS, feature)) {
            await recordFinalAiFailure(feature, detail, status, AI_FINAL_FAILURE_OPERATION_PREFIX + feature);
            return;
        }
        await recordDevAlert({
            source: "openai", title: terminal ? "Falha final de IA" : "Falha de tentativa de IA", message: detail,
            severity: "info", trigger: "none",
            operation: (terminal ? AI_FINAL_FAILURE_OPERATION_PREFIX : AI_FUNCTIONAL_FAILURE_OPERATION_PREFIX) + feature, httpStatus: status,
        });
    } catch {
        console.error("[AI_FUNCTIONAL_HEALTH] Não foi possível registrar a falha.");
    }
}

// The integration-health timer checks the latest five completed, eligible scans every 15 minutes.
export async function checkMenuScanFailures(): Promise<void> {
    if (!isProductionAlertRuntime()) return;
    const { rows } = await query<{ id: string; restaurant_id: string; outcome: string }>(
        `SELECT id::text AS id, restaurant_id, outcome
         FROM public.menu_scan_events
         WHERE (analysis_finished_at IS NOT NULL OR (attempt_id IS NULL AND elapsed_ms > 0))
           AND reused_from_attempt_id IS NULL
           AND restaurant_id <> ALL($1::uuid[])
           AND (outcome = 'success' OR (
                outcome = 'failed'
                AND (error_code IS NOT NULL OR gemini_error IS NOT NULL OR openai_error IS NOT NULL)
                AND coalesce(error_code, '') <> ALL($2::text[])
                AND coalesce(error_code, '') !~ '^link_http_[0-9]{3}$'
           ))
         ORDER BY COALESCE(analysis_finished_at, created_at + elapsed_ms * interval '1 millisecond') DESC, menu_scan_events.id DESC
         LIMIT 5`,
        [SCAN_REPORTING_EXCLUDED_RESTAURANTS, [...Object.keys(menuLinkErrors), "invalid_files", "scan_result_unavailable"]]
    );
    if (rows.length !== 5 || rows.some(scan => scan.outcome !== "failed") ||
        new Set(rows.map(scan => scan.restaurant_id)).size !== 5) return;

    await recordDevAlert({
        source: "menu-scan",
        title: "ALARM TRIGGER - 5 falhas consecutivas no scanner",
        message: "Os últimos 5 scans válidos falharam em 5 restaurantes diferentes. Consulte /dev/health.",
        severity: "critical", trigger: "alarm", operation: "Importação de cardápio",
        repeatAlarm: false,
        deliveryKey: `menu-scan:five-failures:${rows.map(scan => scan.id).join(":")}`,
    });
}

export type AiFunctionalFailure = { feature: string; label: string; lastHour: number; lastDay: number };

export const IMAGE_GENERATION_FAILURE_OPERATION = "Vendas IA: falha na geração de imagem";

// Each real generation failure has its own alarm and historical record.
export async function recordImageGenerationFailure(restaurant: string, error: unknown): Promise<void> {
    if (!isProductionAlertRuntime()) return;
    try {
        const reason = (error instanceof Error ? error.message : String(error)).slice(0, 500);
        const detail = `Restaurante ID: ${restaurant}\nErro: ${reason}`;
        await recordFinalAiFailure("images", detail, null, IMAGE_GENERATION_FAILURE_OPERATION);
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
    // Undefined means telemetry was unavailable; [] means no failures in the diagnostic window.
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
        const state = result.id !== "ibge" && result.state === "failed" && !(last?.check_kind === "probe" && ["degraded", "failed"].includes(last.state || ""))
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
        // Start the one-hour timer at the first failed probe, even while degraded.
        const delayedNotification = result.id === "posthog" || result.id === "brasilapi" || result.id === "viacep" || result.id === "jina";
        if (state === "failed" || (delayedNotification && result.state === "failed")) {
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
