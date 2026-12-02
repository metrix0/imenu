import { withTransaction } from "@/lib/database/sql";
import { pizzaStockItemIds } from "@/lib/pizza/pricing";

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

export async function cancelUnpaidOnlineOrder(
    orderId: string, paymentRef?: string
): Promise<void> {
    await withTransaction(async (client) => {
        const orderResult = await client.query(
            `
                SELECT
                    id,
                    restaurant_id,
                    customer_phone,
                    status,
                    payment_ref,
                    loyalty_points_used
                FROM orders
                WHERE id = $1
                FOR UPDATE
            `,
            [orderId]
        );

        const order = orderResult.rows[0];

        if (
            !order ||
            order.status !==
                "pending_online_payment" ||
            (order.payment_ref && order.payment_ref !== paymentRef)
        ) {
            return;
        }

        const orderItemsResult =
            await client.query(
                `
                    SELECT item_id, quantity, pizza
                    FROM order_items
                    WHERE order_id = $1
                `,
                [orderId]
            );

        for (const orderItem of orderItemsResult.rows) {
            for (const stockItemId of pizzaStockItemIds(orderItem)) {
            await client.query(
                `
                    UPDATE items
                    SET
                        stock_quantity =
                            stock_quantity + $1,
                        is_available = true
                    WHERE id = $2
                      AND stock_enabled = true
                `,
                [
                    Number(orderItem.quantity) || 0,
                    stockItemId,
                ]
            );
            }
        }

        const pointsUsed =
            Number(order.loyalty_points_used) || 0;
        const cleanPhone = normalizePhone(
            order.customer_phone
        );

        if (
            pointsUsed > 0 &&
            (cleanPhone.length === 10 ||
                cleanPhone.length === 11)
        ) {
            const phoneCandidates = [
                cleanPhone,
                `55${cleanPhone}`,
            ];

            const balanceResult =
                await client.query(
                    `
                        SELECT customer_phone
                        FROM loyalty_balances
                        WHERE restaurant_id = $1
                          AND customer_phone =
                              ANY($2::text[])
                        ORDER BY
                            CASE
                                WHEN customer_phone = $3
                                    THEN 0
                                ELSE 1
                            END
                        LIMIT 1
                        FOR UPDATE
                    `,
                    [
                        order.restaurant_id,
                        phoneCandidates,
                        cleanPhone,
                    ]
                );

            const storedPhone =
                balanceResult.rows[0]
                    ?.customer_phone ||
                cleanPhone;

            await client.query(
                `
                    INSERT INTO loyalty_balances (
                        restaurant_id,
                        customer_phone,
                        current_count,
                        total_lifetime_count,
                        last_order_at
                    )
                    VALUES ($1, $2, $3, 0, NOW())
                    ON CONFLICT (
                        restaurant_id,
                        customer_phone
                    )
                    DO UPDATE SET
                        current_count =
                            loyalty_balances.current_count +
                            EXCLUDED.current_count,
                        last_order_at = NOW()
                `,
                [
                    order.restaurant_id,
                    storedPhone,
                    pointsUsed,
                ]
            );
        }

        await client.query(
            `
                UPDATE orders
                SET
                    status =
                        'canceled'::public.order_status,
                    loyalty_points_used = 0,
                    updated_at = NOW()
                WHERE id = $1
            `,
            [orderId]
        );
    });
}
