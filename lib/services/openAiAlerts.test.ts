import { classifyOpenAiLimit, notifyOpenAiLimit, openAiAlertFetch, notifyOpenAiBatchLimit, describeOpenAiFailure, trackOpenAiOperation } from "./openAiAlerts";
import { sendNtfyNotification } from "./ntfy";
import { recordAiRequestFailure } from "@/lib/dev/health";

jest.mock("./ntfy", () => ({ sendNtfyNotification: jest.fn().mockResolvedValue(undefined) }));
jest.mock("@/lib/dev/health", () => ({ recordAiRequestFailure: jest.fn().mockResolvedValue(undefined) }));

test.each([
    [{ error: { code: "insufficient_quota", message: "You exceeded your current quota" } }, "credits"],
    [{ error: { code: "billing_hard_limit_reached" } }, "credits"],
    [{ code: "context_length_exceeded" }, "tokens"],
    [{ code: "analysis_token_budget_exceeded" }, "analysis_budget"],
    [{ error: { code: "rate_limit_exceeded", message: "Requests per minute" } }, null],
    [{ error: { code: "invalid_api_key" } }, null],
])("classifies only OpenAI credit or token exhaustion", (input, expected) => {
    expect(classifyOpenAiLimit(input)).toBe(expected);
});

test("sends an ALARM TRIGGER for OpenAI quota exhaustion without changing the response", async () => {
    const original = global.fetch;
    global.fetch = jest.fn().mockResolvedValue(new Response(
        JSON.stringify({ error: { code: "insufficient_quota" } }),
        { status: 429, headers: { "Content-Type": "application/json" } },
    ));
    try {
        const response = await openAiAlertFetch("Robô WhatsApp")("https://api.openai.com/v1/responses");
        expect(response.status).toBe(429);
        expect(sendNtfyNotification).toHaveBeenCalledWith(expect.objectContaining({
            title: expect.stringContaining("ALARM TRIGGER"),
            message: expect.stringContaining("Robô WhatsApp"),
        }));
        await notifyOpenAiLimit({ code: "insufficient_quota" }, "Suporte IA");
        expect(sendNtfyNotification).toHaveBeenCalledTimes(2);
        expect(sendNtfyNotification).toHaveBeenLastCalledWith(expect.objectContaining({
            message: expect.stringContaining("Suporte IA"),
        }));
    } finally {
        global.fetch = original;
    }
});

test("detects quota errors inside asynchronous Batch JSONL", async () => {
    await notifyOpenAiBatchLimit(JSON.stringify({
        custom_id: "run:1", error: { code: "insufficient_quota" },
    }), "run:1");
    expect(classifyOpenAiLimit({ code: "insufficient_quota" })).toBe("credits");
});


test.each([400, 401, 404, 429, 500, 503])("monitors HTTP %s without changing the provider response", async status => {
    const original = global.fetch;
    (recordAiRequestFailure as jest.Mock).mockClear();
    global.fetch = jest.fn().mockResolvedValue(new Response(JSON.stringify({ error: { code: "unsupported_parameter" } }), {
        status, headers: { "content-type": "application/json" },
    }));
    try {
        const response = await openAiAlertFetch("Suporte IA", "supportAudio")("https://api.openai.com/v1/audio/transcriptions");
        expect(response.status).toBe(status);
        expect(await response.json()).toEqual({ error: { code: "unsupported_parameter" } });
        expect(recordAiRequestFailure).toHaveBeenCalledWith("supportAudio", "HTTP " + status, status);
    } finally { global.fetch = original; }
});
test("monitors network failure and preserves the original error", async () => {
    const original = global.fetch, error = new Error("timeout");
    (recordAiRequestFailure as jest.Mock).mockClear();
    global.fetch = jest.fn().mockRejectedValue(error);
    try {
        await expect(openAiAlertFetch("Robô WhatsApp", "whatsapp")("https://api.openai.com/v1/responses")).rejects.toBe(error);
        expect(recordAiRequestFailure).toHaveBeenCalledWith("whatsapp", expect.any(String), null);
    } finally { global.fetch = original; }
});
test.each(["failed", "completed", "incomplete"])("monitors logical response status %s without consuming the body", async status => {
    const original = global.fetch;
    (recordAiRequestFailure as jest.Mock).mockClear();
    global.fetch = jest.fn().mockResolvedValue(new Response(JSON.stringify({ status }), {
        status: 200, headers: { "content-type": "application/json" },
    }));
    try {
        const response = await openAiAlertFetch("Vendas IA", "salesChat")("https://api.openai.com/v1/responses");
        expect(await response.json()).toEqual({ status });
        expect(recordAiRequestFailure).toHaveBeenCalledTimes(status === "failed" ? 1 : 0);
    } finally { global.fetch = original; }
});
test("existing image recorder is not duplicated", async () => {
    const original = global.fetch;
    (recordAiRequestFailure as jest.Mock).mockClear();
    global.fetch = jest.fn().mockResolvedValue(new Response("{}", { status: 400 }));
    try {
        expect((await openAiAlertFetch("Vendas IA (imagens)", "images")("https://api.openai.com/v1/images/edits")).status).toBe(400);
        expect(recordAiRequestFailure).not.toHaveBeenCalled();
    } finally { global.fetch = original; }
});

