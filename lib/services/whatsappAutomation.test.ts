import { createHmac } from "node:crypto";
import { NextRequest } from "next/server";
import { GET as orderConfirmation } from "@/app/api/orders/[id]/whatsapp-confirmation/route";
import { POST as webhook } from "@/app/api/webhooks/waha/route";
import { hasIMenuPlusAccess } from "@/lib/addons/access";
import { query, withAdvisoryLock, withTransaction } from "@/lib/database/sql";
import { getWhatsAppAiReply } from "@/lib/services/whatsappAi";
import { getCrmReply } from "@/lib/services/crmAutomations";
import { sendWahaText, sendWahaList, sendWahaPoll, findWahaSentTextSince, startWahaTyping, stopWahaTyping, resolveWahaChatPhone, WahaPollVotesUnavailableError } from "@/lib/services/wahaClient";
import { buildDeliveryDetails, DEFAULT_WHATSAPP_MESSAGE_TEMPLATES, getRestaurantTemplateData, getWhatsAppBotSettings } from "@/lib/services/whatsappMessageTemplates";
import { DEFAULT_WHATSAPP_REPLIES } from "./whatsappReplySettings";
import { sendOwnerPush } from "@/lib/push/server";
import { recordAiRequestFailure } from "@/lib/dev/health";
import { isAutomaticOwnerMessage, isRecentWahaMessage, processIncomingWhatsAppMessage, simulateWhatsAppBotMessage, type WhatsAppDemoState } from "./whatsappAutomation";

jest.mock("@/lib/addons/access", () => ({ hasIMenuPlusAccess: jest.fn() }));
jest.mock("@/lib/services/whatsappConversationEngine", () => ({ ...jest.requireActual("@/lib/services/whatsappConversationEngine"), waitForWhatsAppReplyWindow: jest.fn().mockResolvedValue(undefined) }));
jest.mock("@/lib/database/sql", () => ({ query: jest.fn(), withAdvisoryLock: jest.fn(), withTransaction: jest.fn() }));
jest.mock("@/lib/database/supabaseServerClient", () => ({
    createSupabaseServerClient: () => ({
        from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => ({
            data: { restaurant_id: "restaurant", desired_state: "connected" },
        }) }) }) }),
    }),
}));
jest.mock("@/lib/services/whatsappAi", () => ({ getWhatsAppAiReply: jest.fn() }));
jest.mock("@/lib/services/crmAutomations", () => ({ getCrmReply: jest.fn() }));
jest.mock("@/lib/services/whatsappNotification", () => ({ handleOrderNotificationReply: jest.fn().mockResolvedValue(false) }));
jest.mock("@/lib/push/server", () => ({ sendOwnerPush: jest.fn() }));
jest.mock("@/lib/dev/health", () => ({ recordAiRequestFailure: jest.fn().mockResolvedValue(undefined) }));
jest.mock("@/lib/services/wahaClient", () => ({
    getWahaWebhookHmacKey: () => "test-key",
    WAHA_WEBHOOK_RETRIES: 6,
    WahaPollVotesUnavailableError: jest.requireActual("@/lib/services/wahaClient").WahaPollVotesUnavailableError,
    sendWahaText: jest.fn(),
    sendWahaList: jest.fn(),
    sendWahaPoll: jest.fn(),
    findWahaSentTextSince: jest.fn(),
    isWahaHttpErrorStatus: (error: { status?: number }, status: number) => error?.status === status,
    isWahaListRejected473: (error: { providerCode?: number }) => error?.providerCode === 473,
    startWahaTyping: jest.fn(),
    stopWahaTyping: jest.fn(),
    resolveWahaChatPhone: jest.fn(),
}));
jest.mock("@/lib/services/whatsappMessageTemplates", () => {
    const actual = jest.requireActual("@/lib/services/whatsappMessageTemplates");
    return { ...actual, getRestaurantTemplateData: jest.fn().mockResolvedValue({ name: "Loja" }),
        getWhatsAppBotSettings: jest.fn(),
        getWhatsAppTemplates: jest.fn().mockResolvedValue(actual.DEFAULT_WHATSAPP_MESSAGE_TEMPLATES),
        buildRestaurantTemplateVariables: jest.fn().mockReturnValue({ NOME_DO_RESTAURANTE: "Loja", LINK_DO_CARDAPIO: "https://example.com/loja" }) };
});
const input = { restaurantId: "restaurant", sessionName: "session", chatId: "chat", messageId: "message", body: "Qual sabor você recomenda?", hasMedia: false };
let welcome: boolean, mode: string, aiEnabled: boolean, latest: string;
let replies = { ...DEFAULT_WHATSAPP_REPLIES };
beforeEach(() => {
    jest.clearAllMocks();
    welcome = false; mode = "bot"; aiEnabled = true; latest = "message";
    replies = { ...DEFAULT_WHATSAPP_REPLIES };
    (hasIMenuPlusAccess as jest.Mock).mockResolvedValue(true);
    (getWhatsAppBotSettings as jest.Mock).mockImplementation(async () => ({
        templates: DEFAULT_WHATSAPP_MESSAGE_TEMPLATES, aiEnabled, replies,
    }));
    (withAdvisoryLock as jest.Mock).mockImplementation((_: string, fn: () => unknown) => fn());
    (withTransaction as jest.Mock).mockImplementation((fn: (client: unknown) => unknown) => fn({ query }));
    (getWhatsAppAiReply as jest.Mock).mockResolvedValue(null);
    (getCrmReply as jest.Mock).mockResolvedValue(null);
    (resolveWahaChatPhone as jest.Mock).mockResolvedValue("5511888888888");
    (sendWahaText as jest.Mock).mockResolvedValue({ id: "provider" });
    (sendWahaList as jest.Mock).mockResolvedValue({ id: "provider" });
    jest.mocked(sendWahaPoll).mockImplementation(async (_session, _chat, _question, _options, beforeSend) => {
        await beforeSend?.();
        return { id: "poll-provider" };
    });
    (startWahaTyping as jest.Mock).mockResolvedValue(undefined);
    (stopWahaTyping as jest.Mock).mockResolvedValue(undefined);
    (query as jest.Mock).mockImplementation(async (sql: string) => {
        const conversation = { mode, human_until: null, last_inbound_at: new Date().toISOString(), customer_name: "Ana" };
        if (sql.startsWith("SELECT provider_message_id FROM whatsapp_messages")) return { rows: [{ provider_message_id: latest }] };
        if (sql.includes("SELECT mode")) return { rows: welcome ? [] : [conversation], rowCount: 1 };
        if (sql.includes("INSERT INTO whatsapp_conversations")) return { rows: [conversation], rowCount: 1 };
        return { rows: [], rowCount: 1 };
    });
});
test("48-hour bot cleanup keeps campaign history for opt-outs and deduplication", async () => {
    const random = jest.spyOn(Math, "random").mockReturnValue(0);
    try {
        aiEnabled = false;
        replies.linkOnly = true;
        await processIncomingWhatsAppMessage({ ...input, body: "menu" });
        const cleanup = (query as jest.Mock).mock.calls.find(([sql]) => sql.includes("DELETE FROM whatsapp_outbound_messages"));
        expect(cleanup?.[0]).toContain("INTERVAL '48 hours'");
        expect(cleanup?.[0]).toMatch(/automation_type NOT IN \([^)]*'campaign'/);
    } finally {
        random.mockRestore();
    }
});

