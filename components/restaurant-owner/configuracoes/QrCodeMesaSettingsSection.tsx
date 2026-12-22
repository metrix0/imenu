"use client";
import { usePlusExposure } from "@/lib/analytics/plusExposure";

import { useCallback, useEffect, useState, type ReactNode } from "react";
import { PanelIcon } from "@/components/ui/PanelIcon";

import IaPlusSalesModal from "@/components/restaurant-owner/ia-vendas/IaPlusSalesModal";
import IaPlusProductCard from "@/components/restaurant-owner/ia-vendas/IaPlusProductCard";
import MenuProductCards from "@/components/restaurant-owner/mesas/MenuProductCards";
import QrCodeMesaCheckoutModal from "@/components/restaurant-owner/mesas/QrCodeMesaCheckoutModal";
import QrCodeMesaSalesModal from "@/components/restaurant-owner/mesas/QrCodeMesaSalesModal";
import Badge, { type BadgeVariant } from "@/components/ui/Badge";
import Button from "@/components/ui/Button";
import Card from "@/components/ui/Card";
import ConfirmModal from "@/components/ui/ConfirmModal";
import Loader from "@/components/ui/Loader";
import Toast from "@/components/ui/Toast";
import { captureQrTableEvent } from "@/lib/qr-table/analytics";
import { qrTableAuthenticatedFetch } from "@/lib/qr-table/clientApi";
import { getCouponDiscount, getCouponPriceCents, getCouponPriceLabel, isSupportCoupon, isPromoQrDate, parseSupportCoupon, PROMO_QR_CODE, PROMO_QR_PRICE_LABEL } from "@/lib/addons/promoQr";
import { IA_PLUS } from "@/lib/addons/products";
import { canDownloadPlusReceipt } from "@/lib/addons/receipt";
import { formatRenewalChargeDate, getCardRenewalChargeDate, saoPauloDateKey, type ManualRenewalKind } from "@/lib/addons/expiry";
import { useSalesStore } from "@/lib/stores/restaurant-owner/iaVendasStore";
import { faPix } from "@fortawesome/free-brands-svg-icons";
import { QrCode as LucideQrCode, Crown as LucideCrown, CreditCard as LucideCreditCard, CalendarDays as LucideCalendarDays, ExternalLink as LucideExternalLink, Download as LucideDownload, LoaderCircle as LucideLoaderCircle } from "lucide-react";
type Addon = {
    id: string;
    restaurant_id: string;
    product_key: string;
    status: string;
    price_cents: number;
    billing_cycle: string;
    payment_provider: string | null;
    payzu_payment_method: string | null;
    payzu_recurrence_id: string | null;
    payzu_payment_status: string | null;
    current_period_ends_at: string | null;
    renewal_kind?: ManualRenewalKind | null;
    card_reactivation_available?: boolean;
};

type Payment = {
    id: string;
    amount_cents: number;
    status: string;
    billing_type: string | null;
    due_date: string | null;
    paid_at: string | null;
    invoice_url: string | null;
    created_at: string;
};

type BillingItem = {
    addon: Addon;
    active: boolean;
    payments: Payment[];
};

type BillingPayload = {
    addons: BillingItem[];
    error?: string;
};

const PAYMENT_STATUS: Record<string, { label: string; variant: BadgeVariant }> = {
    CONFIRMED: { label: "Confirmado", variant: "success" },
    COMPLETED: { label: "Confirmado", variant: "success" },
    APPROVED: { label: "Confirmado", variant: "success" },
    RECEIVED: { label: "Recebido", variant: "success" },
    RECEIVED_IN_CASH: { label: "Recebido", variant: "success" },
    PENDING: { label: "Pendente", variant: "warning" },
    IN_PROCESS: { label: "Em processamento", variant: "info" },
    PROCESSING: { label: "Em processamento", variant: "info" },
    OVERDUE: { label: "Vencido", variant: "danger" },
    EXPIRED: { label: "Expirado", variant: "neutral" },
    REFUNDED: { label: "Reembolsado", variant: "neutral" },
    CHARGED_BACK: { label: "Estornado", variant: "danger" },
    DENIED: { label: "Negado", variant: "danger" },
    REJECTED: { label: "Negado", variant: "danger" },
    FAILED: { label: "Falhou", variant: "danger" },
    CANCELED: { label: "Cancelado", variant: "neutral" },
    CANCELLED: { label: "Cancelado", variant: "neutral" },
    ABORTED: { label: "Cancelado", variant: "neutral" },
    VOIDED: { label: "Cancelado", variant: "neutral" },
};

