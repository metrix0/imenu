"use client";

import { useEffect, useState } from "react";
import type { AutomaticPixRefundStatus } from "@/lib/payments/orderPixRefund";
import type { PhysicalPaymentMethod } from "@/lib/payments/deliveryMethods";
import { PanelIcon, iconVariants } from "@/components/ui/PanelIcon";
import { faChair, faEye, faPenToSquare, faTrash, faStore, faBagShopping, faPersonBiking } from "@fortawesome/free-solid-svg-icons";
import { FileBadge, Eye as LucideEye, Pencil as LucidePencil, Trash2 as LucideTrash2, Store as LucideStore, ShoppingBag as LucideShoppingBag, Armchair as LucideArmchair, Bike as LucideBike } from "lucide-react";
import DataTable, { DataTableEmptyState } from "@/components/ui/DataTable";
import Card from "@/components/ui/Card";
import ListLoader from "@/components/ui/ListLoader";
import Loader from "@/components/ui/Loader";
import type { OrderStatus } from "../OrderCard";
import OrderBadge from "./OrderBadge";
import { NfceUpgradeButton } from "./NfceHistory";


export type Order = {
    payment_method: PhysicalPaymentMethod | "cartao" | "pix" | "ifood" | null;
    id: string;
    display_id: number;
    whatsapp_chat_id?: string | null;
    created_at: string;
    customer_name: string;
    customer_phone?: string | null;
    customer_address?: string | null;
    status: OrderStatus;
    pix_auto_refund_status?: AutomaticPixRefundStatus | null;
    total_cents: number;
    is_delivery?: string | null;
    table_name_snapshot?: string | null;
};

interface OrdersTableProps {
    orders: Order[];
    isLoading: boolean;
    isRefreshing?: boolean;
    onViewOrder?: (order: Order) => void;
    onViewProfile?: (order: Order) => void;
    onEditOrder?: (order: Order) => void;
    showFiscalActions?: (order: Order) => boolean;
    reserveFiscalSpace?: boolean;
    fiscalIds?: ReadonlySet<string>;
    fiscalPlus?: boolean | null;
    restaurantId?: string | null;
    onPaid?: () => void | Promise<void>;
    onViewFiscal?: (order: Order) => void;
    onDeleteOrder?: (order: Order) => void;
}

