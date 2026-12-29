import OpenAI from "openai";
import type { AutomaticPromotion } from "@/lib/promotions/automatic";
import { getWhatsAppAiReply } from "./whatsappAi";
import type { PoolClient } from "pg";
import { query, withTransaction } from "@/lib/database/sql";
import { fetchAddressByCEP, fetchCoordinates } from "@/lib/api/geocodingBase";
import { createMercadoPagoPixCharge } from "@/lib/payments/mercadoPagoPix";
import { loadWhatsAppOrderTools } from "./whatsappOrderTools";
import type { WhatsAppOrderDraft } from "./whatsappOrderDraft";

jest.mock("openai", () => ({ __esModule: true, default: jest.fn() }));
jest.mock("@/lib/addons/access", () => ({ hasIMenuPlusAccess: jest.fn().mockResolvedValue(true) }));
jest.mock("@/lib/services/wahaClient", () => ({
    getWahaRecentTextHistory: jest.fn().mockResolvedValue([]),
    startWahaTyping: jest.fn().mockResolvedValue(undefined),
}));
jest.mock("next/server", () => ({ ...jest.requireActual("next/server"), after: jest.fn() }));
jest.mock("@/lib/push/server", () => ({ notifyOrderReady: jest.fn() }));
jest.mock("@/lib/database/sql", () => ({ query: jest.fn(), withTransaction: jest.fn() }));
jest.mock("@/lib/payments/mercadoPagoPix", () => ({ createMercadoPagoPixCharge: jest.fn() }));
jest.mock("@/lib/api/geocodingBase", () => ({
    ...jest.requireActual("@/lib/api/geocodingBase"),
    fetchAddressByCEP: jest.fn(),
    fetchCoordinates: jest.fn(),
}));

const context = {
    restaurantId: "30000000-0000-4000-8000-000000000001",
    chatId: "11999990000@c.us",
    phone: "11999990000",
    menuLink: "https://example.com/restaurante",
};
const productId = "10000000-0000-4000-8000-000000000001";
const optionId = "20000000-0000-4000-8000-000000000001";
const giftId = "10000000-0000-4000-8000-000000000002";
const orderId = "50000000-0000-4000-8000-000000000001";
const product = {
    id: productId, name: "Hambúrguer", price_cents: 1500, is_available: true,
    stock_enabled: true, stock_quantity: 12,
    subcategories: [{
        id: "tamanho", name: "Tamanho", min_select: 1, max_select: 1,
        subitems: [{ id: optionId, name: "Grande", price_cents: 200, is_available: true }],
    }],
};
const store = {
    id: context.restaurantId, url_slug: "restaurante", pickup_enabled: true, preorder_only: false,
    availability_json: { 1: [{ open: "09:00", close: "21:00" }] },
    is_closed: null, manual_open_until: null, allowed_payment_methods: ["pix", "dinheiro", "debito-entrega"],
    automatic_promotions: [] as AutomaticPromotion[], latitude: -22.56, longitude: -47.4,
    address: { street: "Rua da Loja" }, delivery_fee_json: [{ radius_km: 5, time_minutes: 20, fee_cents: 500 }],
};
let restaurant: typeof store;
let item: typeof product;
let draft: WhatsAppOrderDraft | null;
let orderInsert: unknown[] | null;
let writes: string[];
let paymentCode: string | null;
let enabled: boolean;
let draftColumnAvailable: boolean;
let mode: "bot" | "human";

