import { createHmac } from "node:crypto";
import { after, NextRequest } from "next/server";
import { POST } from "./route";
import { query } from "@/lib/database/sql";
import { isAutomaticOwnerMessage, markOwnerTookOverConversation, processIncomingWhatsAppMessage, processWhatsAppMenuVoteFailed } from "@/lib/services/whatsappAutomation";
import { processSupportIncomingWhatsAppMessage } from "@/lib/services/supportWhatsApp";
import { reportOfficialWahaFailure, resolveOfficialWahaFailure } from "@/lib/services/wahaAlerts";

jest.mock("next/server", () => ({ ...jest.requireActual("next/server"), after: jest.fn() }));
jest.mock("@/lib/database/sql", () => ({ query: jest.fn() }));
jest.mock("@/lib/database/supabaseServerClient", () => ({
    createSupabaseServerClient: () => ({
        from: () => ({
            select: () => ({ eq: () => ({ maybeSingle: async () => ({
                data: { restaurant_id: "10000000-0000-4000-8000-000000000001", desired_state: "connected" },
                error: null,
            }) }) }),
        }),
    }),
}));
jest.mock("@/lib/services/wahaClient", () => ({
    getWahaWebhookHmacKey: () => "test-key",
    SUPPORT_WAHA_SESSION_NAME: "imenu-support",
    BLAST_WAHA_SESSION_NAME: "imenu-blast",
    WAHA_WEBHOOK_RETRIES: 6,
}));
jest.mock("@/lib/services/whatsappAutomation", () => ({
    isRecentWahaMessage: (timestamp: number) => Date.now() - timestamp * 1000 < 300000,
    processIncomingWhatsAppMessage: jest.fn(),
    processWhatsAppMenuVoteFailed: jest.fn(),
    markOwnerTookOverConversation: jest.fn(),
    isAutomaticOwnerMessage: jest.fn(),
}));
jest.mock("@/lib/services/supportWhatsApp", () => ({
    getSupportConnectionForSession: async () => ({ desired_state: "connected", bot_enabled: true }),
    processSupportIncomingWhatsAppMessage: jest.fn(),
    markSupportHumanTakeover: jest.fn(),
}));
jest.mock("@/lib/services/wahaAlerts", () => ({
    reportOfficialWahaFailure: jest.fn(),
    resolveOfficialWahaFailure: jest.fn(),
    reportWahaClientOutdated: jest.fn(),
}));
jest.mock("@/lib/services/whatsappStorePhone", () => ({}));
jest.mock("@/lib/services/whatsappPairingCleanup", () => ({}));

const db = query as jest.Mock;
const processMessage = processIncomingWhatsAppMessage as jest.Mock;
const result = (rows: unknown[] = []) => ({ rows, rowCount: rows.length });
function request(timestamp = Math.floor(Date.now() / 1000), session = "imenu-test") {
    const body = JSON.stringify({ event: "message", session,
        payload: { id: "test-message", from: "123@c.us", body: "Olá", timestamp } });
    return new NextRequest("https://example.test/api/webhooks/waha", {
        method: "POST", body, headers: {
            "x-webhook-hmac": createHmac("sha512", "test-key").update(body).digest("hex"),
            "x-webhook-hmac-algorithm": "sha512",
        },
    });
}

const pollId = "true_123@lid_menu-id";
const pollRecord = { chat_id: "123@lid", provider_message_id: pollId,
    rows: [{ title: "Ver o cardápio", rowId: "menu_link" }, { title: "Formas de pagamento", rowId: "payment" }] };

function pollRequest(selectedOptions: string[], event = "poll.vote", fromMe = true) {
    const body = JSON.stringify({ event, session: "imenu-test", payload: {
        vote: { id: "false_123@lid_vote-id", from: "123@lid", fromMe: false, selectedOptions, timestamp: Math.floor(Date.now() / 1000) },
        poll: { id: pollId, to: "123@lid", fromMe },
    } });
    return new NextRequest("https://example.test/api/webhooks/waha", { method: "POST", body, headers: {
        "x-webhook-hmac": createHmac("sha512", "test-key").update(body).digest("hex"),
        "x-webhook-hmac-algorithm": "sha512",
    } });
}

