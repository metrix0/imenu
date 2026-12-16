"use client";

import TextButton from "@/components/ui/TextButton";
import OrderWhatsAppBadge from "@/components/restaurant-owner/pedidos/OrderWhatsAppBadge";

import { staffAuthorization } from "@/lib/auth/staffAccessClient";
import { supabase } from "@/lib/database/supabaseClient";
import { cardAtDeliveryLabel, isCardAtDeliveryMethod, isPhysicalPaymentMethod } from "@/lib/payments/deliveryMethods";
import {useEffect, useState} from "react";
import { PanelIcon, iconVariants } from "@/components/ui/PanelIcon";
import { 
    faMapMarkerAlt, 
    faArrowLeft, 
    faEye,
    faCircleInfo,
    faChair,
    faUser,
    faPhone,
    faBagShopping,
    faStore
} from "@fortawesome/free-solid-svg-icons";
import CustomerNotificationButton from "@/components/restaurant-owner/pedidos/CustomerNotificationButton";
import Button from "@/components/ui/Button";
import Card from "@/components/ui/Card";
import Tooltip from "@/components/ui/Tooltip";
import OrderBadge from "./pedidos/OrderBadge";
import { isRewardItemName, RewardItemName } from "@/components/common/RewardBadge";
import { CASH_CHANGE_OBSERVATION, withCashChangeAmount } from "./pedidos/cashChange";
import { Info as LucideInfo, User as LucideUser, Armchair as LucideArmchair, Phone as LucidePhone, Store as LucideStore, ShoppingBag as LucideShoppingBag, MapPin as LucideMapPin, ArrowLeft as LucideArrowLeft, Eye as LucideEye } from "lucide-react";

const futureSchedulingByRestaurant = new Map<string, PromiseLike<boolean>>();

function getFutureSchedulingSetting(restaurantId: string) {
    const cached = futureSchedulingByRestaurant.get(restaurantId);
    if (cached) return cached;

    const request = supabase
        .from("restaurants")
        .select("allow_future_order_scheduling")
        .eq("id", restaurantId)
        .single()
        .then(({ data }) => data?.allow_future_order_scheduling === true);

    futureSchedulingByRestaurant.set(restaurantId, request);
    return request;
}

// Tipos baseados no seu schema
export type OrderStatus = "pending_online_payment" | "pending_physical_payment" | "preparing" | "delivering" | "done" | "canceled" | "paid";

export interface OrderItemData {
    pizza?: import("@/lib/types/types").PizzaSelection | null;
    id: string;
    quantity: number;
    price_cents: number;
    name: string;
    observation?: string | null;
}

export interface OrderData {
    id: string;
    restaurant_id?: string;
    display_id?: number; 
    created_at: string;
    scheduled_for?: string | null;
    delivery_eta?: string | null;
    status: OrderStatus;
    customer_name: string;
    customer_phone?: string;
    whatsapp_chat_id?: string | null;
    customer_address?: string | null;
    delivery_cents: number;
    total_cents: number;
    payment_method?: string;
    is_delivery?: string | null;
    table_id?: string | null;
    table_name_snapshot?: string | null;
    order_items: OrderItemData[];
}

interface OrderCardProps {
    mobilePrintAction?: React.ReactNode;
    order: OrderData;
    onStatusChange: () => void; 
    onViewConversation?: (orderId: string) => void;
    onViewProfile?: (order: OrderData) => void;
    onViewOrder?: (order: OrderData) => void; // NOVA PROP
    deliveryOnly?: boolean;
    staffToken?: string;
    staffPlus?: boolean;
    staffScheduling?: boolean;
    onCourierError?: (message: string) => void;
}

function CashChangeInfo({ text, children }: { text: string; children: React.ReactNode }) {
    return (
        <Tooltip
            text={text}
            parentClassName="shrink-0"
            position="bottom"
            portal
            tooltipClassName="w-max text-center"
        >
            {children}
        </Tooltip>
    );
}

