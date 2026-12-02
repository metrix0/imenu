import { sendConfirmedMetaPixPurchase } from "@/lib/analytics/metaServer";
import { createSupabaseServerClient } from "@/lib/database/supabaseServerClient";
import { notifyOrderReady } from "@/lib/push/server";
import { query, withTransaction } from "@/lib/database/sql";
import { cancelUnpaidOnlineOrder } from "./cancelUnpaidOrder";
import type { MercadoPagoPixPayment } from "./mercadoPagoPix";

export async function confirmOrderPayment(
    payment: MercadoPagoPixPayment,
    orderId: string
): Promise<void> {
    const orderResult = await query<{
        id: string;
        status: string;
        total_cents: number;
        payment_ref: string | null;
        payment_method: string | null;
        restaurant_id: string;
        meta_capi_enabled: boolean;
    }>(
        `
            SELECT id, status, total_cents, payment_ref, payment_method, restaurant_id,
                EXISTS (
                    SELECT 1 FROM public.tracking_integrations t
                    WHERE t.restaurant_id = orders.restaurant_id AND t.is_enabled IS TRUE
                        AND t.meta_pixel_id IS NOT NULL AND NULLIF(btrim(t.meta_capi_token), '') IS NOT NULL
                ) AS meta_capi_enabled
            FROM orders
            WHERE id = $1
            LIMIT 1
        `,
        [orderId]
    );
    const order = orderResult.rows[0];

    const expectedMethod = payment.paymentTypeId === "credit_card" ? "credito-online" : "pix";
    if (!order || order.payment_method !== expectedMethod) return;

    if (
        order.payment_ref &&
        String(order.payment_ref) !== payment.id
    ) {
        console.error("[MERCADO_PAGO] Referência de pagamento divergente:", {
            orderId: order.id,
            storedPaymentRef: order.payment_ref,
            paymentId: payment.id,
        });
        return;
    }

    const paidAmountCents = Math.round(payment.amount * 100);
    if (
        !Number.isFinite(paidAmountCents) ||
        paidAmountCents !== Number(order.total_cents)
    ) {
        console.error("[MERCADO_PAGO] Valor do pagamento divergente:", {
            orderId: order.id,
            expected: order.total_cents,
            received: payment.amount,
        });
        return;
    }

    const supabase = createSupabaseServerClient();

    if (String(payment.status).toLowerCase() !== "approved") {
        if (expectedMethod === "credito-online" && ["rejected", "cancelled"].includes(payment.status)) {
            await cancelUnpaidOnlineOrder(order.id, payment.id);
        }
        if (order.status === "pending_online_payment") {
            const { error: printJobError } = await supabase
                .from("print_jobs")
                .update({ status: "canceled" })
                .eq("order_id", order.id)
                .eq("status", "queued");

            if (printJobError) throw printJobError;
        }
        return;
    }

    const confirmed = await withTransaction(async (client) => {
        const locked = await client.query(
            "SELECT * FROM public.orders WHERE id = $1 FOR UPDATE", [order.id]
        );
        const current = locked.rows[0];
        if (!current || current.payment_method !== expectedMethod ||
            Number(current.total_cents) !== paidAmountCents ||
            (current.payment_ref && current.payment_ref !== payment.id)) return null;

        if (!["pending_online_payment", "paid"].includes(current.status)) {
            return current.payment_paid_at && current.payment_ref === payment.id
                ? { notify: false, paidAt: current.payment_paid_at }
                : null;
        }

        const paidAt = current.payment_paid_at ?? payment.paidAt ?? new Date().toISOString();
        const updateResult = await client.query(
            `UPDATE public.orders
             SET
                 status = 'paid',
                 payment_ref = COALESCE(payment_ref, $2),
                 payment_paid_at = COALESCE(payment_paid_at, $3::timestamptz),
                 updated_at = NOW()
             WHERE id = $1 AND status = 'pending_online_payment'
             RETURNING id`, [order.id, payment.id, paidAt]
        );
        // The order lock and transaction make status + print enqueue retryable together.
        const printResult = await client.query(
            `INSERT INTO public.print_jobs (restaurant_id, order_id)
             SELECT $1, $2 WHERE NOT EXISTS (
                 SELECT 1 FROM public.print_jobs WHERE order_id = $2 AND status IN ('queued', 'printing', 'printed')
             )
             RETURNING id`, [current.restaurant_id, order.id]
        );
        return { notify: Boolean(updateResult.rowCount || printResult.rowCount), paidAt };
    });
    if (!confirmed) return;

    if (confirmed.notify) {
        try {
            await notifyOrderReady(order.id);
        } catch (pushError) {
            console.error("[OWNER_PUSH] Failed after Mercado Pago payment:", pushError);
        }
    }
    if (order.meta_capi_enabled) {
        await sendConfirmedMetaPixPurchase(order.id, order.restaurant_id, confirmed.paidAt);
    }
}
