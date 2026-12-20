import type { AddonProduct } from "@/lib/addons/products";
import { getCardRenewalChargeDate, manualRenewalKindSql, saoPauloDateKey, type ManualRenewalKind } from "@/lib/addons/expiry";
import { rememberAffiliateReferral } from "@/lib/analytics/affiliateAttribution";
import { getCouponDiscount, getCouponPriceCents, isSupportCoupon, isPromoQrDate, parseSupportCoupon, PROMO_QR_CODE } from "@/lib/addons/promoQr";
import { verifySupportCoupon } from "@/lib/addons/supportCoupon";
import { couponSubscriptionReference, findCouponSubscription, isCouponSubscriptionReference, startAsaasCouponSubscription } from "@/lib/addons/asaasCoupon";
import { createMercadoPagoPixCharge, getMercadoPagoPixPayment, isMercadoPagoPixFailureStatus, MercadoPagoPixApiError } from "@/lib/payments/mercadoPagoPix";
import { activateMercadoPagoQrTablePrepaid, saveMercadoPagoQrTablePayment, setMercadoPagoQrTablePending } from "@/lib/qr-table/mercadoPagoBilling";
import { createHash } from "node:crypto";
import { NextResponse } from "next/server";

import {
    RestaurantOwnerAuthError,
    requireRestaurantOwner,
} from "@/lib/auth/restaurantOwner";
import { query, withAdvisoryLock } from "@/lib/database/sql";
import {
    getCreditCardPaymentDataError,
    type CreditCardPaymentData,
} from "@/lib/payments/types";
import {
    getPayZuPixCharge,
    PayZuApiError,
    type PayZuTransaction,
} from "@/lib/payments/payzu";
import {
    AsaasApiError,
    asaasRequest,
    formatAsaasDate,
} from "@/lib/qr-table/asaas";
import {
    activatePayZuQrTablePrepaid,
    savePayZuQrTablePayment,
} from "@/lib/qr-table/payzuBilling";
import type { QrTableAddon, QrTableSource } from "@/lib/qr-table/types";
import { hasQrTableAccess, isQrTablePrepaid } from "@/lib/qr-table/types";


const SOURCES: QrTableSource[] = ["onboarding", "mesas", "settings"];
const ASAAS_CARD_TIMEOUT_MS = 65_000;

type CheckoutBody = {
    restaurantId?: string;
    source?: QrTableSource;
    paymentMethod?: "pix" | "credit_card";
    card?: CreditCardPaymentData;
    renew?: boolean;
    expectedChargeDate?: string | null;
    coupon?: string;
};

type PayZuPixWithPaidAt = PayZuTransaction & {
    paidAt?: string | null;
};

type AsaasCustomer = {
    id?: string;
};

type AsaasSubscription = {
    id?: string;
    status?: string;
    nextDueDate?: string;
};

type AsaasListResponse<T> = {
    data?: T[];
};

function digits(value: string): string {
    return value.replace(/\D/g, "");
}

function savedPhone(...values: unknown[]): string | undefined {
    for (const value of values) {
        if (typeof value !== "string") continue;
        const raw = digits(value);
        const phone = raw.startsWith("55") && (raw.length === 12 || raw.length === 13) ? raw.slice(2) : raw;
        if (phone.length === 10 || phone.length === 11) return phone;
    }
}

function asaasContactFields(phone: string) {
    return { phone, ...(phone.length === 11 ? { mobilePhone: phone } : {}) };
}

function getClientIp(request: Request): string {
    const forwarded = request.headers.get("x-forwarded-for");
    const candidate =
        forwarded?.split(",")[0]?.trim() ||
        request.headers.get("x-real-ip")?.trim() ||
        request.headers.get("cf-connecting-ip")?.trim() ||
        "";

    if (!candidate) {
        throw new RestaurantOwnerAuthError(
            "Não foi possível identificar o dispositivo do pagamento.",
            400
        );
    }

    return candidate;
}

