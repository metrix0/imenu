import { normalizeSupportText } from "./whatsappKnowledgeSearch";
import { structuredAddress } from "./checkoutCustomer";
import { CHECKOUT_PAYMENT_METHODS } from "@/lib/payments/deliveryMethods";
import { rankAutomaticUpsells, type AutomaticUpsellRecommendations } from "@/lib/upsell/recommendations";
import { formatPrice, promotionPrice } from "@/lib/utils/formatPrice";
import { randomUUID } from "node:crypto";
import type { Tool } from "openai/resources/responses/responses";
import { POST as createOrder } from "@/app/api/orders/route";
import { fetchAddressByCEP } from "@/lib/api/geocodingBase";
import { lookupCnefePostalAddress } from "@/lib/delivery/cnefe";
import { query, withTransaction } from "@/lib/database/sql";
import { getCheckoutFulfillment } from "@/lib/delivery/restaurantLocation";
import { parsePizzaSettings, isPizzaItem, PizzaPricingError, pizzaStockItemIds } from "@/lib/pizza/pricing";
import { PromotionPricingError } from "@/lib/promotions/orderPricing";
import { isUuid } from "@/lib/promotions/automatic";
import { retryWhatsAppInternalStep, WhatsAppInternalStepError } from "./whatsappAiRuntime";
import {
    bindWhatsAppOrder, readWhatsAppOrderDraft, saveWhatsAppOrderDraft, WhatsAppOrderError, WHATSAPP_DRAFT_TTL,
    type DraftAddress, type DraftLine, type WhatsAppOrderChat, type WhatsAppOrderDraft,
} from "./whatsappOrderDraft";
import {
    loadWhatsAppCheckoutRestaurant, loadWhatsAppOrderItems, priceWhatsAppLine, quoteWhatsAppOrder,
    completeNeighborhoodLocality, usableOrderName, validateWhatsAppDeliveryAddress, whatsappPaymentOptions,
} from "./whatsappOrderPricing";

const MAX_LINES = 12;
const lineSchema = { type: ["string", "null"], description: "ID da linha existente, ou null para adicionar uma linha." };
const nullable = { type: ["string", "null"] };
const paymentSchema = {
    ...nullable, enum: [...CHECKOUT_PAYMENT_METHODS, null],
    description: "Forma escolhida expressamente nesta mensagem ou null. Mesmo na retirada, use debito-entrega para débito e credito-entrega para crédito. Perguntar se aceita não é escolher.",
};
const number = { type: "integer", minimum: 1, maximum: 99 };

function tool(name: string, description: string, properties: Record<string, unknown> = {}): Tool {
    return {
        type: "function", name, description, strict: true,
        parameters: { type: "object", properties, required: Object.keys(properties), additionalProperties: false },
    };
}

const ADDRESS_KEYS = ["cep", "rua", "numero", "bairro", "cidade", "estado", "complemento", "referencia"] as const;
export const WHATSAPP_ORDER_TOOLS = [
    tool("order_options", "Carrega complementos obrigatórios, preços, opções e quantidade de sabores de um produto.", { item_id: { type: "string" } }),
    tool("order_set_item", "Adiciona ou substitui uma linha da sacola. Para options, copie o id curto de order_options do primeiro produto ou mantenha o id já registrado na linha.", {
        line_id: lineSchema, item_ids: { type: "array", items: { type: "string" }, minItems: 1, maxItems: 8 },
        quantity: number,
        options: {
            type: "array", maxItems: 30, items: {
                type: "object", properties: { id: { type: "string" }, quantity: number },
                required: ["id", "quantity"], additionalProperties: false,
            },
        },
        observation: { type: "string" },
    }),
    tool("order_set_pending_items", "Guarda os produtos solicitados ainda não registrados e as escolhas pendentes. Retire um item desta lista apenas após registro confirmado ou desistência explícita.", {
        pending: { type: "array", maxItems: 12, items: { type: "object", properties: {
            request: { type: "string" }, missing: { type: "string" },
        }, required: ["request", "missing"], additionalProperties: false } },
    }),
    tool("order_previous_address", "Consulta o endereço anterior do próprio cliente no banco deste restaurante. Ofereça o endereço para confirmação antes de usar; só consulte durante um pedido para entrega."),
    tool("order_remove_item", "Remove uma linha da sacola solicitada pelo cliente.", { line_id: { type: "string" } }),
    tool("order_discard_cart", "Use quando o cliente desistir expressamente do pedido inteiro ou pedir para descartar toda a sacola. Uma sacola ativa será encaminhada ao atendimento humano."),
    tool("order_checkout_options", "Mostra formas de pagamento e opções de entrega ou retirada habilitadas."),
    tool("order_set_details", "Registra somente os dados expressamente informados ou escolhidos. Use null nos campos que não foram alterados.", {
        name: nullable,
        destination: { type: ["string", "null"], enum: ["entrega", "retirada", null] },
        schedule: { ...nullable, description: "'agora' ou data e hora ISO com fuso -03:00." },
        payment: paymentSchema,
        ...Object.fromEntries(ADDRESS_KEYS.map(key => [key, nullable])),
    }),
    tool("order_validate_address", "Valida internamente o endereço de entrega registrado e retorna a taxa. Use quando a etapa de endereço estiver completa, antes de avançar para pagamento. Se forem apresentadas áreas cadastradas alternativas, pergunte qual se aplica e informe a área confirmada pelo cliente.", {
        delivery_zone: { ...nullable, description: "Nome exato da área cadastrada confirmada pelo cliente, ou null quando não houver escolha de faixa." },
    }),
    tool("order_review", "Aplica a escolha de pagamento, mostra o resumo oficial e pode oferecer um único extra. Encerra o turno. Aplique as demais alterações antes. Para dúvidas sobre a oferta, responda sem chamar esta ferramenta.", {
        payment: paymentSchema,
        skip_upsell: { type: "boolean", description: "Padrão false. Use true somente se o cliente pediu apenas o resumo, dispensou sugestões ou indicou limite de gastos. Escolher um produto sem borda ou sem outro complemento não dispensa sugestões." },
    }),
    tool("order_receipt", "Reenvia o comprovante do pedido deste chat, com Pix copia e cola se ainda estiver pendente."),
];