test.each(["menu", "cardapio", "onde esta meu pedido", "entrega", "pagamento", "atendente"])("lets AI interpret '%s' before keyword routing", async (body) => {
    await processIncomingWhatsAppMessage({ ...input, body });
    expect(getWhatsAppAiReply).toHaveBeenCalledTimes(1);
});

test.each([false, true])("retries the local guard before sending the completed AI reply (exhausted=%s)", async exhausted => {
    let answered = false;
    let checks = 0;
    (getWhatsAppAiReply as jest.Mock).mockImplementation(async () => {
        answered = true;
        return { text: "Temos pizza!" };
    });
    const original = (query as jest.Mock).getMockImplementation()!;
    (query as jest.Mock).mockImplementation(async (sql: string, args: unknown[]) => {
        if (answered && sql.startsWith("SELECT provider_message_id FROM whatsapp_messages")) {
            checks++;
            if (checks === 1 || exhausted) throw new Error("temporary error");
        }
        return original(sql, args);
    });
    await processIncomingWhatsAppMessage(input);
    expect(checks).toBe(2);
    expect(getWhatsAppAiReply).toHaveBeenCalledTimes(1);
    expect(sendWahaText).toHaveBeenCalledTimes(exhausted ? 0 : 1);
    expect(recordAiRequestFailure).toHaveBeenCalledTimes(exhausted ? 1 : 0);
});
test("keeps CRM and human/storm suppression ahead of AI", async () => {
    for (mode of ["human", "storm"]) await processIncomingWhatsAppMessage(input);
    mode = "bot";
    (getCrmReply as jest.Mock).mockResolvedValue({ text: "Oferta", rows: [] });
    await processIncomingWhatsAppMessage({ ...input, body: "Quero a promoção" });
    expect(getWhatsAppAiReply).not.toHaveBeenCalled();
});
test("routes the exact marketing list row ID to CRM even with AI enabled", async () => {
    (getCrmReply as jest.Mock).mockResolvedValue({ text: "Oferta", rows: [] });
    await processIncomingWhatsAppMessage({ ...input, body: "crm_offer" });
    expect(getCrmReply).toHaveBeenCalledWith("restaurant", "5511888888888", "crm_offer", "chat");
    expect(getWhatsAppAiReply).not.toHaveBeenCalled();
});
test("replaces only the unrecognized-message reply and keeps typing", async () => {
    (getWhatsAppAiReply as jest.Mock).mockResolvedValue({ text: "Temos opções no cardápio!" });
    await processIncomingWhatsAppMessage(input);
    expect(sendWahaText).toHaveBeenCalledWith("session", "chat", "Temos opções no cardápio!");
    expect(sendWahaList).not.toHaveBeenCalled();
    expect(startWahaTyping).toHaveBeenCalled();
    expect(stopWahaTyping).toHaveBeenCalled();
});
test.each(["menu_link", "order_status", "delivery", "payment", "handoff"])("executes the same %s flow when AI requests it", async (flow) => {
    (getWhatsAppAiReply as jest.Mock).mockResolvedValue({ flow });
    await processIncomingWhatsAppMessage(input);
    expect(sendWahaText).toHaveBeenCalledTimes(1);
    const text = (sendWahaText as jest.Mock).mock.calls[0][2];
    if (flow === "order_status") expect(text).toContain("Envie o telefone com DDD");
    else expect(text).toContain(DEFAULT_WHATSAPP_MESSAGE_TEMPLATES[flow as "menu_link" | "delivery" | "payment" | "handoff"].split("{{")[0]);
    if (flow === "handoff") expect(sendOwnerPush).toHaveBeenCalled();
});
test("recognizes repeated fast greetings without treating short owner replies as automation", async () => {
    expect(await isAutomaticOwnerMessage("restaurant", "chat", "Boa noite")).toBe(false);
    expect(query).not.toHaveBeenCalled();
    (query as jest.Mock).mockResolvedValueOnce({ rows: [{ recognized: true }] });
    expect(await isAutomaticOwnerMessage("restaurant", "chat", "Caso não respondermos logo pode nos ligar!!!")).toBe(true);
    expect(query).toHaveBeenCalledWith(expect.stringContaining("SELECT DISTINCT m.chat_id"), [
        "restaurant", "chat", "Caso não respondermos logo pode nos ligar!!!",
    ]);
    (query as jest.Mock).mockResolvedValueOnce({ rows: [{ recognized: false }] });
    expect(await isAutomaticOwnerMessage("restaurant", "chat", "A entrega para você sairá às 21h.")).toBe(false);
});
test("an abandoned cart clears the draft in the handoff and alerts the restaurant", async () => {
    (getWhatsAppAiReply as jest.Mock).mockResolvedValue({ flow: "handoff", cartAbandoned: true });
    await processIncomingWhatsAppMessage({ ...input, body: "Vou desistir então" });
    expect(query).toHaveBeenCalledWith(expect.stringContaining("order_draft = NULL"), expect.any(Array));
    expect(sendOwnerPush).toHaveBeenCalledWith("restaurant", expect.objectContaining({
        body: expect.stringContaining("desistiu de um pedido"),
    }));
    expect(sendWahaText).toHaveBeenCalledTimes(1);
});
test.each([false, true])("returns a retry message on AI failure and the options menu for non-AI chats (AI=%s)", async (enabled) => {
    aiEnabled = enabled;
    await processIncomingWhatsAppMessage(input);
    expect(getWhatsAppAiReply).toHaveBeenCalledTimes(enabled ? 1 : 0);
    if (enabled) {
        expect(sendWahaText).toHaveBeenCalledWith("session", "chat", expect.stringContaining("Tive um problema"));
        expect(sendWahaList).not.toHaveBeenCalled();
    } else {
        expect(sendWahaText).not.toHaveBeenCalled();
        expect(sendWahaList).toHaveBeenCalledTimes(1);
        expect(sendWahaList).toHaveBeenCalledWith("session", "chat", expect.any(Array), expect.objectContaining({ description: "Não entendi essa mensagem.\n\nEscolha uma opção abaixo:", footer: "" }));
        expect(query).toHaveBeenCalledWith(expect.stringContaining("recent_fallback_count"), ["message:fallback", "restaurant", "chat", "list", false]);
    }
});
test("sends review actions with a poll fallback and plain CONFIRMAR if polling is unavailable", async () => {
    const text = "*Resumo do pedido*\\nResponda *CONFIRMAR*.";
    (getWhatsAppAiReply as jest.Mock).mockResolvedValue({ text, reviewId: "abc" });
    jest.mocked(sendWahaList).mockRejectedValueOnce(Object.assign(new Error("rejected"), { status: 500, providerCode: 473 }));
    jest.mocked(sendWahaPoll).mockRejectedValueOnce(new WahaPollVotesUnavailableError());
    await processIncomingWhatsAppMessage(input);
    expect(sendWahaList).toHaveBeenCalledWith("session", "chat", [
        { title: "Confirmar pedido", rowId: "order_confirm:abc" },
        { title: "Alterar pedido", rowId: "order_edit:abc" },
    ], expect.objectContaining({ description: text }));
    expect(sendWahaPoll).toHaveBeenCalled();
    expect(sendWahaText).toHaveBeenCalledWith("session", "chat", text);
});

