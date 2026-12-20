import type { AddonProduct } from "@/lib/addons/products";
import { recordAffiliatePurchase } from "@/lib/analytics/affiliateAttribution";
import { getPlusPixExpectedCents } from "@/lib/addons/supportCoupon";
import { expectedAsaasPlusCents } from "@/lib/addons/asaasCoupon";
import { getMercadoPagoPixPayment, isMercadoPagoPixFailureStatus, MercadoPagoPixApiError } from "@/lib/payments/mercadoPagoPix";
import { activateMercadoPagoQrTablePrepaid, saveMercadoPagoQrTablePayment, markMercadoPagoQrTablePaymentFailure } from "@/lib/qr-table/mercadoPagoBilling";
import { NextResponse } from "next/server";

import {
    getAuthenticatedUser,
    RestaurantOwnerAuthError,
    requireRestaurantOwner,
} from "@/lib/auth/restaurantOwner";
import { query } from "@/lib/database/sql";
import {
    getPayZuPixCharge,
    PayZuApiError,
    type PayZuTransaction,
} from "@/lib/payments/payzu";
import { AsaasApiError, asaasRequest } from "@/lib/qr-table/asaas";
import {
    activatePayZuQrTablePrepaid,
    markPayZuQrTablePaymentFailure,
    savePayZuQrTablePayment,
} from "@/lib/qr-table/payzuBilling";
import type { QrTableAddon } from "@/lib/qr-table/types";
import { hasQrTableAccess } from "@/lib/qr-table/types";
import { sendAddonPurchaseWhatsApp } from "@/lib/services/addonPurchaseWhatsApp";


type AsaasPayment = {
    id?: string;
    deleted?: boolean;
    subscription?: string;
    externalReference?: string;
    value?: number;
    status?: string;
    billingType?: string;
    dueDate?: string;
    paymentDate?: string;
    clientPaymentDate?: string;
    confirmedDate?: string;
    invoiceUrl?: string;
};

type PaymentListResponse = {
    data?: AsaasPayment[];
};

type PayZuPixWithPaidAt = PayZuTransaction & {
    paidAt?: string | null;
};

const CONFIRMED_PAYMENT_STATUSES = new Set(["CONFIRMED", "RECEIVED"]);

async function saveAsaasPayment(
    addonId: string,
    payment: AsaasPayment
): Promise<void> {
    if (!payment.id) return;

    const amountCents = Math.max(
        0,
        Math.round((Number(payment.value) || 0) * 100)
    );
    const paidAt =
        payment.clientPaymentDate ||
        payment.paymentDate ||
        payment.confirmedDate ||
        null;

    await query(
        `
            INSERT INTO public.restaurant_addon_payments (
                addon_id,
                asaas_payment_id,
                amount_cents,
                status,
                billing_type,
                due_date,
                paid_at,
                invoice_url
            )
            VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
            ON CONFLICT (asaas_payment_id)
            DO UPDATE SET
                amount_cents = EXCLUDED.amount_cents,
                status = EXCLUDED.status,
                billing_type = EXCLUDED.billing_type,
                due_date = EXCLUDED.due_date,
                paid_at = COALESCE(
                    EXCLUDED.paid_at,
                    restaurant_addon_payments.paid_at
                ),
                invoice_url = COALESCE(
                    EXCLUDED.invoice_url,
                    restaurant_addon_payments.invoice_url
                ),
                updated_at = NOW()
        `,
        [
            addonId,
            payment.id,
            amountCents,
            payment.status || "PENDING",
            payment.billingType || null,
            payment.dueDate || null,
            paidAt,
            payment.invoiceUrl || null,
        ]
    );
}