function PaymentStatusBadge({ status }: { status: string }) {
    const presentation = PAYMENT_STATUS[status.toUpperCase()] ?? { label: "Não identificado", variant: "neutral" as const };
    return <Badge variant={presentation.variant}>{presentation.label}</Badge>;
}

function formatMoney(cents: number): string {
    return new Intl.NumberFormat("pt-BR", {
        style: "currency",
        currency: "BRL",
    }).format(cents / 100);
}

function formatDate(value: string | null, includeTime = false): string {
    if (!value) return "—";
    const date = new Date(value);
    if (!Number.isFinite(date.getTime())) return "—";
    const dateOnly = /^\d{4}-\d{2}-\d{2}$/.test(value);
    const formattedDate = new Intl.DateTimeFormat("pt-BR", {
        timeZone: dateOnly ? "UTC" : "America/Sao_Paulo",
        day: "2-digit",
        month: "2-digit",
        year: "numeric",
    }).format(date);
    if (!includeTime || dateOnly) return formattedDate;
    const time = new Intl.DateTimeFormat("pt-BR", {
        timeZone: "America/Sao_Paulo",
        hour: "2-digit",
        minute: "2-digit",
        hourCycle: "h23",
    }).format(date);
    return `${formattedDate} às ${time}`;
}

function isPrepaid(addon: Addon | null): boolean {
    return Boolean(
        addon?.payment_provider === "mercadopago" || addon?.payment_provider === "payzu" &&
            addon.payzu_payment_method?.toUpperCase() === "PIX" &&
            !addon.payzu_recurrence_id
    );
}

function canRenewPlus(addon: Addon | null): boolean {
    return addon?.product_key === "ia_plus" && (isPrepaid(addon) || addon.renewal_kind === "card");
}

function addonProductName(productKey: string): string {
    if (productKey === "ia_plus") return "iMenu Plus";
    if (productKey === "qr_code_mesa") return "iMenu QR Code Mesa";

    return productKey
        .split("_")
        .filter(Boolean)
        .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
        .join(" ");
}

function addonStatus(addon: Addon | null, active: boolean): string {
    if (active && isPrepaid(addon)) {
        return `Ativo — acesso até ${formatDate(
            addon?.current_period_ends_at || null
        )}`;
    }
    if (addon?.status === "canceled" && active) {
        return `Cancelado — acesso até ${formatDate(
            addon.current_period_ends_at
        )}`;
    }
    if (active) return "Ativo";
    if (isPrepaid(addon) && addon?.current_period_ends_at) {
        return "Expirado";
    }
    if (addon?.status === "pending") return "Aguardando pagamento";
    if (addon?.status === "past_due") return "Pagamento pendente";
    if (addon?.status === "canceled") return "Cancelado";
    return "Inativo";
}

function planLabel(addon: Addon | null): string {
    if (!addon) return "—";
    if (addon.product_key === "qr_code_mesa") return "Grátis";

    if (isPrepaid(addon)) {
        return `Pix • ${formatMoney(addon.product_key === IA_PLUS.key ? IA_PLUS.priceCents : addon.price_cents)} por período`;
    }

    if (addon.billing_cycle === "monthly") {
        const method =
            addon.payment_provider === "asaas" ? " no cartão" : "";
        return `${formatMoney(addon.price_cents)}/mês${method}`;
    }

    return formatMoney(addon.price_cents);
}

function PaymentHistory({ inPlans, children }: {
    inPlans: boolean;
    children: ReactNode;
}) {
    return (
        <section className={inPlans ? "plans-payment-history" : "pt-5"}>
            <div className={`${inPlans ? "plans-payment-history-heading " : ""}flex items-center justify-between gap-3 font-semibold panel-weight-medium text-gray-900 panel-text-primary`}>
                <h4 className="text-sm panel-type-sm font-medium">Histórico de pagamentos</h4>
            </div>
            {children}
        </section>
    );
}

