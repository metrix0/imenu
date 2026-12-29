import { loadLoyaltyOffer } from "@/lib/services/loyaltyOffer";
import { loyaltyCycleJoin, loyaltyCount } from "@/lib/services/loyaltyCycles";
import { NextResponse } from "next/server";
import { query } from "@/lib/database/sql";

export const dynamic = "force-dynamic";

function normalizePhone(value: unknown): string {
    let digits = String(value ?? "").replace(/\D/g, "");

    if (
        digits.startsWith("55") &&
        (digits.length === 12 || digits.length === 13)
    ) {
        digits = digits.slice(2);
    }

    return digits;
}

export async function GET(request: Request) {
    const restaurantId = new URL(request.url).searchParams.get("restaurant_id")?.trim();
    if (!restaurantId) return NextResponse.json({ error: "Restaurante não identificado." }, { status: 400 });
    try {
        return NextResponse.json(await loadLoyaltyOffer(restaurantId));
    } catch (error) {
        console.error("[FIDELIDADE] Erro ao buscar programa:", error);
        return NextResponse.json({ error: "Não foi possível carregar a fidelidade." }, { status: 500 });
    }
}

export async function POST(request: Request) {
    try {
        const body = await request.json();
        const restaurantId = String(
            body?.restaurant_id ?? ""
        ).trim();
        const cleanPhone = normalizePhone(body?.phone);

        if (!restaurantId) {
            return NextResponse.json(
                { error: "Restaurante não identificado." },
                { status: 400 }
            );
        }

        if (
            cleanPhone.length !== 10 &&
            cleanPhone.length !== 11
        ) {
            return NextResponse.json(
                { error: "Número de WhatsApp inválido." },
                { status: 400 }
            );
        }

        const phoneCandidates = [
            cleanPhone,
            `55${cleanPhone}`,
        ];

        if (body?.reorder_id) {
            // Only return the catalog choices needed to rebuild a completed purchase.
            const result = await query(`
                SELECT line.item_id, line.quantity, line.name,
                       (SELECT json_agg(flavor->>'item_id')
                        FROM json_array_elements(line.pizza::json->'flavors') flavor) AS flavors,
                       (SELECT json_agg(json_build_object('id', extra.subitem_id, 'quantity', extra.quantity))
                        FROM order_item_subitems extra WHERE extra.order_item_id = line.id) AS extras
                FROM orders o JOIN order_items line ON line.order_id = o.id
                WHERE o.restaurant_id = $1 AND o.id = $3 AND o.status = 'done'
                  AND regexp_replace(o.customer_phone, '[^0-9]', '', 'g') = ANY($2::text[])
                  AND line.total_cents > 0
            `, [restaurantId, phoneCandidates, body.reorder_id]);
            return NextResponse.json(result.rows);
        }

        const balanceQuery = `
            SELECT b.id, b.restaurant_id, b.customer_phone,
                ${loyaltyCount} AS current_count, b.total_lifetime_count, b.last_order_at, cycle.expires_at
            FROM loyalty_balances b
            ${loyaltyCycleJoin}
            WHERE b.restaurant_id = $1
              AND b.customer_phone = ANY($2::text[])
            ORDER BY CASE WHEN b.customer_phone = $3 THEN 0 ELSE 1 END,
                b.last_order_at DESC NULLS LAST
            LIMIT 1
        `;

        const ordersQuery = `
            SELECT
                id,
                display_id,
                status,
                total_cents,
                created_at,
                loyalty_credited,
                loyalty_points_used,
                subtotal_cents,
                delivery_cents,
                service_fee_cents,
                is_delivery,
                ARRAY(
                    SELECT json_build_object(
                        'id', line.id, 'name', line.name, 'quantity', line.quantity,
                        'total_cents', line.total_cents,
                        'extras', ARRAY(
                            SELECT json_build_object('name', extra.name, 'quantity', extra.quantity)
                            FROM order_item_subitems extra
                            WHERE extra.order_item_id = line.id
                            ORDER BY extra.id
                        )
                    )
                    FROM order_items line
                    WHERE line.order_id = orders.id
                    ORDER BY line.id
                ) AS items
            FROM orders
            WHERE restaurant_id = $1
              AND regexp_replace(
                    COALESCE(customer_phone, ''),
                    '[^0-9]',
                    '',
                    'g'
                  ) = ANY($2::text[])
            ORDER BY created_at DESC
            LIMIT 20
        `;

        const [balanceResult, ordersResult, program] = await Promise.all([
            query(balanceQuery, [restaurantId, phoneCandidates, cleanPhone]),
            query(ordersQuery, [restaurantId, phoneCandidates]),
            loadLoyaltyOffer(restaurantId),
        ]);

        return NextResponse.json({
            balance: balanceResult.rows[0] || null,
            orders: ordersResult.rows,
            program: program?.closing && !(Number(balanceResult.rows[0]?.current_count) > 0) ? null : program,
        });
    } catch (error) {
        console.error(
            "[FIDELIDADE] Erro ao buscar status:",
            error
        );

        return NextResponse.json(
            {
                error:
                    "Não foi possível carregar a fidelidade.",
            },
            { status: 500 }
        );
    }
}
