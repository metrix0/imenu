import OpenAI from "openai";
import { query } from "@/lib/database/sql";
import { hasIMenuPlusAccess } from "@/lib/addons/access";
import { getWahaRecentTextHistory, startWahaTyping, getWahaMessageMedia } from "@/lib/services/wahaClient";
import { getWhatsAppAiReply } from "./whatsappAi";
import { buildWhatsAppOpeningContext, getWhatsAppNextScheduledOrder } from "./whatsappMessageTemplates";
import { recordAiRequestFailure } from "@/lib/dev/health";

jest.mock("openai", () => ({ __esModule: true, default: jest.fn() }));
jest.mock("@/lib/database/sql", () => ({ query: jest.fn() }));
jest.mock("@/lib/addons/access", () => ({ hasIMenuPlusAccess: jest.fn() }));
jest.mock("@/lib/dev/health", () => ({ recordAiRequestFailure: jest.fn().mockResolvedValue(undefined) }));
jest.mock("@/lib/services/wahaClient", () => ({ getWahaRecentTextHistory: jest.fn(), startWahaTyping: jest.fn(), getWahaMessageMedia: jest.fn() }));
const input = {
    restaurantId: "restaurant", sessionName: "session", chatId: "chat", messageId: "message",
    body: "Vocês têm pizza?", variables: { NOME_DO_RESTAURANTE: "Loja" },
    restaurantHours: { availability_json: null, is_closed: null, manual_open_until: null, preorder_only: false },
};
const create = jest.fn();
const requestInstructions = (request: any): string => request.instructions ?? request.input[0].content.map((part: { text: string }) => part.text).join("");
const requestHistory = (request: any) => request.input.filter((message: { role?: string }) => message.role !== "developer");
let counts: { chat_count: number; restaurant_count: number };
const call = (name: string, args = {}) => ({ output_text: "", output: [{ type: "function_call", name, arguments: JSON.stringify(args), call_id: "call" }] });
beforeEach(() => {
    jest.clearAllMocks();
    process.env.OPENAI_API_KEY = "test-key";
    process.env.OPENAI_SUPPORT_MODEL = "gpt-6-luna";
    counts = { chat_count: 0, restaurant_count: 0 };
    (hasIMenuPlusAccess as jest.Mock).mockResolvedValue(true);
    (OpenAI as unknown as jest.Mock).mockImplementation(() => ({ responses: { create } }));
    create.mockReset().mockResolvedValue({ output_text: "Olá! Como posso ajudar?", output: [] });
    (getWahaRecentTextHistory as jest.Mock).mockResolvedValue([]);
    (startWahaTyping as jest.Mock).mockResolvedValue(undefined);
    (query as jest.Mock).mockImplementation(async () => ({ rows: [counts], rowCount: 1 }));
});
afterEach(() => { jest.useRealTimers(); });
test("sends explicit closed-day status and next opening to the AI in local time", async () => {
    jest.useFakeTimers().setSystemTime(new Date("2026-11-17T17:56:40Z"));
    await getWhatsAppAiReply({
        ...input,
        body: "a senhora atende hoje?",
        restaurantHours: {
            ...input.restaurantHours,
            availability_json: { 2: [], 3: [{ open: "14:00", close: "20:00" }] },
        },
    });
    const instructions: string = requestInstructions(create.mock.calls[0][0]);
    const status = JSON.parse(instructions.split("Status de funcionamento calculado: ")[1]);
    expect(status).toMatchObject({
        dia: "terça-feira", hora_local: "14:56", aberto_agora: false, atende_hoje: false,
        horarios_hoje: [], agenda_semanal: { "terça-feira": "Fechado" },
        proxima_abertura: { dia: "quarta-feira", data: "2026-11-18", hora: "14:00" },
    });
    expect(create).toHaveBeenCalledTimes(1);
});

