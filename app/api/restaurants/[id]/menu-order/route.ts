import { NextResponse } from "next/server";
import { requireRestaurantOwner, RestaurantOwnerAuthError } from "@/lib/auth/restaurantOwner";
import { query } from "@/lib/database/sql";
import { positiveLift } from "@/lib/menu/automaticOrder";
import { menuSamples, menuSettings } from "@/lib/services/menuOrdering";

type Context = { params: Promise<{ id: string }> };

function failure(error: unknown) {
    if (error instanceof RestaurantOwnerAuthError) return NextResponse.json({ error: error.message }, { status: error.status });
    return NextResponse.json({ error: "Não foi possível acessar a ordenação do cardápio." }, { status: 500 });
}

export async function GET(request: Request, context: Context) {
    try {
        const { id } = await context.params;
        await requireRestaurantOwner(request, id);
        const [settings, categories] = await Promise.all([
            menuSettings(id),
            query<{ id: string; name: string }>("SELECT id,name FROM categories WHERE restaurant_id=$1 ORDER BY position,id", [id]),
        ]);
        const ids = new Set(categories.rows.map(c => c.id));
        const lift = settings?.enabled ? positiveLift(await menuSamples(id, settings.revision)) : null;
        return NextResponse.json({
            enabled: settings?.enabled ?? false, pinned: settings?.pinned.filter(key => ids.has(key)) ?? [],
            categories: categories.rows, lift,
        });
    } catch (error) { return failure(error); }
}

export async function PATCH(request: Request, context: Context) {
    try {
        const { id } = await context.params;
        await requireRestaurantOwner(request, id);
        const { enabled, pinned } = await request.json();
        if (typeof enabled !== "boolean" || !Array.isArray(pinned) ||
            pinned.some(key => typeof key !== "string" || !/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(key))) {
            return NextResponse.json({ error: "Configuração inválida." }, { status: 400 });
        }
        const result = await query(`
            INSERT INTO imenu_private.menu_order_settings AS s (restaurant_id,enabled,pinned)
            SELECT $1,$2,$3::uuid[] WHERE cardinality($3::uuid[]) =
                (SELECT count(*) FROM categories WHERE restaurant_id=$1 AND id=ANY($3::uuid[]))
            ON CONFLICT (restaurant_id) DO UPDATE SET enabled=excluded.enabled, pinned=excluded.pinned,
                revision=CASE WHEN s.enabled=excluded.enabled AND s.pinned=excluded.pinned
                    THEN s.revision ELSE gen_random_uuid() END`, [id, enabled, pinned]);
        if (!result.rowCount) return NextResponse.json({ error: "Escolha apenas categorias deste restaurante." }, { status: 400 });
        return new NextResponse(null, { status: 204 });
    } catch (error) { return failure(error); }
}
