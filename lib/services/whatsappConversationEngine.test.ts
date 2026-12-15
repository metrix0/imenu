import { deduplicateWhatsAppReply, isLatestWhatsAppInbound, waitForWhatsAppReplyWindow, WHATSAPP_REPLY_DEBOUNCE_MS } from "./whatsappConversationEngine";
import { knowledgeSearchTerms, knowledgeSearchSql } from "./whatsappKnowledgeSearch";

test("shared debounce and latest-message guard", async () => {
    jest.useFakeTimers();
    try {
        const done = jest.fn();
        const pending = waitForWhatsAppReplyWindow().then(done);
        await jest.advanceTimersByTimeAsync(WHATSAPP_REPLY_DEBOUNCE_MS - 1);
        expect(done).not.toHaveBeenCalled();
        await jest.advanceTimersByTimeAsync(1);
        await pending;
        expect(done).toHaveBeenCalledTimes(1);
        await expect(isLatestWhatsAppInbound("new", async () => "old")).resolves.toBe(false);
        await expect(isLatestWhatsAppInbound("new", async () => null)).resolves.toBe(false);
        await expect(isLatestWhatsAppInbound("new", async () => "new")).resolves.toBe(true);
    } finally { jest.useRealTimers(); }
});
test("removes only identical whole duplicate replies", () => {
    expect(deduplicateWhatsAppReply("Abrimos às 10h. Abrimos às 10h.")).toBe("Abrimos às 10h.");
    expect(deduplicateWhatsAppReply("1 pizza R$ 30\n1 suco R$ 10")).toBe("1 pizza R$ 30\n1 suco R$ 10");
});
test("shared search supports contextual tokens and partial ranking", () => {
    expect(knowledgeSearchTerms("Quais os complementos com Finny?")).toEqual(["complementos", "Finny"]);
    expect(knowledgeSearchSql("i.name", "catalog.content", "$4", "$2").partialTerms).toContain("i.name ILIKE '%' || term || '%'");
});

test("restaurant loop signatures do not alter Support's existing policy", async () => {
    const { isAutomatedRestaurantWhatsAppText, isAutomatedWhatsAppText } = await import("./whatsappLoopProtection");
    expect(isAutomatedRestaurantWhatsAppText("Verificando detalhes do seu pedido...")).toBe(true);
    expect(isAutomatedWhatsAppText("Verificando detalhes do seu pedido...")).toBe(false);
    expect(isAutomatedRestaurantWhatsAppText("Quero verificar o status do meu pedido")).toBe(false);
});


test("shared tool argument guard rejects malformed restaurant arguments and preserves support's object semantics", async () => {
    const { whatsappToolArguments } = await import("./whatsappConversationEngine");
    expect(whatsappToolArguments('{"query":"pizza"}')).toEqual({ query: "pizza" });
    expect(whatsappToolArguments("invalid")).toBeNull();
    expect(whatsappToolArguments("[]")).toBeNull();
    expect(whatsappToolArguments("{}", false, true)).toBeNull();
    expect(whatsappToolArguments([], false, true)).toEqual([]);
});