beforeEach(() => {
    jest.useFakeTimers().setSystemTime(new Date("2026-11-23T15:00:00Z"));
    jest.clearAllMocks();
    jest.spyOn(console, "error").mockImplementation(() => undefined);
    restaurant = { ...store };
    item = { ...product };
    draft = null;
    orderInsert = null;
    paymentCode = null;
    writes = [];
    enabled = true;
    draftColumnAvailable = true;
    mode = "bot";
    (createMercadoPagoPixCharge as jest.Mock).mockResolvedValue({ id: "pix-provider", qrCodeText: "pix-test" });
    (fetchAddressByCEP as jest.Mock).mockResolvedValue({ street: "Rua Um", neighborhood: "Centro", city: "Limeira", state: "SP" });
    (fetchCoordinates as jest.Mock).mockResolvedValue({ latitude: -22.56, longitude: -47.41 });
    (query as jest.Mock).mockImplementation(async (sql: string, args: any[]) => {
        if (sql.includes("SELECT (SELECT address FROM customers")) {
            expect(args).toEqual([context.restaurantId, context.phone]);
            return { rows: [{ address: { rua: "Rua Um", numero: "123", cep: "13480000", bairro: "Centro", cidade: "Limeira", estado: "SP" }, last_delivery: "Rua Um, 123" }] };
        }
        if (sql.includes("chat_count")) return { rows: [{ chat_count: 0, restaurant_count: 0 }] };
        if (sql.includes("SELECT c.order_draft")) {
            return { rows: mode === "bot" ? [{ order_draft: draft, enabled }] : [], rowCount: 1 };
        }
        if (sql.includes("SELECT order_draft")) {
            if (!draftColumnAvailable) throw Object.assign(new Error("column order_draft does not exist"), { code: "42703" });
            return { rows: [{ order_draft: draft }], rowCount: 1 };
        }
        if (sql.includes("UPDATE whatsapp_conversations SET order_draft")) {
            if (args.length === 4 && ((draft?.revision ?? null) !== args[2] || mode !== "bot")) return { rows: [], rowCount: 0 };
            draft = JSON.parse(args.at(-1));
            if (draft?.address) {
                // PostgreSQL JSONB does not preserve address field insertion order.
                draft.address = Object.fromEntries(Object.entries(draft.address).reverse()) as typeof draft.address;
            }
        }
        if (sql.includes("FROM restaurants r WHERE r.id=") || sql.includes("SELECT preorder_only") || sql.includes("SELECT url_slug")) {
            return { rows: [restaurant], rowCount: 1 };
        }
        const gift = { ...item, id: giftId, name: "Suco", price_cents: 650, subcategories: [] };
        if (sql.includes("FROM items i JOIN categories")) {
            return { rows: [item, gift].filter(product => args[1].includes(product.id)) };
        }
        if (sql.includes("LEFT JOIN promotions")) return { rows: [item, gift] };
        if (sql.includes("FROM subitems s JOIN item_subcategories")) {
            return { rows: [{ ...item.subcategories[0].subitems[0], item_id: item.id }] };
        }
        if (/FROM items\s+WHERE id/.test(sql)) {
            const product = args[0] === giftId ? gift : item;
            return { rows: [{ ...product, restaurant_id: context.restaurantId }], rowCount: 1 };
        }
        if (sql.includes("INSERT INTO orders")) {
            orderInsert = args;
            return { rows: [{ id: orderId }], rowCount: 1 };
        }
        if (sql.includes("INSERT INTO order_items")) return { rows: [{ id: "order-item" }], rowCount: 1 };
        if (sql.includes("pix_copia_cola =")) paymentCode = args[2];
        if (sql.includes("SELECT display_id, status, payment_paid_at")) {
            return { rows: [{
                display_id: "31", status: orderInsert?.[1], pix_copia_cola: paymentCode, payment_paid_at: null,
            }], rowCount: 1 };
        }
        if (sql.includes("stock_quantity -")) writes.push("stock");
        return { rows: [], rowCount: 1 };
    });
    (withTransaction as jest.Mock).mockImplementation((callback: (client: Pick<PoolClient, "query">) => Promise<unknown>) =>
        callback({ query: query as unknown as PoolClient["query"] }));
});

afterEach(() => {
    jest.useRealTimers();
    jest.restoreAllMocks();
});

const add = {
    line_id: null, item_ids: [productId], quantity: 2, options: [{ id: optionId, quantity: 1 }], observation: "Sem cebola",
};

async function prepareOffer(automatic = false) {
    const original = (query as jest.Mock).getMockImplementation()!;
    (query as jest.Mock).mockImplementation(async (sql: string, args: unknown[]) => {
        if (!sql.includes("FROM automatic_upsell")) return original(sql, args);
        expect(sql).toContain("enabled AND public.automatic_upsell_has_plus(restaurant_id)");
        expect(args[0]).toBe(context.restaurantId);
        return { rows: [{
            automatic: automatic ? { items: [{ source: productId, target: giftId, orders: 6 }] } : null,
            manual: automatic ? [] : [productId, giftId], categories: [],
        }] };
    });
    const checkout = await loadWhatsAppOrderTools(context);
    await checkout.execute("order_set_item", add);
    await checkout.execute("order_set_details", { name: "Rita", payment: "pix", schedule: "agora", destination: "retirada" });
    return checkout;
}