beforeEach(() => {
    jest.resetAllMocks();
    jest.spyOn(Math, "random").mockReturnValue(1);
    jest.spyOn(console, "error").mockImplementation(() => undefined);
    jest.spyOn(console, "warn").mockImplementation(() => undefined);
});
afterEach(() => {
    jest.useRealTimers();
    jest.restoreAllMocks();
});

test("a tracked poll selection routes to the corresponding list action once", async () => {
    db.mockResolvedValueOnce(result([pollRecord])).mockResolvedValueOnce(result([{ attempt_count: 1 }])).mockResolvedValueOnce(result())
        .mockResolvedValueOnce(result([pollRecord])).mockResolvedValueOnce(result()).mockResolvedValueOnce(result([{ status: "processed" }]));
    expect((await POST(pollRequest(["Ver o cardápio"]))).status).toBe(200);
    expect(processMessage).toHaveBeenCalledWith(expect.objectContaining({ chatId: "123@lid", body: "menu_link", messageId: `poll-selection:${pollId}` }));
    expect((await POST(pollRequest(["Formas de pagamento"]))).status).toBe(200);
    expect(processMessage).toHaveBeenCalledTimes(1);
});

test("external and untracked polls never activate menu flows", async () => {
    expect(await (await POST(pollRequest(["Ver o cardápio"], "poll.vote", false))).json()).toMatchObject({ ignored: "external_poll" });
    expect(db).not.toHaveBeenCalled();
    db.mockResolvedValueOnce(result()).mockResolvedValueOnce(result());
    expect(await (await POST(pollRequest(["Ver o cardápio"]))).json()).toMatchObject({ ignored: "unknown_poll" });
    expect(processMessage).not.toHaveBeenCalled();
});

test("a vote received while its poll send is being recorded asks WAHA to retry", async () => {
    db.mockResolvedValueOnce(result()).mockResolvedValueOnce(result([{}]));
    expect((await POST(pollRequest(["Ver o cardápio"]))).status).toBe(503);
    expect(processMessage).not.toHaveBeenCalled();
});

test.each([{ selectedOptions: [] }, { selectedOptions: ["Unknown"] }, { selectedOptions: ["Ver o cardápio", "Formas de pagamento"] }])("poll selections must match exactly one stored option ($selectedOptions)", async ({ selectedOptions }) => {
    db.mockResolvedValueOnce(result([pollRecord]));
    expect(await (await POST(pollRequest(selectedOptions))).json()).toMatchObject({ ignored: "invalid_poll_selection" });
    expect(processMessage).not.toHaveBeenCalled();
});

test("a failed vote for a tracked menu can offer the menu again", async () => {
    db.mockResolvedValueOnce(result([pollRecord])).mockResolvedValueOnce(result([{ attempt_count: 1 }])).mockResolvedValueOnce(result());
    expect((await POST(pollRequest([], "poll.vote.failed"))).status).toBe(200);
    expect(processWhatsAppMenuVoteFailed).toHaveBeenCalledWith(expect.objectContaining({ chatId: "123@lid", messageId: `legacy-menu:${pollId}` }));
    expect(processMessage).not.toHaveBeenCalled();
});

test.each([true, false])("only a genuine owner message takes over the bot (automatic=%s)", async automatic => {
    (isAutomaticOwnerMessage as jest.Mock).mockResolvedValue(automatic);
    db.mockResolvedValueOnce(result([{ attempt_count: 1 }])).mockResolvedValueOnce(result());
    const body = JSON.stringify({ event: "message.any", session: "imenu-test",
        payload: { id: "owner-message", fromMe: true, to: "123@c.us", source: "app",
            body: "Caso não respondermos logo pode nos ligar!!!", timestamp: Math.floor(Date.now() / 1000) },
    });
    const response = await POST(new NextRequest("https://example.test/api/webhooks/waha", {
        method: "POST", body, headers: {
            "x-webhook-hmac": createHmac("sha512", "test-key").update(body).digest("hex"),
            "x-webhook-hmac-algorithm": "sha512",
        },
    }));
    expect(response.status).toBe(200);
    expect(markOwnerTookOverConversation).toHaveBeenCalledTimes(automatic ? 0 : 1);
    if (automatic) expect(await response.json()).toMatchObject({ ignored: "automatic_owner_message" });
});

