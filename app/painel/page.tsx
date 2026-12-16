// app/painel/page.tsx
"use client";

import ScrollLoading from "@/components/ui/ScrollLoading";
import { PanelModalSlot, usePanelModalCache } from "@/components/restaurant-owner/PanelModalProvider";
import { forwardRef, useCallback, useDeferredValue, useEffect, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState } from "react";
import { supabase } from "@/lib/database/supabaseClient"; // Ajustado para o seu import padrão
import { useCreationStore, useRestaurantPlus } from "@/lib/stores/restaurant-owner/creationStore"; // Ajustado para o seu import padrão
import { PageLoader } from "@/components/ui/Loader";
import { PageHeader } from "@/components/ui/SaveStatus";
import Toast from "@/components/ui/Toast";
import Button from "@/components/ui/Button";
import Badge from "@/components/ui/Badge";
import TextButton from "@/components/ui/TextButton";
import Input from "@/components/ui/Input";
import { CollapsibleContent } from "@/components/ui/CollapsibleSection";
import { PanelIcon } from "@/components/ui/PanelIcon";
import { Inbox, Bell as LucideBell, BellOff as LucideBellOff, Plus as LucidePlus, Armchair as LucideArmchair, Share2 as LucideShare2, Filter as LucideFilter, Search, X as LucideX } from "lucide-react";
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
    { value: "new", label: "Pendente", badge: "warning" },
    { value: "preparing", label: "Preparando", badge: "info" },
    { value: "delivering", label: "Em Rota", badge: "purple" },
] as const;
type OrderFilter = typeof ORDER_FILTERS[number]["value"];

