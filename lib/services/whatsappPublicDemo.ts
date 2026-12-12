import { query } from "@/lib/database/sql";

// This public demo is bound to the specifically designated example restaurant.
export async function getPublicWhatsAppDemoRestaurant() {
    const { rows } = await query<{ id: string; name: string | null; logo_url: string | null }>(
        "SELECT id, name, logo_url FROM public.restaurants WHERE id = $1 AND url_slug = $2 AND paused_at IS NULL LIMIT 1",
        ["381da86f-b1b2-414c-aefb-ade7820dafba", "pizzaria-la-grucia"],
    );
    return rows[0] ?? null;
}
