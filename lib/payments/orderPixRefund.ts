import { withTransaction } from "@/lib/database/sql";

export type AutomaticPixRefundStatus = "pending" | "confirmed";

export async function confirmPendingOrderPixRefund(orderId: string, paymentRef: string): Promise<void> {
    await withTransaction(async client => {
        // Wait for the cancellation transaction if the provider callback arrived first.
        await client.query("SELECT id FROM public.orders WHERE id = $1 FOR UPDATE", [orderId]);
        await client.query(
            `UPDATE public.orders
             SET pix_auto_refund_status = 'confirmed'
             WHERE id = $1
               AND payment_ref = $2
               AND payment_method = 'pix'
               AND status = 'canceled'
               AND pix_auto_refund_status = 'pending'`,
            [orderId, paymentRef]
        );
    });
}
