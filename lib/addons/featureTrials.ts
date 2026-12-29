import { query } from "@/lib/database/sql";

export type PlusTrialFeature =
    | "whatsapp_ai"
    | "automatic_upsell"
    | "dark_menu"
    | "menu_watermark"
    | "menu_media"
    | "menu_pdf"
    | "orders_export";

export type PlusFeatureTrials = Partial<Record<PlusTrialFeature, string>>;
type SavedEvidence = { feature: "automatic_upsell" } | { feature: "menu_media"; itemId: string };

export async function recordPlusFeatureTrials(
    restaurantId: string,
    features: readonly PlusTrialFeature[],
    evidence?: SavedEvidence,
) {
    if (!features.length) return;
    const saved = evidence?.feature === "menu_media" ? `AND EXISTS (
        SELECT 1 FROM public.items i
        WHERE i.restaurant_id = $1 AND i.id = $3
          AND jsonb_array_length(CASE WHEN jsonb_typeof(i.gallery_media::jsonb) = 'array'
              THEN i.gallery_media::jsonb ELSE '[]'::jsonb END) > 0
    )` : evidence?.feature === "automatic_upsell" ? `AND EXISTS (
        SELECT 1 FROM public.automatic_upsell u WHERE u.restaurant_id = $1 AND u.enabled IS TRUE
    )` : "";
    const params = evidence?.feature === "menu_media" ? [restaurantId, features, evidence.itemId] : [restaurantId, features];
    try {
        await query(`
            INSERT INTO imenu_private.plus_feature_trials (restaurant_id, feature_key)
            SELECT $1, trial.feature_key FROM unnest($2::text[]) AS trial(feature_key)
            WHERE EXISTS (
                SELECT 1 FROM public.restaurant_addons a
                WHERE a.restaurant_id = $1 AND a.product_key = 'ia_plus'
                  AND public.imenu_plus_has_access(a, NOW())
            )
            ${saved}
            ON CONFLICT (restaurant_id, feature_key) DO NOTHING
        `, params);
    } catch (error) {
        // An unavailable reporting write must not fail a saved setting or a completed export.
        console.error("[PLUS_FEATURE_TRIALS] Record failed", { restaurantId, features, error });
    }
}

export async function getPlusFeatureTrials(restaurantIds: string[]) {
    const trials = new Map<string, PlusFeatureTrials>();
    if (!restaurantIds.length) return trials;

    const { rows } = await query<{ restaurant_id: string; feature_key: PlusTrialFeature; first_tried_at: Date }>(
        `SELECT restaurant_id, feature_key, first_tried_at
          FROM imenu_private.plus_feature_trials WHERE restaurant_id = ANY($1::uuid[])`,
        [restaurantIds],
    );
    for (const row of rows) {
        const features = trials.get(row.restaurant_id) ?? {};
        features[row.feature_key] = row.first_tried_at.toISOString();
        trials.set(row.restaurant_id, features);
    }
    return trials;
}
