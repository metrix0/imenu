import { query } from "@/lib/database/sql";
import { connectedContactPhone } from "@/lib/utils/contactPhones";

export async function populateWhatsAppStorePhone(restaurantId: string, meId: unknown) {
    const phone = connectedContactPhone(meId);
    if (!phone) return;
    await query(
        "UPDATE public.restaurants SET store_whatsapp = $2 WHERE id = $1 AND NULLIF(BTRIM(store_whatsapp), '') IS NULL",
        [restaurantId, phone]
    );
}