test("records nested transport codes and elapsed time without leaking arbitrary error messages", async () => {
    const original = global.fetch;
    const cause = Object.assign(new Error("connect timeout error"), { code: "UND_ERR_CONNECT_TIMEOUT" });
    const error = new TypeError("fetch failed", { cause });
    (recordAiRequestFailure as jest.Mock).mockClear();
    global.fetch = jest.fn().mockRejectedValue(error);
    try {
        await expect(openAiAlertFetch("Robô WhatsApp", "whatsapp")("https://api.openai.com/v1/responses")).rejects.toBe(error);
        const detail = (recordAiRequestFailure as jest.Mock).mock.calls[0][1];
        expect(detail).toContain("TypeError: fetch failed");
        expect(detail).toContain("UND_ERR_CONNECT_TIMEOUT");
        expect(detail).toMatch(/elapsed=\d+ms/);
        expect(describeOpenAiFailure(new Error("secret=sk-private customer message"))).toBe("Error");
    } finally { global.fetch = original; }
});

test("distinguishes an expired deadline from a connection reset", () => {
    const signal = AbortSignal.abort(new DOMException("The operation was aborted due to timeout", "TimeoutError"));
    expect(describeOpenAiFailure(new Error("aborted"), signal)).toContain("signal=TimeoutError");
    expect(describeOpenAiFailure(Object.assign(new Error("socket hang up"), { code: "ECONNRESET" }))).toContain("ECONNRESET");
});

test("a recovered request attempt does not count as a final AI failure", async () => {
    const original = global.fetch;
    (recordAiRequestFailure as jest.Mock).mockClear();
    global.fetch = jest.fn()
        .mockResolvedValueOnce(new Response("{}", {status:503}))
        .mockResolvedValueOnce(new Response("{}", {status:200}));
    try {
        const request = openAiAlertFetch("Robô WhatsApp", "whatsapp");
        await trackOpenAiOperation("whatsapp", async () => {
            await request("https://api.openai.com/v1/responses");
            return request("https://api.openai.com/v1/responses");
        }, response => !response.ok);
        expect(recordAiRequestFailure).toHaveBeenCalledTimes(1);
        expect(recordAiRequestFailure).toHaveBeenCalledWith("whatsapp","HTTP 503",503);
    } finally { global.fetch = original; }
});

test("exhausted retries count as exactly one final failure, not each request", async () => {
    const original = global.fetch;
    (recordAiRequestFailure as jest.Mock).mockClear();
    global.fetch = jest.fn().mockImplementation(async () => new Response("{}", {status:503}));
    try {
        const request = openAiAlertFetch("Suporte IA", "support");
        const error = new Error("exhausted");
        await expect(trackOpenAiOperation("support", async () => {
            for (let i=0;i<3;i++) await request("https://api.openai.com/v1/responses");
            throw error;
        })).rejects.toBe(error);
        expect(recordAiRequestFailure).toHaveBeenCalledTimes(4);
        expect(recordAiRequestFailure).toHaveBeenLastCalledWith("support","HTTP 503",503,true);
    } finally { global.fetch = original; }
});

test("final null response counts once; deliberate skips and operations without AI calls do not", async () => {
    const original = global.fetch;
    (recordAiRequestFailure as jest.Mock).mockClear();
    global.fetch = jest.fn().mockImplementation(async () => new Response("{}", {status:200}));
    try {
        const request = openAiAlertFetch("Robô WhatsApp", "whatsapp");
        await trackOpenAiOperation("whatsapp", async () => null, result => result === null);
        await trackOpenAiOperation("whatsapp", async () => {
            await request("https://api.openai.com/v1/responses");
            return {skipReply:true};
        }, result => result === null);
        expect(recordAiRequestFailure).not.toHaveBeenCalled();
        await trackOpenAiOperation("whatsapp", async () => {
            await request("https://api.openai.com/v1/responses");
            return null;
        }, result => result === null);
        expect(recordAiRequestFailure).toHaveBeenCalledTimes(1);
        expect(recordAiRequestFailure).toHaveBeenCalledWith("whatsapp","Operação de IA não concluída.",null,true);
    } finally { global.fetch = original; }
});