test("a failed attempt returns 503 and a subsequent successful attempt acknowledges delivery", async () => {
    db.mockResolvedValueOnce(result([{ attempt_count: 1 }])).mockResolvedValueOnce(result())
        .mockResolvedValueOnce(result([{ attempt_count: 2 }])).mockResolvedValueOnce(result());
    processMessage.mockRejectedValueOnce(new Error("database timeout")).mockResolvedValueOnce(undefined);
    expect((await POST(request())).status).toBe(503);
    expect(db.mock.calls[1][1]).toEqual(["inbound:imenu-test:test-message", "failed", "database timeout", 1]);
    expect((await POST(request())).status).toBe(200);
    expect(db.mock.calls[3][1]).toEqual(["inbound:imenu-test:test-message", "processed", null, 2]);
    expect(db.mock.calls[0][1][1]).toBe(7);
    expect(after).not.toHaveBeenCalled();
    expect(db.mock.calls[0][0]).toContain("status = 'processing'");
    expect(db.mock.calls[0][0]).toContain("starts_with");
});

test("WAHA can retry through the seventh delivery, then processing stops", async () => {
    processMessage.mockRejectedValue(new Error("database timeout"));
    for (let attempt = 1; attempt < 7; attempt++) {
        db.mockResolvedValueOnce(result([{ attempt_count: attempt }])).mockResolvedValueOnce(result());
        expect((await POST(request())).status).toBe(503);
    }
    db.mockResolvedValueOnce(result([{ attempt_count: 7 }])).mockResolvedValueOnce(result())
        .mockResolvedValueOnce(result()).mockResolvedValueOnce(result([{ status: "failed", attempt_count: 7, active: true }]));
    const response = await POST(request());
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ retry_stopped: true });
    expect((await POST(request())).status).toBe(200);
    expect(processMessage).toHaveBeenCalledTimes(7);
});

test("expired messages do not claim or process", async () => {
    expect((await POST(request(Math.floor(Date.now() / 1000) - 301))).status).toBe(200);
    expect(db).not.toHaveBeenCalled();
    expect(processMessage).not.toHaveBeenCalled();
});

test("a claim timeout never marks another attempt failed", async () => {
    db.mockRejectedValueOnce(new Error("timeout"));
    expect((await POST(request())).status).toBe(503);
    expect(db).toHaveBeenCalledTimes(1);
});

test("an active duplicate waits for WAHA's next delivery", async () => {
    db.mockResolvedValueOnce(result()).mockResolvedValueOnce(result([{ status: "processing", attempt_count: 1, active: true }]));
    expect((await POST(request())).status).toBe(503);
    expect(processMessage).not.toHaveBeenCalled();
});

test("a stale unclaimable event is recorded failed without processing", async () => {
    db.mockResolvedValueOnce(result()).mockResolvedValueOnce(result([{ status: "processing", attempt_count: 7, active: false }]))
        .mockResolvedValueOnce(result());
    expect((await POST(request())).status).toBe(200);
    expect(db.mock.calls[2][0]).toContain("SET status = 'failed'");
    expect(processMessage).not.toHaveBeenCalled();
});

function runStatusRetries() {
    expect(after).toHaveBeenCalledTimes(1);
    const [callback] = jest.mocked(after).mock.calls[0];
    if (typeof callback !== "function") throw new Error("Expected post-response callback");
    return callback();
}

