"use client";

import { useMemo, useRef, useState, type ReactNode } from "react";
import { Minus, Plus, Search } from "lucide-react";
import Badge from "@/components/ui/Badge";
import Button from "@/components/ui/Button";
import { CollapsibleChevron, CollapsibleContent, useCollapsible } from "@/components/ui/CollapsibleSection";
import ConfirmModal from "@/components/ui/ConfirmModal";
import { StatusFilter } from "@/components/ui/FilterControls";
import Dropdown from "@/components/ui/Dropdown";
import Input from "@/components/ui/Input";
import Modal from "@/components/ui/Modal";
import { PanelIcon } from "@/components/ui/PanelIcon";
import SaveStatus from "@/components/ui/SaveStatus";
import ScrollLoading, { countGroupedItems, visibleGroups } from "@/components/ui/ScrollLoading";
import TextButton from "@/components/ui/TextButton";
import Switch from "@/components/ui/Switch";
import type { MenuItemType } from "../MenuItemRow";
import { maxQuantity, type StockUpdate, useStockEdits } from "./useStockEdits";

type Category = { id: string; name: string };
type Group = { category: Category; items: MenuItemType[]; allItems: MenuItemType[] };
type Batch = { category: Category; items: MenuItemType[]; action: "restock" | "enable" | "disable" };
type Props = {
    items: MenuItemType[];
    categories: Category[];
    restaurantId: string;
    onStockUpdated: (itemId: string, updates: StockUpdate) => void;
    onToast: (message: string, type: "success" | "error" | "info") => void;
};

const filters = [
    { value: "low", label: "Estoque baixo", variant: "warning" },
    { value: "empty", label: "Esgotados", variant: "danger" },
] as const;
type Filter = "all" | typeof filters[number]["value"];

function normalize(value: string) {
    return value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
}

function stockState(quantity: number) {
    if (quantity === 0) return "empty";
    return quantity <= 5 ? "low" : "normal";
}

function toggleUpdate(item: MenuItemType): StockUpdate {
    return {
        stock_enabled: !item.stock_enabled,
        stock_quantity: item.stock_enabled ? null : item.stock_quantity ?? 0,
    };
}

function StockCategory({ group, disabled, onBatch, children }: {
    group: Group;
    disabled: boolean;
    onBatch: (batch: Batch) => void;
    children: ReactNode;
}) {
    const { expanded, triggerProps, contentId } = useCollapsible({ defaultOpen: true });
    const { category, items, allItems } = group;
    const tracked = items.filter(item => item.stock_enabled);
    const untracked = allItems.filter(item => !item.stock_enabled);
    const checked = untracked.length === 0 ? true : untracked.length === allItems.length ? false : "mixed";
    return (
        <section>
            <div className="flex items-center justify-between gap-2 pl-1 pr-3 sm:pr-4">
                <h3 className="min-w-0 text-xl panel-type-xl font-bold panel-weight-medium text-gray-800 panel-text-primary tracking-tight">
                    <button {...triggerProps} className="flex min-h-9 max-w-full cursor-pointer items-center gap-2 text-left" title={group.category.name}>
                        <CollapsibleChevron expanded={expanded} size="md"
                            className={`text-gray-500 panel-text-secondary ${expanded ? "!rotate-0" : "!-rotate-90"}`} />
                        <span className="min-w-0 break-words">{group.category.name}</span>
                    </button>
                </h3>
                <div className="flex shrink-0 items-center gap-2 sm:gap-4">
                    {tracked.length > 0 && (
                        <TextButton className="min-h-9 text-xs panel-type-xs font-medium hover:text-brand"
                            aria-label="Ajustar em lote" disabled={disabled}
                            onClick={() => onBatch({ category, items: tracked, action: "restock" })}>
                            <span className="@max-[420px]:hidden">Ajustar em lote</span>
                            <span className="@min-[420px]:hidden">Repor</span>
                        </TextButton>
                    )}
                    <Switch checked={checked}
                        aria-label={`Controlar estoque da categoria ${category.name}`} disabled={disabled}
                        onClick={() => onBatch(checked === true
                            ? { category, items: allItems, action: "disable" }
                            : { category, items: untracked, action: "enable" })} />
                </div>
            </div>
            <CollapsibleContent id={contentId} expanded={expanded} className="[overflow-anchor:none]">
                <div className="pt-2">
                    <div className="overflow-hidden rounded-xl panel-radius-card border panel-control-border border-gray-200 panel-border-standard bg-white divide-y divide-[#e2e5e9]">
                        {children}
                    </div>
                </div>
            </CollapsibleContent>
        </section>
    );
}