test("keeps the complete fallback message if WAHA explicitly rejects the list", async () => {
    aiEnabled = false;
    (sendWahaList as jest.Mock).mockRejectedValueOnce(Object.assign(new Error("unsupported"), { status: 422 }));
    await processIncomingWhatsAppMessage(input);
    expect(sendWahaText).toHaveBeenCalledWith("session", "chat", expect.stringContaining("Não entendi essa mensagem.\n\nEscolha uma opção abaixo:\n\n1. Ver o cardápio"));
});
test.each([false, true])("records a poll fallback after confirmed 473 (welcome=%s)", async isWelcome => {
    aiEnabled = false;
    welcome = isWelcome;
    (sendWahaList as jest.Mock).mockRejectedValueOnce(Object.assign(new Error("WAHA returned HTTP 500"), { status: 500, providerCode: 473 }));
    await processIncomingWhatsAppMessage(input);
    const [session, chatId, rows, options] = (sendWahaList as jest.Mock).mock.calls[0];
    expect(sendWahaPoll).toHaveBeenCalledWith(session, chatId, options.description,
        rows.map((row: { title: string }) => row.title), expect.any(Function));
    expect(sendWahaText).not.toHaveBeenCalled();
    const dedupeKey = isWelcome ? "message:welcome" : "message:fallback";
    expect(query).toHaveBeenCalledWith(expect.stringContaining("menu_poll_rows"), [dedupeKey, JSON.stringify(rows)]);
    expect(query).toHaveBeenCalledWith(expect.stringContaining("UPDATE whatsapp_outbound_messages"), [
        dedupeKey, "sent", "poll-provider", null,
    ]);
});
test.each([
    { state: "fallback", body: input.body, prefix: "Não entendi essa mensagem." },
    { state: "welcome", body: input.body, prefix: "Peça online, clique aqui:" },
    { state: "main_menu", body: "menu", prefix: "1. Ver o cardápio" },
])("sends a linked text menu when the $state poll cannot receive votes", async ({ state, body, prefix }) => {
    aiEnabled = false;
    welcome = state === "welcome";
    jest.mocked(sendWahaList).mockRejectedValueOnce(Object.assign(new Error("WAHA returned HTTP 500"), { providerCode: 473 }));
    jest.mocked(sendWahaPoll).mockRejectedValueOnce(new WahaPollVotesUnavailableError());
    await processIncomingWhatsAppMessage({ ...input, body });

    const menuLink = "https://example.com/loja";
    const dedupeKey = `message:${state}`;
    expect(sendWahaText).toHaveBeenCalledTimes(1);
    expect(sendWahaText).toHaveBeenCalledWith("session", "chat", expect.stringContaining(prefix));
    const [, , text] = jest.mocked(sendWahaText).mock.calls[0];
    expect(text).toContain("1. Ver o cardápio");
    expect(text.split(menuLink)).toHaveLength(2);
    expect(query).not.toHaveBeenCalledWith(expect.stringContaining("menu_poll_rows"), expect.anything());
    expect(query).toHaveBeenCalledWith(expect.stringContaining("provider_message_id"), [dedupeKey, "sent", "provider", null]);
    expect(query).not.toHaveBeenCalledWith(expect.stringContaining("INSERT INTO whatsapp_outbound_messages"),
        [dedupeKey, "restaurant", "chat", "text", false]);
});

test("confirms a timed-out text menu from WhatsApp history using the existing send record", async () => {
    aiEnabled = false;
    jest.mocked(sendWahaList).mockRejectedValueOnce(Object.assign(new Error("WAHA returned HTTP 500"), { providerCode: 473 }));
    jest.mocked(sendWahaPoll).mockRejectedValueOnce(new WahaPollVotesUnavailableError());
    jest.mocked(sendWahaText).mockRejectedValueOnce(Object.assign(new Error("Timed out"), { name: "TimeoutError" }));
    jest.mocked(findWahaSentTextSince).mockResolvedValueOnce({
        id: "confirmed-text", timestamp: Date.now() / 1000, fromMe: true, body: "confirmed",
    });
    await processIncomingWhatsAppMessage(input);
    expect(sendWahaText).toHaveBeenCalledTimes(1);
    expect(findWahaSentTextSince).toHaveBeenCalledTimes(1);
    expect(query).toHaveBeenCalledWith(expect.stringContaining("provider_message_id"),
        ["message:fallback", "sent", "confirmed-text", null]);
});

