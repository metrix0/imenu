import { isSupportContactExcluded } from "@/lib/services/supportExclusions";
import { classifySupportFollowup, generateSupportReply } from "@/lib/services/supportAgent";
import { query } from "@/lib/database/sql";
import { recordDevAlert, resolveDevIncident } from "@/lib/dev/health";
import { findWahaSentTextSince, resolveWahaChatPhone, sendWahaText, getWahaQrCode, getWahaMessageMedia } from "@/lib/services/wahaClient";
import { handleSupportSessionStatus, isSecondaryBlastRecipient, markSupportHumanTakeover, recoverFailedSupportGreetings, releaseExpiredSupportHandoffs, sendTrackedSupportText, type SupportConnectionRow } from "./supportWhatsApp";

jest.mock("@/lib/dev/health", () => ({ recordDevAlert: jest.fn(), resolveDevIncident: jest.fn() }));
jest.mock("@/lib/services/supportExclusions", () => ({ isSupportContactExcluded: jest.fn() }));
jest.mock("@/lib/database/sql", () => ({
    query: jest.fn(),
    withAdvisoryLock: jest.fn(async (_key: string, run: () => Promise<unknown>) => run()),
}));
jest.mock("@/lib/services/supportAgent", () => ({
    describeSupportMedia: jest.fn(),
    generateSupportReply: jest.fn(),
    classifySupportFollowup: jest.fn(),
    transcribeSupportAudio: jest.fn(),
}));
jest.mock("@/lib/services/wahaClient", () => ({
    findWahaSentTextSince: jest.fn(),
    resolveWahaChatPhone: jest.fn(),
    getWahaQrCode: jest.fn().mockResolvedValue(null),
    getWahaMessageMedia: jest.fn(),
    sendWahaText: jest.fn(),
    startWahaTyping: jest.fn().mockResolvedValue(undefined),
    stopWahaTyping: jest.fn().mockResolvedValue(undefined),
    SUPPORT_WAHA_SESSION_NAME: "imenu-support",
}));

beforeEach(() => {
    jest.clearAllMocks();
    (isSupportContactExcluded as jest.Mock).mockResolvedValue(false);
    (resolveWahaChatPhone as jest.Mock).mockResolvedValue("5511999999999");
});

describe("deterministic initial support greeting", () => {
    const body = "Olá, preciso de ajuda com o iMenu!";
    const generic = "Olá! Como podemos ajudar você hoje?";
    const conversation = {
        id: "conversation-greeting", chat_id: "5511999999999@c.us",
        phone: "5511999999999", customer_name: null, restaurant_id: null,
        mode: "ai", handoff_prompted_at: null,
    };

    test.each([
        ["JOÃO SILVA", "Olá, João! Como podemos ajudar você hoje?"],
        ["Maria Eduarda", "Olá, Maria! Como podemos ajudar você hoje?"],
        ["Bárbara de Souza", "Olá, Bárbara! Como podemos ajudar você hoje?"],
        ["Renata", "Olá, Renata! Como podemos ajudar você hoje?"],
        ["Saborosas Massa", generic],
        ["Pizzaria do João", generic],
        ["Ana Doces", generic],
        ["Maria Bonita", generic],
        ["Carlos Sabores", generic],
        ["Silva", generic],
        ["Contato", generic],
        ["João 123", generic],
        ["Maria 😊", generic],
        [null, generic],
    ])("draft greeting for %s", async (customerName, expected) => {
        (query as jest.Mock).mockImplementation(async (sql: string) => {
            if (sql.startsWith("SELECT phone, chat_id")) return { rows: [conversation], rowCount: 1 };
            if (sql.startsWith("SELECT m.id,m.body,c.customer_name")) {
                return { rows: [{ id: "inbound", body, customer_name: customerName }], rowCount: 1 };
            }
            return { rows: [], rowCount: 0 };
        });

        const { generateSupportReplyDraft } = await import("./supportWhatsApp");
        await expect(generateSupportReplyDraft(conversation.id)).resolves.toBe(expected);
        expect(generateSupportReply).not.toHaveBeenCalled();
        expect(sendWahaText).not.toHaveBeenCalled();
    });

    test("automatically sends a generic greeting for a restaurant profile without invoking AI", async () => {
        const messageId = "provider-greeting";
        (sendWahaText as jest.Mock).mockResolvedValue(undefined);
        (query as jest.Mock).mockImplementation(async (sql: string) => {
            if (sql.startsWith("SELECT phone FROM support_conversations")) return { rows: [{ phone: conversation.phone }], rowCount: 1 };
            if (sql.includes("bool_or(blocked_handoff)")) return { rows: [{ blacklisted: false, blocked_handoff: false }], rowCount: 1 };
            if (sql.includes("SELECT id, chat_id, phone") || sql.startsWith("UPDATE support_conversations SET phone")) return { rows: [conversation], rowCount: 1 };
            if (sql.startsWith("SELECT mode, last_inbound_at")) return { rows: [conversation], rowCount: 1 };
            if (sql.startsWith("SELECT provider_message_id FROM support_messages")) return { rows: [{ provider_message_id: messageId }], rowCount: 1 };
            if (sql.startsWith("SELECT phone, chat_id")) return { rows: [conversation], rowCount: 1 };
            if (sql.startsWith("INSERT INTO support_messages") && sql.includes("'outbound'")) return { rows: [{ id: "outbound" }], rowCount: 1 };
            return { rows: [], rowCount: 0 };
        });

        const { processSupportIncomingWhatsAppMessage } = await import("./supportWhatsApp");
        await processSupportIncomingWhatsAppMessage({
            sessionName: "imenu-support", chatId: conversation.chat_id, body, hasMedia: false,
            messageId, customerName: "Saborosas Massa", botEnabled: true,
        });
        expect(sendWahaText).toHaveBeenCalledWith("imenu-support", conversation.chat_id, generic, { reportFailure: false });
        expect(generateSupportReply).not.toHaveBeenCalled();
        expect(classifySupportFollowup).not.toHaveBeenCalled();
        expect(query).toHaveBeenCalledWith(expect.stringContaining("'outbound'"),
            [conversation.id, generic, `${messageId}:greeting`, null, null, null]);
    });
});

