"use client";
import { IA_PLUS_PRICE_LABEL } from "@/lib/addons/products";
import { getCardRenewalChargeDate, formatRenewalChargeDate } from "@/lib/addons/expiry";
import { getCouponDiscount, getCouponPriceLabel, PROMO_QR_CODE } from "@/lib/addons/promoQr";

import { useCallback, useEffect, useRef, useState } from "react";
import { capturePosthogLightweight } from "@/lib/api/instrumentation-client";

import PaymentCheckout from "@/components/payments/PaymentCheckout";
import PaymentCheckoutModal from "@/components/payments/PaymentCheckoutModal";
import { supabase } from "@/lib/database/supabaseClient";
import {
    reconcileQrTableCheckout,
    qrTableAuthenticatedFetch,
    startQrTableCheckout,
} from "@/lib/qr-table/clientApi";
import type { QrTableSource } from "@/lib/qr-table/types";
import type { OnlinePaymentMethod } from "@/lib/payments/types";
import { Crown as LucideCrown } from "lucide-react";

type QrCodeMesaCheckoutModalProps = {
    open: boolean;
    onClose: () => void;
    restaurantId: string;
    source: QrTableSource;
    productKey?: "ia_plus";
    coupon?: string;
    renewal?: boolean;
    renewalPaymentMethod?: OnlinePaymentMethod;
    currentPeriodEndsAt?: string | null;
    embedded?: boolean;
    onBack?: () => void;
    onPaid?: () => void | Promise<void>;
    onScheduled?: (chargeDate: string) => void | Promise<void>;
};

const PLUS_PAYMENT_PRODUCT = {
    name: "iMenu Plus",
    periodLabel: "30 dias (1 mês)",
    highlights: [
        "Acesso a todos os recursos Plus",
        "Ativação imediata após confirmação",
    ],
    priceLabel: IA_PLUS_PRICE_LABEL,
    icon: LucideCrown,
    pixDescription: "Pagamento único • acesso por 1 mês",
    cardDescription: "Cobrança recorrente mensal • cancele quando quiser",
    pixNotice: "O Pix libera um mês de acesso ao iMenu Plus.",
    cardNotice: `Ao pagar, você autoriza a cobrança recorrente mensal de ${IA_PLUS_PRICE_LABEL} até o cancelamento.`,
    pixConfirmationDescription: "Assim que o pagamento for confirmado, o iMenu Plus será liberado automaticamente.",
    cardConfirmationDescription: "Estamos aguardando a confirmação do pagamento. Não feche esta janela.",
} as const;

function textValue(value: unknown): string {
    if (value === null || value === undefined) return "";
    return String(value).trim();
}

function formatPostalCode(value: unknown): string {
    const digits = textValue(value).replace(/\D/g, "").slice(0, 8);
    return digits.length > 5
        ? `${digits.slice(0, 5)}-${digits.slice(5)}`
        : digits;
}

