"use client";

import { PageHeader } from "@/components/ui/SaveStatus";
import { LEGACY_CARD_METHOD, isCardAtDeliveryMethod } from "@/lib/payments/deliveryMethods";
import { useState, useEffect, useMemo, useRef } from "react";
import { supabase } from "@/lib/database/supabaseClient";
import { useCreationStore } from "@/lib/stores/restaurant-owner/creationStore"; // Store Global
import Pagination from "@/components/ui/Pagination";
import PanelFeatureCallout from "@/components/ui/PanelFeatureCallout";
import { EMPTY_HISTORY_FILTERS, HISTORY_ORDER_TYPE_FILTERS, HISTORY_PAYMENT_FILTERS, orderSearchFilter } from "@/lib/utils/orderSearch";
import { getDateRangeForDays, type DateRange } from "@/lib/utils/dateRange";
import OrdersExportButton from "@/components/restaurant-owner/exibicoes/OrdersExportButton";
import OrdersFilter from "@/components/restaurant-owner/pedidos/OrdersFilter";
import OrdersTable, { Order } from "@/components/restaurant-owner/pedidos/OrdersTable";
import OrderDetailsModal from "@/components/restaurant-owner/pedidos/OrderDetailsModal";
import CustomerDetailsModal from "@/components/restaurant-owner/clientes/CustomerDetailsModal";
import { PanelModalSlot, usePanelModalCache } from "@/components/restaurant-owner/PanelModalProvider";
import MobilePrintButton, { useMobilePrintSettings } from "@/components/restaurant-owner/pedidos/MobilePrintButton";
import CreatePanelOrderModal from "@/components/restaurant-owner/CreatePanelOrderModal";
import ConfirmModal from "@/components/ui/ConfirmModal";
import Toast from "@/components/ui/Toast";
import { NfceHistoryButton, NfceOrderSection, NfceUpgradeButton, useNfceHistory } from "@/components/restaurant-owner/pedidos/NfceHistory";
import { isFiscalChannelEnabled } from "@/lib/nfce/channels";
import ShortcutDatePicker from "@/components/ui/ShortcutDatePicker";
import CashRegister, { type CashOrder } from "@/components/restaurant-owner/pedidos/CashRegister";



const CASH_PAGE_SIZE = 1000;
const CASH_PAID_STATUSES = ["done", "paid", "preparing", "delivering"];

const cashDateToday = () => {
    const parts = new Intl.DateTimeFormat("en-US", {
        timeZone: "America/Sao_Paulo", year: "numeric", month: "2-digit", day: "2-digit",
    }).formatToParts(new Date());
    const part = (type: string) => parts.find(item => item.type === type)?.value || "";
    return [part("year"), part("month"), part("day")].join("-");
};
const cashDateOffset = (daysAgo: number) => {
    const date = new Date(cashDateToday() + "T12:00:00Z");
    date.setUTCDate(date.getUTCDate() - daysAgo);
    return date.toISOString().slice(0, 10);
};
const formatCashDate = (date: string) =>
    new Date(date + "T12:00:00Z").toLocaleDateString("pt-BR", {
        day: "2-digit", month: "long", year: "numeric", timeZone: "UTC",
    });

function summarizeCashOrders(orders: CashOrder[]) {
    let total = 0, pix = 0, card = 0, cash = 0, unspecified = 0;
    let confirmed = 0, delivery = 0, pickup = 0, salon = 0;

    for (const order of orders) {
        if (!CASH_PAID_STATUSES.includes(order.status)) continue;
        const method = order.payment_method;
        const paidOnline = method === "pix" || method === "cartao";
        if (!paidOnline && order.status !== "done") continue;

        const cents = Number(order.total_cents || 0);
        total += cents;
        confirmed++;

        if (method === "pix" || method === "pix-entrega") pix += cents;
        else if (method === "cartao" || method === LEGACY_CARD_METHOD || isCardAtDeliveryMethod(method)) card += cents;
        else if (method === "dinheiro") cash += cents;
        else unspecified += cents;

        if (order.is_delivery === "entrega") delivery++;
        else if (order.is_delivery === "retirada") pickup++;
        else if (order.is_delivery === "mesa") salon++;
    }
    return { total, pix, card, cash, unspecified, confirmed, delivery, pickup, salon };
}