it.each([true, false])("offers once and recalculates only after acceptance (automatic %s)", async automatic => {
    const checkout = await prepareOffer(automatic);
    const offer = await checkout.execute("order_review", {});
    if (!offer || !("reply" in offer)) throw new Error("Expected an offer");
    expect(offer.reply).toMatch(/Suco por R\$\s*6,50/);
    expect(draft?.items).toHaveLength(1);
    expect(draft?.quote).toBeUndefined();
    const next = await loadWhatsAppOrderTools(context);
    expect(await next.answerUpsell("sim", "Outra pergunta?")).toBeNull();
    expect(await next.answerUpsell("Quanto custa?", offer.reply)).toBeNull();
    expect(await next.answerUpsell("Sim!", offer.reply)).toMatch(/Total: R\$\s*40,50/);
    expect(draft?.items).toHaveLength(2);
    expect(await next.answerUpsell("Sim!", offer.reply)).toBeNull();
    expect(await next.execute("order_review", {})).toMatchObject({ reply: expect.stringContaining("CONFIRMAR") });
    expect(orderInsert).toBeNull();
    expect(createMercadoPagoPixCharge).not.toHaveBeenCalled();
});

it("keeps the original cart after a refusal and never offers twice", async () => {
    const checkout = await prepareOffer();
    const offer = await checkout.execute("order_review", {});
    if (!offer || !("reply" in offer)) throw new Error("Expected an offer");
    expect(await checkout.answerUpsell("Não, obrigado!", offer.reply)).toMatch(/Total: R\$\s*34,00/);
    expect(draft?.items).toHaveLength(1);
    await checkout.execute("order_set_details", { name: "Maria" });
    expect(await checkout.execute("order_review", {})).toMatchObject({ reply: expect.stringContaining("CONFIRMAR") });
});

it.each(["skip", "stock", "duplicate"])("skips ineligible offers: %s", async reason => {
    const checkout = await prepareOffer();
    if (reason === "stock") {
        const original = (query as jest.Mock).getMockImplementation()!;
        (query as jest.Mock).mockImplementation(async (sql: string, args: unknown[]) => {
            const result = await original(sql, args);
            if (sql.includes("FROM items i JOIN categories")) {
                for (const row of result.rows) if (row.id === giftId) row.stock_quantity = 0;
            }
            return result;
        });
    }
    if (reason === "duplicate") await checkout.execute("order_set_item", { ...add, item_ids: [giftId], options: [] });
    expect(await checkout.execute("order_review", { skip_upsell: reason === "skip" }))
        .toMatchObject({ reply: expect.stringContaining("CONFIRMAR") });
});

test("recovers a committed cart update whose database response was lost without adding it twice", async () => {
    const checkout = await loadWhatsAppOrderTools(context);
    const original = (query as jest.Mock).getMockImplementation()!;
    const revisions: string[] = [];
    (query as jest.Mock).mockImplementation(async (sql: string, args: unknown[]) => {
        const result = await original(sql, args);
        if (sql.includes("UPDATE whatsapp_conversations SET order_draft")) {
            revisions.push(JSON.parse(args[3] as string).revision);
            if (revisions.length === 1) throw new Error("connection lost after commit");
        }
        return result;
    });
    expect(await checkout.execute("order_set_item", add)).toMatchObject({ output: { draft: { items: [{ quantity: 2 }] } } });
    expect(draft?.items).toHaveLength(1);
    expect(revisions).toHaveLength(2);
    expect(revisions[0]).toBe(revisions[1]);
});

async function prepare(payment = "pix", destination = "retirada") {
    const checkout = await loadWhatsAppOrderTools(context);
    await checkout.execute("order_set_item", add);
    await checkout.execute("order_set_details", {
        name: "Rita", payment, schedule: "agora", destination,
        ...(destination === "entrega" ? { cep: "13480000", numero: "123" } : {}),
    });
    const result = await checkout.execute("order_review", {});
    if (!result || !("reply" in result)) throw new Error(JSON.stringify(result));
    expect(result.reply).toContain("*CONFIRMAR*");
    const code = "order_confirm:" + draft?.quote?.code;
    return { checkout, code, summary: result.reply };
}

