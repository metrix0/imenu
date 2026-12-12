import { POST } from "./route";
import { getPublicWhatsAppDemoRestaurant } from "@/lib/services/whatsappPublicDemo";
import { simulateWhatsAppBotMessage } from "@/lib/services/whatsappAutomation";

jest.mock("@/lib/services/whatsappPublicDemo", () => ({ getPublicWhatsAppDemoRestaurant: jest.fn() }));
jest.mock("@/lib/services/whatsappAutomation", () => ({ simulateWhatsAppBotMessage: jest.fn() }));
const sessionId = "7f972b80-b782-4c59-b906-744be727da63";
function request(body: unknown, origin = "https://www.imenuapp.com.br", ip = "203.0.113.10") {
    return new Request("https://www.imenuapp.com.br/api/whatsapp/demo/public", {
        method: "POST", headers: { host: "www.imenuapp.com.br", origin, "x-forwarded-for": ip, "content-type": "application/json" },
        body: JSON.stringify(body),
    });
}
beforeEach(() => {
    jest.clearAllMocks();
    (getPublicWhatsAppDemoRestaurant as jest.Mock).mockResolvedValue({ id: "example-restaurant" });
    (simulateWhatsAppBotMessage as jest.Mock).mockResolvedValue({ messages: [{ text: "Olá!" }], handedOff: false });
});
test("fixes the restaurant and enables AI regardless of client overrides", async () => {
    const response = await POST(request({ sessionId, text: "Oi", restaurantId: "other", aiEnabled: false }));
    expect(response.status).toBe(200);
    expect(simulateWhatsAppBotMessage).toHaveBeenCalledWith("example-restaurant", "Oi", true, expect.objectContaining({ order: { draft: null } }));
});
test("rejects cross-origin and malformed messages without running the bot", async () => {
    expect((await POST(request({ sessionId, text: "Oi" }, "https://other.example"))).status).toBe(403);
    expect((await POST(request({ sessionId: "bad", text: "Oi" }))).status).toBe(400);
    expect(simulateWhatsAppBotMessage).not.toHaveBeenCalled();
});
test("rate limits by IP even when the client changes session IDs", async () => {
    const ip = "203.0.113.11";
    for (let i = 0; i < 20; i++) {
        const id = sessionId.slice(0, -4) + i.toString(16).padStart(4, "0");
        expect((await POST(request({ sessionId: id, text: "Oi" }, "https://www.imenuapp.com.br", ip))).status).toBe(200);
    }
    expect((await POST(request({ sessionId, text: "Oi" }, "https://www.imenuapp.com.br", ip))).status).toBe(429);
    expect(simulateWhatsAppBotMessage).toHaveBeenCalledTimes(20);
});
