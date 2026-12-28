import { cache } from "react";
import { createSupabaseServerClient } from "@/lib/database/supabaseServerClient";

// Shared within a render request by the menu and its SEO metadata.
export const getPublicMenuRestaurant = cache(async (slug: string) => {
    // File requests such as favicon.ico, apple-touch-icon.png and .well-known
    // are not restaurant slugs and must not query the database.
    if (slug.includes(".")) return null;

    const supabase = createSupabaseServerClient();
    const { data, error } = await supabase
        .from("restaurants")
        .select(
            "id, name, paused_at, is_closed, manual_open_until, vacation_period, logo_url, rating, min_order_cents, description, banner_url, availability_json,delivery_fee_json, delivery_fee_mode, delivery_neighborhood_fee_json, small_city_mode_enabled, latitude, longitude, allowed_payment_methods, address, store_whatsapp, pickup_enabled, delivery_disabled, force_whatsapp_order_confirmation, allow_future_order_scheduling, preorder_only, preorder_availability_json, preorder_min_days, automatic_promotions, pizza_settings, first_time, vitrine_enabled, dark_menu_enabled, menu_brand_color, menu_watermark_disabled, service_fee_settings"
        )
        .eq("url_slug", slug)
        .maybeSingle();

    if (error) {
        console.error("[RESTAURANT_SEO] Failed to load restaurant:", error);
        return undefined;
    }

    return data;
});

