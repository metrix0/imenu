"use client";

import { cloneElement, createContext, useContext, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactElement, type ReactNode } from "react";
import { supabase } from "@/lib/database/supabaseClient";
import { useCreationStore, useRestaurantPlus } from "@/lib/stores/restaurant-owner/creationStore";
import { ORDER_REALTIME_EVENT } from "@/components/restaurant-owner/OrderSoundProvider";

type Kind = "customer" | "order" | "conversation";
type CacheKind = "customer" | "order" | "thread" | "inbox-channels";
type ModalElement = ReactElement<{ open?: boolean; isOpen?: boolean; onClose?: () => void }>;
type Entry = { kind: Kind; owner: string; element: ModalElement; open: boolean };
const EMPTY: Entry[] = [];
const TTL: Record<CacheKind, number> = { customer: 300_000, order: 300_000, thread: 60_000, "inbox-channels": 60_000 };

// Layout-scoped memory only. Never persist customer or conversation data to storage.
class PanelModalStore {
    private slots: Entry[] = EMPTY;
    private listeners = new Set<() => void>();
    private data = new Map<string, { value: unknown; expires: number }>();
    constructor(readonly restaurantId: string | null, readonly enabled: boolean) {}
    subscribe = (listener: () => void) => { this.listeners.add(listener); return () => { this.listeners.delete(listener); }; };
    snapshot = () => this.slots;
    serverSnapshot = () => EMPTY;
    private emit() { this.listeners.forEach(listener => listener()); }

    publish(kind: Kind, owner: string, element: ModalElement, open: boolean) {
        const existing = this.slots.find(entry => entry.kind === kind);
        if (!open && existing?.owner !== owner) return;
        if (existing?.element === element && existing.open === open) return;
        if (kind === "conversation" && open && existing?.open && existing.owner !== owner) {
            existing.element.props.onClose?.();
        }
        this.slots = [...this.slots.filter(entry => entry.kind !== kind), { kind, owner, element, open }];
        this.emit();
    }
    release(kind: Kind, owner: string) {
        const existing = this.slots.find(entry => entry.kind === kind && entry.owner === owner);
        if (!existing?.open) return;
        const closeProps = kind === "order" ? { isOpen: false } : { open: false };
        this.publish(kind, owner, cloneElement(existing.element, { ...closeProps, onClose: () => {} }), false);
    }
    read<T>(kind: CacheKind, id: string): T | null {
        if (!this.enabled) return null;
        const key = kind + ":" + id;
        const entry = this.data.get(key);
        if (!entry || entry.expires <= Date.now()) { this.data.delete(key); return null; }
        return entry.value as T;
    }
    write(kind: CacheKind, id: string, value: unknown) {
        if (!this.enabled) return;
        const key = kind + ":" + id;
        this.data.delete(key);
        this.data.set(key, { value, expires: Date.now() + TTL[kind] });
        while (this.data.size > 150) this.data.delete(this.data.keys().next().value!);
    }
    remove(kind: CacheKind, id: string) { this.data.delete(kind + ":" + id); }
    clear(kind: CacheKind) {
        for (const key of this.data.keys()) if (key.startsWith(kind + ":")) this.data.delete(key);
    }
    invalidateOrders() { this.clear("order"); this.clear("customer"); }
}

const Context = createContext<PanelModalStore | null>(null);

export function usePanelModalCache(restaurantId: string | null | undefined) {
    const store = useContext(Context);
    return restaurantId && store?.restaurantId === restaurantId ? store : null;
}

// Controlled callers retain their own edit, print, fiscal and status callbacks.
// The host retains one root instance per modal type even across panel routes.
export function PanelModalSlot({ kind, open, children }: { kind: Kind; open: boolean; children: ModalElement }) {
    const store = useContext(Context);
    const owner = useId();
    const previousStore = useRef(store);
    const blockedStore = useRef<PanelModalStore | null>(null);
    useLayoutEffect(() => {
        if (previousStore.current !== store) {
            if (previousStore.current?.enabled && open && store) {
                blockedStore.current = store;
                children.props.onClose?.();
            }
            previousStore.current = store;
        }
        if (!open) blockedStore.current = null;
        if (store && blockedStore.current !== store) store.publish(kind, owner, children, open);
    }, [store, kind, owner, children, open]);
    useLayoutEffect(() => () => { store?.release(kind, owner); }, [store, kind, owner]);
    return store ? null : children;
}

function ModalHost({ store }: { store: PanelModalStore }) {
    const entries = useSyncExternalStore(store.subscribe, store.snapshot, store.serverSnapshot);
    return <>{entries.map(entry => <ModalEntry key={entry.kind} element={entry.element} />)}</>;
}
function ModalEntry({ element }: { element: ModalElement }) { return element; }

export default function PanelModalProvider({ children }: { children: ReactNode }) {
    const restaurantId = useCreationStore(state => state.restaurantId);
    const plus = useRestaurantPlus(restaurantId);
    const [userId, setUserId] = useState<string | null>(null);
    useEffect(() => {
        const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, session) => setUserId(session?.user.id ?? null));
        return () => subscription.unsubscribe();
    }, []);
    const store = useMemo(() => new PanelModalStore(restaurantId, Boolean(userId && restaurantId)), [restaurantId, userId]);
    useEffect(() => {
        if (plus !== true) {
            store.clear("thread");
            store.clear("inbox-channels");
        }
    }, [plus, store]);
    useEffect(() => {
        const invalidate = () => store.invalidateOrders();
        window.addEventListener(ORDER_REALTIME_EVENT, invalidate);
        return () => window.removeEventListener(ORDER_REALTIME_EVENT, invalidate);
    }, [store]);
    return <Context.Provider value={store}>{children}<ModalHost key={JSON.stringify([restaurantId, userId])} store={store} /></Context.Provider>;
}
