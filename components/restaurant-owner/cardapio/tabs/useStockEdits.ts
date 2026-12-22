"use client";

import { useEffect, useRef, useState } from "react";
import type { SaveState } from "@/components/ui/SaveStatus";
import { supabase } from "@/lib/database/supabaseClient";
import { createAutoSave } from "@/lib/utils/useAutoSave";
import type { MenuItemType } from "../MenuItemRow";

type Stock = Pick<MenuItemType, "stock_enabled" | "stock_quantity">;
export type StockUpdate = { stock_enabled?: boolean; stock_quantity: number | null; is_available?: boolean };
type Edit = { value: string; status: SaveState; switching: boolean; conflict?: boolean };
type Queue = { baseline: Stock; controller: ReturnType<typeof createAutoSave<StockUpdate>> };

export const maxQuantity = 2147483647;

export function useStockEdits(
    restaurantId: string,
    onStockUpdated: (id: string, updates: StockUpdate) => void,
    onToast: (message: string, type: "error") => void
) {
    const [edits, setEdits] = useState<Record<string, Edit>>({});
    const queues = useRef(new Map<string, Queue>());

    useEffect(() => {
        const pending = queues.current;
        function flush() {
            for (const queue of pending.values()) void queue.controller.flush();
        }
        function beforeUnload(event: BeforeUnloadEvent) {
            if (![...pending.values()].some(queue => queue.controller.hasUnsavedChanges())) return;
            flush();
            event.preventDefault();
        }
        window.addEventListener("beforeunload", beforeUnload);
        document.addEventListener("visibilitychange", flush);
        return () => {
            window.removeEventListener("beforeunload", beforeUnload);
            document.removeEventListener("visibilitychange", flush);
            flush();
        };
    }, []);

    function queueFor(item: MenuItemType) {
        const existing = queues.current.get(item.id);
        if (existing) return existing;
        const controller = createAutoSave<StockUpdate>(({ status, error }) => {
            if (status === "saved") queues.current.delete(item.id);
            setEdits(current => ({
                ...current,
                [item.id]: { ...current[item.id], status, conflict: error === "Estoque desatualizado" },
            }));
        }, 400);
        const queue = { baseline: item, controller };
        queues.current.set(item.id, queue);
        return queue;
    }

    function schedule(item: MenuItemType, update: StockUpdate, immediate = false) {
        const queue = queueFor(item);
        const switching = update.stock_enabled !== undefined;
        setEdits(current => ({
            ...current,
            [item.id]: { value: String(update.stock_quantity ?? 0), status: "saving", switching },
        }));
        queue.controller.schedule(update, async next => {
            // Compare against the last acknowledged quantity so an order cannot be overwritten.
            const previous = queue.baseline;
            if (next.stock_quantity === previous.stock_quantity && next.stock_enabled === undefined) return;
            let request = supabase.from("items").update(next)
                .eq("restaurant_id", restaurantId).eq("id", item.id);
            request = previous.stock_enabled == null
                ? request.is("stock_enabled", null) : request.eq("stock_enabled", previous.stock_enabled);
            request = previous.stock_quantity == null
                ? request.is("stock_quantity", null) : request.eq("stock_quantity", previous.stock_quantity);
            const { data, error } = await request.select("id").maybeSingle();
            if (error || !data) {
                onToast(error ? `Erro ao salvar ${item.name}. Tente novamente.`
                    : `O estoque de ${item.name} mudou. Atualize o saldo antes de ajustar.`, "error");
                throw error ?? new Error("Estoque desatualizado");
            }
            queue.baseline = { ...previous, ...next };
            onStockUpdated(item.id, next);
        });
        if (immediate) return queue.controller.flush();
    }

    async function refresh(item: MenuItemType) {
        const queue = queues.current.get(item.id);
        if (!queue) return;
        const { data, error } = await supabase.from("items")
            .select("stock_enabled,stock_quantity,is_available")
            .eq("restaurant_id", restaurantId).eq("id", item.id).single();
        if (error || !data) {
            onToast("Não foi possível atualizar o saldo.", "error");
            return;
        }
        if (queues.current.get(item.id) !== queue) return;
        onStockUpdated(item.id, data);
        queue.controller.reset("saved");
    }

    function change(item: MenuItemType, value: string) {
        if (!/^\d*$/.test(value) || Number(value) > maxQuantity) return;
        if (value === "") {
            queues.current.get(item.id)?.controller.reset();
            setEdits(current => ({
                ...current, [item.id]: { value, status: "idle", switching: false },
            }));
            return;
        }
        const quantity = Number(value);
        schedule(item, { stock_quantity: quantity, is_available: quantity > 0 });
    }

    function finish(item: MenuItemType) {
        if (edits[item.id]?.value === "") {
            setEdits(current => {
                const next = { ...current };
                delete next[item.id];
                return next;
            });
            return;
        }
        void queues.current.get(item.id)?.controller.flush();
    }

    const states = Object.values(edits);
    const status: SaveState = states.some(edit => edit.status === "error") ? "error"
        : states.some(edit => edit.status === "saving") ? "saving"
        : states.some(edit => edit.status === "saved") ? "saved" : "idle";

    return {
        status, change, finish, schedule, refresh,
        conflict: (id: string) => edits[id]?.conflict,
        retry: (id: string) => queues.current.get(id)?.controller.retry(),
        pending: (id: string) => ["saving", "error"].includes(edits[id]?.status),
        switching: (id: string) => edits[id]?.switching && edits[id]?.status === "saving",
        failed: (id: string) => edits[id]?.status === "error",
        value: (item: MenuItemType) => {
            const edit = edits[item.id];
            return edit && !edit.switching && edit.status !== "saved" ? edit.value : String(item.stock_quantity ?? 0);
        },
    };
}
