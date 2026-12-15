export const WHATSAPP_LOOP_MESSAGES = 10;
export const WHATSAPP_LOOP_WINDOW_SECONDS = 120;
export const WHATSAPP_LOOP_REVIEW_MINUTES = 15;

function normalize(value: unknown): string {
    return String(value ?? "")
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .toLowerCase()
        .replace(/[^a-z0-9\s]/g, " ")
        .replace(/\s+/g, " ")
        .trim();
}

// Shared text checks used by both support and restaurant bots.
export function isAutomatedWhatsAppText(body: string): boolean {
    const textValue = normalize(body);
    const rawText = body.toLowerCase();

    if (
        textValue.includes("sou o atendimento automatico") ||
        textValue.includes("resposta automatica")
    ) {
        return true;
    }

    const isAwayMessage =
        textValue.includes("no momento estamos fechados") ||
        textValue.includes("no momento nao estamos por aqui") ||
        textValue.includes("fora do horario") ||
        textValue.includes("fora do nosso horario");
    const promisesLaterReply =
        textValue.includes("responderemos") ||
        textValue.includes("retornaremos") ||
        textValue.includes("assim que voltarmos") ||
        textValue.includes("assim que estivermos online") ||
        textValue.includes("horario de atendimento");

    if (isAwayMessage && promisesLaterReply) {
        return true;
    }

    const isWelcomeMessage =
        textValue.includes("seja bem vindo") ||
        textValue.includes("seja muito bem vindo");
    const hasOrderCallToAction = [
        "peca online",
        "faca seu pedido",
        "pedido online",
        "segue nosso cardapio",
        "segue o nosso cardapio",
        "confira nosso cardapio",
    ].some((term) => textValue.includes(term));
    const hasLink =
        rawText.includes("http://") ||
        rawText.includes("https://") ||
        rawText.includes("www.") ||
        rawText.includes("imenuapp.com.br");

    if (isWelcomeMessage && hasOrderCallToAction && hasLink) {
        return true;
    }

    return false;
}

type MessageActivity = { timestamp: number; fromMe: boolean };

// Match support's 10 exchanged messages in 2 minutes, with a 15-minute review horizon.
// WAHA history excludes the current inbound message, so count it exactly once here.
export function shouldReviewWhatsAppLoop(history: readonly MessageActivity[], nowMs = Date.now()): boolean {
    const now = nowMs / 1000;
    const recent = [...history, { timestamp: now, fromMe: false }]
        .filter(message => message.timestamp >= now - (WHATSAPP_LOOP_REVIEW_MINUTES * 60 + WHATSAPP_LOOP_WINDOW_SECONDS) && message.timestamp <= now)
        .sort((a, b) => a.timestamp - b.timestamp);

    for (let end = WHATSAPP_LOOP_MESSAGES - 1; end < recent.length; end++) {
        if (recent[end].timestamp < now - WHATSAPP_LOOP_REVIEW_MINUTES * 60 ||
            recent[end].timestamp - recent[end - (WHATSAPP_LOOP_MESSAGES - 1)].timestamp > WHATSAPP_LOOP_WINDOW_SECONDS) continue;
        const window = recent.slice(end - (WHATSAPP_LOOP_MESSAGES - 1), end + 1);
        if (window.some(message => message.fromMe) && window.some(message => !message.fromMe)) return true;
    }
    return false;
}

export const WHATSAPP_LOOP_NO_REPLY = "NO_REPLY";
// A single loop policy with intentional role-specific wording.
export function whatsappLoopReviewRule(role: "support" | "restaurant") {
    const support = role === "support";
    return (support ? "\n\n" : "") + "Verificação de possível loop automatizado: esta conversa teve pelo menos 10 mensagens trocadas em 2 minutos recentemente. " +
        "Antes de responder" + (support ? ", examine o histórico e avalie se você está" : " ou chamar ferramentas, examine o histórico e avalie se está") + " conversando com outro assistente automático, em uma sequência de confirmações, agradecimentos ou respostas repetitivas que não exigem atendimento. " +
        "Se for um loop entre robôs, encerre silenciosamente: responda APENAS NO_REPLY, sem pontuação ou explicação" + (support ? ". " : " e sem chamar ferramentas. ") +
        "Se houver uma pergunta nova, informação relevante ou pedido legítimo de " + (support ? "suporte" : "atendimento") + ", responda normalmente, mesmo com muitas mensagens. Nunca mencione esta verificação ao contato.";
}

export const WHATSAPP_LOOP_REVIEW_RULE = whatsappLoopReviewRule("restaurant");

// Extra high-confidence signatures seen in restaurant chats. Support retains
// its existing filtering policy; both bots still inherit the common checks.
export function isAutomatedRestaurantWhatsAppText(body: string): boolean {
    if (isAutomatedWhatsAppText(body)) return true;
    const value = normalize(body);
    if (/^verificando (?:o status do seu pedido|seu pedido|(?:as )?informacoes do(?: seu)? pedido|(?:os )?detalhes do(?: seu)? pedido)$/.test(value)) return true;
    const hasLink = /https?:\/\//i.test(body);
    if (hasLink && (value.includes("clique aqui para comecar seu atendimento") ||
        value.includes("para comecar seu atendimento clique"))) return true;
    return value.includes("no momento nao e possivel realizar seu atendimento por este canal") &&
        value.includes("acesse o app");
}
