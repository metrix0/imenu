"use client";

import { createContext, useContext, useEffect, useMemo, useState, useSyncExternalStore, type ReactNode } from "react";
import type { OrderData } from "@/components/restaurant-owner/OrderCard";
import { ORDER_REALTIME_EVENT } from "@/components/restaurant-owner/OrderSoundProvider";
import { supabase } from "@/lib/database/supabaseClient";
import { useCreationStore } from "@/lib/stores/restaurant-owner/creationStore";

type Snapshot = { orders: OrderData[]; status: "pending" | "loaded" | "failed" };
const EMPTY: Snapshot = { orders: [], status: "pending" };
const emptySnapshot = () => EMPTY;
const emptySubscribe = () => () => {};
const emptyRefresh = async () => {};

// The snapshot lives only in the authenticated panel layout, never in browser storage.
export class ActiveOrdersStore {
    private current = EMPTY;
    private listeners = new Set<() => void>();
    private requestId = 0;

    constructor(readonly restaurantId: string) {}

    subscribe = (listener: () => void) => {
        this.listeners.add(listener);
        return () => { this.listeners.delete(listener); };
    };
    snapshot = () => this.current;

    private publish(snapshot: Snapshot) {
        this.current = snapshot;
        this.listeners.forEach(listener => listener());
    }

    refresh = async () => {
        const requestId = ++this.requestId;
        if (this.current.status === "failed") this.publish(EMPTY);

        try {
            const { data, error } = await supabase
                .from("orders")
                .select(`
                    *,
                    order_items (
                        id, item_id, pizza, quantity, price_cents, name, observation, total_cents,
                        order_item_subitems (id, subitem_id, name, price_cents, quantity)
                    )
                `)
                .eq("restaurant_id", this.restaurantId)
                .in("status", ["paid", "pending_physical_payment", "preparing", "delivering"])
                .order("created_at", { ascending: false });

            if (error) throw error;
            if (requestId === this.requestId) this.publish({ orders: (data ?? []) as OrderData[], status: "loaded" });
        } catch (error) {
            if (requestId !== this.requestId) return;
            console.error("Erro ao buscar pedidos:", error);
            if (this.current.status !== "loaded") this.publish({ orders: [], status: "failed" });
        }
    };

    refreshIfStarted = () => { if (this.requestId) void this.refresh(); };
}

const Context = createContext<ActiveOrdersStore | null>(null);

export function useActiveOrders(restaurantId: string | null) {
    const context = useContext(Context);
    const store = context?.restaurantId === restaurantId ? context : null;
    const snapshot = useSyncExternalStore(store?.subscribe ?? emptySubscribe, store?.snapshot ?? emptySnapshot, emptySnapshot);
    useEffect(() => { if (store) void store.refresh(); }, [store]);
    return { ...snapshot, refresh: store?.refresh ?? emptyRefresh };
}

export default function ActiveOrdersProvider({ children }: { children: ReactNode }) {
    const restaurantId = useCreationStore(state => state.restaurantId);
    const [userId, setUserId] = useState<string | null>(null);
    useEffect(() => {
        const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, session) => setUserId(session?.user.id ?? null));
        return () => subscription.unsubscribe();
    }, []);

    const store = useMemo(() => userId && restaurantId ? new ActiveOrdersStore(restaurantId) : null, [restaurantId, userId]);
    useEffect(() => {
        if (!store) return;
        window.addEventListener(ORDER_REALTIME_EVENT, store.refreshIfStarted);
        window.addEventListener("focus", store.refreshIfStarted);
        return () => {
            window.removeEventListener(ORDER_REALTIME_EVENT, store.refreshIfStarted);
            window.removeEventListener("focus", store.refreshIfStarted);
        };
    }, [store]);

    return <Context.Provider value={store}>{children}</Context.Provider>;
}
