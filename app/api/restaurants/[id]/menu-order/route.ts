import { NextResponse } from "next/server";
import { requireRestaurantOwner, RestaurantOwnerAuthError } from "@/lib/auth/restaurantOwner";
import { query } from "@/lib/database/sql";
import { positiveLift } from "@/lib/menu/automaticOrder";
import { menuSamples, menuSettings } from "@/lib/services/menuOrdering";
import { hasIMenuPlusAccess } from "@/lib/addons/access";

type Context = { params: Promise<{ id: string }> };

const plusRequired = () => NextResponse.json({
    error: "A otimização automática do cardápio com IA é exclusiva do iMenu Plus.", code: "PLUS_REQUIRED",
}, { status: 403, headers: { "Cache-Control": "no-store" } });

function failure(error: unknown) {
    if (error instanceof RestaurantOwnerAuthError) return NextResponse.json({ error: error.message }, { status: error.status });
    return NextResponse.json({ error: "Não foi possível acessar a ordenação do cardápio." }, { status: 500 });
}

export async function GET(request: Request, context: Context) {
    try {
        const { id } = await context.params;
        await requireRestaurantOwner(request, id);
        if (!(await hasIMenuPlusAccess(id))) return plusRequired();
        const [settings, categories] = await Promise.all([
            menuSettings(id, true),
            query<{ id: string; name: string }>("SELECT id,name FROM categories WHERE restaurant_id=$1 ORDER BY position,id", [id]),
        ]);
        const ids = new Set(categories.rows.map(c => c.id));
        const demoSamples = settings?.demo_samples;
        const demo = demoSamples != null;
        const lift = demoSamples ? positiveLift(demoSamples) :
            settings?.enabled ? positiveLift(await menuSamples(id, settings.revision)) : null;
        return NextResponse.json({
            enabled: settings?.enabled ?? false, pinned: settings?.pinned.filter(key => ids.has(key)) ?? [],
            categories: categories.rows, lift, demo, configured: Boolean(settings),
        });
    } catch (error) { return failure(error); }
}

export async function PATCH(request: Request, context: Context) {
    try {
        const { id } = await context.params;
        await requireRestaurantOwner(request, id);
        if (!(await hasIMenuPlusAccess(id))) return plusRequired();
        const { enabled, pinned } = await request.json();
        if (typeof enabled !== "boolean" || (pinned !== undefined && (!Array.isArray(pinned) ||
            pinned.some(key => typeof key !== "string" || !/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(key))))) {
            return NextResponse.json({ error: "Configuração inválida." }, { status: 400 });
        }
        const result = await query(`
            INSERT INTO imenu_private.menu_order_settings AS s (restaurant_id,enabled,pinned)
            SELECT $1,$2,COALESCE($3::uuid[], '{}') WHERE $3::uuid[] IS NULL OR cardinality($3::uuid[]) =
                (SELECT count(*) FROM categories WHERE restaurant_id=$1 AND id=ANY($3::uuid[]))
            ON CONFLICT (restaurant_id) DO UPDATE SET enabled=excluded.enabled, pinned=COALESCE($3::uuid[], s.pinned),
                revision=CASE WHEN s.enabled=excluded.enabled AND ($3::uuid[] IS NULL OR s.pinned=excluded.pinned)
                    THEN s.revision ELSE gen_random_uuid() END`, [id, enabled, pinned ?? null]);
        if (!result.rowCount) return NextResponse.json({ error: "Escolha apenas categorias deste restaurante." }, { status: 400 });
        return new NextResponse(null, { status: 204 });
    } catch (error) { return failure(error); }
}