describe("failed WhatsApp Support greetings", () => {
    const greeting = {
        id: "greeting", conversation_id: "conversation", chat_id: "5511999999999@c.us",
        body: "Hello!", dedupe_key: "message:greeting", eligible: true,
        created_at: "2026-12-29T16:28:15Z", inbound_at: "2026-12-29T16:28:13Z",
        error: "[Saudação: primeira tentativa] Timeout",
    };

    function useGreeting({ candidate = greeting, replied = false, claim = true } = {}) {
        jest.mocked(query).mockImplementation(async (sql) => {
            if (sql.includes("SELECT g.id, g.conversation_id")) return { rows: [candidate], rowCount: 1 };
            if (sql.includes("AS replied")) return { rows: [{ replied }], rowCount: 1 };
            if (sql.startsWith("SELECT phone, chat_id")) {
                return { rows: [{ phone: "5511999999999", chat_id: candidate.chat_id }], rowCount: 1 };
            }
            if (sql.includes("SELECT id, body, send_status")) {
                return { rows: [{ id: candidate.id, body: candidate.body, send_status: "failed" }], rowCount: 1 };
            }
            if (sql.includes("UPDATE support_messages g SET error")) return { rows: [], rowCount: Number(claim) };
            return { rows: [], rowCount: 0 };
        });
    }

    beforeEach(() => {
        jest.mocked(findWahaSentTextSince).mockResolvedValue(null);
        jest.mocked(sendWahaText).mockResolvedValue(undefined);
        jest.mocked(recordDevAlert).mockResolvedValue({ phoneNotified: true, deliveryError: null });
    });

    test("records the first failed send for recovery without ringing", async () => {
        useGreeting();
        jest.mocked(sendWahaText).mockRejectedValueOnce(new Error("Timeout"));
        await expect(sendTrackedSupportText({
            conversationId: greeting.conversation_id, sessionName: "imenu-support", chatId: greeting.chat_id,
            text: greeting.body, dedupeKey: greeting.dedupe_key, greetingAttempt: "initial",
        })).resolves.toBe(false);
        expect(query).toHaveBeenCalledWith(expect.stringContaining("SET send_status = 'failed'"), [greeting.id, greeting.error]);
        expect(sendWahaText).toHaveBeenCalledTimes(1);
        expect(recordDevAlert).not.toHaveBeenCalled();
    });

    test("drops recovery when a newer reply was sent", async () => {
        useGreeting({ replied: true });
        await recoverFailedSupportGreetings();
        expect(query).toHaveBeenCalledWith(expect.stringContaining("SET error = $3"), [greeting.id, greeting.error, "Timeout"]);
        expect(findWahaSentTextSince).not.toHaveBeenCalled();
        expect(sendWahaText).not.toHaveBeenCalled();
        expect(recordDevAlert).not.toHaveBeenCalled();
    });

    test("does not resend a greeting confirmed by WAHA history", async () => {
        useGreeting();
        jest.mocked(findWahaSentTextSince).mockResolvedValueOnce({
            id: "sent", timestamp: 1798561696, fromMe: true, body: greeting.body,
        });
        await recoverFailedSupportGreetings();
        expect(query).toHaveBeenCalledWith(expect.stringContaining("SET send_status = 'sent'"), [greeting.id, greeting.error, 1798561696]);
        expect(sendWahaText).not.toHaveBeenCalled();
        expect(recordDevAlert).not.toHaveBeenCalled();
    });

    test("defers a retry when WAHA history is unavailable", async () => {
        useGreeting();
        jest.mocked(findWahaSentTextSince).mockRejectedValueOnce(new Error("History unavailable"));
        const warn = jest.spyOn(console, "warn").mockImplementation(() => {});
        try {
            await recoverFailedSupportGreetings();
        } finally {
            warn.mockRestore();
        }
        expect(query).not.toHaveBeenCalledWith(expect.stringContaining("SET error"), expect.anything());
        expect(sendWahaText).not.toHaveBeenCalled();
        expect(recordDevAlert).not.toHaveBeenCalled();
    });

    test("claims one retry and stays quiet if the send succeeds", async () => {
        useGreeting();
        await recoverFailedSupportGreetings();
        expect(sendWahaText).toHaveBeenCalledTimes(1);
        expect(sendWahaText).toHaveBeenCalledWith("imenu-support", greeting.chat_id, greeting.body, { reportFailure: false });
        expect(recordDevAlert).not.toHaveBeenCalled();
    });

    test("does not send while another worker owns the retry", async () => {
        useGreeting({ claim: false });
        await recoverFailedSupportGreetings();
        expect(sendWahaText).not.toHaveBeenCalled();
        expect(recordDevAlert).not.toHaveBeenCalled();
    });

    test("rings after the retry fails and the conversation is still unanswered", async () => {
        useGreeting();
        jest.mocked(sendWahaText).mockRejectedValueOnce(new Error("Second timeout"));
        await recoverFailedSupportGreetings();
        const error = "[Saudação: segunda tentativa] Second timeout";
        expect(query).toHaveBeenCalledWith(expect.stringContaining("SET send_status = 'failed'"), [greeting.id, error]);
        expect(recordDevAlert).not.toHaveBeenCalled();

        useGreeting({ candidate: { ...greeting, error } });
        await recoverFailedSupportGreetings();
        expect(sendWahaText).toHaveBeenCalledTimes(1);
        expect(recordDevAlert).toHaveBeenCalledTimes(1);
        expect(recordDevAlert).toHaveBeenCalledWith(expect.objectContaining({ trigger: "alarm", deliveryKey: "waha:support-greeting:greeting" }));
    });
});