test.each([
    { time: "2026-12-15T00:26:40Z", future: false, expected: null },
    { time: "2026-12-15T00:26:40Z", future: true, expected: { data: "2026-12-15", hora: "14:00" } },
    { time: "2026-12-15T14:09:00Z", future: false, expected: { data: "2026-12-15", hora: "14:00" } },
])("provides real scheduling availability before collecting a closed-store order: %j", async ({ time, future, expected }) => {
    jest.useFakeTimers().setSystemTime(new Date(time));
    await getWhatsAppAiReply({
        ...input, body: "Olá, desejo fazer meu pedido",
        restaurantHours: { ...input.restaurantHours, allow_future_order_scheduling: future,
            availability_json: { 1: [{ open: "14:00", close: "17:30" }], 2: [{ open: "14:00", close: "17:30" }] } },
    });
    const instructions: string = requestInstructions(create.mock.calls[0][0]);
    expect(instructions).toContain("antes de pedir ou registrar qualquer dado do pedido");
    expect(instructions).toContain("informe com naturalidade que a loja está fechada");
    expect(instructions).toContain("sem coletar dados, mencionar agendamento");
    expect(instructions).toContain("Não chame ferramentas nem encaminhe ao atendente só por estar fechada");
    expect(instructions).toContain("só prossiga após o cliente aceitar expressamente");
    expect(JSON.parse(instructions.split("Status de funcionamento calculado: ")[1])).toMatchObject({
        aberto_agora: false, agendamento_em_outros_dias: future, proximo_horario_agendavel: expected,
    });
});

test("uses preorder availability and minimum advance instead of ordinary opening hours", async () => {
    jest.useFakeTimers().setSystemTime(new Date("2026-12-15T17:00:00Z"));
    await getWhatsAppAiReply({ ...input, restaurantHours: {
        ...input.restaurantHours, preorder_only: true, preorder_min_days: 2,
        availability_json: { 2: [{ open: "14:00", close: "17:30" }] },
        preorder_availability_json: { 3: [{ open: "10:00", close: "11:00" }], 4: [{ open: "12:00", close: "13:00" }] },
    } });
    const instructions: string = requestInstructions(create.mock.calls[0][0]);
    expect(JSON.parse(instructions.split("Status de funcionamento calculado: ")[1])).toMatchObject({
        somente_encomendas: true, agendamento_em_outros_dias: true, proximo_horario_agendavel: { data: "2026-12-17", hora: "12:00" },
    });
});

test("vacation closes the WhatsApp storefront and skips vacation dates when scheduling", () => {
    const now = new Date("2026-12-15T17:00:00Z");
    const restaurant = {
        ...input.restaurantHours, allow_future_order_scheduling: true,
        manual_open_until: "2026-12-16T03:00:00Z",
        availability_json: { 2: [{ open: "12:00", close: "20:00" }], 4: [{ open: "12:00", close: "20:00" }] },
        vacation_period: { startDate: "2026-12-15", endDate: "2026-12-23" },
    };
    const opening = buildWhatsAppOpeningContext(restaurant, now);
    expect(opening).toMatchObject({ aberto_agora: false, atende_hoje: false, ferias_agora: true, proxima_abertura: { data: "2026-12-24", hora: "12:00" } });
    expect(getWhatsAppNextScheduledOrder(restaurant, opening, now)).toEqual({ data: "2026-12-24", hora: "12:00" });
});

test.each([
    { is_closed: "2026-11-17T16:00:00", manual_open_until: null, open: false },
    { is_closed: null, manual_open_until: "2026-11-17T19:00:00Z", open: true },
])("reflects manual opening and closing in the assistant context", async ({ is_closed, manual_open_until, open }) => {
    jest.useFakeTimers().setSystemTime(new Date("2026-11-17T17:56:40Z"));
    await getWhatsAppAiReply({
        ...input,
        restaurantHours: {
            ...input.restaurantHours, is_closed, manual_open_until,
            availability_json: open ? { 2: [] } : { 2: [{ open: "14:00", close: "20:00" }] },
        },
    });
    const instructions: string = requestInstructions(create.mock.calls[0][0]);
    const status = JSON.parse(instructions.split("Status de funcionamento calculado: ")[1]);
    expect(status).toMatchObject({ aberto_agora: open, atende_hoje: open, fechamento_manual_agora: !open });
});

