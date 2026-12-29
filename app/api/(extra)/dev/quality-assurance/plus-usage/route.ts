import { NextResponse } from "next/server";
import { authorize } from "@/lib/dev/authorize";
import { query } from "@/lib/database/sql";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

import { measuredFeatures, profileUsageSql, usageSql, type UsageRow } from "@/lib/dev/plusUsage";
import { getSentPlusActivationBlasts } from "@/lib/dev/plusActivationBlast";

export async function GET(request: Request) {
    try {
        const authError = await authorize(request);
        if (authError) return authError;
        const restaurantId = new URL(request.url).searchParams.get("restaurant_id");
        if (restaurantId !== null && !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(restaurantId)) {
            return NextResponse.json({ error: "Restaurante inválido." }, { status: 400 });
        }
        const { rows } = await query<UsageRow & { onboarding_completed_at?: string | null }>(restaurantId ? profileUsageSql : usageSql, [restaurantId ? [restaurantId] : null]);
        const sentBlasts = await getSentPlusActivationBlasts(rows.map(row => row.id));
        return NextResponse.json({ restaurants: rows.map(row => ({
            id: row.id,
            name: row.name,
            activatedAt: row.activated_at,
            onboardingCompletedAt: row.onboarding_completed_at ?? null,
            gmvCents: Number(row.gmv),
            previousGmvCents: Number(row.previous_gmv),
            activationBlast: sentBlasts.get(row.id) ?? null,
            ready: { marketing: row.marketing_ready, whatsapp_ai: row.bot_ready, order_notifications: row.notifications_ready },
            salesEngagement: { views: Number(row.sales_views), messages: Number(row.sales_messages), applied: Number(row.sales_applied) },
            usage: Object.fromEntries(measuredFeatures.map(key => [key, row[key] === null ? null : Number(row[key])])),
        })) });
    } catch (error) {
        console.error("[DEV_PLUS_USAGE]", error);
        return NextResponse.json({ error: "Não foi possível carregar a adoção do iMenu Plus." }, { status: 500 });
    }
}