async function activateAsaasAddon(
    addonId: string,
    payment: AsaasPayment
): Promise<void> {
    await query(
        `
            UPDATE public.restaurant_addons
            SET
                status = CASE WHEN status = 'canceled' AND asaas_subscription_id = NULLIF($1, '') THEN status ELSE 'active' END,
                payment_provider = 'asaas',
                asaas_subscription_id = COALESCE(
                    NULLIF($1, ''),
                    asaas_subscription_id
                ),
                current_period_ends_at = GREATEST(
                    COALESCE(current_period_ends_at, NOW()),
                    COALESCE($2::date::timestamptz, NOW()) + INTERVAL '1 month'
                ),
                activated_at = COALESCE(activated_at, NOW()),
                canceled_at = CASE WHEN status = 'canceled' AND asaas_subscription_id = NULLIF($1, '') THEN canceled_at ELSE NULL END,
                payzu_payment_method = NULL,
                payzu_payment_id = NULL,
                payzu_recurrence_id = NULL,
                payzu_payment_status = NULL,
                updated_at = NOW()
            WHERE id = $3
        `,
        [
            payment.subscription || "",
            payment.dueDate || null,
            addonId,
        ]
    );
}

async function reconcilePayZuPix(addon: QrTableAddon) {
    if (!addon.payzu_payment_id) {
        return {
            active: false,
            activatedNow: false,
            status: addon.status,
            paymentStatus: addon.payzu_payment_status,
        };
    }

    const payment = (await getPayZuPixCharge({
        id: addon.payzu_payment_id,
    })) as PayZuPixWithPaidAt | null;

    if (!payment) {
        return {
            active: false,
            activatedNow: false,
            status: addon.status,
            paymentStatus: addon.payzu_payment_status,
        };
    }

    const paymentStatus = String(payment.status || "PENDING");
    await savePayZuQrTablePayment({
        addonId: addon.id,
        paymentId: payment.id,
        status: paymentStatus,
        paidAt: payment.paidAt || null,
    });

    if (paymentStatus.toUpperCase() === "COMPLETED") {
        await activatePayZuQrTablePrepaid({
            addonId: addon.id,
            paymentId: payment.id,
            status: paymentStatus,
            paidAt: payment.paidAt || null,
        });
        return {
            active: true,
            activatedNow: true,
            status: "canceled",
            transactionId: payment.id,
            paymentStatus,
        };
    }

    if (
        ["REFUNDED", "CANCELED", "CANCELLED", "EXPIRED", "FAILED"].includes(
            paymentStatus.toUpperCase()
        )
    ) {
        await markPayZuQrTablePaymentFailure({
            addonId: addon.id,
            paymentId: payment.id,
            status: paymentStatus,
            expireAccess: ["REFUNDED", "CANCELED", "CANCELLED"].includes(
                paymentStatus.toUpperCase()
            ),
        });
    }

    return {
        active: false,
        activatedNow: false,
        status: addon.status,
        transactionId: payment.id,
        paymentStatus,
    };
}

async function reconcileMercadoPagoPix(addon: QrTableAddon, product: AddonProduct) {
    const payment = addon.mercadopago_order_id
        ? await getMercadoPagoPixPayment({ id: addon.mercadopago_order_id }) : null;
    if (!payment) return { active: hasQrTableAccess(addon), activatedNow: false, status: addon.status, paymentStatus: addon.mercadopago_order_status };
    const expectedCents = product.key === "ia_plus" ? getPlusPixExpectedCents(payment.externalReference, addon.restaurant_id) : (addon.price_cents || 500);
    if (payment.id !== addon.mercadopago_order_id || payment.paymentMethodId !== "pix" ||
        Math.round(payment.amount * 100) !== expectedCents || !payment.externalReference?.startsWith(`${product.referencePrefix}:${addon.id}:`)) {
        throw new Error("Cobrança Mercado Pago divergente do adicional.");
    }
    const input = { addonId: addon.id, paymentId: payment.id, status: payment.status, paidAt: payment.paidAt, amountCents: expectedCents };
    await saveMercadoPagoQrTablePayment(input);
    if (payment.status === "approved") await activateMercadoPagoQrTablePrepaid(input);
    else if (isMercadoPagoPixFailureStatus(payment.status)) {
        const failureStatus = String(payment.status || "").toLowerCase();
        await markMercadoPagoQrTablePaymentFailure({
            ...input,
            expireAccess: ["refunded", "cancelled", "canceled", "charged_back"].includes(
                failureStatus
            ),
        });
    }
    const refreshed = await query<QrTableAddon>("SELECT * FROM public.restaurant_addons WHERE id = $1", [addon.id]);
    return { transactionId: payment.id, active: hasQrTableAccess(refreshed.rows[0]), activatedNow: payment.status === "approved" && addon.mercadopago_order_status !== "APPROVED", status: refreshed.rows[0]?.status || addon.status, paymentStatus: payment.status };
}