test("records a failed poll fallback for the existing alert and does not send numbered text", async () => {
    aiEnabled = false;
    (sendWahaList as jest.Mock).mockRejectedValueOnce(Object.assign(new Error("WAHA returned HTTP 500"), { status: 500, providerCode: 473 }));
    (sendWahaPoll as jest.Mock).mockRejectedValueOnce(new Error("poll rejected"));
    await processIncomingWhatsAppMessage(input);
    expect(sendWahaText).not.toHaveBeenCalled();
    expect(query).toHaveBeenCalledWith(expect.stringContaining("UPDATE whatsapp_outbound_messages"), [
        "message:fallback", "failed", null, "poll rejected",
    ]);
});
test("an unspecified HTTP 500 does not trigger a poll for a greeting", async () => {
    aiEnabled = false;
    welcome = true;
    (sendWahaList as jest.Mock).mockRejectedValueOnce(Object.assign(new Error("WAHA returned HTTP 500"), { status: 500 }));
    await processIncomingWhatsAppMessage(input);
    expect(sendWahaPoll).not.toHaveBeenCalled();
    expect(sendWahaText).not.toHaveBeenCalled();
});
test.each([true, false])("brands interactive menus only for Plus (Plus=%s)", async (plus) => {
    aiEnabled = false;
    (hasIMenuPlusAccess as jest.Mock).mockResolvedValue(plus);
    await processIncomingWhatsAppMessage(input);
    expect(sendWahaList).toHaveBeenCalledWith("session", "chat", expect.any(Array), expect.objectContaining({
        title: plus ? "Atendimento Loja" : undefined,
    }));
});
test.each([
    [true, "Quero dois hambúrgueres", "welcome"],
    [false, "quero pedir", "menu_link"],
    [false, "CONFIRMAR 123456", null],
] as const)("keeps the original reply with AI off (new chat=%s, message=%s)", async (newChat, body, template) => {
    welcome = newChat;
    aiEnabled = false;
    await processIncomingWhatsAppMessage({ ...input, body });
    expect(getWhatsAppAiReply).not.toHaveBeenCalled();
    const text = template ? DEFAULT_WHATSAPP_MESSAGE_TEMPLATES[template].split("{{")[0] : "Não entendi essa mensagem.";
    if (template === "menu_link") {
        expect(sendWahaText).toHaveBeenCalledWith("session", "chat", expect.stringContaining(text));
        expect(sendWahaList).not.toHaveBeenCalled();
    } else {
        expect(sendWahaText).not.toHaveBeenCalled();
        expect(sendWahaList).toHaveBeenCalledTimes(1);
        expect(sendWahaList).toHaveBeenCalledWith("session", "chat", expect.any(Array), expect.objectContaining({ description: expect.stringContaining(text), footer: "" }));
    }
});
test.each([
    [true, "Quero dois hambúrgueres"],
    [false, "quero pedir"],
] as const)("lets the AI handle early ordering messages when on (new chat=%s)", async (newChat, body) => {
    welcome = newChat;
    (getWhatsAppAiReply as jest.Mock).mockResolvedValue({ text: "Qual tamanho?" });
    await processIncomingWhatsAppMessage({ ...input, body });
    expect(getWhatsAppAiReply).toHaveBeenCalledWith(expect.objectContaining({ body }));
    expect(sendWahaText).toHaveBeenCalledWith("session", "chat", "Qual tamanho?");
});
test.each(["Oi!", "Olá, bom dia 👋", "Boa noite, tudo bem?", "Quero fazer um pedido"])("includes the menu in the first AI welcome for %s", async body => {
    welcome = true;
    (getWhatsAppAiReply as jest.Mock).mockResolvedValue({ text: "Olá! Como posso ajudar?" });
    await processIncomingWhatsAppMessage({ ...input, body });
    expect(sendWahaText).toHaveBeenCalledTimes(1);
    expect(sendWahaText).toHaveBeenCalledWith("session", "chat", "Olá! Como posso ajudar?\n\n📲 *Cardápio*\nhttps://example.com/loja");
});

test.each([
    [false, "Oi", "Olá!"],
    [true, "Oi", "Confira https://example.com/loja"],
    [true, "Oi, onde está meu pedido?", "Qual é o número do pedido?"],
] as const)("avoids unnecessary menu links (welcome=%s, message=%s)", async (first, body, text) => {
    welcome = first;
    (getWhatsAppAiReply as jest.Mock).mockResolvedValue({ text });
    await processIncomingWhatsAppMessage({ ...input, body });
    expect(sendWahaText).toHaveBeenCalledWith("session", "chat", text);
});

test("does not answer if the owner takes over during inference", async () => {
    (getWhatsAppAiReply as jest.Mock).mockImplementation(async () => { mode = "human"; return { text: "Resposta" }; });
    await processIncomingWhatsAppMessage(input);
    expect(sendWahaText).not.toHaveBeenCalled();
    expect(stopWahaTyping).toHaveBeenCalled();
});


test("ignores historical WAHA messages delivered after reconnection", () => {
    const now = Date.parse("2026-11-09T06:13:00Z");
    expect(isRecentWahaMessage(1794181313, now)).toBe(false); // Sent hours before the 03:13 replay.
    expect(isRecentWahaMessage(Math.floor(now / 1000), now)).toBe(true);
    expect(isRecentWahaMessage(now - 60_000, now)).toBe(true); // Millisecond timestamps.
    expect(isRecentWahaMessage(Math.floor((now + 3 * 60_000) / 1000), now)).toBe(false);
    expect(isRecentWahaMessage(undefined, now)).toBe(false);
});

test("serializes concurrent messages from the same non-AI WhatsApp chat", async () => {
    aiEnabled = false;
    const tails = new Map<string, Promise<unknown>>();
    (withAdvisoryLock as jest.Mock).mockImplementation((key: string, fn: () => Promise<unknown>) => {
        const previous = tails.get(key) ?? Promise.resolve();
        const current = previous.catch(() => undefined).then(fn);
        tails.set(key, current.catch(() => undefined));
        return current;
    });
    let active = 0;
    let maxActive = 0;
    (sendWahaList as jest.Mock).mockImplementation(async () => {
        active++;
        maxActive = Math.max(active, maxActive);
        await new Promise((resolve) => setTimeout(resolve, 10));
        active--;
        return { id: "provider" };
    });
    await Promise.all([
        processIncomingWhatsAppMessage({ ...input, messageId: "first" }),
        processIncomingWhatsAppMessage({ ...input, messageId: "second" }),
    ]);
    expect(sendWahaList).toHaveBeenCalledTimes(2);
    expect(maxActive).toBe(1);
});

