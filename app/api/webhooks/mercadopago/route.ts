import { confirmOrderPayment } from "@/lib/payments/confirmOrderPayment";
import { ADDON_PRODUCTS } from "@/lib/addons/products";
import { getPlusPixExpectedCents } from "@/lib/addons/supportCoupon";
import { NextResponse } from "next/server";

import { query } from "@/lib/database/sql";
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
            (payment.paymentMethodId !== "pix" && payment.paymentTypeId !== "credit_card") ||
            !payment.externalReference
        ) {
            console.error(
                "[MERCADO_PAGO] Webhook não corresponde a um Pix do iMenu:",
                { paymentId }
            );
            return NextResponse.json({ ok: true });
        }

        if (payment.paymentTypeId === "credit_card" && !/^[0-9a-f]{8}-[0-9a-f-]{27}$/i.test(payment.externalReference)) {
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
            await confirmOrderPayment(payment, payment.externalReference);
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
