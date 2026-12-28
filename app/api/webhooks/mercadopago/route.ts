import { ADDON_PRODUCTS } from "@/lib/addons/products";
import { getPlusPixExpectedCents } from "@/lib/addons/supportCoupon";
import { NextResponse } from "next/server";
import { sendConfirmedMetaPixPurchase } from "@/lib/analytics/metaServer";

import { query, withTransaction } from "@/lib/database/sql";
import { createSupabaseServerClient } from "@/lib/database/supabaseServerClient";
import {
    getMercadoPagoPixPayment,
    isMercadoPagoPixFailureStatus,
    type MercadoPagoPixPayment,
} from "@/lib/payments/mercadoPagoPix";
import {
    activateMercadoPagoQrTablePrepaid,
    markMercadoPagoQrTablePaymentFailure,
    saveMercadoPagoQrTablePayment,
} from "@/lib/qr-table/mercadoPagoBilling";
import { confirmPendingOrderPixRefund } from "@/lib/payments/orderPixRefund";
import { notifyOrderReady } from "@/lib/push/server";
import { autoAcceptNewOrder, runAutomaticAcceptanceEffects } from "@/lib/services/autoAcceptOrders";
import { reconcileCreditPayment } from "@/lib/ia-vendas/creditPayments";

function qrTableAddonId(externalReference: string): string | null {
    const match = externalReference.match(
        /^(?:qr-table|ia-plus):([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}):/i
    );
    return match?.[1] || null;
}

async function processQrTablePix(
    payment: MercadoPagoPixPayment,
    addonId: string
): Promise<void> {
    const addonResult = await query<{
        id: string;
        price_cents: number;
        restaurant_id: string;
        product_key: keyof typeof ADDON_PRODUCTS;
        payment_provider: string | null;
        mercadopago_order_id: string | null;
    }>(
        `
            SELECT id, price_cents, restaurant_id, product_key, payment_provider, mercadopago_order_id
            FROM public.restaurant_addons
            WHERE id = $1
              AND product_key IN ('qr_code_mesa', 'ia_plus')
            LIMIT 1
        `,
        [addonId]
    );
    const addon = addonResult.rows[0];
    if (addon && !addon.mercadopago_order_id) {
        // Charge creation can still be saving the provider reference. Ask MP to retry.
        throw new Error("A cobrança Pix ainda não está vinculada ao adicional.");
    }

    if (
        !addon ||
        addon.payment_provider !== "mercadopago" ||
        addon.mercadopago_order_id !== payment.id
    ) {
        return;
    }

    const product = ADDON_PRODUCTS[addon.product_key || "qr_code_mesa"];
    if (!product || !payment.externalReference?.startsWith(`${product.referencePrefix}:${addon.id}:`)) return;
    const expectedPriceCents = addon.product_key === "ia_plus" ? getPlusPixExpectedCents(payment.externalReference, addon.restaurant_id) : (addon.price_cents || 500);
    const paidAmountCents = Math.round(payment.amount * 100);
    if (
        !Number.isFinite(paidAmountCents) ||
        paidAmountCents !== expectedPriceCents
    ) {
        console.error("[MERCADO_PAGO_QR_TABLE] Valor divergente:", {
            addonId,
            expected: expectedPriceCents,
            received: payment.amount,
        });
        return;
    }

    const status = String(payment.status || "pending").toLowerCase();

    await saveMercadoPagoQrTablePayment({
        addonId,
        paymentId: payment.id,
        status,
        paidAt: payment.paidAt,
        amountCents: paidAmountCents,
    });

    if (status === "approved") {
        await activateMercadoPagoQrTablePrepaid({
            addonId,
            paymentId: payment.id,
            status,
            paidAt: payment.paidAt,
        });
        return;
    }

    if (isMercadoPagoPixFailureStatus(status)) {
        await markMercadoPagoQrTablePaymentFailure({
            addonId,
            paymentId: payment.id,
            status,
            expireAccess: [
                "refunded",
                "cancelled",
                "canceled",
                "charged_back",
            ].includes(status),
        });
    }
}