test.each(["expired Plus", "missing key"])("does not call AI when %s", async (reason) => {
    if (reason === "expired Plus") (hasIMenuPlusAccess as jest.Mock).mockResolvedValue(false);
    if (reason === "missing key") delete process.env.OPENAI_API_KEY;
    expect(await getWhatsAppAiReply(input)).toBeNull();
    expect(create).not.toHaveBeenCalled();
});
test.each([{ chat_count: 10, restaurant_count: 10 }, { chat_count: 0, restaurant_count: 100 }])("avoids model costs at outbound limits %j", async (limit) => {
    counts = limit;
    expect(await getWhatsAppAiReply(input)).toBeNull();
    expect(create).not.toHaveBeenCalled();
});
test("returns the existing order_status action without a second model call", async () => {
    create.mockResolvedValue(call("order_status"));
    expect(await getWhatsAppAiReply(input)).toEqual({ flow: "order_status" });
    expect(create).toHaveBeenCalledTimes(1);
});

test("transfers a direct human request immediately", async () => {
    create.mockResolvedValue(call("handoff", { consent: "explicit_request" }));
    expect(await getWhatsAppAiReply({ ...input, body: "Quero falar com atendente" })).toEqual({ flow: "handoff" });
    expect(create).toHaveBeenCalledTimes(1);
    expect(requestInstructions(create.mock.calls[0][0])).toContain("Gostaria de falar com um atendente?");
});

test("transfers after accepting the most recent bot offer", async () => {
    (getWahaRecentTextHistory as jest.Mock).mockResolvedValue([{ id: "offer", fromMe: true, body: "Gostaria de falar com um atendente?", timestamp: Date.now() / 1000 - 5 }]);
    create.mockResolvedValue(call("handoff", { consent: "accepted_offer" }));
    expect(await getWhatsAppAiReply({ ...input, body: "Sim" })).toEqual({ flow: "handoff" });
    expect(create).toHaveBeenCalledTimes(1);
});

test.each([{}, { consent: "accepted_offer" }])("does not transfer without a declared direct request or prior offer: %j", async args => {
    create.mockResolvedValue(call("handoff", args));
    expect(await getWhatsAppAiReply({ ...input, body: "Não consegui resolver" })).toEqual({ text: "Gostaria de falar com um atendente?" });
    expect(create).toHaveBeenCalledTimes(1);
});
test("retrieves only scoped, available menu data and limits its size", async () => {
    create.mockResolvedValueOnce(call("search_menu", { query: "pizza" })).mockResolvedValueOnce({ output_text: "Temos pizza a partir de R$ 30.", output: [] });
    (query as jest.Mock).mockImplementation(async (sql: string, params: unknown[]) => {
        if (!sql.includes("FROM items")) return { rows: [counts] };
        expect(params).toEqual(["restaurant", "%pizza%", false, ["pizza"]]);
        expect(sql).toMatch(/i.restaurant_id=\$1 AND i.is_available/);
        expect(sql).toMatch(/stock_quantity/);
        expect(sql).toContain("SUM(oi.quantity)::int AS units_sold_30d");
        expect(sql).toContain("o.restaurant_id=$1 AND o.status='done' AND o.created_at>=now()-interval '30 days'");
        expect(sql).toContain("units_sold_30d DESC, c.position,i.position,i.id");
        return { rows: [{ name: "Oculto", availability_schedule: [] }, ...Array.from({ length: 30 }, () => ({ name: "Pizza", price_cents: 3000, units_sold_30d: 12, availability_schedule: null }))] };
    });
    expect(await getWhatsAppAiReply(input)).toEqual({ text: "Temos pizza a partir de R$ 30." });
    const sent = create.mock.calls[1][0].input.find((item: any) => item.type === "function_call_output");
    const data = JSON.parse(sent.output);
    expect(data.items).toHaveLength(16);
    expect(data.items.every((item: any) => item.name === "Pizza")).toBe(true);
    expect(data.items[0].units_sold_30d).toBe(12);
});
test("reuses the same search only within a single message", async () => {
    for (let turn = 0; turn < 2; turn++) {
        create.mockResolvedValueOnce(call("search_menu", { query: "pizza" }))
            .mockResolvedValueOnce(call("search_menu", { query: " Pizza " }));
        await getWhatsAppAiReply(input);
    }
    expect((query as jest.Mock).mock.calls.filter(([sql]) => sql.includes("units_sold_30d"))).toHaveLength(2);
});

