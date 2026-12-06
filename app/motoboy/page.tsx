"use client";

import { getStaffPanelAccess, staffPanelLink, staffRead, subscribeStaffOrders, type StaffPanelAccess } from "@/lib/auth/staffAccessClient";
import { recentDeliveryDays, recentDeliveryRange, deliveryDateKey } from "@/lib/delivery/staffPanelDates";
import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { PanelIcon, MotorRacingHelmet } from "@/components/ui/PanelIcon";

import Button from "@/components/ui/Button";
import StaffOwnerNotice from "@/components/restaurant-owner/pedidos/StaffOwnerNotice";
import { Inbox, ArrowLeft as LucideArrowLeft, Link as LucideLink } from "lucide-react";
import Loader from "@/components/ui/Loader";
import OrderCard, { type OrderData } from "@/components/restaurant-owner/OrderCard";
import type { Order } from "@/components/restaurant-owner/pedidos/OrdersTable";
import OrderDetailsModal from "@/components/restaurant-owner/pedidos/OrderDetailsModal";
import { supabase } from "@/lib/database/supabaseClient";


const ORDER_SELECT = `*, order_items(id, item_id, pizza, quantity, price_cents, name, observation, total_cents, order_item_subitems(id, subitem_id, name, price_cents, quantity))`;
const DELIVERED_PAGE_SIZE = 50;
type DeliveredOrder = OrderData & { updated_at: string };