describe("WhatsApp session alarms", () => {
    const url = process.env.IMENU_SUPPORT_PUBLIC_URL;
    const connection = {
        id: "default",
        session_name: "imenu-support",
        desired_state: "connected",
        last_connected_at: "2026-11-15T11:00:00Z",
        last_restart_at: new Date().toISOString(),
    } as SupportConnectionRow;

    beforeEach(() => {
        process.env.IMENU_SUPPORT_PUBLIC_URL = "https://www.imenuapp.com.br";
        (query as jest.Mock).mockResolvedValue({ rows: [], rowCount: 1 });
    });

    afterEach(() => {
        if (url === undefined) delete process.env.IMENU_SUPPORT_PUBLIC_URL;
        else process.env.IMENU_SUPPORT_PUBLIC_URL = url;
    });

    test.each([
        ["imenu-support", "FAILED", "Suporte"],
        ["imenu-blast", "STOPPED", "Blast"],
        ["imenu-blast", "SCAN_QR_CODE", "Blast"],
    ])("alarms for %s in %s using a session-specific incident", async (session_name, status, label) => {
        await handleSupportSessionStatus({ connection: { ...connection, session_name }, status, statusData: null });
        expect(recordDevAlert).toHaveBeenCalledWith(expect.objectContaining({
            title: `WhatsApp ${label} desconectado`,
            severity: "critical",
            trigger: "alarm",
            incidentKey: `waha:session:${session_name}`,
        }));
        if (status === "SCAN_QR_CODE") expect(getWahaQrCode).toHaveBeenCalledWith(session_name);
    });

    test("resolves the incident when the session reconnects", async () => {
        await handleSupportSessionStatus({ connection, status: "WORKING", statusData: null });
        expect(resolveDevIncident).toHaveBeenCalledWith("waha:session:imenu-support");
        expect(recordDevAlert).not.toHaveBeenCalled();
    });

    test("suppresses the alarm for initial pairing, intentional disconnect, and preview", async () => {
        await handleSupportSessionStatus({ connection: { ...connection, last_connected_at: null }, status: "SCAN_QR_CODE", statusData: null });
        await handleSupportSessionStatus({ connection: { ...connection, desired_state: "disconnected" }, status: "STOPPED", statusData: null });
        process.env.IMENU_SUPPORT_PUBLIC_URL = "https://preview.imenuapp.com.br";
        await handleSupportSessionStatus({ connection, status: "FAILED", statusData: null });
        expect(recordDevAlert).not.toHaveBeenCalled();
    });
});

