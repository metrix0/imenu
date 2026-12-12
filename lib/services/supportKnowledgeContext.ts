import { searchSupportKnowledge } from "@/lib/services/supportMcp";

type KnowledgeMessage = { direction: "inbound" | "outbound"; body: string };

function normalizeUiGuidanceText(value: string): string {
    return value
        .toLowerCase()
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "");
}

function buildAutomaticKnowledgeQuery(history: readonly KnowledgeMessage[]): string {
    return [...history]
        .reverse()
        .find((message) => message.direction === "inbound")
        ?.body.trim().slice(0, 500) || "";
}

function buildContextualKnowledgeQuery(history: readonly KnowledgeMessage[]): string {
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

// Both assistants use the same latest-question and contextual follow-up retrieval.
export async function retrieveSupportKnowledge(history: readonly KnowledgeMessage[]) {
    const automaticKnowledgeQuery = buildAutomaticKnowledgeQuery(history);
    const contextualKnowledgeQuery = buildContextualKnowledgeQuery(history);
    const primaryKnowledge = automaticKnowledgeQuery
        ? await searchSupportKnowledge(automaticKnowledgeQuery, 5)
        : [];
    const contextualKnowledge = contextualKnowledgeQuery
        ? await searchSupportKnowledge(contextualKnowledgeQuery, 3)
        : [];
    const automaticKnowledge = [
        ...primaryKnowledge.slice(0, contextualKnowledgeQuery ? 3 : 5),
        ...contextualKnowledge.filter(
            (item) => !primaryKnowledge.some((primary) => primary.id === item.id)
        ),
        ...(contextualKnowledgeQuery ? primaryKnowledge.slice(3) : []),
    ].slice(0, 5);

    return { automaticKnowledgeQuery, contextualKnowledgeQuery, automaticKnowledge };
}

export function formatSupportKnowledge(
    knowledge: Awaited<ReturnType<typeof retrieveSupportKnowledge>>["automaticKnowledge"],
    searchTool: "search_knowledge" | "search_imenu_knowledge",
    contentLimit?: number,
): string {
    if (!knowledge.length) return "";
    return "\n\nConhecimento oficial do iMenu recuperado automaticamente para esta resposta:\n" +
        knowledge.map(item => "- " + item.title + ": " + (contentLimit ? item.content.slice(0, contentLimit) : item.content)).join("\n") +
        "\n- Quando esse conhecimento for relevante para a pergunta atual, trate-o como fonte oficial e não o contradiga com suposições ou respostas anteriores. Se faltar informação, use " + searchTool + ".";
}
