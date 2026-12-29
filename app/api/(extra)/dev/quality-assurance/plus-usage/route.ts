import { NextResponse } from "next/server";
import { authorize } from "@/lib/dev/authorize";
import { query } from "@/lib/database/sql";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

import { dashboardUsageSql, measuredFeatures, profileUsageSql, type DashboardUsageRow } from "@/lib/dev/plusUsage";
import { normalizeMenuBrandColor } from "@/lib/menu/brandColor";
import { getPlusFeatureTrials } from "@/lib/addons/featureTrials";
import { getSentPlusActivationBlasts } from "@/lib/dev/plusActivationBlast";

export async function GET(request: Request) {
    try {
        const authError = await authorize(request);
        if (authError) return authError;
        const restaurantId = new URL(request.url).searchParams.get("restaurant_id");
        if (restaurantId !== null && !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(restaurantId)) {
            return NextResponse.json({ error: "Restaurante inválido." }, { status: 400 });
        }
        const { rows } = await query<DashboardUsageRow>(restaurantId ? profileUsageSql : dashboardUsageSql, [restaurantId ? [restaurantId] : null]);
        const ids = rows.map(row => row.id);
        const [sentBlasts, trials] = await Promise.all([
            getSentPlusActivationBlasts(ids),
            getPlusFeatureTrials(ids),
        ]);
        return NextResponse.json({ restaurants: rows.map(row => {
            const darkTheme = Number(row.dark_menu) > 0;
            const customColor = normalizeMenuBrandColor(row.menu_brand_color) !== null;
            return {
                id: row.id,
                name: row.name,
                activatedAt: row.activated_at,
                onboardingCompletedAt: row.onboarding_completed_at ?? null,
                gmvCents: Number(row.gmv),
                previousGmvCents: Number(row.previous_gmv),
                activationBlast: sentBlasts.get(row.id) ?? null,
                ready: { marketing: row.marketing_ready, whatsapp_ai: row.bot_ready, order_notifications: row.notifications_ready },
                salesEngagement: { views: Number(row.sales_views), messages: Number(row.sales_messages), applied: Number(row.sales_applied) },
                menuAppearance: { darkTheme, customColor },
                firstTrials: trials.get(row.id) ?? {},
                usage: {
                    ...Object.fromEntries(measuredFeatures.map(key => [key, row[key] === null ? null : Number(row[key])])),
                    dark_menu: Number(darkTheme || customColor),
                    conversas: row.conversas,
                    menu_ordering: row.menu_ordering,
                    menu_watermark: row.menu_watermark,
                },
            };
        }) });
    } catch (error) {
        console.error("[DEV_PLUS_USAGE]", error);
        return NextResponse.json({ error: "Não foi possível carregar a adoção do iMenu Plus." }, { status: 500 });
    }
}
