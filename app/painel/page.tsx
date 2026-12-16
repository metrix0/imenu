// app/painel/page.tsx
"use client";

import ScrollLoading from "@/components/ui/ScrollLoading";
import { PanelModalSlot, usePanelModalCache } from "@/components/restaurant-owner/PanelModalProvider";
import { forwardRef, useCallback, useEffect, useImperativeHandle, useLayoutEffect, useRef, useState } from "react";
import { supabase } from "@/lib/database/supabaseClient"; // Ajustado para o seu import padrão
import { useCreationStore, useRestaurantPlus } from "@/lib/stores/restaurant-owner/creationStore"; // Ajustado para o seu import padrão
import { PageLoader } from "@/components/ui/Loader";
import { PageHeader } from "@/components/ui/SaveStatus";
import Toast from "@/components/ui/Toast";
import Button from "@/components/ui/Button";
import Badge from "@/components/ui/Badge";
import Dropdown from "@/components/ui/Dropdown";
import Input from "@/components/ui/Input";
import { CollapsibleContent } from "@/components/ui/CollapsibleSection";
import { PanelIcon } from "@/components/ui/PanelIcon";
import { Inbox, Bell as LucideBell, BellOff as LucideBellOff, Plus as LucidePlus, Armchair as LucideArmchair, Share2 as LucideShare2, Filter as LucideFilter, Search } from "lucide-react";
import { useRouter } from "next/navigation";
import { hasOwnerPushSubscription } from "@/lib/push/client";

import OrderCard, {
    OrderData,
} from "@/components/restaurant-owner/OrderCard"; // Ajustado imports
import ShareMenuModal from "@/components/restaurant-owner/ShareMenuModal";
import { OrderWhatsAppConversationModal } from "@/components/restaurant-owner/clientes/WhatsAppInbox";
import { useModalExitSnapshot } from "@/components/ui/Modal";
import CustomerDetailsModal from "@/components/restaurant-owner/clientes/CustomerDetailsModal";
import OrderDetailsModal from "@/components/restaurant-owner/pedidos/OrderDetailsModal";
import MobilePrintButton, { useMobilePrintSettings } from "@/components/restaurant-owner/pedidos/MobilePrintButton";
import CreatePanelOrderModal from "@/components/restaurant-owner/CreatePanelOrderModal";
import TablesOrdersModal from "@/components/restaurant-owner/mesas/TablesOrdersModal";
import {
    ORDER_REALTIME_EVENT,
    useOrderSound,
} from "@/components/restaurant-owner/OrderSoundProvider";


const ORDER_FILTERS = [
    { value: "all", label: "Todos", badge: "neutral" },
    { value: "new", label: "Novos", badge: "warning" },
    { value: "preparing", label: "Em preparo", badge: "info" },
    { value: "delivering", label: "Em entrega", badge: "purple" },
] as const;
type OrderFilter = typeof ORDER_FILTERS[number]["value"];

function matchesOrderFilter(order: OrderData, filter: OrderFilter) {
    if (filter === "all") return true;
    if (filter === "new") return order.status === "paid" || order.status === "pending_physical_payment";
    return order.status === filter;
}

function normalizeOrderSearch(value: string) {
    return value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();
}

