import { query } from "@/lib/database/sql";
import { getWhatsAppBlacklist, isRestaurantContactExcluded, normalizeWhatsAppBlacklistPhone, restaurantChatBlacklistSql, updateWhatsAppBlacklist } from "./whatsappBlacklist";
jest.mock("@/lib/database/sql", () => ({ query: jest.fn() }));
beforeEach(() => jest.clearAllMocks());
test("matches canonical phone and cached chat identity within one restaurant", async () => {
    expect(normalizeWhatsAppBlacklistPhone("11 9123-4567")).toBe("5511991234567");
    expect(normalizeWhatsAppBlacklistPhone("123")).toBeNull();
    (query as jest.Mock).mockResolvedValue({ rows: [{ excluded: true }] });
    await expect(isRestaurantContactExcluded("restaurant-a", "123@lid", "5511991234567")).resolves.toBe(true);
    expect(query).toHaveBeenCalledWith(expect.stringContaining("b.restaurant_id = $1"), ["restaurant-a", "123@lid", "5511991234567"]);
    const guard = restaurantChatBlacklistSql("$2", "$3::text", "$5::text");
    expect(guard).toContain("bc.inbox_phone");
    expect(guard).toContain("bc.handoff_phone");
    expect(guard).not.toContain("FROM support_blacklist");
    expect(guard).not.toContain("support_whatsapp_connection");
    const botGuard = restaurantChatBlacklistSql("$2", "$3::text", "$5::text", "bot");
    expect(botGuard).toContain("support_whatsapp_connection");
    expect(botGuard).toContain("bc.inbox_phone");
    expect(botGuard).toContain("bc.handoff_phone");
});
test("lists, adds and removes exclusions within one restaurant", async () => {
    const contacts = [{ phone: "5511991234567", created_at: "2026-12-16" }];
    (query as jest.Mock).mockResolvedValue({ rows: contacts });
    await expect(getWhatsAppBlacklist("restaurant-a")).resolves.toEqual({ contacts });
    await updateWhatsAppBlacklist("restaurant-a", contacts[0].phone, true);
    await updateWhatsAppBlacklist("restaurant-a", contacts[0].phone, false);
    expect(query).toHaveBeenCalledWith(expect.stringContaining("INSERT INTO whatsapp_blacklist (restaurant_id, phone)"), ["restaurant-a", contacts[0].phone]);
    expect(query).toHaveBeenCalledWith(expect.stringContaining("DELETE FROM whatsapp_blacklist WHERE restaurant_id = $1 AND phone = $2"), ["restaurant-a", contacts[0].phone]);
});
