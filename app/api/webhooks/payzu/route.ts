import { NextResponse } from "next/server";

import { query, withTransaction } from "@/lib/database/sql";
import { createSupabaseServerClient } from "@/lib/database/supabaseServerClient";
import { getPayZuPixCharge, type PayZuTransaction } from "@/lib/payments/payzu";
import {
    activatePayZuQrTablePrepaid,
    markPayZuQrTablePaymentFailure,
    QR_TABLE_PRICE_CENTS,
    savePayZuQrTablePayment,
} from "@/lib/qr-table/payzuBilling";
import { confirmPendingOrderPixRefund } from "@/lib/payments/orderPixRefund";
import { notifyOrderReady } from "@/lib/push/server";
import { autoAcceptNewOrder, runAutomaticAcceptanceEffects } from "@/lib/services/autoAcceptOrders";

type PayZuPixWithPaidAt = PayZuTransaction & {
    paidAt?: string | null;
};

function qrTableAddonId(clientReference: string): string | null {
    const match = clientReference.match(
        /^qr-table:([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}):/i
    );
    return match?.[1] || null;
}

async function processQrTablePix(
    transaction: PayZuPixWithPaidAt,
    addonId: string
): Promise<void> {
    const addonResult = await query<{
        id: string;
        payment_provider: string | null;
        payzu_payment_id: string | null;
    }>(
        `
            SELECT id, payment_provider, payzu_payment_id
            FROM public.restaurant_addons
            WHERE id = $1
              AND product_key = 'qr_code_mesa'
            LIMIT 1
        `,
        [addonId]
    );
    const addon = addonResult.rows[0];

    if (
        !addon ||
        addon.payment_provider !== "payzu" ||
        (addon.payzu_payment_id &&
            addon.payzu_payment_id !== String(transaction.id))
    ) {
        return;
    }

    const paidAmountCents = Math.round(Number(transaction.amount) * 100);
    if (
        !Number.isFinite(paidAmountCents) ||
        paidAmountCents !== QR_TABLE_PRICE_CENTS
    ) {
        console.error("[PAYZU_QR_TABLE] Valor divergente:", {
            addonId,
            expected: QR_TABLE_PRICE_CENTS,
            received: transaction.amount,
        });
        return;
    }

    const status = String(transaction.status || "PENDING").toUpperCase();
    await savePayZuQrTablePayment({
        addonId,
        paymentId: transaction.id,
        status,
        paidAt: transaction.paidAt || null,
        amountCents: paidAmountCents,
    });

    if (status === "COMPLETED") {
        await activatePayZuQrTablePrepaid({
            addonId,
            paymentId: transaction.id,
            status,
            paidAt: transaction.paidAt || null,
        });
        return;
    }

    if (
        ["REFUNDED", "CANCELED", "CANCELLED", "EXPIRED", "FAILED"].includes(
            status
        )
    ) {
        await markPayZuQrTablePaymentFailure({
            addonId,
            paymentId: transaction.id,
            status,
            expireAccess: ["REFUNDED", "CANCELED", "CANCELLED"].includes(
                status
            ),
        });
    }
}

export async function POST(req: Request) {
    let body: any = {};

    try {
        body = await req.json();
    } catch {
        return NextResponse.json({ ok: true });
    }

    const transactionId = String(body?.id ?? "");
    const clientReference = String(body?.clientReference ?? "");

    if (!transactionId || !clientReference) {
        return NextResponse.json({ ok: true });
    }

    try {
        const transaction = await getPayZuPixCharge({
            id: transactionId,
        });

        if (
            !transaction ||
            String(transaction.id) !== transactionId ||
            String(transaction.clientReference ?? "") !== clientReference ||
            String(transaction.type ?? "") !== "DEPOSIT"
        ) {
            console.error("[PAYZU] Callback não corresponde à cobrança:", {
                transactionId,
                clientReference,
            });
            return NextResponse.json({ ok: true });
        }

        const addonId = qrTableAddonId(clientReference);
        if (addonId) {
            await processQrTablePix(
                transaction as PayZuPixWithPaidAt,
                addonId
            );
            return NextResponse.json({ ok: true });
        }

        const orderResult = await query(
            `
                SELECT id, status, total_cents, payment_ref
                FROM orders
                WHERE id = $1
                LIMIT 1
            `,
            [clientReference]
        );
        const order = orderResult.rows[0];

        if (!order) {
            return NextResponse.json({ ok: true });
        }

        if (
            order.payment_ref &&
            String(order.payment_ref) !== String(transaction.id)
        ) {
            console.error("[PAYZU] Referência de pagamento divergente:", {
                orderId: order.id,
                storedPaymentRef: order.payment_ref,
                transactionId: transaction.id,
            });
            return NextResponse.json({ ok: true });
        }

        const paidAmountCents = Math.round(
            Number(transaction.amount) * 100
        );

        if (
            !Number.isFinite(paidAmountCents) ||
            paidAmountCents !== Number(order.total_cents)
        ) {
            console.error("[PAYZU] Valor do callback divergente:", {
                orderId: order.id,
                expected: order.total_cents,
                received: transaction.amount,
            });
            return NextResponse.json({ ok: true });
        }

        if (transaction.status === "REFUNDED") {
            await confirmPendingOrderPixRefund(order.id, String(transaction.id));
        }

        const supabase = createSupabaseServerClient();

        if (transaction.status !== "COMPLETED") {
            if (order.status === "pending_online_payment") {
                const { error: printJobError } = await supabase
                    .from("print_jobs")
                    .update({ status: "canceled" })
                    .eq("order_id", order.id)
                    .eq("status", "queued");

                if (printJobError) throw printJobError;
            }

            return NextResponse.json({ ok: true });
        }

        const { updateResult, autoAccepted } = await withTransaction(async client => {
            const updateResult = await client.query(
            `
                UPDATE orders
                SET
                    status = 'paid',
                    payment_ref = COALESCE(payment_ref, $2),
                    updated_at = NOW()
                WHERE id = $1
                  AND status = 'pending_online_payment'
                RETURNING restaurant_id
            `,
            [order.id, transaction.id]
            );
            const autoAccepted = updateResult.rowCount
                ? await autoAcceptNewOrder((sql, params) => client.query(sql, params), order.id, "paid") : false;
            return { updateResult, autoAccepted };
        });

        if ((updateResult.rowCount ?? 0) > 0) {
            if (autoAccepted) await runAutomaticAcceptanceEffects(order.id);
            const restaurantId =
                updateResult.rows[0]?.restaurant_id;

            if (restaurantId) {
                const { data: existingJob, error: existingJobError } =
                    await supabase
                        .from("print_jobs")
                        .select("id")
                        .eq("order_id", order.id)
                        .in("status", ["queued", "printing", "printed"])
                        .limit(1)
                        .maybeSingle();

                if (existingJobError) throw existingJobError;

                if (!existingJob) {
                    const { error: printJobError } = await supabase
                        .from("print_jobs")
                        .insert({
                            restaurant_id: restaurantId,
                            order_id: order.id,
                        });

                    if (printJobError) throw printJobError;
                }
            }

            try {
                await notifyOrderReady(order.id);
            } catch (pushError) {
                console.error(
                    "[OWNER_PUSH] Failed after PayZu payment:",
                    pushError
                );
            }
        }
    } catch (error) {
        console.error("[PAYZU] Falha ao processar callback:", error);
    }

    return NextResponse.json({ ok: true });
}
