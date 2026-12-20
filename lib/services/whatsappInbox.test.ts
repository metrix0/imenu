import { query } from "@/lib/database/sql";
import { listWhatsAppInbox, WHATSAPP_INBOX_PAGE_SIZE } from "./whatsappInbox";

jest.mock("@/lib/database/sql", () => ({ query: jest.fn() }));
jest.mock("@/lib/addons/access", () => ({ hasIMenuPlusAccess: jest.fn() }));
jest.mock("@/lib/services/wahaClient", () => ({}));

const contacts = Array.from({ length: 75 }, (_, index) => ({ chat_id: String(index) }));

beforeEach(() => {
    (query as jest.Mock).mockImplementation(async (_sql, params) => ({
        rows: contacts.slice(params[4], params[4] + params[5]),
    }));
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
