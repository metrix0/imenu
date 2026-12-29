import { NextResponse } from "next/server";
import { requireRestaurantOwner, RestaurantOwnerAuthError } from "@/lib/auth/restaurantOwner";
import { hasIMenuPlusAccess } from "@/lib/addons/access";
import { recordPlusFeatureTrials } from "@/lib/addons/featureTrials";
import { query } from "@/lib/database/sql";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function PATCH(request: Request) {
    let body: unknown;
    try {
        body = await request.json();
    } catch {
        return NextResponse.json({ error: "Dados inválidos." }, { status: 400 });
    }

    if (!body || typeof body !== "object") {
        return NextResponse.json({ error: "Dados inválidos." }, { status: 400 });
    }
    const { restaurantId, enabled } = body as { restaurantId?: unknown; enabled?: unknown };
    if (typeof restaurantId !== "string" || !UUID.test(restaurantId) || typeof enabled !== "boolean") {
        return NextResponse.json({ error: "Dados inválidos." }, { status: 400 });
    }

    try {
        await requireRestaurantOwner(request, restaurantId);
        if (enabled && !(await hasIMenuPlusAccess(restaurantId))) {
            return NextResponse.json(
                { error: "A remoção da marca d’água é exclusiva do iMenu Plus." },
                { status: 403, headers: { "Cache-Control": "no-store" } },
            );
        }

        const { rows } = await query<{ menu_watermark_disabled: boolean }>(
            "UPDATE public.restaurants SET menu_watermark_disabled = $2, updated_at = NOW() WHERE id = $1 RETURNING menu_watermark_disabled",
            [restaurantId, enabled],
        );
        if (!rows.length) {
            return NextResponse.json({ error: "Restaurante não encontrado." }, { status: 404 });
        }
        if (rows[0].menu_watermark_disabled) await recordPlusFeatureTrials(restaurantId, ["menu_watermark"]);
        return NextResponse.json(
            { enabled: rows[0].menu_watermark_disabled },
            { headers: { "Cache-Control": "no-store" } },
        );
    } catch (error) {
        const status = error instanceof RestaurantOwnerAuthError ? error.status : 500;
        if (status === 500) console.error("[MENU_WATERMARK]", error);
        return NextResponse.json(
            { error: status === 500 ? "Não foi possível salvar a marca d’água." : (error as Error).message },
            { status, headers: { "Cache-Control": "no-store" } },
        );
    }
}
