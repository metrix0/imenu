"use client";

import { getStaffPanelAccess, staffAuthorization, staffPanelLink, staffRead, subscribeStaffOrders, type StaffPanelAccess } from "@/lib/auth/staffAccessClient";
import { forwardRef, useCallback, useEffect, useImperativeHandle, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { PanelIcon } from "@/components/ui/PanelIcon";

import Button from "@/components/ui/Button";
import StaffOwnerNotice from "@/components/restaurant-owner/pedidos/StaffOwnerNotice";
import Card from "@/components/ui/Card";
import ConfirmModal from "@/components/ui/ConfirmModal";
import Loader from "@/components/ui/Loader";
import Toast from "@/components/ui/Toast";
import OrderDetailsModal from "@/components/restaurant-owner/pedidos/OrderDetailsModal";
import CreatePanelOrderModal from "@/components/restaurant-owner/CreatePanelOrderModal";
import { supabase } from "@/lib/database/supabaseClient";
import { ArrowLeft as LucideArrowLeft, ConciergeBell as LucideConciergeBell, Link as LucideLink, Armchair as LucideArmchair, Eye as LucideEye, Pencil as LucidePencil, Plus as LucidePlus } from "lucide-react";

type RestaurantTable = {
    id: string;
    name: string;
    public_token: string;
    position: number;
};

type WaiterOrder = {
    id: string;
    display_id: number | null;
    created_at: string;
    customer_name: string | null;
    status: string;
    total_cents: number;
    payment_method: string | null;
    is_delivery: string | null;
    table_id: string | null;
    table_name_snapshot: string | null;
    order_items: Array<{
        name: string;
        quantity: number;
        price_cents: number;
    }>;
};

const OPEN_ORDER_STATUSES = [
    "paid",
    "pending_physical_payment",
    "preparing",
    "delivering",
];

const STATUS_LABELS: Record<string, string> = {
    paid: "Pendente",
    pending_physical_payment: "Pendente",
    preparing: "Preparando",
    delivering: "Pronto",
};

function formatMoney(cents: number): string {
    return (Number(cents) / 100).toLocaleString("pt-BR", {
        style: "currency",
        currency: "BRL",
    });
}

function formatTime(value: string): string {
    return new Date(value).toLocaleTimeString("pt-BR", {
        hour: "2-digit",
        minute: "2-digit",
    });
}

function statusClasses(status: string): string {
    if (status === "preparing") {
        return "bg-blue-50 text-blue-700";
    }
    if (status === "delivering") {
        return "bg-green-50 text-green-700";
    }
    return "bg-amber-50 text-amber-700";
}

type WaiterOrderModalHandle = {
    open: (table: RestaurantTable, order?: { id: string }) => void;
};

const WaiterOrderModal = forwardRef<WaiterOrderModalHandle, {
    restaurantId: string;
    staffToken?: string;
    onCreated: () => Promise<void>;
}>(function WaiterOrderModal({ restaurantId, staffToken, onCreated }, ref) {
    const [session, setSession] = useState<{ table: RestaurantTable; editingOrder: { id: string } | null } | null>(null);
    const [open, setOpen] = useState(false);

    useImperativeHandle(ref, () => ({
        open: (table, order) => {
            setSession({ table, editingOrder: order ?? null });
            setOpen(true);
        },
    }), []);

    useEffect(() => {
        if (open || !session) return;
        // Preserve the selected table while the standard modal completes its exit.
        const timer = window.setTimeout(() => setSession(null), 250);
        return () => window.clearTimeout(timer);
    }, [open, session]);

    return (
        <CreatePanelOrderModal
            isOpen={open}
            onClose={() => setOpen(false)}
            restaurantId={restaurantId}
            staffToken={staffToken}
            editingOrder={session?.editingOrder ?? null}
            fixedTableId={session?.table.id}
            fixedTable={session?.table}
            onCreated={async () => {
                setOpen(false);
                await onCreated();
            }}
        />
    );
});

export default function GarcomPage() {
    const router = useRouter();
    const [access, setAccess] = useState<StaffPanelAccess | null>(null);
    const accessRef = useRef<StaffPanelAccess | null>(null);
    const restaurant = access?.restaurant ?? null;
    const staffToken = access && !access.isOwner ? access.token : undefined;
    const [tables, setTables] = useState<RestaurantTable[]>([]);
    const [orders, setOrders] = useState<WaiterOrder[]>([]);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState<string | null>(null);
    const [linkCopied, setLinkCopied] = useState(false);
    const [selectedOrder, setSelectedOrder] = useState<any | null>(null);
    const [orderDetailsOpen, setOrderDetailsOpen] = useState(false);
    const [tableToFinalize, setTableToFinalize] = useState<RestaurantTable | null>(null);
    const [finishingTable, setFinishingTable] = useState(false);
    const orderModalRef = useRef<WaiterOrderModalHandle>(null);
    const [orderToDelete, setOrderToDelete] = useState<{ id: string; display_id: number } | null>(null);
    const [isDeleting, setIsDeleting] = useState(false);
    const [toast, setToast] = useState<{ message: string; type: "success" | "error" } | null>(null);

    const requestRef = useRef(0);
    const loadData = useCallback(async (showLoader = true) => {
        const request = ++requestRef.current;
        if (showLoader) setLoading(true);
        setError(null);

        try {
            const panelAccess = accessRef.current ?? await getStaffPanelAccess("garcom");
            if (!panelAccess) {
                router.replace("/restaurante/login?next=/garcom");
                return;
            }
            accessRef.current = panelAccess;
            const restaurantData = panelAccess.restaurant;
            if (!restaurantData.id || !restaurantData.url_slug) throw new Error("Restaurante não encontrado.");

            const [tablesResult, ordersResult] = !panelAccess.isOwner
                ? await staffRead<{ tables: RestaurantTable[]; orders: WaiterOrder[] }>(panelAccess.token, "garcom", "orders")
                    .then(({ data, error }) => [{ data: data?.tables, error }, { data: data?.orders, error }] as const)
                : await Promise.all([
                supabase
                    .from("restaurant_tables")
                    .select("id, name, public_token, position")
                    .eq("restaurant_id", restaurantData.id)
                    .eq("is_active", true)
                    .order("position", { ascending: true })
                    .order("created_at", { ascending: true }),
                supabase
                    .from("orders")
                    .select(
                        "id, display_id, created_at, customer_name, status, total_cents, payment_method, is_delivery, table_id, table_name_snapshot, order_items(name, quantity, price_cents)"
                    )
                    .eq("restaurant_id", restaurantData.id)
                    .eq("is_delivery", "mesa")
                    .in("status", OPEN_ORDER_STATUSES)
                    .order("created_at", { ascending: false })
                    .limit(100),
            ]);

            if (request !== requestRef.current) return;
            if (tablesResult.error) throw tablesResult.error;
            if (ordersResult.error) throw ordersResult.error;

            setAccess(panelAccess);
            setTables((tablesResult.data as RestaurantTable[]) || []);
            setOrders((ordersResult.data as WaiterOrder[]) || []);
        } catch (caught) {
            if (request !== requestRef.current) return;
            console.error("Erro ao carregar página do garçom:", caught);
            setError(
                caught instanceof Error
                    ? caught.message
                    : "Não foi possível carregar as mesas."
            );
        } finally {
            if (showLoader) setLoading(false);
        }
    }, [router]);

    useEffect(() => {
        void loadData();
    }, [loadData]);

    const restaurantId = restaurant?.id;
    useEffect(() => {
        if (!restaurantId) return;
        return subscribeStaffOrders(restaurantId, () => loadData(false));
    }, [restaurantId, loadData]);

    const ordersByTable = useMemo(() => {
        const grouped = new Map<string, WaiterOrder[]>();

        for (const order of orders) {
            if (!order.table_id) continue;
            const current = grouped.get(order.table_id) || [];
            current.push(order);
            grouped.set(order.table_id, current);
        }

        return grouped;
    }, [orders]);

    const addOrder = (table: RestaurantTable) => {
        orderModalRef.current?.open(table);
    };

    const deleteOrder = async () => {
        if (!restaurant || !orderToDelete || isDeleting) return;
        setIsDeleting(true);
        setError(null);
        try {
            const authorization = await staffAuthorization(staffToken);
            const response = await fetch(`/api/orders/${orderToDelete.id}`, {
                method: "DELETE",
                headers: { Authorization: authorization, "Content-Type": "application/json" },
                body: JSON.stringify({ restaurant_id: restaurant.id }),
            });
            const result = await response.json().catch(() => null);
            if (!response.ok) throw new Error(result?.error || "Não foi possível excluir o pedido.");
            setOrderToDelete(null);
            setToast({ message: "Pedido excluído.", type: "success" });
            await loadData(false);
        } catch (caught) {
            setToast({ message: caught instanceof Error ? caught.message : "Não foi possível excluir o pedido.", type: "error" });
        } finally {
            setIsDeleting(false);
        }
    };

    const finalizeTable = async () => {
        if (!tableToFinalize) return;

        const tableOrders = ordersByTable.get(tableToFinalize.id) || [];
        if (!tableOrders.length) {
            setTableToFinalize(null);
            return;
        }

        setFinishingTable(true);
        setError(null);

        try {
            const authorization = await staffAuthorization(staffToken);
            await Promise.all(
                tableOrders.map(async (order) => {
                    const response = await fetch(`/api/orders/${order.id}/status-order`, {
                        method: "PATCH",
                        headers: { "Content-Type": "application/json", Authorization: authorization },
                        body: JSON.stringify({ status: "done" }),
                    });

                    if (!response.ok) {
                        const payload = await response.json().catch(() => null);
                        throw new Error(payload?.error || "Não foi possível finalizar a mesa.");
                    }
                })
            );

            setTableToFinalize(null);
            await loadData(false);
        } catch (caught) {
            console.error("Erro ao finalizar mesa:", caught);
            setError(
                caught instanceof Error
                    ? caught.message
                    : "Não foi possível finalizar a mesa."
            );
            await loadData(false);
        } finally {
            setFinishingTable(false);
        }
    };

    const copyWaiterLink = async () => {
        if (!access) return;
        await navigator.clipboard.writeText(staffPanelLink("garcom", access.token));
        setLinkCopied(true);
        window.setTimeout(() => setLinkCopied(false), 2000);
    };

    const finalizingOrdersCount = tableToFinalize
        ? (ordersByTable.get(tableToFinalize.id) || []).length
        : 0;

    if (loading) {
        return (
            <div className="flex min-h-screen items-center justify-center bg-gray-50 panel-bg-canvas">
                <Loader />
            </div>
        );
    }

    if (!restaurant) {
        return (
            <main className="min-h-screen bg-gray-50 panel-bg-canvas px-4 py-8 sm:px-6">
                <div className="mx-auto max-w-3xl">
                    {error && (
                        <Card className="mt-6 text-center !shadow-none">
                            <p className="text-sm panel-type-sm text-gray-600 panel-text-secondary">{error}</p>
                        </Card>
                    )}
                </div>
            </main>
        );
    }

    return (
        <main className="min-h-screen bg-gray-50 panel-bg-canvas px-4 pb-16 pt-6 sm:px-6 sm:pt-8">
            <div className="mx-auto max-w-6xl">
                {access?.isOwner && <Link
                    href="/painel/mesas"
                    className="inline-flex items-center gap-2 text-sm panel-type-sm text-gray-600 panel-text-secondary hover:text-brand"
                >
                    <PanelIcon icon={LucideArrowLeft} />
                    Voltar para painel
                </Link>}

                <div className="mb-6 mt-5">
                    <div className="flex flex-wrap items-center gap-3">
                        <h1 className="flex items-center gap-3 text-3xl panel-type-3xl font-bold panel-weight-medium text-gray-900 panel-text-primary">
                            <PanelIcon icon={LucideConciergeBell} className="text-brand panel-accent" />
                            Garçom
                        </h1>
                        <button
                            type="button"
                            onClick={() => void copyWaiterLink()}
                            aria-label="Copiar link do painel garçom"
                            title="Copiar link"
                            className="flex h-8 w-8 cursor-pointer items-center justify-center rounded-lg panel-radius-card text-gray-400 transition-colors hover:bg-gray-100 hover:text-brand"
                        >
                            <PanelIcon icon={LucideLink} />
                        </button>
                        {linkCopied && (
                            <span className="text-sm panel-type-sm font-medium text-brand panel-accent">
                                Link copiado
                            </span>
                        )}
                    </div>
                    <p className="mt-1 text-sm panel-type-sm text-gray-500 panel-text-secondary">
                        {restaurant.name || "Restaurante"}
                    </p>
                </div>

                {access?.isOwner && <StaffOwnerNotice onCopy={copyWaiterLink} copied={linkCopied} />}

                {error && (
                    <div className="mb-5 rounded-lg panel-radius-card border panel-control-border border-red-200 bg-red-50 px-4 py-3 text-sm panel-type-sm text-red-700">
                        {error}
                    </div>
                )}

                {tables.length === 0 ? (
                    <Card className="text-center !shadow-none">
                        <div className="py-8 text-sm panel-type-sm text-gray-500 panel-text-secondary">
                            Nenhuma mesa cadastrada.
                        </div>
                    </Card>
                ) : (
                    <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
                        {tables.map((table) => {
                            const tableOrders = ordersByTable.get(table.id) || [];

                            return (
                                <Card
                                    key={table.id}
                                    className="flex flex-col !shadow-none"
                                >
                                    <div className="flex items-center justify-between gap-3 pb-4">
                                        <div className="flex min-w-0 items-center gap-3">
                                            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl panel-radius-card bg-brand/10 text-brand panel-accent">
                                                <PanelIcon icon={LucideArmchair} />
                                            </span>
                                            <div className="min-w-0">
                                                <h2 className="truncate font-bold panel-weight-medium text-gray-900 panel-text-primary">
                                                    {table.name}
                                                </h2>
                                                <p className="text-xs panel-type-xs text-gray-500 panel-text-secondary">
                                                    {tableOrders.length === 0
                                                        ? "Sem pedidos em aberto"
                                                        : `${tableOrders.length} ${
                                                              tableOrders.length === 1
                                                                  ? "pedido em aberto"
                                                                  : "pedidos em aberto"
                                                          }`}
                                                </p>
                                            </div>
                                        </div>
                                    </div>

                                    <div className="flex-1 py-4">
                                        {tableOrders.length === 0 ? (
                                            <p className="py-3 text-center text-sm panel-type-sm text-gray-400">
                                                Nenhum pedido nesta mesa.
                                            </p>
                                        ) : (
                                            <div className="space-y-3">
                                                {tableOrders.map((order) => (
                                                    <Card
                                                        key={order.id}
                                                        className="!p-3 !shadow-none"
                                                    >
                                                        <div className="flex items-start justify-between gap-3">
                                                            <div className="min-w-0">
                                                                <div className="flex flex-wrap items-center gap-2">
                                                                    <span className="text-sm panel-type-sm font-bold panel-weight-medium text-gray-900 panel-text-primary">
                                                                        #{order.display_id || order.id.slice(0, 4)}
                                                                    </span>
                                                                    <span
                                                                        className={`rounded-full px-2 py-0.5 text-[11px] font-semibold panel-weight-medium ${statusClasses(
                                                                            order.status
                                                                        )}`}
                                                                    >
                                                                        {STATUS_LABELS[order.status] || order.status}
                                                                    </span>
                                                                </div>
                                                                <p className="mt-1 truncate text-sm panel-type-sm text-gray-700">
                                                                    {order.customer_name || "Cliente"}
                                                                </p>
                                                            </div>
                                                            <div className="flex shrink-0 items-start gap-2">
                                                                <div className="text-right">
                                                                    <p className="text-sm panel-type-sm font-semibold panel-weight-medium text-gray-900 panel-text-primary">
                                                                        {formatMoney(order.total_cents)}
                                                                    </p>
                                                                    <p className="mt-1 text-xs panel-type-xs text-gray-400">
                                                                        {formatTime(order.created_at)}
                                                                    </p>
                                                                </div>
                                                                <Button
                                                                    type="button"
                                                                    variant="secondary"
                                                                    className="h-9 w-9 shrink-0 px-0"
                                                                    onClick={() => {
                                                                        setSelectedOrder(order);
                                                                        setOrderDetailsOpen(true);
                                                                    }}
                                                                    title="Ver detalhes do pedido"
                                                                    aria-label={`Ver detalhes do pedido #${order.display_id || order.id.slice(0, 4)}`}
                                                                >
                                                                    <PanelIcon icon={LucideEye} />
                                                                </Button>
                                                                <Button
                                                                    type="button"
                                                                    variant="secondary"
                                                                    className="h-9 w-9 shrink-0 px-0"
                                                                    onClick={() => orderModalRef.current?.open(table, { id: order.id })}
                                                                    title="Editar pedido"
                                                                    aria-label={`Editar pedido #${order.display_id || order.id.slice(0, 4)}`}
                                                                >
                                                                    <PanelIcon icon={LucidePencil} />
                                                                </Button>
                                                            </div>
                                                        </div>

                                                        {order.order_items?.length > 0 && (
                                                            <div className="mt-3 space-y-2 border-t border-gray-100 panel-border-standard pt-3">
                                                                {order.order_items.map((item, index) => (
                                                                    <div
                                                                        key={`${order.id}-item-${index}`}
                                                                        className="flex min-w-0 items-start justify-between gap-3 text-sm panel-type-sm"
                                                                    >
                                                                        <div className="flex min-w-0 gap-2">
                                                                            <span className="shrink-0 font-bold panel-weight-medium text-gray-900 panel-text-primary">
                                                                                {item.quantity}x
                                                                            </span>
                                                                            <span className="min-w-0 break-words text-gray-700">
                                                                                {item.name}
                                                                            </span>
                                                                        </div>
                                                                        <span className="shrink-0 whitespace-nowrap text-gray-500 panel-text-secondary">
                                                                            {formatMoney(item.price_cents * item.quantity)}
                                                                        </span>
                                                                    </div>
                                                                ))}
                                                            </div>
                                                        )}
                                                    </Card>
                                                ))}
                                            </div>
                                        )}
                                    </div>

                                    <div className="space-y-2">
                                        <Button
                                            type="button"
                                            className="w-full"
                                            onClick={() => addOrder(table)}
                                        >
                                            <PanelIcon icon={LucidePlus} className="mr-2" />
                                            Adicionar pedido
                                        </Button>
                                        <Button
                                            type="button"
                                            variant="secondary"
                                            className="w-full"
                                            disabled={tableOrders.length === 0}
                                            onClick={() => setTableToFinalize(table)}
                                        >
                                            Finalizar Mesa
                                        </Button>
                                    </div>
                                </Card>
                            );
                        })}
                    </div>
                )}
            </div>

            {toast && <Toast message={toast.message} type={toast.type} onClose={() => setToast(null)} />}

            <OrderDetailsModal
                isOpen={orderDetailsOpen}
                onClose={() => setOrderDetailsOpen(false)}
                order={selectedOrder}
                staffToken={staffToken}
                staffPanel="garcom"
                onOrderUpdate={() => void loadData(false)}
                onEditOrder={(order) => {
                    const table = tables.find(table => table.id === selectedOrder?.table_id);
                    if (!table) return;
                    setOrderDetailsOpen(false);
                    orderModalRef.current?.open(table, { id: order.id });
                }}
                onDeleteOrder={(order) => { setOrderDetailsOpen(false); setOrderToDelete(order); }}
            />

            <WaiterOrderModal
                ref={orderModalRef}
                restaurantId={restaurant.id}
                staffToken={staffToken}
                onCreated={() => loadData(false)}
            />

            <ConfirmModal
                open={orderToDelete !== null}
                onClose={() => { if (!isDeleting) setOrderToDelete(null); }}
                onConfirm={() => void deleteOrder()}
                title="Excluir pedido?"
                description={`O pedido #${orderToDelete?.display_id || orderToDelete?.id.slice(0, 4) || ""} será removido permanentemente do histórico e das métricas. A exclusão não reembolsa pagamentos.`}
                confirmLabel="Excluir pedido"
                isLoading={isDeleting}
                variant="danger"
            />

            <ConfirmModal
                open={Boolean(tableToFinalize)}
                onClose={() => {
                    if (!finishingTable) setTableToFinalize(null);
                }}
                onConfirm={() => void finalizeTable()}
                title={`Finalizar ${tableToFinalize?.name || "mesa"}?`}
                description={`Os ${finalizingOrdersCount} ${finalizingOrdersCount === 1 ? "pedido em aberto será marcado como concluído" : "pedidos em aberto serão marcados como concluídos"}.`}
                confirmLabel="Finalizar Mesa"
                isLoading={finishingTable}
            />
        </main>
    );
}