it("keeps Broto and Grande distinct even when options reorder, and persists only catalog IDs", async () => {
    const broto = { id: "562aeb67-4a5e-4353-afe4-35f62cb0ef35", name: "Broto", price_cents: 0, is_available: true };
    const grande = { ...broto, id: "9c6f96b6-3165-4400-a0dd-25ab8ba9c6e4", name: "Grande", price_cents: 1990 };
    item = { ...product, subcategories: [{ ...product.subcategories[0], subitems: [broto, grande] }] };
    const checkout = await loadWhatsAppOrderTools(context);
    const result = await checkout.execute("order_options", { item_id: productId });
    if (!result || !("output" in result)) throw new Error("Expected size choices");
    const [small, large] = (result.output as { groups: { options: { id: string }[] }[] }).groups[0].options;
    expect(small.id).not.toBe(large.id);
    expect(small.id.length).toBeLessThan(12);
    expect(await checkout.execute("order_set_item", { ...add, item_ids: [giftId], options: [{ id: small.id, quantity: 1 }] }))
        .toMatchObject({ output: { error: expect.stringContaining("order_options") } });
    const choose = (id: string) => checkout.execute("order_set_item", { ...add, quantity: 1, options: [{ id, quantity: 1 }] });
    // A model combined the start of Broto's ID with the end of Grande's ID.
    expect(await choose("562aeb67-4a5e-4353-afe4-35ab8ba9c6e4")).toMatchObject({
        output: { error: expect.stringContaining("order_options") },
    });
    expect(draft).toBeNull();
    item.subcategories[0].subitems.reverse();
    expect(await choose(small.id)).toMatchObject({ output: { line: { unit_price_cents: 1500 } } });
    expect(await choose(large.id)).toMatchObject({ output: { line: { unit_price_cents: 3490 } } });
    expect(draft?.items.map(line => line.options[0].id)).toEqual([broto.id, grande.id]);
    const next = await loadWhatsAppOrderTools(context);
    expect(await next.execute("order_set_item", { ...add, options: [{ id: small.id, quantity: 1 }] }))
        .toMatchObject({ output: { error: expect.stringContaining("order_options") } });
    item.subcategories[0].subitems = [grande];
    expect(await choose(small.id)).toMatchObject({ output: { error: expect.stringContaining("não está mais disponível") } });
    expect(draft?.items).toHaveLength(2);
});

it("provides the restaurant's category restriction when checking pizza choices", async () => {
    Object.assign(restaurant, { pizza_settings: { enabled: true, category_ids: ["pizzas"], same_category_only: true } });
    Object.assign(item, { category_id: "pizzas" });
    const checkout = await loadWhatsAppOrderTools(context);
    expect(await checkout.execute("order_options", { item_id: productId })).toMatchObject({
        output: { max_flavors: 2, category_id: "pizzas", same_category_only: true },
    });
});

it("applies a payment correction during review and retires the cash code", async () => {
    const { checkout, code } = await prepare("dinheiro");
    expect(await checkout.execute("order_review", { payment: "debito-entrega", skip_upsell: true }))
        .toMatchObject({ reply: expect.stringContaining("Pagamento: Débito (Na retirada)") });
    expect(draft?.payment).toBe("debito-entrega");
    expect(await checkout.confirm(code)).toContain("não corresponde");
    expect(orderInsert).toBeNull();
});

it("keeps valid details but blocks review and confirmation after an unavailable payment change", async () => {
    const { checkout, code } = await prepare("dinheiro");
    expect(await checkout.execute("order_set_details", { name: "Rita", payment: "credito-entrega" }))
        .toMatchObject({ output: { error: expect.stringContaining("formas de pagamento") } });
    expect(draft?.name).toBe("Rita");
    expect(draft?.payment).toBeUndefined();
    expect(await checkout.execute("order_review", { payment: null })).toMatchObject({ output: { error: expect.any(String) } });
    expect(await checkout.confirm(code)).toContain("não corresponde");
    expect(orderInsert).toBeNull();
});

it("answers a cart contents question without tracking an order or replacing its confirmation code", async () => {
    jest.replaceProperty(process, "env", { ...process.env, OPENAI_API_KEY: "test-key" });
    const { summary } = await prepare("dinheiro");
    const order = { draft };
    const reply = await getWhatsAppAiReply({
        ...context, sessionName: "fixture", messageId: "fixture", body: "Já coloquei hambúrguer?",
        variables: { LINK_DO_CARDAPIO: context.menuLink },
        restaurantHours: { availability_json: store.availability_json, is_closed: null, manual_open_until: null, preorder_only: false },
        demo: { order, history: [{ id: "summary", body: summary, fromMe: true, timestamp: Date.now() / 1000 }] },
    });
    expect(reply).toEqual({ text: expect.stringContaining("2× Hambúrguer · Grande") });
    expect(order.draft).toBe(draft);
    expect(OpenAI).not.toHaveBeenCalled();
});

it("does not take a name from a street address", async () => {
    jest.replaceProperty(process, "env", { ...process.env, OPENAI_API_KEY: "test-key" });
    const create = jest.fn().mockResolvedValueOnce({
        output: [{ type: "function_call", name: "order_set_details", arguments: JSON.stringify({ name: "José Alves", rua: "José Alves" }), call_id: "name" }],
    }).mockResolvedValueOnce({ output: [], output_text: "Em nome de quem fica o pedido?" });
    (OpenAI as unknown as jest.Mock).mockImplementation(() => ({ responses: { create } }));
    await getWhatsAppAiReply({
        ...context, sessionName: "fixture", messageId: "fixture", body: "Rua José Alves, número 1",
        variables: { LINK_DO_CARDAPIO: context.menuLink, NOME_DO_CLIENTE: "Ana" },
        restaurantHours: { availability_json: store.availability_json, is_closed: null, manual_open_until: null, preorder_only: false },
    });
    expect(draft?.address?.rua).toBe("José Alves");
    expect(draft?.name).toBeUndefined();
});

