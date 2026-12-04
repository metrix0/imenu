import { supabase } from "@/lib/database/supabaseClient";
import type { ContactPhones } from "@/lib/utils/contactPhones";

export const OWNER_PHONE_UPDATED_EVENT = "imenu:owner-phone-updated";
export type OwnerPhoneUpdatedDetail = { restaurantId: string; phone: string };

export async function restaurantContactPhones(restaurantId: string, change?: { field: "phone" | "store_whatsapp"; value: string }): Promise<ContactPhones> {
    const { data: { session } } = await supabase.auth.getSession();
    if (!session) throw new Error("Sua sessão expirou. Entre novamente.");
    const response = await fetch(`/api/restaurants/${restaurantId}/contact-phones`, {
        method: change ? "PATCH" : "GET",
        headers: { Authorization: `Bearer ${session.access_token}`, "Content-Type": "application/json" },
        ...(change && { body: JSON.stringify(change) }),
        cache: "no-store",
    });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || "Não foi possível atualizar os telefones.");
    return data as ContactPhones;
}
