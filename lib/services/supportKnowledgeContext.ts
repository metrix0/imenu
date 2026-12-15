import { buildAutomaticKnowledgeQuery, buildContextualKnowledgeQuery } from "@/lib/services/whatsappKnowledgeSearch";
import { searchSupportKnowledge } from "@/lib/services/supportMcp";

type KnowledgeMessage = { direction: "inbound" | "outbound"; body: string };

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