it("allows checkout to finish after more than ten distinct tool rounds", async () => {
    await prepareOffer();
    jest.replaceProperty(process, "env", { ...process.env, OPENAI_API_KEY: "test-key" });
    const create = jest.fn();
    (OpenAI as unknown as jest.Mock).mockImplementation(() => ({ responses: { create } }));
    const call = (name: string, args = {}) => create.mockResolvedValueOnce({
        output: [{ type: "function_call", name, arguments: JSON.stringify(args), call_id: "call" }],
    });
    for (let i = 0; i < 10; i++) call("order_options", { item_id: String(i) });
    call("order_set_details", { name: "Rita", payment: "dinheiro", schedule: "agora", destination: "retirada" });
    call("order_review", { payment: null, skip_upsell: false });
    const reply = await getWhatsAppAiReply({
        ...context, sessionName: "fixture", messageId: "fixture", body: "Pode mandar o resumo?",
        variables: { LINK_DO_CARDAPIO: context.menuLink },
        restaurantHours: { availability_json: store.availability_json, is_closed: null, manual_open_until: null, preorder_only: false },
    });
    expect(reply).toMatchObject({ text: expect.stringMatching(/Nome: Rita[\s\S]+CONFIRMAR\*/), reviewId: expect.any(String) });
    expect(create).toHaveBeenCalledTimes(12);
    expect(orderInsert).toBeNull();
});

it("monta pedido, calcula taxa pelo endereço e gera o Pix oficial somente após confirmação", async () => {
    const { checkout, code, summary } = await prepare("pix", "entrega");
    expect(summary).toContain("2× Hambúrguer");
    expect(summary).toContain("1× Grande");
    expect(summary).toContain("Sem cebola");
    expect(summary).toContain("Rua Um, 123, Centro, Limeira - SP");
    expect(summary).toMatch(/Total: R\$\s*39,00/);
    expect(orderInsert).toBeNull();
    expect(await checkout.confirm("sim")).toBeNull();
    const duplicate = await loadWhatsAppOrderTools(context);
    expect(await checkout.confirm(code)).toContain("Pix copia e cola:\npix-test");
    expect(await duplicate.confirm(code)).toContain(orderId);
    expect(await (await loadWhatsAppOrderTools(context)).confirm(code)).toContain("Pedido #31");
    expect(orderInsert?.slice(1, 5)).toEqual(["pending_online_payment", 3400, 500, 3900]);
    expect(writes).toEqual(["stock"]);
    expect(createMercadoPagoPixCharge).toHaveBeenCalledTimes(1);
    expect(createMercadoPagoPixCharge).toHaveBeenCalledWith(expect.objectContaining({ amount: 39, idempotencyKey: orderId }));
    expect(draft).toMatchObject({ items: [], receipt: { orderId } });
    expect(draft?.address).toBeUndefined();
});

it("cria retirada com pagamento físico sem chamar o provedor Pix", async () => {
    const { checkout, code, summary } = await prepare("debito-entrega");
    expect(summary).toContain("Débito (Na retirada)");
    expect(await checkout.confirm(code)).toContain("Pedido #31 registrado");
    expect(orderInsert?.slice(1, 5)).toEqual(["pending_physical_payment", 3400, 0, 3400]);
    expect(createMercadoPagoPixCharge).not.toHaveBeenCalled();
});

it("reexibe o resumo quando muda o preço, sem criar o pedido anterior", async () => {
    const { checkout, code } = await prepare();
    item.price_cents += 500;
    const response = await checkout.confirm(code);
    expect(response).toContain("O pedido mudou");
    expect(response).toMatch(/Total: R\$\s*44,00/);
    expect(orderInsert).toBeNull();
    expect(await checkout.confirm(code)).toMatch(/não corresponde/);
});

it.each(["sem estoque", "atendimento humano", "Robô com IA desligado"])("protege a confirmação com %s", async condition => {
    const { checkout, code } = await prepare();
    if (condition === "sem estoque") item.stock_quantity = 1;
    if (condition === "atendimento humano") mode = "human";
    if (condition === "Robô com IA desligado") enabled = false;
    expect(await checkout.confirm(code)).toMatch(/Estoque insuficiente|Este resumo não está mais disponível/);
    expect(orderInsert).toBeNull();
    expect(createMercadoPagoPixCharge).not.toHaveBeenCalled();
});

