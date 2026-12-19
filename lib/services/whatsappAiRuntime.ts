import { describeOpenAiFailure } from "@/lib/services/openAiAlerts";
import { cacheDeveloperInstructions, explicitPromptCache, supportsExplicitPromptCache } from "@/lib/api/openAiPromptCache";
import type { ResponseInput } from "openai/resources/responses/responses";

const AI_RETRY_DELAYS_MS = [500, 1_500] as const;

export class WhatsAppInternalStepError extends Error {
    constructor(readonly step: string, cause: unknown) {
        super(`Falha no processamento iMenu (${step})`, { cause });
    }
}

// Retry the failed local step in place. Completed model calls and tools must
// never be replayed when a later step fails.
export async function retryWhatsAppInternalStep<T>(step: string, operation: () => T | Promise<T>): Promise<T> {
    try {
        return await operation();
    } catch (error) {
        if (error instanceof WhatsAppInternalStepError) throw error;
        console.warn("[WHATSAPP_AI] internal retry", { step, error: describeOpenAiFailure(error) });
    }
    try {
        return await operation();
    } catch (error) {
        if (error instanceof WhatsAppInternalStepError) throw error;
        throw new WhatsAppInternalStepError(step, error);
    }
}

export function isRetryableWhatsAppAiError(error: unknown): boolean {
    const value = error as {
        status?: unknown;
        code?: unknown;
        name?: unknown;
    };

    const status =
        typeof value?.status === "number" ? value.status : null;
    if (
        status === 408 ||
        status === 424 ||
        status === 429 ||
        (status !== null && status >= 500)
    ) {
        return true;
    }

    const code =
        typeof value?.code === "string" ? value.code.toUpperCase() : "";
    if (
        [
            "ECONNRESET",
            "ECONNREFUSED",
            "ETIMEDOUT",
            "EAI_AGAIN",
            "ENOTFOUND",
            "UND_ERR_CONNECT_TIMEOUT",
            "UND_ERR_SOCKET",
            "SUPPORT_AI_MAX_OUTPUT_TOKENS",
        ].includes(code)
    ) {
        return true;
    }

    const name =
        typeof value?.name === "string" ? value.name.toLowerCase() : "";
    return (
        name.includes("connectionerror") ||
        name.includes("connectiontimeouterror") ||
        name === "timeouterror" ||
        name === "aborterror"
    );
}



// Restaurant-only budget, shared across all model rounds and retries.
export function createWhatsAppAiDeadline(startedAt = performance.now()) {
    let budgetMs = 25_000;
    const remaining = () => Math.max(0, Math.ceil(startedAt + budgetMs - performance.now()));
    let signal = AbortSignal.timeout(remaining());
    return {
        get signal() {
            // Also enforce the monotonic deadline if the timer has not fired yet.
            if (!signal.aborted && remaining() === 0)
                signal = AbortSignal.abort(new DOMException("AI deadline expired", "TimeoutError"));
            return signal;
        },
        remaining,
        extend() {
            if (budgetMs >= 45_000) return;
            budgetMs += 10_000;
            signal = AbortSignal.timeout(remaining());
        },
    };
}

export async function retryWhatsAppAiOperation<T>(operation: () => Promise<T>, onRetry: (attempt: number, total: number, error: unknown) => void, deadline?: ReturnType<typeof createWhatsAppAiDeadline>): Promise<T> {
    for (let attempt = 0; ; attempt += 1) {
        try {
            deadline?.signal.throwIfAborted();
            return await operation();
        } catch (error) {
            const delay = AI_RETRY_DELAYS_MS[attempt];
            const expired = deadline?.signal.aborted === true;
            const deadlineAbort = expired && (error as { name?: string } | null)?.name === "APIUserAbortError";
            if (delay === undefined || (!deadlineAbort && !isRetryableWhatsAppAiError(error))) throw error;
            deadline?.extend();
            if (deadline && deadline.remaining() <= delay) throw error;
            onRetry(attempt + 1, AI_RETRY_DELAYS_MS.length, error);
            await new Promise(resolve => setTimeout(resolve, delay));
        }
    }
}

export function whatsappAiPrompt(model: string, instructions: string, context: string, input: ResponseInput) {
    return supportsExplicitPromptCache(model)
        ? { ...explicitPromptCache, input: [cacheDeveloperInstructions(instructions, context), ...input] }
        : { instructions: instructions + context, input };
}

export function isAiOutputBudgetExhausted(response: { status?: string; incomplete_details?: { reason?: string } | null }) {
    return response.status === "incomplete" && response.incomplete_details?.reason === "max_output_tokens";
}

export function whatsappAiContinuationMessage(withImages: boolean) {
    return "A resposta anterior não foi enviada. Conclua a resposta à última pergunta do cliente usando os resultados já obtidos, sem repetir consultas desnecessárias." + (withImages ? " Retorne o objeto JSON completo com a resposta e todos os resumos." : "");
}

export function logWhatsAppAiResponse(agent: "support" | "restaurant", model: string, startedAt: number, response: { status?: string; usage?: { input_tokens?: number; output_tokens?: number } | null; output?: readonly { type: string; name?: string }[] }) {
    console.info("[WHATSAPP_AI] model response", { agent, model, elapsedMs: Math.round(performance.now() - startedAt), status: response.status, inputTokens: response.usage?.input_tokens, outputTokens: response.usage?.output_tokens, toolCalls: response.output?.filter(item => item.type === "function_call" || item.type === "mcp_call").map(item => item.name) });
}
export function logRestaurantAiRetry(attempt: number, total: number, error: unknown) {
    console.warn("[WHATSAPP_AI] transient provider failure", { attempt, total, error: describeOpenAiFailure(error) });
}

export const WHATSAPP_EMPTY_IMAGE_REPLY = "A resposta anterior ficou vazia. Retorne o objeto JSON completo com uma resposta ao cliente e todos os resumos, usando a imagem e o contexto originais.";
