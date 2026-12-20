// Shared consent and human-mode safeguards; each caller owns its messages, persistence and expiry policy.
export const WHATSAPP_HANDOFF_CONSENT_RULE = "- Nunca inicie um handoff sem o cliente pedir atendimento humano ou confirmar claramente que quer seguir com ele.";
export const WHATSAPP_HANDOFF_INTERPRET_RULE = "- Interprete confirmações pelo contexto, sem depender de frase exata.";
export const WHATSAPP_HANDOFF_OFFER_RULE = "- Se ainda não conseguir confirmar a resposta ou resolver a dúvida, explique brevemente o que não conseguiu verificar e ofereça atendimento humano";

export const RESTAURANT_HANDOFF_OFFER = "Gostaria de falar com um atendente?";
export const RESTAURANT_HANDOFF_TOOL_DESCRIPTION = "Transferir para um atendente somente quando o cliente pediu claramente atendimento humano ou aceitou uma oferta de encaminhamento nesta conversa. A necessidade de ajuda, por si só, não autoriza a transferência.";

export function isHumanHandoffActive(state: { mode: string; human_until?: string | null } | null | undefined, now = Date.now()): boolean {
    if (!state || state.mode !== "human") return false;
    if (!state.human_until) return true;
    const until = new Date(state.human_until).getTime();
    return Number.isFinite(until) && until > now;
}

export function hasNewHandoffConfirmation(inboundAt: number, promptedAt: number): boolean {
    return Number.isFinite(inboundAt) && Number.isFinite(promptedAt) && inboundAt > promptedAt;
}

type HandoffHistory = { fromMe: boolean; body: string; timestamp: number; actor?: string };

// A short affirmation must refer to the most recent automated offer, not an old
// question about payment, scheduling, or another action. The model interprets consent.
export function hasRecentRestaurantHandoffOffer(history: readonly HandoffHistory[], now = Date.now()): boolean {
    const previous = [...history].reverse().find(message => message.fromMe);
    if (!previous || previous.actor === "human" || !hasNewHandoffConfirmation(now, previous.timestamp * 1000)) return false;
    const text = previous.body.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
    return text.includes("gostaria de falar com um atendente?") ||
        /(?:quer|gostaria|posso|deseja|prefere)[^?\n]{0,100}(?:atendente|atendimento humano|uma pessoa|equipe do restaurante)[^?\n]{0,40}\?/.test(text);
}

export function restaurantHandoffAllowed(args: Record<string, unknown> | null, history: readonly HandoffHistory[], now = Date.now()): boolean {
    if (!args) return false;
    return args.consent === "explicit_request" ||
        (args.consent === "accepted_offer" && hasRecentRestaurantHandoffOffer(history, now));
}

export const RESTAURANT_HANDOFF_INSTRUCTIONS = [
    "- Para encaminhamento normal, exija que o cliente peça atendimento humano ou aceite claramente a oferta. A desistência explícita de um pedido em andamento é tratada por order_discard_cart, que encaminha ao atendente sem pedir nova confirmação.",
    WHATSAPP_HANDOFF_INTERPRET_RULE,
    WHATSAPP_HANDOFF_OFFER_RULE + ': "' + RESTAURANT_HANDOFF_OFFER + '"',
    "Se o cliente pedir diretamente atendimento humano, chame handoff com consent=explicit_request imediatamente, sem perguntar novamente. Se aceitar claramente a oferta anterior de atendimento humano, chame handoff com consent=accepted_offer. Uma confirmação sobre pedido, pagamento ou outro assunto não é aceite de encaminhamento. Nunca chame handoff só porque não conseguiu resolver algo, a loja está fechada ou uma consulta retornou vazia.",
    "A oferta não é um encaminhamento. Não chame handoff enquanto aguarda o aceite. Se o cliente desistir do pedido em andamento, use order_discard_cart. Não invente prazos nem diga que transferiu a conversa por conta própria; a confirmação é enviada pelo sistema após a transferência.",
].join("\n");