function DailyCashClosing({ restaurantId, refreshKey }: {
    restaurantId: string | null;
    refreshKey: number;
}) {

    const [selectedDate, setSelectedDate] = useState<string | null>(null);
    const date = selectedDate ?? cashDateOffset(0);
    const [orders, setOrders] = useState<CashOrder[]>([]);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState("");

    useEffect(() => {
        if (!restaurantId) { setLoading(false); return; }
        let canceled = false;
        const load = async () => {
            setLoading(true);
            setError("");
            setOrders([]);
            try {
                const [year, month, day] = date.split("-").map(Number);
                const nextDate = new Date(Date.UTC(year, month - 1, day + 1)).toISOString().slice(0, 10);
                const all: CashOrder[] = [];

                while (true) {
                    const { data, error: queryError } = await supabase
                        .from("orders")
                        .select("id, display_id, created_at, status, payment_method, total_cents, is_delivery")
                        .eq("restaurant_id", restaurantId)
                        .gte("created_at", date + "T00:00:00-03:00")
                        .lt("created_at", nextDate + "T00:00:00-03:00")
                        .order("created_at", { ascending: true })
                        .order("id", { ascending: true })
                        .range(all.length, all.length + CASH_PAGE_SIZE - 1);

                    if (canceled) return;
                    if (queryError) throw queryError;
                    all.push(...((data || []) as CashOrder[]));
                    if (!data || data.length < CASH_PAGE_SIZE) break;
                }
                if (!canceled) setOrders(all);
            } catch (caught) {
                console.error("Erro ao carregar fechamento de caixa:", caught);
                if (!canceled) setError("Não foi possível carregar o fechamento de caixa.");
            } finally {
                if (!canceled) setLoading(false);
            }
        };
        void load();
        return () => { canceled = true; };
    }, [restaurantId, date, refreshKey]);

    const report = useMemo(() => summarizeCashOrders(orders), [orders]);

    return (
        <section id="fechamento-caixa" aria-labelledby="cash-closing-heading" className="space-y-4 scroll-mt-24 md:scroll-mt-8">
            {restaurantId && (
                <CashRegister
                    restaurantId={restaurantId}
                    date={date}
                    dateLabel={formatCashDate(date)}
                    orders={orders}
                    refreshKey={refreshKey}
                    report={report}
                    reportLoading={loading}
                    reportError={error}
                    dateControls={
                <ShortcutDatePicker value={{startDate:date,endDate:date}} singleDate
                    presets={[{label:"Hoje",getRange:()=>({startDate:cashDateOffset(0),endDate:cashDateOffset(0)})},{label:"Ontem",getRange:()=>({startDate:cashDateOffset(1),endDate:cashDateOffset(1)})}]}
                    onChange={range=>{if(range.startDate)setSelectedDate(range.startDate);}} />
                    }
                />
            )}
        </section>
    );
}

const PAGE_SIZE = 10;