test("only expires human handoffs after the first human reply", async () => {
    (query as jest.Mock).mockResolvedValue({ rows: [], rowCount: 0 });

    await releaseExpiredSupportHandoffs("5511999999999@c.us");

    const [sql, params] = (query as jest.Mock).mock.calls[0];
    expect(sql).toContain("AND (ai_paused_until IS NULL OR ai_paused_until <= NOW())");
    expect(sql).toContain("AND last_human_reply_at IS NOT NULL");
    expect(sql).toContain("human_started_at <= NOW() - INTERVAL '12 hours'");
    expect(sql).toContain("last_human_reply_at <= NOW() - INTERVAL '30 minutes'");
    expect(params).toEqual(["5511999999999@c.us"]);
});

test("manual WhatsApp replies start the handoff timer on the first reply", async () => {
    (query as jest.Mock).mockResolvedValue({ rows: [{ id: "conversation" }], rowCount: 1 });

    await markSupportHumanTakeover({ sessionName: "imenu-support", chatId: "5511999999999@c.us" });

    const [sql] = (query as jest.Mock).mock.calls[0];
    expect(sql).toMatch(/human_started_at = CASE\s+WHEN mode = 'human'\s+AND human_started_at IS NOT NULL\s+AND last_human_reply_at IS NOT NULL\s+AND human_started_at > NOW\(\) - INTERVAL '12 hours'\s+THEN human_started_at\s+ELSE NOW\(\)/);
});

test("secondary WhatsApp accepts sent 20:00 recovery blasts and ordinary blasts", async () => {
    (query as jest.Mock).mockResolvedValue({ rows: [{ id: 1 }], rowCount: 1 });

    await expect(isSecondaryBlastRecipient({
        sessionName: "imenu-blast",
        chatId: "5511999999999@s.whatsapp.net",
    })).resolves.toBe(true);

    const [sql, params] = (query as jest.Mock).mock.calls[0];
    expect(sql).toContain("status = 'sent'");
    expect(sql).toContain("dedupe_key LIKE 'support:bulk:blast:%'");
    expect(sql).toContain("dedupe_key LIKE 'support:bulk:abandoned:%'");
    expect(sql).not.toContain("dedupe_key LIKE 'support:bulk:%'");
    expect(sql).toContain("dedupe_key LIKE 'support:payout:%'");
    expect(sql).toContain("support_blast_recipients");
    expect(sql).toContain("c.sender = 'blast'");
    expect(sql).toContain("support_conversations");
    expect(params).toHaveLength(3);
    expect(params[0]).toContain("5511999999999@c.us");
    expect(params[1]).toContain("5511999999999");
    expect(params[2]).toBe("imenu-blast:5511999999999@s.whatsapp.net");
});

test("secondary WhatsApp rejects a contact without any qualifying sent blast", async () => {
    (query as jest.Mock).mockResolvedValue({ rows: [], rowCount: 0 });

    await expect(isSecondaryBlastRecipient({
        sessionName: "imenu-blast",
        chatId: "5511999999999@c.us",
    })).resolves.toBe(false);
});

test("secondary WhatsApp recognizes a recipient from a resolved LID", async () => {
    (resolveWahaChatPhone as jest.Mock).mockResolvedValue("5511999999999");
    (query as jest.Mock).mockResolvedValue({ rows: [{ id: 1 }], rowCount: 1 });

    await expect(isSecondaryBlastRecipient({
        sessionName: "imenu-blast",
        chatId: "123456789@lid",
    })).resolves.toBe(true);

    const [, params] = (query as jest.Mock).mock.calls[0];
    expect(params[0]).toContain("5511999999999@c.us");
});

test("keeps an established LID conversation eligible after the outbound history cleanup", async () => {
    (resolveWahaChatPhone as jest.Mock).mockResolvedValue("5581992345056");
    (query as jest.Mock).mockResolvedValue({ rows: [{ id: 1 }], rowCount: 1 });

    await expect(isSecondaryBlastRecipient({
        sessionName: "imenu-blast",
        chatId: "209862940172373@lid",
    })).resolves.toBe(true);

    const [, params] = (query as jest.Mock).mock.calls[0];
    expect(params[1]).toContain("5581992345056");
    expect(params[2]).toBe("imenu-blast:209862940172373@lid");
});