export default function MotoboyPage() {
    const router = useRouter();
    const [access, setAccess] = useState<StaffPanelAccess | null>(null);
    const restaurant = access?.restaurant ?? null;
    const staffToken = access && !access.isOwner ? access.token : undefined;
    const [pending, setPending] = useState<OrderData[]>([]);
    const [delivered, setDelivered] = useState<DeliveredOrder[]>([]);
    const deliveredLimitRef = useRef(DELIVERED_PAGE_SIZE);
    const [hasMoreDelivered, setHasMoreDelivered] = useState(false);
    const [loadingMore, setLoadingMore] = useState(false);
    const [ordersLoading, setOrdersLoading] = useState(true);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState<string | null>(null);
    const [linkCopied, setLinkCopied] = useState(false);
    const [selectedOrder, setSelectedOrder] = useState<OrderData | null>(null);
    const requestRef = useRef(0);

    const loadOrders = useCallback(async (restaurantId: string, limit: number) => {
        const request = ++requestRef.current;
        const { start, end } = recentDeliveryRange();
        const [pendingResult, deliveredResult] = staffToken
            ? await staffRead<{ pending: OrderData[]; delivered: DeliveredOrder[] }>(staffToken, "motoboy", "orders", { limit: String(limit) })
                .then(({ data, error }) => [{ data: data?.pending, error }, { data: data?.delivered, error }] as const)
            : await Promise.all([
            supabase.from("orders").select(ORDER_SELECT).eq("restaurant_id", restaurantId)
                .eq("is_delivery", "entrega").eq("status", "delivering")
                .order("created_at", { ascending: false }),
            supabase.from("orders").select(ORDER_SELECT).eq("restaurant_id", restaurantId)
                .eq("is_delivery", "entrega").eq("status", "done")
                .gte("updated_at", start)
                .lt("updated_at", end)
                .order("updated_at", { ascending: false }).order("id", { ascending: false }).limit(limit + 1),
        ]);
        if (request !== requestRef.current) return;
        setOrdersLoading(false);
        if (pendingResult.error || deliveredResult.error) {
            setError("Não foi possível carregar os pedidos.");
            return;
        }
        setError(null);
        setPending((pendingResult.data as OrderData[]) || []);
        setDelivered(((deliveredResult.data as DeliveredOrder[]) || []).slice(0, limit));
        setHasMoreDelivered((deliveredResult.data?.length || 0) > limit);
    }, [staffToken]);

    useEffect(() => {
        let active = true;
        const init = async () => {
            try {
                const panelAccess = await getStaffPanelAccess("motoboy");
                if (!active) return;
                if (!panelAccess) {
                    router.replace("/restaurante/login?next=/motoboy");
                    return;
                }
                setAccess(panelAccess);
            } catch (caught) {
                if (active) setError(caught instanceof Error ? caught.message : "Não foi possível carregar o painel.");
            } finally {
                if (active) setLoading(false);
            }
        };
        void init();
        return () => { active = false; requestRef.current++; };
    }, [router]);

    useEffect(() => {
        if (!restaurant) return;
        const refresh = () => loadOrders(restaurant.id, deliveredLimitRef.current);
        void refresh();
        if (staffToken) {
            const unsubscribe = subscribeStaffOrders(restaurant.id, refresh);
            return () => {
                requestRef.current++;
                unsubscribe();
            };
        }
        const channel = supabase.channel(`motoboy-orders-${restaurant.id}`)
            .on("postgres_changes", { event: "*", schema: "public", table: "orders", filter: `restaurant_id=eq.${restaurant.id}` }, refresh)
            .subscribe((status) => { if (status === "SUBSCRIBED") void refresh(); });
        window.addEventListener("focus", refresh);
        return () => {
            requestRef.current++;
            window.removeEventListener("focus", refresh);
            void supabase.removeChannel(channel);
        };
    }, [restaurant, loadOrders, staffToken]);

    const copyLink = async () => {
        try {
            if (!access) return;
            await navigator.clipboard.writeText(staffPanelLink("motoboy", access.token));
            setLinkCopied(true);
            window.setTimeout(() => setLinkCopied(false), 2000);
        } catch { setError("Não foi possível copiar o link."); }
    };

    const loadMore = async () => {
        if (!restaurant) return;
        setLoadingMore(true);
        const nextLimit = deliveredLimitRef.current + DELIVERED_PAGE_SIZE;
        deliveredLimitRef.current = nextLimit;
        await loadOrders(restaurant.id, nextLimit);
        setLoadingMore(false);
    };

    const renderOrderCards = (orders: OrderData[]) => orders.length ? (
        <div className="panel-orders">
            {orders.map((order) => <OrderCard key={order.id} order={order} deliveryOnly staffToken={staffToken} staffPlus={restaurant?.plus} staffScheduling={restaurant?.allow_future_order_scheduling} onStatusChange={() => restaurant && void loadOrders(restaurant.id, deliveredLimitRef.current)} onViewOrder={setSelectedOrder} />)}
        </div>
    ) : (
        <div className="panel-empty text-center flex flex-col items-center bg-white">
            <Inbox className="panel-empty-icon" strokeWidth={1.75} aria-hidden="true" />
            <h3 className="text-xl panel-type-xl font-bold panel-weight-medium text-gray-900 panel-text-primary 2xl:text-3xl">Nenhum pedido.</h3>
            <p className="text-gray-500 panel-text-secondary mt-2 2xl:text-lg">
                Esta página recebe pedidos automaticamente, não é necessário atualizar.
            </p>
        </div>
    );

    if (loading) return <div className="flex min-h-screen items-center justify-center bg-gray-50 panel-bg-canvas"><Loader /></div>;

    return (
        <main className="min-h-screen bg-gray-50 panel-bg-canvas px-4 pb-16 pt-6 sm:px-6 sm:pt-8">
            <div className="mx-auto max-w-6xl [container-type:inline-size]">
                {access?.isOwner && <Link href="/painel/motoboy-garcom" className="inline-flex items-center gap-2 text-sm panel-type-sm text-gray-600 panel-text-secondary hover:text-brand">
                    <PanelIcon icon={LucideArrowLeft} />Voltar para painel
                </Link>}
                <div className="mb-6 mt-5">
                    <div className="flex flex-wrap items-center gap-3">
                        <h1 className="flex items-center gap-3 text-3xl panel-type-3xl font-bold panel-weight-medium text-gray-900 panel-text-primary"><PanelIcon icon={MotorRacingHelmet} className="text-brand panel-accent" />Motoboy</h1>
                        {access && <button type="button" onClick={() => void copyLink()} aria-label="Copiar link do painel motoboy" title="Copiar link" className="flex h-8 w-8 cursor-pointer items-center justify-center rounded-lg panel-radius-card text-gray-400 transition-colors hover:bg-gray-100 hover:text-brand"><PanelIcon icon={LucideLink} /></button>}
                        {linkCopied && <span className="text-sm panel-type-sm font-medium text-brand panel-accent">Link copiado</span>}
                    </div>
                    <p className="mt-1 text-sm panel-type-sm text-gray-500 panel-text-secondary">{restaurant?.name || "Restaurante"}</p>
                </div>
                {access?.isOwner && <StaffOwnerNotice onCopy={copyLink} copied={linkCopied} />}
                {error && <div role="alert" className="mb-5 rounded-lg panel-radius-card border panel-control-border border-red-200 bg-red-50 px-4 py-3 text-sm panel-type-sm text-red-700">{error}</div>}
                {restaurant && ordersLoading && <div className="flex h-64 items-center justify-center"><Loader /></div>}
                {restaurant && !ordersLoading && <>
                    <section className="mb-8">
                        <h2 className="mb-4 text-xl panel-type-xl font-bold panel-weight-medium text-gray-900 panel-text-primary">Pedidos para entrega</h2>
                        {renderOrderCards(pending)}
                    </section>
                    <section className="mb-8">
                        <h2 className="mb-4 text-xl panel-type-xl font-bold panel-weight-medium text-gray-900 panel-text-primary">Entregues</h2>
                        {recentDeliveryDays().map((day) => {
                            const dayOrders = delivered.filter((order) => deliveryDateKey(order.updated_at) === day.dateKey);
                            return (
                                <section key={day.dateKey} className="mb-6">
                                    <h3 className="mb-3 text-base panel-type-base font-semibold panel-weight-medium text-gray-700">{day.title}</h3>
                                    {dayOrders.length > 0 && renderOrderCards(dayOrders)}
                                </section>
                            );
                        })}
                    </section>
                    {hasMoreDelivered && <Button variant="secondary" loading={loadingMore} disabled={loadingMore} onClick={() => void loadMore()}>Carregar mais entregues</Button>}
                </>}
            </div>
            {selectedOrder && <OrderDetailsModal isOpen onClose={() => setSelectedOrder(null)} order={selectedOrder as Order} staffToken={staffToken} staffPanel="motoboy" onOrderUpdate={() => restaurant && void loadOrders(restaurant.id, deliveredLimitRef.current)} />}
        </main>
    );
}