test("a completed message is acknowledged and protected beyond the lease while its status retries", async () => {
    jest.useFakeTimers();
    db.mockResolvedValueOnce(result([{ attempt_count: 1 }]));
    for (let i = 0; i < 5; i++) db.mockRejectedValueOnce(new Error("timeout"));
    db.mockResolvedValueOnce(result());
    expect((await POST(request())).status).toBe(200);
    const retries = runStatusRetries();
    for (const delay of [5000, 10000, 20000, 40000, 80000]) {
        const calls = db.mock.calls.length;
        await jest.advanceTimersByTimeAsync(delay - 1);
        expect(db).toHaveBeenCalledTimes(calls);
        if (delay === 80000) expect((await POST(request())).status).toBe(503);
        await jest.advanceTimersByTimeAsync(1);
        expect(db).toHaveBeenCalledTimes(calls + 1);
        expect(db.mock.calls[calls][1]).toEqual(["inbound:imenu-test:test-message", "processed", null, 1]);
    }
    await retries;
    db.mockResolvedValueOnce(result()).mockResolvedValueOnce(result([{ status: "processed" }]));
    expect(await (await POST(request())).json()).toMatchObject({ duplicate: true });
    expect(processMessage).toHaveBeenCalledTimes(1);
});

test("late failure writes target only the original attempt and stop after recovery", async () => {
    jest.useFakeTimers();
    db.mockResolvedValueOnce(result([{ attempt_count: 1 }])).mockRejectedValueOnce(new Error("timeout"))
        .mockResolvedValueOnce(result([{ attempt_count: 2 }])).mockResolvedValueOnce(result()).mockResolvedValueOnce(result());
    processMessage.mockRejectedValueOnce(new Error("original failure")).mockResolvedValueOnce(undefined);
    expect((await POST(request())).status).toBe(503);
    const retries = runStatusRetries();
    await jest.advanceTimersByTimeAsync(4999);
    expect((await POST(request())).status).toBe(200);
    await jest.advanceTimersByTimeAsync(1);
    await retries;
    expect(db.mock.calls[4][0]).toContain("attempt_count = $4 AND status = 'processing'");
    expect(db.mock.calls[4][1]).toEqual(["inbound:imenu-test:test-message", "failed", "original failure", 1]);
    expect(processMessage).toHaveBeenCalledTimes(2);
});

test("unresolved support sender is retried without alarm if a later delivery succeeds", async () => {
    const supportMessage = processSupportIncomingWhatsAppMessage as jest.Mock;
    db.mockResolvedValueOnce(result([{ attempt_count: 1 }])).mockResolvedValueOnce(result())
        .mockResolvedValueOnce(result([{ attempt_count: 2 }])).mockResolvedValueOnce(result());
    supportMessage.mockResolvedValueOnce("unresolved_lid").mockResolvedValueOnce(undefined);
    expect((await POST(request(undefined, "imenu-support"))).status).toBe(503);
    expect(db.mock.calls[1][1][1]).toBe("failed");
    expect(reportOfficialWahaFailure).not.toHaveBeenCalled();
    expect((await POST(request(undefined, "imenu-support"))).status).toBe(200);
    expect(db.mock.calls[3][1][1]).toBe("processed");
    expect(reportOfficialWahaFailure).not.toHaveBeenCalled();
    expect(resolveOfficialWahaFailure).toHaveBeenCalledWith("imenu-support", "inbound");
});

test("unresolved support sender still triggers an alarm after three attempts for older sessions", async () => {
    const supportMessage = processSupportIncomingWhatsAppMessage as jest.Mock;
    supportMessage.mockResolvedValue("unresolved_lid");
    for (let attempt = 1; attempt <= 3; attempt++) {
        db.mockResolvedValueOnce(result([{ attempt_count: attempt }])).mockResolvedValueOnce(result());
        expect((await POST(request(undefined, "imenu-support"))).status).toBe(503);
        expect(db.mock.calls[(attempt - 1) * 2 + 1][1][1]).toBe("failed");
        expect(reportOfficialWahaFailure).toHaveBeenCalledTimes(attempt === 3 ? 1 : 0);
    }
    expect(reportOfficialWahaFailure).toHaveBeenCalledWith("imenu-support", "inbound", expect.stringContaining("telefone"));
    expect(resolveOfficialWahaFailure).not.toHaveBeenCalled();
});
