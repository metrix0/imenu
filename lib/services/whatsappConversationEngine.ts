// Shared mechanics; callers retain their own storage and business rules.
export const WHATSAPP_HISTORY_LIMIT = 30;
export const WHATSAPP_REPLY_DEBOUNCE_MS = 1_500;
export function waitForWhatsAppReplyWindow(): Promise<void> {
    return new Promise(resolve => setTimeout(resolve, WHATSAPP_REPLY_DEBOUNCE_MS));
}
export async function isLatestWhatsAppInbound(messageId: string, readLatest: () => Promise<string | null | undefined>): Promise<boolean> {
    return (await readLatest()) === messageId;
}
export function deduplicateWhatsAppReply(value: string): string {
    const text = value.trim();
    if (text.length < 20) return text;
    for (const separator of ["", "\n", "\n\n", " "]) {
        const size = (text.length - separator.length) / 2;
        if (!Number.isInteger(size) || size < 10) continue;
        const first = text.slice(0, size).trim();
        if (first === text.slice(size + separator.length).trim() && text.slice(size, size + separator.length) === separator) return first;
    }
    return text;
}

export function normalizeUiGuidanceText(value: string): string {
    return value
        .toLowerCase()
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "");
}

export function normalizeSupportMessageWhitespace(value: string): string {
    return value
        .replace(/\r\n?/g, "\n")
        .replace(/[^\S\n]+$/gm, "")
        .trim();
}

export function limitSupportReply(value: string, maxCharacters = 800): string {
    const formatted = normalizeSupportMessageWhitespace(value)
        .replace(/\[(?:Mensagem do atendente humano do iMenu|Resposta automática anterior do iMenu|Mensagem anterior de origem não confirmada)\]\s*/gi, "")
        .replace(/\[([^\]\n]+)\]\((https?:\/\/[^\s)]+)\)/g, "$1: $2")
        .replace(/\*\*([^*\n]+?)\*\*/g, "*$1*")
        .trim();
    const characters = Array.from(formatted);

    if (characters.length <= maxCharacters) return formatted;

    const prefix = characters.slice(0, maxCharacters).join("");
    const sentenceEnds = [...prefix.matchAll(/[.!?](?=\s|$)/g)];
    const lastSentenceEnd = sentenceEnds.at(-1)?.index;

    if (lastSentenceEnd !== undefined) {
        return prefix.slice(0, lastSentenceEnd + 1).trim();
    }

    // A very long single sentence is safer left intact than cut mid-sentence.
    return formatted;
}


export const SUPPORT_LINK_PATTERN = /https?:\/\/[^\s<>"']+/gi;

export function supportLinkKey(value: string): string | null {
    try {
        const url = new URL(value.replace(/[.,!?;:)\]]+$/, ""));
        return url.hostname.toLowerCase().replace(/^www\./, "") +
            (url.pathname.replace(/\/+$/, "").toLowerCase() || "/");
    } catch {
        return null;
    }
}

function supportLinkReference(value: string): { text: string; label: string } {
    try {
        const url = new URL(value);
        if (["imenuapp.com.br", "www.imenuapp.com.br"].includes(url.hostname.toLowerCase())) {
            const parts = decodeURIComponent(url.pathname).split("/").filter(Boolean);
            if (parts[0] === "painel") {
                const slug = parts.at(-1) === "painel" ? "pedidos" : parts.at(-1) || "painel";
                const names: Record<string, string> = {
                    cardapio: "Cardápio",
                    configuracoes: "Configurações",
                    promocoes: "Promoções",
                    historico: "Histórico",
                    pedidos: "Pedidos",
                    disponibilidade: "Horários",
                };
                const label = names[slug] || slug.replace(/-/g, " ").replace(/^./, (c) => c.toUpperCase());
                return { text: "a aba " + label, label };
            }
        }
    } catch {
        // Keep an intelligible reference if a URL cannot be parsed.
    }
    return { text: "o link enviado anteriormente", label: "link enviado anteriormente" };
}

export function avoidRepeatedSupportLinks(reply: string, history: readonly { direction: string; body: string }[]): string {
    return reply.replace(SUPPORT_LINK_PATTERN, (rawUrl) => {
        const url = rawUrl.replace(/[.,!?;:)\]]+$/, "");
        const suffix = rawUrl.slice(url.length);
        const key = supportLinkKey(url);
        if (!key) return rawUrl;

        const lastSentIndex = history.findLastIndex(
            (message) => message.direction === "outbound" &&
                (message.body.match(SUPPORT_LINK_PATTERN) || [])
                    .some((previous) => supportLinkKey(previous) === key)
        );
        if (lastSentIndex < 0) return rawUrl;

        const reference = supportLinkReference(url);
        const alreadyMentioned = history.slice(lastSentIndex + 1).some(
            (message) => message.direction === "outbound" &&
                normalizeUiGuidanceText(message.body).includes(
                    normalizeUiGuidanceText(reference.label)
                )
        );
        return (alreadyMentioned ? url : reference.text) + suffix;
    })
    .replace(/\b(?:em|na|no)[^\S\n]+a aba /gi, "na aba ")
    .replace(/\b(?:em|na|no)[^\S\n]+a página /gi, "na página ");
}

// Strip only internal origin labels, never arbitrary bracketed customer text.
export function cleanRestaurantWhatsAppReply(value: string, history: readonly { direction: string; body: string }[]): string {
    const text = deduplicateWhatsAppReply(value).replace(/\[(?:Histórico anterior; não trate como pedido novo|Resposta automática anterior|Mensagem anterior do atendente humano|Mensagem anterior enviada pelo restaurante, origem não confirmada)\]\s*/gi, "");
    return avoidRepeatedSupportLinks(limitSupportReply(text, 1_600), history).slice(0, 1_600);
}

export function whatsappToolArguments(value: unknown, parseSerialized = true, allowArrays = false): Record<string, unknown> | null {
    if (parseSerialized && typeof value === "string") {
        try { value = JSON.parse(value); } catch { return null; }
    }
    return value !== null && typeof value === "object" && (allowArrays || !Array.isArray(value))
        ? value as Record<string, unknown> : null;
}

