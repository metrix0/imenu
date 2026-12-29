import { NextResponse } from "next/server";
import { requireRestaurantOwner, RestaurantOwnerAuthError } from "@/lib/auth/restaurantOwner";
import { hasIMenuPlusAccess } from "@/lib/addons/access";
import { recordPlusFeatureTrials } from "@/lib/addons/featureTrials";
import { normalizeMenuBrandColor } from "@/lib/menu/brandColor";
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
    const { restaurantId, color } = body as { restaurantId?: unknown; color?: unknown };
    if (typeof restaurantId !== "string" || !UUID.test(restaurantId) || (color !== null && (typeof color !== "string" || !/^#[0-9a-f]{6}$/i.test(color)))) {
        return NextResponse.json({ error: "Dados inválidos." }, { status: 400 });
    }

    try {
        await requireRestaurantOwner(request, restaurantId);
        if (!(await hasIMenuPlusAccess(restaurantId))) {
            return NextResponse.json(
                { error: "A personalização de cores é exclusiva do iMenu Plus." },
                { status: 403, headers: { "Cache-Control": "no-store" } },
            );
        }

        const { rows } = await query<{ menu_brand_color: string | null }>(
            "UPDATE public.restaurants SET menu_brand_color = $2, updated_at = NOW() WHERE id = $1 RETURNING menu_brand_color",
            [restaurantId, normalizeMenuBrandColor(color)],
        );
        if (!rows.length) {
            return NextResponse.json({ error: "Restaurante não encontrado." }, { status: 404 });
        }
        if (rows[0].menu_brand_color) await recordPlusFeatureTrials(restaurantId, ["dark_menu"]);
        return NextResponse.json(
            { color: rows[0].menu_brand_color },
            { headers: { "Cache-Control": "no-store" } },
        );
    } catch (error) {
        const status = error instanceof RestaurantOwnerAuthError ? error.status : 500;
        if (status === 500) console.error("[MENU_BRAND_COLOR]", error);
        return NextResponse.json(
            { error: status === 500 ? "Não foi possível salvar a cor do cardápio." : (error as Error).message },
            { status, headers: { "Cache-Control": "no-store" } },
        );
    }
}
