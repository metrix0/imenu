import { NextResponse } from "next/server";
import { createSupabaseServerClient } from "@/lib/database/supabaseServerClient";
import { hasIMenuPlusAccess } from "@/lib/addons/access";
import { getStaffRestaurant, STAFF_OPEN_TABLE_STATUSES } from "@/lib/auth/staffAccess";
import { RestaurantOwnerAuthError } from "@/lib/auth/restaurantOwner";
import { recentDeliveryDays, recentDeliveryRange, deliveryDateKey } from "@/lib/delivery/staffPanelDates";

const ORDER_SELECT = "id, restaurant_id, display_id, created_at, updated_at, scheduled_for, delivery_eta, status, customer_name, customer_phone, customer_address, subtotal_cents, delivery_cents, service_fee_percentage, service_fee_cents, total_cents, payment_method, is_delivery, table_id, table_name_snapshot, coupon_discount_cents, coupon_code, loyalty_points_used, loyalty_credited, applied_promotion, order_items(id, item_id, pizza, quantity, price_cents, name, observation, total_cents, original_value, order_item_subitems(id, subitem_id, name, price_cents, quantity))";
const TABLE_SELECT = "id, name, public_token, position";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function respond(data: unknown, status = 200) {
    return NextResponse.json(data, { status, headers: { "Cache-Control": "private, no-store" } });
}

function checked<T>(result: { data: T; error: unknown }): T {
    if (result.error) throw result.error;
    return result.data;
}

export async function GET(request: Request) {
    try {
        const restaurant = await getStaffRestaurant(request);
        if (!restaurant) throw new RestaurantOwnerAuthError("Link de acesso inválido.", 401);
        const { searchParams } = new URL(request.url);
        const panel = searchParams.get("panel");
        const action = searchParams.get("action");
        if (panel !== "garcom" && panel !== "motoboy") return respond({ error: "Painel inválido." }, 400);
        const id = restaurant.id;
        if (action === "restaurant") {
            return respond({ ...restaurant, ...(panel === "motoboy" ? { plus: await hasIMenuPlusAccess(id) } : {}) });
        }

        const db = createSupabaseServerClient();
        const tables = () => db.from("restaurant_tables").select(TABLE_SELECT).eq("restaurant_id", id)
            .eq("is_active", true).order("position", { ascending: true }).order("created_at", { ascending: true });

        if (panel === "motoboy" && action === "orders") {
            const requested = Number(searchParams.get("limit"));
            const limit = Number.isSafeInteger(requested) ? Math.min(1000, Math.max(50, requested)) : 50;
            const { start, end } = recentDeliveryRange();
            const [pending, delivered] = await Promise.all([
                db.from("orders").select(ORDER_SELECT).eq("restaurant_id", id).eq("is_delivery", "entrega")
                    .eq("status", "delivering").order("created_at", { ascending: false }),
                db.from("orders").select(ORDER_SELECT).eq("restaurant_id", id).eq("is_delivery", "entrega")
                    .eq("status", "done").gte("updated_at", start).lt("updated_at", end)
                    .order("updated_at", { ascending: false }).order("id", { ascending: false }).limit(limit + 1),
            ]);
            return respond({ pending: checked(pending), delivered: checked(delivered) });
        }

        if (panel === "garcom" && action === "orders") {
            const [tableResult, orderResult] = await Promise.all([
                tables(),
                db.from("orders").select("id, display_id, created_at, customer_name, status, total_cents, payment_method, is_delivery, table_id, table_name_snapshot, order_items(name, quantity, price_cents)")
                    .eq("restaurant_id", id).eq("is_delivery", "mesa").in("status", STAFF_OPEN_TABLE_STATUSES)
                    .not("table_id", "is", null).order("created_at", { ascending: false }).limit(100),
            ]);
            return respond({ tables: checked(tableResult), orders: checked(orderResult) });
        }

        if (panel === "garcom" && action === "menu") {
            const now = new Date().toISOString();
            const [categories, items, tableResult, settings, promotions] = await Promise.all([
                db.from("categories").select("id, name, position, availability_schedule, is_paused")
                    .eq("restaurant_id", id).order("position", { ascending: true }),
                db.from("items").select("id, category_id, name, description, price_cents, image_path, is_available, available_for_delivery, available_for_salao, position, stock_enabled, stock_quantity")
                    .eq("restaurant_id", id).eq("is_available", true).order("position", { ascending: true }),
                tables(),
                db.from("restaurants").select("automatic_promotions, pizza_settings, id").eq("id", id).single(),
                db.from("promotions").select("item_id, type, value").eq("restaurant_id", id).eq("active", true)
                    .lte("starts_at", now).or(`ends_at.gte.${now},ends_at.is.null`),
            ]);
            return respond({ categories: checked(categories), items: checked(items), tables: checked(tableResult), settings: checked(settings), promotions: checked(promotions) });
        }

        if (action === "order") {
            const orderId = searchParams.get("id") || "";
            if (!UUID.test(orderId)) return respond({ error: "Pedido inválido." }, 400);
            const order = checked(await db.from("orders").select(ORDER_SELECT)
                .eq("restaurant_id", id).eq("id", orderId)
                .eq("is_delivery", panel === "garcom" ? "mesa" : "entrega")
                .in("status", panel === "garcom" ? STAFF_OPEN_TABLE_STATUSES : ["delivering", "done"]).maybeSingle());
            if (!order || (panel === "garcom" && !order.table_id) ||
                (panel === "motoboy" && order.status === "done" &&
                    !recentDeliveryDays().some(day => day.dateKey === deliveryDateKey(order.updated_at)))) {
                return respond({ error: "Pedido não encontrado." }, 404);
            }
            if (panel === "garcom") {
                const ids = [...new Set(order.order_items.flatMap(item => item.order_item_subitems.map(sub => sub.subitem_id)).filter(Boolean))];
                const metadata = ids.length ? checked(await db.from("subitems").select("id, item_subcategory_id").in("id", ids)) : [];
                return respond({ ...order, subitem_metadata: metadata });
            }
            return respond(order);
        }

        return respond({ error: "Acesso negado." }, 403);
    } catch (error) {
        if (error instanceof RestaurantOwnerAuthError) return respond({ error: error.message }, error.status);
        console.error("[STAFF] Falha ao carregar painel:", error instanceof Error ? error.name : "database error");
        return respond({ error: "Não foi possível carregar o painel." }, 500);
    }
}