function elapsedBadgeStyle(minutes: number): React.CSSProperties {
    const age = Math.min(60, Math.max(0, minutes));
    const [from, to, progress] = age <= 30
        ? ["green", "yellow", age / 30] as const
        : age <= 45
            ? ["yellow", "orange", (age - 30) / 15] as const
            : ["orange", "red", (age - 45) / 15] as const;
    const mix = (shade: number, endShade = shade) =>
        `color-mix(in oklab, var(--color-${from}-${shade}) ${(1 - progress) * 100}%, var(--color-${to}-${endShade}))`;

    return {
        backgroundColor: mix(50),
        "--tw-ring-color": mix(200),
        "--elapsed-badge-text": mix(from === "orange" ? 800 : 700, to === "orange" ? 800 : 700),
    } as React.CSSProperties;
}

function TimeInfo({ text, time, scheduled, elapsedMinutes }: { text: string; time: string; scheduled: boolean; elapsedMinutes?: number }) {
    const hasAge = !scheduled && elapsedMinutes !== undefined && Number.isFinite(elapsedMinutes);
    const badge = (
        <OrderBadge
            kind={scheduled ? "scheduled" : "elapsed"}
            tabIndex={text ? 0 : undefined}
            className={`${text ? "cursor-help" : ""} ${hasAge ? "[&&]:text-[color:var(--elapsed-badge-text)]!" : ""}`}
            style={hasAge ? elapsedBadgeStyle(elapsedMinutes) : undefined}
        >
            {time}
        </OrderBadge>
    );

    if (!text) {
        return <div className="ml-auto shrink-0">{badge}</div>;
    }

    return (
        <Tooltip
            text={text}
            position="bottom"
            size="medium"
            portal
            parentClassName="ml-auto shrink-0"
            tooltipClassName="max-w-[300px] text-center"
        >
            {badge}
        </Tooltip>
    );
}