test("does not start WhatsApp automation while paused", async () => {
    aiEnabled = false;
    (query as jest.Mock).mockResolvedValueOnce({ rows: [{ id: "restaurant" }], rowCount: 1 });
    await processIncomingWhatsAppMessage(input);
    expect(resolveWahaChatPhone).not.toHaveBeenCalled();
    expect(getWhatsAppAiReply).not.toHaveBeenCalled();
    expect(sendWahaText).not.toHaveBeenCalled();
});

test.each([false, true])("a paused restaurant records only customer opt-outs without replying (official=%s)", async official => {
    const phone = "5511888888888";
    (getCrmReply as jest.Mock).mockImplementation(jest.requireActual("./crmAutomations").getCrmReply);
    (query as jest.Mock).mockImplementation(async (sql: string, args: unknown[]) => {
        if (sql.includes("paused_at IS NOT NULL")) return { rows: [{ id: "restaurant" }] };
        if (sql.includes("AS excluded")) {
            return { rows: [{ excluded: official && sql.includes("support_whatsapp_connection") && args[2] === phone }] };
        }
        return { rows: [], rowCount: 1 };
    });
    await processIncomingWhatsAppMessage({ ...input, body: "Quero a promoção" });
    expect(resolveWahaChatPhone).not.toHaveBeenCalled();
    await processIncomingWhatsAppMessage({ ...input, body: "SAIR!" });
    expect(getCrmReply).toHaveBeenCalledTimes(official ? 0 : 1);
    if (!official) expect(query).toHaveBeenCalledWith(expect.stringContaining("INSERT INTO customers (restaurant_id,phone,opted_out_at)"),
        ["restaurant", phone, "chat"]);
    expect(withTransaction).not.toHaveBeenCalled();
    expect(getWhatsAppAiReply).not.toHaveBeenCalled();
    expect(sendWahaText).not.toHaveBeenCalled();
    expect(sendWahaList).not.toHaveBeenCalled();
    expect(startWahaTyping).not.toHaveBeenCalled();
});

test.each([
    "Olá! Sou o atendimento automático da loja.",
    "Resposta automática: obrigado por entrar em contato.",
    "No momento estamos fechados. Retornaremos assim que voltarmos.",
    "Seja muito bem-vindo! Faça seu pedido https://example.com/menu",
])("ignores automated text before CRM, AI or traditional flows: %s", async (body) => {
    await processIncomingWhatsAppMessage({ ...input, body });
    expect(getCrmReply).not.toHaveBeenCalled();
    expect(getWhatsAppAiReply).not.toHaveBeenCalled();
    expect(sendWahaText).not.toHaveBeenCalled();
    expect(sendWahaList).not.toHaveBeenCalled();
    expect(startWahaTyping).not.toHaveBeenCalled();
});

test("silent AI loop stop never sends a fallback or menu", async () => {
    (getWhatsAppAiReply as jest.Mock).mockResolvedValue({ skipReply: true });
    await processIncomingWhatsAppMessage(input);
    expect(sendWahaText).not.toHaveBeenCalled();
    expect(sendWahaList).not.toHaveBeenCalled();
    expect(stopWahaTyping).toHaveBeenCalled();
});

test("an ordinary opening-hours question still reaches the AI", async () => {
    (getWhatsAppAiReply as jest.Mock).mockResolvedValue({ text: "Abrimos às 9h." });
    await processIncomingWhatsAppMessage({ ...input, body: "Qual o horário de atendimento?" });
    expect(sendWahaText).toHaveBeenCalledWith("session", "chat", "Abrimos às 9h.");
});

test("test chat uses shared templates and AI without WAHA, CRM or owner notifications", async () => {
    const state: WhatsAppDemoState = { history: [], order: { draft: null }, handedOff: false };
    const welcome = await simulateWhatsAppBotMessage("restaurant", "Oi", false, state);
    expect(welcome.messages).toHaveLength(1);
    expect(welcome.messages[0].options).toHaveLength(5);
    expect(welcome.messages[0].text).toContain("https://example.com/loja");
    expect(welcome.messages[0].text).toContain("Ou escolha uma opção abaixo:");
    const menu = await simulateWhatsAppBotMessage("restaurant", "cardapio", false, state);
    expect(menu.messages[0].text).toContain("https://example.com/loja");
    expect(getWhatsAppAiReply).not.toHaveBeenCalled();
    (getWhatsAppAiReply as jest.Mock).mockResolvedValue({ text: "Temos pizza!" });
    const ai = await simulateWhatsAppBotMessage("restaurant", "Vocês vendem pizza?", true, state);
    expect(ai.messages[0].text).toBe("Temos pizza!");
    expect(getWhatsAppAiReply).toHaveBeenCalledWith(expect.objectContaining({ demo: expect.objectContaining({ history: expect.any(Array) }) }));
    (getWhatsAppAiReply as jest.Mock).mockResolvedValue({ flow: "handoff" });
    expect((await simulateWhatsAppBotMessage("restaurant", "atendente", true, state)).handedOff).toBe(true);
    expect((await simulateWhatsAppBotMessage("restaurant", "Oi", true, state)).messages).toEqual([]);
    expect(sendWahaText).not.toHaveBeenCalled();
    expect(sendWahaList).not.toHaveBeenCalled();
    expect(startWahaTyping).not.toHaveBeenCalled();
    expect(sendOwnerPush).not.toHaveBeenCalled();
    expect(getCrmReply).not.toHaveBeenCalled();
    expect(query).not.toHaveBeenCalled();
});