async function prepareAddon(
    restaurantId: string,
    source: QrTableSource,
    product: AddonProduct
): Promise<QrTableAddon & { renewal_kind: ManualRenewalKind | null }> {
    const result = await query<QrTableAddon & { renewal_kind: ManualRenewalKind | null }>(
        `
            INSERT INTO public.restaurant_addons (
                restaurant_id,
                product_key,
                status,
                price_cents,
                billing_cycle,
                acquisition_source
            )
            VALUES ($1, $4, 'pending', $2, 'monthly', $3)
            ON CONFLICT (restaurant_id, product_key)
            DO UPDATE SET
                price_cents = EXCLUDED.price_cents,
                acquisition_source = CASE
                    WHEN restaurant_addons.activated_at IS NULL
                        THEN EXCLUDED.acquisition_source
                    ELSE restaurant_addons.acquisition_source
                END,
                updated_at = NOW()
            RETURNING *, public.imenu_plus_effective_end(restaurant_addons) AS effective_period_ends_at,
                ${manualRenewalKindSql} AS renewal_kind
        `,
        [restaurantId, product.priceCents, source, product.key]
    );

    const addon = result.rows[0];
    if (!addon) {
        throw new Error("Não foi possível preparar o pagamento.");
    }
    return addon;
}

async function cancelPendingAsaasSubscription(
    addon: QrTableAddon
): Promise<void> {
    if (
        addon.payment_provider !== "asaas" ||
        !addon.asaas_subscription_id
    ) {
        return;
    }

    try {
        await asaasRequest<void>(
            `/subscriptions/${encodeURIComponent(addon.asaas_subscription_id)}`,
            { method: "DELETE" }
        );
    } catch (error) {
        if (!(error instanceof AsaasApiError) || error.status !== 404) {
            throw error;
        }
    }
}

function payZuFailureStatus(status: string): boolean {
    return [
        "REFUNDED",
        "CANCELED",
        "CANCELLED",
        "EXPIRED",
        "FAILED",
    ].includes(status.toUpperCase());
}

async function existingPayZuPix(
    addon: QrTableAddon,
    options: { reuseCompleted?: boolean } = {}
): Promise<PayZuPixWithPaidAt | null> {
    if (
        addon.payment_provider !== "payzu" ||
        addon.payzu_payment_method !== "PIX" ||
        !addon.payzu_payment_id
    ) {
        return null;
    }

    const payment = (await getPayZuPixCharge({
        id: addon.payzu_payment_id,
    })) as PayZuPixWithPaidAt | null;

    if (!payment || payZuFailureStatus(String(payment.status || ""))) {
        return null;
    }

    const remoteStatus = String(payment.status || "").toUpperCase();
    const storedStatus = String(addon.payzu_payment_status || "").toUpperCase();
    if (
        options.reuseCompleted === false &&
        remoteStatus === "COMPLETED" &&
        storedStatus === "COMPLETED"
    ) {
        return null;
    }

    return payment;
}

async function findAsaasCustomer(
    externalReference: string
): Promise<string | null> {
    const response = await asaasRequest<AsaasListResponse<AsaasCustomer>>(
        `/customers?externalReference=${encodeURIComponent(
            externalReference
        )}&limit=1`
    );
    return response.data?.find((customer) => customer.id)?.id || null;
}

async function getOrCreateAsaasCustomer(
    restaurantId: string,
    card: CreditCardPaymentData
): Promise<string> {
    const cpfCnpj = digits(card.cpfCnpj);
    const externalReference = `qr-table:${restaurantId}:${cpfCnpj}`;
    const existing = await findAsaasCustomer(externalReference);
    if (existing) return existing;

    const customer = await asaasRequest<AsaasCustomer>("/customers", {
        method: "POST",
        body: JSON.stringify({
            name: card.holderName.trim(),
            cpfCnpj,
            email: card.email.trim(),
            ...asaasContactFields(card.mobilePhone),
            postalCode: digits(card.postalCode),
            addressNumber: card.addressNumber.trim(),
            complement: card.addressComplement?.trim() || undefined,
            externalReference,
        }),
    });

    if (!customer.id) {
        throw new Error("O Asaas não retornou o cliente do pagamento.");
    }
    return customer.id;
}

async function findExistingAsaasSubscription(
    addonId: string
): Promise<AsaasSubscription | null> {
    const response = await asaasRequest<
        AsaasListResponse<AsaasSubscription>
    >(
        `/subscriptions?externalReference=${encodeURIComponent(
            addonId
        )}&status=ACTIVE&limit=100`
    );

    return response.data?.find((subscription) => subscription.id) || null;
}