function matchesOrderFilter(order: OrderData, filter: OrderFilter) {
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
    const [orderFilters, setOrderFilters] = useState<OrderFilter[]>([]);
    const clearOrderFilters = () => setOrderFilters(current => current.length ? [] : current);
    const toggleOrderFilter = (value: OrderFilter) => setOrderFilters(current =>
        current.includes(value) ? current.filter(filter => filter !== value) : [...current, value]
    );
    const [search, setSearch] = useState("");
    const [searchOpen, setSearchOpen] = useState(false);
    const [searchTerm, setSearchTerm] = useState("");
    const searchInputRef = useRef<HTMLInputElement>(null);
    const searchToggleRef = useRef<HTMLDivElement>(null);
    useEffect(() => {
        if (searchOpen) searchInputRef.current?.focus({ preventScroll: true });
    }, [searchOpen]);
    useEffect(() => {
        const timer = window.setTimeout(() => setSearchTerm(normalizeOrderSearch(search)), 250);
        return () => window.clearTimeout(timer);
    }, [search]);
    const closeSearch = () => {
        setSearch("");
        setSearchTerm("");
        setSearchOpen(false);
        requestAnimationFrame(() => searchToggleRef.current?.querySelector<HTMLButtonElement>('[aria-controls="desktop-order-search"]')?.focus({ preventScroll: true }));
    };
    const [mobileFiltersOpen, setMobileFiltersOpen] = useState(false);
    const [ordersLoadStatus, setOrdersLoadStatus] = useState<"pending" | "loaded" | "failed">("pending");
    const [courierError, setCourierError] = useState<{ id: number; message: string } | null>(null);
    const showCourierError = useCallback((message: string) => setCourierError({ id: Date.now(), message }), []);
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

    const handleViewOrder = useCallback((order: OrderData) => {
        setSelectedOrder(order);
        setIsDetailsOpen(true);
    }, []);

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

    // Keep filter controls responsive while React reconciles the result list.
    const appliedFilters = useDeferredValue(orderFilters);
    const appliedSearchTerm = useDeferredValue(searchTerm);
    const filteredOrders = useMemo(() => orders.filter(order => (!appliedFilters.length || appliedFilters.some(filter => matchesOrderFilter(order, filter))) && matchesOrderSearch(order, appliedSearchTerm)), [orders, appliedFilters, appliedSearchTerm]);
    const resultsRef = useRef<HTMLDivElement>(null);
    const previousQuery = useRef("");
    useLayoutEffect(() => {
        const query = JSON.stringify([restaurantId, appliedFilters, appliedSearchTerm]);
        const previous = previousQuery.current;
        previousQuery.current = query;
        if (!previous || previous === query || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
        const animation = resultsRef.current?.animate(
            [{ opacity: 0.86 }, { opacity: 1 }],
            { duration: 120, easing: "ease-out" },
        );
        return () => animation?.cancel();
    }, [restaurantId, appliedFilters, appliedSearchTerm]);
    // Reuse the same keyed card elements for overlapping filter results.
    const orderCards = useMemo(() => new Map(restaurantId ? orders.map(order => [order.id, (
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
    )] as const) : []), [restaurantId, orders, modalCache, fetchOrders, handleViewOrder, conversationPlus, mobilePrint, showCourierError]);
    const orderGrid = useMemo(() => restaurantId ? (
        <ScrollLoading key={restaurantId} total={filteredOrders.length} batchSize={30}>{limit => (
            <div ref={resultsRef} className="panel-orders">
                {filteredOrders.slice(0, limit).map(order => orderCards.get(order.id))}
            </div>
        )}</ScrollLoading>
    ) : null, [restaurantId, filteredOrders, orderCards]);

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
    const activeFilterLabel = filterOptions.filter(option => orderFilters.includes(option.value)).map(option => option.name).join(", ");
    const hasOrderFilters = orderFilters.length > 0;
    const clearFilterControl = (mobile = false) => (
        <div
            aria-hidden={!hasOrderFilters}
            inert={!hasOrderFilters}
            className={`absolute z-10 flex items-center whitespace-nowrap transition-[opacity,translate] duration-200 ease-[cubic-bezier(0.2,0.75,0.25,1)] motion-reduce:transition-none ${mobile ? "left-0 top-full h-5" : "right-full mr-3 h-10 top-0"} ${hasOrderFilters ? "opacity-100 translate-x-0 translate-y-0" : `opacity-0 pointer-events-none ${mobile ? "-translate-y-0.5" : "translate-x-1"}`}`}
        >
            <TextButton className="whitespace-nowrap text-xs panel-type-xs font-medium"
                onClick={clearOrderFilters}>Limpar filtros</TextButton>
        </div>
    );
    const filterControls = (mobile = false) => (
        <>
            {!mobile && clearFilterControl()}
            {filterOptions.map(({ value, name, label, badge, count }) => {
                const selected = orderFilters.includes(value);
                const selectionRing = { warning: "after:outline-yellow-500", info: "after:outline-blue-400", purple: "after:outline-purple-400" }[badge];
                return (
                    <TextButton
                        key={value}
                        unstyled
                        aria-label={label}
                        aria-pressed={selected}
                        disabled={mobile && Boolean(search.trim())}
                        onClick={() => toggleOrderFilter(value)}
                        className={`group inline-flex shrink-0 cursor-pointer items-center justify-center rounded-full focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand disabled:cursor-not-allowed disabled:opacity-45 ${mobile ? "min-h-10" : "min-h-[26px]"}`}
                    >
                        <Badge variant={badge} className={`relative h-[26px] ${mobile ? "!px-2 max-[350px]:!px-1.5" : "!px-2.5"} [&&]:text-[12px]! gap-1 whitespace-nowrap tabular-nums transition-[background-color,filter] duration-120 motion-reduce:transition-none group-enabled:group-hover:brightness-[0.985] after:pointer-events-none after:absolute after:inset-0 after:rounded-full after:outline-2 after:outline-offset-2 ${selectionRing} after:transition-opacity after:duration-200 after:ease-out motion-reduce:after:transition-none ${selected ? "after:opacity-100" : "after:opacity-0"}`}>
                            <span>{name}</span>
                            <span aria-hidden="true" className="size-[3px] shrink-0 rounded-full bg-current" />
                            <span>{count}</span>
                        </Badge>
                    </TextButton>
                );
            })}
        </>
    );

    const searchField = (mobile = false) => (
        <Input
            ref={mobile ? undefined : searchInputRef}
            aria-label="Buscar pedido por nome, telefone, mesa ou número"
            placeholder="Nome, telefone, mesa ou nº"
            title="Nome, telefone, mesa ou número do pedido"
            icon={mobile ? <PanelIcon icon={Search} /> : <span className="hidden @min-[900px]/orders:flex"><PanelIcon icon={Search} /></span>}
            type="search"
            value={search}
            onChange={event => {
                const value = event.target.value;
                setSearch(value);
                if (mobile) setSearchOpen(Boolean(value.trim()));
                if (value.trim()) clearOrderFilters();
                else setSearchTerm("");
            }}
            onKeyDown={mobile ? undefined : event => { if (event.key === "Escape") { event.preventDefault(); closeSearch(); } }}
            className={mobile ? "" : "!h-10 !min-h-10 !py-[9px] !pr-9 !pl-3 @min-[900px]/orders:!pl-10 [&::-webkit-search-cancel-button]:hidden"}
        />
    );

    return (
        <div className={`max-w-7xl 2xl:max-w-[90rem] mx-auto px-4 sm:px-6 pt-8 ${ordersLoading ? "flex min-h-[var(--panel-page-content-height)] flex-col" : "pb-20"}`}>
            {courierError && <Toast key={courierError.id} type="error" message={"Entrega Machine: " + courierError.message}
                duration={5000} onClose={() => setCourierError(null)} />}
            {/* Header */}
            <PageHeader
                title="Pedidos Ativos"
                rowClassName="panel-page-heading flex min-w-0 flex-wrap items-start justify-between gap-x-4 gap-y-4"
                className="@container/orders"
                titleContainerClassName="min-w-0 shrink-0"
                actionsClassName={`panel-page-actions flex w-full max-w-full flex-wrap items-center gap-2 @min-[700px]/orders:w-auto @min-[700px]/orders:flex-[1_0_auto] @min-[700px]/orders:justify-end ${pushEnabled === false ? "max-sm:@max-[288px]/orders:!gap-1.5" : ""}`}
                actions={<>
                    <div
                        className={`hidden shrink-0 overflow-hidden sm:block @min-[700px]/orders:mr-auto transition-[max-width,opacity] duration-300 motion-reduce:transition-none ${soundEnabled ? "max-w-0 opacity-0 delay-[900ms] pointer-events-none" : "max-w-[320px] opacity-100"}`}
                        aria-hidden={soundEnabled}
                    >
                        <button
                            type="button"
                            className={`inline-flex h-10 items-center justify-start overflow-hidden cursor-pointer rounded-2xl panel-radius-card transition-[width,background-color,color] duration-300 ease-in-out motion-reduce:transition-none focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-brand ${soundEnabled ? "bg-green/10 text-green-800" : "bg-warning-bg text-warning"}`}
                            style={{ width: soundPromptWidth }}
                            onClick={() => void enableSound()}
                            disabled={soundEnabled}
                            aria-label="Ativar o som dos pedidos"
                            title={soundEnabled ? "Som ativado!" : "Clique para ativar o som dos pedidos."}
                        >
                            <span ref={soundPromptContentRef} className="inline-flex min-w-10 w-max shrink-0 items-center justify-center whitespace-nowrap px-3 font-normal">
                                <PanelIcon icon={soundEnabled ? LucideBell : LucideBellOff} />
                                <span className={`ml-2 hidden md:@min-[900px]/orders:inline @min-[1080px]/orders:!hidden @min-[1340px]/orders:!inline`}>
                                    {soundEnabled ? "Som ativado!" : "Clique para Ativar o som dos pedidos."}
                                </span>
                            </span>
                        </button>
                    </div>
                    {!ordersLoading && ordersLoadStatus === "loaded" && (
                        <>
                            <div ref={searchToggleRef} className={`relative hidden h-10 shrink-0 transition-[width] duration-300 ease-in-out motion-reduce:transition-none @min-[700px]/orders:block ${searchOpen ? "w-[236px] @min-[900px]/orders:w-[270px]" : "w-10"} @min-[1080px]/orders:w-auto`}>
                                <div
                                    role="group"
                                    aria-label="Filtrar por situação"
                                    aria-hidden={searchOpen}
                                    inert={searchOpen}
                                    className={`hidden h-10 items-center gap-2.5 pr-12 transition-opacity duration-150 motion-reduce:transition-none @min-[1080px]/orders:flex ${searchOpen ? "opacity-0" : "opacity-100 delay-150"}`}
                                >
                                    {filterControls()}
                                </div>
                                <div className={`absolute right-0 top-0 h-10 transition-[width] duration-300 ease-in-out motion-reduce:transition-none ${searchOpen ? "w-full" : "w-10"}`}>
                                    <div
                                        id="desktop-order-search"
                                        aria-hidden={!searchOpen}
                                        inert={!searchOpen}
                                        className={`absolute inset-0 overflow-hidden transition-opacity duration-200 motion-reduce:transition-none ${searchOpen ? "opacity-100" : "opacity-0"}`}
                                    >
                                        {searchField()}
                                    </div>
                                    {searchOpen ? (
                                        <TextButton
                                            iconOnly
                                            className="absolute right-1 top-1 !size-8"
                                            aria-label="Fechar busca"
                                            aria-expanded={true}
                                            aria-controls="desktop-order-search"
                                            onClick={closeSearch}
                                            leftIcon={<PanelIcon icon={LucideX} iconSize={16} />}
                                        />
                                    ) : (
                                        <Button
                                            type="button"
                                            variant="secondary"
                                            iconOnly
                                            className="absolute right-0 top-0"
                                            aria-label="Buscar pedidos"
                                            aria-expanded={false}
                                            aria-controls="desktop-order-search"
                                            onClick={() => {
                                                clearOrderFilters();
                                                setMobileFiltersOpen(false);
                                                setSearchOpen(true);
                                            }}
                                            leftIcon={<PanelIcon icon={Search} />}
                                        />
                                    )}
                                </div>
                            </div>
                        </>
                    )}
                    <Button
                        onClick={() => orderModalRef.current?.open()}
                        className="shrink-0 whitespace-nowrap"
                        variant="primary"
                        leftIcon={<PanelIcon icon={LucidePlus} />}
                    >
                        <span className="hidden @min-[900px]/orders:inline">Adicionar Pedido</span>
                        <span className="@min-[900px]/orders:hidden">Pedido</span>
                    </Button>
                    {hasMesasAccess && (
                        <>
                            <div className={`shrink-0 ${!ordersLoading && ordersLoadStatus === "loaded" ? `@max-[299px]/orders:hidden ${pushEnabled === false ? "max-sm:@max-[335px]/orders:hidden" : ""}` : ""}`}>
                                <Button
                                    onClick={() => setIsTablesModalOpen(true)}
                                    variant="secondary"
                                    leftIcon={<PanelIcon icon={LucideArmchair} />}
                                >
                                    Mesas
                                </Button>
                            </div>
                            {!ordersLoading && ordersLoadStatus === "loaded" && (
                                <div className={`hidden shrink-0 @max-[299px]/orders:block ${pushEnabled === false ? "max-sm:@max-[335px]/orders:block" : ""}`}>
                                    <Button
                                        onClick={() => setIsTablesModalOpen(true)}
                                        variant="secondary"
                                        iconOnly
                                        aria-label="Mesas"
                                        leftIcon={<PanelIcon icon={LucideArmchair} />}
                                    />
                                </div>
                            )}
                        </>
                    )}
                    <Button
                        onClick={() => setIsShareModalOpen(true)}
                        aria-label="Compartilhar cardápio"
                        iconOnly
                        variant="secondary"
                        leftIcon={<PanelIcon icon={LucideShare2} />}
                    />
                    {!ordersLoading && ordersLoadStatus === "loaded" && (
                        <Button
                            type="button"
                            className={searchOpen ? "@min-[700px]/orders:hidden" : "@min-[1080px]/orders:hidden"}
                            variant="secondary"
                            iconOnly
                            aria-label={!orderFilters.length ? "Filtrar pedidos" : `Filtrar pedidos: ${activeFilterLabel}`}
                            aria-expanded={mobileFiltersOpen}
                            aria-controls="mobile-order-filters"
                            onClick={() => setMobileFiltersOpen(open => !open)}
                            leftIcon={<PanelIcon icon={LucideFilter} />}
                        />
                    )}
                    {pushEnabled === false && (
                        <div className="sm:hidden shrink-0 ml-1 @max-[288px]/orders:ml-0">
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
                </>}>
                {!ordersLoading && ordersLoadStatus === "loaded" && (
                    <CollapsibleContent id="mobile-order-filters" expanded={mobileFiltersOpen} className="@min-[1080px]/orders:hidden">
                        <div className="space-y-2 pb-5">
                            <div className="@min-[700px]/orders:hidden">{searchField(true)}</div>
                            <div role="group" aria-label="Situação dos pedidos" className="relative">
                                <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0">
                                    {filterControls(true)}
                                </div>
                                {clearFilterControl(true)}
                            </div>
                        </div>
                    </CollapsibleContent>
                )}
            </PageHeader>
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
                <div ref={resultsRef} className="panel-empty text-center flex flex-col items-center bg-white">
                    <PanelIcon icon={Inbox} iconSize={24} className="panel-empty-icon" aria-hidden="true" />
                    <h3 className="text-xl panel-type-xl font-bold panel-weight-medium text-gray-900 panel-text-primary">{appliedSearchTerm ? "Nenhum pedido encontrado" : "Nenhum pedido nesta situação"}</h3>
                    <Button className="mt-4" variant="secondary" onClick={() => { clearOrderFilters(); setSearch(""); setSearchTerm(""); }}>Ver todos os pedidos</Button>
                </div>
            ) : (
                orderGrid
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
