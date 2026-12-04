import { query } from "@/lib/database/sql";
import { connectedWhatsAppPhone } from "@/lib/utils/contactPhones";

// Only confirmed, identifiable Brazilian WhatsApp accounts can initialize the
// public store number. Never replace a configured number, including concurrent edits.
export async function populateWhatsAppStorePhone(restaurantId: string, meId: unknown): Promise<string | null> {
    const phone = connectedWhatsAppPhone(meId);
    if (!phone) return null;
    const result = await query<{ store_whatsapp: string }>(
        `UPDATE public.restaurants r SET store_whatsapp = $2
         WHERE r.id = $1 AND NULLIF(BTRIM(r.store_whatsapp), '') IS NULL
           AND EXISTS (SELECT 1 FROM public.whatsapp_connections c
                       WHERE c.restaurant_id = r.id AND c.desired_state = 'connected' AND c.status = 'WORKING')
         RETURNING r.store_whatsapp`, [restaurantId, phone]
    );
    return result.rows[0]?.store_whatsapp ?? null;
}
