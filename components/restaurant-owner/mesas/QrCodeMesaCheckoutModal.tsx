"use client";
import { IA_PLUS_PRICE_LABEL } from "@/lib/addons/products";
import { getCouponDiscount, getCouponPriceLabel, PROMO_QR_CODE } from "@/lib/addons/promoQr";

import { useCallback, useEffect, useRef } from "react";
import { capturePosthogLightweight } from "@/lib/api/instrumentation-client";

import PaymentCheckout from "@/components/payments/PaymentCheckout";
import PaymentCheckoutModal from "@/components/payments/PaymentCheckoutModal";
import { supabase } from "@/lib/database/supabaseClient";
import {
    reconcileQrTableCheckout,
    startQrTableCheckout,
} from "@/lib/qr-table/clientApi";
import type { QrTableSource } from "@/lib/qr-table/types";
import { Sparkles as LucideSparkles } from "lucide-react";

type QrCodeMesaCheckoutModalProps = {
    open: boolean;
    onClose: () => void;
    restaurantId: string;
    source: QrTableSource;
    productKey?: "ia_plus";
    coupon?: string;
    renewal?: boolean;
    currentPeriodEndsAt?: string | null;
    embedded?: boolean;
    onBack?: () => void;
    onPaid?: () => void | Promise<void>;
};

const PLUS_PAYMENT_PRODUCT = {
    name: "iMenu Plus",
    periodLabel: "30 dias (1 mês)",
    detail: "Automações de Marketing WhatsApp, Assistente IA e Vendas IA",
    priceLabel: IA_PLUS_PRICE_LABEL,
    icon: LucideSparkles,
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

function formatOwnerPhone(value: unknown): string {
    let digits = textValue(value).replace(/\D/g, "");

    if (digits.startsWith("55") && digits.length >= 12) {
        digits = digits.slice(2);
    }

    digits = digits.slice(0, 11);
    if (digits.length <= 2) return digits;
    if (digits.length <= 6) {
        return `(${digits.slice(0, 2)}) ${digits.slice(2)}`;
    }
    if (digits.length <= 10) {
        return `(${digits.slice(0, 2)}) ${digits.slice(2, 6)}-${digits.slice(6)}`;
    }
    return `(${digits.slice(0, 2)}) ${digits.slice(2, 7)}-${digits.slice(7)}`;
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
    currentPeriodEndsAt,
    embedded = false,
    onBack,
    onPaid,
}: QrCodeMesaCheckoutModalProps) {
    const renewalTransactionId = useRef<string | undefined>(undefined);
    const earlyRenewal = renewal && !!currentPeriodEndsAt && Date.parse(currentPeriodEndsAt) > Date.now();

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
        const ownerPhone =
            user?.user_metadata?.phone ?? user?.phone ?? "";

        return {
            email: user?.email || "",
            mobilePhone: formatOwnerPhone(ownerPhone),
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
            });
            renewalTransactionId.current = result.transactionId;
            return result;
        },
        [renewal, restaurantId, source, productKey, coupon]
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
            pixConfirmationDescription: "Após a confirmação do Pix, 30 dias serão adicionados ao seu período de acesso atual.",
        } : PLUS_PAYMENT_PRODUCT,
        originalPriceLabel: discounted ? IA_PLUS_PRICE_LABEL : undefined,
        promoLabel: discounted ? `${couponLabel} (-${discount}%)` : undefined,
        onBack,
        startPayment,
        reconcilePayment,
        loadCardPrefill,
        successEventName: "imenu:ia-plus-activated",
        successRestaurantId: restaurantId,
        onPaid,
    };

    if (embedded) {
        if (!open) return null;
        return <PaymentCheckout {...checkoutProps} />;
    }

    return <PaymentCheckoutModal open={open} {...checkoutProps} />;
}
