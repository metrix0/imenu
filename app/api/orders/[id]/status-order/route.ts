// app/api/orders/[id]/status-order/route.ts
import { getStaffRestaurant, assertStaffCompletion } from "@/lib/auth/staffAccess";
import { after, NextResponse } from "next/server";
import { MercadoPagoConfig, PaymentRefund } from "mercadopago";

import { requestIfoodStatus, IfoodStatusError } from "@/lib/delivery/ifoodStatus";
import { dispatchCourier } from "@/lib/delivery/integrations";
import { withTransaction } from "@/lib/database/sql";
import { creditLoyaltyOrder, cancelLoyaltyCredit, restoreLoyaltyReward } from "@/lib/services/loyaltyCycles";
import { getAuthenticatedUser, RestaurantOwnerAuthError } from "@/lib/auth/restaurantOwner";
import {
    isPayZuPaymentRef,
    refundPayZuPixCharge,
} from "@/lib/payments/payzu";
import type { AutomaticPixRefundStatus } from "@/lib/payments/orderPixRefund";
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
                            loyalty_credit_cycle_id,
                            loyalty_reward_cycle_id,
                            total_cents,
                            status,
                            payment_method,
                            payment_ref,
                            pix_auto_refund_status,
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

            let pixAutoRefundStatus: AutomaticPixRefundStatus | null = null;
            if (status === "canceled" && order.payment_method === "pix" && order.status === "paid") {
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
                        if (transactionStatus === "REFUNDED" || refundStatus === "COMPLETED") {
                            pixAutoRefundStatus = "confirmed";
                        } else if (refundStatus === "PENDING") {
                            pixAutoRefundStatus = "pending";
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

                        const refund = await new PaymentRefund(mercadoPago).total({
                            payment_id: String(order.payment_ref),
                            requestOptions: {
                                idempotencyKey: `order-${id}-full-refund`,
                            },
                        });
                        if (refund.status === "approved") {
                            pixAutoRefundStatus = "confirmed";
                        } else if (refund.status === "in_process") {
                            pixAutoRefundStatus = "pending";
                        }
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
                                goal_count, completion_expiry_days, reward_expiry_days, closing
                            FROM loyalty_programs
                            WHERE restaurant_id = $1
                              AND active = true
                              AND reward_item_id IS NOT NULL
                              AND goal_count > 0
                            LIMIT 1 FOR SHARE
                        `,
                    [order.restaurant_id]
                );

                const program = programResult.rows[0];

                if (
                    program &&
                    Number(order.total_cents) >=
                        (Number(program.min_order_value_cents) || 0)
                ) {
                    await creditLoyaltyOrder(client, order, cleanPhone, program);
                }
            }

            if (!order.is_imported && status === "canceled" && hasValidPhone) {
                if (order.loyalty_credited) await cancelLoyaltyCredit(client, order, cleanPhone);
                if (pointsUsed > 0) {
                    await restoreLoyaltyReward(client, order, cleanPhone, pointsUsed);
                    await client.query("UPDATE orders SET loyalty_points_used=0, loyalty_reward_cycle_id=NULL WHERE id=$1 AND loyalty_points_used>0", [id]);
                }
            }

            await client.query(
                `
                    UPDATE orders
                    SET
                        status =
                            $1::public.order_status,
                        pix_auto_refund_status = COALESCE($3, pix_auto_refund_status),
                        updated_at = NOW()
                    WHERE id = $2
                `,
                [status, id, pixAutoRefundStatus]
            );

            return {
                fiscalOrder: { restaurant: order.restaurant_id as string, type: order.is_delivery as string | null },
                isTableOrder:
                    String(order.is_delivery || "").toLowerCase() === "mesa",
                isCounterOrder: order.is_delivery === "balcao",
                statusChanged: order.status !== status,
                ifoodPending: false,
                confirmedStatus: status,
                pixAutoRefundStatus: pixAutoRefundStatus ?? order.pix_auto_refund_status ?? null,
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
            pixAutoRefundStatus: updateResult.pixAutoRefundStatus ?? null,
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
