"use client";

import { useMemo, useRef, useState } from "react";
import { Minus, PackagePlus, Plus, Search, SlidersHorizontal } from "lucide-react";
import Badge from "@/components/ui/Badge";
import Button from "@/components/ui/Button";
import { CollapsibleChevron, useCollapsible } from "@/components/ui/CollapsibleSection";
import { FilterButton, FilterPanel, StatusFilter } from "@/components/ui/FilterControls";
import Dropdown from "@/components/ui/Dropdown";
import Input from "@/components/ui/Input";
import Modal from "@/components/ui/Modal";
import { PanelIcon } from "@/components/ui/PanelIcon";
import SaveStatus from "@/components/ui/SaveStatus";
import ScrollLoading, { countGroupedItems, visibleGroups } from "@/components/ui/ScrollLoading";
import Switch from "@/components/ui/Switch";
import type { MenuItemType } from "../MenuItemRow";
import { maxQuantity, type StockUpdate, useStockEdits } from "./useStockEdits";

type Category = { id: string; name: string };
type Group = { category: Category; items: MenuItemType[] };
type Props = {
    items: MenuItemType[];
    categories: Category[];
    restaurantId: string;
    onStockUpdated: (itemId: string, updates: StockUpdate) => void;
    onToast: (message: string, type: "success" | "error" | "info") => void;
};

const filters = [
    { value: "tracked", label: "Controlados", variant: "info" },
    { value: "low", label: "Estoque baixo", variant: "warning" },
    { value: "empty", label: "Esgotados", variant: "danger" },
] as const;
type Filter = "all" | typeof filters[number]["value"];

function normalize(value: string) {
    return value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
}

function stockState(quantity: number, threshold: number) {
    if (quantity === 0) return "empty";
    return quantity <= threshold ? "low" : "normal";
}

function readThreshold(key: string) {
    try {
        const value = Number(localStorage.getItem(key));
        if (Number.isInteger(value) && value > 0 && value <= maxQuantity) return value;
    } catch { /* Storage can be unavailable in private browsing. */ }
    return 5;
}

