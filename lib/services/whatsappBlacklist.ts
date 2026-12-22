import { query } from "@/lib/database/sql";
import { normalizeSupportBlacklistPhone, supportBlacklistMatchSql } from "./supportExclusions";

export const normalizeWhatsAppBlacklistPhone = normalizeSupportBlacklistPhone;

export function restaurantBlacklistMatchSql(restaurantSql: string, phoneSql: string, chatSql: string): string {
    return supportBlacklistMatchSql(phoneSql, chatSql, restaurantSql);
}

type RestaurantExclusionScope = "restaurant" | "bot";

export function restaurantChatBlacklistSql(restaurantSql: string, chatSql: string, phoneSql = "NULL::text", scope: RestaurantExclusionScope = "restaurant"): string {
    const match = (phone: string, chat: string) => supportBlacklistMatchSql(phone, chat, restaurantSql, scope === "bot");
    return "(" + match(phoneSql, chatSql) +
        " OR EXISTS (SELECT 1 FROM whatsapp_conversations bc WHERE bc.restaurant_id = " + restaurantSql +
        " AND bc.chat_id = " + chatSql + " AND (" +
        match("bc.inbox_phone", "bc.chat_id") + " OR " +
        match("bc.handoff_phone", "bc.chat_id") + ")))";
}

export async function isRestaurantContactExcluded(restaurantId: string, chatId: string, phone?: string | null, scope: RestaurantExclusionScope = "restaurant"): Promise<boolean> {
    const result = await query<{ excluded: boolean }>(
        `SELECT ${restaurantChatBlacklistSql("$1", "$2::text", "$3::text", scope)} AS excluded`,
        [restaurantId, chatId, phone ?? null]
    );
    return result.rows[0]?.excluded === true;
}

export async function getWhatsAppBlacklist(restaurantId: string) {
    const result = await query<{ phone: string; created_at: string }>(
        "SELECT phone, created_at FROM whatsapp_blacklist WHERE restaurant_id = $1 ORDER BY created_at DESC, phone",
        [restaurantId]
    );
    return { contacts: result.rows };
}

export async function updateWhatsAppBlacklist(restaurantId: string, phone: string, blocked: boolean) {
    if (blocked) await query("INSERT INTO whatsapp_blacklist (restaurant_id, phone) VALUES ($1, $2) ON CONFLICT DO NOTHING", [restaurantId, phone]);
    else await query("DELETE FROM whatsapp_blacklist WHERE restaurant_id = $1 AND phone = $2", [restaurantId, phone]);
    return getWhatsAppBlacklist(restaurantId);
}