describe("approved draft delivery",()=>{
 const input={conversationId:"conversation",sessionName:"imenu-support",chatId:"5511999999999@c.us",text:"Resposta revisada",dedupeKey:"support:draft:id",replaceUnsentText:true};
 function mockDelivery(status:string|null){
  (query as jest.Mock).mockImplementation(async(sql:string)=>{
   if(sql.startsWith("SELECT phone, chat_id"))return {rows:[{phone:"5511999999999",blacklisted:false}],rowCount:1};
   if(sql.includes("WHERE blacklisted"))return {rows:[],rowCount:0};
   if(sql.startsWith("SELECT id, body, send_status"))return {rows:status?[{id:"message",body:"Texto anterior",send_status:status}]:[],rowCount:status?1:0};
   return {rows:[{id:"message"}],rowCount:1};
  });
  (sendWahaText as jest.Mock).mockResolvedValue(undefined);
 }
 test.each([null,"failed"])("sends and records latest saved text after status %s",async status=>{
  mockDelivery(status);
  await expect(sendTrackedSupportText(input)).resolves.toBe(true);
  expect(sendWahaText).toHaveBeenCalledWith(input.sessionName,input.chatId,input.text);
  expect(query).toHaveBeenCalledWith(expect.stringContaining("send_status = 'sent'"),["message"]);
  if(status)expect(query).toHaveBeenCalledWith(expect.stringContaining("SET body=$2"),["message",input.text]);
 });
 test.each([
  ["support:human:id", null, true],
  ["support:draft:id", null, true],
  ["inbound:ai", "gpt-test", false],
  ["inbound:greeting", null, false],
 ])("records human activity only for human sends (%s)",async(dedupeKey,model,expected)=>{
  mockDelivery(null);
  await expect(sendTrackedSupportText({...input,dedupeKey,model})).resolves.toBe(true);
  expect(query).toHaveBeenCalledWith(expect.stringContaining("last_human_reply_at = CASE WHEN mode = 'human' AND $2::boolean THEN NOW() ELSE last_human_reply_at END"),[input.conversationId,expected]);
  const activityWrite=(query as jest.Mock).mock.calls.find(([sql])=>String(sql).includes("last_human_reply_at = CASE"));
  expect(activityWrite?.[0]).not.toContain("ai_paused_until");
  expect(activityWrite?.[0]).toMatch(/human_started_at = CASE\s+WHEN mode = 'human' AND \$2::boolean AND last_human_reply_at IS NULL THEN NOW\(\)\s+ELSE human_started_at/);
 });
 test("a delivered approval is not resent after retry",async()=>{
  mockDelivery("sent");
  await expect(sendTrackedSupportText(input)).resolves.toBe(true);
  expect(sendWahaText).not.toHaveBeenCalled();
  expect(query).not.toHaveBeenCalledWith(expect.stringContaining("last_human_reply_at = CASE"),expect.anything());
 });
 test("a delivered introduction stays sent even if the subsequent human activity write fails", async () => {
  mockDelivery(null);
  const mock = query as jest.Mock;
  const delivery = mock.getMockImplementation()!;
  mock.mockImplementation(async (sql: string) => {
   if (sql.includes("last_human_reply_at = CASE")) throw new Error("activity unavailable");
   return delivery(sql);
  });
  const intro = { ...input, dedupeKey: "support:human:intro", humanIntroduction: true };
  await expect(sendTrackedSupportText(intro)).rejects.toThrow("activity unavailable");
  expect(sendWahaText).toHaveBeenCalledTimes(1);
  expect(query).toHaveBeenCalledWith(expect.stringContaining("send_status = 'sent'"), ["message"]);
  expect(query).not.toHaveBeenCalledWith(expect.stringContaining("send_status = 'failed'"), expect.anything());
 });
 test("an ambiguous pending introduction cannot be sent again on retry", async () => {
  mockDelivery("pending");
  const intro = { ...input, dedupeKey: "support:human:intro", humanIntroduction: true };
  await expect(sendTrackedSupportText(intro)).rejects.toThrow();
  expect(sendWahaText).not.toHaveBeenCalled();
 });
 test("provider failure is tracked and propagated to the review action",async()=>{
  mockDelivery(null);
  (sendWahaText as jest.Mock).mockRejectedValue(new Error("offline"));
  await expect(sendTrackedSupportText(input)).rejects.toThrow("offline");
  expect(query).toHaveBeenCalledWith(expect.stringContaining("send_status = 'failed'"),["message","offline"]);
  expect(query).not.toHaveBeenCalledWith(expect.stringContaining("last_human_reply_at = CASE"),expect.anything());
 });
});

test("excluded blast contact still accepts incoming messages for history", async () => {
    (isSupportContactExcluded as jest.Mock).mockResolvedValue(true);
    await expect(isSecondaryBlastRecipient({
        sessionName: "imenu-blast", chatId: "99389989204047@lid",
    })).resolves.toBe(true);
    expect(query).not.toHaveBeenCalled();
});

