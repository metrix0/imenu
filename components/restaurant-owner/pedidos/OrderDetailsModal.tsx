"use client";

import TextButton from "@/components/ui/TextButton";
import { staffAuthorization, staffRead, type StaffPanel } from "@/lib/auth/staffAccessClient";
import { cardAtDeliveryLabel, isCardAtDeliveryMethod } from "@/lib/payments/deliveryMethods";
import { useState, useEffect, useLayoutEffect, useRef } from "react";
import { usePanelModalCache } from "@/components/restaurant-owner/PanelModalProvider";
import { supabase } from "@/lib/database/supabaseClient";
import { PanelIcon } from "@/components/ui/PanelIcon";

import Modal, { useModalExitSnapshot } from "@/components/ui/Modal";
import ConfirmModal from "@/components/ui/ConfirmModal";
import Button from "@/components/ui/Button";
import OrderWhatsAppBadge from "./OrderWhatsAppBadge";
import CustomerDetailsModal from "@/components/restaurant-owner/clientes/CustomerDetailsModal";
import { OrderWhatsAppConversationModal } from "@/components/restaurant-owner/clientes/WhatsAppInbox";
import { useCreationStore, useRestaurantPlus } from "@/lib/stores/restaurant-owner/creationStore";
import ListLoader from "@/components/ui/ListLoader";
import PromotionSummary from "@/components/costumer/PromotionSummary";
import type { AppliedPromotion } from "@/lib/promotions/automatic";
import { Order } from "./OrdersTable"; 
import { withCashChangeAmount } from "./cashChange";
import OrderBadge from "./OrderBadge";
import { RewardItemName } from "@/components/common/RewardBadge";
import { Ban as LucideBan, Check as LucideCheck, Bike as LucideBike, Clock as LucideClock, User as LucideUser, Phone as LucidePhone, Armchair as LucideArmchair, Store as LucideStore, ShoppingBag as LucideShoppingBag, MapPin as LucideMapPin, CalendarDays as LucideCalendarDays, Pencil as LucidePencil, Trash2 as LucideTrash2 } from "lucide-react";

interface OrderDetailsModalProps {
    fiscalSection?: React.ReactNode;
    mobilePrintAction?: React.ReactNode;
    isOpen: boolean;
    onClose: () => void;
    order?: Order | null;
    orderSummary?: Pick<Order, "id" | "display_id" | "created_at" | "status"> & Partial<Order>;
    onBackToProfile?: () => void;
    onOrderUpdate?: () => void;
    onCourierError?: (message: string) => void;
    onEditOrder?: (order: Order) => void;
    onDeleteOrder?: (order: Order) => void;
    showStatusActions?: boolean;
    staffToken?: string;
    staffPanel?: StaffPanel;
}

type OrderDetail = Omit<Order, "status"> & {
    status: Order["status"] | "paid";
    applied_promotion?: AppliedPromotion | null;
    subtotal_cents: number;
    delivery_cents: number;
    coupon_discount_cents: number | null;
    service_fee_cents?: number | null;
    service_fee_percentage?: number | null;
    coupon_code: string | null;
    customer_phone: string | null;
    customer_address: string | null;
    payment_ref: string | null;
    delivery_eta: string | null;
    scheduled_for: string | null;
    is_delivery?: string | null;
    table_id?: string | null;
    table_name_snapshot?: string | null;
    order_items: Array<{
        pizza?: import("@/lib/types/types").PizzaSelection | null;
        id: string;
        quantity: number;
        price_cents: number;
        name: string;
        observation: string | null;
        order_item_subitems: Array<{
            id: string;
            name: string;
            price_cents: number;
            quantity: number;
        }>;
    }>;
};

