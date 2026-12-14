// app/api/orders/[id]/status-order/route.ts
import { getStaffRestaurant, assertStaffCompletion } from "@/lib/auth/staffAccess";
import { after, NextResponse } from "next/server";
import { MercadoPagoConfig, PaymentRefund } from "mercadopago";

import { requestIfoodStatus, IfoodStatusError } from "@/lib/delivery/ifoodStatus";
import { dispatchCourier } from "@/lib/delivery/integrations";
import { withTransaction } from "@/lib/database/sql";
import { getAuthenticatedUser, RestaurantOwnerAuthError } from "@/lib/auth/restaurantOwner";
import {
    isPayZuPaymentRef,
    refundPayZuPixCharge,
} from "@/lib/payments/payzu";
import { notifyOrderStatusUpdate } from "@/lib/services/whatsappNotification";

import { pizzaStockItemIds } from "@/lib/pizza/pricing";

const VALID_STATUSES = [
    "pending_online_payment",
    "pending_physical_payment",
    "paid",
    "preparing",
    "delivering",
    "done",
    "canceled",
] as const;

class OrderStatusError extends Error {
    status: number;

    constructor(message: string, status: number) {
        super(message);
        this.name = "OrderStatusError";
        this.status = status;
    }
}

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

async function findBalancePhone(
    client: any,
    restaurantId: string,
    cleanPhone: string
): Promise<string | null> {
    const result = await client.query(
        `
            SELECT customer_phone
            FROM loyalty_balances
            WHERE restaurant_id = $1
              AND customer_phone = ANY($2::text[])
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
            restaurantId,
            [cleanPhone, `55${cleanPhone}`],
            cleanPhone,
        ]
    );

    return result.rows[0]?.customer_phone || null;
}

export async function PATCH(
    request: Request,
    context: {
        params: Promise<{ id: string }>;
    }
) {
    try {
        const { id } = await context.params;
        const staff = await getStaffRestaurant(request);
        const user = staff ? null : await getAuthenticatedUser(request);
        const body = await request.json();
        const status = String(body?.status || "");

        if (
            !VALID_STATUSES.includes(
                status as (typeof VALID_STATUSES)[number]
            )
        ) {
            throw new OrderStatusError("Invalid status provided", 400);
        }

        const changeStatus = () => withTransaction(async (client) => {
            const orderResult = await client.query(
                `
                        SELECT
                            id,
                            restaurant_id,
                            customer_phone,
                            loyalty_credited,
                            loyalty_points_used,
                            total_cents,
                            status,
                            payment_method,
                            payment_ref,
                            created_at,
                            is_delivery,
                            table_id,
                            EXISTS (SELECT 1 FROM delivery_imported_orders i WHERE i.order_id=orders.id) AS is_imported
                        FROM orders
                        WHERE id = $1
                        FOR UPDATE
                    `,
                [id]
            );

            const order = orderResult.rows[0];

            if (!order) {
                throw new OrderStatusError("Order not found", 404);
            }

            if (staff) {
                assertStaffCompletion(staff, order, status);
            } else {
                const ownerResult = await client.query(
                    "SELECT id FROM public.restaurants WHERE id = $1 AND user_id = $2 LIMIT 1",
                    [order.restaurant_id, user!.id]
                );
                if (!ownerResult.rows[0]) throw new OrderStatusError("Acesso negado.", 403);
            }

            if (order.is_imported) {
                await requestIfoodStatus(id, order.status, status);
                return { isTableOrder: false, isCounterOrder: false, statusChanged: false,
                    isImported: true, accepted: false, ifoodPending: status !== order.status, confirmedStatus: order.status,
                    fiscalOrder: null };
            }

            if (
                order.payment_method === "pix" &&
                order.status === "pending_online_payment" &&
                !["pending_online_payment", "canceled"].includes(status)
            ) {
                throw new OrderStatusError("Pagamento PIX ainda não confirmado.", 409);
            }

            if (
                status === "canceled" &&
                order.payment_method === "pix" &&
                order.status !== "pending_online_payment" &&
                order.status !== "canceled" &&
                order.status !== "paid"
            ) {
                throw new OrderStatusError(
                    "Pedidos Pix Online só podem ser rejeitados enquanto estão no status Pago.",
                    409
                );
            }

            if (
                status === "canceled" &&
                order.payment_method === "pix" &&
                order.status === "paid" &&
                Date.now() - new Date(order.created_at).getTime() > 60 * 60 * 1000
            ) {
                throw new OrderStatusError(
                    "Pedidos pagos com Pix Online há mais de 60 minutos não podem ser rejeitados. Se quiser, aceite o pedido normalmente e depois exclua-o na aba Histórico. Qualquer reembolso deve ser feito manualmente.",
                    409
                );
            }

            if (
                status === "canceled" &&
                order.payment_method === "pix" &&
                order.status !== "pending_online_payment" &&
                order.status !== "canceled"
            ) {
                if (!order.payment_ref) {
                    throw new OrderStatusError(
                        "Pagamento PIX sem referência para reembolso.",
                        409
                    );
                }

                try {
                    if (isPayZuPaymentRef(order.payment_ref)) {
                        const refund = await refundPayZuPixCharge({
                            transactionId: String(order.payment_ref),
                            clientReference: `refund-${id}`,
                        });
                        const refundStatus = String(
                            refund.refundStatus ?? ""
                        ).toUpperCase();
                        const transactionStatus = String(
                            refund.status ?? ""
                        ).toUpperCase();

                        if (
                            refundStatus &&
                            !["PENDING", "COMPLETED"].includes(
                                refundStatus
                            ) &&
                            transactionStatus !== "REFUNDED"
                        ) {
                            throw new Error(
                                `PayZu retornou refundStatus ${refundStatus}.`
                            );
                        }
                    } else {
                        const accessToken =
                            process.env.MERCADO_PAGO_ACCESS_TOKEN;

                        if (!accessToken) {
                            throw new OrderStatusError(
                                "Mercado Pago não configurado.",
                                500
                            );
                        }

                        const mercadoPago = new MercadoPagoConfig({
                            accessToken,
                        });

                        await new PaymentRefund(mercadoPago).total({
                            payment_id: String(order.payment_ref),
                            requestOptions: {
                                idempotencyKey: `order-${id}-full-refund`,
                            },
                        });
                    }
                } catch (refundError) {
                    if (refundError instanceof OrderStatusError) {
                        throw refundError;
                    }

                    console.error(
                        "[ORDERS] Falha ao reembolsar PIX:",
                        refundError
                    );

                    throw new OrderStatusError(
                        "Não foi possível realizar o reembolso. O pedido não foi cancelado.",
                        502
                    );
                }
            }

            // Order creation reserves stock for every item (including each pizza flavor).
            // The order is locked above, so repeated cancellation cannot restore it twice.
            if (status === "canceled" && ["pending_online_payment", "pending_physical_payment", "paid", "preparing", "delivering"].includes(order.status)) {
                const { rows: orderItems } = await client.query(
                    "SELECT item_id, quantity, pizza FROM order_items WHERE order_id = $1",
                    [id]
                );
                const quantities = new Map<string, number>();
                for (const item of orderItems) {
                    const quantity = Number(item.quantity);
                    if (!Number.isSafeInteger(quantity) || quantity <= 0) continue;
                    for (const stockId of pizzaStockItemIds(item)) {
                        if (!stockId) continue;
                        quantities.set(stockId, (quantities.get(stockId) || 0) + quantity);
                    }
                }
                for (const stockId of [...quantities.keys()].sort()) {
                    await client.query(
                        `UPDATE items
                         SET stock_quantity = stock_quantity + $1,
                             is_available = CASE WHEN stock_quantity <= 0 THEN true ELSE is_available END
                         WHERE id = $2 AND restaurant_id = $3
                           AND stock_enabled = true AND stock_quantity IS NOT NULL`,
                        [quantities.get(stockId), stockId, order.restaurant_id]
                    );
                }
            }

            const cleanPhone = normalizePhone(order.customer_phone);
            const hasValidPhone =
                cleanPhone.length === 10 || cleanPhone.length === 11;
            const pointsUsed = Number(order.loyalty_points_used) || 0;

            if (
                !order.is_imported &&
                status === "done" &&
                order.status !== "done" &&
                hasValidPhone &&
                !order.loyalty_credited &&
                pointsUsed === 0
            ) {
                const programResult = await client.query(
                    `
                            SELECT
                                min_order_value_cents,
                                goal_count
                            FROM loyalty_programs
                            WHERE restaurant_id = $1
                              AND active = true
                              AND reward_item_id IS NOT NULL
                              AND goal_count > 0
                            LIMIT 1
                        `,
                    [order.restaurant_id]
                );

                const program = programResult.rows[0];

                if (
                    program &&
                    Number(order.total_cents) >=
                        (Number(program.min_order_value_cents) || 0)
                ) {
                    const goal = Math.max(
                        1,
                        Number(program.goal_count) || 10
                    );

                    const storedPhone = await findBalancePhone(
                        client,
                        order.restaurant_id,
                        cleanPhone
                    );

                    if (storedPhone) {
                        const balanceResult = await client.query(
                            `
                                    SELECT current_count
                                    FROM loyalty_balances
                                    WHERE restaurant_id = $1
                                      AND customer_phone = $2
                                    FOR UPDATE
                                `,
                            [order.restaurant_id, storedPhone]
                        );

                        const currentCount =
                            Number(balanceResult.rows[0]?.current_count) || 0;

                        if (currentCount < goal) {
                            await client.query(
                                `
                                    UPDATE loyalty_balances
                                    SET
                                        current_count =
                                            current_count + 1,
                                        total_lifetime_count =
                                            total_lifetime_count + 1,
                                        last_order_at = NOW()
                                    WHERE restaurant_id = $1
                                      AND customer_phone = $2
                                `,
                                [order.restaurant_id, storedPhone]
                            );

                            await client.query(
                                `
                                    UPDATE orders
                                    SET loyalty_credited = true
                                    WHERE id = $1
                                `,
                                [id]
                            );
                        }
                    } else {
                        await client.query(
                            `
                                INSERT INTO loyalty_balances (
                                    restaurant_id,
                                    customer_phone,
                                    current_count,
                                    total_lifetime_count,
                                    last_order_at
                                )
                                VALUES (
                                    $1,
                                    $2,
                                    1,
                                    1,
                                    NOW()
                                )
                            `,
                            [order.restaurant_id, cleanPhone]
                        );

                        await client.query(
                            `
                                UPDATE orders
                                SET loyalty_credited = true
                                WHERE id = $1
                            `,
                            [id]
                        );
                    }
                }
            }

            if (!order.is_imported && status === "canceled" && hasValidPhone) {
                const storedPhone = await findBalancePhone(
                    client,
                    order.restaurant_id,
                    cleanPhone
                );
                const balancePhone = storedPhone || cleanPhone;

                if (order.loyalty_credited) {
                    if (storedPhone) {
                        await client.query(
                            `
                                UPDATE loyalty_balances
                                SET
                                    current_count =
                                        GREATEST(
                                            0,
                                            current_count - 1
                                        ),
                                    total_lifetime_count =
                                        GREATEST(
                                            0,
                                            total_lifetime_count - 1
                                        )
                                WHERE restaurant_id = $1
                                  AND customer_phone = $2
                            `,
                            [order.restaurant_id, storedPhone]
                        );
                    }

                    await client.query(
                        `
                            UPDATE orders
                            SET loyalty_credited = false
                            WHERE id = $1
                              AND loyalty_credited = true
                        `,
                        [id]
                    );
                }

                if (pointsUsed > 0) {
                    await client.query(
                        `
                            INSERT INTO loyalty_balances (
                                restaurant_id,
                                customer_phone,
                                current_count,
                                total_lifetime_count,
                                last_order_at
                            )
                            VALUES (
                                $1,
                                $2,
                                $3,
                                0,
                                NOW()
                            )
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
                        [order.restaurant_id, balancePhone, pointsUsed]
                    );

                    await client.query(
                        `
                            UPDATE orders
                            SET loyalty_points_used = 0
                            WHERE id = $1
                              AND loyalty_points_used > 0
                        `,
                        [id]
                    );
                }
            }

            await client.query(
                `
                    UPDATE orders
                    SET
                        status =
                            $1::public.order_status,
                        updated_at = NOW()
                    WHERE id = $2
                `,
                [status, id]
            );

            return {
                fiscalOrder: { restaurant: order.restaurant_id as string, type: order.is_delivery as string | null },
                isTableOrder:
                    String(order.is_delivery || "").toLowerCase() === "mesa",
                isCounterOrder: order.is_delivery === "balcao",
                statusChanged: order.status !== status,
                ifoodPending: false,
                confirmedStatus: status,
                isImported: order.is_imported,
                accepted: status === "preparing" && ["paid", "pending_physical_payment"].includes(order.status),
            };
        });

        const updateResult = await changeStatus();

        // Fiscal work must never delay, reject, or roll back an order status change.
        // Schedule it only after the order transaction commits and the HTTP response is sent.
        if (process.env.NFCE_ENV && updateResult.fiscalOrder) {
            const fiscalOrder = updateResult.fiscalOrder;
            try {
                after(async () => {
                    try {
                        const fiscal = await import("@/lib/nfce/service");
                        if (!fiscal.needsFiscalNote(status, fiscalOrder.type)) return;
                        const queued = await withTransaction(client =>
                            fiscal.queueOrderNote(client, fiscalOrder.restaurant, id, status, fiscalOrder.type));
                        if (queued) await fiscal.processNote(id);
                    } catch (error) {
                        console.error("[NFC-E] Falha ao enfileirar ou processar nota fiscal:", error);
                    }
                });
            } catch (error) {
                console.error("[NFC-E] Falha ao agendar emissão fiscal:", error);
            }
        }

        let courierError: string | null = null;
        if (updateResult.accepted) {
            courierError = await dispatchCourier(id).catch(() => "Pedido aceito. Não foi possível confirmar a solicitação do entregador. Confira em Integrações Delivery.");
        }

        if (!updateResult.isImported && !updateResult.isTableOrder && updateResult.statusChanged && (status !== "preparing" || updateResult.accepted)) {
            await notifyOrderStatusUpdate(id, status).catch((error) => {
                console.error(
                    "[ORDERS] Falha ao enviar atualização de status:",
                    error
                );
            });
        }

        return NextResponse.json({
            ok: true,
            status: updateResult.confirmedStatus,
            ifoodPending: updateResult.ifoodPending,
            courierError,
        });
    } catch (error) {
        console.error("[ORDERS] Erro ao atualizar status:", error);

        if (error instanceof OrderStatusError || error instanceof RestaurantOwnerAuthError || error instanceof IfoodStatusError) {
            return NextResponse.json(
                { error: error.message },
                { status: error.status }
            );
        }

        return NextResponse.json(
            {
                error:
                    error instanceof Error
                        ? error.message
                        : "Internal error",
            },
            { status: 500 }
        );
    }
}