test("excluded blacklisted contact saves incoming history but never sends replies", async () => {
    const { processSupportIncomingWhatsAppMessage } = await import("./supportWhatsApp");
    (isSupportContactExcluded as jest.Mock).mockResolvedValue(true);
    const row = {
        id: "conversation-test", chat_id: "imenu-blast:99389989204047@lid",
        phone: "5511988576886", customer_name: null, restaurant_id: "restaurant-test",
        mode: "human", handoff_prompted_at: null,
    };
    (query as jest.Mock).mockImplementation(async (sql: string) => {
        if (sql.startsWith("SELECT phone FROM support_conversations")) return { rows: [{ phone: row.phone }], rowCount: 1 };
        if (sql.includes("bool_or(blocked_handoff)")) return { rows: [{ blacklisted: true, blocked_handoff: true }], rowCount: 1 };
        if (sql.includes("SELECT id, chat_id, phone") && sql.includes("support_conversations")) return { rows: [row], rowCount: 1 };
        if (sql.startsWith("UPDATE support_conversations SET phone")) return { rows: [row], rowCount: 1 };
        return { rows: [], rowCount: 0 };
    });
    await processSupportIncomingWhatsAppMessage({
        sessionName: "imenu-blast", chatId: "99389989204047@lid",
        body: "mensagem recebida", hasMedia: false, messageId: "provider-1",
        customerName: null, botEnabled: true,
    });
    expect(query).toHaveBeenCalledWith(
        expect.stringContaining("INSERT INTO support_messages"),
        [row.id, "mensagem recebida", "imenu-blast:provider-1"],
    );
    expect(sendWahaText).not.toHaveBeenCalled();
});

describe("short confirmation while human handoff is pending", () => {
    const conversation = {
        id: "conversation-handoff", chat_id: "5511999999999@c.us",
        phone: "5511999999999", customer_name: null, restaurant_id: null,
        mode: "ai" as const, handoff_prompted_at: "2026-11-10T20:28:09Z",
    };
    const incoming = {
        sessionName: "imenu-support",
        chatId: conversation.chat_id,
        body: "sim",
        hasMedia: false,
        messageId: "provider-second-sim",
        customerName: null,
        botEnabled: true,
    };

    test.each([
        [true, true],
        [false, false],
    ])("pending handoff=%s: second 'sim' reaches AI=%s", async (pending, reachesAi) => {
        (generateSupportReply as jest.Mock).mockResolvedValue({
            text: "Encaminhamento confirmado.",
            handoffState: "handed_off",
            model: "test-model",
            inputTokens: 5,
            outputTokens: 5,
        });
        (sendWahaText as jest.Mock).mockResolvedValue(undefined);
        (query as jest.Mock).mockImplementation(async (sql: string) => {
            if (sql.startsWith("SELECT phone FROM support_conversations")) return { rows: [{ phone: conversation.phone }], rowCount: 1 };
            if (sql.includes("bool_or(blocked_handoff)")) return { rows: [{ blacklisted: false, blocked_handoff: false }], rowCount: 1 };
            if (sql.includes("SELECT id, chat_id, phone") && sql.includes("support_conversations"))
                return { rows: [{ ...conversation, handoff_prompted_at: pending ? conversation.handoff_prompted_at : null }], rowCount: 1 };
            if (sql.startsWith("UPDATE support_conversations SET phone"))
                return { rows: [{ ...conversation, handoff_prompted_at: pending ? conversation.handoff_prompted_at : null }], rowCount: 1 };
            if (sql.startsWith("SELECT mode, last_inbound_at::text AS last_inbound_at, handoff_prompted_at"))
                return { rows: [{ mode: "ai", last_inbound_at: "2026-11-10T20:28:39Z",
                    handoff_prompted_at: pending ? conversation.handoff_prompted_at : null }], rowCount: 1 };
            if (sql.startsWith("SELECT provider_message_id FROM support_messages"))
                return { rows: [{ provider_message_id: incoming.messageId }], rowCount: 1 };
            // Model the historical bug: a previous "sim" was already answered.
            if (sql.includes("AS already_answered"))
                return { rows: [{ already_answered: true }], rowCount: 1 };
            if (sql.startsWith("SELECT phone, chat_id"))
                return { rows: [{ phone: conversation.phone, blacklisted: false }], rowCount: 1 };
            if (sql.startsWith("INSERT INTO support_messages") && sql.includes("'outbound'"))
                return { rows: [{ id: "outbound-message" }], rowCount: 1 };
            return { rows: [], rowCount: 0 };
        });

        const { processSupportIncomingWhatsAppMessage } = await import("./supportWhatsApp");
        await processSupportIncomingWhatsAppMessage(incoming);

        expect((generateSupportReply as jest.Mock).mock.calls.length > 0).toBe(reachesAi);
        expect((sendWahaText as jest.Mock).mock.calls.length > 0).toBe(reachesAi);
        const repeatedChecks = (query as jest.Mock).mock.calls.filter(([sql]) =>
            sql.includes("AS already_answered"));
        expect(repeatedChecks).toHaveLength(pending ? 0 : 1);
        expect(query).toHaveBeenCalledWith(
            expect.stringContaining("ON CONFLICT (provider_message_id)"),
            [conversation.id, "sim", incoming.messageId],
        );
    });
});

