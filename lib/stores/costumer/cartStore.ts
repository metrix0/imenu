/*
// lib/stores/costumer/cartStore.ts
"use client";
import { create } from "zustand";
import { persist, createJSONStorage } from 'zustand/proxy';

// O carrinho agora só armazena o ID do pedido ativo
type CartState = {
    orderId: string | null;
    restaurantSlug: string | null; // Para saber a qual restaurante o pedido pertence
    
    // Armazena o ID do pedido e o slug do restaurante
    setDraftOrder: (orderId: string, restaurantSlug: string) => void;
    
    // Limpa o carrinho (após o checkout)
    clearCart: () => void;
};

export const useCart = create<CartState>()(
    persist(
        (set) => ({
            orderId: null,
            restaurantSlug: null,
            setDraftOrder: (orderId, restaurantSlug) => set({ orderId, restaurantSlug }),
            clearCart: () => set({ orderId: null, restaurantSlug: null }),
        }),
        {
            name: 'cart-storage', // A chave no localStorage
            storage: createJSONStorage(() => localStorage),
        }
    )
);

*/

import { create } from "zustand";
import { persist } from "zustand/middleware";
import { CartItem, type LoyaltyOffer, type LoyaltyBalance } from "@/lib/types/types";
import { useHistoryStore } from "./historyStore";

export function getCartStorageKey(): string {
    if (typeof window === "undefined") return "cart-storage";

    const segments = window.location.pathname.split("/").filter(Boolean);
    const menuSlug = segments[0] === "mesa" ? segments[1] : segments[0];

    return menuSlug ? `cart-storage-${menuSlug}` : "cart-storage";
}


type CartState = {
    items: CartItem[];

    addItem: (item: CartItem) => void;
    addRewards: (items: CartItem[]) => void;
    changeQty: (id: string, qty: number) => void;
    removeItem: (id: string) => void;
    clear: () => void;
};

export const useCartStore = create<CartState>()(
    persist(
        (set) => ({
            items: [],

            addItem: (item: CartItem) =>
                set((state) => {
                    const existing = state.items.find((i) =>
                        i.base_item_id === item.base_item_id &&
                        JSON.stringify(i.pizza) === JSON.stringify(item.pizza) &&
                        i.unit_price_cents === item.unit_price_cents &&
                        i.observation === item.observation &&
                        JSON.stringify(i.selectedSubitems) === JSON.stringify(item.selectedSubitems) &&
                        i.is_reward === item.is_reward &&
                        i.automatic_promotion_id === item.automatic_promotion_id
                    );

                    // Se já existe, aumenta a quantidade
                    if (existing) {
                        if (existing.is_reward) {
                            return { items: state.items };
                        }
                        return {
                            items: state.items.map((i) =>
                                i.id === existing.id
                                    ? {
                                        ...i,
                                        qty: i.qty + item.qty,
                                        total_cents: existing.automatic_promotion_id
                                            ? 0
                                            : (i.qty + item.qty) * i.unit_price_cents,
                                    }
                                    : i
                            ),
                        };
                    }

                    // Caso contrário, adiciona como novo
                    return {
                        items: [...state.items, item],
                    };
                }),
            addRewards: (rewards) => set(state => state.items.some(item => item.is_reward)
                ? state : { items: [...state.items, ...rewards] }),

            changeQty: (id: string, qty: number) =>
                set((state) => {
                    const item = state.items.find(i => i.id === id);
                    
                    // 🛑 TRAVA DE SEGURANÇA: Impede aumentar qty de prêmios
                    if (item?.is_reward && qty > 1) {
                        return state; // Retorna o estado sem alterações
                    }
                    if (item?.automatic_promotion_id) {
                        return state;
                    }

                    return {
                        items: state.items.map((i) =>
                            i.id === id
                                ? {
                                    ...i,
                                    qty,
                                    total_cents: qty * i.unit_price_cents,
                                }
                                : i
                        ),
                    };
                }),

            removeItem: (id: string) => set(state => {
                const removeReward = state.items.some(item => item.id === id && item.is_reward);
                return { items: state.items.filter(item => removeReward ? !item.is_reward : item.id !== id) };
            }),

            clear: () => set({ items: [] }),
        }),
        {
            name: getCartStorageKey(),
            }
    )
);

// Shared redemption flow for the loyalty history and the cart shortcut.
export async function redeemLoyaltyRewards(restaurantId: string, current: number, signal: AbortSignal) {
    if (useCartStore.getState().items.some(item => item.is_reward)) return "already_added";

    const history = useHistoryStore.getState();
    const phone = history.restaurantId === restaurantId ? history.customer_phone : null;
    const response = await fetch(phone ? "/api/loyalty/status" : `/api/loyalty/status?restaurant_id=${encodeURIComponent(restaurantId)}`, {
        cache: "no-store",
        signal,
        ...(phone ? { method: "POST", headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ restaurant_id: restaurantId, phone }) } : {}),
    });
    if (!response.ok) throw new Error("Não foi possível consultar a recompensa.");
    const data = await response.json();
    const offer: LoyaltyOffer | null = phone ? data.program : data;
    if (phone && !signal.aborted) {
        const balance: LoyaltyBalance | null = data.balance;
        current = balance?.current_count ?? 0;
        const latest = useHistoryStore.getState();
        if (latest.restaurantId === restaurantId && latest.customer_phone === phone) {
            useHistoryStore.setState({ loyaltyBalance: balance, program: offer });
        }
    }
    if (signal.aborted) return "aborted";
    if (!offer?.rewards.length || offer.reward_unavailable) return "unavailable";
    if (current < offer.goal_count) return "insufficient";

    const cart = useCartStore.getState();
    if (cart.items.some(item => item.is_reward)) return "already_added";
    cart.addRewards(offer.rewards.map(reward => ({
        id: crypto.randomUUID(),
        base_item_id: reward.id,
        name: `(PRÊMIO) ${reward.name}`,
        total_cents: 0,
        qty: 1,
        image: reward.image,
        selectedSubitems: reward.complements,
        unit_price_cents: 0,
        is_reward: true,
    })));
    return "added";
}