test("provides available category names for broad requests and keeps the restaurant voice", async () => {
    const available = { availability_schedule: null, item_schedule: null };
    (query as jest.Mock).mockImplementation(async (sql: string, params: unknown[]) => {
        if (sql.includes("FROM categories c JOIN items i")) {
            expect(params).toEqual(["restaurant", false]);
            expect(sql).toContain("c.restaurant_id=$1 AND NOT c.is_paused AND i.is_available");
            expect(sql).toContain("i.stock_quantity");
            expect(sql).toContain("i.available_for_delivery");
            return { rows: [
                { name: "Acompanhamentos", ...available },
                { name: "Acompanhamentos", ...available },
                { name: "Bebidas", ...available },
                { name: "Categoria indisponível", ...available, availability_schedule: [] },
                { name: "Produto indisponível", ...available, item_schedule: [] },
            ] };
        }
        if (sql.includes("FROM items")) {
            if (params[1] !== "%Acompanhamentos%") return { rows: [] };
            return { rows: [{ name: "Batata", price_cents: 1200, ...available }, { name: "Onion Rings", price_cents: 1500, ...available }] };
        }
        return { rows: [counts] };
    });
    create.mockResolvedValueOnce(call("search_menu", { query: "Acompanhamentos" }))
        .mockResolvedValueOnce({ output_text: "Temos batata e onion rings. Qual você prefere?", output: [] });
    await expect(getWhatsAppAiReply({ ...input, body: "Quero porções" }))
        .resolves.toEqual({ text: "Temos batata e onion rings. Qual você prefere?" });
    const instructions = requestInstructions(create.mock.calls[0][0]);
    expect(instructions).toContain('Categorias disponíveis do cardápio para orientar buscas (confirme produtos com search_menu): ["Acompanhamentos","Bebidas"]');
    expect(instructions).toContain("mesmo que já tenha encontrado um produto");
    expect(instructions).toContain("Apresente várias opções pertinentes e confirmadas");
    expect(instructions).toContain("Fale em nome do estabelecimento como um atendente");
    expect(instructions).toContain("prefira 'Temos...'");
    const sent = create.mock.calls[1][0].input.find((item: any) => item.type === "function_call_output");
    expect(JSON.parse(sent.output).items.map((item: any) => item.name)).toEqual(["Batata", "Onion Rings"]);
    expect(create).toHaveBeenCalledTimes(2);
});

test("uses support settings, complete messages and a separate timeout per model call", async () => {
    (getWahaRecentTextHistory as jest.Mock).mockResolvedValue([
        { id: "old", fromMe: false, body: "old", timestamp: Date.now() / 1000 - 3600 },
        { id: "recent", fromMe: true, body: "x".repeat(5000), timestamp: Date.now() / 1000 },
    ]);
    create.mockResolvedValueOnce(call("search_menu", { query: "pizza" }));
    await getWhatsAppAiReply({ ...input, body: "q".repeat(5000) });
    const request = create.mock.calls[0][0];
    expect(requestHistory(request)[0].content).toContain("Histórico anterior");
    expect(requestHistory(request)[1].content).toContain("x".repeat(5000));
    expect(requestHistory(request)[2].content).toHaveLength(5000);
    expect(request).toMatchObject({ max_output_tokens: 800, store: false, include: ["reasoning.encrypted_content"] });
    expect(request.reasoning).toBeUndefined();
    expect(request.parallel_tool_calls).toBeUndefined();
    expect(create.mock.calls.map(([, options]) => options.timeout)).toEqual([45_000, 45_000]);
});

test("retrieves the current menu and prior request before a short follow-up", async () => {
    (getWahaRecentTextHistory as jest.Mock).mockResolvedValue([
        { id: "previous", fromMe: false, body: "Quero uma pizza grande", timestamp: Date.now() / 1000 - 10 },
    ]);
    (query as jest.Mock).mockImplementation(async (sql: string) => sql.includes("FROM items")
        ? { rows: [{ name: "Pizza da casa", price_cents: 2000 }] } : { rows: [counts] });
    await getWhatsAppAiReply({ ...input, body: "E essa?" });
    expect(requestInstructions(create.mock.calls[0][0])).toContain("Pizza da casa");
});

test("rewrites leaked tool text once and suppresses a second malformed reply", async () => {
    create.mockResolvedValue({ output_text: 'functions.search_menu {"query":"bebidas"}', output: [] });
    expect(await getWhatsAppAiReply(input)).toBeNull();
    expect(create).toHaveBeenCalledTimes(2);
    expect(create.mock.calls[1][0].tool_choice).toBe("none");
});