export type WhatsAppOrderContext = WhatsAppOrderChat & { phone: string; menuLink: string };
type ToolResult = { output: unknown } | { reply: string } | { handoff: true };

const ORDER_INSTRUCTIONS = [
    "Uma sacola nova é independente de pedidos anteriores. Nunca peça para confirmar de novo que é um pedido novo se o cliente já disse isso ou aceitou a última pergunta. Registre os produtos sem repetir escolhas claras.",
    "É possível registrar só uma forma de pagamento por pedido. Se quiser dividir, ofereça dois pedidos separados ou atendimento humano. Não afirme ter registrado nada antes do sucesso da ferramenta e confira a sacola retornada.",
    "Ao aceitar o horário sugerido, grave a data e a hora em order_set_details imediatamente. Aproveite o nome do contato se for utilizável, senão pergunte. Não use Cliente ou símbolos como nome. Endereço validado significa apenas que atendemos o local. Em caso de dúvida na transcrição, confirme o bairro.",
    "Se o cliente já escolheu o pagamento, aplique em order_review quando possível. Se faltar algo, peça apenas o que falta. Nunca encerre dizendo que vai seguir, enviar, imprimir ou confirmar. O sistema entrega o resumo e registra o pedido.",
    "Você pode montar a sacola e guiar o cliente até a confirmação neste chat. Para ver o cardápio visual, use menu_link.",
    "Se o cliente quer pedir e ainda não citou produtos, pergunte o que deseja. Para pedir, encontre IDs com search_menu e descubra complementos com order_options. Pergunte por produto, quantidade, sabores e complementos obrigatórios se houver dúvida. Nunca escolha substituições ou adicionais por conta própria.",
    "Reaproveite resultados de busca e opções deste turno. Se o nome ou sabor informado corresponde a um único produto, não peça reconfirmação pela descrição dos ingredientes. Registre juntos os dados já informados em order_set_details.",
    "Para pizza meio a meio, consulte order_options de cada sabor. Se same_category_only for true, só combine category_id iguais. Se forem diferentes, explique que só combinamos sabores da mesma categoria e pergunte qual sabor manter. Para combinações permitidas, use uma linha com os dois IDs e os complementos do primeiro sabor.",
    "Registre itens completos diretamente com order_set_item. Antes de responder, use order_set_pending_items para guardar todos os produtos ainda não registrados e limpar pendências resolvidas. Não avance para fechamento enquanto houver escolha de produto pendente. Nunca afirme que adicionou ou anotou na sacola sem sucesso de order_set_item. A sacola atual é a fonte de verdade; evite duplicar itens já registrados.",
    "Registre nome, tipo de atendimento e horário. Para entrega, complete a etapa do endereço antes de pedir a forma de pagamento. Consulte order_checkout_options para saber se o CEP é obrigatório e quais modalidades estão disponíveis. Use o CEP informado pelo cliente para preencher o endereço.",
    "Quando o cliente escolher entrega, consulte order_previous_address se ainda não houver endereço. Ofereça usar o endereço anterior e peça confirmação; só registre com order_set_details após o cliente confirmar. Não reutilize automaticamente. Registre os dados conforme chegam, peça somente o que falta e, quando o endereço estiver completo, chame order_validate_address. Só avance ao pagamento quando o sistema confirmar endereco_validado. Quando a validação for bem-sucedida, avance diretamente para a próxima informação necessária, por exemplo, 'Qual forma de pagamento você prefere?'. Mantenha o resultado da validação interno, salvo se o cliente perguntar a respeito. Se o cliente já informou o pagamento, registre-o após validar, sem perguntar novamente.",
    "Se a validação apresentar áreas do mesmo bairro com taxas diferentes, pergunte qual faixa ou avenida corresponde ao endereço. Use a resposta do cliente para selecionar uma área cadastrada com order_validate_address. Não invente nem escolha a taxa por conta própria. Se faltar informação ou o cliente não conseguir resolver, ofereça atendente.",
    "Se o cliente desistir claramente do pedido em andamento, use order_discard_cart imediatamente para encaminhar ao atendente. Não confunda remover um produto, trocar uma opção ou recusar uma promoção com desistir de todo o pedido.",
    "As ferramentas validam preços, estoque, complementos, mínimo, endereço, taxa, horário e pagamento. Quando a sacola estiver completa e as dúvidas resolvidas, chame order_review. Somente o botão de confirmação ou a mensagem CONFIRMAR do cliente autoriza o envio pelo sistema. Nunca peça código. Nunca afirme que criou um pedido sem resultado do sistema.",
    "Se só falta escolher ou trocar o pagamento, passe a escolha diretamente a order_review. Nunca mantenha a forma anterior após uma troca recusada. Para dúvidas de pagamento na retirada, consulte order_checkout_options. Nunca prometa um resumo futuro.",
    "Se a pessoa pergunta se já incluiu algo, responda diretamente com os nomes e quantidades da sacola atual, sem chamar order_status nem gerar outro resumo. A sacola aguardando confirmação ainda não foi enviada.",
    "Apenas order_review oferece extras. Com uma oferta pendente (upsell), responda à dúvida do cliente e aguarde, inclusive se ele também recusar. Para informar o preço do extra, use upsell.priceCents em centavos. Só inclua o extra via order_set_item após aceitação explícita. Se o cliente recusar sem outras perguntas ou quiser seguir, chame order_review sem incluir o extra.",
    "Mesmo que a pessoa diga sim, aceitar ou confirmar, não presuma que o pedido foi enviado. Mostre um resumo oficial se ainda não foi enviado. Se há resumo válido, oriente a tocar em Confirmar pedido ou escrever CONFIRMAR.",
    "Em caso de dúvida sobre Pix, chame order_receipt para o último pedido deste chat ou order_status para o acompanhamento. Nunca confirme pagamento com base em foto ou texto do cliente.",
].join("\n");

