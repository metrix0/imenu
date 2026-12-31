import { DEFAULT_WHATSAPP_REPLIES } from "@/lib/services/whatsappReplySettings";
import { NextRequest } from "next/server";
import { GET, PATCH, PUT } from "./route";
import { hasIMenuPlusAccess } from "@/lib/addons/access";
import { query } from "@/lib/database/sql";
import { DEFAULT_WHATSAPP_MESSAGE_TEMPLATES } from "@/lib/services/whatsappMessageTemplates";
import { setWahaSessionPresence } from "@/lib/services/wahaClient";

jest.mock("@/lib/database/sql", () => ({ query: jest.fn() }));
jest.mock("@/lib/addons/access", () => ({ hasIMenuPlusAccess: jest.fn() }));
jest.mock("@/lib/services/whatsappPairingCleanup", () => ({
    withWhatsAppPairingLock: (_: string, callback: (client: unknown) => unknown) => callback({ query }),
}));
jest.mock("@/lib/services/wahaClient", () => ({ setWahaSessionPresence: jest.fn() }));
jest.mock("@/lib/auth/restaurantOwner", () => ({
    requireRestaurantOwner: jest.fn().mockResolvedValue({ user: { id: "owner" } }),
    RestaurantOwnerAuthError: class extends Error {},
}));

it.each([true, false])("lists handoffs with pendingOnly=%s", async (pendingOnly) => {
    const handoff = { chat_id: "123@c.us", handoff_requested_at: "2026-12-20T12:00:00Z", last_owner_message_at: null };
    (query as jest.Mock).mockResolvedValue({ rows: [handoff] });
    const response = await GET(new NextRequest(`http://localhost/api/whatsapp/settings?restaurantId=restaurant&handoffsOnly=1&pendingOnly=${pendingOnly ? "1" : "0"}`));
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ conversations: [handoff] });
    const [sql, parameters] = (query as jest.Mock).mock.calls[0];
    expect(parameters).toEqual(["restaurant"]);
    if (pendingOnly) {
        expect(sql).toContain("last_owner_message_at < handoff_requested_at");
        expect(sql).not.toContain("LIMIT 50");
    } else {
        expect(sql).not.toContain("last_owner_message_at < handoff_requested_at");
        expect(sql).toContain("LIMIT 50");
    }
});

it("restores default robot messages without deleting the row containing CRM automations", async () => {
    (query as jest.Mock).mockResolvedValue({ rows: [], rowCount: 1 });
    const response = await PUT(new NextRequest("http://localhost/api/whatsapp/settings?restaurantId=restaurant", {
        method: "PUT",
        body: JSON.stringify({ templates: DEFAULT_WHATSAPP_MESSAGE_TEMPLATES }),
    }));
    expect(response.status).toBe(200);
    const [sql, parameters] = (query as jest.Mock).mock.calls[0];
    expect(sql).not.toMatch(/DELETE|automations\s*=/i);
    expect(sql).toMatch(/ON CONFLICT.*DO UPDATE SET\s+message_templates/s);
    expect(parameters).toEqual(["restaurant", "{}"]);
    expect((await response.json()).templates).toEqual(DEFAULT_WHATSAPP_MESSAGE_TEMPLATES);
});

it.each([true, false])("returns the resolved phone notification preference=%s even without a settings row", async disabled => {
    jest.clearAllMocks();
    const env = jest.replaceProperty(process, "env", { ...process.env, IMENU_PUBLIC_URL: "https://example.test" });
    (hasIMenuPlusAccess as jest.Mock).mockResolvedValue(false);
    (query as jest.Mock).mockImplementation(async (sql: string) => {
        if (sql.includes("phone_notifications_disabled")) return { rows: [{ phone_notifications_disabled: disabled }] };
        if (sql.includes("FROM restaurants")) return { rows: [{ id: "restaurant", name: "Loja", url_slug: "loja" }] };
        return { rows: [] };
    });
    try {
        const response = await GET(new NextRequest("http://localhost/api/whatsapp/settings?restaurantId=restaurant"));
        expect(response.status).toBe(200);
        expect(await response.json()).toMatchObject({ phoneNotificationsDisabled: disabled });
        expect(query).toHaveBeenCalledWith(expect.stringContaining("COALESCE(s.automations->>'phone_notifications_disabled', 'true') = 'true'"), ["restaurant"]);
    } finally {
        env.restore();
    }
});