it("exige complementos e recusa forma de pagamento desativada", async () => {
    const checkout = await loadWhatsAppOrderTools(context);
    expect(await checkout.execute("order_set_item", { ...add, options: [] })).toMatchObject({
        output: { error: expect.stringContaining("Tamanho") },
    });
    expect(await checkout.execute("order_set_details", { payment: "credito-entrega" })).toMatchObject({
        output: { error: expect.stringContaining("formas de pagamento") },
    });
    expect(draft).toBeNull();
});

it("usa o motor de promoções para inserir e exibir um brinde sem cobrar por ele", async () => {
    restaurant.automatic_promotions = [{
        id: "60000000-0000-4000-8000-000000000001", name: "Brinde",
        active: true, show_on_menu: true, delivery: true, mesa: false, allow_coupon: false, rules: [],
        benefits: [{ type: "product", item_id: giftId, quantity: 1 }],
    }];
    const { checkout, code, summary } = await prepare("dinheiro");
    expect(summary).toMatch(/1× Suco · R\$\s*0,00/);
    expect(summary).toMatch(/Total: R\$\s*34,00/);
    expect(await checkout.confirm(code)).toContain("registrado");
    expect(orderInsert?.[4]).toBe(3400);
    expect(writes).toEqual(["stock", "stock"]);
});

it("recusa entrega fora do raio e aceita agendamento dentro do horário", async () => {
    const checkout = await loadWhatsAppOrderTools(context);
    await checkout.execute("order_set_item", add);
    await checkout.execute("order_set_details", {
        name: "Rita", payment: "dinheiro", destination: "entrega", cep: "13480000", numero: "123",
        schedule: "2026-11-23T11:45:00-03:00",
    });
    expect(await checkout.execute("order_review", {})).toMatchObject({ output: { error: expect.stringContaining("futuro") } });
    await checkout.execute("order_set_details", { schedule: "2026-11-23T12:45:00-03:00" });
    (fetchCoordinates as jest.Mock).mockResolvedValueOnce({ latitude: -22.56, longitude: -48 });
    expect(await checkout.execute("order_review", {})).toMatchObject({ output: { error: expect.stringContaining("fora da área") } });
    const review = await checkout.execute("order_review", {});
    expect(review).toMatchObject({ reply: expect.stringContaining("12:45") });
    expect(orderInsert).toBeNull();
});

it("only submits the sent review once when CONFIRMAR is typed twice", async () => {
    const { checkout } = await prepare("dinheiro");
    (query as jest.Mock).mockResolvedValueOnce({ rows: [{}] });
    expect(await checkout.confirm("CONFIRMAR")).toContain("registrado");
    expect(await (await loadWhatsAppOrderTools(context)).confirm("confirmar")).toContain("registrado");
    expect(writes.filter(write => write === "stock")).toHaveLength(1);
});

it("rejects a stale tap after editing and an unsent plain confirmation", async () => {
    const { checkout, code } = await prepare("dinheiro");
    expect(await checkout.confirm("CONFIRMAR")).toContain("novo resumo");
    expect(await checkout.confirm(code.replace("confirm", "edit"))).toContain("alterar");
    expect(await checkout.confirm(code)).toContain("não corresponde");
    expect(orderInsert).toBeNull();
});

it("requires a usable name and clears resolved product confirmations", async () => {
    const checkout = await loadWhatsAppOrderTools(context);
    await checkout.execute("order_set_pending_items", { pending: [{ request: "Hambúrguer", missing: "Confirmar" }] });
    await checkout.execute("order_set_item", add);
    await checkout.execute("order_set_details", { name: "..👀👀", payment: "dinheiro", destination: "retirada", schedule: "agora" });
    expect(checkout.draftForModel()?.pendingItems).toEqual([]);
    expect(await checkout.execute("order_review", {})).toMatchObject({ output: { error: expect.stringContaining("nome") } });
});

it("confirma pelo WhatsApp sem delegar o código ao modelo", async () => {
    const { code } = await prepare("pix");
    const incoming = {
        ...context, sessionName: "fixture", messageId: "fixture", body: code,
        variables: { LINK_DO_CARDAPIO: context.menuLink },
        restaurantHours: { availability_json: store.availability_json, is_closed: null, manual_open_until: null, preorder_only: false },
    };
    expect(await getWhatsAppAiReply(incoming)).toEqual({ text: expect.stringContaining("pix-test") });
    expect(OpenAI).not.toHaveBeenCalled();
});