test("coalesces two inbound messages and never answers the older one", async () => {
    latest = "second";
    (getWhatsAppAiReply as jest.Mock).mockResolvedValue({ text: "Resposta única" });
    await Promise.all([
        processIncomingWhatsAppMessage({ ...input, messageId: "first", body: "Quero pizza" }),
        processIncomingWhatsAppMessage({ ...input, messageId: "second", body: "De calabresa" }),
    ]);
    expect(getWhatsAppAiReply).toHaveBeenCalledTimes(1);
    expect(sendWahaText).toHaveBeenCalledTimes(1);
});
test("drops a response when another message arrives during inference", async () => {
    (getWhatsAppAiReply as jest.Mock).mockImplementation(async () => {
        latest = "newer";
        return { text: "Resposta antiga" };
    });
    await processIncomingWhatsAppMessage(input);
    expect(sendWahaText).not.toHaveBeenCalled();
});

test("recent marketing does not intercept a real AI customer question", async () => {
    (getCrmReply as jest.Mock).mockResolvedValue({ text: "Oferta", rows: [] });
    (getWhatsAppAiReply as jest.Mock).mockResolvedValue({ text: "Temos pizza!" });
    await processIncomingWhatsAppMessage(input);
    expect(getCrmReply).not.toHaveBeenCalled();
    expect(sendWahaText).toHaveBeenCalledWith("session", "chat", "Temos pizza!");
});
test.each([
    "Verificando os detalhes do seu pedido...",
    "Verificando detalhes do seu pedido...",
    "Verificando o status do seu pedido...",
    "Olá! Clique aqui para começar seu atendimento. https://example.com",
    "Desculpe, não entendi. Para começar seu atendimento, clique: https://example.com",
])("ignores automated loop input before generating: %s", async body => {
    await processIncomingWhatsAppMessage({ ...input, body });
    expect(getWhatsAppAiReply).not.toHaveBeenCalled();
    expect(sendWahaText).not.toHaveBeenCalled();
});

test("provides every configured neighborhood to AI while keeping automatic delivery details concise", async () => {
    const restaurant = {
        id: "restaurant", name: "Loja", url_slug: "loja", min_order_cents: 1500,
        delivery_fee_mode: "neighborhood" as const,
        delivery_fee_json: [{ radius_km: 3, fee_cents: 800, time_minutes: 40 }],
        delivery_neighborhood_fee_json: Array.from({ length: 40 }, (_, i) => ({
            neighborhood: "Bairro " + (i + 1), city: "Moeda", state: "MG", fee_cents: 2000, time_minutes: 40,
        })),
        allowed_payment_methods: ["pix"], pickup_enabled: true, availability_json: null,
        is_closed: null, manual_open_until: null, preorder_only: false,
    };
    const concise = buildDeliveryDetails(restaurant);
    expect(concise).toContain("Bairro 8,");
    expect(concise).not.toContain("Bairro 9,");
    expect(concise).toContain("Consulte os demais bairros");
    (getRestaurantTemplateData as jest.Mock).mockResolvedValueOnce(restaurant);
    (getWhatsAppAiReply as jest.Mock).mockResolvedValueOnce({ text: "Entregamos no Bairro 40." });
    const state: WhatsAppDemoState = { history: [], order: { draft: null }, handedOff: false };
    await simulateWhatsAppBotMessage("restaurant", "Entregam no Bairro 40?", true, state);
    const delivery = (getWhatsAppAiReply as jest.Mock).mock.calls[0][0].variables.INFORMACOES_DE_ENTREGA;
    for (let i = 1; i <= 40; i++) expect(delivery).toContain("Bairro " + i + ",");
    expect(delivery).not.toContain("3 km");
    expect(delivery).not.toContain("Consulte os demais bairros");
});

test("excluded contacts never reach AI, CRM, typing or outgoing bot messages", async () => {
    (query as jest.Mock).mockImplementation(async (sql: string) => {
        if (sql.includes("AS excluded")) return { rows: [{ excluded: true }] };
        if (sql.startsWith("SELECT provider_message_id")) return { rows: [{ provider_message_id: latest }] };
        return { rows: [], rowCount: 0 };
    });
    await processIncomingWhatsAppMessage(input);
    expect(getWhatsAppAiReply).not.toHaveBeenCalled();
    expect(getCrmReply).not.toHaveBeenCalled();
    expect(startWahaTyping).not.toHaveBeenCalled();
    expect(sendWahaText).not.toHaveBeenCalled();
    expect(sendWahaList).not.toHaveBeenCalled();
});

test.each([true, false])("blocks official iMenu contacts from bot replies (AI=%s)", async (enabled) => {
    aiEnabled = enabled;
    const officialPhone = "5511991234567";
    (resolveWahaChatPhone as jest.Mock).mockResolvedValue(officialPhone);
    const original = (query as jest.Mock).getMockImplementation()!;
    (query as jest.Mock).mockImplementation(async (sql: string, args: unknown[]) => {
        if (sql.includes("AS excluded")) {
            return { rows: [{ excluded: sql.includes("support_whatsapp_connection") && args[2] === officialPhone }] };
        }
        return original(sql, args);
    });
    await processIncomingWhatsAppMessage(input);
    await processIncomingWhatsAppMessage({ ...input, body: "SAIR!" });
    expect(getCrmReply).not.toHaveBeenCalled();
    expect(getWhatsAppAiReply).not.toHaveBeenCalled();
    expect(startWahaTyping).not.toHaveBeenCalled();
    expect(sendWahaText).not.toHaveBeenCalled();
    expect(sendWahaList).not.toHaveBeenCalled();
});

test("blocks an official number known by the inbox even before resolving its LID", async () => {
    const original = (query as jest.Mock).getMockImplementation()!;
    (query as jest.Mock).mockImplementation(async (sql: string, args: unknown[]) => {
        if (sql.includes("AS excluded")) {
            return { rows: [{ excluded: sql.includes("support_whatsapp_connection") && sql.includes("bc.inbox_phone") && args[2] === null }] };
        }
        return original(sql, args);
    });
    await processIncomingWhatsAppMessage({ ...input, chatId: "123@lid" });
    expect(resolveWahaChatPhone).not.toHaveBeenCalled();
    expect(getWhatsAppAiReply).not.toHaveBeenCalled();
    expect(sendWahaText).not.toHaveBeenCalled();
});