export default function HistoricoPage() {
    const { restaurantId, setRestaurantId } = useCreationStore();
    const mobilePrint = useMobilePrintSettings(restaurantId);
    const [isLoading, setIsLoading] = useState(true);
    const [orders, setOrders] = useState<Order[]>([]);
    const [ordersRestaurantId, setOrdersRestaurantId] = useState<string | null>(null);
    const [shownRestaurantId, setShownRestaurantId] = useState<string | null>(null);

    // Paginação
    const [page, setPage] = useState(0);
    const [totalCount, setTotalCount] = useState(0);
    const [cashRefreshKey, setCashRefreshKey] = useState(0);
    const [nfceRefresh, setNfceRefresh] = useState(0);
    const [focusFiscal, setFocusFiscal] = useState(false);
    const fiscal = useNfceHistory(restaurantId, orders, nfceRefresh, isLoading);
    const fiscalIds = new Set(fiscal.notes.filter(note => Boolean(note.access_key)).map(note => note.order_id));
    const tableBusy = !restaurantId || ordersRestaurantId !== restaurantId || isLoading || (orders.length > 0 && !fiscal.ready);
    const tableHasLoaded = Boolean(restaurantId && ordersRestaurantId === restaurantId && shownRestaurantId === restaurantId);

    useEffect(() => {
        if (!tableBusy && restaurantId) setShownRestaurantId(restaurantId);
    }, [tableBusy, restaurantId]);

    const requestId = useRef(0);
    const historyTitleRef = useRef<HTMLHeadingElement>(null);
    const fullTitleRef = useRef<HTMLSpanElement>(null);
    const [shortHistoryTitle, setShortHistoryTitle] = useState(false);

    useEffect(() => {
        const heading = historyTitleRef.current;
        const fullTitle = fullTitleRef.current;
        if (!heading || !fullTitle) return;
        const update = () => setShortHistoryTitle(fullTitle.getBoundingClientRect().width > heading.getBoundingClientRect().width);
        update();
        const observer = new ResizeObserver(update);
        observer.observe(heading);
        observer.observe(fullTitle);
        return () => observer.disconnect();
    }, []);

    // Filtros
    const [search, setSearch] = useState("");
    const [searchTerm, setSearchTerm] = useState("");
    const [range, setRange] = useState<DateRange>({ startDate: "", endDate: "" });
    const [filters, setFilters] = useState(EMPTY_HISTORY_FILTERS);

    // Modal
    const [selectedOrder, setSelectedOrder] = useState<Order | null>(null);
    const [profileOrder, setProfileOrder] = useState<Order | null>(null);
    const modalCache = usePanelModalCache(restaurantId);
    const [isDetailsOpen, setIsDetailsOpen] = useState(false);
    const [editingOrder, setEditingOrder] = useState<{ id: string } | null>(null);
    const [orderToEditWithFiscal, setOrderToEditWithFiscal] = useState<Order | null>(null);
    const [orderToDelete, setOrderToDelete] = useState<Order | null>(null);
    const [isDeleting, setIsDeleting] = useState(false);
    const [toast, setToast] = useState<{ message: string; type: "success" | "error" } | null>(null);

    // 1. Inicialização (Busca ID se não tiver)
    useEffect(() => {
        const init = async () => {
            if (restaurantId) return; // Já temos ID no Zustand

            const { data: { session } } = await supabase.auth.getSession();
            if (!session) return;

            const { data: rest } = await supabase
                .from("restaurants")
                .select("id")
                .eq("user_id", session.user.id)
                .single();

            if (rest) {
                setRestaurantId(rest.id);
            }
        };
        init();
    }, [restaurantId, setRestaurantId]);

    useEffect(() => {
        const timer = window.setTimeout(() => { setSearchTerm(search); setPage(0); }, 250);
        return () => window.clearTimeout(timer);
    }, [search]);

    useEffect(() => {
        if (restaurantId) void fetchOrders(restaurantId);
        return () => { requestId.current += 1; };
    }, [restaurantId, page, searchTerm, range.startDate, range.endDate, filters]);

    // 3. Lógica de Busca
    const fetchOrders = async (restId: string) => {
        const currentRequest = ++requestId.current;
        setIsLoading(true);
        if (ordersRestaurantId && ordersRestaurantId !== restId) {
            setOrdersRestaurantId(null);
            setShownRestaurantId(null);
            setOrders([]);
            setTotalCount(0);
        }
        try {
            let query = supabase
                .from("orders")
                .select("id, display_id, created_at, customer_name, customer_phone, customer_address, status, payment_method, pix_auto_refund_status, is_delivery, table_name_snapshot, total_cents, whatsapp_chat_id", { count: 'exact' })
                .eq("restaurant_id", restId)
                .neq("status", "pending_online_payment")
                .order("created_at", { ascending: false })
                .range(page * PAGE_SIZE, (page + 1) * PAGE_SIZE - 1);

            const searchFilter = orderSearchFilter(searchTerm);
            if (searchFilter) query = query.or(searchFilter);
            if (range.startDate) query = query.gte("created_at", new Date(range.startDate + "T00:00:00").toISOString());
            if (range.endDate) query = query.lte("created_at", new Date(range.endDate + "T23:59:59.999").toISOString());

            if (filters.status) query = query.eq("status", filters.status);
            if (filters.paymentMethod) query = query.in("payment_method", HISTORY_PAYMENT_FILTERS[filters.paymentMethod]);
            if (filters.orderType) query = query.in("is_delivery", HISTORY_ORDER_TYPE_FILTERS[filters.orderType]);

            const { data, error, count } = await query;
            if (currentRequest !== requestId.current) return;
            if (error) throw error;

            setOrders(data as any[] || []);

            setTotalCount(count ?? data?.length ?? 0);

        } catch (err) {
            console.error("Erro ao buscar pedidos:", err);
        } finally {
            if (currentRequest === requestId.current) {
                setOrdersRestaurantId(restId);
                setIsLoading(false);
            }
        }
    };

    const handleViewOrder = (order: Order, fiscal = false) => {
        setFocusFiscal(fiscal);
        setSelectedOrder(order);
        setIsDetailsOpen(true);
    };

    // Callback chamado quando o modal altera status
    const handleOrderUpdate = () => {
        modalCache?.invalidateOrders();
        setCashRefreshKey(value => value + 1);
        if (restaurantId) fetchOrders(restaurantId);
    };

    const handleEditOrder = (order: Order) => {
        setIsDetailsOpen(false);
        const note = fiscal?.notes.find(note => note.order_id === order.id && note.status !== "rejected");
        if (note) setOrderToEditWithFiscal(order);
        else setEditingOrder({ id: order.id });
    };

    const handleDeleteOrder = async () => {
        if (!restaurantId || !orderToDelete || isDeleting) return;
        setIsDeleting(true);
        try {
            const { data: { session } } = await supabase.auth.getSession();
            if (!session?.access_token) throw new Error("Sessão inválida ou expirada.");

            const response = await fetch(`/api/orders/${orderToDelete.id}`, {
                method: "DELETE",
                headers: {
                    Authorization: `Bearer ${session.access_token}`,
                    "Content-Type": "application/json",
                },
                body: JSON.stringify({ restaurant_id: restaurantId }),
            });
            const result = await response.json().catch(() => null);
            if (!response.ok) throw new Error(result?.error || "Não foi possível excluir o pedido.");

            modalCache?.invalidateOrders();
            setOrderToDelete(null);
            setToast({ message: "Pedido excluído.", type: "success" });
            setCashRefreshKey(value => value + 1);
            if (page > 0 && orders.length === 1) {
                setPage(page - 1);
            } else {
                await fetchOrders(restaurantId);
            }
        } catch (error) {
            setToast({
                message: error instanceof Error ? error.message : "Não foi possível excluir o pedido.",
                type: "error",
            });
        } finally {
            setIsDeleting(false);
        }
    };

    return (
        <div id="visao-geral" className="max-w-7xl 2xl:max-w-9xl mx-auto pb-20 space-y-8 panel-section-spacing px-4 sm:px-6 pt-8 scroll-mt-24 md:scroll-mt-8">
            <PageHeader
                title={<>
                    <span ref={fullTitleRef} aria-hidden="true" className="invisible absolute left-0 top-0 w-max whitespace-nowrap">Histórico de Pedidos</span>
                    {shortHistoryTitle ? "Histórico" : "Histórico de Pedidos"}
                </>}
                titleProps={{ ref: historyTitleRef, "aria-label": "Histórico de Pedidos", className: "relative min-w-0 overflow-hidden whitespace-nowrap text-3xl panel-type-3xl font-bold panel-weight-medium text-gray-900 panel-text-primary" }}
                rowClassName="flex flex-wrap items-center justify-between gap-3"
                titleContainerClassName="min-w-0 flex-[1_1_9rem]"
                actionsClassName="flex max-w-full items-center gap-2 whitespace-nowrap max-[360px]:[&_button]:px-1.5"
                actions={restaurantId && <>
                    <OrdersExportButton key={restaurantId} restaurantId={restaurantId} variant="secondary"
                        currentRange={range.startDate && range.endDate ? range : getDateRangeForDays(7)} />
                    <NfceHistoryButton restaurant={restaurantId} history={fiscal}
                        onPaid={() => setNfceRefresh(value => value + 1)} />
                </>}
            />

            <OrdersFilter
                search={search} onSearchChange={setSearch}
                range={range} onRangeChange={value => { setRange(value); setPage(0); }}
                filters={filters} onFiltersChange={value => { setFilters(value); setPage(0); }}
            />

            <OrdersTable
                orders={orders}
                isLoading={tableBusy && !tableHasLoaded}
                isRefreshing={tableBusy && tableHasLoaded}
                reserveFiscalSpace={fiscal.archive || (fiscal.plus === true && fiscal.enabled && orders.some(order => isFiscalChannelEnabled(fiscal.channels, order.is_delivery)))}
                onViewOrder={handleViewOrder}
                onViewProfile={setProfileOrder}
                onEditOrder={handleEditOrder}
                onViewFiscal={order => handleViewOrder(order, true)}
                showFiscalActions={order => fiscalIds.has(order.id) || (fiscal.plus === true && fiscal.enabled && isFiscalChannelEnabled(fiscal.channels, order.is_delivery))}
                fiscalIds={fiscalIds}
                fiscalPlus={fiscal.plus}
                restaurantId={restaurantId}
                onPaid={() => setNfceRefresh(value => value + 1)}
                onDeleteOrder={setOrderToDelete}
            />

            {(totalCount > 0 || page > 0) && <Pagination page={page} pageCount={Math.ceil(totalCount / PAGE_SIZE)} onChange={setPage} disabled={isLoading} />}

            <DailyCashClosing restaurantId={restaurantId} refreshKey={cashRefreshKey} />

            <PanelFeatureCallout feature="vendas-ia" />

            <ConfirmModal
                open={orderToDelete !== null}
                onClose={() => { if (!isDeleting) setOrderToDelete(null); }}
                onConfirm={() => void handleDeleteOrder()}
                title="Excluir pedido?"
                description={`O pedido #${orderToDelete?.display_id || orderToDelete?.id.slice(0, 4) || ""} será removido permanentemente do histórico e das métricas. A exclusão não reembolsa pagamentos.`}
                confirmLabel="Excluir pedido"
                isLoading={isDeleting}
                variant="danger"
            />

            <ConfirmModal
                open={orderToEditWithFiscal !== null}
                onClose={() => setOrderToEditWithFiscal(null)}
                onConfirm={() => {
                    if (orderToEditWithFiscal) setEditingOrder({ id: orderToEditWithFiscal.id });
                    setOrderToEditWithFiscal(null);
                }}
                title="Editar pedido com NFC-e?"
                description="Editar o pedido não altera a NFC-e emitida. Se precisar corrigir a nota, verifique se ainda é possível cancelá-la e emitir outra."
                confirmLabel="Continuar edição"
                variant="primary"
            />

            {toast && <Toast eventKey={toast} message={toast.message} type={toast.type} onClose={() => setToast(null)} />}

            <PanelModalSlot kind="order" open={isDetailsOpen}>
            <OrderDetailsModal key={selectedOrder?.id}
                isOpen={isDetailsOpen}
                onClose={() => setIsDetailsOpen(false)}
                order={selectedOrder}
                mobilePrintAction={mobilePrint?.enabled && restaurantId && selectedOrder && <MobilePrintButton restaurantId={restaurantId} orderId={selectedOrder.id} settings={mobilePrint} />}
                fiscalSection={isDetailsOpen && restaurantId && selectedOrder && (
                    fiscal.plus === true ? (
                        fiscal.detailsReady ? <NfceOrderSection key={selectedOrder.id} order={selectedOrder} restaurant={restaurantId}
                            note={fiscal.notes.find(note => note.order_id === selectedOrder.id)} configured={fiscal.configured} channels={fiscal.channels}
                            hasDeliveryCpf={fiscal.identifiedDeliveryOrders?.includes(selectedOrder.id) === true}
                            focus={focusFiscal} onChange={() => setNfceRefresh(value => value + 1)} /> : (
                            <section className="space-y-1.5">
                                <h4 className="text-base panel-type-base 2xl:text-lg font-medium text-gray-900 panel-text-primary">Nota fiscal (NFC-e)</h4>
                                <p className="text-xs panel-type-xs text-gray-600 panel-text-secondary">{fiscal.error ? "Não foi possível carregar a nota fiscal." : "Carregando nota fiscal…"}</p>
                            </section>
                        )
                    ) : fiscal.plus === false ? (
                        <section className="space-y-1.5">
                            <h4 className="text-base panel-type-base 2xl:text-lg font-medium text-gray-900 panel-text-primary">Nota fiscal (NFC-e)</h4>
                            <NfceUpgradeButton compact restaurant={restaurantId} onPaid={() => setNfceRefresh(value => value + 1)} />
                        </section>
                    ) : null
                )}
                onOrderUpdate={handleOrderUpdate}
                onDeleteOrder={(order) => { setIsDetailsOpen(false); setOrderToDelete(order); }}
                onEditOrder={handleEditOrder}
            />
            </PanelModalSlot>
            {restaurantId && profileOrder && <PanelModalSlot kind="customer" open>
                <CustomerDetailsModal key={profileOrder.customer_phone || profileOrder.id} restaurantId={restaurantId}
                    selected={{ name: profileOrder.customer_name, phone: profileOrder.customer_phone || null, chatId: profileOrder.whatsapp_chat_id || undefined }}
                    open onClose={() => setProfileOrder(null)} />
            </PanelModalSlot>}
            {restaurantId && (
                <CreatePanelOrderModal
                    isOpen={editingOrder !== null}
                    onClose={() => setEditingOrder(null)}
                    restaurantId={restaurantId}
                    editingOrder={editingOrder}
                    onCreated={async () => { setEditingOrder(null); handleOrderUpdate(); }}
                />
            )}
        </div>
    );
}