export default function QrCodeMesaSettingsSection({
    restaurantId,
    showHeader = true,
    presentation = "default",
    coupon,
}: {
    restaurantId: string;
    showHeader?: boolean;
    presentation?: "default" | "plans";
    coupon?: string;
}) {
    const [billing, setBilling] = useState<BillingPayload | null>(null);
    const [loading, setLoading] = useState(true);
    const normalizedCoupon = coupon?.trim().toUpperCase() || "";
    const supportCoupon = isSupportCoupon(normalizedCoupon);
    const verificationKey = restaurantId + ":" + normalizedCoupon;
    const [couponVerification, setCouponVerification] = useState<{ key: string; valid: boolean; failed?: boolean } | null>(null);

    useEffect(() => {
        if (!supportCoupon || !restaurantId) return;
        const controller = new AbortController();
        const params = new URLSearchParams({ restaurantId, coupon: normalizedCoupon });
        void qrTableAuthenticatedFetch("/api/ia-plus/coupon?" + params, { cache: "no-store", signal: controller.signal })
            .then(async response => {
                if (!response.ok) throw new Error("Coupon verification failed");
                return (await response.json()).valid === true;
            })
            .then(valid => { if (!controller.signal.aborted) setCouponVerification({ key: verificationKey, valid }); })
            .catch(() => { if (!controller.signal.aborted) setCouponVerification({ key: verificationKey, valid: false, failed: true }); });
        return () => controller.abort();
    }, [supportCoupon, restaurantId, normalizedCoupon, verificationKey]);
    const plusPageExposureRef = usePlusExposure("plus_page", presentation === "plans" && !loading);
    const [salesOpen, setSalesOpen] = useState(false);
    const [iaPlusOpen, setIaPlusOpen] = useState(false);
    const [renewalProduct, setRenewalProduct] = useState<"ia_plus">("ia_plus");
    const [renewalOpen, setRenewalOpen] = useState(false);
    const [reactivationOpen, setReactivationOpen] = useState(false);
    const [reactivating, setReactivating] = useState(false);
    const [cancelAddonId, setCancelAddonId] = useState<string | null>(null);
    const [canceling, setCanceling] = useState(false);
    const [toast, setToast] = useState<{
        message: string;
        type: "success" | "error" | "info";
    } | null>(null);

    const [downloadingReceipt, setDownloadingReceipt] = useState<string | null>(null);
    const downloadReceipt = async (payment: Payment) => {
        if (downloadingReceipt) return;
        setDownloadingReceipt(payment.id);
        try {
            const params = new URLSearchParams({ restaurantId, paymentId: payment.id });
            const response = await qrTableAuthenticatedFetch("/api/addons/receipt?" + params, { cache: "no-store" });
            if (!response.ok) {
                const payload = await response.json().catch(() => ({}));
                throw new Error(payload.error || "Não foi possível baixar o recibo.");
            }
            const url = URL.createObjectURL(await response.blob());
            const link = document.createElement("a");
            link.href = url;
            link.download = "recibo-imenu-plus-" + payment.id + ".pdf";
            document.body.appendChild(link);
            link.click();
            link.remove();
            window.setTimeout(() => URL.revokeObjectURL(url), 1000);
        } catch (error) {
            setToast({ message: error instanceof Error ? error.message : "Não foi possível baixar o recibo.", type: "error" });
        } finally {
            setDownloadingReceipt(null);
        }
    };

    const loadBilling = useCallback(async () => {
        setLoading(true);
        try {
            const response = await qrTableAuthenticatedFetch(
                `/api/addons/billing?restaurantId=${encodeURIComponent(
                    restaurantId
                )}`,
                { cache: "no-store" }
            );
            const payload = (await response.json()) as BillingPayload;
            if (!response.ok) {
                throw new Error(
                    payload.error || "Não foi possível carregar os pagamentos."
                );
            }
            setBilling(payload);
            const qrCodeMesa = payload.addons.find(
                (item) => item.addon.product_key === "qr_code_mesa"
            );
            void captureQrTableEvent("qr_code_mesa_settings_viewed", {
                restaurant_id: restaurantId,
                active: qrCodeMesa?.active === true,
            });
        } catch (error) {
            setToast({
                message:
                    error instanceof Error
                        ? error.message
                        : "Não foi possível carregar os pagamentos.",
                type: "error",
            });
        } finally {
            setLoading(false);
        }
    }, [restaurantId]);

    useEffect(() => {
        void loadBilling();

        const checkoutState = new URLSearchParams(window.location.search).get(
            "checkout"
        );
        if (checkoutState === "success") {
            setToast({
                message:
                    "Pagamento enviado. A ativação ocorre após a confirmação do Asaas.",
                type: "success",
            });
        }
    }, [loadBilling]);

    const openSales = () => {
        setSalesOpen(true);
        void captureQrTableEvent("qr_code_mesa_learn_more_viewed", {
            restaurant_id: restaurantId,
            source: "settings",
        });
    };

    const openRenewal = useCallback(() => {
        setRenewalProduct("ia_plus");
        if (billing?.addons.some(item => item.addon.product_key === "ia_plus" && item.addon.card_reactivation_available)) {
            setReactivationOpen(true);
        } else {
            setRenewalOpen(true);
        }
    }, [billing]);

    const closeSales = () => {
        setSalesOpen(false);
    };

    const cancelSubscription = async () => {
        if (!cancelAddonId) return;

        setCanceling(true);
        try {
            const response = await qrTableAuthenticatedFetch(
                "/api/addons/subscription",
                {
                    method: "DELETE",
                    body: JSON.stringify({
                        restaurantId,
                        addonId: cancelAddonId,
                    }),
                }
            );
            const payload = (await response.json()) as { error?: string };
            if (!response.ok) {
                throw new Error(
                    payload.error || "Não foi possível cancelar a renovação."
                );
            }

            setCancelAddonId(null);
            setToast({
                message: "Renovação cancelada.",
                type: "success",
            });
            void useSalesStore.getState().refreshPlus(restaurantId, true);
            await loadBilling();
        } catch (error) {
            setToast({
                message:
                    error instanceof Error
                        ? error.message
                        : "Não foi possível cancelar a renovação.",
                type: "error",
            });
        } finally {
            setCanceling(false);
        }
    };

    // QR Code Mesa is universally free; retain legacy records in the API, not in the subscriptions UI.
    const paidSubscriptions = billing?.addons.filter(item => item.addon.product_key !== "qr_code_mesa") ?? [];
    const qrBilling =
        billing?.addons.find(
            (item) => item.addon.product_key === "qr_code_mesa"
        ) || null;
    const addon = qrBilling?.addon || null;
    const active = true;
    const iaPlusActive = billing?.addons.some(item => item.addon.product_key === "ia_plus" && item.active) === true;
    const promoQr = normalizedCoupon === PROMO_QR_CODE;
    const supportIssuedAt = parseSupportCoupon(normalizedCoupon)?.issuedAt;
    const checkingCoupon = supportCoupon && couponVerification?.key !== verificationKey;
    const verifiedSupport = supportCoupon && couponVerification?.key === verificationKey && couponVerification.valid;
    const plusHistory = billing?.addons.find(item => item.addon.product_key === "ia_plus");
    const reactivationDate = getCardRenewalChargeDate(plusHistory?.addon.current_period_ends_at, "card") ?? saoPauloDateKey(new Date());
    const reactivateSubscription = async () => {
        if (!plusHistory || reactivating) return;
        setReactivating(true);
        try {
            const response = await qrTableAuthenticatedFetch("/api/addons/subscription", {
                method: "PATCH",
                body: JSON.stringify({ restaurantId, addonId: plusHistory.addon.id, expectedChargeDate: reactivationDate }),
            });
            const payload = await response.json() as { error?: string; cardUnavailable?: boolean; nextDueDate?: string; active?: boolean };
            if (!response.ok || !payload.nextDueDate) {
                if (payload.cardUnavailable) {
                    setReactivationOpen(false);
                    setRenewalOpen(true);
                }
                throw new Error(payload.error || "Não foi possível reativar a assinatura.");
            }
            setReactivationOpen(false);
            setToast({ message: payload.nextDueDate > saoPauloDateKey(new Date())
                ? `Assinatura reativada. Próxima cobrança em ${formatRenewalChargeDate(payload.nextDueDate)}.`
                : "Assinatura reativada. Aguardando confirmação da cobrança.", type: "success" });
            void useSalesStore.getState().refreshPlus(restaurantId, true);
            await loadBilling();
        } catch (error) {
            setToast({ message: error instanceof Error ? error.message : "Não foi possível reativar a assinatura.", type: "error" });
        } finally {
            setReactivating(false);
        }
    };

    useEffect(() => {
        if (presentation !== "plans" || loading || !billing) return;
        const url = new URL(window.location.href);
        if (url.searchParams.get("checkout") !== "renew") return;
        url.searchParams.delete("checkout");
        window.history.replaceState(window.history.state, "", url);
        if (canRenewPlus(plusHistory?.addon || null)) openRenewal();
    }, [presentation, loading, billing, plusHistory, openRenewal]);
    const eligiblePromo = ((promoQr && isPromoQrDate()) || verifiedSupport) && !loading && billing !== null &&
        !plusHistory?.active && !plusHistory?.payments.some(p => p.amount_cents === getCouponPriceCents(normalizedCoupon) && (supportIssuedAt === undefined || Date.parse(p.paid_at || p.created_at) >= supportIssuedAt) && ["APPROVED", "COMPLETED", "CONFIRMED", "RECEIVED", "RECEIVED_IN_CASH"].includes(p.status.toUpperCase()));
    const appliedCoupon = eligiblePromo ? normalizedCoupon : undefined;
    useEffect(() => {
        if (presentation !== "plans" || loading || checkingCoupon || !billing) return;
        const url = new URL(window.location.href);
        if (url.searchParams.get("plus") !== "1") return;
        url.searchParams.delete("plus");
        window.history.replaceState(window.history.state, "", url);
        setIaPlusOpen(true);
    }, [presentation, loading, checkingCoupon, billing]);
    const cancelBilling =
        billing?.addons.find((item) => item.addon.id === cancelAddonId) || null;
    const cancelAddon = cancelBilling?.addon || null;
    const BillingContainer = presentation === "plans" ? "section" : Card;
    const productCards = loading || checkingCoupon ? (
        <div className="flex justify-center py-10">
            <Loader />
        </div>
    ) : (
        <MenuProductCards
            presentation={presentation}
            qrSelected={active}
            qrActive={active}
            qrIncluded={iaPlusActive}
            onLearnMore={openSales}
            extraCard={<IaPlusProductCard presentation={presentation} active={iaPlusActive} coupon={appliedCoupon} onLearnMore={() => setIaPlusOpen(true)} />}
        />
    );

    return (
        <>
            {toast && (
                <Toast
                    eventKey={toast}
                    message={toast.message}
                    type={toast.type}
                    onClose={() => setToast(null)}
                />
            )}

            {promoQr && !loading && (
                <div role="status" className={`${presentation === "plans" ? "" : "mb-5 "}rounded-xl panel-radius-card border panel-control-border border-brand/20 bg-brand/5 px-4 py-3 text-sm panel-type-sm text-gray-700`}>
                    {eligiblePromo ? (
                        <><strong className="text-brand panel-accent">PROMOQR aplicado!</strong> Primeiro mês do iMenu Plus por <strong>{PROMO_QR_PRICE_LABEL}</strong> (50% de desconto), via cartão ou Pix. Válido até 27/11/2026.</>
                    ) : (
                        <>O cupom PROMOQR é válido até 27/11/2026</>
                    )}
                </div>
            )}
            {supportCoupon && !loading && couponVerification?.key === verificationKey && (
                <div role="status" className={`${presentation === "plans" ? "" : "mb-5 "}rounded-xl panel-radius-card border panel-control-border border-brand/20 bg-brand/5 px-4 py-3 text-sm panel-type-sm text-gray-700`}>
                    {eligiblePromo ? <><strong className="text-brand panel-accent">Cupom aplicado!</strong> Primeiro mês do iMenu Plus por <strong>{getCouponPriceLabel(appliedCoupon)}</strong> ({getCouponDiscount(appliedCoupon)}% de desconto), via cartão ou Pix.</> : couponVerification.failed || !billing ? "Não foi possível verificar o cupom. Recarregue a página." : !verifiedSupport ? "Este cupom não está disponível para seu restaurante." : plusHistory?.active ? "O cupom pode ser usado após o vencimento do iMenu Plus." : "Este cupom já foi utilizado."}
                </div>
            )}
            <QrCodeMesaSalesModal
                open={salesOpen}
                onClose={closeSales}
                restaurantId={restaurantId}
                source="settings"
                onPaid={async () => {
                    closeSales();
                    setToast({
                        message: "QR Code Mesa ativado gratuitamente!",
                        type: "success",
                    });
                    await loadBilling();
                }}
                active={active}
            />

            <QrCodeMesaCheckoutModal
                productKey={renewalProduct}
                open={renewalOpen}
                onClose={() => setRenewalOpen(false)}
                restaurantId={restaurantId}
                source="settings"
                renewal
                renewalPaymentMethod={plusHistory?.addon.renewal_kind === "card" ? "credit_card" : "pix"}
                currentPeriodEndsAt={plusHistory?.active && canRenewPlus(plusHistory.addon) ? plusHistory.addon.current_period_ends_at : null}
                onScheduled={async (chargeDate) => {
                    setRenewalOpen(false);
                    setToast({ message: `Renovação agendada para ${formatRenewalChargeDate(chargeDate)}.`, type: "success" });
                    void useSalesStore.getState().refreshPlus(restaurantId, true);
                    await loadBilling();
                }}
                onPaid={async () => {
                    setRenewalOpen(false);
                    setToast({
                        message: "Pagamento confirmado. Renovação concluída!",
                        type: "success",
                    });
                    await loadBilling();
                }}
            />

            <IaPlusSalesModal active={iaPlusActive} open={iaPlusOpen} onClose={() => setIaPlusOpen(false)} restaurantId={restaurantId} coupon={appliedCoupon} onPaid={async () => { setIaPlusOpen(false); await loadBilling(); }} />

            <ConfirmModal
                open={reactivationOpen}
                onClose={() => { if (!reactivating) setReactivationOpen(false); }}
                onConfirm={() => void reactivateSubscription()}
                onCancel={() => { setReactivationOpen(false); setRenewalOpen(true); }}
                title="Reativar assinatura?"
                icon={LucideCreditCard}
                description={`O cartão cadastrado será usado para a cobrança mensal de ${formatMoney(plusHistory?.addon.price_cents ?? IA_PLUS.priceCents)}. Sua próxima cobrança será em ${formatRenewalChargeDate(reactivationDate)}.`}
                cancelLabel="Alterar pagamento"
                confirmLabel="Reativar assinatura"
                isLoading={reactivating}
                variant="primary"
            />

            <ConfirmModal
                open={Boolean(cancelAddonId)}
                onClose={() => setCancelAddonId(null)}
                onConfirm={() => void cancelSubscription()}
                title={
                    cancelAddon
                        ? `Cancelar renovação do ${addonProductName(cancelAddon.product_key)}?`
                        : "Cancelar renovação?"
                }
                description={
                    cancelAddon?.current_period_ends_at
                        ? "A renovação automática será cancelada. Seu acesso continua até o fim do período já pago e o histórico de pagamentos será mantido."
                        : "A renovação automática será cancelada e o histórico de pagamentos será mantido."
                }
                cancelLabel="Manter renovação"
                confirmLabel="Cancelar renovação"
                isLoading={canceling}
                variant="danger"
            />

            {showHeader ? (
                <Card className="border panel-control-border border-gray-200 panel-border-standard">
                    <div className="mb-6">
                        <h2 className="text-xl panel-type-xl font-medium text-gray-900 panel-text-primary">
                            Sistemas iMenu
                        </h2>
                        <p className="mt-1 text-sm panel-type-sm text-gray-500 panel-text-secondary">
                            Gerencie os produtos disponíveis na sua conta.
                        </p>
                    </div>
                    {productCards}
                </Card>
            ) : (
                presentation === "plans" ? (
                    <section ref={plusPageExposureRef} className="plans-catalog">
                        {productCards}
                    </section>
                ) : productCards
            )}

            {paidSubscriptions.length > 0 && (
                <BillingContainer id={presentation === "plans" ? "suas-assinaturas" : undefined} className={presentation === "plans" ? "plans-subscriptions" : "border panel-control-border border-gray-200 panel-border-standard shadow-sm panel-surface-shadow"}>
                    <div className={presentation === "plans" ? "plans-section-heading" : "border-b border-gray-100 panel-border-standard pb-5"}>
                        <div>
                            <h2 className="text-xl panel-type-xl font-medium text-gray-900 panel-text-primary">
                                {presentation === "plans" ? "Sua assinatura" : "Assinaturas e pagamentos"}
                            </h2>
                            {presentation !== "plans" && (
                                <p className="mt-1 text-sm panel-type-sm text-gray-500 panel-text-secondary">
                                    Acompanhe o acesso, as renovações e os pagamentos dos seus planos.
                                </p>
                            )}
                        </div>
                    </div>

                    <div className={presentation === "plans" ? "plans-subscription-list" : "divide-y divide-gray-100"}>
                        {paidSubscriptions.map((item) => {
                            const itemAddon = item.addon;
                            const itemActive = item.active;
                            const isQrCodeMesa =
                                itemAddon.product_key === "qr_code_mesa";
                            const itemCanRenew = canRenewPlus(itemAddon);
                            const canceledCardRenewal = itemActive && itemAddon.renewal_kind === "card";
                            const itemCanCancel =
                                !isQrCodeMesa && itemActive &&
                                itemAddon.status !== "canceled" &&
                                itemAddon.payment_provider === "asaas";

                            return (
                                <section
                                    key={itemAddon.id}
                                    className={presentation === "plans" ? "plans-subscription-card" : "py-5 first:pt-5 last:pb-0"}
                                >
                                    <div className={presentation === "plans" ? "plans-subscription-head" : "flex flex-col justify-between gap-3 sm:flex-row sm:items-start"}>
                                        <div className={presentation === "plans" ? "plans-subscription-identity" : undefined}>
                                            {presentation === "plans" && (
                                                <span className="plans-subscription-icon" aria-hidden="true">
                                                    <PanelIcon icon={isQrCodeMesa ? LucideQrCode : itemAddon.product_key === "ia_plus" ? LucideCrown : LucideCreditCard} />
                                                </span>
                                            )}
                                            <div>
                                                <div className={`flex flex-wrap items-center gap-2 ${presentation === "plans" && canceledCardRenewal ? "max-sm:flex-col max-sm:items-start max-sm:gap-1" : ""}`}>
                                                    <h3 className="font-semibold panel-weight-medium text-gray-900 panel-text-primary">
                                                        {addonProductName(itemAddon.product_key)}
                                                    </h3>
                                                    {presentation === "plans" && (
                                                        <Badge variant={canceledCardRenewal ? "warning" : isQrCodeMesa || itemActive ? "success" : "neutral"}>
                                                            {canceledCardRenewal ? "Renovação cancelada" : isQrCodeMesa ? "Gratuito" : itemActive ? "Ativo" : addonStatus(itemAddon, false)}
                                                        </Badge>
                                                    )}
                                                </div>
                                                {presentation !== "plans" && (
                                                    <p className="mt-1 text-sm panel-type-sm text-gray-500 panel-text-secondary">{planLabel(itemAddon)}</p>
                                                )}
                                            </div>
                                        </div>
                                        <div className="flex flex-wrap items-center gap-2">
                                            {presentation !== "plans" && (
                                                <Badge variant={itemActive ? "success" : "neutral"}>
                                                    {isQrCodeMesa ? "Gratuito" : addonStatus(itemAddon, itemActive)}
                                                </Badge>
                                            )}
                                            {itemCanRenew && (
                                                <Button
                                                    type="button"
                                                    variant="primary"
                                                    onClick={openRenewal}
                                                >
                                                    Renovar
                                                </Button>
                                            )}
                                            {itemCanCancel && (
                                                <Button
                                                    type="button"
                                                    variant="secondary"
                                                    onClick={() =>
                                                        setCancelAddonId(
                                                            itemAddon.id
                                                        )
                                                    }
                                                >
                                                    Cancelar renovação
                                                </Button>
                                            )}
                                        </div>
                                    </div>

                                    <div className={`grid gap-4 border-b border-gray-100 panel-border-standard py-5 sm:grid-cols-2 ${presentation === "plans" ? "plans-subscription-meta" : ""}`}>
                                        <div className="flex items-center gap-3 rounded-xl panel-radius-card bg-gray-50 panel-bg-canvas p-4">
                                            <PanelIcon
                                                icon={isPrepaid(itemAddon) ? faPix : LucideCreditCard}
                                                className="text-brand panel-accent"
                                            />
                                            <div>
                                                <p className="text-xs panel-type-xs text-gray-500 panel-text-secondary">
                                                    {itemCanRenew ? "Valor da renovação" : presentation === "plans" ? "Valor do plano" : "Plano"}
                                                </p>
                                                <p className="font-semibold panel-weight-medium text-gray-900 panel-text-primary">
                                                    {planLabel(itemAddon)}
                                                </p>
                                            </div>
                                        </div>
                                        <div className="flex items-center gap-3 rounded-xl panel-radius-card bg-gray-50 panel-bg-canvas p-4">
                                            <PanelIcon
                                                icon={LucideCalendarDays}
                                                className="text-brand panel-accent"
                                            />
                                            <div>
                                                <p className="text-xs panel-type-xs text-gray-500 panel-text-secondary">
                                                    Acesso atual até
                                                </p>
                                                <p className="font-semibold panel-weight-medium text-gray-900 panel-text-primary">
                                                    {isQrCodeMesa ? "Sem vencimento" : formatDate(itemAddon.current_period_ends_at, true)}
                                                </p>
                                            </div>
                                        </div>
                                    </div>

                                    <PaymentHistory inPlans={presentation === "plans"}>
                                        {item.payments.length ? (
                                            <div className="mt-4 overflow-x-auto rounded-xl panel-radius-card border panel-control-border border-gray-200 panel-border-standard">
                                                <table className="w-full min-w-[620px] text-left text-sm panel-type-sm">
                                                    <thead className="border-b border-gray-200 panel-border-standard bg-gray-50 panel-bg-canvas text-xs panel-type-xs text-gray-500 panel-text-secondary">
                                                        <tr>
                                                            <th className="px-4 py-3 font-semibold panel-weight-medium">
                                                                Data
                                                            </th>
                                                            <th className="px-4 py-3 font-semibold panel-weight-medium">
                                                                Situação
                                                            </th>
                                                            <th className="px-4 py-3 text-right font-semibold panel-weight-medium">
                                                                Valor
                                                            </th>
                                                            <th className="px-4 py-3 text-right font-semibold panel-weight-medium">
                                                                {presentation === "plans" && itemAddon.product_key === IA_PLUS.key ? "Documentos" : "Cobrança"}
                                                            </th>
                                                        </tr>
                                                    </thead>
                                                    <tbody className="divide-y divide-gray-100">
                                                        {item.payments.map(
                                                            (payment) => (
                                                                <tr key={payment.id}>
                                                                    <td className="px-4 py-3 text-gray-700">
                                                                        {formatDate(
                                                                            payment.paid_at ||
                                                                                payment.due_date ||
                                                                                payment.created_at
                                                                        )}
                                                                    </td>
                                                                    <td className="px-4 py-3 text-gray-700">
                                                                        <PaymentStatusBadge status={payment.status} />
                                                                    </td>
                                                                    <td className="px-4 py-3 text-right font-medium text-gray-900 panel-text-primary">
                                                                        {formatMoney(
                                                                            payment.amount_cents
                                                                        )}
                                                                    </td>
                                                                    <td className="px-4 py-3 text-right">
                                                                        <div className="flex flex-wrap items-center justify-end gap-x-3 gap-y-2">
                                                                        {payment.invoice_url ? (
                                                                            <a
                                                                                href={payment.invoice_url}
                                                                                target="_blank"
                                                                                rel="noreferrer"
                                                                                className="inline-flex items-center gap-2 font-semibold panel-weight-medium text-brand panel-accent hover:underline"
                                                                            >
                                                                                Ver
                                                                                <PanelIcon
                                                                                    icon={LucideExternalLink}
                                                                                    className="text-xs panel-type-xs"
                                                                                />
                                                                            </a>
                                                                        ) : null}
                                                                        {presentation === "plans" && canDownloadPlusReceipt(itemAddon.product_key, payment) ? (
                                                                            <button
                                                                                type="button"
                                                                                disabled={downloadingReceipt !== null}
                                                                                aria-busy={downloadingReceipt === payment.id}
                                                                                onClick={() => void downloadReceipt(payment)}
                                                                                className="inline-flex cursor-pointer items-center gap-1.5 whitespace-nowrap text-xs panel-type-xs font-medium panel-weight-medium leading-4 text-brand panel-accent no-underline hover:no-underline hover:opacity-80 disabled:opacity-50 disabled:cursor-not-allowed"
                                                                            >
                                                                                <PanelIcon icon={downloadingReceipt === payment.id ? LucideLoaderCircle : LucideDownload} spin={downloadingReceipt === payment.id} className="block shrink-0" style={{ fontSize: 14, verticalAlign: "middle" }} />
                                                                                Baixar recibo
                                                                            </button>
                                                                        ) : !payment.invoice_url ? <span className="text-gray-400">—</span> : null}
                                                                        </div>
                                                                    </td>
                                                                </tr>
                                                            )
                                                        )}
                                                    </tbody>
                                                </table>
                                            </div>
                                        ) : (
                                            <p className="mt-3 text-sm panel-type-sm text-gray-500 panel-text-secondary">
                                                Nenhuma cobrança registrada ainda.
                                            </p>
                                        )}
                                    </PaymentHistory>

                                </section>
                            );
                        })}
                    </div>
                </BillingContainer>
            )}
            {presentation === "plans" && !loading && billing && !paidSubscriptions.length && (
                <section id="suas-assinaturas" className="plans-subscriptions">
                    <div className="plans-section-heading">
                        <div>
                            <h2>Sua assinatura</h2>
                        </div>
                    </div>
                    <div className="plans-subscription-card plans-subscription-empty">
                        <span className="plans-subscription-icon" aria-hidden="true">
                            <PanelIcon icon={LucideCreditCard} />
                        </span>
                        <div>
                            <p className="font-semibold panel-weight-medium text-gray-900 panel-text-primary">Nenhum plano adicional contratado.</p>
                            <p className="mt-1 text-sm panel-type-sm text-gray-500 panel-text-secondary">Ao adicionar um plano, você poderá gerenciar sua assinatura e os pagamentos aqui.</p>
                        </div>
                    </div>
                </section>
            )}
        </>
    );
}
