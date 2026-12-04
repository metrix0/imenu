import { dispatchCourier } from "@/lib/delivery/integrations";
import { notifyOrderStatusUpdate } from "@/lib/services/whatsappNotification";

// Called only for a newly inserted offline order or a newly confirmed Pix payment.
// Keep the original pending/paid transition for printing and new-order alerts.
export async function autoAcceptNewOrder(
    execute: (sql: string, params: string[]) => Promise<{ rowCount: number | null }>,
    orderId: string,
    from: "pending_physical_payment" | "paid",
): Promise<boolean> {
    const result = await execute(`
        UPDATE public.orders o
        SET status = 'preparing', updated_at = NOW()
        FROM public.restaurants r
        WHERE o.id = $1 AND o.restaurant_id = r.id
          AND o.status = $2::public.order_status
          AND r.auto_accept_orders IS TRUE
          AND NOT EXISTS (SELECT 1 FROM public.delivery_imported_orders i WHERE i.order_id = o.id)
        RETURNING o.id
    `, [orderId, from]);
    return Boolean(result.rowCount);
}

// Same acceptance side effects as the manual status route. Never turn a committed
// order or confirmed payment into a failed checkout because a provider failed.
export async function runAutomaticAcceptanceEffects(orderId: string) {
    try {
        const error = await dispatchCourier(orderId);
        if (error) console.error("[AUTO_ACCEPT_ORDER] Entregador:", { orderId, error });
    } catch (error) {
        console.error("[AUTO_ACCEPT_ORDER] Falha ao solicitar entregador:", { orderId, error });
    }
    try {
        await notifyOrderStatusUpdate(orderId, "preparing");
    } catch (error) {
        console.error("[AUTO_ACCEPT_ORDER] Falha ao notificar:", { orderId, error });
    }
}
