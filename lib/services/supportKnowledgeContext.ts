import { buildAutomaticKnowledgeQuery, buildContextualKnowledgeQuery, normalizeSupportText } from "@/lib/services/whatsappKnowledgeSearch";
import { searchSupportKnowledge } from "@/lib/services/supportMcp";

type KnowledgeMessage = { direction: "inbound" | "outbound"; body: string };

const traditionalBot = "Robô WhatsApp tradicional link cardápio";

// Short follow-ups can refer to a topic named by the assistant. Keep that
// context local to the very next turn, without assuming what a bare link is for.
function supportFollowUp(history: readonly KnowledgeMessage[]) {
    const latest = history.findLastIndex(message => message.direction === "inbound");
    if (latest < 1) return "";
    const previous = normalizeSupportText(history[latest - 1].body);
    const question = normalizeSupportText(history[latest].body).replace(/^e /, "");
    if (/\b(robo|bot|menu de opcoes)\b/.test(previous) &&
        /^(?:quero (?:que (?:mande|envie) )?)?(?:so|apenas|somente) (?:o )?link(?: do cardapio)?$/.test(question)) return traditionalBot;
    if (/\bpix on ?line\b/.test(previous) && !/\b(plus|repasses?|receb\w*|taxa de entrega|pedido minimo)\b/.test(previous) &&
        /^(?:quanto(?: custa)?|qual a taxa|voces cobram)$/.test(question)) return "Taxa do Pix Online";
    if (!/\b(plus|imenuplus|plano pago|versao paga|robo whatsapp com ia|do plano|sobre o plano)\b/.test(previous) ||
        /\b(pix on ?line|taxa de entrega|pedido minimo|plano (?:da vivo|de celular))\b/.test(previous)) return "";
    if (/^(?:(?:qual )?(?:e )?(?:o |a )?(?:preco|valor|mensalidade)|quanto(?: custa| fica| e| sai| pago)?)(?: por mes| mensal| dele| disso| d?a assinatura)?$/.test(question)) {
        return "iMenu Plus preço mensal";
    }
    if (/^(?:(?:eu )?pago por isso|(?:isso )?e (?:pago|gratis|gratuito)|(?:o )?que (?:inclui|vem|esta incluso)|tem o que|quais (?:os )?beneficios)$/.test(question)) {
        return "iMenu Plus benefícios";
    }
    return "";
}

// Search the official topic even when the customer uses a spelling variant or
// refers to physical printers as "vias". Keep the user's original text for other tools.
function supportTopic(question: string, standalone: boolean) {
    const text = normalizeSupportText(question);
    if (/\bpix on ?line\b/.test(text) && /\b(cobr\w*|taxas?|descont\w*|cust\w*|porcentagem|tarifa\w*|gratis|gratuito|ficam com quanto)\b/.test(text)) return "Taxa do Pix Online";
    if (/\b(impressoras?|imprimir|impressao)\b/.test(text) && /\b(2|duas|segunda|ambas|vias|diferentes)\b/.test(text)) return "iMenu Impressora imprimir duas vias";
    if (/\b(pedidos?|comandas?)\b/.test(text) && /\b(acompanh\w*|rastre\w*|andamento)\b/.test(text)) return "Acompanhamento do pedido";
    if (/\bpedidos?\b/.test(text) && /\bmensage(?:m|ns)\b/.test(text) &&
        /\b(?:saiu? (?:pra|para) (?:a )?entrega|pronto (?:pra|para) (?:a )?retirada)\b/.test(text)) return "Atualizações de pedidos pelo WhatsApp para clientes";
    if (/\b(categorias?|cardapio|bebidas?|marmitas?)\b/.test(text) &&
        /\b(ordem|posicao|posicoes|fixar|topo|embaixo|otimizacao|(?:depois|antes|acima|abaixo) d[ao]s? (?:bebidas?|marmitas?|categorias?))\b/.test(text)) return "Cardápio: atualização e organização";
    if (/\b(robo|bot|whatsapp)\b/.test(text) && /\b(sem ia|sem a ia|deslig\w*|desativ\w*|tradicional)\b/.test(text)) return traditionalBot;
    if (/\b(robo|bot|menu de opcoes)\b/.test(text) && /\b(?:so|somente|apenas)\b.*\blink\b/.test(text) &&
        !/\b(pagamento|pedido|boleto|pix)\b/.test(text)) return traditionalBot;
    if (/\bquero (?:o )?link do (?:meu )?cardapio\b/.test(text)) return "Link e domínio do cardápio";
    // With no prior context, retrieve both ordinary link sharing and the bot option.
    if (standalone && /^quero que (?:mande|envie) (?:so|somente|apenas) (?:o )?link$/.test(text)) return "Link e domínio do cardápio Robô";
    return question;
}

// Both assistants use the same latest-question and contextual follow-up retrieval.
export async function retrieveSupportKnowledge(history: readonly KnowledgeMessage[]) {
    const automaticKnowledgeQuery = buildAutomaticKnowledgeQuery(history);
    const followUp = supportFollowUp(history);
    if (followUp) return {
        automaticKnowledgeQuery,
        contextualKnowledgeQuery: followUp,
        automaticKnowledge: await searchSupportKnowledge(followUp, 5),
    };
    const contextualKnowledgeQuery = buildContextualKnowledgeQuery(history);
    const primaryKnowledge = automaticKnowledgeQuery
        ? await searchSupportKnowledge(supportTopic(automaticKnowledgeQuery, history.length === 1), 5, automaticKnowledgeQuery)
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
