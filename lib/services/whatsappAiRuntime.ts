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



export const WHATSAPP_REQUEST_OPTIONS = { timeout: 45_000 };
export const WHATSAPP_AI_FAILURE = "Tive um problema para responder agora. Tente novamente em instantes.";

export function whatsappContinuationTokens(imageCount: number) {
    return 2_200 + 450 * imageCount;
}

export function whatsappReplySettings(imageCount: number) {
    return {
        model: process.env.OPENAI_SUPPORT_MODEL?.trim() || "gpt-6-luna",
        max_output_tokens: 800 + 450 * imageCount,
        store: false as const,
        include: ["reasoning.encrypted_content" as const],
    };
}

// Never echo model control text, malformed tool calls or editorial instructions to a customer.
export function hasInternalWhatsAppText(value: string) {
    return /(?:\bfunctions\.|assistant\s+to=|\?channel=|<\|(?:channel|assistant|analysis)|\b(?:search_menu|order_(?:set_\w+|review|options|status)|search_knowledge)\b|[{,]\s*"(?:query|arguments|tool_calls|function_call)"\s*:|^\s*\(\s*se\b[^)]*\b(?:deve|pergunte|pode gerar|responda|chame)\b|\[cole seu link aqui\])/imu.test(value);
}

export const WHATSAPP_REWRITE = "Reescreva apenas a resposta ao cliente, em português. Remova instruções internas, JSON e chamadas de ferramentas. Use os resultados disponíveis e não repita ações.";

export async function retryWhatsAppAiOperation<T>(operation: () => Promise<T>, onRetry: (attempt: number, total: number, error: unknown) => void): Promise<T> {
    for (let attempt = 0; ; attempt += 1) {
        try {
            return await operation();
        } catch (error) {
            const delay = AI_RETRY_DELAYS_MS[attempt];
            if (delay === undefined || !isRetryableWhatsAppAiError(error)) throw error;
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