async function setAsaasSubscriptionPending(
    addonId: string,
    subscriptionId: string,
    preserveAccess = false,
    recurringStarted = false,
): Promise<void> {
    await query(
        `
            UPDATE public.restaurant_addons
            SET
                status = CASE WHEN $4 THEN 'active' WHEN $3 THEN status ELSE 'pending' END,
                payment_provider = 'asaas',
                asaas_subscription_id = $2,
                asaas_checkout_id = NULL,
                asaas_checkout_expires_at = NULL,
                payzu_payment_method = NULL,
                payzu_payment_id = NULL,
                payzu_recurrence_id = NULL,
                payzu_payment_status = NULL,
                canceled_at = CASE WHEN $4 THEN NULL WHEN $3 THEN canceled_at ELSE NULL END,
                updated_at = NOW()
            WHERE id = $1
        `,
        [addonId, subscriptionId, preserveAccess, recurringStarted]
    );
}

export async function checkoutAddon(request: Request, product: AddonProduct) {
    const body = await request.clone().json().catch(() => null) as CheckoutBody | null;
    if (!body?.restaurantId) return processCheckoutAddon(request, product, body);
    return withAdvisoryLock(`addon-billing:${body.restaurantId}`, () => processCheckoutAddon(request, product, body));
}

async function processCheckoutAddon(request: Request, product: AddonProduct, parsedBody: CheckoutBody | null) {
    try {
        if (product.key === "qr_code_mesa") {
            return NextResponse.json({ error: "O iMenu QR Code Mesa é gratuito. Acesse Mesas para começar." }, { status: 410 });
        }
        const body = parsedBody ?? (await request.json()) as CheckoutBody;
        const restaurantId = String(body.restaurantId || "");
        const source = SOURCES.includes(body.source as QrTableSource)
            ? (body.source as QrTableSource)
            : "mesas";
        const paymentMethod = body.paymentMethod;
        const renew = body.renew === true;
        const coupon = String(body.coupon || "").trim().toUpperCase();
        const wantsPromo = getCouponDiscount(coupon) !== null;
        const matchesCouponReference = (reference?: string | null) => {
            const code = reference?.split(":")[2];
            return wantsPromo ? code === coupon : getCouponDiscount(code) === null;
        };
        if (coupon && !wantsPromo) {
            return NextResponse.json({ error: "Cupom inválido." }, { status: 400 });
        }

        if (!restaurantId) {
            return NextResponse.json(
                { error: "Restaurante não informado." },
                { status: 400 }
            );
        }
        if (paymentMethod !== "pix" && paymentMethod !== "credit_card") {
            return NextResponse.json(
                { error: "Forma de pagamento inválida." },
                { status: 400 }
            );
        }
        if (paymentMethod === "credit_card") {
            const validationError = body.card
                ? getCreditCardPaymentDataError(body.card)
                : "Preencha os dados do cartão.";
            if (validationError) {
                return NextResponse.json(
                    { error: validationError },
                    { status: 400 }
                );
            }
        }

        const owner = await requireRestaurantOwner(request, restaurantId);
        if (wantsPromo) {
            if (product.key !== "ia_plus" || renew || !(coupon === PROMO_QR_CODE ? isPromoQrDate() : verifySupportCoupon(coupon, restaurantId))) {
                return NextResponse.json({ error: "Este cupom não está disponível." }, { status: 400 });
            }
            const supportIssuedAt = parseSupportCoupon(coupon)?.issuedAt;
            const eligible = await query<{ eligible: boolean }>(`
                SELECT NOT EXISTS (
                    SELECT 1 FROM public.restaurant_addons plus
                    WHERE plus.restaurant_id = $1 AND plus.product_key = 'ia_plus'
                      AND (
                        public.imenu_plus_has_access(plus) OR
                        EXISTS (
                            SELECT 1 FROM public.restaurant_addon_payments payment
                            WHERE payment.addon_id = plus.id
                              AND payment.amount_cents = $2
                              ${supportIssuedAt !== undefined ? "AND COALESCE(payment.paid_at, payment.created_at) >= $3::timestamptz" : ""}
                              AND UPPER(payment.status) IN ('APPROVED','COMPLETED','CONFIRMED','RECEIVED','RECEIVED_IN_CASH')
                        )
                      )
                ) AS eligible
            `, [restaurantId, getCouponPriceCents(coupon), ...(supportIssuedAt !== undefined ? [new Date(supportIssuedAt).toISOString()] : [])]);
            if (eligible.rows[0]?.eligible !== true) {
                return NextResponse.json({ error: "Este cupom só pode ser usado uma vez e exige que o iMenu Plus esteja inativo." }, { status: 403 });
            }
        }
        const phone = paymentMethod === "credit_card" ? savedPhone(
            owner.user.user_metadata?.phone, owner.user.phone, owner.restaurant.phone, body.card?.mobilePhone
        ) : undefined;
        if (paymentMethod === "credit_card" && !phone) {
            return NextResponse.json({ error: "Cadastre um telefone válido nos dados da sua conta ou loja para pagar com cartão, ou escolha Pix." }, { status: 400 });
        }
        const expectedPriceCents = wantsPromo ? getCouponPriceCents(coupon)! : product.priceCents;
        if (product.key === "ia_plus" && !renew) await rememberAffiliateReferral(request, owner.user.id);
        const addon = await prepareAddon(restaurantId, source, product);
        const hasAccess = hasQrTableAccess(addon);
        const renewableAccess =
            hasAccess &&
            (isQrTablePrepaid(addon) || addon.renewal_kind === "card");

        if (hasAccess && (!renew || !renewableAccess)) {
            return NextResponse.json(
                { error: `O ${product.name} já está ativo.` },
                { status: 409 }
            );
        }

        const preserveAccess = renew && renewableAccess;
        const scheduledChargeDate = paymentMethod === "credit_card" && preserveAccess
            ? getCardRenewalChargeDate(addon.effective_period_ends_at ?? addon.current_period_ends_at, addon.renewal_kind === "card" ? "card" : "pix")
            : null;
        if (renew && paymentMethod === "credit_card" && body.expectedChargeDate !== undefined && body.expectedChargeDate !== scheduledChargeDate) {
            return NextResponse.json({ error: "A data da renovação mudou. Atualize a página e tente novamente." }, { status: 409 });
        }
        const origin = process.env.NEXT_PUBLIC_BASE_URL || new URL(request.url).origin;

        if (paymentMethod === "pix") {
            await cancelPendingAsaasSubscription(addon);

            const reusedPayment = !wantsPromo && await existingPayZuPix(addon, {
                reuseCompleted: !renew,
            });
            // Existing PayZu charges remain payable/reconcilable; new charges use MP.
            if (reusedPayment) {
                const active = String(reusedPayment.status).toUpperCase() === "COMPLETED";
                await savePayZuQrTablePayment({ addonId: addon.id, paymentId: reusedPayment.id, status: reusedPayment.status, paidAt: reusedPayment.paidAt });
                if (active) await activatePayZuQrTablePrepaid({ addonId: addon.id, paymentId: reusedPayment.id, status: reusedPayment.status, paidAt: reusedPayment.paidAt });
                return NextResponse.json({ active, recurring: false, paymentMethod, paymentStatus: reusedPayment.status, transactionId: reusedPayment.id, qrCodeText: reusedPayment.qrCodeText, qrCodeBase64: reusedPayment.qrCodeBase64, qrCodeUrl: reusedPayment.qrCodeUrl });
            }

            let payment = addon.payment_provider === "mercadopago" && addon.mercadopago_order_id
                ? await getMercadoPagoPixPayment({ id: addon.mercadopago_order_id }) : null;
            if (payment && (isMercadoPagoPixFailureStatus(payment.status) ||
                (payment.status === "approved" && addon.mercadopago_order_status === "APPROVED") ||
                Math.round(payment.amount * 100) !== expectedPriceCents ||
                !matchesCouponReference(payment.externalReference))) payment = null;
            if (!payment) {
                // Retrying the same billing cycle must recover the same charge,
                // including when the API succeeded but saving its ID failed.
                const cycle = createHash("sha256").update(`${addon.id}:${addon.mercadopago_order_id || addon.payzu_payment_id || "initial"}`).digest("hex").slice(0, 16);
                const reference = `${product.referencePrefix}:${addon.id}:${wantsPromo ? `${coupon}:` : ""}${cycle}`;
                payment = await createMercadoPagoPixCharge({
                    amount: expectedPriceCents / 100,
                    notificationUrl: `${origin}/api/webhooks/mercadopago`,
                    externalReference: reference,
                    idempotencyKey: isSupportCoupon(coupon) ? createHash("sha256").update(reference).digest("hex") : reference,
                    payerEmail:
                        owner.user.email?.trim() ||
                        `qr_table_${addon.id}@fake.com`,
                    payerName: owner.restaurant.name,
                });
            }
            if (payment.paymentMethodId !== "pix" || Math.round(payment.amount * 100) !== expectedPriceCents ||
                !payment.externalReference?.startsWith(`${product.referencePrefix}:${addon.id}:`) ||
                !matchesCouponReference(payment.externalReference)) {
                throw new Error("Cobrança Mercado Pago divergente do pagamento solicitado.");
            }
            await setMercadoPagoQrTablePending({ addonId: addon.id, paymentId: payment.id,
                status: payment.status === "approved" ? "PENDING" : payment.status, preserveAccess });
            await saveMercadoPagoQrTablePayment({ addonId: addon.id, paymentId: payment.id, status: payment.status, paidAt: payment.paidAt, amountCents: expectedPriceCents });
            const active = payment.status === "approved";
            if (active) await activateMercadoPagoQrTablePrepaid({ addonId: addon.id, paymentId: payment.id, status: payment.status, paidAt: payment.paidAt });
            return NextResponse.json({ active, recurring: false, paymentMethod, paymentStatus: payment.status,
                transactionId: payment.id, qrCodeText: payment.qrCodeText, qrCodeBase64: payment.qrCodeBase64, qrCodeUrl: payment.qrCodeUrl });
        }

        const card = { ...(body.card as CreditCardPaymentData), mobilePhone: phone! };
        const existingSubscription =
            await findExistingAsaasSubscription(addon.id);
        if (existingSubscription && wantsPromo) {
            return NextResponse.json({ error: "Já existe uma assinatura de cartão. Finalize ou cancele antes de usar o cupom." }, { status: 409 });
        }
        if (existingSubscription?.id) {
            if (scheduledChargeDate) {
                const payments = await asaasRequest<AsaasListResponse<{ dueDate?: string; status?: string }>>(
                    `/payments?subscription=${encodeURIComponent(existingSubscription.id)}&limit=100`
                );
                const dates = payments.data?.map(payment => payment.dueDate).filter((date): date is string => Boolean(date)) || [];
                const alreadyPaid = payments.data?.some(payment => ["CONFIRMED", "RECEIVED", "RECEIVED_IN_CASH"].includes(String(payment.status).toUpperCase()));
                if (alreadyPaid || dates.some(date => date < scheduledChargeDate) ||
                    (existingSubscription.nextDueDate !== scheduledChargeDate && !dates.includes(scheduledChargeDate))) {
                    return NextResponse.json({ error: "Já existe uma assinatura com outra data de cobrança. Consulte seus pagamentos antes de renovar." }, { status: 409 });
                }
            }
            await setAsaasSubscriptionPending(
                addon.id,
                existingSubscription.id,
                preserveAccess,
                preserveAccess,
            );
            return NextResponse.json({
                active: false,
                recurring: true,
                paymentMethod,
                paymentStatus: scheduledChargeDate ? "SCHEDULED" : "PENDING",
                transactionId: existingSubscription.id,
                ...(scheduledChargeDate ? { scheduledChargeDate } : {}),
            });
        }

        const customerId = await getOrCreateAsaasCustomer(
            restaurantId,
            card
        );
        const expiry = card.expiry.trim().match(/^(\d{2})\/(\d{2}|\d{4})$/);
        if (!expiry) {
            return NextResponse.json(
                { error: "Validade do cartão inválida." },
                { status: 400 }
            );
        }

        if (addon.payment_provider === "asaas" && addon.asaas_subscription_id && !existingSubscription) {
            const previous = await asaasRequest<{ externalReference?: string; status?: string; deleted?: boolean }>(
                `/subscriptions/${encodeURIComponent(addon.asaas_subscription_id)}`
            ).catch(error => {
                if (error instanceof AsaasApiError && error.status === 404) return null;
                throw error;
            });
            if (previous && !previous.deleted && previous.status === "ACTIVE" && addon.status === "canceled") {
                return NextResponse.json({ error: "A assinatura anterior já está ativa no Asaas. Atualize a página e confira a renovação antes de trocar o cartão." }, { status: 409 });
            }
            if (previous && !previous.deleted && previous.status === "ACTIVE" && isCouponSubscriptionReference(previous.externalReference)
                && (!wantsPromo || previous.externalReference !== couponSubscriptionReference(addon.id, coupon))) {
                return NextResponse.json({ error: "Já existe um pagamento de cupom em andamento. Finalize-o ou escolha Pix." }, { status: 409 });
            }
        }
        if (wantsPromo) {
            const existing = await findCouponSubscription(couponSubscriptionReference(addon.id, coupon));
            const subscriptionId = await startAsaasCouponSubscription({
                addon, coupon, discountedCents: expectedPriceCents, customerId, name: product.name, existing,
                saveSubscription: id => setAsaasSubscriptionPending(addon.id, id, preserveAccess),
                card: {
                    creditCard: {
                        holderName: card.holderName.trim(), number: digits(card.number), expiryMonth: expiry[1],
                        expiryYear: expiry[2].length === 2 ? `20${expiry[2]}` : expiry[2], ccv: digits(card.ccv),
                    },
                    creditCardHolderInfo: {
                        name: card.holderName.trim(), email: card.email.trim(), cpfCnpj: digits(card.cpfCnpj),
                        postalCode: digits(card.postalCode), addressNumber: card.addressNumber.trim(),
                        addressComplement: card.addressComplement?.trim() || undefined, ...asaasContactFields(card.mobilePhone),
                    },
                    remoteIp: getClientIp(request),
                },
            });
            return NextResponse.json({ active: false, recurring: true, paymentMethod, paymentStatus: "PENDING", transactionId: subscriptionId });
        }

        const subscription = await asaasRequest<AsaasSubscription>(
            "/subscriptions",
            {
                method: "POST",
                body: JSON.stringify({
                    customer: customerId,
                    billingType: "CREDIT_CARD",
                    value: product.priceCents / 100,
                    nextDueDate: scheduledChargeDate ?? (renew ? saoPauloDateKey(new Date()) : formatAsaasDate(new Date())),
                    cycle: "MONTHLY",
                    description: product.name,
                    externalReference: addon.id,
                    creditCard: {
                        holderName: card.holderName.trim(),
                        number: digits(card.number),
                        expiryMonth: expiry[1],
                        expiryYear:
                            expiry[2].length === 2
                                ? `20${expiry[2]}`
                                : expiry[2],
                        ccv: digits(card.ccv),
                    },
                    creditCardHolderInfo: {
                        name: card.holderName.trim(),
                        email: card.email.trim(),
                        cpfCnpj: digits(card.cpfCnpj),
                        postalCode: digits(card.postalCode),
                        addressNumber: card.addressNumber.trim(),
                        ...(card.addressComplement?.trim()
                            ? {
                                  addressComplement:
                                      card.addressComplement.trim(),
                              }
                            : {}),
                        ...asaasContactFields(card.mobilePhone),
                    },
                    remoteIp: getClientIp(request),
                }),
            },
            ASAAS_CARD_TIMEOUT_MS
        );

        if (!subscription.id) {
            throw new Error("O Asaas não retornou a assinatura.");
        }

        if (scheduledChargeDate && subscription.status !== "ACTIVE") {
            throw new Error("Não foi possível confirmar o agendamento da renovação no Asaas.");
        }

        await setAsaasSubscriptionPending(
            addon.id,
            subscription.id,
            preserveAccess,
            preserveAccess && subscription.status === "ACTIVE",
        );

        return NextResponse.json({
            active: false,
            recurring: true,
            paymentMethod,
            paymentStatus: scheduledChargeDate ? "SCHEDULED" : subscription.status || "PENDING",
            transactionId: subscription.id,
            ...(scheduledChargeDate ? { scheduledChargeDate } : {}),
        });
    } catch (error) {
        console.error("[QR_TABLE_CHECKOUT] Falha ao processar pagamento:", error);

        if (
            error instanceof RestaurantOwnerAuthError ||
            error instanceof PayZuApiError ||
            error instanceof MercadoPagoPixApiError ||
            error instanceof AsaasApiError
        ) {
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
                        : "Não foi possível processar o pagamento.",
            },
            { status: 500 }
        );
    }
}
