export function normalizeSupportText(value: unknown): string {
    return String(value ?? "")
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .toLowerCase()
        .replace(/[^a-z0-9\s]/g, " ")
        .replace(/\s+/g, " ")
        .trim();
}

const KNOWLEDGE_STOP_WORDS = new Set([
    "como",
    "qual",
    "quais",
    "para",
    "com",
    "uma",
    "uns",
    "das",
    "dos",
    "que",
    "meu",
    "minha",
    "imenu",
    "funciona",
    "nao",
    "sim",
    "tem",
    "ter",
    "isso",
    "essa",
    "esse",
    "aqui",
    "onde",
    "vejo",
    "ver",
    "dizem",
    "precisa",
    "saber",
    "pois",
    "porque",
    "por",
    "favor",
    "sem",
    "voce",
    "voces",
    "razao",
    "foram",
    "referentes",
    "questionar",
    "mas",
]);

export function knowledgeSearchTerms(search: string, minLength = 3): string[] {
    return [...new Set((search.match(/[\p{L}\p{N}]+/gu) || []).filter(term =>
        term.length >= minLength && !KNOWLEDGE_STOP_WORDS.has(normalizeSupportText(term))
    ))];
}
// Only call with static, trusted SQL expressions and parameter placeholders.
export function knowledgeSearchSql(title: string, content: string, terms: string, phrase: string) {
    const titleDocument = "to_tsvector('portuguese', COALESCE(" + title + ", ''))";
    const contentDocument = "to_tsvector('portuguese', COALESCE(" + content + ", ''))";
    const exactTerm = (column: string) => column + " ILIKE '%' || term || '%'";
    return {
        document: "setweight(" + titleDocument + ", 'A') || setweight(" + contentDocument + ", 'D')",
        matchedTerms: "(SELECT COUNT(*) FROM unnest(" + terms + "::text[]) AS term WHERE document.doc @@ plainto_tsquery('portuguese', term))",
        titleMatches: "(SELECT COUNT(*) FROM unnest(" + terms + "::text[]) AS term WHERE " + titleDocument + " @@ plainto_tsquery('portuguese', term))",
        literalWhere: title + " ILIKE " + phrase + " OR " + content + " ILIKE " + phrase +
            " OR EXISTS (SELECT 1 FROM unnest(" + terms + "::text[]) AS term WHERE " + exactTerm(title) + " OR " + exactTerm(content) + ")",
        literalRank: "(SELECT COALESCE(SUM(CASE WHEN " + exactTerm(title) + " THEN 3 WHEN " + exactTerm(content) +
            " THEN 1 ELSE 0 END), 0) FROM unnest(" + terms + "::text[]) AS term)",
        partialTerms: "(SELECT COUNT(*) FROM unnest(" + terms + "::text[]) AS term WHERE " +
            "document.doc @@ plainto_tsquery('portuguese', term) OR " + exactTerm(title) + " OR " + exactTerm(content) + ")",
        prefixTerms: "(SELECT COUNT(*) FROM unnest(" + terms + "::text[]) AS term WHERE char_length(term) >= 4 AND (" +
            title + " ILIKE '%' || LEFT(term, GREATEST(3, char_length(term)-1)) || '%' OR " +
            content + " ILIKE '%' || LEFT(term, GREATEST(3, char_length(term)-1)) || '%'))",
    };
}


type KnowledgeMessage = { direction: "inbound" | "outbound"; body: string };
function normalizeUiGuidanceText(value: string): string {
    return value
        .toLowerCase()
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "");
}

export function buildAutomaticKnowledgeQuery(history: readonly KnowledgeMessage[]): string {
    return [...history]
        .reverse()
        .find((message) => message.direction === "inbound")
        ?.body.trim().slice(0, 500) || "";
}

export function buildContextualKnowledgeQuery(history: readonly KnowledgeMessage[]): string {
    const inbound = history.filter((message) => message.direction === "inbound");
    const latest = inbound.at(-1)?.body.trim() || "";
    const normalized = normalizeUiGuidanceText(latest);
    const isDeviceAnswer = /^(?:(?:estou|to) )?(?:(?:no|na|pelo|pela|usando(?: o| a)?) )?(?:celular|telefone|smartphone|iphone|android|pc|computador|notebook|desktop)[.!]?$/.test(normalized);
    const isFollowUp =
        isDeviceAnswer ||
        (normalized.split(/\s+/).length <= 3 &&
            /\b(como|onde|isso|essa|esse|depois|agora|e|sim|nao)\b/.test(normalized)) ||
        (latest.length <= 180 &&
            (/\b(isso|essa|esse|dessa|desse|assim|ai|la|ja|tambem|novamente|anterior|continua|mesmo|mas|porem|entao|ainda)\b/.test(normalized) ||
                /^como (?:falei|disse)\b|^so que\b/.test(normalized)));
    if (!isFollowUp) return "";

    // Keep the latest message as the primary search. For follow-ups, recover
    // the customer's preceding goal so short objections still find useful guidance.
    const previous = inbound.slice(-4, -1)
        .filter((message) =>
            message.body.trim().length >= (isDeviceAnswer ? 3 : 15) &&
            !/^\[midia enviada\]$/i.test(normalizeUiGuidanceText(message.body))
        )
        .map((message) => message.body.trim().slice(0, 180))
        .join(" ");
    return previous ? (previous + " " + latest.slice(0, 150)).trim().slice(0, 700) : "";
}