export default function OrdersTable({ orders, isLoading, isRefreshing = false, onViewOrder, onViewProfile, onEditOrder, onDeleteOrder, showFiscalActions, reserveFiscalSpace, fiscalIds, fiscalPlus, restaurantId, onPaid, onViewFiscal }: OrdersTableProps) {
    const [refreshDelayElapsed, setRefreshDelayElapsed] = useState(false);
    useEffect(() => {
        if (!isRefreshing) {
            setRefreshDelayElapsed(false);
            return;
        }
        const timer = window.setTimeout(() => setRefreshDelayElapsed(true), 240);
        return () => window.clearTimeout(timer);
    }, [isRefreshing]);
    const showRefresh = isRefreshing && refreshDelayElapsed;
    const refreshClassName = `transition-opacity duration-150 motion-reduce:transition-none ${showRefresh ? "opacity-50" : "opacity-100"}`;

    const fmtMoney = (cents: number) => (cents / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
    const fmtDate = (dateStr: string) => new Date(dateStr).toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });

    const customerName = (order: Order) => onViewProfile ? (
        <button type="button" aria-label={`Abrir perfil de ${order.customer_name || "Cliente"}`} title={order.customer_name}
            className="block max-w-full min-w-0 cursor-pointer truncate text-left font-medium hover:brightness-75 focus-visible:outline-2 focus-visible:outline-brand"
            onClick={event => { event.stopPropagation(); onViewProfile(order); }}
            onKeyDown={event => event.stopPropagation()}>{order.customer_name || "Cliente"}</button>
    ) : order.customer_name;

    const statusBadge = (order: Order) => order.status === "canceled" && order.payment_method === "pix" && order.pix_auto_refund_status === "confirmed" ? (
        <OrderBadge kind="refunded" />
    ) : (
        <OrderBadge
            status={order.status}
            readyOnSite={order.is_delivery === "mesa" || order.is_delivery === "retirada" || order.is_delivery === "balcao"}
        />
    );

    const actionIconClass = "panel-history-action inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-md panel-control-radius text-gray-500 panel-text-secondary transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand";

    const fiscalButton = (order: Order) => {
        const generated = Boolean(fiscalIds?.has(order.id));
        if (fiscalPlus === false && restaurantId && onPaid) {
            return <NfceUpgradeButton key="fiscal" iconOnly restaurant={restaurantId} onPaid={onPaid} />;
        }
        return (
            <button type="button" title={generated ? "Ver nota fiscal" : "Nota fiscal não emitida"}
                aria-label={generated ? "Ver nota fiscal do pedido" : "Nota fiscal ainda não emitida"}
                data-fiscal-muted={!generated}
                disabled={!generated || !onViewFiscal}
                className={`${actionIconClass} ${generated ? "" : "opacity-35"} disabled:cursor-default`}
                onKeyDown={event => event.stopPropagation()}
                onClick={event => { event.stopPropagation(); onViewFiscal?.(order); }}>
                <PanelIcon icon={FileBadge} aria-hidden="true" />
            </button>
        );
    };

    const actionButtons = (order: Order) => (
        <div className="flex shrink-0 items-center justify-end gap-1" style={reserveFiscalSpace ? { minWidth: 32 + 36 * (1 + Number(Boolean(onEditOrder)) + Number(Boolean(onDeleteOrder))) } : undefined}>
            {(showFiscalActions?.(order) ?? true) && fiscalButton(order)}
            <button type="button" title="Ver detalhes"
                aria-label={`Ver detalhes do pedido #${order.display_id || order.id.slice(0, 4)}`}
                className={actionIconClass}
                onKeyDown={event => event.stopPropagation()}
                onClick={event => { event.stopPropagation(); onViewOrder?.(order); }}>
                <PanelIcon icon={iconVariants(LucideEye, faEye)} />
            </button>
            {onEditOrder && <button type="button" title="Editar pedido"
                aria-label={`Editar pedido #${order.display_id || order.id.slice(0, 4)}`}
                className={actionIconClass}
                onKeyDown={event => event.stopPropagation()}
                onClick={event => { event.stopPropagation(); onEditOrder(order); }}>
                <PanelIcon icon={iconVariants(LucidePencil, faPenToSquare)} />
            </button>}
            {onDeleteOrder && <button type="button" title="Excluir pedido"
                aria-label={`Excluir pedido #${order.display_id || order.id.slice(0, 4)}`}
                className={`${actionIconClass} panel-history-action-delete`}
                onKeyDown={event => event.stopPropagation()}
                onClick={event => { event.stopPropagation(); onDeleteOrder(order); }}>
                <PanelIcon icon={iconVariants(LucideTrash2, faTrash)} />
            </button>}
        </div>
    );

    return (
        <Card className="panel-history-table relative p-0 overflow-hidden border panel-control-border border-gray-200 panel-border-standard" aria-busy={isLoading || isRefreshing}>
            <div inert={isRefreshing} className={`md:hidden ${refreshClassName}`}>
                {isLoading ? (
                    <div className="p-6">
                        <ListLoader lines={6} />
                    </div>
                ) : orders.length === 0 ? (
                    <DataTableEmptyState message="Nenhum pedido encontrado com estes filtros." />
                ) : (
                    <div className="divide-y divide-gray-100">
                        {orders.map((order) => (
                            <div
                                key={`mobile-${order.id}`}
                                role={onViewOrder ? "button" : undefined}
                                tabIndex={onViewOrder ? 0 : undefined}
                                onClick={() => onViewOrder?.(order)}
                                onKeyDown={(event) => {
                                    if (onViewOrder && (event.key === "Enter" || event.key === " ")) {
                                        event.preventDefault();
                                        onViewOrder(order);
                                    }
                                }}
                                className={`px-4 py-3 transition-colors ${onViewOrder ? "cursor-pointer hover:bg-gray-50" : ""}`}
                            >
                                <div className="flex items-start justify-between gap-3">
                                    <div className="min-w-0 flex-1">
                                        <div className="flex flex-wrap items-center gap-2">
                                            <span className="font-bold panel-weight-medium text-gray-900 panel-text-primary">
                                                #{order.display_id || order.id.slice(0, 4)}
                                            </span>
                                            {statusBadge(order)}
                                        </div>
                                        <div className="mt-1 min-w-0 truncate text-sm panel-type-sm font-medium text-gray-800 panel-text-primary">
                                            {customerName(order)}
                                        </div>
                                    </div>

                                    {actionButtons(order)}
                                </div>
                                <div className="mt-1 flex items-center justify-between gap-3">
                                    <div className="flex min-w-0 items-center gap-2 text-xs panel-type-xs text-gray-500 panel-text-secondary">
                                        <span className="shrink-0 whitespace-nowrap">{fmtDate(order.created_at)}</span>
                                        {(order.is_delivery === "mesa" || order.is_delivery === "balcao" || order.is_delivery === "retirada" || order.is_delivery === "entrega") && (
                                            <span className="flex min-w-0 items-center gap-1.5 font-medium">
                                                <PanelIcon className="shrink-0" icon={order.is_delivery === "balcao" ? iconVariants(LucideStore, faStore) : order.is_delivery === "retirada" ? iconVariants(LucideShoppingBag, faBagShopping) : order.is_delivery === "entrega" ? iconVariants(LucideBike, faPersonBiking) : iconVariants(LucideArmchair, faChair)} />
                                                <span className="truncate" title={order.is_delivery === "mesa" ? order.table_name_snapshot || "Mesa" : undefined}>
                                                    {order.is_delivery === "balcao" ? "Balcão" : order.is_delivery === "retirada" ? "Retirada" : order.is_delivery === "entrega" ? "Entrega" : order.table_name_snapshot || "Mesa"}
                                                </span>
                                            </span>
                                        )}
                                    </div>
                                    <p className="shrink-0 text-right text-sm panel-type-sm font-semibold panel-weight-medium text-gray-900 panel-text-primary tabular-nums whitespace-nowrap">
                                        {fmtMoney(order.total_cents)}
                                    </p>
                                </div>
                            </div>
                        ))}
                    </div>
                )}
            </div>

            <div inert={isRefreshing} className={`hidden md:block ${refreshClassName}`}>
                <DataTable rows={orders} rowKey={order => order.id} loading={isLoading} onRowClick={onViewOrder}
                    emptyMessage="Nenhum pedido encontrado com estes filtros." columns={[
                        { key: "number", label: "Pedido", render: order => <span className="font-semibold panel-weight-medium">
                            #{order.display_id || order.id.slice(0, 4)}
                        </span> },
                        { key: "customer", label: "Cliente", render: order => <div className="max-w-xs"><div className="font-medium">{customerName(order)}</div>{order.customer_address && <div className="mt-1 truncate text-xs panel-type-xs text-gray-500 panel-text-secondary" title={order.customer_address}>{order.customer_address}</div>}</div> },
                        { key: "type", label: "Tipo", render: order => <span className="inline-flex items-center gap-1 whitespace-nowrap text-gray-500 panel-text-secondary">{order.is_delivery === "balcao" ? <><PanelIcon icon={iconVariants(LucideStore, faStore)} />Balcão</> : order.is_delivery === "retirada" ? <><PanelIcon icon={iconVariants(LucideShoppingBag, faBagShopping)} />Retirada</> : order.is_delivery === "mesa" ? <><PanelIcon icon={iconVariants(LucideArmchair, faChair)} />{order.table_name_snapshot || "Mesa"}</> : order.is_delivery === "entrega" ? <><PanelIcon icon={iconVariants(LucideBike, faPersonBiking)} />Entrega</> : "—"}</span> },
                        { key: "date", label: "Data", render: order => <span className="whitespace-nowrap text-gray-500 panel-text-secondary">{fmtDate(order.created_at)}</span> },
                        { key: "total", label: "Valor", render: order => <span className="whitespace-nowrap font-medium">{fmtMoney(order.total_cents)}</span> },
                        { key: "status", label: "Situação", render: order => statusBadge(order) },
                        { key: "action", label: "", render: order => actionButtons(order) },
                    ]} />
            </div>
            <div role={showRefresh ? "status" : undefined} aria-label={showRefresh ? "Atualizando pedidos" : undefined} aria-hidden={!showRefresh}
                className={`pointer-events-none absolute inset-0 flex items-center justify-center transition-opacity duration-150 motion-reduce:transition-none ${showRefresh ? "opacity-100" : "opacity-0"}`}>
                {isRefreshing && <Loader className="!h-6 !w-6 !border-[3px]" />}
            </div>
        </Card>
    );
}