async function reconcileAsaasPayments(
    addon: QrTableAddon,
    parameter: "subscription" | "checkoutSession",
    value: string
) {
    const paymentList = await asaasRequest<PaymentListResponse>(
        `/payments?${parameter}=${encodeURIComponent(value)}&limit=100`
    );
    const payments = (paymentList.data || []).filter(payment => !payment.deleted);
    if (addon.product_key === "ia_plus" && payments.some(payment => CONFIRMED_PAYMENT_STATUSES.has(String(payment.status || "").toUpperCase()) && Math.round(Number(payment.value) * 100) !== expectedAsaasPlusCents(addon, payment))) {
        throw new Error("Cobrança Asaas divergente do adicional.");
    }
    const isConfirmed = (payment: (typeof payments)[number]) =>
        CONFIRMED_PAYMENT_STATUSES.has(String(payment.status || "").toUpperCase());
    const today = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
    const observedPayment = payments.filter((payment) => !payment.dueDate || payment.dueDate <= today || isConfirmed(payment))
        .sort((a, b) => String(b.dueDate || "").localeCompare(String(a.dueDate || "")) || Number(isConfirmed(b)) - Number(isConfirmed(a)))[0] || null;
    const confirmedPayment = observedPayment && isConfirmed(observedPayment) ? observedPayment : null;

    if (observedPayment) {
        await saveAsaasPayment(addon.id, observedPayment);
    }

    if (!confirmedPayment) {
        return {
            active: hasQrTableAccess(addon),
            activatedNow: false,
            status: addon.status,
            transactionId: value,
            paymentStatus: observedPayment?.status || null,
        };
    }

    if (addon.activated_at && addon.current_period_ends_at && confirmedPayment.dueDate) {
        const { rows } = await query<{ advances: boolean }>(
            "SELECT ($1::date + interval '1 month')::date::timestamp AT TIME ZONE 'UTC' > $2::timestamptz AS advances",
            [confirmedPayment.dueDate, addon.current_period_ends_at]
        );
        if (!rows[0]?.advances) return {
            active: hasQrTableAccess(addon), activatedNow: false, status: addon.status,
            transactionId: value, paymentStatus: hasQrTableAccess(addon) ? confirmedPayment.status || null : null,
        };
    }
    await activateAsaasAddon(addon.id, confirmedPayment);
    if (confirmedPayment.id) {
        if (addon.product_key === "ia_plus") await recordAffiliatePurchase(addon.id, confirmedPayment.id);
        await sendAddonPurchaseWhatsApp({
            addonId: addon.id,
            paymentId: confirmedPayment.id,
        });
    }
    return {
        active: true,
        activatedNow: true,
        status: "active",
        transactionId: value,
        paymentStatus: confirmedPayment.status || null,
    };
}

