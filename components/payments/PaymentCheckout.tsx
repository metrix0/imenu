"use client";

import { useCallback, useEffect, useId, useRef, useState } from "react";
import { PanelIcon, iconVariants, type PanelIconSource } from "@/components/ui/PanelIcon";
import {
    faCopy,
    faCheck,
    faLock,
} from "@fortawesome/free-solid-svg-icons";

import PaymentForm from "@/components/payments/PaymentForm";
import Button from "@/components/ui/Button";
import Loader from "@/components/ui/Loader";
import WarningBox from "@/components/ui/WarningBox";
import {
    EMPTY_CREDIT_CARD_PAYMENT_DATA,
    getCreditCardPaymentDataError,
    getCreditCardBillingDataError,
    type CreditCardPaymentData,
    type OnlinePaymentMethod,
    type PaymentCheckoutInput,
} from "@/lib/payments/types";
import { Copy as LucideCopy, Check as LucideCheck, Lock as LucideLock, TriangleAlert as LucideTriangleAlert, CheckCircle2 } from "lucide-react";
import { formatRenewalChargeDate } from "@/lib/addons/expiry";

export type PaymentCheckoutResult = {
    active: boolean;
    recurring?: boolean;
    paymentMethod: OnlinePaymentMethod;
    paymentStatus: string | null;
    transactionId?: string;
    scheduledChargeDate?: string;
    qrCodeText?: string | null;
    qrCodeBase64?: string | null;
    qrCodeUrl?: string | null;
};

export type PaymentCheckoutProduct = {
    name: string;
    periodLabel: string;
    detail?: string;
    highlights?: readonly string[];
    priceLabel: string;
    icon: PanelIconSource;
    pixDescription: string;
    cardDescription: string;
    pixNotice: string;
    pixNoticeUnderPayment?: boolean;
    cardNotice: string;
    pixConfirmationDescription: string;
    cardConfirmationDescription: string;
};

export type PaymentCheckoutProps = {
    product: PaymentCheckoutProduct;
    originalPriceLabel?: string;
    promoLabel?: string;
    referralCode?: string;
    pixOnly?: boolean;
    initialPaymentMethod?: OnlinePaymentMethod;
    scheduledCardChargeDate?: string;
    onBack?: () => void;
    onClose: () => void;
    startPayment: (
        payment: PaymentCheckoutInput
    ) => Promise<PaymentCheckoutResult>;
    reconcilePayment: () => Promise<{
        active: boolean;
        paymentStatus: string | null;
    }>;
    loadCardPrefill?: () => Promise<Partial<CreditCardPaymentData>>;
    onPaymentStarted?: (
        method: OnlinePaymentMethod
    ) => void | Promise<void>;
    successEventName?: string;
    successRestaurantId?: string;
    onPaid?: () => void | Promise<void>;
    onScheduled?: (chargeDate: string) => void | Promise<void>;
};

type Phase = "form" | "pix" | "processing";

const FAILED_PAYMENT_STATUSES = new Set([
    "ABORTED",
    "CANCELED",
    "CANCELLED",
    "CHARGEBACK_REQUESTED",
    "DENIED",
    "EXPIRED",
    "FAILED",
    "OVERDUE",
    "REFUNDED",
    "REFUSED",
    "VOIDED",
]);