export default function EstoqueTab({ items, categories, restaurantId, onStockUpdated, onToast }: Props) {
    const stock = useStockEdits(restaurantId, onStockUpdated, onToast);
    const list = useRef<HTMLDivElement>(null);
    const [search, setSearch] = useState("");
    const [categoryId, setCategoryId] = useState("");
    const mobileFilters = useCollapsible();
    const [filter, setFilter] = useState<Filter>("all");
    const [collapsed, setCollapsed] = useState<string[]>([]);
    const [focused, setFocused] = useState<string>();
    const thresholdKey = `imenu:stock-threshold:${restaurantId}`;
    const [threshold, setThreshold] = useState(() => readThreshold(thresholdKey));
    const [settings, setSettings] = useState(false);
    const [bulk, setBulk] = useState<Group>();
    const [action, setAction] = useState("add");
    const [amount, setAmount] = useState("");
    const [applying, setApplying] = useState(false);

    const query = normalize(search.trim());
    const matches = useMemo(() => {
        const byCategory = new Map<string, MenuItemType[]>();
        for (const item of items) {
            const group = byCategory.get(item.category_id) ?? [];
            group.push(item);
            byCategory.set(item.category_id, group);
        }
        return categories.flatMap(category => {
            if (categoryId && category.id !== categoryId) return [];
            const categoryMatches = normalize(category.name).includes(query);
            const products = (byCategory.get(category.id) ?? [])
                .filter(item => categoryMatches || normalize(item.name).includes(query))
                .sort((a, b) => (a.position ?? 0) - (b.position ?? 0) || a.name.localeCompare(b.name));
            return products.length ? [{ category, items: products }] : [];
        });
    }, [categories, categoryId, items, query]);

    const counts = { tracked: 0, low: 0, empty: 0 };
    const groups = matches.flatMap(({ category, items }) => {
        const products = items.filter(item => {
            if (!item.stock_enabled) return filter === "all";
            counts.tracked++;
            const state = stockState(item.stock_quantity ?? 0, threshold);
            if (state !== "normal") counts[state]++;
            // Keep a row in place while entering a multi-digit quantity under a filter.
            return filter === "all" || filter === "tracked" || filter === state || focused === item.id;
        });
        return products.length ? [{ category, items: products }] : [];
    });
    const groupSize = (group: Group) => collapsed.includes(group.category.id) ? 0 : group.items.length;

    function advance(input: HTMLInputElement) {
        const fields = Array.from(list.current!.querySelectorAll<HTMLInputElement>("input[data-stock]:enabled"));
        const next = fields[fields.indexOf(input) + 1];
        if (next) next.focus();
        else input.blur();
    }

    const tracked = bulk?.items.filter(item => item.stock_enabled) ?? [];
    const untracked = bulk?.items.filter(item => !item.stock_enabled) ?? [];
    const targets = action === "add" ? tracked : untracked;
    const units = Number(amount);
    const invalidAmount = !/^\d+$/.test(amount) || units < 1 || units > maxQuantity ||
        (action === "add" && targets.some(item => (item.stock_quantity ?? 0) + units > maxQuantity));

    async function applyBatch() {
        if (applying || invalidAmount || !targets.length) return;
        setApplying(true);
        // Bound parallel requests even when the category extends past the rendered batch.
        for (let index = 0; index < targets.length; index += 5) {
            await Promise.all(targets.slice(index, index + 5).map(item => {
                if (action === "enable") return stock.schedule(item, { stock_enabled: true, stock_quantity: units }, true);
                const previous = item.stock_quantity ?? 0;
                return stock.schedule(item, {
                    stock_quantity: previous + units,
                    ...(previous === 0 ? { is_available: true } : {}),
                }, true);
            }));
        }
        setApplying(false);
        setBulk(undefined);
    }

    function renderProduct(item: MenuItemType) {
        const value = stock.value(item);
        const quantity = Number(value);
        const state = stockState(quantity, threshold);
        const disabled = applying || stock.switching(item.id) || stock.conflict(item.id);
        const inputId = `stock-quantity-${item.id}`;
        return (
            <div key={item.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 px-3 py-2 sm:px-4">
                <div className="flex min-w-0 flex-1 basis-40 flex-wrap items-center gap-x-2 gap-y-1">
                    <span className="break-words [overflow-wrap:anywhere] font-medium">{item.name}</span>
                    {item.stock_enabled && value && state !== "normal" && (
                        <Badge variant={state === "empty" ? "danger" : "warning"}>
                            {state === "empty" ? "Esgotado" : "Estoque baixo"}
                        </Badge>
                    )}
                    {stock.conflict(item.id) ? (
                        <button type="button" className="cursor-pointer text-sm text-red-700 underline"
                            onClick={() => stock.refresh(item)}>Atualizar saldo</button>
                    ) : stock.failed(item.id) && (
                        <button type="button" className="cursor-pointer text-sm text-red-700 underline"
                            onClick={() => stock.retry(item.id)}>Tentar novamente</button>
                    )}
                </div>
                <div className="ml-auto flex items-center gap-3">
                    {item.stock_enabled && (
                        <div className="flex items-center gap-1.5">
                            <Button variant="secondary" iconOnly aria-label={`Diminuir estoque de ${item.name}`}
                                leftIcon={<PanelIcon icon={Minus} />} disabled={disabled || quantity === 0}
                                onClick={() => stock.change(item, String(quantity - 1))} />
                            <div className="w-20">
                                <Input id={inputId} data-stock="" aria-label={`Estoque de ${item.name}`}
                                    inputMode="numeric" value={value} disabled={disabled}
                                    className="text-center tabular-nums"
                                    onFocus={event => {
                                        setFocused(item.id);
                                        event.currentTarget.select();
                                    }}
                                    onClick={event => event.currentTarget.select()}
                                    onChange={event => stock.change(item, event.target.value)}
                                    onBlur={() => {
                                        setFocused(undefined);
                                        stock.finish(item);
                                    }}
                                    onKeyDown={event => {
                                        if (event.key === "Enter") {
                                            event.preventDefault();
                                            advance(event.currentTarget);
                                        }
                                    }} />
                            </div>
                            <label htmlFor={inputId} className="cursor-text text-sm text-gray-500 panel-text-secondary">un.</label>
                            <Button variant="secondary" iconOnly aria-label={`Aumentar estoque de ${item.name}`}
                                leftIcon={<PanelIcon icon={Plus} />} disabled={disabled || quantity >= maxQuantity}
                                onClick={() => stock.change(item, String(quantity + 1))} />
                        </div>
                    )}
                    <Switch checked={!!item.stock_enabled} disabled={disabled || stock.pending(item.id)}
                        aria-label={`Controlar estoque de ${item.name}`}
                        onClick={() => stock.schedule(item, {
                            stock_enabled: !item.stock_enabled,
                            stock_quantity: item.stock_enabled ? null : item.stock_quantity ?? 0,
                        }, true)} />
                </div>
            </div>
        );
    }

    const categoryFilter = (
        <Dropdown aria-label="Categoria" value={categoryId}
            options={[{ value: "", label: "Todas as categorias" }, ...categories.map(category => ({ value: category.id, label: category.name }))]}
            onChange={event => { setCategoryId(event.target.value); setCollapsed([]); }} />
    );

    function statusFilters(mobile: boolean) {
        return (
            <div role="group" aria-label="Situação do estoque" className="flex flex-wrap items-center gap-x-2.5 px-1">
                {filters.map(({ value, label, variant }) => (
                    <StatusFilter key={value} name={label} label={`${label} (${counts[value]})`}
                        variant={variant} selected={filter === value} mobile={mobile}
                        onClick={() => {
                            setFilter(filter === value ? "all" : value);
                            setCollapsed([]);
                        }}>
                        <span>{counts[value]}</span>
                    </StatusFilter>
                ))}
            </div>
        );
    }

    return (
        <div className="@container space-y-4">
            <SaveStatus status={stock.status} />
            <div>
                <div className="flex items-center gap-2 @min-[900px]:gap-3">
                    <div className="min-w-0 flex-1">
                        <Input icon={<PanelIcon icon={Search} />} placeholder="Buscar"
                            aria-label="Buscar item ou categoria" value={search}
                            onChange={event => { setSearch(event.target.value); setCollapsed([]); }}
                            onClear={() => setSearch("")} />
                    </div>
                    <div className="hidden min-w-0 w-1/4 @min-[900px]:block">{categoryFilter}</div>
                    <div className="hidden @min-[900px]:block">{statusFilters(false)}</div>
                    <FilterButton disclosure={mobileFilters} iconOnly label="Filtrar estoque"
                        className="@min-[900px]:hidden" count={Number(!!categoryId) + Number(filter !== "all")}
                        onClear={() => {
                            setCategoryId("");
                            setFilter("all");
                            setCollapsed([]);
                        }} />
                    <Button variant="secondary" iconOnly aria-label="Configurar estoque baixo" title="Configurar estoque baixo"
                        leftIcon={<PanelIcon icon={SlidersHorizontal} />} onClick={() => setSettings(!settings)}
                        aria-expanded={settings} />
                </div>
                <FilterPanel disclosure={mobileFilters} className="@min-[900px]:hidden" contentClassName="space-y-2 pt-3 pb-1">
                    {categoryFilter}
                    {statusFilters(true)}
                </FilterPanel>
            </div>
            {settings && (
                <div className="flex flex-wrap items-center gap-3 rounded-[10px] border border-[#e2e5e9] panel-border-standard bg-white p-3">
                    <label htmlFor="stock-limit">Estoque baixo até</label>
                    <div className="w-20">
                        <Input id="stock-limit" inputMode="numeric" defaultValue={threshold}
                            onFocus={event => event.currentTarget.select()}
                            onKeyDown={event => { if (event.key === "Enter") event.currentTarget.blur(); }}
                            onBlur={event => {
                                const raw = event.currentTarget.value;
                                if (!/^\d+$/.test(raw) || Number(raw) < 1 || Number(raw) > maxQuantity) {
                                    event.currentTarget.value = String(threshold);
                                    onToast("Informe um limite válido.", "error");
                                    return;
                                }
                                setThreshold(Number(raw));
                                try { localStorage.setItem(thresholdKey, raw); }
                                catch { onToast("Limite válido apenas nesta sessão.", "info"); }
                            }} />
                    </div>
                    <span className="text-gray-500 panel-text-secondary">un.</span>
                    <span className="text-xs text-gray-500 panel-text-secondary">Limite salvo neste navegador</span>
                </div>
            )}
            <div className="space-y-4" ref={list}>
                {!groups.length && <p className="py-6 text-center text-gray-500 panel-text-secondary">Nenhum item encontrado.</p>}
                <ScrollLoading key={JSON.stringify([query, categoryId, filter])}
                    total={countGroupedItems(groups, groupSize)} batchSize={30}>
                    {limit => visibleGroups(groups, groupSize, limit).map(({ group, count }) => {
                        const { category, items } = group;
                        const expanded = !collapsed.includes(category.id);
                        return (
                            <section key={category.id} className="overflow-hidden rounded-[10px] border border-[#e2e5e9] panel-border-standard bg-white">
                                <div className="flex flex-wrap items-center gap-x-3 bg-[#f7f8fa] px-3 py-1 sm:px-4">
                                    <h3 className="min-w-0 flex-1 basis-32">
                                        <button type="button" aria-expanded={expanded} aria-controls={`group-${category.id}`}
                                            className="flex min-h-11 w-full cursor-pointer items-center gap-2 text-left font-medium"
                                            onClick={() => setCollapsed(expanded ? [...collapsed, category.id] : collapsed.filter(id => id !== category.id))}>
                                            <CollapsibleChevron expanded={expanded} size="md" />
                                            <span className="[overflow-wrap:anywhere]">{category.name}</span>
                                            <span className="text-xs text-gray-500 panel-text-secondary">{items.length}</span>
                                        </button>
                                    </h3>
                                    <button type="button" className="flex min-h-10 cursor-pointer items-center gap-1.5 text-sm font-medium text-[#c43700] disabled:opacity-50"
                                        disabled={applying || items.some(item => stock.pending(item.id))}
                                        onClick={() => {
                                            setBulk(group);
                                            setAmount("");
                                            setAction(items.some(item => item.stock_enabled) ? "add" : "enable");
                                        }}>
                                        <PanelIcon icon={PackagePlus} /> Ajustar em lote
                                    </button>
                                </div>
                                <div id={`group-${category.id}`} hidden={!expanded} className="divide-y divide-[#e2e5e9] border-t border-[#e2e5e9] panel-border-standard">
                                    {items.slice(0, count).map(renderProduct)}
                                </div>
                            </section>
                        );
                    })}
                </ScrollLoading>
            </div>
            <Modal open={!!bulk} height={440} className="max-w-md" showCloseButton onClose={() => { if (!applying) setBulk(undefined); }}>
                <div className="space-y-4 p-5">
                    <h3 className="pr-8 text-lg font-semibold">Ajustar em lote</h3>
                    <p className="break-words font-medium">{bulk?.category.name}</p>
                    <Dropdown label="Ação" value={action} onChange={event => setAction(event.target.value)}
                        options={[
                            { value: "add", label: "Repor estoque", disabled: !tracked.length },
                            { value: "enable", label: "Ativar controle", disabled: !untracked.length },
                        ]} disabled={applying} />
                    <Input label={action === "add" ? "Adicionar por item (un.)" : "Quantidade inicial por item (un.)"}
                        inputMode="numeric" value={amount} disabled={applying}
                        onChange={event => { if (/^\d*$/.test(event.target.value)) setAmount(event.target.value); }} />
                    <p className="text-sm text-gray-500 panel-text-secondary">
                        {targets.length === 1 ? "1 item" : `${targets.length} itens`} {action === "add" ? "com controle" : "sem controle"}
                        {query || filter !== "all" ? " nos resultados filtrados" : " nesta categoria"}.
                        {action === "add" && " Itens esgotados voltam a ficar disponíveis."}
                    </p>
                    <div className="flex justify-end gap-2">
                        <Button variant="secondary" disabled={applying} onClick={() => setBulk(undefined)}>Cancelar</Button>
                        <Button loading={applying} disabled={invalidAmount || !targets.length} onClick={applyBatch}>
                            {action === "add" ? "Repor estoque" : "Ativar controle"}
                        </Button>
                    </div>
                </div>
            </Modal>
        </div>
    );
}