test("handles different actions requested in the same round", async () => {
    create.mockResolvedValueOnce({ output: [...call("search_menu", { query: "pizza" }).output,
        { ...call("payment").output[0], call_id: "second" }] });
    await getWhatsAppAiReply(input);
    expect(create.mock.calls[1][0].input.filter((item: any) => item.type === "function_call_output")).toHaveLength(2);
});

test("routes edits of submitted orders to an offer of staff help", async () => {
    (getWahaRecentTextHistory as jest.Mock).mockResolvedValue([
        { id: "notice", fromMe: true, body: "Pedido #3 registrado.", timestamp: Date.now() / 1000 - 90 },
    ]);
    const reply = await getWhatsAppAiReply({ ...input, body: "Acrescente uma fanta nesse pedido" });
    expect(reply?.text).toContain("atendente");
    expect(create).not.toHaveBeenCalled();
});

test("does not treat a customer name as a direct handoff request", async () => {
    create.mockResolvedValue(call("handoff", { consent: "explicit_request" }));
    const reply = await getWhatsAppAiReply({ ...input, body: "Em meu nome, Lucas" });
    expect(reply?.flow).toBeUndefined();
    expect(create.mock.calls[0][0].tools).not.toContainEqual(expect.objectContaining({ name: "handoff" }));
});

test("offers a staff check for an extra found only in a dish description", async () => {
    (query as jest.Mock).mockImplementation(async (sql: string) => sql.includes("FROM items")
        ? { rows: [{ name: "Marmita", description: "Arroz e batata frita", price_cents: 2000 }] } : { rows: [counts] });
    const reply = await getWhatsAppAiReply({ ...input, body: "Pode adicionar batata frita?" });
    expect(reply?.text).toContain("atendente");
    expect(create).not.toHaveBeenCalled();
});

test("clarifies an additional unit already listed in a dispatch notice", async () => {
    (getWahaRecentTextHistory as jest.Mock).mockResolvedValue([
        { id: "notice", fromMe: true, body: "Pedido #1\n1x Coca-cola Lata", timestamp: Date.now() / 1000 - 90 },
    ]);
    const reply = await getWhatsAppAiReply({ ...input, body: "Pode acrescentar Coca-Cola Lata?" });
    expect(reply?.text).toContain("mais uma unidade");
    expect(create).not.toHaveBeenCalled();
});

test("falls back on provider failure or an invalid tool", async () => {
    create.mockRejectedValueOnce(new Error("unavailable"));
    expect(await getWhatsAppAiReply(input)).toBeNull();
    create.mockResolvedValueOnce(call("delete_order"));
    expect(await getWhatsAppAiReply(input)).toBeNull();
});
test("refreshes typing during inference and clears its timer", async () => {
    jest.useFakeTimers();
    create.mockImplementationOnce(async () => {
        await jest.advanceTimersByTimeAsync(8_001);
        return { output_text: "Olá!", output: [] };
    });
    expect(await getWhatsAppAiReply(input)).toEqual({ text: "Olá!" });
    expect(startWahaTyping).toHaveBeenCalledWith("session", "chat");
    const count = (startWahaTyping as jest.Mock).mock.calls.length;
    await jest.advanceTimersByTimeAsync(30_000);
    expect(startWahaTyping).toHaveBeenCalledTimes(count);
});

test("logs sanitized model failure diagnostics while preserving fallback", async () => {
    const warn = jest.spyOn(console, "warn").mockImplementation(() => {});
    create.mockRejectedValueOnce(new Error("private customer message", {
        cause: Object.assign(new Error("socket hang up"), { code: "ECONNRESET" }),
    }));
    try {
        expect(await getWhatsAppAiReply(input)).toBeNull();
        expect(warn).toHaveBeenCalledWith("[WHATSAPP_AI] fallback", expect.objectContaining({
            restaurantId: "restaurant", error: expect.stringContaining("ECONNRESET"),
            round: 1, elapsedMs: expect.any(Number), roundElapsedMs: expect.any(Number),
        }));
        expect(JSON.stringify(warn.mock.calls)).not.toContain("private customer message");
    } finally { warn.mockRestore(); }
});