function matchesOrderSearch(order: OrderData, term: string) {
    if (!term) return true;
    const number = String(order.display_id || order.id.slice(0, 4)).toLowerCase();
    const digits = term.replace(/\D/g, "");
    return [order.customer_name, order.table_name_snapshot || (order.is_delivery === "mesa" ? "Mesa" : "")]
        .some(value => normalizeOrderSearch(value || "").includes(term))
        || number.includes(term.replace(/^#(?=.)/, ""))
        || Boolean(digits && /^[\d\s()+.-]+$/.test(term) && order.customer_phone?.replace(/\D/g, "").includes(digits));
}

type PanelOrderModalHandle = { open: (order?: { id: string }) => void };

const PanelOrderModal = forwardRef<PanelOrderModalHandle, {
    restaurantId: string;
    onCreated: () => Promise<void>;
}>(function PanelOrderModal({ restaurantId, onCreated }, ref) {
    const [isOpen, setIsOpen] = useState(false);
    const [editingOrder, setEditingOrder] = useState<{ id: string } | null>(null);

    useImperativeHandle(ref, () => ({
        open: (order) => {
            setEditingOrder(order ?? null);
            setIsOpen(true);
        },
    }), []);

    return (
        <CreatePanelOrderModal
            isOpen={isOpen}
            onClose={() => setIsOpen(false)}
            editingOrder={editingOrder}
            restaurantId={restaurantId}
            onCreated={async () => {
                setIsOpen(false);
                await onCreated();
            }}
        />
    );
});

export default function PainelPedidosAtivosPage() {
    const router = useRouter();
    const [isLoading, setIsLoading] = useState(true);
    const [pushEnabled, setPushEnabled] = useState<boolean | null>(null);

    // 1. Recupera ID do Store Global para acesso imediato
    const {
        restaurantId,
        setRestaurantId,
        setRestaurantSlug,
        restaurantSlug,
    } = useCreationStore();

    const conversationPlus = useRestaurantPlus(restaurantId);
    const modalCache = usePanelModalCache(restaurantId);
    const mobilePrint = useMobilePrintSettings(restaurantId);
    const [orders, setOrders] = useState<OrderData[]>([]);
    const [orderFilter, setOrderFilter] = useState<OrderFilter>("all");
    const [search, setSearch] = useState("");
    const [mobileFiltersOpen, setMobileFiltersOpen] = useState(false);
    const [ordersLoadStatus, setOrdersLoadStatus] = useState<"pending" | "loaded" | "failed">("pending");
    const [courierError, setCourierError] = useState<{ id: number; message: string } | null>(null);
    const showCourierError = (message: string) => setCourierError({ id: Date.now(), message });
    const [isShareModalOpen, setIsShareModalOpen] = useState(false);
    const [isTablesModalOpen, setIsTablesModalOpen] = useState(false);
    const [hasMesasAccess, setHasMesasAccess] = useState(false);

    // Novo: Estado para detalhes do pedido
    const [selectedOrder, setSelectedOrder] = useState<any | null>(null);
    const [isDetailsOpen, setIsDetailsOpen] = useState(false);
    const [conversationOrderId, setConversationOrderId] = useState<string | null>(null);
    const retainedConversationOrderId = useModalExitSnapshot(Boolean(conversationOrderId), conversationOrderId);
    const [profileOrder, setProfileOrder] = useState<OrderData | null>(null);
    const retainedProfileOrder = useModalExitSnapshot(Boolean(profileOrder), profileOrder);
    const { soundEnabled, enableSound } = useOrderSound();
    const soundPromptContentRef = useRef<HTMLSpanElement>(null);
    const [soundPromptWidth, setSoundPromptWidth] = useState<number>();

    useLayoutEffect(() => {
        const content = soundPromptContentRef.current;
        if (!content) return;
        const measure = () => {
            const width = content.getBoundingClientRect().width;
            if (width > 0) setSoundPromptWidth(width);
        };
        measure();
        const observer = new ResizeObserver(measure);
        observer.observe(content);
        return () => observer.disconnect();
    }, [restaurantId]);
    const orderModalRef = useRef<PanelOrderModalHandle>(null);

    // --- FETCH ORDERS ---
    const fetchOrders = useCallback(async (restId: string) => {
        const { data, error } = await supabase
            .from("orders")
            .select(`
      *,
      order_items (
        id,
        item_id,
        pizza,
        quantity,
        price_cents,
        name,
        observation,
        total_cents,
        order_item_subitems (
          id,
          subitem_id,
          name,
          price_cents,
          quantity
        )
      )
    `)
            .eq("restaurant_id", restId)
            .in("status", [
                "paid",
                "pending_physical_payment",
                "preparing",
                "delivering",
            ])
            .order("created_at", { ascending: false });

        if (error) {
            console.error("Erro ao buscar pedidos:", error);
            setOrdersLoadStatus(status => status === "loaded" ? status : "failed");
            return;
        }

        setOrders((data as any[]) || []);
        setOrdersLoadStatus("loaded");
    }, []);

    const fetchMesasAccess = async (_restId: string) => {
        setHasMesasAccess(true);
    };

    const handleViewOrder = (order: OrderData) => {
        setSelectedOrder(order);
        setIsDetailsOpen(true);
    };

    // --- INIT ---
    useEffect(() => {
        const init = async () => {
            // CENÁRIO A: Já temos o ID no Zustand (Navegação interna)
            if (restaurantId) {
                const ordersRequest = fetchOrders(restaurantId);
                void fetchMesasAccess(restaurantId);

                if (!useCreationStore.getState().restaurantSlug) {
                    const { data } = await supabase
                        .from("restaurants")
                        .select("url_slug")
                        .eq("id", restaurantId)
                        .single();

                    if (data && useCreationStore.getState().restaurantId === restaurantId) {
                        setRestaurantSlug(data.url_slug);
                    }
                }

                await ordersRequest;
                setIsLoading(false);
                return;
            }

            // CENÁRIO B: Não tem ID no Zustand (Refresh da página / Login direto)
            const {
                data: { session },
            } = await supabase.auth.getSession();
            if (!session) {
                setIsLoading(false);
                return;
            }

            const { data: restaurant } = await supabase
                .from("restaurants")
                .select("id, url_slug")
                .eq("user_id", session.user.id)
                .single();

            if (restaurant) {
                // Salva no Zustand
                setRestaurantId(restaurant.id);
                setRestaurantSlug(restaurant.url_slug);

                void fetchMesasAccess(restaurant.id);
                await fetchOrders(restaurant.id);

            }
            setIsLoading(false);
        };

        init();
    }, [restaurantId, setRestaurantId]);

    useEffect(() => {
        if (!restaurantId) return;

        const handleRealtimeUpdate = () => {
            void fetchOrders(restaurantId);
        };

        window.addEventListener(ORDER_REALTIME_EVENT, handleRealtimeUpdate);
        return () => {
            window.removeEventListener(
                ORDER_REALTIME_EVENT,
                handleRealtimeUpdate,
            );
        };
    }, [fetchOrders, restaurantId]);

    // Mobile bell reports push notifications, independently of panel audio.
    useEffect(() => {
        if (!restaurantId) return;
        let mounted = true;
        let checkId = 0;
        const mobile = window.matchMedia("(max-width: 639px)");
        const refreshPushStatus = () => {
            if (!mobile.matches) return;
            const currentCheck = ++checkId;
            void hasOwnerPushSubscription(restaurantId)
                .then(enabled => {
                    if (mounted && checkId === currentCheck) setPushEnabled(enabled);
                })
                .catch(() => {
                    if (mounted && checkId === currentCheck) setPushEnabled(false);
                });
        };
        const onVisibilityChange = () => {
            if (!document.hidden) refreshPushStatus();
        };
        refreshPushStatus();
        window.addEventListener("focus", refreshPushStatus);
        mobile.addEventListener("change", refreshPushStatus);
        document.addEventListener("visibilitychange", onVisibilityChange);
        return () => {
            mounted = false;
            window.removeEventListener("focus", refreshPushStatus);
            mobile.removeEventListener("change", refreshPushStatus);
            document.removeEventListener("visibilitychange", onVisibilityChange);
        };
    }, [restaurantId]);

    if (!restaurantId && isLoading) {
        return (
            <PageLoader label="Carregando painel" />
        );
    }

    if (!restaurantId) {
        return (
            <div className="flex flex-col items-center justify-center min-h-[50vh] text-gray-500 panel-text-secondary">
                <p>Nenhum restaurante encontrado para este usuário.</p>
            </div>
        );
    }

    const ordersLoading = ordersLoadStatus === "pending" || !mobilePrint;
    const filterOptions = ORDER_FILTERS.map(({ value, label, badge }) => {
        const count = orders.filter(order => matchesOrderFilter(order, value)).length;
        return { value, label: `${label} (${count})`, name: label, badge, count };
    });
    const activeFilterLabel = filterOptions.find(option => option.value === orderFilter)!.label;
    const searchTerm = normalizeOrderSearch(search);
    const filteredOrders = orders.filter(order => matchesOrderFilter(order, orderFilter) && matchesOrderSearch(order, searchTerm));
    const searchField = (mobile = false) => (
        <Input
            aria-label="Buscar pedido"
            placeholder="Nome, telefone, mesa ou nº"
            icon={<PanelIcon icon={Search} />}
            type="search"
            value={search}
            onChange={event => setSearch(event.target.value)}
            className={mobile ? "" : "!min-h-10 !py-[9px]"}
        />
    );

    return (
        <div className={`max-w-7xl 2xl:max-w-[90rem] mx-auto px-4 sm:px-6 pt-8 ${ordersLoading ? "flex min-h-[var(--panel-page-content-height)] flex-col" : "pb-20"}`}>
            {courierError && <Toast key={courierError.id} type="error" message={"Entrega Machine: " + courierError.message}
                duration={5000} onClose={() => setCourierError(null)} />}
            {/* Header */}
            <PageHeader
                title="Pedidos Ativos"
                rowClassName="panel-page-heading flex flex-wrap justify-between items-center gap-4 mb-4"
                className="mb-6"
                titleContainerClassName="min-w-0"
                actionsClassName="hidden sm:flex shrink-0 max-w-full items-center"
                actions={<>
                    <div
                        className={`hidden sm:block shrink-0 ${
                            soundEnabled ? "pointer-events-none" : ""
                        }`}
                    >
                        <div
                            className={`delay-600 duration-300 ${
                                soundEnabled
                                    ? "opacity-0 -translate-y-2"
                                    : "opacity-100 translate-y-0"
                            }`}
                        >
                            <div
                                className={`
                                    inline-flex h-10 w-fit items-center justify-start overflow-hidden cursor-pointer rounded-2xl panel-radius-card
                                    transition-[width,background-color,color] duration-300 ease-in-out motion-reduce:transition-none
                                    ${
                                        soundEnabled
                                            ? "bg-green/10 text-green-800"
                                            : "bg-warning-bg text-warning"
                                    }
                                `}
                                style={{ width: soundPromptWidth }}
                                onClick={() => void enableSound()}
                            >
                                <span ref={soundPromptContentRef} className="inline-flex w-max shrink-0 items-center whitespace-nowrap px-3 font-normal">
                                    {soundEnabled ? (
                                        <>
                                            <PanelIcon icon={LucideBell} className="mr-2" />
                                            Som ativado!
                                        </>
                                    ) : (
                                        <>
                                            <PanelIcon icon={LucideBellOff} className="mr-2" />
                                            <span>Clique para Ativar o som dos pedidos.</span>
                                        </>
                                    )}
                                </span>
                            </div>
                        </div>
                    </div>

                </>}>
                <div className="panel-page-actions flex w-full flex-wrap items-center justify-between gap-2">
                    {!ordersLoading && ordersLoadStatus === "loaded" && (
                        <div role="group" aria-label="Filtrar por situação" className="hidden lg:flex flex-wrap items-center gap-1.5">
                            {filterOptions.map(({ value, name, label, badge, count }) => (
                                <Button
                                    key={value}
                                    type="button"
                                    variant="secondary"
                                    aria-label={label}
                                    aria-pressed={orderFilter === value}
                                    onClick={() => setOrderFilter(value)}
                                    className={`!rounded-full !px-2.5 gap-1.5 whitespace-nowrap ${orderFilter === value ? "!border-[var(--im-menu-link,#d93d00)] !bg-[var(--im-menu-accent-soft,#fff1ea)] !text-[var(--im-menu-link,#c43700)]" : ""}`}
                                >
                                    {name}
                                    <Badge variant={badge} className="!min-w-5 !h-5 !px-1.5 justify-center tabular-nums">{count}</Badge>
                                </Button>
                            ))}
                        </div>
                    )}
                    <div className="flex max-w-full flex-wrap items-center gap-2 lg:ml-auto sm:gap-3">
                        {!ordersLoading && ordersLoadStatus === "loaded" && (
                            <Button
                                type="button"
                                className="lg:hidden"
                                variant={orderFilter === "all" && !searchTerm && !mobileFiltersOpen ? "secondary" : "primary"}
                                iconOnly
                                aria-label={orderFilter === "all" ? "Filtrar pedidos" : `Filtrar pedidos: ${activeFilterLabel}`}
                                aria-expanded={mobileFiltersOpen}
                                aria-controls="mobile-order-filters"
                                onClick={() => setMobileFiltersOpen(open => !open)}
                                leftIcon={<PanelIcon icon={LucideFilter} />}
                            />
                        )}
                        {!ordersLoading && ordersLoadStatus === "loaded" && (
                            <div className="hidden w-[270px] min-w-0 lg:block">{searchField()}</div>
                        )}
                        <Button
                            onClick={() => orderModalRef.current?.open()}
                            className=""
                            variant="primary"
                         leftIcon={<PanelIcon icon={LucidePlus} />}>

                            <span className="hidden sm:inline">Adicionar Pedido</span>
                            <span className="sm:hidden">Pedido</span>
                        </Button>

                        {hasMesasAccess && (
                            <Button
                                onClick={() => setIsTablesModalOpen(true)}
                                variant="secondary"
                             leftIcon={<PanelIcon icon={LucideArmchair} />}>

                                Mesas
                            </Button>
                        )}

                        <Button
                            onClick={() => setIsShareModalOpen(true)}
                            aria-label="Compartilhar cardápio"
                            iconOnly
                            variant="secondary"
                         leftIcon={<PanelIcon icon={LucideShare2} />}>

                        </Button>

                        {pushEnabled === false && (
                            <div className="sm:hidden shrink-0 ml-1">
                                <button
                                    type="button"
                                    className="flex h-11 w-6 items-center justify-center rounded focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand text-gray-500 panel-text-secondary cursor-pointer"
                                    onClick={() => router.push("/painel/aplicativo")}
                                    aria-label="Notificações de pedidos desativadas. Configurar"
                                    title="Configurar notificações de pedidos"
                                >
                                    <PanelIcon icon={LucideBellOff} iconSize={16} />
                                </button>
                            </div>
                        )}
                    </div>
                </div>
            </PageHeader>
            {!ordersLoading && ordersLoadStatus === "loaded" && (
                <CollapsibleContent id="mobile-order-filters" expanded={mobileFiltersOpen} className="lg:hidden">
                    <div className="space-y-2 pb-5">
                        {searchField(true)}
                        <Dropdown
                            aria-label="Situação dos pedidos"
                            value={orderFilter}
                            options={filterOptions}
                            onChange={event => setOrderFilter(event.target.value as OrderFilter)}
                        />
                    </div>
                </CollapsibleContent>
            )}
            {/* Grid de Pedidos */}
            {ordersLoading ? (
                <div className="flex flex-1 items-center">
                    <PageLoader label="Carregando pedidos" />
                </div>
            ) : ordersLoadStatus === "failed" ? (
                <p className="text-center text-gray-500 panel-text-secondary" role="alert">Não foi possível carregar os pedidos.</p>
            ) : orders.length === 0 ? (
                <div className="panel-empty text-center flex flex-col items-center bg-white">
                    <PanelIcon icon={Inbox} iconSize={24} className="panel-empty-icon" aria-hidden="true" />
                    <h3 className="text-xl panel-type-xl font-bold panel-weight-medium text-gray-900 panel-text-primary 2xl:text-3xl">
                        Sem pedidos ativos
                    </h3>
                    <p className="text-gray-500 panel-text-secondary mt-2 2xl:text-lg">
                        Esta página recebe pedidos automaticamente, não é
                        necessário atualizar.
                    </p>
                    <div className="mt-4 flex flex-col items-stretch gap-2 sm:flex-row">
                        <Button
                            type="button"
                            onClick={() => window.open(`/${restaurantSlug || restaurantId}`, "_blank", "noopener,noreferrer")}
                            variant="primary"
                        >
                            Abrir cardápio
                        </Button>
                        <Button
                            type="button"
                            onClick={() => setIsShareModalOpen(true)}
                            variant="secondary"
                            leftIcon={<PanelIcon icon={LucideShare2} />}
                        >
                            Compartilhe seu cardápio
                        </Button>
                    </div>
                </div>
            ) : filteredOrders.length === 0 ? (
                <div className="panel-empty text-center flex flex-col items-center bg-white">
                    <PanelIcon icon={Inbox} iconSize={24} className="panel-empty-icon" aria-hidden="true" />
                    <h3 className="text-xl panel-type-xl font-bold panel-weight-medium text-gray-900 panel-text-primary">{searchTerm ? "Nenhum pedido encontrado" : "Nenhum pedido nesta situação"}</h3>
                    <Button className="mt-4" variant="secondary" onClick={() => { setOrderFilter("all"); setSearch(""); }}>Ver todos os pedidos</Button>
                </div>
            ) : (
                <ScrollLoading key={`${restaurantId}-${orderFilter}-${searchTerm}`} total={filteredOrders.length} batchSize={30}>{limit => (
                <div className="panel-orders">
                    {filteredOrders.slice(0, limit).map((order) => (
                        <OrderCard
                            key={order.id}
                            order={order}
                            onStatusChange={() => { modalCache?.invalidateOrders(); return fetchOrders(restaurantId); }}
                            onViewOrder={handleViewOrder}
                            onViewConversation={conversationPlus === true ? setConversationOrderId : undefined}
                            onViewProfile={setProfileOrder}
                            mobilePrintAction={mobilePrint?.enabled && <MobilePrintButton iconOnly restaurantId={restaurantId} orderId={order.id} settings={mobilePrint} />}
                            onCourierError={showCourierError}
                        />
                    ))}
                </div>
                )}</ScrollLoading>
            )}

            {/* Modal de Compartilhamento */}
            <ShareMenuModal
                isOpen={isShareModalOpen}
                onClose={() => setIsShareModalOpen(false)}
                restaurantId={restaurantId}
                restaurantSlug={restaurantSlug ?? undefined}
            />
            {/* Modal de Detalhes do Pedido */}
            {selectedOrder && (
                <PanelModalSlot kind="order" open={isDetailsOpen}>
                <OrderDetailsModal key={selectedOrder.id}
                    isOpen={isDetailsOpen}
                    onClose={() => setIsDetailsOpen(false)}
                    order={selectedOrder}
                    showStatusActions
                    mobilePrintAction={mobilePrint?.enabled && <MobilePrintButton restaurantId={restaurantId} orderId={selectedOrder.id} settings={mobilePrint} />}
                    onOrderUpdate={() => { modalCache?.invalidateOrders(); void fetchOrders(restaurantId); }}
                    onCourierError={showCourierError}
                    onEditOrder={(order) => {
                        setIsDetailsOpen(false);
                        orderModalRef.current?.open({ id: order.id });
                    }}
                />
                </PanelModalSlot>
            )}

            {retainedConversationOrderId && restaurantId && (
                <PanelModalSlot kind="conversation" open={Boolean(conversationOrderId)}>
                    <OrderWhatsAppConversationModal key={retainedConversationOrderId} restaurantId={restaurantId}
                        orderId={retainedConversationOrderId} open={Boolean(conversationOrderId)} onClose={() => setConversationOrderId(null)} />
                </PanelModalSlot>
            )}

            {retainedProfileOrder && restaurantId && (
                <PanelModalSlot kind="customer" open={Boolean(profileOrder)}>
                    <CustomerDetailsModal key={retainedProfileOrder.customer_phone || retainedProfileOrder.id} restaurantId={restaurantId}
                        selected={{ name: retainedProfileOrder.customer_name || null, phone: retainedProfileOrder.customer_phone || null, chatId: retainedProfileOrder.whatsapp_chat_id || undefined }}
                        open={Boolean(profileOrder)} onClose={() => setProfileOrder(null)} />
                </PanelModalSlot>
            )}

            <PanelOrderModal
                ref={orderModalRef}
                restaurantId={restaurantId}
                onCreated={() => { modalCache?.invalidateOrders(); return fetchOrders(restaurantId); }}
            />

            <TablesOrdersModal
                open={isTablesModalOpen}
                onClose={() => setIsTablesModalOpen(false)}
                restaurantId={restaurantId}
                orders={orders}
                onViewProfile={(order) => { setIsTablesModalOpen(false); setProfileOrder(order); }}
                onViewOrder={(order) => {
                    setIsTablesModalOpen(false);
                    handleViewOrder(order);
                }}
            />
        </div>
    );
}
