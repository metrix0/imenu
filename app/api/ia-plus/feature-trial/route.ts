import { NextResponse } from "next/server";
import { recordPlusFeatureTrials } from "@/lib/addons/featureTrials";
import { RestaurantOwnerAuthError, requireRestaurantOwner } from "@/lib/auth/restaurantOwner";

export const runtime = "nodejs";

const UUID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

export async function POST(request: Request) {
    const restaurantId = new URL(request.url).searchParams.get("restaurantId") ?? "";
    const body = await request.json().catch(() => null);
    const evidence = body?.feature === "automatic_upsell" ? { feature: "automatic_upsell" as const }
        : body?.feature === "menu_media" && typeof body.itemId === "string" && UUID.test(body.itemId)
            ? { feature: "menu_media" as const, itemId: body.itemId } : null;
    if (!UUID.test(restaurantId) || !evidence) {
        return NextResponse.json({ error: "Recurso ou restaurante inválido." }, { status: 400 });
    }

    try {
        await requireRestaurantOwner(request, restaurantId);
        await recordPlusFeatureTrials(restaurantId, [evidence.feature], evidence);
        return NextResponse.json({ ok: true });
    } catch (error) {
        if (error instanceof RestaurantOwnerAuthError) {
            return NextResponse.json({ error: error.message }, { status: error.status });
        }
        console.error("[PLUS_FEATURE_TRIALS] Confirmation failed", error);
        return NextResponse.json({ error: "Não foi possível confirmar o primeiro uso." }, { status: 500 });
    }
}