export default function EstoqueTab({ items, categories, restaurantId, onStockUpdated, onToast }: Props) {
    const stock = useStockEdits(restaurantId, onStockUpdated, onToast);
    const list = useRef<HTMLDivElement>(null);
    const [search, setSearch] = useState("");
    const [categoryId, setCategoryId] = useState("");
    const [filter, setFilter] = useState<Filter>("all");
    const [focused, setFocused] = useState<string>();
    const [bulk, setBulk] = useState<Batch>();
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
            const allItems = byCategory.get(category.id) ?? [];
            const products = allItems
                .filter(item => categoryMatches || normalize(item.name).includes(query))
                .sort((a, b) => (a.position ?? 0) - (b.position ?? 0) || a.name.localeCompare(b.name));
            return products.length ? [{ category, items: products, allItems }] : [];
        });
    }, [categories, categoryId, items, query]);

    const counts = { low: 0, empty: 0 };
    const groups = matches.flatMap(({ category, items, allItems }) => {
        const products = items.filter(item => {
            if (!item.stock_enabled) return filter === "all";
            const state = stockState(item.stock_quantity ?? 0);
            if (state !== "normal") counts[state]++;
            // Keep a row in place while entering a multi-digit quantity under a filter.
            return filter === "all" || filter === state || focused === item.id;
        });
        return products.length ? [{ category, items: products, allItems }] : [];
    });
    const groupSize = (group: Group) => group.items.length;

    function advance(input: HTMLInputElement) {
        const fields = Array.from(list.current!.querySelectorAll<HTMLInputElement>('input[data-stock]:enabled:not([inert] *)'));
        const next = fields[fields.indexOf(input) + 1];
        if (next) next.focus();
        else input.blur();
    }

    const restocking = bulk?.action === "restock";
    const enabling = bulk?.action === "enable";
    const targets = bulk?.items ?? [];
    const targetLabel = targets.length === 1 ? "1 item" : `${targets.length} itens`;
    const units = Number(amount);
    const invalidAmount = !/^\d+$/.test(amount) || units < 1 || units > maxQuantity ||
        targets.some(item => (item.stock_quantity ?? 0) + units > maxQuantity);

    async function applyBatch() {
        if (applying || (restocking && invalidAmount) || !targets.length) return;
        setApplying(true);
        // Bound parallel requests even when the category extends past the rendered batch.
        for (let index = 0; index < targets.length; index += 5) {
            await Promise.all(targets.slice(index, index + 5).map(item => {
                if (!restocking) return stock.schedule(item, toggleUpdate(item), true);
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
        const state = stockState(quantity);
        const disabled = applying || stock.switching(item.id) || stock.conflict(item.id);
        const inputId = `stock-quantity-${item.id}`;
        return (
            <div key={item.id} className="flex h-11 items-center justify-between gap-2 px-3 transition-colors hover:bg-gray-50 sm:px-4">
                <div className="flex min-w-0 flex-1 flex-col items-start gap-x-2 @min-[540px]:flex-row @min-[540px]:items-center">
                    <span className={`max-w-full truncate font-medium ${stock.failed(item.id) ? "" : "@max-[330px]:line-clamp-2 @max-[330px]:whitespace-normal @max-[330px]:leading-4"}`}
                        title={item.name}>{item.name}</span>
                    {item.stock_enabled && value && state !== "normal" && !stock.failed(item.id) && (
                        <Badge className="!py-0.5 @min-[540px]:!py-1 @max-[330px]:!hidden" variant={state === "empty" ? "danger" : "warning"}>
                            {state === "empty" ? "Esgotado" : "Estoque baixo"}
                        </Badge>
                    )}
                    {stock.conflict(item.id) ? (
                        <button type="button" className="cursor-pointer text-sm text-red-700 underline"
                            onClick={() => stock.refresh(item)}>Atualizar<span className="@max-[330px]:hidden"> saldo</span></button>
                    ) : stock.failed(item.id) && (
                        <button type="button" className="cursor-pointer text-sm text-red-700 underline"
                            onClick={() => stock.retry(item.id)}>Tentar<span className="@max-[330px]:hidden"> novamente</span></button>
                    )}
                </div>
                <div className="flex shrink-0 items-center gap-2 sm:gap-4">
                    {item.stock_enabled && (
                        <div className="flex items-center">
                            <TextButton unstyled className="grid h-10 w-8 cursor-pointer place-items-center text-gray-500 hover:text-brand disabled:opacity-30"
                                aria-label={`Diminuir estoque de ${item.name}`} disabled={disabled || quantity === 0}
                                onClick={() => stock.change(item, String(quantity - 1))}>
                                <PanelIcon icon={Minus} iconSize={16} />
                            </TextButton>
                            <label htmlFor={inputId} className={`flex h-10 min-w-11 cursor-text items-center justify-center gap-1 text-sm panel-type-sm font-medium tabular-nums ${
                                state === "empty" ? "@max-[330px]:text-red-700" : state === "low" ? "@max-[330px]:text-yellow-700" : ""
                            }`}>
                                <input id={inputId} data-stock="" aria-label={`Estoque de ${item.name}`}
                                    inputMode="numeric" value={value} disabled={disabled}
                                    className="min-w-[1ch] max-w-[10ch] cursor-text bg-transparent p-0 text-right focus:outline-none! focus:ring-0 focus:shadow-[inset_0_-1px_0_currentColor]"
                                    style={{ width: `${value.length || 1}ch` }}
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
                                <span className="text-gray-500 panel-text-secondary">un.</span>
                            </label>
                            <TextButton unstyled className="grid h-10 w-8 cursor-pointer place-items-center text-gray-500 hover:text-brand disabled:opacity-30"
                                aria-label={`Aumentar estoque de ${item.name}`} disabled={disabled || quantity >= maxQuantity}
                                onClick={() => stock.change(item, String(quantity + 1))}>
                                <PanelIcon icon={Plus} iconSize={16} />
                            </TextButton>
                        </div>
                    )}
                    <Switch checked={!!item.stock_enabled} disabled={disabled || stock.pending(item.id)}
                        aria-label={`Controlar estoque de ${item.name}`}
                        onClick={() => stock.schedule(item, toggleUpdate(item), true)} />
                </div>
            </div>
        );
    }

    return (
        <div className="@container space-y-3">
            <SaveStatus status={stock.status} />
            <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,1.35fr)] items-center gap-2 @max-[330px]:grid-cols-[minmax(0,1fr)_196px] @min-[720px]:grid-cols-[minmax(0,1fr)_30%_auto] @min-[720px]:gap-3">
                <Input icon={<PanelIcon icon={Search} className="@max-[330px]:!hidden" />} placeholder="Buscar"
                    className="@max-[330px]:!pl-2 @max-[330px]:placeholder-shown:!pr-2"
                    aria-label="Buscar item ou categoria" value={search}
                    onChange={event => setSearch(event.target.value)}
                    onClear={() => setSearch("")} />
                <Dropdown aria-label="Categoria" value={categoryId}
                    options={[{ value: "", label: "Todas as categorias" }, ...categories.map(category => ({ value: category.id, label: category.name }))]}
                    onChange={event => setCategoryId(event.target.value)} />
                <div role="group" aria-label="Situação do estoque"
                    className="col-span-2 flex flex-wrap items-center gap-x-2.5 px-1 @min-[720px]:col-span-1">
                    {filters.map(({ value, label, variant }) => (
                        <StatusFilter key={value} name={label} label={`${label} (${counts[value]})`}
                            variant={variant} selected={filter === value} mobile
                            onClick={() => setFilter(filter === value ? "all" : value)}>
                            <span>{counts[value]}</span>
                        </StatusFilter>
                    ))}
                </div>
            </div>
            <div className="space-y-4" ref={list}>
                {!groups.length && <p className="py-6 text-center text-gray-500 panel-text-secondary">Nenhum item encontrado.</p>}
                <ScrollLoading key={JSON.stringify([query, categoryId, filter])}
                    total={countGroupedItems(groups, groupSize)} batchSize={30}>
                    {limit => visibleGroups(groups, groupSize, limit).map(({ group, count }) => (
                        <StockCategory key={group.category.id} group={group}
                            disabled={applying || group.allItems.some(item => stock.pending(item.id))}
                            onBatch={batch => {
                                setBulk(batch);
                                setAmount("");
                            }}>
                            {group.items.slice(0, count).map(renderProduct)}
                        </StockCategory>
                    ))}
                </ScrollLoading>
            </div>
            <ConfirmModal open={!!bulk && !restocking} isLoading={applying} inlineActions
                onClose={() => { if (!applying) setBulk(undefined); }} onConfirm={applyBatch}
                variant={enabling ? "primary" : "danger"}
                title={enabling ? "Ativar o controle de estoque em toda a categoria?" : "Desativar o controle de estoque em toda a categoria?"}
                description={enabling
                    ? `O controle será ativado em ${targetLabel} de “${bulk?.category.name}”. Itens com saldo zero ficam indisponíveis.`
                    : `As quantidades de ${targetLabel} de “${bulk?.category.name}” serão apagadas.`}
                confirmLabel={enabling ? "Ativar" : "Desativar"} />
            <Modal open={restocking} height={580} className="max-w-md" showCloseButton onClose={() => { if (!applying) setBulk(undefined); }}>
                <div className="space-y-4 p-4 sm:p-5">
                    <h3 className="break-words pr-9 text-lg font-semibold">{bulk?.category.name}</h3>
                    <Input label="Quantas unidades adicionar a cada item?"
                        inputMode="numeric" placeholder="Ex. 10" value={amount} disabled={applying}
                        onChange={event => { if (/^\d*$/.test(event.target.value)) setAmount(event.target.value); }} />
                    <div>
                        <p className="mb-2 text-sm font-medium">
                            Reposição para {targetLabel}
                        </p>
                        <ul className="max-h-44 divide-y divide-[#e2e5e9] overflow-y-auto rounded-lg border border-[#e2e5e9] px-3">
                            {targets.map(item => {
                                const previous = item.stock_quantity ?? 0;
                                return (
                                    <li key={item.id} className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 py-2 text-sm">
                                        <span className="min-w-0 flex-1 basis-28 [overflow-wrap:anywhere]">{item.name}</span>
                                        <span className="ml-auto tabular-nums">
                                            <span className="text-gray-500 panel-text-secondary">{previous} un.</span>
                                            {!invalidAmount && (
                                                <strong className="font-medium"> → {previous + units} un.</strong>
                                            )}
                                        </span>
                                    </li>
                                );
                            })}
                        </ul>
                    </div>
                    <div className="flex flex-wrap justify-end gap-2">
                        <Button variant="secondary" disabled={applying} onClick={() => setBulk(undefined)}>Cancelar</Button>
                        <Button loading={applying} disabled={invalidAmount || !targets.length} onClick={applyBatch}>
                            Repor {targetLabel}
                        </Button>
                    </div>
                </div>
            </Modal>
        </div>
    );
}