const exchangedMessages = (count: number, end = Date.now() / 1000) =>
    Array.from({ length: count }, (_, i) => ({
        id: "history-" + i, fromMe: i % 2 === 0, body: "Mensagem " + i,
        timestamp: end - (count - i) * 5,
    }));

test("reviews 10 exchanged messages in two minutes and stops an automated loop silently", async () => {
    (getWahaRecentTextHistory as jest.Mock).mockResolvedValue(exchangedMessages(9));
    create.mockResolvedValue({ output_text: "NO_REPLY", output: [] });
    expect(await getWhatsAppAiReply(input)).toEqual({ skipReply: true });
    expect(getWahaRecentTextHistory).toHaveBeenCalledWith("session", "chat", "message", 30, 3000, true);
    expect(requestInstructions(create.mock.calls[0][0])).toContain("10 mensagens trocadas em 2 minutos");
    expect(requestHistory(create.mock.calls[0][0])).toHaveLength(10);
    expect(create).toHaveBeenCalledTimes(1);
});

test("a legitimate customer question still gets an answer during high activity", async () => {
    (getWahaRecentTextHistory as jest.Mock).mockResolvedValue(exchangedMessages(9));
    create.mockResolvedValue({ output_text: "Temos pizza!", output: [] });
    expect(await getWhatsAppAiReply(input)).toEqual({ text: "Temos pizza!" });
});

test("ordinary activity keeps the shared history window and does not trigger loop review", async () => {
    (getWahaRecentTextHistory as jest.Mock).mockResolvedValue(exchangedMessages(8));
    await getWhatsAppAiReply(input);
    expect(requestInstructions(create.mock.calls[0][0])).not.toContain("Verificação de possível loop");
    expect(requestHistory(create.mock.calls[0][0])).toHaveLength(9);
});

test("allows silent out-of-scope classification even outside loop review", async () => {
    create.mockResolvedValue({ output_text: "NO_REPLY", output: [] });
    expect(await getWhatsAppAiReply(input)).toEqual({ skipReply: true });
});

test("reviews a recent two-minute burst but not an old burst or one-way traffic", async () => {
    const { shouldReviewWhatsAppLoop } = await import("./whatsappLoopProtection");
    const now = Date.now();
    expect(shouldReviewWhatsAppLoop(exchangedMessages(10, now / 1000 - 600), now)).toBe(true);
    expect(shouldReviewWhatsAppLoop(exchangedMessages(10, now / 1000 - 960), now)).toBe(false);
    expect(shouldReviewWhatsAppLoop(exchangedMessages(9, now / 1000).map(m => ({ ...m, fromMe: false })), now)).toBe(false);
    expect(shouldReviewWhatsAppLoop(exchangedMessages(9, now / 1000).map((m, i) => ({ ...m, timestamp: now / 1000 - (9 - i) * 20 })), now)).toBe(false);
});

test.each(["menu_link", "delivery", "payment"])("uses %s as contextual knowledge rather than a forced reply", async flow => {
    create.mockResolvedValueOnce(call(flow)).mockResolvedValueOnce({ output_text: "Resposta contextual", output: [] });
    expect(await getWhatsAppAiReply(input)).toEqual({ text: "Resposta contextual" });
    expect(create).toHaveBeenCalledTimes(2);
});
test("deduplicates a repeated entire model response", async () => {
    create.mockResolvedValue({ output_text: "Hoje abrimos às 10h.Hoje abrimos às 10h.", output: [] });
    expect(await getWhatsAppAiReply(input)).toEqual({ text: "Hoje abrimos às 10h." });
});
test("does not execute tools or emit a stale answer", async () => {
    const isLatest = jest.fn().mockResolvedValueOnce(true).mockResolvedValueOnce(true).mockResolvedValue(false);
    create.mockResolvedValue(call("search_menu", { query: "pizza" }));
    expect(await getWhatsAppAiReply({ ...input, isLatest })).toEqual({ skipReply: true });
    expect((query as jest.Mock).mock.calls.filter(([sql]) => sql.includes("FROM items"))).toHaveLength(1);
});