async function processOrderPix(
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

    if (!order || order.payment_method !== "pix") return;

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

    const status = payment.status.toLowerCase();
    if (status === "refunded") {
        await confirmPendingOrderPixRefund(order.id, payment.id);
    }

    const supabase = createSupabaseServerClient();

    if (status !== "approved") {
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
        if (!current || current.payment_method !== "pix" ||
            Number(current.total_cents) !== paidAmountCents ||
            (current.payment_ref && current.payment_ref !== payment.id)) return null;

        if (!["pending_online_payment", "paid"].includes(current.status)) {
            return current.payment_paid_at && current.payment_ref === payment.id
                ? { notify: false, autoAccepted: false, paidAt: current.payment_paid_at }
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
        const autoAccepted = updateResult.rowCount
            ? await autoAcceptNewOrder((sql, params) => client.query(sql, params), order.id, "paid")
            : false;
        return { notify: Boolean(updateResult.rowCount || printResult.rowCount), autoAccepted, paidAt };
    });
    if (!confirmed) return;

    if (confirmed.notify) {
        try {
            await notifyOrderReady(order.id);
        } catch (pushError) {
            console.error("[OWNER_PUSH] Failed after Mercado Pago payment:", pushError);
        }
    }
    if (confirmed.autoAccepted) await runAutomaticAcceptanceEffects(order.id);
    if (order.meta_capi_enabled) {
        await sendConfirmedMetaPixPurchase(order.id, order.restaurant_id, confirmed.paidAt);
    }
}

function extractPaymentId(body: any, searchParams: URLSearchParams): string {
    const raw =
        body?.data?.id ||
        searchParams.get("data.id") ||
        searchParams.get("id") ||
        body?.resource ||
        "";

    const value = String(raw || "").trim();
    if (!value) return "";

    if (/^https?:\/\//i.test(value)) {
        try {
            return new URL(value).pathname.split("/").filter(Boolean).pop() || "";
        } catch {
            return "";
        }
    }

    return value;
}

export async function POST(req: Request) {
    const { searchParams } = new URL(req.url);
    let body: any = {};

    try {
        body = await req.json();
    } catch {
        // Mercado Pago can send the resource ID in the query string.
    }

    const topic = String(
        searchParams.get("topic") ||
            searchParams.get("type") ||
            body?.type ||
            ""
    ).toLowerCase();
    const action = String(body?.action || "").toLowerCase();
    const paymentId = extractPaymentId(body, searchParams);

    if (
        !paymentId ||
        (topic && topic !== "payment") ||
        (action && !action.startsWith("payment."))
    ) {
        return NextResponse.json({ ok: true });
    }

    if (!/^\d+$/.test(paymentId)) {
        return NextResponse.json({ error: "Identificador de pagamento inválido." }, { status: 400 });
    }

    try {
        const payment = await getMercadoPagoPixPayment({
            id: paymentId,
        });

        if (
            !payment ||
            payment.id !== paymentId ||
            String(payment.paymentMethodId || "").toLowerCase() !== "pix" ||
            !payment.externalReference
        ) {
            console.error(
                "[MERCADO_PAGO] Webhook não corresponde a um Pix do iMenu:",
                { paymentId }
            );
            return NextResponse.json({ ok: true });
        }

        const creditMatch = payment.externalReference.match(
            /^ia-credits:([0-9a-f]{8}-[0-9a-f-]{27}):v1$/i
        );
        if (creditMatch) {
            await reconcileCreditPayment(payment, creditMatch[1]);
            return NextResponse.json({ ok: true });
        }

        const addonId = qrTableAddonId(payment.externalReference);
        if (addonId) {
            await processQrTablePix(payment, addonId);
            return NextResponse.json({ ok: true });
        }

        if (/^[0-9a-f]{8}-[0-9a-f-]{27}$/i.test(payment.externalReference)) {
            await processOrderPix(payment, payment.externalReference);
        }
    } catch (error) {
        console.error(
            "[MERCADO_PAGO] Falha ao processar webhook:",
            error
        );
        return NextResponse.json({ error: "Falha ao processar pagamento." }, { status: 500 });
    }

    return NextResponse.json({ ok: true });
}
