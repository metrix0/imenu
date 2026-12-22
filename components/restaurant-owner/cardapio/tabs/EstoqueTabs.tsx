"use client";

import ScrollLoading, { countGroupedItems, visibleGroups } from "@/components/ui/ScrollLoading";
import Input from "@/components/ui/Input";
import Switch from "@/components/ui/Switch";
import { supabase } from "@/lib/database/supabaseClient";
import Loader from "@/components/ui/Loader";
import { useEffect, useMemo, useRef, useState } from "react";

type ItemWithStock = {
    id: string;
    name: string;
    description?: string | null;
    price_cents: number;
    image_url?: string | null;
    stock_enabled?: boolean | null;
    stock_quantity?: number | null;
    is_available?: boolean | null;
};

type Category = {
    id: string;
    name: string;
    position?: number | null;
};

type StockUpdates = {
    stock_enabled?: boolean;
    stock_quantity?: number | null;
    is_available?: boolean;
};

export default function EstoqueTab({
    items,
    categories,
    restaurantId,
    onStockUpdated,
    onToast,
}: {
    items: ItemWithStock[];
    categories: Category[];
    restaurantId: string;
    onStockUpdated: (itemId: string, updates: StockUpdates) => void;
    onToast: (
        message: string,
        type?: "success" | "error" | "info"
    ) => void;
}) {
    const [savingId, setSavingId] = useState<string | null>(null);
    const [draftStock, setDraftStock] = useState<Record<string, string>>({});
    const stockSaveTimersRef = useRef<
        Record<string, ReturnType<typeof setTimeout>>
    >({});
    const pendingStockRef = useRef<Record<string, string>>({});

    const itemsByCategory = useMemo(() => {
        const grouped: Record<string, ItemWithStock[]> = {};

        for (const item of items) {
            const categoryId = (item as any).category_id;
            if (!categoryId) continue;
            if (!grouped[categoryId]) grouped[categoryId] = [];
            grouped[categoryId].push(item);
        }

        for (const key of Object.keys(grouped)) {
            grouped[key].sort((a: any, b: any) => {
                const posA = a.position ?? 0;
                const posB = b.position ?? 0;
                if (posA !== posB) return posA - posB;
                return a.name.localeCompare(b.name);
            });
        }

        return grouped;
    }, [items]);

    useEffect(() => {
        setDraftStock((current) => {
            let changed = false;
            const next = { ...current };

            for (const [itemId, value] of Object.entries(current)) {
                const item = items.find((candidate) => candidate.id === itemId);
                if (!item) continue;
                if (String(item.stock_quantity ?? 0) === value.trim()) {
                    delete next[itemId];
                    changed = true;
                }
            }

            return changed ? next : current;
        });
    }, [items]);

    const getDraftValue = (item: ItemWithStock) => {
        if (draftStock[item.id] !== undefined) return draftStock[item.id];
        return String(item.stock_quantity ?? 0);
    };

    const clearStockSaveTimer = (itemId: string) => {
        const timer = stockSaveTimersRef.current[itemId];
        if (!timer) return;
        clearTimeout(timer);
        delete stockSaveTimersRef.current[itemId];
    };

    const flushPendingStockSaves = () => {
        Object.values(stockSaveTimersRef.current).forEach((timer) =>
            clearTimeout(timer)
        );
        stockSaveTimersRef.current = {};

        for (const [itemId, rawValue] of Object.entries(
            pendingStockRef.current
        )) {
            const raw = rawValue.trim();
            const parsed = Number(raw);
            if (
                raw === "" ||
                Number.isNaN(parsed) ||
                parsed < 0 ||
                !Number.isInteger(parsed)
            ) {
                continue;
            }

            void supabase
                .from("items")
                .update({
                    stock_quantity: parsed,
                    is_available: parsed > 0,
                })
                .eq("id", itemId)
                .eq("restaurant_id", restaurantId);
        }
    };

    useEffect(() => {
        const handlePageHide = () => flushPendingStockSaves();
        const handleVisibilityChange = () => {
            if (document.hidden) flushPendingStockSaves();
        };

        window.addEventListener("pagehide", handlePageHide);
        document.addEventListener("visibilitychange", handleVisibilityChange);

        return () => {
            flushPendingStockSaves();
            window.removeEventListener("pagehide", handlePageHide);
            document.removeEventListener(
                "visibilitychange",
                handleVisibilityChange
            );
        };
    }, [restaurantId]);

    const updateStockEnabled = async (
        item: ItemWithStock,
        enabled: boolean
    ) => {
        clearStockSaveTimer(item.id);
        delete pendingStockRef.current[item.id];
        setSavingId(item.id);

        const nextQuantity = enabled ? item.stock_quantity ?? 0 : null;
        const payload: StockUpdates = {
            stock_enabled: enabled,
            stock_quantity: nextQuantity,
        };

        const { error } = await supabase
            .from("items")
            .update(payload)
            .eq("id", item.id)
            .eq("restaurant_id", restaurantId);

        setSavingId(null);

        if (error) {
            console.error(error);
            onToast("Erro ao atualizar estoque.", "error");
            return;
        }

        if (!enabled) {
            setDraftStock((current) => {
                const next = { ...current };
                delete next[item.id];
                return next;
            });
        }

        onStockUpdated(item.id, payload);
        onToast("Estoque atualizado.", "success");
    };

    const saveStockQuantity = async (
        item: ItemWithStock,
        rawValue?: string,
        background = false
    ) => {
        const raw = (rawValue ?? getDraftValue(item)).trim();
        const parsed = Number(raw);

        if (
            raw === "" ||
            Number.isNaN(parsed) ||
            parsed < 0 ||
            !Number.isInteger(parsed)
        ) {
            if (!background) {
                onToast("Informe uma quantidade válida.", "error");
            }
            return;
        }

        if (parsed === Number(item.stock_quantity ?? 0)) {
            if (pendingStockRef.current[item.id] === raw) {
                delete pendingStockRef.current[item.id];
            }
            return;
        }

        if (!background) setSavingId(item.id);

        const updates: StockUpdates = {
            stock_quantity: parsed,
            is_available: parsed > 0,
        };

        const { error } = await supabase
            .from("items")
            .update(updates)
            .eq("id", item.id)
            .eq("restaurant_id", restaurantId);

        if (!background) setSavingId(null);

        if (error) {
            console.error(error);
            onToast("Erro ao salvar quantidade.", "error");
            return;
        }

        if (pendingStockRef.current[item.id] === raw) {
            delete pendingStockRef.current[item.id];
        }

        setDraftStock((current) => ({
            ...current,
            [item.id]: String(parsed),
        }));
        onStockUpdated(item.id, updates);
    };

    const scheduleStockQuantitySave = (
        item: ItemWithStock,
        value: string
    ) => {
        clearStockSaveTimer(item.id);
        pendingStockRef.current[item.id] = value;

        const raw = value.trim();
        const parsed = Number(raw);
        if (
            raw === "" ||
            Number.isNaN(parsed) ||
            parsed < 0 ||
            !Number.isInteger(parsed)
        ) {
            return;
        }

        stockSaveTimersRef.current[item.id] = setTimeout(() => {
            delete stockSaveTimersRef.current[item.id];
            void saveStockQuantity(item, value, true);
        }, 300);
    };

    const flushStockQuantitySave = (item: ItemWithStock) => {
        clearStockSaveTimer(item.id);
        void saveStockQuantity(item);
    };

    if (!items) {
        return (
            <div className="flex justify-center py-12">
                <Loader />
            </div>
        );
    }

    const groupedStock = categories.map(category => ({ category, items: itemsByCategory[category.id] || [] })).filter(group => group.items.length > 0);

    return (
        <div className="space-y-4">
            <div>
                <h2 className="text-xl panel-type-xl font-semibold panel-weight-medium text-gray-900 panel-text-primary">
                    Estoque
                </h2>
                <p className="mt-1 text-gray-500 panel-text-secondary">
                    Ative o controle de estoque por produto e defina a quantidade disponível. O produto ficará indisponível automaticamente assim que o estoque acabar. Novos pedidos consomem o estoque automaticamente.
                </p>
            </div>

            <div className="space-y-6">
                <ScrollLoading key={restaurantId} total={countGroupedItems(groupedStock, group => group.items.length)} batchSize={30}>{limit => visibleGroups(groupedStock, group => group.items.length, limit).map(({ group: { category, items }, count }) => (
                        <div key={category.id}>
                            <h3 className="mb-3 text-lg panel-type-lg font-semibold panel-weight-medium text-gray-900 panel-text-primary">
                                {category.name}
                            </h3>

                            <div className="space-y-2">
                                {items.slice(0, count).map(
                                    (item) => {
                                        const enabled = !!item.stock_enabled;
                                        const isSaving = savingId === item.id;

                                        return (
                                            <div
                                                key={item.id}
                                                className="rounded-xl panel-radius-card border panel-control-border border-gray-200 panel-border-standard bg-white px-4 py-3"
                                            >
                                                <div className="flex flex-wrap items-center gap-3">
                                                    <div className="min-w-0 flex-1 basis-32">
                                                        <div className="truncate font-medium text-gray-900 panel-text-primary">
                                                            {item.name}
                                                        </div>
                                                    </div>

                                                    {enabled && (
                                                        <div className="flex w-32 items-center gap-2">
                                                            <div className="min-w-0 flex-1">
                                                                <Input aria-label={`Estoque de ${item.name}`}
                                                                    id={`stock-quantity-${item.id}`}
                                                                    type="number"
                                                                    min={0}
                                                                    step={1}
                                                                    inputMode="numeric"
                                                                    value={getDraftValue(item)}
                                                                    onFocus={(e) => e.currentTarget.select()}
                                                                    onClick={(e) => e.currentTarget.select()}
                                                                    onChange={(e) => {
                                                                        const value = e.target.value;
                                                                        setDraftStock((prev) => ({
                                                                            ...prev,
                                                                            [item.id]: value,
                                                                        }));
                                                                        scheduleStockQuantitySave(
                                                                            item,
                                                                            value
                                                                        );
                                                                    }}
                                                                    onBlur={() =>
                                                                        flushStockQuantitySave(item)
                                                                    }
                                                                    onKeyDown={(e) => {
                                                                        if (e.key === "Enter") {
                                                                            e.currentTarget.blur();
                                                                        }
                                                                    }}
                                                                    disabled={isSaving}
                                                                    className="text-right tabular-nums"
                                                                />
                                                            </div>
                                                            <label htmlFor={`stock-quantity-${item.id}`} className="shrink-0 cursor-text text-sm panel-type-sm text-gray-500 panel-text-secondary">un.</label>
                                                        </div>
                                                    )}

                                                    <Switch
                                                        checked={enabled}
                                                        disabled={isSaving}
                                                        aria-label={`Controlar estoque de ${item.name}`}
                                                        onClick={() => updateStockEnabled(item, !enabled)}
                                                    />
                                                </div>
                                            </div>
                                        );
                                    }
                                )}
                            </div>
                        </div>
                    ))}</ScrollLoading>
            </div>
        </div>
    );
}