export default function OrderDetailsModal({ isOpen, onClose, order: fullOrder, orderSummary, onBackToProfile, onOrderUpdate, onEditOrder, onDeleteOrder, onCourierError, showStatusActions = false, fiscalSection, mobilePrintAction, staffToken, staffPanel }: OrderDetailsModalProps) {
    const order = fullOrder ?? orderSummary ?? null;
    const restaurantId = useCreationStore(state => state.restaurantId);
    const conversationPlus = useRestaurantPlus(restaurantId);
    const [profileSelection, setProfileSelection] = useState<{ name: string | null; phone: string | null } | null>(null);
    const retainedProfile = useModalExitSnapshot(Boolean(isOpen && profileSelection), isOpen ? profileSelection : null);
    const [conversationOpenFor, setConversationOpenFor] = useState<string | null>(null);
    const orderId = order?.id;
    const conversationOpen = Boolean(isOpen && restaurantId && orderId && conversationOpenFor === orderId);
    const retainedConversationId = useModalExitSnapshot(conversationOpen, conversationOpen ? orderId : null);
    const canOpenConversation = Boolean(!staffToken && restaurantId && orderId && conversationPlus === true);
    const cache = usePanelModalCache(staffToken ? null : restaurantId);
    const [isLoading, setIsLoading] = useState(true);
    const [isRefreshing, setIsRefreshing] = useState(true);
    const [isUpdating, setIsUpdating] = useState(false);
    const [loadedDetails, setDetails] = useState<OrderDetail | null>(() => orderId ? cache?.read<OrderDetail>("order", orderId) ?? null : null);
    const details = loadedDetails?.id === orderId ? loadedDetails : null;
    const [showRefundConfirmation, setShowRefundConfirmation] = useState(false);
    const isTableOrder = details?.is_delivery === "mesa" || order?.is_delivery === "mesa";
    const isPickup = isTableOrder || details?.is_delivery === "retirada" || order?.is_delivery === "retirada";
    const isCounterOrder = details?.is_delivery === "balcao" || order?.is_delivery === "balcao";
    const isReadyOnSite = isPickup || isCounterOrder;
    const isPaidOnlinePix = details?.status === "paid" && details?.payment_method === "pix";
    const isPixRefundExpired =
        isPaidOnlinePix &&
        !!details?.created_at &&
        Date.now() - new Date(details.created_at).getTime() > 60 * 60 * 1000;

    const isAccepted = details?.status === "preparing" || details?.status === "delivering";
    const orderAction = isAccepted ? "Cancelar" : "Rejeitar";
    const orderActionLabel = orderAction + " pedido";
    const isPixPostAcceptance = details?.payment_method === "pix" && isAccepted;
    const isPixOrderActionBlocked = isPixRefundExpired || isPixPostAcceptance;

    const fmtMoney = (cents: number) => (cents / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
    const fmtDate = (dateStr: string) => new Date(dateStr).toLocaleString("pt-BR");
    const storedCouponDiscountCents = Number(details?.coupon_discount_cents) || 0;
    const serviceFee = Number(details?.service_fee_cents) || 0;
    const derivedCouponDiscountCents = details
        ? Math.max(
            (Number(details.subtotal_cents) || 0) +
            (Number(details.delivery_cents) || 0) + serviceFee -
            (Number(details.total_cents) || 0),
            0
        )
        : 0;
    const couponDiscountCents = Math.max(0, (storedCouponDiscountCents > 0
        ? storedCouponDiscountCents
        : derivedCouponDiscountCents) - (details?.applied_promotion?.discount_cents || 0));

    const formatEtaRange = (iso: string | null | undefined) => {
        if (!iso) return null;
        const center = new Date(iso);
        if (Number.isNaN(center.getTime())) return null;

        const start = new Date(center.getTime() - 10 * 60_000);
        const end = new Date(center.getTime() + 10 * 60_000);
        const formatTime = (date: Date) =>
            date.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });

        return `${formatTime(start)} - ${formatTime(end)}`;
    };

    const formatScheduledRelativeTime = (date: Date) => {
        const diffMinutes = (date.getTime() - Date.now()) / 60000;
        if (Math.abs(diffMinutes) < 1) return "agora";

        const future = diffMinutes > 0;
        const absoluteMinutes = future
            ? Math.ceil(diffMinutes)
            : Math.floor(Math.abs(diffMinutes));
        const prefix = future ? "em" : "há";

        if (absoluteMinutes < 60) return `${prefix} ${absoluteMinutes} min`;

        const hours = Math.floor(absoluteMinutes / 60);
        const minutes = absoluteMinutes % 60;

        if (absoluteMinutes > 600 || minutes === 0) {
            return `${prefix} ${hours} h`;
        }

        return `${prefix} ${hours} h ${minutes} min`;
    };

    const scheduledDate = details?.scheduled_for ? new Date(details.scheduled_for) : null;
    const isScheduled = !isTableOrder && Boolean(scheduledDate && !Number.isNaN(scheduledDate.getTime()));
    const scheduledLabel = isScheduled && scheduledDate
        ? `${scheduledDate.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })} (${formatScheduledRelativeTime(scheduledDate)})`
        : null;
    const etaRange = !isScheduled && !isCounterOrder ? formatEtaRange(details?.delivery_eta) : null;

    const wasOpenRef = useRef(isOpen);
    // Keep the fiscal content in place throughout Modal's exit transition.
    const lastFiscalSection = useRef(fiscalSection);
    if (isOpen) lastFiscalSection.current = fiscalSection;
    const displayedFiscalSection = isOpen ? fiscalSection : lastFiscalSection.current;

    useLayoutEffect(() => {
        const wasOpen = wasOpenRef.current;
        wasOpenRef.current = isOpen;

        if (isOpen && orderId) {
            const controller = new AbortController();
            const cached = cache?.read<OrderDetail>("order", orderId) ?? null;
            setDetails(cached);
            setIsLoading(!cached);
            setIsRefreshing(true);
            void fetchDetails(orderId, controller.signal);
            return () => controller.abort();
        }

        setShowRefundConfirmation(false);

        if (!wasOpen) {
            setDetails(null);
            return;
        }

        const closeTimer = window.setTimeout(() => {
            setDetails(null);
        }, 500);

        return () => window.clearTimeout(closeTimer);
    }, [isOpen, orderId, staffToken, staffPanel, cache]);

    useEffect(() => {
        if (!isOpen) {
            setConversationOpenFor(null);
            setProfileSelection(null);
        }
    }, [isOpen]);

    const fetchDetails = async (id: string, signal: AbortSignal) => {
        try {
            // Leitura permitida via Client (SELECT)
            const { data, error } = staffToken && staffPanel
                ? await staffRead(staffToken, staffPanel, "order", { id })
                : await supabase
                .from("orders")
                .select(`
    *,
    order_items (
      pizza,
      id,
      quantity,
      price_cents,
      name,
      observation,
      order_item_subitems (
        id,
        name,
        price_cents,
        quantity
      )
    )
  `)
                .eq("id", id)
                .abortSignal(signal)
                .single();

            if (error) throw error;
            if (signal.aborted) return;
            cache?.write("order", id, data);
            setDetails(data as OrderDetail);
            setIsRefreshing(false);
        } catch (err) {
            if (signal.aborted) return;
            cache?.remove("order", id);
            setDetails(null);
            console.error("Erro ao carregar detalhes:", err);
        } finally {
            if (!signal.aborted) setIsLoading(false);
        }
    };

    // AÇÃO: Mudar Status via API
    const handleStatusUpdate = async (newStatus: string) => {
        if (!details || isRefreshing) return;
        setIsUpdating(true);
        try {
            const authorization = await staffAuthorization(staffToken);
            const response = await fetch(`/api/orders/${details.id}/status-order`, {
                method: "PATCH",
                headers: { "Content-Type": "application/json", Authorization: authorization },
                body: JSON.stringify({ status: newStatus }),
            });

            if (!response.ok) {
                const payload = await response.json().catch(() => null);
                throw new Error(payload?.error || "Falha ao atualizar");
            }

            const result = await response.json();
            if (result.courierError) onCourierError?.(result.courierError);
            // Atualiza localmente para feedback instantâneo
            cache?.invalidateOrders();
            setDetails(prev => prev ? {
                ...prev,
                status: newStatus as Order["status"],
                pix_auto_refund_status: result.pixAutoRefundStatus ?? prev.pix_auto_refund_status,
            } : null);
            
            // Notifica o pai para recarregar a lista
            if (onOrderUpdate) onOrderUpdate();

        } catch (err) {
            alert(err instanceof Error ? err.message : "Erro ao atualizar pedido. Tente novamente.");
            console.error(err);
        } finally {
            setIsUpdating(false);
        }
    };

    const status = details?.status ?? order?.status;
    const pendingLabels: Partial<Record<Order["status"], string>> = {
        pending_online_payment: "À Pagar",
        pending_physical_payment: isReadyOnSite ? undefined : "Pendente (Pgt. Entrega)",
        paid: "Pendente (Pago)",
    };
    const paymentLabels: Record<string, string> = {
        dinheiro: "Dinheiro",
        "pix-entrega": "Pix Entrega",
        cartao: "Cartão (Online)",
        pix: "Pix (Online)",
        "trazer-maquininha": "Maquininha",
        retirada: "Retirada",
        balcao: "Balcão",
    };
    const method = details?.payment_method ?? order?.payment_method;
    const cardLabel = isCardAtDeliveryMethod(method)
        ? cardAtDeliveryLabel(method, isCounterOrder ? "balcao" : isPickup ? "retirada" : null)
        : null;
    const payment = isCounterOrder ? "balcao" : isPickup ? "retirada" : method;
    const isAutomaticallyRefunded = status === "canceled" && method === "pix" &&
        (details?.pix_auto_refund_status ?? order?.pix_auto_refund_status) === "confirmed";

    const canCancelOrReject = showStatusActions && !isUpdating && !isRefreshing && details && (
        details.status === "pending_online_payment" ||
        details.status === "pending_physical_payment" ||
        isPaidOnlinePix ||
        isAccepted
    );

    const renderActions = () => {
        if (!showStatusActions || !details || isUpdating || isRefreshing) return null;

        if (
            details.status === "pending_online_payment" ||
            details.status === "pending_physical_payment" ||
            isPaidOnlinePix
        ) {
            return (
                <Button variant="primary" onClick={() => handleStatusUpdate("preparing")} leftIcon={<PanelIcon icon={LucideCheck} />}>
                     Aceitar Pedido
                </Button>
            );
        }

        switch (details.status) {
            case "preparing":
                return isReadyOnSite ? (
                    <Button variant="primary" className="bg-green-600 hover:bg-green-700 border-green-600" onClick={() => handleStatusUpdate("delivering")} leftIcon={<PanelIcon icon={LucideCheck} />}>
                         Pronto
                    </Button>
                ) : (
                    <Button variant="primary" onClick={() => handleStatusUpdate("delivering")} leftIcon={<PanelIcon icon={LucideBike} />}>
                         Saiu para Entrega
                    </Button>
                );
            case "delivering":
                return (
                    <Button variant="primary" className="bg-green-600 hover:bg-green-700 border-green-600" onClick={() => handleStatusUpdate("done")} leftIcon={<PanelIcon icon={LucideCheck} />}>
                         {isCounterOrder ? "Concluir Pedido" : isPickup ? "Entregue" : "Concluir Pedido"}
                    </Button>
                );
            default:
                return null;
        }
    };

    return (
        <>
            <Modal height={760} open={isOpen && !retainedConversationId && !retainedProfile} onClose={onClose} bodyClassName="flex flex-col !overflow-hidden">
                <div className="w-full max-w-2xl min-h-0 bg-white rounded-lg panel-radius-card flex flex-col">
                    {/* Header */}
                    <div className="shrink-0 p-4 sm:p-5 border-b border-gray-100 panel-border-standard flex justify-between items-start gap-3">
                        <div className="max-md:min-w-0 max-md:flex-1">
                            <div className="flex min-w-0 flex-wrap items-center gap-2 sm:gap-3 mb-1 max-md:pr-11 max-md:gap-y-1 max-md:mb-2">
                                <h2 className="text-xl panel-type-xl 2xl:text-2xl font-bold panel-weight-medium text-gray-900 panel-text-primary pr-0!">
                                    Pedido #{order?.display_id}
                                </h2>
                                {isAutomaticallyRefunded ? (
                                    <OrderBadge kind="refunded">Reembolsado Automaticamente</OrderBadge>
                                ) : status && <OrderBadge status={status} readyOnSite={isReadyOnSite}>{pendingLabels[status]}</OrderBadge>}
                                {order && (isTableOrder ? (
                                    <OrderBadge kind="table">
                                        {details?.table_name_snapshot || order.table_name_snapshot || "Mesa"}
                                    </OrderBadge>
                                ) : method === "ifood" ? <OrderBadge kind="ifood" /> : payment && <OrderBadge kind="payment">{(isReadyOnSite ? null : cardLabel) || paymentLabels[payment] || payment}</OrderBadge>)}
                                {isReadyOnSite && !isTableOrder && cardLabel && <OrderBadge kind="payment">{cardLabel}</OrderBadge>}
                                {(details?.whatsapp_chat_id || order?.whatsapp_chat_id) && <OrderWhatsAppBadge sourceBadge onClick={canOpenConversation ? () => setConversationOpenFor(orderId!) : undefined} />}
                            </div>
                            <p className="text-xs panel-type-xs text-gray-500 panel-text-secondary flex items-center gap-1 2xl:text-base">
                                <PanelIcon icon={LucideClock} /> Realizado em {order && fmtDate(order.created_at)}
                            </p>
                        </div>
                    </div>

                    {/* Body */}
                    <div className="min-h-0 p-4 sm:p-6 overflow-y-auto flex-1">
                        {isLoading || !details ? (
                            <div className="space-y-4">
                                <ListLoader lines={2} />
                                <div className="h-8" />
                                <ListLoader lines={4} />
                            </div>
                        ) : (
                            <div className="space-y-8 panel-section-spacing">
                                {/* Cliente */}
                                <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                                    <div className="min-w-0 space-y-2">
                                        <div className="text-base panel-type-base 2xl:text-lg font-medium text-gray-900 panel-text-primary">
                                            {!staffToken && restaurantId ? (
                                                <TextButton unstyled type="button" aria-label={`Abrir perfil de ${details.customer_name || "Cliente"}`}
                                                    className="flex min-w-0 cursor-pointer items-start gap-2 bg-transparent text-left text-inherit font-[inherit] hover:brightness-75 focus-visible:outline-2 focus-visible:outline-brand"
                                                    onClick={() => onBackToProfile ? onBackToProfile() : setProfileSelection({ name: details.customer_name || null, phone: details.customer_phone })}>
                                                    <PanelIcon icon={LucideUser} className="w-4 shrink-0 text-gray-400 mt-1" />
                                                    <span className="min-w-0 break-words">{details.customer_name || "Cliente"}</span>
                                                </TextButton>
                                            ) : (
                                                <span className="flex items-start gap-2">
                                                    <PanelIcon icon={LucideUser} className="w-4 shrink-0 text-gray-400 mt-1" />
                                                    <span className="min-w-0 break-words">{details.customer_name || "Cliente"}</span>
                                                </span>
                                            )}
                                        </div>
                                        {(details.customer_phone || details.whatsapp_chat_id) && (
                                            <div className="flex flex-wrap items-center gap-2 text-sm panel-type-sm 2xl:text-base text-gray-500 panel-text-secondary">
                                                {details.customer_phone && <span className="flex items-center gap-2">
                                                    <PanelIcon icon={LucidePhone} className="w-4 shrink-0 text-gray-400" />
                                                    {details.customer_phone}
                                                </span>}
                                                {details.whatsapp_chat_id && canOpenConversation && <OrderWhatsAppBadge sourceBadge label="Ver conversa" onClick={() => setConversationOpenFor(orderId!)} />}
                                            </div>
                                        )}
                                    </div>
                                    <div className="min-w-0 space-y-2">
                                        {isReadyOnSite ? (
                                            <h4 className="flex items-start gap-2 text-base panel-type-base 2xl:text-lg font-medium text-gray-900 panel-text-primary">
                                                <PanelIcon icon={isTableOrder ? LucideArmchair : isCounterOrder ? LucideStore : LucideShoppingBag} className="w-4 shrink-0 text-gray-400 mt-1" />
                                                <span className="min-w-0 break-words">{isTableOrder ? details.table_name_snapshot || "Mesa" : isCounterOrder ? "Venda no balcão" : "Retirada no balcão"}</span>
                                            </h4>
                                        ) : (
                                            <p className="flex items-start gap-2 text-sm panel-type-sm 2xl:text-base text-gray-900 panel-text-primary">
                                                <PanelIcon icon={LucideMapPin} className="w-4 shrink-0 text-gray-400 mt-0.5" />
                                                <span className="min-w-0 break-words">{details.customer_address || "Endereço não informado"}</span>
                                            </p>
                                        )}
                                        <div className="text-sm panel-type-sm 2xl:text-[1.1rem]">
                                            {isScheduled && scheduledLabel ? (
                                                <p className="flex items-center gap-2 font-medium text-green-700">
                                                    <PanelIcon icon={LucideCalendarDays} className="w-4" />
                                                    Agendado para {scheduledLabel}
                                                </p>
                                            ) : etaRange ? (
                                                <p className="flex items-center gap-2 text-gray-500 panel-text-secondary">
                                                    <PanelIcon icon={LucideClock} className="w-4 text-gray-400" />
                                                    {isPickup ? "Previsão de retirada" : "Previsão de entrega"}: {etaRange}
                                                </p>
                                            ) : null}
                                        </div>
                                    </div>
                                </div>

                                {/* Itens */}
                                <div>
                                    <h4 className="text-base panel-type-base 2xl:text-lg font-medium text-gray-900 panel-text-primary pb-2 mb-3">Pedido</h4>
                                    <div className="bg-gray-50 panel-bg-canvas rounded-lg panel-radius-card border panel-control-border border-gray-200 panel-border-standard overflow-hidden">
                                        {details.order_items.map((item, idx) => (
                                            <div
                                                key={item.id}
                                                className={`flex justify-between items-start gap-3 p-3 ${
                                                    idx !== details.order_items.length - 1 ? "border-b border-gray-200 panel-border-standard" : ""
                                                }`}
                                            >
                                                <div className="flex min-w-0 gap-3">
                                                    <span className="font-bold panel-weight-medium text-gray-900 panel-text-primary w-6 text-right 2xl:text-lg">{item.quantity}x</span>
                                                    <div className="flex min-w-0 flex-col">
                                                        <RewardItemName name={item.name} nameClassName="text-gray-800 panel-text-primary font-medium 2xl:text-lg" />
                                                        {item.observation && item.observation.trim() !== "" && (
                                                            <span className="mt-1 text-xs panel-type-xs 2xl:text-sm text-gray-600 panel-text-secondary italic">
                                                                Obs: {details.payment_method === "dinheiro"
                                                                    ? withCashChangeAmount(item.observation, details.total_cents)
                                                                    : item.observation}
                                                            </span>
                                                        )}
                                                        {item.order_item_subitems?.length > 0 && (
                                                            <div className="mt-2 space-y-1">
                                                                {item.order_item_subitems.map((sub) => (
                                                                    <div key={sub.id} className="flex items-start justify-between gap-3">
                                                                        <span className="text-xs panel-type-xs 2xl:text-sm text-gray-600 panel-text-secondary">• {sub.quantity > 1 ? `${sub.quantity}x ` : ""}{sub.name}</span>
                                                                        <span className="text-xs panel-type-xs 2xl:text-sm text-gray-600 panel-text-secondary whitespace-nowrap">{item.pizza ? "Incluído" : fmtMoney(sub.price_cents * sub.quantity)}</span>
                                                                    </div>
                                                                ))}
                                                            </div>
                                                        )}
                                                    </div>
                                                </div>
                                                <span className="shrink-0 font-medium text-gray-700 2xl:text-lg">{fmtMoney(item.price_cents * item.quantity)}</span>
                                            </div>
                                        ))}
                                    </div>
                                </div>

                                {/* Totais */}
                                <div className="flex flex-col-reverse gap-4 md:flex-row md:items-start md:justify-end md:gap-6">
                                    {displayedFiscalSection && <div className="min-w-0 flex-1">{!isRefreshing && displayedFiscalSection}</div>}
                                    <div className="w-full md:w-1/2 md:shrink-0 space-y-2 2xl:space-y-3 sm:mx-4">
                                        <div className="flex justify-between text-sm panel-type-sm 2xl:text-base text-gray-500 panel-text-secondary">
                                            <span>Subtotal</span>
                                            <span>{fmtMoney(details.subtotal_cents || 0)}</span>
                                        </div>
                                        {!isTableOrder && !isCounterOrder && (
                                            <div className="flex justify-between text-sm panel-type-sm 2xl:text-base text-gray-500 panel-text-secondary">
                                                <span>{isPickup ? "Retirada" : "Taxa de Entrega"}</span>
                                                <span>{fmtMoney(details.delivery_cents || 0)}</span>
                                            </div>
                                        )}
                                        <PromotionSummary promotion={details.applied_promotion} />
                                        {!isTableOrder && couponDiscountCents > 0 && (
                                            <div className="flex justify-between text-sm panel-type-sm 2xl:text-base text-gray-500 panel-text-secondary">
                                                <span>{details.coupon_code ? `Cupom: ${details.coupon_code}` : "Desconto"}</span>
                                                <span>-{fmtMoney(couponDiscountCents)}</span>
                                            </div>
                                        )}
                                        {serviceFee > 0 && <div className="flex justify-between text-sm panel-type-sm 2xl:text-base text-gray-500 panel-text-secondary">
                                            <span>Taxa de serviço ({Number(details.service_fee_percentage).toLocaleString("pt-BR")}%)</span>
                                            <span>{fmtMoney(serviceFee)}</span>
                                        </div>}
                                        <div className="flex justify-between text-lg panel-type-lg 2xl:text-xl font-bold panel-weight-medium text-gray-900 panel-text-primary border-t border-gray-200 panel-border-standard pt-2 mt-2">
                                            <span>Total</span>
                                            <span>{fmtMoney(details.total_cents)}</span>
                                        </div>
                                        {details.payment_ref && (
                                            <div className="text-right text-xs panel-type-xs text-gray-400 mt-1">
                                                Pagamento: {details.payment_ref}
                                            </div>
                                        )}
                                    </div>
                                </div>
                            </div>
                        )}
                    </div>

                    {/* Footer */}
                    <div className="shrink-0 p-4 sm:p-5 border-t border-gray-100 panel-border-standard flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 bg-gray-50/50">
                        <div className="flex min-w-0 items-center gap-1.5 sm:gap-2 max-sm:[&>button]:flex-1 max-sm:[&>button]:min-w-0 max-sm:[&>button]:px-1 max-sm:[&>button]:whitespace-nowrap max-sm:[&>button]:!text-xs max-sm:[&>button_svg]:!mr-1 max-sm:[&>button_svg]:!text-[12px]">
                            {onEditOrder && fullOrder && details && (
                                <Button variant="secondary" onClick={() => onEditOrder(fullOrder)} disabled={isUpdating || isRefreshing} leftIcon={<PanelIcon icon={LucidePencil} />}>
                                     Editar
                                </Button>
                            )}
                            {canCancelOrReject && (
                                <Button
                                    variant="secondary"
                                    onClick={() => setShowRefundConfirmation(true)}
                                    className="text-red-600 hover:bg-red-50 border-red-200 max-sm:@container/order-action"
                                    leftIcon={<PanelIcon icon={LucideBan} />}
                                    aria-label={orderActionLabel}
                                >
                                    <span>
                                        {orderAction}
                                        <span className={isAccepted ? "hidden sm:inline @min-[118px]/order-action:inline" : "hidden sm:inline @min-[112px]/order-action:inline"}>{" pedido"}</span>
                                    </span>
                                </Button>
                            )}
                            {onDeleteOrder && fullOrder && details && (
                                <Button variant="secondary" onClick={() => onDeleteOrder(fullOrder)} disabled={isUpdating || isRefreshing} className="text-red-600 hover:bg-red-50 border-red-200" leftIcon={<PanelIcon icon={LucideTrash2} />}>
                                     Excluir
                                </Button>
                            )}
                            {order && details && !isRefreshing && mobilePrintAction}
                        </div>
                        <div className="flex flex-col sm:flex-row items-stretch sm:items-center sm:justify-end gap-2">
                            {renderActions()}
                            {(!renderActions() || isUpdating) && (
                                <Button variant="secondary" onClick={onClose} disabled={isUpdating}>Fechar</Button>
                            )}
                        </div>
                    </div>
                </div>
            </Modal>
            {retainedConversationId && restaurantId && (
                <OrderWhatsAppConversationModal key={retainedConversationId} restaurantId={restaurantId} orderId={retainedConversationId}
                    open={conversationOpen} onClose={() => { setConversationOpenFor(null); onClose(); }} />
            )}
            {retainedProfile && restaurantId && !staffToken && (
                <CustomerDetailsModal key={retainedProfile.phone || orderId} restaurantId={restaurantId} selected={retainedProfile}
                    open={Boolean(isOpen && profileSelection)} onClose={() => { setProfileSelection(null); onClose(); }} />
            )}

            <ConfirmModal
                open={showStatusActions && showRefundConfirmation}
                onClose={() => setShowRefundConfirmation(false)}
                onConfirm={() => {
                    setShowRefundConfirmation(false);
                    if (!isPixOrderActionBlocked) void handleStatusUpdate("canceled");
                }}
                title={isPixPostAcceptance ? "Pedido não pode mais ser cancelado"
                    : isPixRefundExpired ? "Pedido não pode mais ser rejeitado" : `${orderActionLabel}?`}
                description={isPixOrderActionBlocked
                    ? (isPixPostAcceptance
                        ? "Após a aceitação, pedidos Pix Online ficam bloqueados para cancelamento. Qualquer reembolso deve ser feito manualmente."
                        : "Este pedido Pix Online tem mais de 60 minutos e não pode mais ser rejeitado. Se quiser, aceite o pedido normalmente e depois exclua-o na aba Histórico. Qualquer reembolso deve ser feito manualmente.")
                    : isPaidOnlinePix
                      ? "O valor total pago via Pix será reembolsado automaticamente ao cliente. O cliente será notificado na página de acompanhamento do pedido."
                      : "O cliente será notificado do cancelamento na página de acompanhamento do pedido."}
                confirmLabel={isPixOrderActionBlocked ? "Entendi" : isPaidOnlinePix ? "Rejeitar e reembolsar" : orderActionLabel}
                cancelLabel="Voltar"
                isLoading={isUpdating}
                variant="danger"
            />
        </>
    );
}
