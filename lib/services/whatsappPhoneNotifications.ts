import type { PoolClient } from "pg";
import { setWahaSessionPresence } from "@/lib/services/wahaClient";

// Preserve the notification behavior of menus existing when the preference
// was introduced. New restaurants default to receiving phone notifications.
export const PHONE_NOTIFICATIONS_DEFAULT_OFF_FROM = "2026-12-20T19:06:51.378807Z";
export const phoneNotificationsDisabledSql =
    "COALESCE(s.automations->>'phone_notifications_disabled', (r.created_at < $2::timestamptz)::text) = 'true'";

// Called under the restaurant's pairing lock so a reconnect and a setting
// change cannot apply different presence preferences out of order.
export async function applyWhatsAppPhoneNotifications(restaurantId: string, client: Pick<PoolClient, "query">): Promise<void> {
    const { rows } = await client.query<{ session_name: string; disabled: boolean }>(
        `SELECT c.session_name, ${phoneNotificationsDisabledSql} AS disabled
         FROM whatsapp_connections c
         JOIN restaurants r ON r.id=c.restaurant_id
         LEFT JOIN whatsapp_bot_settings s ON s.restaurant_id=r.id
         WHERE c.restaurant_id=$1 AND c.desired_state='connected' AND c.status='WORKING'`,
        [restaurantId, PHONE_NOTIFICATIONS_DEFAULT_OFF_FROM],
    );
    const connection = rows[0];
    if (!connection) return;
    // Global automatic presence must be disabled on WAHA for this setting
    // to remain effective when its messaging and typing APIs are used.
    await setWahaSessionPresence(connection.session_name, connection.disabled ? "online" : "offline");
}