export default function OrderCard({ order, onStatusChange, onViewOrder, onViewConversation, onViewProfile, deliveryOnly = false, staffToken, staffPlus, staffScheduling, onCourierError, mobilePrintAction }: OrderCardProps) {
    const [loading, setLoading] = useState(false);
    const [currentTime, setCurrentTime] = useState(() => Date.now());
    const [allowFutureOrderScheduling, setAllowFutureOrderScheduling] = useState(false);
    const isTableOrder = order.is_delivery === "mesa";
    const isPickup = isTableOrder || order.is_delivery === "retirada";
    const isCounterOrder = order.is_delivery === "balcao";
    const isReadyOnSite = isPickup || isCounterOrder;

    useEffect(() => {
        if (staffToken) { setAllowFutureOrderScheduling(staffScheduling === true); return; }
        if (!order.restaurant_id) return;

        let active = true;
        void getFutureSchedulingSetting(order.restaurant_id).then((enabled) => {
            if (active) setAllowFutureOrderScheduling(enabled);
        });

        return () => {
            active = false;
        };
    }, [order.restaurant_id, staffToken, staffScheduling]);

    useEffect(() => {
        let intervalId: number | undefined;
        const delayUntilNextMinute = 60_000 - (Date.now() % 60_000) + 50;
        const timeoutId = window.setTimeout(() => {
            setCurrentTime(Date.now());
            intervalId = window.setInterval(() => {
                setCurrentTime(Date.now());
            }, 60_000);
        }, delayUntilNextMinute);

        return () => {
            window.clearTimeout(timeoutId);
            if (intervalId !== undefined) window.clearInterval(intervalId);
        };
    }, []);

    // Cálculo de tempo decorrido
    const elapsedMinutes = Math.max(0, Math.floor((currentTime - new Date(order.created_at).getTime()) / 60000));
    const elapsedTime = elapsedMinutes < 60 ? `${elapsedMinutes} min` : `${Math.floor(elapsedMinutes / 60)}h`;

    // Formatação de Moeda
    const fmtMoney = (cents: number) => (cents / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });

    const formatPhone = (value?: string) => {
        if (!value) return "";

        let digits = value.replace(/\D/g, "");
        if (digits.startsWith("55") && (digits.length === 12 || digits.length === 13)) {
            digits = digits.slice(2);
        }

        if (digits.length === 11) {
            return `(${digits.slice(0, 2)}) ${digits.slice(2, 7)}-${digits.slice(7)}`;
        }

        if (digits.length === 10) {
            return `(${digits.slice(0, 2)}) ${digits.slice(2, 6)}-${digits.slice(6)}`;
        }

        return value;
    };

    const formatEtaRange = (iso?: string | null) => {
        if (!iso) return "";
        const center = new Date(iso);
        if (Number.isNaN(center.getTime())) return "";

        const roundToFiveMinutes = (date: Date) =>
            new Date(Math.round(date.getTime() / 300_000) * 300_000);
        const start = roundToFiveMinutes(
            new Date(center.getTime() - 10 * 60_000)
        );
        const end = roundToFiveMinutes(
            new Date(center.getTime() + 10 * 60_000)
        );
        const formatTime = (date: Date) =>
            date.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });
        const createdAt = new Date(order.created_at);
        const createdAtText = Number.isNaN(createdAt.getTime())
            ? ""
            : `Pedido feito às ${formatTime(createdAt)}. `;

        return `${createdAtText}${isPickup ? "Previsão de retirada" : "Previsão de entrega"} ${formatTime(start)} - ${formatTime(end)}`;
    };

    const formatScheduledRelativeTime = (diffMinutes: number) => {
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

    // --- Lógica de AVANÇAR Status ---
    const advanceStatus = async () => {
        if (deliveryOnly) {
            if (order.status === "delivering") await updateStatus("done");
            return;
        }

        let nextStatus: OrderStatus | null = null;

        console.log(order)

        if (order.status === "pending_online_payment" || order.status === "pending_physical_payment" || order.status === "paid") {
            nextStatus = "preparing";
        }
        else if (order.status === "preparing") nextStatus = "delivering";
        else if (order.status === "delivering") nextStatus = "done";

        if (!nextStatus) return;
        await updateStatus(nextStatus);
    };

    // --- Lógica de VOLTAR Status ---
    const revertStatus = async () => {
        let prevStatus: OrderStatus | null = null;

        if (order.status === "delivering") {
            prevStatus = "preparing";
        } 
        else if (order.status === "done") {
            prevStatus = "delivering";
        }
        else if (order.status === "preparing") {
            const isPhysical = isPhysicalPaymentMethod(order.payment_method);
            prevStatus = isTableOrder || isPhysical ? "pending_physical_payment" : "paid";
        }

        if (!prevStatus) return;
        await updateStatus(prevStatus);
    };

    const updateStatus = async (newStatus: OrderStatus) => {
        setLoading(true);
        try {
            const authorization = await staffAuthorization(staffToken);
            const res = await fetch(`/api/orders/${order.id}/status-order`, {
                method: "PATCH",
                headers: { "Content-Type": "application/json", Authorization: authorization },
                body: JSON.stringify({ status: newStatus })
            });

            if (!res.ok) {
                const err = await res.json();
                throw new Error(err.error || "Erro ao atualizar status");
            }
            
            const result = await res.json();
            if (result.ifoodPending) alert("Atualização enviada ao iFood. Aguardando confirmação.");
            if (result.courierError) {
                if (onCourierError) onCourierError(result.courierError);
                else alert(result.courierError);
            }
            onStatusChange(); // Dispara refresh no pai
        } catch (err) {
            console.error(err);
            alert(err instanceof Error ? err.message : "Erro ao atualizar status");
        } finally {
            setLoading(false);
        }
    };

    const statusConfig: Record<OrderStatus, { borderColor: string; btn: string | null; btnColor: string }> = {
        pending_online_payment: { 
            borderColor: "border-l-yellow-500",
            btn: "Aceitar", 
            btnColor: "primary" 
        },
        pending_physical_payment: { 
            borderColor: "border-l-yellow-500", 
            btn: "Aceitar", 
            btnColor: "primary"
        },
        paid: {
            borderColor: "border-l-yellow-500",
            btn: "Aceitar",
            btnColor: "primary"
        },
        preparing: { 
            borderColor: "border-l-blue-500",
            btn: isReadyOnSite ? "Pronto" : "Enviado", 
            btnColor: "primary" 
        },
        delivering: {
            borderColor: isReadyOnSite ? "border-l-green-500" : "border-l-purple-500",
            btn: isTableOrder ? "Pago" : isCounterOrder ? "Concluir" : isPickup ? "Entregue" : "Concluir",
            btnColor: "primary"
        },
        done: { 
            borderColor: "border-l-green-500", 
            btn: null, 
            btnColor: "secondary" 
        },
        canceled: { 
            borderColor: "border-l-red-500", 
            btn: null, 
            btnColor: "secondary" 
        }
    };

    const paymentLabels: Record<string, string> = {
        ifood: "iFood",
        cartao: "Cartão",
        "trazer-maquininha": "Cartão",
        dinheiro: "Dinheiro",
        "pix-entrega": "Pix (Entrega)",
        pix: "Pix (Pago)",
    };

    const paymentMethod = order.payment_method || "";
    const paymentLabel = isCardAtDeliveryMethod(paymentMethod)
        ? cardAtDeliveryLabel(paymentMethod, order.is_delivery)
        : isCounterOrder && paymentMethod === "pix-entrega" ? "Pix" : paymentLabels[paymentMethod] || paymentMethod || "Pagamento";
    const cashChangeObservation = paymentMethod === "dinheiro"
        ? order.order_items
            .map((item) => item.observation?.match(CASH_CHANGE_OBSERVATION)?.[0].trim())
            .find(Boolean)
        : undefined;

    const cardStatus = Object.hasOwn(statusConfig, order.status) ? order.status : "pending_online_payment";
    const config = statusConfig[cardStatus];
    const showBackButton = !deliveryOnly && ["preparing", "delivering", "done"].includes(order.status);
    const actionLabel = deliveryOnly
        ? order.status === "delivering" ? "Entregue" : null
        : order.payment_method === "ifood" && order.status === "preparing" ? "Pronto" : config.btn;
    const scheduledDate = order.scheduled_for ? new Date(order.scheduled_for) : null;
    const isScheduled = !isTableOrder && Boolean(scheduledDate && !Number.isNaN(scheduledDate.getTime()));
    const scheduledTime = scheduledDate
        ? scheduledDate.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })
        : "";
    const scheduledDay = scheduledDate
        ? scheduledDate.toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit" })
        : "";
    const scheduledTooltip = isScheduled
        ? `Pedido agendado para que ${isPickup ? "a retirada seja feita" : "a entrega seja feita"} às ${scheduledTime} (dia ${scheduledDay})`
        : "";
    const scheduledRelativeTime = scheduledDate
        ? formatScheduledRelativeTime((scheduledDate.getTime() - currentTime) / 60000)
        : "";
    const deliveryEtaTooltip = !isScheduled && !isCounterOrder ? formatEtaRange(order.delivery_eta) : "";
    const paymentBadge = (
        <OrderBadge
            kind={paymentMethod === "ifood" ? "ifood" : paymentMethod === "pix" ? "paymentConfirmed" : "payment"}
            tabIndex={cashChangeObservation ? 0 : undefined}
            aria-label={cashChangeObservation ? "Informações sobre troco" : undefined}
            className={cashChangeObservation ? "-ml-1 cursor-help" : "-ml-1"}
        >
            <span>{paymentLabel}</span>
            {cashChangeObservation && (
                <span className="ml-1.5 inline-flex leading-none text-gray-500 panel-text-secondary">
                    <PanelIcon icon={iconVariants(LucideInfo, faCircleInfo)} />
                </span>
            )}
        </OrderBadge>
    );

    // LÓGICA DE VISUALIZAÇÃO LIMITADA
    const VISIBLE_ITEMS = isScheduled || isTableOrder ? 2 : 3;
    const itemsToShow = order.order_items.filter((item, index) =>
        index < VISIBLE_ITEMS || isRewardItemName(item.name)
    );
    const remainingItems = order.order_items.length - itemsToShow.length;

    return (
        <Card className={`panel-order !p-0 overflow-hidden border-l-4 ${config.borderColor} flex flex-col h-full`}>
            {/* Header do Card */}
            <div className="panel-order-head bg-[#f7f8fa] panel-bg-canvas border-b border-[#e2e5e9] px-5 py-4 min-[1800px]:px-6 min-[1800px]:py-5">
                <div className="panel-order-heading flex items-center gap-2 min-[1800px]:gap-4">
                    <span className="panel-order-id shrink-0 font-bold text-gray-900 panel-text-primary text-lg panel-type-lg">
                        #{order.display_id || order.id.slice(0, 4)}
                    </span>
                    <OrderBadge status={cardStatus} readyOnSite={isReadyOnSite} />
                </div>
                <div className="panel-order-meta flex items-center gap-2">
                    <div className="flex min-w-0 flex-wrap items-center gap-1.5">
                        {!isTableOrder && (
                            cashChangeObservation ? (
                                <CashChangeInfo text={withCashChangeAmount(cashChangeObservation, order.total_cents)}>
                                    {paymentBadge}
                                </CashChangeInfo>
                            ) : paymentBadge
                        )}
                        {order.whatsapp_chat_id && <OrderWhatsAppBadge sourceBadge onClick={onViewConversation ? () => onViewConversation(order.id) : undefined} />}
                    </div>
                    {isScheduled ? (
                        <TimeInfo
                            text={scheduledTooltip}
                            time={scheduledTime}
                            scheduled
                        />
                    ) : (
                        <TimeInfo
                            text={deliveryEtaTooltip}
                            time={elapsedTime}
                            scheduled={false}
                            elapsedMinutes={order.status !== "done" && order.status !== "canceled" ? elapsedMinutes : undefined}
                        />
                    )}
                </div>

                <div className="panel-order-customer mt-2 flex w-full min-w-0 items-center gap-3 text-sm panel-type-sm font-medium text-gray-900 panel-text-primary min-[1800px]:text-base">
                    {onViewProfile && !staffToken ? (
                        <TextButton unstyled type="button" aria-label={`Abrir perfil de ${order.customer_name || "Cliente"}`}
                            className="flex min-w-0 flex-1 cursor-pointer items-center gap-1.5 bg-transparent text-left text-inherit font-[inherit] hover:brightness-75 focus-visible:outline-2 focus-visible:outline-brand"
                            onClick={() => onViewProfile(order)}>
                            <PanelIcon icon={iconVariants(LucideUser, faUser)} className="shrink-0 text-gray-400" />
                            <span className="min-w-0 truncate">{order.customer_name || "Cliente"}</span>
                        </TextButton>
                    ) : (
                        <span className="flex min-w-0 flex-1 items-center gap-1.5" title={order.customer_name}>
                            <PanelIcon icon={iconVariants(LucideUser, faUser)} className="shrink-0 text-gray-400" />
                            <span className="min-w-0 truncate">{order.customer_name}</span>
                        </span>
                    )}
                    {isTableOrder ? (
                        <span
                            className="flex shrink-0 items-center gap-1.5"
                            title={order.table_name_snapshot || "Mesa"}
                        >
                            <PanelIcon icon={iconVariants(LucideArmchair, faChair)} className="shrink-0 text-gray-400" />
                            <span>{order.table_name_snapshot || "Mesa"}</span>
                        </span>
                    ) : order.customer_phone ? (
                        <span className="flex shrink-0 items-center gap-1.5" title={formatPhone(order.customer_phone)}>
                            <PanelIcon icon={iconVariants(LucidePhone, faPhone)} className="shrink-0 text-gray-400" />
                            <span>{formatPhone(order.customer_phone)}</span>
                        </span>
                    ) : null}
                </div>
            </div>

            {/* Conteúdo */}
            <div className="panel-order-body flex flex-1 flex-col">
                {/* Itens */}
                <div className="panel-order-items flex-1 space-y-2 px-5 py-4 min-[1800px]:space-y-3 min-[1800px]:px-6">
                    {isScheduled ? (
                        <div className="mb-3">
                            <OrderBadge kind="scheduled">
                                <span>
                                    Agendado para {allowFutureOrderScheduling ? `${scheduledDay} ` : ""}{scheduledTime}{" "}
                                    ({scheduledRelativeTime})
                                </span>
                            </OrderBadge>
                        </div>
                    ) : null}
                    {itemsToShow.map((item, idx) => (
                        <div key={`${order.id}-item-${idx}`} className="panel-order-item flex min-w-0 justify-between gap-3 text-sm panel-type-sm min-[1800px]:text-base">
                            <div className="flex min-w-0 gap-2">
                                <span className="panel-order-quantity font-medium text-gray-900 panel-text-primary">{item.quantity}x</span>
                                <RewardItemName name={item.name} nameClassName={`min-w-0 text-gray-900 panel-text-primary ${item.pizza ? "break-words" : "line-clamp-1"}`} />
                            </div>
                            <span className="panel-order-price font-medium text-gray-900 panel-text-primary whitespace-nowrap">{fmtMoney(item.price_cents * item.quantity)}</span>
                        </div>
                    ))}
                    
                    {/* Indicador de mais itens */}
                    {remainingItems > 0 && (
                        <div 
                            className="panel-order-more text-xs panel-type-xs text-gray-500 panel-text-secondary mt-1 "
                            
                        >
                            ...e mais {remainingItems} item(s). 
                        </div>
                    )}
                </div>

                <div className="panel-order-footer mt-auto space-y-3 bg-white px-5 py-4 min-[1800px]:px-6">

                    {/* Dados de Entrega e Totais */}
                    <div className="text-sm panel-type-sm space-y-1 min-[1800px]:space-y-2">
                        <div className="panel-order-detail flex min-w-0 items-center gap-2 text-gray-600 panel-text-secondary">
                            <PanelIcon icon={isTableOrder ? iconVariants(LucideArmchair, faChair) : isCounterOrder ? iconVariants(LucideStore, faStore) : isPickup ? iconVariants(LucideShoppingBag, faBagShopping) : iconVariants(LucideMapPin, faMapMarkerAlt)} className="shrink-0 text-gray-400" />
                            <span
                                className="min-w-0 truncate"
                                title={isTableOrder ? order.table_name_snapshot || "Mesa" : isCounterOrder ? "Balcão" : isPickup ? "Retirada no balcão" : order.customer_address || "Endereço não informado"}
                            >
                                {isTableOrder ? order.table_name_snapshot || "Mesa" : isCounterOrder ? "Balcão" : isPickup ? "Retirada no balcão" : order.customer_address || "Endereço não informado"}
                            </span>
                        </div>
                        {!isReadyOnSite && (
                            <div className="panel-order-detail flex justify-between text-gray-500 panel-text-secondary pt-2 min-[1800px]:text-base">
                                <span>Taxa de Entrega</span>
                                <span>{fmtMoney(order.delivery_cents)}</span>
                            </div>
                        )}
                        <div className="panel-order-total flex justify-between font-bold text-lg panel-type-lg min-[1800px]:text-xl text-gray-900 panel-text-primary">
                            <span>Total</span>
                            <span>{fmtMoney(order.total_cents)}</span>
                        </div>
                    </div>

                    {/* Botões de Ação */}
                    {(actionLabel || (deliveryOnly && onViewOrder) || mobilePrintAction) && (
                        <div className="panel-order-actions flex gap-2 mt-2 min-[1800px]:mt-5">
                            {showBackButton && (
                                <Button 
                                    variant="secondary"
                                    className="px-4"
                                    onClick={revertStatus}
                                    loading={loading}
                                    disabled={loading}
                                    title="Voltar status anterior"
                                    aria-label="Voltar status anterior"
                                    iconOnly
                                 leftIcon={<PanelIcon icon={iconVariants(LucideArrowLeft, faArrowLeft)} />}>

                                </Button>
                            )}
                            
                            {/* Botão Principal (Avançar) */}
                            {actionLabel && <Button
                                variant={config.btnColor as "primary" | "secondary"} 
                                className="flex-1"
                                onClick={advanceStatus}
                                loading={loading}
                                disabled={loading}
                            >
                                {actionLabel}
                            </Button>}

                            {mobilePrintAction}
                            {/* Botão de Ver Detalhes (Olho) */}
                            <Button 
                                variant="secondary"
                                className="px-4"
                                onClick={() => onViewOrder && onViewOrder(order)}
                                title="Ver detalhes do pedido"
                                aria-label="Ver detalhes do pedido"
                                iconOnly
                                disabled={loading}
                             leftIcon={<PanelIcon icon={iconVariants(LucideEye, faEye)} />}>

                            </Button>
                        </div>
                    )}
                    {deliveryOnly && order.status === "delivering" && order.restaurant_id && (
                        <CustomerNotificationButton orderId={order.id} restaurantId={order.restaurant_id} staffToken={staffToken} staffPlus={staffPlus} />
                    )}
                </div>
            </div>
        </Card>
    );
}