it("requires Plus before enabling AI", async () => {
    jest.clearAllMocks();
    (hasIMenuPlusAccess as jest.Mock).mockResolvedValue(false);
    const response = await PATCH(new NextRequest("http://localhost/api/whatsapp/settings?restaurantId=restaurant", {
        method: "PATCH", body: JSON.stringify({ aiEnabled: true }),
    }));
    expect(response.status).toBe(402);
    expect(query).not.toHaveBeenCalled();
});

it.each([true, false])("saves AI=%s without replacing independent settings", async (enabled) => {
    jest.clearAllMocks();
    (hasIMenuPlusAccess as jest.Mock).mockResolvedValue(true);
    (query as jest.Mock).mockResolvedValue({ rows: [], rowCount: 1 });
    const response = await PATCH(new NextRequest("http://localhost/api/whatsapp/settings?restaurantId=restaurant", {
        method: "PATCH", body: JSON.stringify({ aiEnabled: enabled }),
    }));
    expect(response.status).toBe(200);
    const [sql, parameters] = (query as jest.Mock).mock.calls[0];
    expect(sql).toMatch(/COALESCE\(whatsapp_bot_settings.automations.*\|\|/s);
    expect(parameters).toEqual(["restaurant", JSON.stringify({ ai_enabled: enabled })]);
});


it.each([true, false])("saves the notification restriction override=%s without replacing independent settings", async (enabled) => {
    jest.clearAllMocks();
    (hasIMenuPlusAccess as jest.Mock).mockResolvedValue(true);
    (query as jest.Mock).mockResolvedValue({ rows: [], rowCount: 1 });
    const response = await PATCH(new NextRequest("http://localhost/api/whatsapp/settings?restaurantId=restaurant", {
        method: "PATCH", body: JSON.stringify({ orderNotificationsWithoutRecentInteraction: enabled }),
    }));
    expect(response.status).toBe(200);
    const [sql, parameters] = (query as jest.Mock).mock.calls[0];
    expect(sql).toMatch(/COALESCE\(whatsapp_bot_settings.automations.*\|\|/s);
    expect(parameters).toEqual(["restaurant", JSON.stringify({ order_notifications_without_recent_interaction: enabled })]);
});

it("requires Plus before removing the notification restriction", async () => {
    jest.clearAllMocks();
    (hasIMenuPlusAccess as jest.Mock).mockResolvedValue(false);
    const response = await PATCH(new NextRequest("http://localhost/api/whatsapp/settings?restaurantId=restaurant", {
        method: "PATCH", body: JSON.stringify({ orderNotificationsWithoutRecentInteraction: true }),
    }));
    expect(response.status).toBe(402);
    expect(query).not.toHaveBeenCalled();
});

it.each([
    ["orderNotificationsReadyEnabled", "order_notifications_ready_enabled"],
    ["orderNotificationsAcceptedEnabled", "order_notifications_accepted_enabled"],
])("saves %s independently", async (field, key) => {
    jest.clearAllMocks();
    (hasIMenuPlusAccess as jest.Mock).mockResolvedValue(true);
    (query as jest.Mock).mockResolvedValue({ rows: [], rowCount: 1 });
    for (const value of [true, false]) {
        const response = await PATCH(new NextRequest("http://localhost/api/whatsapp/settings?restaurantId=restaurant", {
            method: "PATCH", body: JSON.stringify({ [field]: value }),
        }));
        expect(response.status).toBe(200);
        const calls = (query as jest.Mock).mock.calls;
        const [sql, parameters] = calls[calls.length - 1];
        expect(sql).toMatch(/COALESCE\(whatsapp_bot_settings.automations.*\|\|/s);
        expect(parameters).toEqual(["restaurant", JSON.stringify({ [key]: value })]);
    }
});

it("requires Plus before changing notification event preferences", async () => {
    jest.clearAllMocks();
    (hasIMenuPlusAccess as jest.Mock).mockResolvedValue(false);
    const response = await PATCH(new NextRequest("http://localhost/api/whatsapp/settings?restaurantId=restaurant", {
        method: "PATCH", body: JSON.stringify({ orderNotificationsReadyEnabled: false, orderNotificationsAcceptedEnabled: true }),
    }));
    expect(response.status).toBe(402);
    expect(query).not.toHaveBeenCalled();
});

it.each([true, false])("saves phone notifications disabled=%s without Plus and sets only the restaurant session", async disabled => {
    jest.clearAllMocks();
    (query as jest.Mock).mockResolvedValueOnce({ rows: [], rowCount: 1 })
        .mockResolvedValueOnce({ rows: [{ session_name: "restaurant-session", disabled }] });
    const response = await PATCH(new NextRequest("http://localhost/api/whatsapp/settings?restaurantId=restaurant", {
        method: "PATCH", body: JSON.stringify({ phoneNotificationsDisabled: disabled }),
    }));
    expect(response.status).toBe(200);
    expect(hasIMenuPlusAccess).not.toHaveBeenCalled();
    expect(query).toHaveBeenNthCalledWith(1, expect.stringMatching(/automations=.*\|\|/s), [
        "restaurant", JSON.stringify({ phone_notifications_disabled: disabled }),
    ]);
    expect(query).toHaveBeenNthCalledWith(2, expect.stringContaining("c.status='WORKING'"), ["restaurant"]);
    expect(setWahaSessionPresence).toHaveBeenCalledWith("restaurant-session", disabled ? "online" : "offline");
});

it("saves the preference for a disconnected restaurant without calling WAHA", async () => {
    jest.clearAllMocks();
    (query as jest.Mock).mockResolvedValue({ rows: [], rowCount: 1 });
    const response = await PATCH(new NextRequest("http://localhost/api/whatsapp/settings?restaurantId=restaurant", {
        method: "PATCH", body: JSON.stringify({ phoneNotificationsDisabled: true }),
    }));
    expect(response.status).toBe(200);
    expect(setWahaSessionPresence).not.toHaveBeenCalled();
});

describe("free automatic reply settings", () => {
    const url = "http://localhost/api/whatsapp/settings?restaurantId=restaurant";
    const patch = (replies: unknown, extra = {}) => PATCH(new NextRequest(url, {
        method: "PATCH", body: JSON.stringify({ replies, ...extra }),
    }));

    it("reads the stored preferences and defaults missing keys to legacy behavior", async () => {
        const env = jest.replaceProperty(process, "env", { ...process.env, IMENU_PUBLIC_URL: "https://example.test" });
        (hasIMenuPlusAccess as jest.Mock).mockResolvedValue(true);
        (query as jest.Mock).mockImplementation(async (sql: string) => {
            if (sql.includes("AS bot_replies")) return { rows: [{ ai_enabled: true, bot_replies: { payment: false, linkOnly: true } }] };
            if (sql.includes("phone_notifications_disabled")) return { rows: [{ ai_enabled: false }] };
            if (sql.includes("FROM restaurants")) return { rows: [{ id: "restaurant", name: "Loja", url_slug: "loja" }] };
            return { rows: [] };
        });
        try {
            const response = await GET(new NextRequest(url));
            const settings = await response.json();
            expect(settings.replies).toEqual({ ...DEFAULT_WHATSAPP_REPLIES, payment: false, linkOnly: true });
            // AI and its saved fallback must come from the same settings snapshot.
            expect(settings.aiEnabled).toBe(true);
        } finally {
            env.restore();
        }
    });

    it("saves the preferences independently of campaigns, templates and Plus", async () => {
        (hasIMenuPlusAccess as jest.Mock).mockResolvedValue(false);
        (query as jest.Mock).mockResolvedValue({ rows: [], rowCount: 1 });
        const replies = { ...DEFAULT_WHATSAPP_REPLIES, linkOnly: true, payment: false };
        expect((await patch(replies)).status).toBe(200);
        expect(query).toHaveBeenCalledWith(expect.stringMatching(/automations=.*\|\|/s), [
            "restaurant", JSON.stringify({ bot_replies: replies }),
        ]);
        expect(setWahaSessionPresence).not.toHaveBeenCalled();
        expect((await patch(replies, { aiEnabled: true })).status).toBe(402);
        expect(query).toHaveBeenCalledTimes(1);
    });

    it.each([null, [], { delivery: false }, { ...DEFAULT_WHATSAPP_REPLIES, payment: "true" },
        { ...DEFAULT_WHATSAPP_REPLIES, ai_enabled: true }])("rejects malformed or unknown settings %p", async value => {
        expect((await patch(value)).status).toBe(400);
        expect(query).not.toHaveBeenCalled();
    });
});
