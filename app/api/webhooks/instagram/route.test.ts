import { createHmac } from "node:crypto";
import { NextRequest } from "next/server";
import { GET, POST } from "./route";
import { recordInstagramInboxEvent } from "@/lib/services/instagramInbox";

jest.mock("@/lib/services/instagramInbox", () => ({ recordInstagramInboxEvent: jest.fn() }));

const flag = process.env.INSTAGRAM_INBOX_ENABLED;
const secret = process.env.INSTAGRAM_APP_SECRET;
const verifyToken = process.env.INSTAGRAM_VERIFY_TOKEN;
const testSecret = "instagram-test-signing-secret";

beforeEach(() => {
    process.env.INSTAGRAM_INBOX_ENABLED = "true";
    process.env.INSTAGRAM_APP_SECRET = testSecret;
    process.env.INSTAGRAM_VERIFY_TOKEN = "test-verify";
});

afterEach(() => {
    for (const [name, value] of Object.entries({
        INSTAGRAM_INBOX_ENABLED: flag, INSTAGRAM_APP_SECRET: secret, INSTAGRAM_VERIFY_TOKEN: verifyToken,
    })) {
        if (value === undefined) delete process.env[name];
        else process.env[name] = value;
    }
});

const callback = "http://localhost/api/webhooks/instagram";
const first = { sender: { id: "10001" }, recipient: { id: "20001" }, message: { mid: "first", text: "Olá" } };
const second = { sender: { id: "10002" }, recipient: { id: "20001" }, message: { mid: "second", text: "Oi" } };
const payload = JSON.stringify({ object: "instagram", entry: [{ id: "20001", messaging: [first, second] }] });

function post(signature?: string) {
    return POST(new NextRequest(callback, { method: "POST", body: payload, headers: signature ? { "x-hub-signature-256": signature } : {} }));
}

function sign(body: string) {
    return "sha256=" + createHmac("sha256", testSecret).update(body).digest("hex");
}

test("disabled integration refuses webhook verification and messages", async () => {
    process.env.INSTAGRAM_INBOX_ENABLED = "false";
    expect((await GET(new NextRequest(callback + "?hub.mode=subscribe&hub.verify_token=test-verify&hub.challenge=123"))).status).toBe(404);
    expect((await post(sign(payload))).status).toBe(404);
    expect(recordInstagramInboxEvent).not.toHaveBeenCalled();
});

test("verifies the callback only with the configured token", async () => {
    const response = await GET(new NextRequest(callback + "?hub.mode=subscribe&hub.verify_token=test-verify&hub.challenge=123"));
    expect(await response.text()).toBe("123");
    expect((await GET(new NextRequest(callback + "?hub.mode=subscribe&hub.verify_token=wrong&hub.challenge=123"))).status).toBe(403);
});

test("rejects unsigned and modified payloads", async () => {
    expect((await post()).status).toBe(403);
    expect((await post(sign(payload + " "))).status).toBe(403);
    expect(recordInstagramInboxEvent).not.toHaveBeenCalled();
});

test("routes every signed message to its destination account", async () => {
    expect((await post(sign(payload))).status).toBe(200);
    expect(recordInstagramInboxEvent).toHaveBeenCalledTimes(2);
    expect(recordInstagramInboxEvent).toHaveBeenNthCalledWith(1, "20001", first, expect.any(Function));
    expect(recordInstagramInboxEvent).toHaveBeenNthCalledWith(2, "20001", second, expect.any(Function));
});