export default function QrCodeMesaCheckoutModal({
    open,
    onClose,
    restaurantId,
    source,
    productKey = "ia_plus",
    coupon,
    renewal = false,
    renewalPaymentMethod,
    currentPeriodEndsAt,
    embedded = false,
    onBack,
    onPaid,
    onScheduled,
}: QrCodeMesaCheckoutModalProps) {
    const [referral, setReferral] = useState<{ restaurantId: string; code: string } | null>(null);
    useEffect(() => {
        setReferral(null);
        if (!open || renewal || productKey !== "ia_plus") return;
        const controller = new AbortController();
        void qrTableAuthenticatedFetch(`/api/ia-plus/checkout?restaurantId=${encodeURIComponent(restaurantId)}`, {
            cache: "no-store", signal: controller.signal,
        }).then(async response => {
            if (!response.ok) return;
            const { code } = await response.json();
            if (!controller.signal.aborted && typeof code === "string" && code) setReferral({ restaurantId, code });
        }).catch(() => undefined);
        return () => controller.abort();
    }, [open, renewal, productKey, restaurantId]);

    const renewalTransactionId = useRef<string | undefined>(undefined);
    const earlyRenewal = renewal && !!currentPeriodEndsAt && Date.parse(currentPeriodEndsAt) > Date.now();
    const scheduledCardChargeDate = renewal
        ? getCardRenewalChargeDate(currentPeriodEndsAt, renewalPaymentMethod === "credit_card" ? "card" : "pix")
        : null;

    useEffect(() => {
        if (!open || productKey !== "ia_plus" || renewal) return;
        let canceled = false;
        void supabase.auth.getSession().then(({ data: { session } }) => {
            if (!canceled && session?.user?.id) {
                capturePosthogLightweight("imenu_plus_checkout_viewed", session.user.id, { restaurant_id: restaurantId });
            }
        }).catch(() => undefined);
        return () => { canceled = true; };
    }, [open, productKey, renewal, restaurantId]);

    const loadCardPrefill = useCallback(async () => {
        const [
            {
                data: { user },
            },
            { data: restaurant },
        ] = await Promise.all([
            supabase.auth.getUser(),
            supabase
                .from("restaurants")
                .select("address")
                .eq("id", restaurantId)
                .maybeSingle(),
        ]);

        const address =
            restaurant?.address &&
            typeof restaurant.address === "object" &&
            !Array.isArray(restaurant.address)
                ? (restaurant.address as Record<string, unknown>)
                : {};
        return {
            email: user?.email || "",
            postalCode: formatPostalCode(address.cep),
            addressNumber: textValue(address.number),
            addressComplement: textValue(address.complement),
        };
    }, [restaurantId]);

    const startPayment = useCallback(
        async (payment: Parameters<typeof startQrTableCheckout>[2]) => {
            renewalTransactionId.current = undefined;
            const result = await startQrTableCheckout(restaurantId, source, payment, {
                renew: renewal,
                productKey,
                coupon,
                expectedChargeDate: renewal && payment.method === "credit_card" ? scheduledCardChargeDate : undefined,
            });
            renewalTransactionId.current = result.transactionId;
            return result;
        },
        [renewal, restaurantId, source, productKey, coupon, scheduledCardChargeDate]
    );

    const reconcilePayment = useCallback(
        async () => {
            const result = await reconcileQrTableCheckout(restaurantId, {
                renew: renewal,
                productKey,
            });
            if (!renewal) return result;
            if (!renewalTransactionId.current || result.transactionId !== renewalTransactionId.current) {
                return { ...result, active: false, paymentStatus: null };
            }
            return { ...result, active: result.active && ["APPROVED", "COMPLETED", "CONFIRMED", "RECEIVED"].includes(String(result.paymentStatus).toUpperCase()) };
        },
        [renewal, restaurantId, productKey]
    );

    const discount = getCouponDiscount(coupon);
    const discounted = discount !== null && !renewal;
    const couponLabel = coupon === PROMO_QR_CODE ? "Cupom PROMOQR" : "Cupom";
    const checkoutProps = {
        onClose,
        product: discounted ? {
            ...PLUS_PAYMENT_PRODUCT,
            priceLabel: getCouponPriceLabel(coupon)!,
            pixNotice: `${couponLabel}: ${discount}% de desconto no primeiro mês. O Pix não renova automaticamente; próximas compras custam ${IA_PLUS_PRICE_LABEL}.`,
            cardNotice: `${couponLabel}: ${discount}% de desconto no primeiro mês. Ao pagar, você autoriza a renovação mensal de ${IA_PLUS_PRICE_LABEL} a partir do segundo mês, até o cancelamento.`,
        } : earlyRenewal ? {
            ...PLUS_PAYMENT_PRODUCT,
            pixNotice: "Renovação antecipada: os 30 dias serão adicionados ao seu período atual, sem perder nenhum dia de acesso.",
            pixNoticeUnderPayment: true,
            pixConfirmationDescription: "Após a confirmação do Pix, 30 dias serão adicionados ao seu período de acesso atual.",
            cardNotice: scheduledCardChargeDate
                ? `Ao confirmar, você autoriza a cobrança recorrente mensal de ${IA_PLUS_PRICE_LABEL} a partir de ${formatRenewalChargeDate(scheduledCardChargeDate)}, até o cancelamento.`
                : PLUS_PAYMENT_PRODUCT.cardNotice,
        } : PLUS_PAYMENT_PRODUCT,
        originalPriceLabel: discounted ? IA_PLUS_PRICE_LABEL : undefined,
        referralCode: open && !renewal && referral?.restaurantId === restaurantId ? referral.code : undefined,
        promoLabel: discounted ? `${couponLabel} (-${discount}%)` : undefined,
        initialPaymentMethod: renewal ? renewalPaymentMethod : undefined,
        scheduledCardChargeDate: scheduledCardChargeDate ?? undefined,
        onBack,
        startPayment,
        reconcilePayment,
        loadCardPrefill,
        successEventName: "imenu:ia-plus-activated",
        successRestaurantId: restaurantId,
        onPaid,
        onScheduled,
    };

    if (embedded) {
        if (!open) return null;
        return <PaymentCheckout {...checkoutProps} />;
    }

    return <PaymentCheckoutModal open={open} {...checkoutProps} />;
}
