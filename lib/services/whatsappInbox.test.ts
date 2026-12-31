import { query } from "@/lib/database/sql";
import { getWhatsAppInboxConnection, listWhatsAppInbox, setWhatsAppInboxHuman, WHATSAPP_INBOX_PAGE_SIZE } from "./whatsappInbox";

jest.mock("@/lib/database/sql", () => ({ query: jest.fn() }));
jest.mock("@/lib/addons/access", () => ({ hasIMenuPlusAccess: jest.fn() }));
jest.mock("@/lib/services/wahaClient", () => ({}));

const contacts = Array.from({ length: 75 }, (_, index) => ({ chat_id: String(index) }));

beforeEach(() => {
    (query as jest.Mock).mockImplementation(async (_sql, params) => ({
        rows: contacts.slice(params[4], params[4] + params[5]),
    }));
});

test.each([
    [false, false, "connected", "not_connected"],
    [false, true, "connected", "disconnected"],
    [false, false, "disconnected", "not_connected"],
    [false, true, "disconnected", "not_connected"],
    [true, true, "connected", "connected"],
    [true, false, "connected", "connected"],
])("distinguishes connected=%s, previously_connected=%s and desired_state=%s", async (connected, previously_connected, desired_state, connectionState) => {
    (query as jest.Mock).mockResolvedValueOnce({ rows: [{ session_name: "session", connected, previously_connected, desired_state }] });
    await expect(getWhatsAppInboxConnection("restaurant")).resolves.toMatchObject({ connected, connectionState });
    expect(query).toHaveBeenCalledWith(expect.stringContaining("SELECT session_name, desired_state,"), ["restaurant"]);
    expect(query).toHaveBeenCalledWith(expect.stringContaining("last_connected_at IS NOT NULL"), ["restaurant"]);
});

test("returns no connection for a restaurant that has never started pairing", async () => {
    (query as jest.Mock).mockResolvedValueOnce({ rows: [] });
    await expect(getWhatsAppInboxConnection("restaurant")).resolves.toBeUndefined();
});

test("a stale return-to-bot action cannot undo a pause in Conversas", async () => {
    jest.clearAllMocks();
    (query as jest.Mock).mockResolvedValueOnce({ rows: [{ excluded: true }] });
    await expect(setWhatsAppInboxHuman({ restaurantId: "restaurant", chatId: "chat" }, false))
        .rejects.toThrow("Retome as automações deste número antes de devolver a conversa ao robô.");
    expect(query).toHaveBeenCalledTimes(1);
    expect(query).toHaveBeenCalledWith(expect.stringContaining("AS excluded"), ["restaurant", "chat", null]);
});

test("loads conversations in batches of 30 until exhausted", async () => {
    await expect(listWhatsAppInbox("restaurant", "", false, 0)).resolves.toEqual({ conversations: contacts.slice(0, 30), hasMore: true });
    await expect(listWhatsAppInbox("restaurant", "", false, 30)).resolves.toEqual({ conversations: contacts.slice(30, 60), hasMore: true });
    await expect(listWhatsAppInbox("restaurant", "", false, 60)).resolves.toEqual({ conversations: contacts.slice(60), hasMore: false });
    expect(query).toHaveBeenLastCalledWith(expect.stringContaining("ORDER BY last_at DESC, c.chat_id"), ["restaurant", false, "", "", 60, 31]);
    expect(WHATSAPP_INBOX_PAGE_SIZE).toBe(40);
});

test("refreshes the loaded range while keeping search and unread filtering", async () => {
    await expect(listWhatsAppInbox("restaurant", "Ana", true, 0, 60)).resolves.toEqual({ conversations: contacts.slice(0, 60), hasMore: true });
    expect(query).toHaveBeenLastCalledWith(expect.stringContaining("LIMIT $6 OFFSET $5"), ["restaurant", true, "Ana", "", 0, 61]);
});

test("includes Instagram in the same ordered page only when enabled", async () => {
    await listWhatsAppInbox("restaurant", "Ana", true, 0, 30);
    expect(query).toHaveBeenLastCalledWith(expect.not.stringContaining("instagram_messages"), ["restaurant", true, "Ana", "", 0, 31]);
    await listWhatsAppInbox("restaurant", "Ana", true, 0, 30, true);
    expect(query).toHaveBeenLastCalledWith(expect.stringContaining("c.last_owner_message_at < c.handoff_requested_at"), ["restaurant", true, "Ana", "", 0, 31]);
    expect(query).toHaveBeenLastCalledWith(expect.stringContaining("false AS awaiting_handoff"), ["restaurant", true, "Ana", "", 0, 31]);
    expect(query).toHaveBeenLastCalledWith(expect.stringContaining("UNION ALL"), ["restaurant", true, "Ana", "", 0, 31]);
    expect(query).toHaveBeenLastCalledWith(expect.stringContaining("ORDER BY last_at DESC, chat_id"), ["restaurant", true, "Ana", "", 0, 31]);
});