export async function reconcileAddon(request: Request, product: AddonProduct) {
    try {
        const body = (await request.json()) as {
            restaurantId?: string;
            renew?: boolean;
        };
        const renew = body.renew === true;
        let restaurantId = String(body.restaurantId || "");

        if (restaurantId) {
            await requireRestaurantOwner(request, restaurantId);
        } else {
            const user = await getAuthenticatedUser(request);
            const restaurantResult = await query<{ id: string }>(
                `
                    SELECT id
                    FROM public.restaurants
                    WHERE user_id = $1
                    ORDER BY created_at ASC
                    LIMIT 1
                `,
                [user.id]
            );
            restaurantId = restaurantResult.rows[0]?.id || "";

            if (!restaurantId) {
                return NextResponse.json(
                    { error: "Restaurante não encontrado." },
                    { status: 404 }
                );
            }
        }

        const addonResult = await query<QrTableAddon>(
            `
                SELECT *, public.imenu_plus_effective_end(restaurant_addons) AS effective_period_ends_at
                FROM public.restaurant_addons
                WHERE restaurant_id = $1
                  AND product_key = $2
                LIMIT 1
            `,
            [restaurantId, product.key]
        );
        const addon = addonResult.rows[0] || null;

        if (!addon) {
            return NextResponse.json(
                {
                    active: false,
                    activatedNow: false,
                    status: "inactive",
                    paymentStatus: null,
                },
                { headers: { "Cache-Control": "no-store" } }
            );
        }

        if (addon.payment_provider === "mercadopago") {
            return NextResponse.json(await reconcileMercadoPagoPix(addon, product), { headers: { "Cache-Control": "no-store" } });
        }

        if (addon.payment_provider === "asaas" && addon.status === "canceled") {
            return NextResponse.json({ active: hasQrTableAccess(addon), activatedNow: false, status: addon.status, paymentStatus: null }, { headers: { "Cache-Control": "no-store" } });
        }

        if (renew) {
            if (
                addon.payment_provider === "payzu" &&
                addon.payzu_payment_method === "PIX"
            ) {
                return NextResponse.json(await reconcilePayZuPix(addon), {
                    headers: { "Cache-Control": "no-store" },
                });
            }

            if (addon.asaas_subscription_id) {
                return NextResponse.json(
                    await reconcileAsaasPayments(
                        addon,
                        "subscription",
                        addon.asaas_subscription_id
                    ),
                    { headers: { "Cache-Control": "no-store" } }
                );
            }

            if (addon.asaas_checkout_id) {
                return NextResponse.json(
                    await reconcileAsaasPayments(
                        addon,
                        "checkoutSession",
                        addon.asaas_checkout_id
                    ),
                    { headers: { "Cache-Control": "no-store" } }
                );
            }
        }

        if (hasQrTableAccess(addon)) {
            return NextResponse.json(
                {
                    active: true,
                    activatedNow: false,
                    status: addon.status,
                    paymentStatus: addon.payzu_payment_status || null,
                },
                { headers: { "Cache-Control": "no-store" } }
            );
        }

        if (addon.status === "canceled") {
            return NextResponse.json(
                {
                    active: false,
                    activatedNow: false,
                    status: addon.status,
                    paymentStatus: addon.payzu_payment_status || null,
                },
                { headers: { "Cache-Control": "no-store" } }
            );
        }

        if (
            addon.payment_provider === "payzu" &&
            addon.payzu_payment_method === "PIX"
        ) {
            return NextResponse.json(await reconcilePayZuPix(addon), {
                headers: { "Cache-Control": "no-store" },
            });
        }

        if (addon.asaas_subscription_id) {
            return NextResponse.json(
                await reconcileAsaasPayments(
                    addon,
                    "subscription",
                    addon.asaas_subscription_id
                ),
                { headers: { "Cache-Control": "no-store" } }
            );
        }

        if (addon.asaas_checkout_id) {
            return NextResponse.json(
                await reconcileAsaasPayments(
                    addon,
                    "checkoutSession",
                    addon.asaas_checkout_id
                ),
                { headers: { "Cache-Control": "no-store" } }
            );
        }

        return NextResponse.json(
            {
                active: false,
                activatedNow: false,
                status: addon.status,
                paymentStatus: null,
            },
            { headers: { "Cache-Control": "no-store" } }
        );
    } catch (error) {
        console.error(
            "[QR_TABLE_RECONCILE] Falha ao reconciliar pagamento:",
            error
        );

        if (
            error instanceof RestaurantOwnerAuthError ||
            error instanceof AsaasApiError ||
            error instanceof MercadoPagoPixApiError ||
            error instanceof PayZuApiError
        ) {
            return NextResponse.json(
                { error: error.message },
                { status: error.status }
            );
        }

        return NextResponse.json(
            { error: "Não foi possível confirmar o pagamento." },
            { status: 500 }
        );
    }
}