test("retries a failed iMenu check after model completion without repeating the model call or alarming", async () => {
    create.mockResolvedValueOnce(call("search_menu", { query: "pizza" }));
    const isLatest = jest.fn().mockResolvedValueOnce(true).mockResolvedValueOnce(true)
        .mockResolvedValueOnce(true).mockResolvedValueOnce(true)
        .mockRejectedValueOnce(new Error("database unavailable")).mockResolvedValueOnce(true);
    expect(await getWhatsAppAiReply({ ...input, isLatest })).toEqual({ text: "Olá! Como posso ajudar?" });
    expect(isLatest).toHaveBeenCalledTimes(6);
    expect(create).toHaveBeenCalledTimes(2);
    expect((query as jest.Mock).mock.calls.filter(([sql]) => sql.includes("catalog.content"))).toHaveLength(1);
    expect(recordAiRequestFailure).not.toHaveBeenCalled();
});

test("checks whether the message is still current on retry and suppresses a stale reply", async () => {
    const isLatest = jest.fn().mockResolvedValueOnce(true).mockResolvedValueOnce(true)
        .mockRejectedValueOnce(new Error("database unavailable")).mockResolvedValueOnce(false);
    expect(await getWhatsAppAiReply({ ...input, isLatest })).toEqual({ skipReply: true });
    expect(create).toHaveBeenCalledTimes(1);
    expect(recordAiRequestFailure).not.toHaveBeenCalled();
});

test("alarms once with the failed local stage only after both processing attempts fail", async () => {
    const isLatest = jest.fn().mockResolvedValueOnce(true).mockResolvedValueOnce(true)
        .mockRejectedValue(new Error("private customer data"));
    expect(await getWhatsAppAiReply({ ...input, isLatest })).toBeNull();
    expect(isLatest).toHaveBeenCalledTimes(4);
    expect(create).toHaveBeenCalledTimes(1);
    expect(recordAiRequestFailure).toHaveBeenCalledTimes(1);
    expect(recordAiRequestFailure).toHaveBeenCalledWith("whatsapp", "Falha no processamento iMenu (verificar mensagem atual) · Error", null, true);
});

test("retries a failed catalog tool without repeating an earlier model call", async () => {
    create.mockResolvedValueOnce(call("search_menu", { query: "pizza" }));
    const original = (query as jest.Mock).getMockImplementation()!;
    let searches = 0;
    (query as jest.Mock).mockImplementation(async (sql: string, args: unknown[]) => {
        if (sql.includes("catalog.content") && ++searches === 1) throw new Error("database unavailable");
        return original(sql, args);
    });
    expect(await getWhatsAppAiReply(input)).toEqual({ text: "Olá! Como posso ajudar?" });
    expect(searches).toBe(2);
    expect(create).toHaveBeenCalledTimes(2);
    expect(recordAiRequestFailure).not.toHaveBeenCalled();
});

test("prefers persisted sender roles and merges WAHA without duplicate messages", async () => {
    const timestamp = Date.now() / 1000 - 20;
    (query as jest.Mock).mockImplementation(async (sql: string) => sql.includes("FROM whatsapp_messages")
        ? { rows: [{ provider_message_id: "persisted", id: "1", actor: "human", body: "Já falei com o fornecedor", timestamp, has_media: false }] }
        : { rows: [counts] });
    (getWahaRecentTextHistory as jest.Mock).mockResolvedValue([{ id: "persisted", fromMe: true, timestamp, body: "Já falei com o fornecedor" }]);
    await getWhatsAppAiReply(input);
    const request = create.mock.calls[0][0];
    expect(requestHistory(request)).toHaveLength(2);
    expect(requestHistory(request)[0].content).toContain("[Mensagem anterior do atendente humano]");
});


test("restaurant inherits the support conversational policy", async () => {
    const { WHATSAPP_AI_RULES } = await import("./whatsappAiInstructions");
    await getWhatsAppAiReply(input);
    const instructions = requestInstructions(create.mock.calls[0][0]);
    expect(instructions).toContain(WHATSAPP_AI_RULES.natural);
    expect(instructions).toContain(WHATSAPP_AI_RULES.noJargon);
    expect(instructions).toContain(WHATSAPP_AI_RULES.uncertainty);
});