export type WhatsAppDemoOrder = { draft: WhatsAppOrderDraft | null };

type Upsell = NonNullable<WhatsAppOrderDraft["upsell"]>;

function offerText(offer: Upsell) {
    return `Quer adicionar 1× ${offer.name} por ${formatPrice(offer.priceCents)} ao pedido?`;
}

export async function loadWhatsAppOrderTools(context: WhatsAppOrderContext, demo?: WhatsAppDemoOrder) {
    let state = demo ? { revision: demo.draft?.revision ?? null, draft: demo.draft } : await readWhatsAppOrderDraft(context);
    const activeDraft = () => state.draft?.receipt ? null : state.draft;
    // The model can splice similar UUIDs. Short references live only for this turn,
    // and always resolve to the original catalog ID, never a menu position.
    const optionRefs = new Map<string, Map<string, string>>();
    let nextOptionRef = 1;
    function optionRef(itemId: string, id: string) {
        const refs = optionRefs.get(itemId) ?? new Map<string, string>();
        const ref = "op" + nextOptionRef++;
        refs.set(ref, id);
        refs.set(id, id); // Existing cart lines still expose canonical IDs.
        optionRefs.set(itemId, refs);
        return ref;
    }
    function resolvedRequest(request: string, missing: string, items: DraftLine[]) {
        // Preserve outstanding size, flavor, quantity and option choices.
        if (missing && !/^(?:confirmar|confirmacao|manter|registrar|adicionar|incluir|novo pedido|se deseja manter)\b/.test(normalizeSupportText(missing))) return false;
        if (/\b(?:sabor|tamanho|quantidade|opcao|adicional|complemento|borda)\b/.test(normalizeSupportText(missing))) return false;
        const product = normalizeSupportText(request).replace(/^\s*(?:1\s*x?|um|uma)\s+/, "").trim();
        return items.some(item => item.displayName && normalizeSupportText(item.displayName).trim() === product);
    }

    async function update(draft: Omit<WhatsAppOrderDraft, "revision" | "expiresAt"> | null) {
        if (draft?.pendingItems?.length) {
            const { items } = draft;
            draft = { ...draft, pendingItems: draft.pendingItems.filter(item => !resolvedRequest(item.request, item.missing, items)) };
        }
        // Editing a cart closes any outstanding offer without making it eligible again.
        if (draft?.upsell && activeDraft()?.upsell) draft = { ...draft, upsell: null };
        const saved = demo
            ? draft && { ...draft, revision: randomUUID(), expiresAt: Date.now() + WHATSAPP_DRAFT_TTL }
            : await saveWhatsAppOrderDraft(context, state.revision, draft);
        if (demo) demo.draft = saved;
        state = { revision: saved?.revision ?? null, draft: saved };
    }

    const draftForModel = () => {
        const draft = activeDraft();
        if (!draft) return null;
        const { revision, expiresAt, quote, deliveryValidation, ...data } = draft;
        return { ...data, endereco_validado: Boolean(deliveryValidation), entrega_validada: deliveryValidation, aguardando_confirmacao: Boolean(quote) };
    };

    const catalog = (ids: string[]) => withTransaction(client => loadWhatsAppOrderItems(client, context.restaurantId, ids));
    const restaurant = () => withTransaction(client => loadWhatsAppCheckoutRestaurant(client, context.restaurantId));

    async function currentQuote(draft: WhatsAppOrderDraft) {
        const store = await restaurant();
        const point = draft.destination === "entrega"
            ? (await validateWhatsAppDeliveryAddress(store, draft)).point
            : null;
        const quote = await withTransaction(client => quoteWhatsAppOrder(client, store, draft, point));
        return { quote, point };
    }

    async function selectUpsell(draft: WhatsAppOrderDraft, cartIds: string[]) {
        const { rows: [config] } = await query<{
            automatic: AutomaticUpsellRecommendations | null; manual: string[]; categories: string[];
        }>(
            `SELECT (SELECT recommendations FROM automatic_upsell
                     WHERE restaurant_id=$1 AND enabled AND public.automatic_upsell_has_plus(restaurant_id)) AS automatic,
                    ARRAY(SELECT item_id FROM upsell WHERE restaurant_id=$1 ORDER BY position,id) AS manual,
                    ARRAY(SELECT DISTINCT category_id FROM items WHERE restaurant_id=$1 AND id=ANY($2::uuid[])) AS categories`,
            [context.restaurantId, cartIds],
        );
        if (!config) return null;
        const { automatic, manual, categories } = config;
        const targets = [
            ...(automatic?.items ?? []).filter(pair => cartIds.includes(pair.source)),
            ...(automatic?.categories ?? []).filter(pair => categories.includes(pair.source)),
            ...(automatic?.popular ?? []),
        ].map(pair => pair.target);
        const ids = [...new Set([...targets, ...manual])].filter(id => isUuid(id) && !cartIds.includes(id));
        if (!ids.length) return null;
        const products = await catalog(ids);
        const at = draft.schedule ? new Date(draft.schedule) : new Date();
        const available = new Map<string, Upsell>();
        for (const product of products.values()) {
            if (product.stock_enabled && Number(product.stock_quantity) < 1) continue;
            try {
                const line = priceWhatsAppLine({
                    id: product.id, itemIds: [product.id], quantity: 1, options: [], observation: "",
                }, products, null, at);
                const priceCents = promotionPrice(line) ?? line.total_cents;
                if (priceCents > 0) available.set(product.id, { itemId: product.id, name: line.name, priceCents });
            } catch (error) {
                // Skip unavailable products and those requiring additional choices.
                if (!(error instanceof WhatsAppOrderError || error instanceof PizzaPricingError)) throw error;
            }
        }
        const [best] = rankAutomaticUpsells(automatic, cartIds, categories, new Set(available.keys()), 1);
        const selected = best ?? manual.find(id => available.has(id));
        return selected ? available.get(selected) : null;
    }

    async function review(draft: WhatsAppOrderDraft, current?: Awaited<ReturnType<typeof currentQuote>>, skipUpsell = false) {
        if (draft.pendingItems?.length) throw new WhatsAppOrderError("Ainda há produtos ou escolhas pendentes na sacola. Confirme esses itens antes de finalizar.");
        const { quote } = current ?? await currentQuote(draft);
        if (!skipUpsell && !draft.quote && draft.upsell === undefined && draft.items.length < MAX_LINES) {
            const offer = await selectUpsell(draft, quote.body.items.flatMap(pizzaStockItemIds)).catch(() => {
                console.warn("[WHATSAPP_ORDER] upsell unavailable", { restaurantId: context.restaurantId });
                return null;
            });
            if (offer) {
                await update({ ...draft, upsell: offer });
                return offerText(offer);
            }
        }
        const code = randomUUID();
        await update({ ...draft, upsell: null, quote: { code, hash: quote.hash } });
        return `${quote.summary}\n\nPara enviar o pedido, responda *CONFIRMAR*.`;
    }

    async function answerUpsell(text: string, previousReply?: string) {
        const draft = activeDraft();
        const offer = draft?.upsell;
        if (!draft || !offer || previousReply !== offerText(offer)) return null;
        const response = text.trim().toLowerCase().replace(/[.!]+$/, "");
        const accepted = /^(sim|quero|pode adicionar|pode incluir|pode colocar)$/.test(response);
        if (!accepted && !/^n[aã]o(,? obrigad[oa])?$/.test(response)) return null;
        const next = { ...draft, upsell: null };
        try {
            if (!accepted) return await review(next);
            const line: DraftLine = {
                id: randomUUID(), itemIds: [offer.itemId], quantity: 1, options: [], observation: "", displayName: offer.name,
            };
            const updated = { ...next, items: [...draft.items, line] };
            const current = await currentQuote(updated).catch(error => {
                if (error instanceof WhatsAppOrderError || error instanceof PizzaPricingError || error instanceof PromotionPricingError) return null;
                throw error;
            });
            if (!current) return "Não consegui incluir o extra.\n\n" + await review(next);
            const added = current.quote.body.items.find(item => item.id === line.id);
            if (!added || added.name !== offer.name || (promotionPrice(added) ?? added.total_cents) !== offer.priceCents) {
                return "A oferta mudou. Mantive o pedido original.\n\n" + await review(next);
            }
            return await review(updated, current);
        } catch (error) {
            if (error instanceof WhatsAppOrderError || error instanceof PizzaPricingError || error instanceof PromotionPricingError) {
                return error.message;
            }
            throw error;
        }
    }

    async function receipt(orderId: string) {
        if (demo) return "Pedido de teste confirmado. Nenhum pedido real foi enviado.";
        const { rows } = await query<{
            display_id: string | null; status: string; payment_paid_at: string | null; pix_copia_cola: string | null;
        }>(
            `SELECT display_id, status, payment_paid_at, pix_copia_cola
             FROM orders WHERE id=$1 AND restaurant_id=$2 AND public.crm_phone(customer_phone)=$3`,
            [orderId, context.restaurantId, context.phone],
        );
        const order = rows[0];
        if (!order) return "Não encontrei o pedido deste chat.";
        const link = `${context.menuLink.replace(/\/$/, "")}/${orderId}`;
        const title = order.display_id ? `Pedido #${order.display_id}` : "Pedido";
        if (order.status === "canceled") return `${title} cancelado. Você pode montar um novo pedido.\n${link}`;
        if (order.status === "pending_online_payment") {
            const instructions = order.pix_copia_cola
                ? `Pix copia e cola:\n${order.pix_copia_cola}`
                : "O Pix ainda não está disponível. Confira o link para acompanhar.";
            return `${title} aguardando pagamento.\n\n${instructions}\n\n${link}`;
        }
        return `${title} registrado.${order.payment_paid_at ? " Pagamento confirmado." : ""}\nAcompanhe: ${link}`;
    }

    async function confirm(text: string): Promise<string | null> {
        const draft = state.draft;
        const plain = /^confirmar$/i.test(text.trim());
        const action = /^order_(confirm|edit|recover):([a-f0-9-]+)$/i.exec(text.trim().toLowerCase());
        const code = plain ? draft?.quote?.code ?? draft?.receipt?.code : action?.[2] ?? confirmationCode(text);
        if (plain && !code) {
            if (!draft?.items.length) return "Ainda não há um resumo para confirmar. O que você gostaria de pedir?";
            const result = await runTool("order_review", { skip_upsell: true });
            if (result && "reply" in result) return result.reply;
            const output = result && "output" in result ? result.output as { error?: string } : null;
            return output?.error ?? "Vamos revisar a sacola antes de confirmar?";
        }
        if (!code) return null;
        if (action?.[1] === "recover") {
            return draft?.quote?.code === code
                ? "Não consegui ler a resposta da enquete. Para enviar o pedido do resumo, responda *CONFIRMAR*."
                : "Este resumo não está mais disponível. Peça um novo resumo.";
        }
        if (action?.[1] === "edit") {
            if (!draft?.quote || draft.quote.code !== code) return "Este resumo não está mais disponível. Peça um novo resumo.";
            await update({ ...draft, quote: undefined });
            return "O que você gostaria de alterar na sacola?";
        }
        if (draft?.receipt?.code === code) return receipt(draft.receipt.orderId);
        if (!draft?.quote || draft.quote.code !== code) {
            return "Essa confirmação não corresponde ao resumo atual. Peça um novo resumo antes de confirmar.";
        }
        if (plain && !demo && isUuid(code)) {
            // A review may have been prepared but suppressed before delivery.
            const sent = await query(
                "SELECT 1 FROM whatsapp_outbound_messages WHERE restaurant_id=$1 AND chat_id=$2 AND dedupe_key=$3 AND status='sent'",
                [context.restaurantId, context.chatId, "order-review:" + code],
            );
            if (!sent.rows.length) return "Peça um novo resumo antes de confirmar.";
        }
        try {
            const current = await currentQuote(draft);
            if (current.quote.hash !== draft.quote.hash) {
                return "O pedido mudou desde o último resumo. Confira os valores atualizados.\n\n" + await review(draft, current);
            }
            if (demo) {
                await update({ items: [], receipt: { code, orderId: "demo" } });
                return receipt("demo");
            }
            const confirmation = { ...context, draft: { ...draft, quote: draft.quote }, point: current.point };
            const request = new Request(new URL("/api/orders", context.menuLink), {
                method: "POST", body: JSON.stringify({ ...current.quote.body, customer_phone: context.phone }),
            });
            const result = await createOrder(bindWhatsAppOrder(request, confirmation));
            const data = await result.json();
            const latest = (await readWhatsAppOrderDraft(context)).draft;
            if (latest?.receipt?.code === code) return receipt(latest.receipt.orderId);
            if (result.ok && (data.order_id || data.id)) return receipt(data.order_id || data.id);
            if (result.status >= 500) return "Não consegui verificar o envio. Peça para acompanhar o pedido antes de tentar novamente.";
            return data.error || "Não foi possível enviar o pedido. Peça um novo resumo.";
        } catch (error) {
            if (error instanceof WhatsAppOrderError || error instanceof PizzaPricingError || error instanceof PromotionPricingError) {
                return error.message;
            }
            console.warn("[WHATSAPP_ORDER] confirmation_failed", { restaurantId: context.restaurantId });
            return "Não consegui verificar o envio. Peça para acompanhar o pedido antes de tentar novamente.";
        }
    }

    async function execute(name: string, args: Record<string, unknown>): Promise<ToolResult | null> {
        const draft = activeDraft();
        try {
            switch (name) {
                case "order_options": {
                    if (!isUuid(args.item_id)) throw new WhatsAppOrderError("Selecione um produto encontrado no cardápio.");
                    const [store, products] = await Promise.all([restaurant(), catalog([args.item_id])]);
                    const item = products.get(args.item_id);
                    if (!item?.is_available) throw new WhatsAppOrderError("Produto indisponível.");
                    const settings = parsePizzaSettings(store.pizza_settings);
                    const pizza = isPizzaItem(item, settings);
                    return { output: {
                        item: item.name, price_cents: item.price_cents,
                        max_flavors: pizza ? settings.max_flavors : 1,
                        ...(pizza ? { category_id: item.category_id, same_category_only: settings.same_category_only } : {}),
                        groups: item.subcategories.map(group => ({
                            name: group.name, min: group.min_select,
                            max: group.max_select === 0 && !group.allow_multiple_units ? 1 : group.max_select,
                            max_per_option: group.allow_multiple_units ? group.max_per_option : 1,
                            options: group.subitems.map(option => ({ id: optionRef(item.id, option.id), name: option.name, price_cents: option.price_cents })),
                        })),
                    } };
                }
                case "order_set_item": {
                    const { item_ids, quantity, options, line_id, observation } = args;
                    const items = draft?.items ?? [];
                    if (!Array.isArray(item_ids) || !item_ids.length || item_ids.length > 8 ||
                        !item_ids.every(isUuid) || new Set(item_ids).size !== item_ids.length ||
                        !validQuantity(quantity) || !Array.isArray(options) || options.length > 30 ||
                        !options.every(option => option && typeof option.id === "string" && validQuantity(option.quantity)) ||
                        (line_id !== null && !items.some(item => item.id === line_id))) {
                        throw new WhatsAppOrderError("Confira o produto, a quantidade e os complementos selecionados.");
                    }
                    if (!line_id && items.length >= MAX_LINES) throw new WhatsAppOrderError("A sacola atingiu o limite de produtos para pedidos pelo WhatsApp.");
                    const refs = optionRefs.get(item_ids[0]);
                    const selected = options.map(({ id, quantity }) => {
                        const optionId = refs ? refs.get(id) : id;
                        if (!isUuid(optionId)) {
                            throw new WhatsAppOrderError("Referência inválida. Confira o id em order_options e tente novamente sem anunciar indisponibilidade.");
                        }
                        return { id: optionId, quantity };
                    });
                    const line: DraftLine = {
                        id: typeof line_id === "string" ? line_id : randomUUID(),
                        itemIds: item_ids, quantity, options: selected,
                        observation: cleanText(observation, 160),
                    };
                    const [store, products] = await Promise.all([restaurant(), catalog(item_ids)]);
                    const priced = priceWhatsAppLine(line, products, store.pizza_settings, draft?.schedule ? new Date(draft.schedule) : new Date());
                    // Retain readable cart context across turns; pricing always uses current catalog IDs.
                    line.displayName = priced.name;
                    line.optionNames = (priced.selectedSubitems ?? []).map(option => option.subitemName);
                    await update({ ...draft, items: line_id ? items.map(item => item.id === line_id ? line : item) : [...items, line], quote: undefined });
                    return { output: { draft: draftForModel(), line: priced } };
                }
                case "order_set_pending_items": {
                    if (!Array.isArray(args.pending) || args.pending.length > MAX_LINES) throw new WhatsAppOrderError("Confira os produtos pendentes.");
                    const pendingItems = args.pending.map(item => ({
                        request: cleanText(item?.request, 240), missing: cleanText(item?.missing, 240),
                    })).filter(item => item.request);
                    if (pendingItems.length || draft?.pendingItems?.length) {
                        await update({ ...draft, items: draft?.items ?? [], pendingItems, quote: undefined });
                    }
                    return { output: { draft: draftForModel() } };
                }
                case "order_previous_address": {
                    if (demo || !context.phone || draft?.destination !== "entrega") return { output: { address: null } };
                    const { rows: [previous] } = await query<{ address: unknown; last_delivery: string | null }>(
                        `SELECT (SELECT address FROM customers WHERE restaurant_id=$1 AND phone=$2
                                    AND address IS NOT NULL AND address <> '{}'::jsonb ORDER BY updated_at DESC NULLS LAST LIMIT 1) AS address,
                                 (SELECT customer_address FROM orders WHERE restaurant_id=$1 AND public.crm_phone(customer_phone)=$2
                                    AND is_delivery='entrega' AND status='done' AND NULLIF(BTRIM(customer_address),'') IS NOT NULL
                                    ORDER BY created_at DESC LIMIT 1) AS last_delivery`,
                        [context.restaurantId, context.phone],
                    );
                    return { output: { address: structuredAddress(previous?.address), last_delivery: previous?.last_delivery ?? null,
                        instruction: "Confirme com o cliente antes de registrar; nunca presuma que ainda é o endereço atual." } };
                }
                case "order_remove_item": {
                    if (!draft?.items.some(item => item.id === args.line_id)) throw new WhatsAppOrderError("Esse produto não está na sacola.");
                    await update({ ...draft, items: draft.items.filter(item => item.id !== args.line_id), quote: undefined });
                    return { output: { draft: draftForModel() } };
                }
                case "order_discard_cart":
                    if (draft?.items.length || draft?.pendingItems?.length) {
                        // Production clears the abandoned draft atomically with the handoff.
                        if (demo) await update(null);
                        return { handoff: true };
                    }
                    if (draft) await update(null);
                    return { output: { sacola_descartada: true } };
                case "order_checkout_options": {
                    const store = await restaurant();
                    const location = getCheckoutFulfillment(store, false, true);
                    return { output: {
                        entrega: !location.deliveryDisabled && !location.missingDeliveryOrigin,
                        retirada: location.isPickup,
                        pagamentos: whatsappPaymentOptions(store, draft?.destination),
                        agendamento_futuro: store.allow_future_order_scheduling || store.preorder_only,
                        cep_obrigatorio: !(store.delivery_fee_mode === "neighborhood" && store.small_city_mode_enabled),
                    } };
                }
                case "order_set_details": {
                    const next = { ...draft, items: draft?.items ?? [], quote: undefined };
                    const name = cleanText(args.name);
                    if (name) next.name = usableOrderName(name) ? name : undefined;
                    if (args.destination === "entrega" || args.destination === "retirada") {
                        if (next.destination !== args.destination) {
                            next.deliveryZone = undefined;
                            next.deliveryValidation = undefined;
                        }
                        next.destination = args.destination;
                    }
                    if (args.schedule === "agora") next.schedule = null;
                    if (typeof args.schedule === "string" && args.schedule !== "agora") {
                        const date = new Date(args.schedule);
                        if (!Number.isFinite(date.getTime())) throw new WhatsAppOrderError("Informe data e horário válidos.");
                        next.schedule = date.toISOString();
                    }
                    if (ADDRESS_KEYS.some(key => typeof args[key] === "string")) {
                        const cep = cleanText(args.cep).replace(/\D/g, "");
                        const address = { ...next.address } as DraftAddress;
                        if (cep && cep !== address.cep) {
                            if (cep.length !== 8) throw new WhatsAppOrderError("Informe o CEP com 8 dígitos.");
                            const postal = await fetchAddressByCEP(cep, lookupCnefePostalAddress);
                            if (!postal) throw new WhatsAppOrderError("Não encontrei esse CEP. Confira os dígitos.");
                            const citywide = !postal.street?.trim() && !postal.neighborhood?.trim();
                            const sameCity = !address.cidade || address.cidade.localeCompare(postal.city, "pt-BR", { sensitivity: "base" }) === 0;
                            if (citywide && sameCity) {
                                Object.assign(address, { cep, cidade: postal.city, estado: postal.state });
                            } else {
                                Object.assign(address, {
                                    cep, rua: postal.street, bairro: postal.neighborhood, cidade: postal.city, estado: postal.state,
                                    numero: "", complemento: "", referencia: "",
                                });
                            }
                        }
                        for (const key of ADDRESS_KEYS) {
                            if (key !== "cep" && typeof args[key] === "string") address[key] = cleanText(args[key]);
                        }
                        address.estado = (address.estado ?? "").toUpperCase();
                        if (address.bairro && (!address.cidade || !address.estado)) {
                            completeNeighborhoodLocality(await restaurant(), address);
                        }
                        if (ADDRESS_KEYS.some(key => address[key] !== draft?.address?.[key])) {
                            next.deliveryZone = undefined;
                            next.deliveryValidation = undefined;
                        }
                        next.address = address;
                    }
                    const payment = typeof args.payment === "string" ? args.payment : undefined;
                    if (payment !== undefined) {
                        // A rejected change must not leave the old payment or confirmation code usable.
                        next.payment = undefined;
                        const options = whatsappPaymentOptions(await restaurant(), next.destination);
                        if (!options.some(option => option.method === payment)) {
                            if (draft || name || next.destination || next.address || next.schedule !== undefined) await update(next);
                            return { output: { draft: draftForModel(), error: "Escolha uma das formas de pagamento disponíveis.", pagamentos: options } };
                        }
                    }
                    if (payment && next.destination === "entrega" && !next.deliveryValidation) {
                        try {
                            const { fee_cents, time_minutes } = await validateWhatsAppDeliveryAddress(await restaurant(), next);
                            next.deliveryValidation = { fee_cents, time_minutes };
                        } catch (error) {
                            if (!(error instanceof WhatsAppOrderError)) throw error;
                            await update(next);
                            return { output: { draft: draftForModel(), error: error.message } };
                        }
                    }
                    if (payment) next.payment = payment;
                    await update(next);
                    return { output: { draft: draftForModel() } };
                }
                case "order_validate_address": {
                    if (!draft) throw new WhatsAppOrderError("Informe o endereço de entrega.");
                    const next = { ...draft, deliveryZone: cleanText(args.delivery_zone) || draft.deliveryZone, quote: undefined };
                    try {
                        const { fee_cents, time_minutes } = await validateWhatsAppDeliveryAddress(await restaurant(), next);
                        await update({ ...next, deliveryValidation: { fee_cents, time_minutes } });
                        return { output: { draft: draftForModel(), fee_cents, time_minutes } };
                    } catch (error) {
                        if (!(error instanceof WhatsAppOrderError)) throw error;
                        if (draft.deliveryValidation) await update({ ...draft, deliveryValidation: undefined, quote: undefined });
                        return { output: { draft: draftForModel(), error: error.message } };
                    }
                }
                case "order_review":
                    if (!draft) throw new WhatsAppOrderError("Adicione um produto à sacola.");
                    return { reply: await review(draft, undefined, args.skip_upsell === true) };
                case "order_receipt":
                    if (!state.draft?.receipt) throw new WhatsAppOrderError("Não há um pedido recente finalizado por este chat.");
                    return { reply: await receipt(state.draft.receipt.orderId) };
                default: return null;
            }
        } catch (error) {
            if (error instanceof WhatsAppOrderError || error instanceof PizzaPricingError) return { output: { error: error.message } };
            if (error instanceof PromotionPricingError) return { reply: `${error.message}\nConfira a oferta e conclua pelo cardápio: ${context.menuLink}` };
            throw error;
        }
    }

    const executeWithRetry = (name: string, args: Record<string, unknown>) => {
        const initialState = state;
        return retryWhatsAppInternalStep("executar ferramenta do pedido", () => {
            // A successful draft mutation may not be replayed if preparing its result fails.
            if (state !== initialState) throw new WhatsAppInternalStepError("preparar resultado do pedido", new Error("Draft changed"));
            return execute(name, args);
        });
    };
    async function runTool(name: string, args: Record<string, unknown>) {
        const draft = activeDraft();
        if (name === "order_review" && draft && typeof args.payment === "string" && args.payment !== draft.payment) {
            // Keep the payment write and the review in separate retry scopes.
            const result = await executeWithRetry("order_set_details", { payment: args.payment });
            if (activeDraft()?.payment !== args.payment) return result;
        }
        return executeWithRetry(name, args);
    }
    function reply(text: string) {
        const quote = activeDraft()?.quote;
        if (!quote || !text.includes("*Resumo do pedido*")) return { text };
        return { text, reviewId: quote.code };
    }
    return { instructions: ORDER_INSTRUCTIONS, hasReceipt: () => Boolean(state.draft?.receipt), draftForModel, execute: runTool, confirm, answerUpsell, reply };
}

function cleanText(value: unknown, length = 120) {
    return typeof value === "string" ? value.trim().replace(/[\r\n]/g, " ").slice(0, length) : "";
}

function validQuantity(value: unknown): value is number {
    return typeof value === "number" && Number.isInteger(value) && value >= 1 && value <= 99;
}

export function confirmationCode(text: string) {
    return /^confirmar\s+(\d{6})$/i.exec(text.trim())?.[1] ?? null;
}