test.each([
    ["reported delivery fee mismatch","Ja configurei a minha entrega é grátis, e no site aparece grátis porem quando o cliente pergunta no WhatsApp diz que a taxa é 5,00"],
    ["generic pricing","O iMenu é grátis?"],
    ["ordinary support","Preciso de ajuda com meu cardápio"],
])("routes %s to AI and preserves PostgreSQL microseconds when classifying its reply", async (_case, body) => {
    const inboundAt = "2026-11-10 17:45:01.576728+00";
    const conversation = {
        id: "conversation-followup", chat_id: "5511999999999@c.us",
        phone: "5511999999999", customer_name: null, restaurant_id: null,
        mode: "ai" as const, handoff_prompted_at: null,
    };
    const messageId = "provider-followup-1";
    (generateSupportReply as jest.Mock).mockResolvedValue({
        text: "Qual parte do cardápio precisa de ajuda?", handoffState: null,
        model: "test-model", inputTokens: 5, outputTokens: 8,
    });
    (classifySupportFollowup as jest.Mock).mockResolvedValue("awaiting_customer");
    (sendWahaText as jest.Mock).mockResolvedValue({ id: "sent" });
    (query as jest.Mock).mockImplementation(async (sql: string, params?: unknown[]) => {
        if (sql.startsWith("SELECT phone FROM support_conversations"))
            return { rows: [{ phone: conversation.phone }], rowCount: 1 };
        if (sql.includes("bool_or(blocked_handoff)"))
            return { rows: [{ blacklisted: false, blocked_handoff: false }], rowCount: 1 };
        if (sql.startsWith("SELECT id, chat_id, phone") && sql.includes("support_conversations"))
            return { rows: [conversation], rowCount: 1 };
        if (sql.startsWith("UPDATE support_conversations SET phone"))
            return { rows: [conversation], rowCount: 1 };
        if (sql.startsWith("SELECT mode, last_inbound_at")) {
            // Emulate node-postgres: timestamptz -> Date truncates microseconds;
            // ::text returns all six digits and allows the atomic equality check.
            const precise = sql.includes("last_inbound_at::text AS last_inbound_at");
            return { rows: [{
                mode: "ai",
                last_inbound_at: precise ? inboundAt : new Date(inboundAt).toISOString(),
                handoff_prompted_at: null,
            }], rowCount: 1 };
        }
        if (sql.startsWith("SELECT provider_message_id FROM support_messages"))
            return { rows: [{ provider_message_id: messageId }], rowCount: 1 };
        if (sql.startsWith("SELECT phone, chat_id"))
            return { rows: [{ phone: conversation.phone, blacklisted: false }], rowCount: 1 };
        if (sql.startsWith("SELECT id, body, send_status"))
            return { rows: [], rowCount: 0 };
        if (sql.startsWith("INSERT INTO support_messages") && sql.includes("'outbound'"))
            return { rows: [{ id: "outbound-followup" }], rowCount: 1 };
        if (sql.includes("SET followup_state = $3")) {
            return { rows: [], rowCount: params?.[1] === inboundAt ? 1 : 0 };
        }
        return { rows: [], rowCount: 0 };
    });

    const { processSupportIncomingWhatsAppMessage } = await import("./supportWhatsApp");
    await processSupportIncomingWhatsAppMessage({
        sessionName: "imenu-support", chatId: conversation.chat_id,
        body, hasMedia: false,
        messageId, customerName: null, botEnabled: true,
    });

    expect(generateSupportReply).toHaveBeenCalledTimes(1);
    expect(generateSupportReply).toHaveBeenCalledWith(conversation.id);
    expect(sendWahaText).toHaveBeenCalledTimes(1);
    expect(sendWahaText).toHaveBeenCalledWith("imenu-support", conversation.chat_id, "Qual parte do cardápio precisa de ajuda?");
    expect(classifySupportFollowup).toHaveBeenCalledWith(conversation.id);
    const stateRead = (query as jest.Mock).mock.calls.find(([sql]) =>
        String(sql).startsWith("SELECT mode, last_inbound_at"));
    expect(stateRead?.[0]).toContain("last_inbound_at::text AS last_inbound_at");
    const classificationWrite = (query as jest.Mock).mock.calls.find(([sql]) =>
        String(sql).includes("SET followup_state = $3"));
    expect(classificationWrite?.[1]).toEqual([conversation.id, inboundAt, "awaiting_customer"]);
});

