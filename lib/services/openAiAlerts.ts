import { AsyncLocalStorage } from "node:async_hooks";
import { sendNtfyNotification } from "./ntfy";
import { recordAiRequestFailure } from "@/lib/dev/health";
import type { OpenAIFeature } from "@/lib/api/openAiFeatureKeys";

export type OpenAiLimit = "credits" | "tokens" | "analysis_budget";

export function classifyOpenAiLimit(error: unknown): OpenAiLimit | null {
    const value = error && typeof error === "object" ? error as Record<string, unknown> : {};
    const nested = value.error && typeof value.error === "object"
        ? value.error as Record<string, unknown> : value;
    const description = [nested.code, nested.type, nested.message, typeof error === "string" ? error : ""]
        .filter(Boolean).join(" ").toLowerCase();

    if (description.includes("analysis_token_budget_exceeded")) return "analysis_budget";
    if (/insufficient_quota|billing_hard_limit|credit_balance|credits exhausted|out of credits|exceeded your current quota|quota exceeded/.test(description))
        return "credits";
    if (/context_length_exceeded|token_limit_exceeded|maximum context length|context window exceeded|too many tokens|token limit exceeded|token budget exceeded/.test(description))
        return "tokens";
    return null;
}

// Error-path only: no polling, database queries, or network calls on successful requests.
export async function notifyOpenAiLimit(error: unknown, source: string): Promise<void> {
    const limit = classifyOpenAiLimit(error);
    if (!limit) return;
    const reason = limit === "credits" ? "Créditos/cota da API esgotados"
        : limit === "analysis_budget" ? "Limite interno de tokens da análise atingido"
        : "Limite de tokens/contexto da OpenAI atingido";
    await sendNtfyNotification({
        source,
        title: "ALARM TRIGGER - iMenu OpenAI",
        message: `ALARM TRIGGER\n${reason}\nOrigem: ${source}`,
    }).catch((failure: unknown) => {
        console.error("[OPENAI_LIMIT_ALERT] Falha ao enviar alarme", failure instanceof Error ? failure.name : "UnknownError");
    });
}

// Only retain known transport diagnostics; arbitrary error text can contain
// credentials, request URLs or customer data. Never log bodies, stacks or headers.
export function describeOpenAiFailure(error: unknown, signal?: AbortSignal): string {
    const describe = (value: unknown): string => {
        if (!value || typeof value !== "object") return "UnknownError";
        const e = value as { name?: unknown; code?: unknown; message?: unknown };
        const name = typeof e.name === "string" && /^(?:Error|TypeError|AbortError|TimeoutError|APIConnectionError|APIConnectionTimeoutError|APIUserAbortError|AggregateError|DOMException|APIError)$/.test(e.name)
            ? e.name : "Error";
        const code = typeof e.code === "string" && /^(?:UND_ERR_[A-Z_]{1,40}|ETIMEDOUT|ECONNRESET|ECONNREFUSED|EPIPE|ENOTFOUND|EAI_AGAIN|ENETUNREACH|EHOSTUNREACH|ERR_NETWORK|ABORT_ERR|ERR_TLS_[A-Z_]{1,40}|CERT_HAS_EXPIRED|UNABLE_TO_VERIFY_LEAF_SIGNATURE|SELF_SIGNED_CERT_IN_CHAIN)$/.test(e.code)
            ? " [" + e.code + "]" : "";
        const message = typeof e.message === "string" && /^(?:fetch failed|network error|connection error\.?|request timed out\.?|timeout|connect timeout error|headers timeout error|body timeout error|other side closed|socket hang up|aborted|the operation was aborted(?: due to timeout)?\.?|request was aborted\.?)$/i.test(e.message)
            ? ": " + e.message : "";
        return name + code + message;
    };
    const parts = [describe(error)];
    let cause = error && typeof error === "object" ? (error as { cause?: unknown }).cause : undefined;
    for (let depth = 0; cause && depth < 3; depth++) {
        parts.push("cause=" + describe(cause));
        cause = typeof cause === "object" ? (cause as { cause?: unknown }).cause : undefined;
    }
    if (signal?.aborted) parts.push("signal=" + describe(signal.reason));
    return parts.join(" · ");
}