export default function PaymentCheckout({
    product,
    originalPriceLabel,
    promoLabel,
    referralCode,
    pixOnly = false,
    initialPaymentMethod = "pix",
    scheduledCardChargeDate,
    onBack,
    onClose,
    startPayment,
    reconcilePayment,
    loadCardPrefill,
    onPaymentStarted,
    successEventName,
    successRestaurantId,
    onPaid,
    onScheduled,
}: PaymentCheckoutProps) {
    const [phase, setPhase] = useState<Phase>("form");
    const [paymentMethod, setPaymentMethod] =
        useState<OnlinePaymentMethod>(pixOnly ? "pix" : initialPaymentMethod);
    const formId = useId();
    const [{ card, billingPrefilled }, setCardState] = useState({
        card: EMPTY_CREDIT_CARD_PAYMENT_DATA,
        billingPrefilled: false,
    });
    const setCard = (value: CreditCardPaymentData) => setCardState(current => ({ ...current, card: value }));
    const [processing, setProcessing] = useState(false);
    const [awaitingConfirmation, setAwaitingConfirmation] = useState(false);
    const [pixResult, setPixResult] =
        useState<PaymentCheckoutResult | null>(null);
    const [error, setError] = useState<string | null>(null);
    const checkoutBodyRef = useRef<HTMLDivElement>(null);
    const [copied, setCopied] = useState(false);

    useEffect(() => {
        if (!error || phase !== "form") return;
        const alerts = checkoutBodyRef.current?.querySelectorAll<HTMLElement>("[data-checkout-error]") ?? [];
        const visibleAlert = Array.from(alerts).find(alert => alert.getClientRects().length > 0);
        visibleAlert?.scrollIntoView({ block: "nearest", inline: "nearest" });
    }, [error, phase]);

    const completePayment = useCallback(async () => {
        setAwaitingConfirmation(false);
        if (successEventName) {
            window.dispatchEvent(successRestaurantId
                ? new CustomEvent(successEventName, { detail: { restaurantId: successRestaurantId } })
                : new Event(successEventName));
        }
        if (onPaid) {
            await onPaid();
            return;
        }
        window.location.reload();
    }, [onPaid, successEventName, successRestaurantId]);

    useEffect(() => {
        if (!loadCardPrefill) return;

        let disposed = false;

        void loadCardPrefill().then((prefill) => {
            if (disposed) return;

            setCardState(({ card: current, billingPrefilled: previouslyPrefilled }) => {
                const filled = {
                ...current,
                number: current.number || prefill.number || "",
                holderName: current.holderName || prefill.holderName || "",
                expiry: current.expiry || prefill.expiry || "",
                ccv: current.ccv || prefill.ccv || "",
                cpfCnpj: current.cpfCnpj || prefill.cpfCnpj || "",
                email: current.email || prefill.email || "",
                postalCode: current.postalCode || prefill.postalCode || "",
                addressNumber:
                    current.addressNumber || prefill.addressNumber || "",
                addressComplement:
                    current.addressComplement ||
                    prefill.addressComplement ||
                    "",
                mobilePhone:
                    current.mobilePhone || prefill.mobilePhone || "",
                };
                const fromAccount = !getCreditCardBillingDataError({
                    email: prefill.email || "", postalCode: prefill.postalCode || "", addressNumber: prefill.addressNumber || "",
                }) && (["email", "postalCode", "addressNumber"] as const).every(field =>
                    !current[field] || (previouslyPrefilled && current[field] === prefill[field])
                );
                return { card: filled, billingPrefilled: fromAccount };
            });
        }).catch(() => undefined);

        return () => {
            disposed = true;
        };
    }, [loadCardPrefill]);

    useEffect(() => {
        if (!awaitingConfirmation) return;

        let disposed = false;
        let timeout: ReturnType<typeof setTimeout> | null = null;

        const poll = async () => {
            try {
                const result = await reconcilePayment();
                if (disposed) return;

                if (result.active) {
                    await completePayment();
                    return;
                }

                if (
                    result.paymentStatus &&
                    FAILED_PAYMENT_STATUSES.has(
                        result.paymentStatus.toUpperCase()
                    )
                ) {
                    setAwaitingConfirmation(false);
                    setPhase("form");
                    setError(
                        "O pagamento não foi aprovado. Confira os dados e tente novamente."
                    );
                    return;
                }
            } catch {
                // Keep polling while the provider finishes processing.
            }

            if (!disposed) timeout = setTimeout(poll, 3000);
        };

        timeout = setTimeout(poll, 1500);
        return () => {
            disposed = true;
            if (timeout) clearTimeout(timeout);
        };
    }, [awaitingConfirmation, completePayment, reconcilePayment]);

    const pay = async () => {
        if (paymentMethod === "credit_card") {
            const validationError = getCreditCardPaymentDataError(card);
            if (validationError) {
                setError(validationError);
                return;
            }
        }

        setProcessing(true);
        setError(null);
        setCopied(false);

        void onPaymentStarted?.(paymentMethod);

        try {
            const result = await startPayment(
                paymentMethod === "pix"
                    ? { method: "pix" }
                    : { method: "credit_card", card }
            );

            if (result.scheduledChargeDate) {
                if (onScheduled) await onScheduled(result.scheduledChargeDate);
                else window.location.reload();
                return;
            }

            if (result.active) {
                await completePayment();
                return;
            }

            setAwaitingConfirmation(true);
            if (paymentMethod === "pix") {
                setPixResult(result);
                setPhase("pix");
            } else {
                setPhase("processing");
            }
        } catch (paymentError) {
            setError(
                paymentError instanceof Error
                    ? paymentError.message
                    : "Não foi possível processar o pagamento."
            );
        } finally {
            setProcessing(false);
        }
    };

    const copyPix = async () => {
        if (!pixResult?.qrCodeText) return;
        await navigator.clipboard.writeText(pixResult.qrCodeText);
        setCopied(true);
        window.setTimeout(() => setCopied(false), 1800);
    };

    const pixImage = pixResult?.qrCodeBase64
        ? pixResult.qrCodeBase64.startsWith("data:")
            ? pixResult.qrCodeBase64
            : `data:image/png;base64,${pixResult.qrCodeBase64}`
        : pixResult?.qrCodeUrl || null;

    if (phase === "pix") {
        return (
            <>
                <div className="shrink-0 border-b border-gray-100 panel-border-standard px-6 py-5 sm:px-8">
                    <h2 className="text-xl panel-type-xl font-semibold panel-weight-medium text-gray-900 panel-text-primary">
                        Pague com Pix
                    </h2>
                    <p className="mt-1 text-sm panel-type-sm text-gray-500 panel-text-secondary">
                        {product.pixConfirmationDescription}
                    </p>
                </div>
                <div className="flex min-h-0 flex-1 flex-col items-center [justify-content:safe_center] gap-5 overflow-y-auto overscroll-contain px-6 py-7 text-center sm:px-8">
                    {pixImage && (
                        <img
                            src={pixImage}
                            alt="QR Code Pix"
                            className="h-52 w-52 rounded-xl panel-radius-card border panel-control-border border-gray-200 panel-border-standard bg-white p-2"
                        />
                    )}
                    {pixResult?.qrCodeText && (
                        <div className="w-full max-w-xl">
                            <p className="mb-2 text-sm panel-type-sm font-medium text-gray-700">
                                Pix copia e cola
                            </p>
                            <div className="flex items-center gap-2 rounded-xl panel-radius-card border panel-control-border border-gray-200 panel-border-standard bg-gray-50 panel-bg-canvas p-3">
                                <p className="min-w-0 flex-1 truncate text-left text-xs panel-type-xs text-gray-600 panel-text-secondary">
                                    {pixResult.qrCodeText}
                                </p>
                                <Button
                                    type="button"
                                    variant="secondary"
                                    leftIcon={<PanelIcon icon={iconVariants(LucideCopy, faCopy)} />}
                                    onClick={() => void copyPix()}
                                >
                                    {copied ? "Copiado" : "Copiar"}
                                </Button>
                            </div>
                        </div>
                    )}
                    <div className="flex items-center gap-3 text-sm panel-type-sm text-gray-500 panel-text-secondary">
                        <Loader className="h-5 w-5" />
                        Aguardando confirmação do pagamento...
                    </div>
                    {error && <WarningBox variant="danger" icon={LucideTriangleAlert} role="alert" className="max-w-xl text-left">{error}</WarningBox>}
                </div>
                <div className="sticky bottom-0 z-20 flex shrink-0 justify-end border-t border-gray-100 panel-border-standard bg-white px-6 py-4 sm:px-8">
                    <Button type="button" variant="secondary" onClick={onClose}>
                        Fechar
                    </Button>
                </div>
            </>
        );
    }

    if (phase === "processing") {
        return (
            <div className="flex min-h-0 flex-1 flex-col items-center [justify-content:safe_center] gap-4 overflow-y-auto overscroll-contain px-6 py-7 text-center">
                <Loader className="h-8 w-8" />
                <div>
                    <h2 className="text-lg panel-type-lg font-semibold panel-weight-medium text-gray-900 panel-text-primary">
                        Confirmando pagamento
                    </h2>
                    <p className="mt-1 text-sm panel-type-sm text-gray-500 panel-text-secondary">
                        {product.cardConfirmationDescription}
                    </p>
                </div>
            </div>
        );
    }

    const showPixNoticeUnderPayment = paymentMethod === "pix" && product.pixNoticeUnderPayment;
    const cardChargeDate = paymentMethod === "credit_card" ? scheduledCardChargeDate : undefined;

    return (
        <>
            <div className="shrink-0 border-b border-gray-100 panel-border-standard px-6 py-5 sm:px-8">
                <h2 className="text-xl panel-type-xl font-semibold panel-weight-medium text-gray-900 panel-text-primary">
                    Finalizar assinatura
                </h2>
                <p className="mt-1 text-sm panel-type-sm text-gray-500 panel-text-secondary">
                    Confira seu pedido e escolha a forma de pagamento.
                </p>
            </div>

            <div ref={checkoutBodyRef} className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
                <div className="grid min-h-full md:grid-cols-[minmax(0,1fr)_320px]">
                    <div className="px-6 py-5 sm:px-8">
                        <h2 className="mb-4 !pr-0 text-md font-semibold panel-weight-medium text-gray-900 panel-text-primary 2xl:text-lg">
                            Pagamento
                        </h2>

                        <form id={formId} autoComplete="on" noValidate onSubmit={event => { event.preventDefault(); if (!processing) void pay(); }}>
                        <PaymentForm
                            method={paymentMethod}
                            card={card}
                            disabled={processing}
                            error={error}
                            onMethodChange={(method) => {
                                setPaymentMethod(method);
                                setError(null);
                            }}
                            onCardChange={setCard}
                            pixDescription={product.pixDescription}
                            cardDescription={product.cardDescription}
                            methodNotice={cardChargeDate ? `Sua próxima cobrança será em ${formatRenewalChargeDate(cardChargeDate)}, sem perder nenhum dia de acesso.` : undefined}
                            pixOnly={pixOnly}
                            billingPrefilled={billingPrefilled}
                        />
                        </form>
                        {showPixNoticeUnderPayment && (
                            <p className="mt-4 text-xs panel-type-xs leading-relaxed text-gray-500 panel-text-secondary">
                                {product.pixNotice}
                            </p>
                        )}
                    </div>

                    <div className="border-t border-gray-100 panel-border-standard bg-gray-50/60 px-6 py-5 sm:px-8 md:border-l md:border-t-0">
                        <h2 className="!pr-0 text-md font-semibold panel-weight-medium text-gray-900 panel-text-primary 2xl:text-lg">
                            Seu pedido
                        </h2>

                        <div className="mt-4 flex items-start gap-3">
                            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg panel-radius-card bg-brand/10 text-brand panel-accent">
                                <PanelIcon icon={product.icon} />
                            </span>
                            <div className="min-w-0 flex-1">
                                <p className="font-medium text-gray-900 panel-text-primary">
                                    {product.name}
                                </p>
                                <p className="mt-0.5 text-xs panel-type-xs text-gray-500 panel-text-secondary">
                                    {product.periodLabel}
                                </p>
                                {product.detail && (
                                    <p className="mt-2 text-xs panel-type-xs text-gray-500 panel-text-secondary">
                                        {product.detail}
                                    </p>
                                )}
                            </div>
                        </div>

                        {!!product.highlights?.length && (
                            <ul className="mt-4 space-y-2 text-xs panel-type-xs text-gray-600 panel-text-secondary">
                                {product.highlights.map(highlight => (
                                    <li key={highlight} className="flex items-start gap-2">
                                        <PanelIcon icon={iconVariants(LucideCheck, faCheck)} iconSize={16} className="mt-0.5 shrink-0 text-green-600" aria-hidden="true" />
                                        <span>{highlight}</span>
                                    </li>
                                ))}
                            </ul>
                        )}

                        {referralCode && (
                            <div role="status" className="mt-4 flex items-start gap-2 text-sm panel-type-sm text-gray-600 panel-text-secondary">
                                <PanelIcon icon={CheckCircle2} className="mt-0.5 shrink-0 text-green-600" aria-hidden="true" />
                                <span className="min-w-0 break-all">Indicação: <strong className="font-medium text-gray-900 panel-text-primary">{referralCode}</strong></span>
                            </div>
                        )}
                        <div className="mt-4 rounded-xl panel-radius-card border panel-control-border border-gray-200 panel-border-standard bg-gray-50 panel-bg-canvas p-4">
                            {promoLabel && originalPriceLabel && (
                                <>
                                    <h2 className="mb-4 !pr-0 font-semibold panel-weight-medium text-gray-900 panel-text-primary 2xl:text-lg">
                                        Resumo de valores
                                    </h2>
                                    <div className="flex justify-between text-[15px] text-gray-600 panel-text-secondary 2xl:text-lg">
                                        <span>Subtotal</span>
                                        <span>{originalPriceLabel}</span>
                                    </div>
                                    <div className="mt-3 text-sm panel-type-sm text-brand panel-accent">
                                        {promoLabel}
                                    </div>
                                </>
                            )}
                            <div className={`flex justify-between font-semibold panel-weight-medium text-gray-900 panel-text-primary ${promoLabel && originalPriceLabel ? "mt-3 border-t border-gray-200 panel-border-standard pt-3" : "text-lg panel-type-lg"}`}>
                                <span>Total</span>
                                <span>{product.priceLabel}</span>
                            </div>
                        </div>

                        {error && (
                            <WarningBox variant="danger" icon={LucideTriangleAlert} role="alert" data-checkout-error className="mt-4 hidden md:flex">
                                {error}
                            </WarningBox>
                        )}

                        {!showPixNoticeUnderPayment && (
                            <p className="mt-5 text-xs panel-type-xs leading-relaxed text-gray-500 panel-text-secondary">
                                {paymentMethod === "credit_card"
                                    ? product.cardNotice
                                    : product.pixNotice}
                            </p>
                        )}
                        <div className="mt-4 flex items-center gap-2 text-xs panel-type-xs text-gray-500 panel-text-secondary">
                            <PanelIcon icon={iconVariants(LucideLock, faLock)} iconSize={14} aria-hidden="true" />
                            Pagamento seguro
                        </div>
                    </div>
                </div>
            </div>

            <div className="sticky bottom-0 z-20 flex shrink-0 flex-col gap-3 border-t border-gray-100 panel-border-standard bg-white px-6 py-4 sm:flex-row sm:items-center sm:px-8 sm:py-5">
                <div className="hidden sm:mr-auto sm:block">
                    <p className="text-xs panel-type-xs text-gray-500 panel-text-secondary">Total</p>
                    <p className="text-lg panel-type-lg font-semibold panel-weight-medium text-gray-900 panel-text-primary">
                        {product.priceLabel}
                    </p>
                </div>
                {onBack && (
                    <Button
                        type="button"
                        variant="secondary"
                        disabled={processing}
                        onClick={onBack}
                    >
                        Voltar
                    </Button>
                )}
                <Button
                    type="submit"
                    form={formId}
                    variant="primary"
                    loading={processing}
                    className="w-full sm:w-auto sm:min-w-48"
                >
                    {cardChargeDate ? "Agendar renovação" : `Pagar ${product.priceLabel}`}
                </Button>
            </div>
        </>
    );
}