test("restaurant uses the same explicit prompt cache as support", async () => {
    await getWhatsAppAiReply(input);
    const request = create.mock.calls[0][0];
    expect(request.prompt_cache_options).toEqual({ mode: "explicit" });
    expect(request.input[0].content[0].prompt_cache_breakpoint).toEqual({ mode: "explicit" });
    expect(requestHistory(request)).toHaveLength(1);
});
test("recovers an incomplete model answer before executing any partial call", async () => {
    create.mockResolvedValueOnce({ status: "incomplete", incomplete_details: { reason: "max_output_tokens" }, output: call("search_menu", { query: "pizza" }).output })
        .mockResolvedValueOnce({ status: "completed", output_text: "Temos pizza!", output: [] });
    await expect(getWhatsAppAiReply(input)).resolves.toEqual({ text: "Temos pizza!" });
    expect(create).toHaveBeenCalledTimes(2);
    expect(create.mock.calls[1][0].max_output_tokens).toBe(2200);
    expect((query as jest.Mock).mock.calls.filter(([sql]) => sql.includes("FROM items"))).toHaveLength(1);
});

test("retries a completed text response that has no usable output before alarming", async () => {
    create.mockResolvedValueOnce({ status: "completed", output_text: "  ", output: [] })
        .mockResolvedValueOnce({ status: "completed", output_text: "Temos pizza!", output: [] });
    expect(await getWhatsAppAiReply(input)).toEqual({ text: "Temos pizza!" });
    expect(create).toHaveBeenCalledTimes(2);
    expect(recordAiRequestFailure).not.toHaveBeenCalled();
});

test("alarms once if both completed text responses are empty", async () => {
    create.mockResolvedValue({ status: "completed", output_text: "", output: [] });
    expect(await getWhatsAppAiReply(input)).toBeNull();
    expect(create).toHaveBeenCalledTimes(2);
    expect(recordAiRequestFailure).toHaveBeenCalledTimes(1);
    expect(recordAiRequestFailure).toHaveBeenCalledWith("whatsapp", "Resposta de texto vazia após nova tentativa.", null, true);
});

test("accepts a tool call from an empty-response retry without replaying completed tools", async () => {
    create.mockResolvedValueOnce(call("search_menu", { query: "pizza" }))
        .mockResolvedValueOnce({ status: "completed", output_text: "", output: [] })
        .mockResolvedValueOnce(call("order_status"));
    expect(await getWhatsAppAiReply(input)).toEqual({ flow: "order_status" });
    expect(create).toHaveBeenCalledTimes(3);
    expect((query as jest.Mock).mock.calls.filter(([sql]) => sql.includes("catalog.content"))).toHaveLength(1);
    expect(recordAiRequestFailure).not.toHaveBeenCalled();
});


test("directly sends a current image with its caption and saves a summary separately from the original message", async () => {
    (getWahaMessageMedia as jest.Mock).mockResolvedValueOnce({ data: Buffer.from("image"), mimetype: "image/jpeg", filename: "image.jpg" });
    create.mockResolvedValueOnce({ status: "completed", output: [], output_text: JSON.stringify({ reply: "Esse é o item?", imageSummaries: ["Foto de um item."] }) });
    await expect(getWhatsAppAiReply({ ...input, hasMedia: true, body: "Tem esse?" })).resolves.toEqual({ text: "Esse é o item?" });
    const message = requestHistory(create.mock.calls[0][0]).at(-1);
    expect(message.content[0].text).toContain("Tem esse?");
    expect(message.content[1]).toMatchObject({ type: "input_image", image_url: "data:image/jpeg;base64,aW1hZ2U=" });
    expect(query).toHaveBeenCalledWith(expect.stringContaining("SET ai_context=$4"), ["restaurant", "chat", "message", "[Imagem]\nLegenda: Tem esse?\nAnálise: Foto de um item."]);
});


test("does not expose information tools whose answers are already in the official context", async () => {
    await getWhatsAppAiReply({ ...input, body: "Quero falar com um atendente", variables: { ...input.variables, LINK_DO_CARDAPIO: "https://imenuapp.com.br/loja", INFORMACOES_DE_ENTREGA: "Grátis", FORMAS_DE_PAGAMENTO: "Pix" } });
    const tools = create.mock.calls[0][0].tools.map((tool: { name: string }) => tool.name);
    expect(tools).not.toContain("menu_link");
    expect(tools).not.toContain("delivery");
    expect(tools).not.toContain("payment");
    expect(tools).toContain("handoff");
    expect(tools).toContain("search_menu");
});
