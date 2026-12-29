// app/api/orders/[id]/route.ts
import { getStaffRestaurant, assertStaffRestaurant, assertStaffTableOrder } from "@/lib/auth/staffAccess";
import { NextResponse } from "next/server";
import { query, withTransaction } from "@/lib/database/sql";
import { requireRestaurantOwner, RestaurantOwnerAuthError } from "@/lib/auth/restaurantOwner";

// ================================
// GET — returns order + items + subitems
// ================================
export async function GET(
    _: Request,
    context: { params: Promise<{ id: string }> }
) {
    try {
        const { id } = await context.params;

        // --------------------------
        // 1) Load order
        // --------------------------
        const {
            rows: [order],
        } = await query(
            `
    SELECT 
        id,
        status,
        subtotal_cents,
        applied_promotion,
        delivery_cents,
        service_fee_cents,
        service_fee_percentage,
        total_cents,
        delivery_eta,
        scheduled_for,
        payment_method,
        is_delivery,
        table_id,
        table_name_snapshot,
        customer_name,
        customer_phone,
        customer_address,
        restaurant_id,
        created_at,
        payment_ref,
        payment_paid_at IS NOT NULL AS online_payment_confirmed,
        pix_qr_base64,
        pix_copia_cola
    FROM orders
    WHERE id = $1
    `,
            [id]
        );

        if (!order) {
            return NextResponse.json({ error: "Not found" }, { status: 404 });
        }

        // --------------------------
        // 2) Load items
        // --------------------------
        const { rows: orderItems } = await query(
            `
            SELECT
                oi.id,
                oi.item_id,
                oi.name,
                oi.price_cents,
                oi.pizza,
                oi.quantity,
                oi.observation,
                oi.total_cents
            FROM order_items oi
            WHERE oi.order_id = $1
            ORDER BY oi.id ASC
            `,
            [id]
        );

        // --------------------------
        // 3) Load ALL subitems in one query
        // NOTE: use column 'name' from table and alias it to subitem_name
        // --------------------------
        const { rows: subitems } = await query(
            `
            SELECT
                ois.id,
                ois.order_item_id,
                ois.subitem_id,
                ois.name   AS subitem_name,
                ois.quantity,
                ois.price_cents
            FROM order_item_subitems ois
            WHERE ois.order_item_id IN (
                SELECT id FROM order_items WHERE order_id = $1
            )
            ORDER BY ois.order_item_id ASC
            `,
            [id]
        );

        // --------------------------
        // 4) Attach subitems → items
        // --------------------------
        const itemsWithSubitems = orderItems.map((item) => ({
            ...item,
            subitems: subitems.filter((s) => s.order_item_id === item.id),
        }));

        // --------------------------
        // RETURN full order object
        // --------------------------
        return NextResponse.json({
            ...order,
            items: itemsWithSubitems,
        });
    } catch (err: any) {
        console.error("❌ FATAL /api/orders/[id] GET:", err);
        return NextResponse.json(
            { error: err.message ?? "Internal error" },
            { status: 500 }
        );
    }
}

// ================================
// PATCH — delivery_eta + total_cents support
// ================================
export async function PATCH(
    req: Request,
    context: { params: Promise<{ id: string }> }
) {
    const { id } = await context.params;
    if (!ORDER_ID_PATTERN.test(id)) return NextResponse.json({ error: "Pedido inválido." }, { status: 400 });
    const body = await req.json();
    let restaurantId: string;
    try {
        const { rows: [order] } = await query<{ restaurant_id: string }>("SELECT restaurant_id FROM public.orders WHERE id = $1", [id]);
        if (!order) return NextResponse.json({ error: "Pedido não encontrado." }, { status: 404 });
        await requireRestaurantOwner(req, order.restaurant_id);
        restaurantId = order.restaurant_id;
    } catch (error) {
        return NextResponse.json({ error: error instanceof RestaurantOwnerAuthError ? error.message : "Não foi possível atualizar o pedido." }, { status: error instanceof RestaurantOwnerAuthError ? error.status : 500 });
    }

    const allowedFields: { [key: string]: string } = {
        status: "status",
        customer_name: "customer_name",
        customer_phone: "customer_phone",
        customer_address: "customer_address",
        delivery_cents: "delivery_cents",
        total_cents: "total_cents",
        delivery_eta: "delivery_eta",
        is_delivery: "is_delivery",
        user_id: "user_id",
    };

    const fieldsToUpdate: string[] = [];
    const values: any[] = [id, restaurantId];
    let i = 3;

    for (const key in body) {
        if (allowedFields[key]) {
            let value = body[key];
            if (key.includes("_json")) value = JSON.stringify(value);

            fieldsToUpdate.push(`${allowedFields[key]} = $${i++}`);
            values.push(value);
        }
    }

    if (fieldsToUpdate.length === 0) {
        return NextResponse.json(
            { error: "Nenhum campo válido fornecido" },
            { status: 400 }
        );
    }

    try {
        const update = `UPDATE orders SET ${fieldsToUpdate.join(", ")} WHERE id = $1 AND restaurant_id = $2`;
        await query(update, values);


        return NextResponse.json({ ok: true });
    } catch (error) {
        console.error(`Erro ao atualizar pedido ${id}:`, error);
        return NextResponse.json(
            { error: (error as Error).message },
            { status: 500 }
        );
    }
}