it("mantém as respostas sobre o cardápio enquanto a migração do carrinho está pendente", async () => {
    draftColumnAvailable = false;
    jest.replaceProperty(process, "env", { ...process.env, OPENAI_API_KEY: "test-key" });
    const create = jest.fn().mockResolvedValue({ output_text: "Temos hambúrguer.", output: [] });
    (OpenAI as unknown as jest.Mock).mockImplementation(() => ({ responses: { create } }));
    const incoming = {
        ...context, sessionName: "fixture", messageId: "fixture", body: "Tem hambúrguer?",
        variables: { LINK_DO_CARDAPIO: context.menuLink },
        restaurantHours: { availability_json: store.availability_json, is_closed: null, manual_open_until: null, preorder_only: false },
    };
    expect(await getWhatsAppAiReply({ ...incoming, orderingOnly: true })).toBeNull();
    expect(await getWhatsAppAiReply(incoming)).toEqual({ text: "Temos hambúrguer." });
    expect(create.mock.calls[0][0].tools).not.toContainEqual(expect.objectContaining({ name: "order_review" }));
    expect(orderInsert).toBeNull();
});

it("confirma a sacola de teste sem gravar pedido, alterar estoque ou cobrar Pix", async () => {
    const demo: { draft: WhatsAppOrderDraft | null } = { draft: null };
    const checkout = await loadWhatsAppOrderTools(context, demo);
    await checkout.execute("order_set_item", add);
    await checkout.execute("order_set_details", { name: "Rita", payment: "pix", schedule: "agora", destination: "retirada" });
    const summary = await checkout.execute("order_review", {});
    if (!summary || !("reply" in summary)) throw new Error(JSON.stringify(summary));
    const code = "CONFIRMAR";
    expect(await (await loadWhatsAppOrderTools(context, demo)).confirm(code)).toContain("Nenhum pedido real foi enviado");
    expect(orderInsert).toBeNull();
    expect(draft).toBeNull();
    expect(writes).toEqual([]);
    expect(createMercadoPagoPixCharge).not.toHaveBeenCalled();
    expect((query as jest.Mock).mock.calls.some(([sql]) => /UPDATE whatsapp_conversations|INSERT INTO orders/.test(sql))).toBe(false);
});

it("persiste escolhas pendentes e impede o resumo até resolver as escolhas", async () => {
    let checkout = await loadWhatsAppOrderTools(context);
    await checkout.execute("order_set_item", add);
    await checkout.execute("order_set_pending_items", { pending: [{ request: "Sorvete", missing: "sabores" }] });
    await checkout.execute("order_set_details", { name: "Rita", payment: "pix", destination: "retirada", schedule: "agora" });
    checkout = await loadWhatsAppOrderTools(context);
    expect(checkout.draftForModel()).toMatchObject({ pendingItems: [{ request: "Sorvete", missing: "sabores" }], items: [{ displayName: "Hambúrguer", optionNames: ["Grande"] }] });
    expect(await checkout.execute("order_review", {})).toMatchObject({ output: { error: expect.stringContaining("pendentes") } });
    await checkout.execute("order_set_pending_items", { pending: [] });
    expect(await checkout.execute("order_review", {})).toMatchObject({ reply: expect.stringContaining("CONFIRMAR") });
});
it("consulta endereço anterior apenas para entrega, sem preencher automaticamente", async () => {
    const checkout = await loadWhatsAppOrderTools(context);
    expect(await checkout.execute("order_previous_address", {})).toEqual({ output: { address: null } });
    await checkout.execute("order_set_details", { destination: "entrega" });
    const previous = await checkout.execute("order_previous_address", {});
    expect(previous).toMatchObject({ output: { address: { rua: "Rua Um", numero: "123" } } });
    expect(checkout.draftForModel()).not.toHaveProperty("address");
    const demo = await loadWhatsAppOrderTools(context, { draft: null });
    await demo.execute("order_set_details", { destination: "entrega" });
    expect(await demo.execute("order_previous_address", {})).toEqual({ output: { address: null } });
});