type OperationTelemetry = {
    feature: OpenAIFeature;
    attempted: boolean;
    lastFailure?: { detail: string; status: number | null };
};
const operationTelemetry = new AsyncLocalStorage<OperationTelemetry>();

// Local processing can exhaust its retries even after a successful HTTP call,
// or before the first model request. Preserve the sanitized terminal reason.
export function noteOpenAiInternalFailure(feature: OpenAIFeature, detail: string): void {
    const scope = operationTelemetry.getStore();
    if (scope?.feature === feature) {
        scope.attempted = true;
        scope.lastFailure = { detail, status: null };
    }
}

// Wrap the complete logical operation (including SDK and application retries).
// Request attempts stay diagnostic; only an unsuccessful final outcome counts.
export async function trackOpenAiOperation<T>(
    feature: OpenAIFeature,
    operation: () => Promise<T>,
    failed: (result: T) => boolean = () => false,
): Promise<T> {
    const telemetry: OperationTelemetry = { feature, attempted: false };
    const reportFinal = async () => {
        if (!telemetry.attempted) return;
        const failure = telemetry.lastFailure;
        try {
            await recordAiRequestFailure(feature, failure?.detail ?? "Operação de IA não concluída.", failure?.status ?? null, true);
        } catch { /* Monitoring never changes the operation's result. */ }
    };
    return operationTelemetry.run(telemetry, async () => {
        let result: T;
        try { result = await operation(); }
        catch (error) {
            await reportFinal();
            throw error;
        }
        if (failed(result)) await reportFinal();
        return result;
    });
}

export function openAiAlertFetch(source: string, feature?: OpenAIFeature | "analysis"): typeof fetch {
    return async (input, init) => {
        // Images already have a dedicated recorder around the complete generation.
        const monitor = feature && feature !== "images" ? feature : undefined;
        const scope = operationTelemetry.getStore();
        const telemetry = monitor && scope?.feature === monitor ? scope : undefined;
        if (telemetry) telemetry.attempted = true;
        const report = async (detail: string, status: number | null) => {
            if (!monitor) return;
            if (telemetry) telemetry.lastFailure = { detail, status };
            try { await recordAiRequestFailure(monitor, detail, status); } catch { /* Observability must not interrupt the request. */ }
        };
        let response: Response;
        const startedAt = performance.now();
        try { response = await fetch(input, init); }
        catch (error) {
            const signal = init?.signal ?? (input instanceof Request ? input.signal : undefined);
            const detail = describeOpenAiFailure(error, signal ?? undefined);
            await report(`Falha na requisição OpenAI · ${detail} · elapsed=${Math.round(performance.now() - startedAt)}ms`, null);
            throw error;
        }
        if (!response.ok) await report(`HTTP ${response.status}`, response.status);
        else if (monitor) {
            if (telemetry) telemetry.lastFailure = undefined;
            // Responses may fail even when the HTTP transport succeeds.
            const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
            if (/\/responses(?:\?|$)/.test(url) && response.headers.get("content-type")?.includes("application/json")) {
                try {
                    const payload = await response.clone().json();
                    if (payload?.status === "failed") await report("Resposta da OpenAI com status failed.", response.status);
                } catch { /* The SDK still receives the original response. */ }
            }
        }
        if ([400, 402, 403, 429].includes(response.status)) {
            try {
                await notifyOpenAiLimit(await response.clone().json(), source);
            } catch {
                // Do not change the OpenAI error or retry behavior.
            }
        }
        return response;
    };
}

// Batch errors are returned in JSONL, even when the HTTP request itself succeeds.
export async function notifyOpenAiBatchLimit(content: string, customId: string): Promise<void> {
    for (const line of content.split("\n")) {
        if (!line.trim()) continue;
        try {
            const row = JSON.parse(line);
            if (row.custom_id !== customId) continue;
            await notifyOpenAiLimit(row.error || row.response?.body?.error, "Vendas IA (Batch)");
            break;
        } catch {
            // The existing batch parser handles invalid JSONL.
        }
    }
}