describe("non-AI automatic replies", () => {
    const link = "https://example.com/loja";
    const comanda = "Comanda iMenu\nCódigo iMenu: abba1234-0123-4abc-9abc-123456789abc";
    beforeEach(() => { aiEnabled = false; });

    test.each(["active", "disabled", "link-only", "other restaurant", "human", "paused", "legacy"])(
        "routes the checkout receipt through the WhatsApp webhook (%s)", async scenario => {
            const id = "abba1234-0123-4abc-9abc-123456789abc";
            const fakeCode = "Código iMenu: 00000000-0000-4000-8000-000000000001";
            const original = (query as jest.Mock).getMockImplementation()!;
            (hasIMenuPlusAccess as jest.Mock).mockResolvedValue(false);
            replies.order_tracking = scenario !== "disabled";
            replies.linkOnly = scenario === "link-only";
            if (scenario === "human") mode = "human";
            (query as jest.Mock).mockImplementation(async (sql: string, args: unknown[]) => {
                if (sql.includes("JOIN restaurants") && sql.includes("force_whatsapp_order_confirmation")) {
                    return { rows: [{ id, display_id: 184, created_at: new Date(), is_delivery: "entrega",
                        force_whatsapp_order_confirmation: true, store_whatsapp: "11999999999" }] };
                }
                if (sql.includes("FROM order_items")) return { rows: [{ name: "Marmita", observation: fakeCode }] };
                if (sql.includes("INSERT INTO whatsapp_webhook_events")) return { rows: [{ attempt_count: 1 }], rowCount: 1 };
                if (sql.includes("paused_at IS NOT NULL") && scenario === "paused") return { rows: [{ id: "restaurant" }] };
                if (sql.includes("SELECT 1 FROM orders WHERE id")) return { rowCount: scenario === "other restaurant" ? 0 : 1 };
                return original(sql, args);
            });
            const response = await orderConfirmation(new Request("https://example.test"), { params: Promise.resolve({ id }) });
            const receipt = new URL((await response.json()).url).searchParams.get("text")!;
            expect(receipt).toContain(fakeCode);
            const body = JSON.stringify({ event: "message", session: "session", payload: {
                from: "5511888888888@c.us", id: "receipt", timestamp: Math.floor(Date.now() / 1000),
                body: scenario === "legacy" ? "🧾 *PEDIDO #184*\n🕐 Hora: 12:30\n📦 Tipo: Entrega" : receipt,
            } });
            const result = await webhook(new NextRequest("https://example.test/api/webhooks/waha", {
                method: "POST", body, headers: {
                    "x-webhook-hmac": createHmac("sha512", "test-key").update(body).digest("hex"),
                    "x-webhook-hmac-algorithm": "sha512",
                },
            }));
            expect(result.status).toBe(200);
            if (scenario === "legacy") expect(await result.json()).toMatchObject({ ignored: "order_message" });
            if (scenario === "active" || scenario === "other restaurant") {
                expect(query).toHaveBeenCalledWith(expect.stringContaining("FROM orders WHERE id = $1 AND restaurant_id = $2"), [id, "restaurant"]);
            }
            expect(sendWahaList).not.toHaveBeenCalled();
            expect(sendWahaText).toHaveBeenCalledTimes(scenario === "active" ? 1 : 0);
            if (scenario === "active") expect(sendWahaText).toHaveBeenCalledWith("session", "5511888888888@c.us", expect.stringContaining(link + "/" + id));
        },
    );

    test.each([true, false])("sends just the URL on opening and explicit requests (shortcut=%s)", async shortcut => {
        if (shortcut) replies.linkOnly = true;
        else Object.assign(replies, {
            welcome: false, menu_link: false, delivery: false, payment: false, order_status_found: false,
            handoff: false, order_tracking: false, unsupported_media: false, options: false,
        });
        welcome = true;
        await processIncomingWhatsAppMessage({ ...input, body: "Oi" });
        welcome = false;
        for (const body of ["Obrigado pelo link", "pagamento", comanda, "menu", "Pode me mandar o cardápio?"]) {
            await processIncomingWhatsAppMessage({ ...input, messageId: body, body });
        }
        expect(jest.mocked(sendWahaText).mock.calls.map(call => call[2])).toEqual([link, link, link]);
        expect(sendWahaList).not.toHaveBeenCalled();
        expect(sendWahaPoll).not.toHaveBeenCalled();
        expect(getCrmReply).not.toHaveBeenCalled();
        expect(startWahaTyping).toHaveBeenCalledTimes(3);
    });

    test("keeps opt-outs operational without adding a menu in link-only mode", async () => {
        replies.linkOnly = true;
        (getCrmReply as jest.Mock).mockResolvedValue({ text: "Cancelado", rows: [{ rowId: "menu_link" }] });
        await processIncomingWhatsAppMessage({ ...input, body: "SAIR" });
        expect(getCrmReply).toHaveBeenCalled();
        expect(sendWahaText).toHaveBeenCalledWith("session", "chat", "Cancelado");
        expect(sendWahaList).not.toHaveBeenCalled();
    });

    test("does not greet an unresolved opt-out with a link", async () => {
        replies.linkOnly = true;
        welcome = true;
        (resolveWahaChatPhone as jest.Mock).mockResolvedValue(null);
        for (const body of ["SAIR!", "Parar.", "Cancelar   ofertas!", "STOP"]) {
            await processIncomingWhatsAppMessage({ ...input, body });
        }
        expect(getCrmReply).toHaveBeenCalledTimes(4);
        expect(sendWahaText).not.toHaveBeenCalled();
        expect(sendWahaList).not.toHaveBeenCalled();
    });

    test("explains the typed handoff shortcut for order lookups with the options list off", async () => {
        replies.options = false;
        const state: WhatsAppDemoState = { history: [], order: { draft: null }, handedOff: false };
        await simulateWhatsAppBotMessage("restaurant", "Meu pedido", false, state);
        const retry = await simulateWhatsAppBotMessage("restaurant", "11999999999", false, state);
        expect(retry.messages[0].text).toContain("digite *atendente*");
        replies.handoff = false;
        const retryAgain = await simulateWhatsAppBotMessage("restaurant", "11999999999", false, state);
        expect(retryAgain.messages[0].text).not.toContain("atendente");
    });

    test.each([null, "5511888888888"])("records opt-outs silently even when Conversas paused automations by %s", async excludedPhone => {
        replies.linkOnly = true;
        const original = (query as jest.Mock).getMockImplementation()!;
        (query as jest.Mock).mockImplementation(async (sql: string, args: unknown[]) => {
            if (sql.includes("AS excluded")) return { rows: [{ excluded: args[2] === excludedPhone }] };
            return original(sql, args);
        });
        (getCrmReply as jest.Mock).mockResolvedValue({ text: "Cancelado", rows: [] });
        for (const body of ["Oi", "Quero a promoção", "SAIR!"]) await processIncomingWhatsAppMessage({ ...input, body });
        expect(getCrmReply).toHaveBeenCalledTimes(1);
        expect(getCrmReply).toHaveBeenCalledWith("restaurant", "5511888888888", "SAIR!", "chat");
        expect(sendWahaText).not.toHaveBeenCalled();
        expect(sendWahaList).not.toHaveBeenCalled();
        expect(startWahaTyping).not.toHaveBeenCalled();
    });

    test("keeps the bot silent during manual service while still processing opt-outs", async () => {
        mode = "human";
        replies.linkOnly = true;
        for (const body of ["menu_link", "menu", "SAIR"]) await processIncomingWhatsAppMessage({ ...input, body });
        expect(getCrmReply).toHaveBeenCalledTimes(1);
        expect(getCrmReply).toHaveBeenCalledWith("restaurant", "5511888888888", "SAIR", "chat");
        expect(sendWahaList).not.toHaveBeenCalled();
        expect(sendWahaText).not.toHaveBeenCalled();
        expect(startWahaTyping).not.toHaveBeenCalled();
    });

    test("uses the saved non-AI preference if Plus expires with the AI switch on", async () => {
        replies.linkOnly = true;
        aiEnabled = true;
        (hasIMenuPlusAccess as jest.Mock).mockResolvedValue(false);
        for (const body of ["handoff", "payment", "menu_link"]) await processIncomingWhatsAppMessage({ ...input, body });
        expect(sendWahaText).toHaveBeenCalledTimes(1);
        expect(sendWahaText).toHaveBeenCalledWith("session", "chat", link);
        expect(sendOwnerPush).not.toHaveBeenCalled();
        expect(getWhatsAppAiReply).not.toHaveBeenCalled();
    });

    test("honors disabled actions from old menus and lets a customer type a handoff request without a list", async () => {
        replies.options = replies.payment = replies.handoff = false;
        for (const body of ["handoff", "payment", "Falar com atendente", "4"]) {
            await processIncomingWhatsAppMessage({ ...input, body });
        }
        expect(sendWahaList).not.toHaveBeenCalled();
        expect(sendWahaText).not.toHaveBeenCalled();
        expect(sendOwnerPush).not.toHaveBeenCalled();

        replies.handoff = true;
        await processIncomingWhatsAppMessage({ ...input, body: "", hasMedia: true });
        expect(sendWahaText).toHaveBeenCalledWith("session", "chat", expect.stringContaining("Digite *atendente*"));
        await processIncomingWhatsAppMessage({ ...input, body: "atendente" });
        expect(sendOwnerPush).toHaveBeenCalledTimes(1);
    });

    test("drops disabled choices in both the list and the numbered text fallback", async () => {
        replies.order_status_found = false;
        replies.handoff = false;
        replies.welcome = false;
        welcome = true;
        jest.mocked(sendWahaList).mockRejectedValueOnce(Object.assign(new Error(), { providerCode: 473 }));
        jest.mocked(sendWahaPoll).mockRejectedValueOnce(new WahaPollVotesUnavailableError());
        await processIncomingWhatsAppMessage({ ...input, body: "Oi" });
        expect(jest.mocked(sendWahaList).mock.calls[0][2].map(row => row.rowId)).toEqual(["menu_link", "delivery", "payment"]);
        expect(jest.mocked(sendWahaText).mock.calls[0][2]).toBe("1. Ver o cardápio\n2. Entrega e retirada\n3. Formas de pagamento\n\n" + link);
        welcome = false;
        await processIncomingWhatsAppMessage({ ...input, messageId: "selection", body: "2" });
        expect(sendWahaText).toHaveBeenLastCalledWith("session", "chat", expect.stringContaining("Entrega e retirada"));
    });

    test("sends a standalone greeting and no list when options are off", async () => {
        replies.options = false;
        replies.payment = false;
        welcome = true;
        await processIncomingWhatsAppMessage({ ...input, body: "Oi" });
        expect(sendWahaText).toHaveBeenCalledWith("session", "chat", expect.stringContaining("Peça online"));
        expect(jest.mocked(sendWahaText).mock.calls[0][2]).not.toContain("escolha uma opção");
        welcome = false;
        for (const body of ["payment", "4", "Obrigado"]) await processIncomingWhatsAppMessage({ ...input, body });
        expect(sendWahaText).toHaveBeenCalledTimes(1);
        expect(sendWahaList).not.toHaveBeenCalled();
    });

    test("suppresses disabled fallback, media and order tracking independently", async () => {
        replies.fallback = replies.unsupported_media = replies.order_tracking = false;
        await processIncomingWhatsAppMessage(input);
        await processIncomingWhatsAppMessage({ ...input, hasMedia: true, body: "" });
        await processIncomingWhatsAppMessage({ ...input, body: comanda });
        expect(sendWahaText).not.toHaveBeenCalled();
        expect(sendWahaList).not.toHaveBeenCalled();
        await processIncomingWhatsAppMessage({ ...input, body: "menu" });
        expect(sendWahaList).toHaveBeenCalledTimes(1);
        replies.order_tracking = true;
        await processIncomingWhatsAppMessage({ ...input, body: comanda });
        expect(sendWahaText).toHaveBeenCalledWith("session", "chat", expect.stringContaining(link + "/abba1234-"));
    });

    test("uses saved preferences in the test chat and leaves AI replies unchanged", async () => {
        replies.linkOnly = true;
        const state: WhatsAppDemoState = { history: [], order: { draft: null }, handedOff: false };
        expect((await simulateWhatsAppBotMessage("restaurant", "Olá", false, state)).messages).toEqual([{ text: link }]);
        expect((await simulateWhatsAppBotMessage("restaurant", "Obrigado", false, state)).messages).toEqual([]);
        aiEnabled = true;
        (getWhatsAppAiReply as jest.Mock).mockResolvedValue({ text: "Temos pizza!" });
        await processIncomingWhatsAppMessage(input);
        expect(sendWahaText).toHaveBeenCalledWith("session", "chat", "Temos pizza!");
    });
});