it("mantém a etapa de endereço aberta e esclarece as faixas antes do pagamento", async () => {
    Object.assign(restaurant, {
        delivery_fee_mode: "neighborhood", small_city_mode_enabled: true,
        delivery_neighborhood_fee_json: [
            { neighborhood: "Jd. Ultramar até 7° Av.", city: "Balneario Gaivota", state: "SC", fee_cents: 0, time_minutes: 40 },
            { neighborhood: "Jd. Ultramar até 8° Av.", city: "Balneario Gaivota", state: "SC", fee_cents: 1000, time_minutes: 40 },
        ],
    });
    const checkout = await loadWhatsAppOrderTools(context);
    await checkout.execute("order_set_item", add);
    await checkout.execute("order_set_details", { destination: "entrega", bairro: "Jardim Ultramar", cidade: "Balneário Gaivota", estado: "SC" });
    expect(await checkout.execute("order_validate_address", {})).toMatchObject({
        output: { error: expect.stringContaining("rua, número") },
    });
    const partial = await checkout.execute("order_set_details", {
        name: "Rita", destination: "entrega", payment: "dinheiro", rua: "Rua Um", numero: "123",
        bairro: "Jardim Ultramar", cidade: "Balneário Gaivota", estado: "SC", schedule: "agora",
    });
    expect(partial).toMatchObject({ output: { draft: { endereco_validado: false }, error: expect.stringContaining("Jd. Ultramar até 8° Av.") } });
    expect(draft?.payment).toBeUndefined();
    expect(await checkout.execute("order_validate_address", { delivery_zone: "Outro Bairro" })).toMatchObject({
        output: { error: expect.stringContaining("Confirme com o cliente") },
    });
    expect(await checkout.execute("order_validate_address", { delivery_zone: "Jd. Ultramar até 8° Av." })).toMatchObject({
        output: { draft: { endereco_validado: true }, fee_cents: 1000 },
    });
    await checkout.execute("order_set_details", { payment: "dinheiro" });
    const result = await checkout.execute("order_review", {});
    expect(result).toMatchObject({ reply: expect.stringContaining("Jardim Ultramar, Balneário Gaivota") });
    expect(result).toMatchObject({ reply: expect.stringMatching(/Entrega: R\$\s*10,00/) });
    expect(result).toHaveProperty("reply");
    const code = "order_confirm:" + draft?.quote?.code;
    expect(code).toBeTruthy();
    expect(await checkout.confirm(code!)).toContain("registrado");
    expect(orderInsert?.slice(1, 5)).toEqual(["pending_physical_payment", 3400, 1000, 4400]);
    expect(fetchCoordinates).not.toHaveBeenCalled();
});

it("preserva os dados manuais ao preencher um CEP único e invalida a validação ao editar o endereço", async () => {
    Object.assign(restaurant, {
        delivery_fee_mode: "neighborhood", small_city_mode_enabled: true,
        delivery_neighborhood_fee_json: [
            { neighborhood: "Centro", city: "Limeira", state: "SP", fee_cents: 0, time_minutes: 20 },
        ],
    });
    (fetchAddressByCEP as jest.Mock).mockResolvedValue({ street: "", neighborhood: "", city: "Limeira", state: "SP" });
    const checkout = await loadWhatsAppOrderTools(context);
    await checkout.execute("order_set_details", { destination: "entrega", rua: "Rua Um", numero: "123", bairro: "Centro" });
    expect(draft?.address).toMatchObject({ cidade: "Limeira", estado: "SP" });
    await checkout.execute("order_set_details", { cep: "13480000" });
    expect(draft?.address).toMatchObject({ rua: "Rua Um", numero: "123", bairro: "Centro", cep: "13480000" });
    expect(await checkout.execute("order_validate_address", {})).toMatchObject({ output: { draft: { endereco_validado: true } } });
    await checkout.execute("order_set_details", { numero: "456" });
    expect(checkout.draftForModel()).toMatchObject({ endereco_validado: false });
});

it("encaminha desistência de sacola ativa para o atendimento humano, sem criar pedido", async () => {
    const checkout = await loadWhatsAppOrderTools(context);
    expect(await checkout.execute("order_discard_cart", {})).toEqual({ output: { sacola_descartada: true } });
    await checkout.execute("order_set_item", add);
    jest.replaceProperty(process, "env", { ...process.env, OPENAI_API_KEY: "test-key" });
    const create = jest.fn().mockResolvedValue({
        output: [{ type: "function_call", name: "order_discard_cart", arguments: "{}", call_id: "abandon" }],
    });
    (OpenAI as unknown as jest.Mock).mockImplementation(() => ({ responses: { create } }));
    expect(await getWhatsAppAiReply({
        ...context, sessionName: "fixture", messageId: "abandon", body: "Vou desistir então",
        variables: { LINK_DO_CARDAPIO: context.menuLink },
        restaurantHours: { availability_json: store.availability_json, is_closed: null, manual_open_until: null, preorder_only: false },
    })).toEqual({ flow: "handoff", cartAbandoned: true });
    expect(draft?.items).toHaveLength(1); // Cleared with the production handoff, not before it.
    expect(orderInsert).toBeNull();
});