test("an AI loop stop sends no message and schedules no follow-up", async () => {
    const conversation = {
        id: "conversation-loop", chat_id: "5511999999999@c.us",
        phone: "5511999999999", customer_name: null, restaurant_id: null,
        mode: "ai" as const, handoff_prompted_at: null,
    };
    const incomingId = "provider-loop-message";
    (generateSupportReply as jest.Mock).mockResolvedValue({
        text: "", skipReply: true, handoffState: null,
        model: "test-model", inputTokens: 7, outputTokens: 1,
    });
    (query as jest.Mock).mockImplementation(async (sql: string) => {
        if (sql.startsWith("SELECT phone FROM support_conversations"))
            return { rows: [{ phone: conversation.phone }], rowCount: 1 };
        if (sql.includes("bool_or(blocked_handoff)"))
            return { rows: [{ blacklisted: false, blocked_handoff: false }], rowCount: 1 };
        if (sql.startsWith("SELECT id, chat_id, phone"))
            return { rows: [conversation], rowCount: 1 };
        if (sql.startsWith("UPDATE support_conversations SET phone"))
            return { rows: [conversation], rowCount: 1 };
        if (sql.startsWith("SELECT mode, last_inbound_at"))
            return { rows: [{ mode: "ai", last_inbound_at: new Date().toISOString(), handoff_prompted_at: null }], rowCount: 1 };
        if (sql.startsWith("SELECT provider_message_id FROM support_messages"))
            return { rows: [{ provider_message_id: incomingId }], rowCount: 1 };
        if (sql.startsWith("SELECT phone, chat_id"))
            return { rows: [{ phone: conversation.phone, blacklisted: false }], rowCount: 1 };
        if (sql.includes("WHERE blacklisted"))
            return { rows: [], rowCount: 0 };
        return { rows: [], rowCount: 0 };
    });

    const { processSupportIncomingWhatsAppMessage } = await import("./supportWhatsApp");
    await processSupportIncomingWhatsAppMessage({
        sessionName: "imenu-support", chatId: conversation.chat_id,
        body: "Mensagem automática de outro bot", hasMedia: false,
        messageId: incomingId, customerName: null, botEnabled: true,
    });

    expect(generateSupportReply).toHaveBeenCalledWith(conversation.id);
    expect(sendWahaText).not.toHaveBeenCalled();
    expect(classifySupportFollowup).not.toHaveBeenCalled();
    expect((query as jest.Mock).mock.calls.some(([sql]) =>
        /INSERT INTO support_messages\s*\([^)]*\)\s*VALUES\s*\(\$1,\s*'outbound'/.test(String(sql))
    )).toBe(false);
});

test("a newly blacklisted conversation cannot send a tracked reply", async () => {
    (query as jest.Mock).mockResolvedValue({ rows: [{ phone: "5511999999999", chat_id: "5511999999999@c.us" }], rowCount: 1 });
    (isSupportContactExcluded as jest.Mock).mockResolvedValue(true);
    await expect(sendTrackedSupportText({
        conversationId: "test", sessionName: "imenu-support",
        chatId: "5511999999999@c.us", text: "Teste", dedupeKey: "test",
    })).resolves.toBe(false);
    expect(sendWahaText).not.toHaveBeenCalled();
});


test("retains an incoming attachment during human support without invoking AI or sending",async()=>{
    const row={id:"conversation-media",chat_id:"5511999999999@c.us",phone:"5511999999999",
        customer_name:null,restaurant_id:"restaurant-test",mode:"human",handoff_prompted_at:null};
    const data=Buffer.from("fixture");
    (getWahaMessageMedia as jest.Mock).mockResolvedValue({data,mimetype:"image/png",filename:"fixture.png"});
    (query as jest.Mock).mockImplementation(async(sql:string)=>{
        if(sql.startsWith("SELECT phone FROM support_conversations"))return {rows:[{phone:row.phone}],rowCount:1};
        if(sql.includes("bool_or(blocked_handoff)"))return {rows:[{blacklisted:false,blocked_handoff:false}],rowCount:1};
        if(sql.includes("SELECT id, chat_id, phone")&&sql.includes("support_conversations"))return {rows:[row],rowCount:1};
        if(sql.startsWith("UPDATE support_conversations SET phone"))return {rows:[row],rowCount:1};
        return {rows:[],rowCount:1};
    });
    const {processSupportIncomingWhatsAppMessage}=await import("./supportWhatsApp");
    await processSupportIncomingWhatsAppMessage({sessionName:"imenu-support",chatId:row.chat_id,body:"",hasMedia:true,
        messageId:"provider-media",customerName:null,botEnabled:true});
    expect(query).toHaveBeenCalledWith(expect.stringContaining("INSERT INTO support_messages"),[row.id,"[Mídia enviada]","provider-media"]);
    expect(query).toHaveBeenCalledWith(expect.stringContaining("INTERVAL '24 hours'"),[row.id,"provider-media",data,"image/png","fixture.png",""]);
    expect(generateSupportReply).not.toHaveBeenCalled();
    expect(sendWahaText).not.toHaveBeenCalled();
});