const ORDER_ID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// Delete from history, including dependent print jobs and order line items.
export async function DELETE(
    request: Request,
    context: { params: Promise<{ id: string }> }
) {
    try {
        const { id } = await context.params;
        const body = await request.json().catch(() => null);
        const restaurantId = body?.restaurant_id;
        if (!ORDER_ID_PATTERN.test(id) || typeof restaurantId !== "string" || !ORDER_ID_PATTERN.test(restaurantId)) {
            return NextResponse.json({ error: "Pedido inválido." }, { status: 400 });
        }

        const staff = await getStaffRestaurant(request);
        if (staff) assertStaffRestaurant(staff, restaurantId);
        else await requireRestaurantOwner(request, restaurantId);

        await withTransaction(async (client) => {
            const order = await client.query<{
                id: string;
                payment_method: string | null;
                payment_ref: string | null;
                first_payout_status: string | null;
                restaurant_id: string;
                status: string;
                is_delivery: string | null;
                table_id: string | null;
            }>(
                `
                SELECT o.id, o.payment_method, o.payment_ref, o.restaurant_id, o.status, o.is_delivery, o.table_id,
                    (
                        SELECT p.status
                        FROM public.payouts p
                        WHERE p.restaurant_id = o.restaurant_id
                          AND p.created_at >= GREATEST(o.created_at, COALESCE(o.payment_paid_at, o.created_at))
                        ORDER BY p.created_at ASC, p.id ASC
                        LIMIT 1
                    ) AS first_payout_status
                FROM public.orders o
                WHERE o.id = $1 AND o.restaurant_id = $2
                FOR UPDATE OF o
                `,
                [id, restaurantId]
            );
            const lockedOrder = order.rows[0];
            if (!lockedOrder) {
                throw new RestaurantOwnerAuthError("Pedido não encontrado.", 404);
            }

            if (staff) assertStaffTableOrder(staff, lockedOrder);

            if (process.env.NFCE_ENV === "producao" && await (await import("@/lib/nfce/service")).hasFiscalDocumentInUse(client, id)) {
                throw new RestaurantOwnerAuthError("Resolva a NFC-e deste pedido antes de excluí-lo.", 409);
            }

            // The first payout after this payment's eligibility cutoff must be settled.
            if (
                lockedOrder.payment_method === "pix" &&
                lockedOrder.payment_ref &&
                lockedOrder.first_payout_status !== "paid"
            ) {
                throw new RestaurantOwnerAuthError(
                    "Este pedido não pode ser excluído enquanto o repasse Pix não estiver concluído. Repasses são realizados todos os dias às 12:00.",
                    409
                );
            }

            await client.query(
                "DELETE FROM public.print_jobs WHERE order_id = $1 AND restaurant_id = $2",
                [id, restaurantId]
            );
            // order_items, order_item_subitems and owner_push_order_events cascade.
            await client.query(
                "DELETE FROM public.orders WHERE id = $1 AND restaurant_id = $2",
                [id, restaurantId]
            );
        });

        return NextResponse.json({ ok: true });
    } catch (error) {
        const status = error instanceof RestaurantOwnerAuthError ? error.status : 500;
        if (status === 500) console.error("Erro ao excluir pedido:", error);
        return NextResponse.json(
            { error: status === 500 ? "Não foi possível excluir o pedido." : (error as Error).message },
            { status }
        );
    }
}
