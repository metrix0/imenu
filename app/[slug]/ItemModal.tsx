// app/[slug]/ItemModal.tsx
"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Share } from "lucide-react";
import Image from "next/image";
import { Restaurant, Item, Subitem, Subcategory, CartItem, PizzaCatalogItem, Category, ItemsByCategory } from "@/lib/types/types";
import { useCartStore } from "@/lib/stores/costumer/cartStore";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import { icons } from "@/lib/utils/fontawesome";
import {formatPrice, formatPriceNoRS, promotionPrice} from "@/lib/utils/formatPrice";
import ModalMobile from "@/components/ui/HybridModal";
import Loader from "@/components/ui/Loader";
import Tooltip from "@/components/ui/Tooltip";
import { captureConsumerEvent } from "@/lib/analytics/captureConsumerEvent";
import { CONSUMER_EVENTS } from "@/lib/analytics/consumerEvents";
import { metaCommerceData, type TrackMetaFunnelEvent } from "@/lib/analytics/metaEvents";

import SearchModal from "./SearchModal";
import ItemMediaGallery from "./ItemMediaGallery";
import { MenuDisplayPrice } from "./StartingPriceLabels";
import { isPizzaItem, parsePizzaSettings, pricePizza } from "@/lib/pizza/pricing";

function ShareProduct({ slug, item }: { slug: string; item: Item }) {
    const [feedback, setFeedback] = useState<"copied" | "manual" | null>(null);
    const url = "https://www.imenuapp.com.br/" + encodeURIComponent(slug) + "?p=" + encodeURIComponent(item.id);
    useEffect(() => {
        if (feedback !== "copied") return;
        const timeout = setTimeout(() => setFeedback(null), 2500);
        return () => clearTimeout(timeout);
    }, [feedback]);

    async function share() {
        setFeedback(null);
        if (typeof navigator.share === "function") {
            try {
                await navigator.share({ title: item.name, url });
                return;
            } catch (error) {
                if (error instanceof Error && error.name === "AbortError") return;
            }
        }
        try {
            await navigator.clipboard.writeText(url);
            setFeedback("copied");
        } catch {
            setFeedback("manual");
        }
    }

    return <>
        <button type="button" aria-label="Compartilhar produto" title="Compartilhar produto" onClick={share}
            className="-my-1.5 -mr-2 flex size-11 cursor-pointer items-center justify-center justify-self-end rounded-full text-[var(--im-menu-muted,#626973)] hover:bg-[var(--im-menu-soft,#f3f4f6)]">
            <Share aria-hidden size={20} strokeWidth={1.8} />
        </button>
        {feedback && <div role="status" className="col-span-2 mt-1 text-sm font-medium text-[var(--im-menu-muted,#626973)]">
            {feedback === "copied" ? "Link copiado!" : <label>Copie o link do produto
                <input className="mt-1 block w-full rounded border border-[var(--im-menu-border,#e5e7eb)] bg-transparent p-2 text-base" readOnly value={url}
                    onFocus={event => event.target.select()} onClick={event => event.currentTarget.select()} />
            </label>}
        </div>}
    </>;
}

type Props = {
    readOnly?: boolean;
    canOrder?: boolean;
    channel?: "delivery" | "mesa";
    restaurant: Restaurant;
    item: Item;
    subcategories: Subcategory[];
    loading: boolean;
    error?: string;
    onRetry?: () => void;
    onClose: () => void;
    deliveryTax: { lowest: number; highest: number  } | null;
    deliveryTime: { lowest: number; highest: number  } | null;
    onAdd?: () => void;
    trackMeta?: TrackMetaFunnelEvent;
    slug?: string;
    flavorSearch: boolean;
    setFlavorSearch: (open: boolean) => void;
};

export default function ItemModal({
                                      restaurant,
                                      item,
                                      subcategories,
                                      loading,
                                      onClose,
                                        deliveryTax,
                                      deliveryTime,
    onAdd, trackMeta, slug, error, onRetry, readOnly = false, canOrder = false, channel = "delivery", flavorSearch, setFlavorSearch
                                  }: Props) {
    const [qty, setQty] = useState(1);
    const [observation, setObservation] = useState("");
    const [open, setOpen] = useState(false);
    const [selected, setSelected] = useState<Record<string, Set<string>>>({});
    const [selectedQuantities, setSelectedQuantities] = useState<Record<string, Record<string, number>>>({});
    const addToCart = useCartStore((s) => s.addItem);
    const pizzaSettings = parsePizzaSettings(restaurant.pizza_settings);
    const eligibleForPizza = !readOnly && isPizzaItem(item, pizzaSettings);
    const [flavorCount, setFlavorCount] = useState(1);
    const [extraFlavors, setExtraFlavors] = useState<PizzaCatalogItem[]>([]);
    const mounted = useRef(true);
    useEffect(() => {
        mounted.current = true;
        return () => { mounted.current = false; };
    }, []);
    const [catalog, setCatalog] = useState<PizzaCatalogItem[]>([]);
    const [loadingFlavors, setLoadingFlavors] = useState(false);
    const [pizzaError, setPizzaError] = useState("");
    const shownItem = extraFlavors.at(-1) || item;
    const isSubsequentFlavor = extraFlavors.length > 0;
    const needsNextFlavor = flavorCount > extraFlavors.length + 1;
    const firstFlavor: PizzaCatalogItem = { ...item, subcategories };
    const flavors = [firstFlavor, ...extraFlavors];
    const modalStart = useRef<HTMLDivElement>(null);
    const detailsScroll = useRef<HTMLDivElement>(null);
    const subcategoryRefs = useRef<Record<string, HTMLDivElement | null>>({});
    useEffect(() => {
        if (detailsScroll.current) detailsScroll.current.scrollTop = 0;
        modalStart.current?.scrollIntoView?.({ block: "start" });
    }, [extraFlavors.length]);


    useEffect(() => {
        setTimeout(() => setOpen(true), 10);
    }, []);

    useEffect(() => {
        captureConsumerEvent(CONSUMER_EVENTS.itemViewed, {
            restaurant_id: restaurant.id,
            restaurant_slug: slug || null,
            item_id: item.id,
            item_name: item.name,
            item_price_cents: item.price_cents,
        });
    }, [item.id, item.name, item.price_cents, restaurant.id, slug]);

    const closeWithAnimation = () => {
        setOpen(false);
        setTimeout(onClose, 200);
    };

    const changeQty = (delta: number) =>
        setQty((q) => Math.max(1, Math.min(99, q + delta)));

    const scrollToNextSubcategory = (sc: Subcategory) => {
        if (typeof window === "undefined" || window.innerWidth >= 768 || sc.subitems.length < 5) return;

        const currentIndex = subcategories.findIndex((subcategory) => subcategory.id === sc.id);
        const nextSubcategory = subcategories[currentIndex + 1];
        if (!nextSubcategory) return;

        window.requestAnimationFrame(() => {
            subcategoryRefs.current[nextSubcategory.id]?.scrollIntoView({
                behavior: "smooth",
                block: "start",
            });
        });
    };

    const toggleSubitem = (sc: Subcategory, si: Subitem) => {
        setSelected((prev) => {
            const set = new Set(prev[sc.id] || []);
            const single = sc.max_select === 1 || sc.max_select === 0;

            if (single && set.has(si.id)) {
                set.delete(si.id);
                return { ...prev, [sc.id]: set };
            }

            if (single) {
                set.clear();
                set.add(si.id);
            } else {
                if (set.has(si.id)) set.delete(si.id);
                else set.add(si.id);

                if (sc.max_select > 0 && set.size > sc.max_select) {
                    const first = set.values().next().value;
                    if (first) set.delete(first);
                }
            }

            return { ...prev, [sc.id]: set };
        });
    };

    const getQuantityGroupCount = (group?: Record<string, number>) =>
        Object.values(group || {}).reduce((sum, currentQuantity) => sum + currentQuantity, 0);

    const changeSubitemQuantity = (sc: Subcategory, si: Subitem, delta: number) => {
        setSelectedQuantities((prev) => {
            const group = { ...(prev[sc.id] || {}) };
            const currentQuantity = group[si.id] || 0;
            const currentGroupCount = getQuantityGroupCount(group);

            if (delta > 0 && ((sc.max_select > 0 && currentGroupCount >= sc.max_select) ||
                (sc.max_per_option != null && currentQuantity >= sc.max_per_option))) {
                return prev;
            }

            const nextQuantity = Math.max(0, Math.min(99, currentQuantity + delta));
            if (nextQuantity === 0) delete group[si.id];
            else group[si.id] = nextQuantity;

            return { ...prev, [sc.id]: group };
        });
    };

    const extrasTotal = useMemo(() => {
        let sum = 0;
        for (const sc of subcategories) {
            if (sc.allow_multiple_units) {
                const quantities = selectedQuantities[sc.id];
                if (!quantities) continue;
                for (const si of sc.subitems) {
                    sum += si.price_cents * (quantities[si.id] || 0);
                }
                continue;
            }

            const ids = selected[sc.id];
            if (!ids) continue;
            for (const si of sc.subitems) if (ids.has(si.id)) sum += si.price_cents;
        }
        return sum;
    }, [selected, selectedQuantities, subcategories]);

    const selectedSubitems = useMemo(() => {
        const selectedSubitems: CartItem["selectedSubitems"] = [];

        for (const sc of subcategories) {
            if (sc.allow_multiple_units) {
                const quantities = selectedQuantities[sc.id];
                if (!quantities) continue;

                for (const si of sc.subitems) {
                    const quantity = quantities[si.id] || 0;
                    if (quantity > 0) {
                        selectedSubitems.push({
                            subcategoryId: sc.id,
                            subcategoryName: sc.name,
                            subitemId: si.id,
                            subitemName: si.name,
                            price_cents: si.price_cents,
                            quantity,
                        });
                    }
                }
                continue;
            }

            const ids = selected[sc.id];
            if (!ids) continue;

            for (const si of sc.subitems) {
                if (ids.has(si.id)) {
                    selectedSubitems.push({
                        subcategoryId: sc.id,
                        subcategoryName: sc.name,
                        subitemId: si.id,
                        subitemName: si.name,
                        price_cents: si.price_cents,
                    });
                }
            }
        }

        return selectedSubitems;
    }, [subcategories, selected, selectedQuantities]);

    let pizzaQuote: ReturnType<typeof pricePizza> | undefined;
    let quoteError = "";
    if (isSubsequentFlavor) {
        try { pizzaQuote = pricePizza(flavors, selectedSubitems, pizzaSettings.pricing_rule); }
        catch (e) { quoteError = e instanceof Error ? e.message : "Combinação indisponível."; }
    }
    const unitTotal = pizzaQuote?.unit_price_cents ?? item.price_cents + extrasTotal;
    const total = unitTotal * qty;
    const displayedTotal = pizzaQuote ? total :
        promotionPrice({
            ...item,
            unit_price_cents: unitTotal,
            qty,
        }) ?? total;

    const missingRequired = useMemo(() => {
        return subcategories.some((sc) => {
            if (sc.min_select <= 0) return false;
            if (sc.allow_multiple_units) {
                return getQuantityGroupCount(selectedQuantities[sc.id]) < sc.min_select;
            }
            const ids = selected[sc.id];
            return !ids || ids.size < sc.min_select;
        });
    }, [selected, selectedQuantities, subcategories]);

    const canAdd = !loading && !error && !loadingFlavors && !missingRequired && !quoteError;
    const disabledReason = !canOrder
        ? "O restaurante está fechado no momento."
        : missingRequired
            ? "Selecione os adicionais obrigatórios antes de adicionar."
            : error || quoteError || (loading || loadingFlavors ? "Carregando opções..." : "");

    const showFlavorSearch = async () => {
        setPizzaError("");
        if (catalog.length) { setFlavorSearch(true); return; }
        setLoadingFlavors(true);
        try {
            const response = await fetch(`/api/restaurants/${restaurant.id}/pizza/catalog?channel=${channel}`);
            const data = await response.json();
            if (!response.ok) throw new Error(data.error);
            if (!mounted.current) return;
            setCatalog(data.items);
            setFlavorSearch(true);
        } catch (e) { setPizzaError(e instanceof Error ? e.message : "Não foi possível carregar os sabores."); }
        finally { setLoadingFlavors(false); }
    };

    const handleAdd = () => {
        if (readOnly || !canAdd || !canOrder) return;
        if (needsNextFlavor) { void showFlavorSearch(); return; }


        addToCart({
            id: crypto.randomUUID(),
            base_item_id: item.id,
            name: pizzaQuote?.name ?? item.name,
            pizza: pizzaQuote?.pizza,
            image: item.image_public_url || "",
            qty,
            unit_price_cents: unitTotal,
            total_cents: total,
            observation,
            selectedSubitems: pizzaQuote?.selectedSubitems ?? selectedSubitems,
            promotion: pizzaQuote ? undefined : item.promotion ?? undefined
        });

        const cart = useCartStore.getState();
        const cartTotalCents = cart.items.reduce(
            (sum, cartItem) =>
                sum + (promotionPrice(cartItem) || cartItem.total_cents),
            0
        );
        const cartItemCount = cart.items.reduce(
            (sum, cartItem) => sum + cartItem.qty,
            0
        );

        captureConsumerEvent(CONSUMER_EVENTS.itemAddedToCart, {
            restaurant_id: restaurant.id,
            restaurant_slug: slug || null,
            item_id: item.id,
            item_name: item.name,
            quantity: qty,
            item_total_cents: displayedTotal,
            cart_total_cents: cartTotalCents,
            cart_item_count: cartItemCount,
        });

        trackMeta?.("AddToCart", metaCommerceData([{ id: item.id, quantity: qty }], displayedTotal));

        if (onAdd) {
            closeWithAnimation();
            setTimeout(() =>{
                onAdd();
            }, 200)

        }
        else{
            closeWithAnimation();

        }
    };

    const taxText = () => {
        if (!deliveryTax) return null;

        if(deliveryTax.lowest === deliveryTax.highest){
            return `R$ ${formatPriceNoRS(deliveryTax.lowest)}`
        }
        return `R$ ${formatPriceNoRS(deliveryTax.lowest)}-${formatPriceNoRS(deliveryTax.highest )}`
    }

    const deliveryTimeText = deliveryTime
        ? deliveryTime.lowest === deliveryTime.highest
            ? `${deliveryTime.lowest} min`
            : `${deliveryTime.lowest}–${deliveryTime.highest} min`
        : null;
    const deliveryTaxText = taxText();

    const renderOptions = () => {
        if (error) return (
            <div className="px-4 py-8">
                <p role="alert" className="text-sm text-[var(--im-menu-error-text,#b91c1c)]">{error}</p>
                <button type="button" className="mt-3 text-[var(--im-menu-link,#f14400)]" onClick={onRetry}>Tentar novamente</button>
            </div>
        );
        if (loading) return (
            <div className="flex items-center justify-center h-[55vh]">
                <Loader />
            </div>
        );
        return (
            <>
                <div className="mt-6">
                    {eligibleForPizza && !isSubsequentFlavor && <section aria-labelledby="pizza-flavors-title">
                        <div className="bg-[var(--im-menu-soft,#f3f4f6)] px-4 py-3">
                            <p id="pizza-flavors-title" className="font-semibold text-[var(--im-menu-muted,#4b5563)]">Sabores</p>
                            <p className="text-[13px] text-[var(--im-menu-muted,#4b5563)]">Em quantos sabores você quer dividir?</p>
                        </div>
                        <div className="flex flex-wrap gap-2 px-4 py-3" role="group" aria-label="Quantidade de sabores">
                            {Array.from({ length: pizzaSettings.max_flavors }, (_, index) => index + 1).map(n => <button type="button" key={n} aria-pressed={flavorCount === n} onClick={() => { setFlavorCount(n); setPizzaError(""); }} className={`rounded-xl border px-4 py-3 text-sm ${flavorCount === n ? "border-[var(--im-menu-action,#f14400)] bg-[var(--im-menu-action,#f14400)] text-white" : "border-[var(--im-menu-border,#e5e7eb)]"}`}>{n} {n === 1 ? "sabor" : "sabores"}</button>)}
                        </div>
                        <div
                            aria-hidden={flavorCount <= 1}
                            className={`grid transition-all duration-200 ease-out ${flavorCount > 1 ? "grid-rows-[1fr] opacity-100" : "grid-rows-[0fr] opacity-0"}`}
                        >
                            <div className="overflow-hidden">
                                <p className="px-4 text-sm text-[var(--im-menu-muted,#6b7280)]">{pizzaSettings.pricing_rule === "highest" ? "Vale o preço do sabor mais caro." : "Vale a média dos preços dos sabores."} Os complementos abaixo valem para a pizza inteira.</p>
                            </div>
                        </div>
                    </section>}
                    {isSubsequentFlavor && <div className="space-y-3 px-4">
                        <p className="font-semibold">Sabor {flavors.length} de {flavorCount}</p>
                        <ul className="text-sm text-[var(--im-menu-muted,#4b5563)]">{flavors.map((flavor, index) => <li key={index}>1/{flavorCount} {flavor.name}</li>)}</ul>
                        <p className="text-sm text-[var(--im-menu-muted,#6b7280)]">Complementos e observação do primeiro sabor mantidos para a pizza inteira.</p>
                        <button type="button" className="text-sm text-[var(--im-menu-link,#f14400)]" onClick={() => { setExtraFlavors(previous => previous.slice(0, -1)); setPizzaError(""); }}>Voltar ao sabor anterior</button>
                    </div>}
                    {(pizzaError || quoteError) && <p role="alert" className="px-4 py-3 text-sm text-[var(--im-menu-error-text,#b91c1c)]">{pizzaError || quoteError}</p>}
                    {(!isSubsequentFlavor ? subcategories : []).map((sc) => {
                        const set = selected[sc.id];
                        const quantities = selectedQuantities[sc.id] || {};
                        const quantityGroupCount = getQuantityGroupCount(quantities);
                        const quantityLimitReached = sc.max_select > 0 && quantityGroupCount >= sc.max_select;
                        const isSingle =
                            sc.max_select === 1 || sc.max_select === 0;

                        return (
                            <div
                                key={sc.id}
                                ref={(element) => {
                                    subcategoryRefs.current[sc.id] = element;
                                }}
                                className="mt-4"
                            >
                                <div className="bg-[var(--im-menu-soft,#f3f4f6)] px-4 py-3 flex justify-between">
                                    <div>
                                        <p className="font-semibold text-[var(--im-menu-muted,#4b5563)] 2xl:text-lg">
                                            {sc.name}
                                        </p>
                                        {!readOnly && <p className="text-[13px] 2xl:text-lg text-[var(--im-menu-muted,#4b5563)]">
                                            {sc.min_select > 1
                                                ? sc.min_select === sc.max_select
                                                    ? `Escolha ${sc.min_select}`
                                                    : sc.max_select > 0
                                                        ? `Escolha de ${sc.min_select} a ${sc.max_select}`
                                                        : `Escolha ao menos ${sc.min_select}`
                                                : sc.max_select > 0
                                                    ? `Escolha até ${sc.max_select}`
                                                    : "Escolha o quanto quiser"}
                                            {sc.allow_multiple_units && sc.max_per_option != null && `. Até ${sc.max_per_option} por tipo.`}
                                        </p>}
                                    </div>

                                    {!readOnly && sc.min_select > 0 && (
                                        <span className="text-[11px] 2xl:text-lg  text-[var(--im-menu-muted,#4b5563)] px-2 py-1 rounded-full">
                                            OBRIGATÓRIO
                                        </span>
                                    )}
                                </div>

                                {[...sc.subitems]
                                    .sort((a, b) => (a.position ?? 0) - (b.position ?? 0))
                                    .map((si) => {
                                        if (readOnly) {
                                            return (
                                                <div key={si.id} className="2xl:text-lg w-full px-4 py-3 flex items-center justify-between gap-4">
                                                    <p className="font-medium">{si.name.replace(/\n/g, " ")}</p>
                                                    {si.price_cents > 0 && (
                                                        <p className="shrink-0 text-[13px] 2xl:text-lg text-[var(--im-menu-muted,#6b7280)]">+ {formatPrice(si.price_cents)}</p>
                                                    )}
                                                </div>
                                            );
                                        }
                                        if (sc.allow_multiple_units) {
                                            const quantity = quantities[si.id] || 0;

                                            return (
                                                <div
                                                    key={si.id}
                                                    className="2xl:text-lg w-full px-4 py-3 flex items-center justify-between gap-4"
                                                >
                                                    <div className="text-left">
                                                        <p className="font-medium 2xl:text-lg">
                                                            {si.name.replace(/\n/g, " ")}
                                                        </p>

                                                        {si.price_cents > 0 && (
                                                            <p className="text-[13px] 2xl:text-lg text-[var(--im-menu-muted,#6b7280)]">
                                                                + {formatPrice(si.price_cents)}
                                                            </p>
                                                        )}
                                                    </div>

                                                    {quantity === 0 ? (
                                                        <button
                                                            type="button"
                                                            aria-label={`Adicionar ${si.name}`}
                                                            disabled={quantityLimitReached || (sc.max_per_option != null && quantity >= sc.max_per_option)}
                                                            onClick={() => {
                                                                changeSubitemQuantity(sc, si, 1);
                                                                if (sc.max_select > 0 && quantityGroupCount + 1 === sc.max_select) {
                                                                    scrollToNextSubcategory(sc);
                                                                }
                                                            }}
                                                            className="cursor-pointer size-11 shrink-0 rounded-full border border-[var(--im-menu-border,#d1d5db)] bg-[var(--im-menu-soft,#f3f4f6)] text-[var(--im-menu-muted,#6b7280)] flex items-center justify-center disabled:cursor-default disabled:opacity-40"
                                                        >
                                                            <FontAwesomeIcon icon={icons.faPlus} className="text-xs 2xl:text-lg" />
                                                        </button>
                                                    ) : (
                                                        <div className="flex shrink-0 items-center rounded-xl border border-[var(--im-menu-border,#e5e7eb)]">
                                                            <button
                                                                type="button"
                                                                aria-label={`Remover ${si.name}`}
                                                                onClick={() => changeSubitemQuantity(sc, si, -1)}
                                                                className="size-11 shrink-0 flex items-center justify-center text-[var(--im-menu-subtle,#9ca3af)] cursor-pointer"
                                                            >
                                                                <FontAwesomeIcon icon={icons.faMinus} />
                                                            </button>
                                                            <span className="min-w-5 text-center text-[15px] 2xl:text-lg">{quantity}</span>
                                                            <button
                                                                type="button"
                                                                aria-label={`Adicionar ${si.name}`}
                                                                disabled={quantityLimitReached || (sc.max_per_option != null && quantity >= sc.max_per_option)}
                                                                onClick={() => {
                                                                    changeSubitemQuantity(sc, si, 1);
                                                                    if (sc.max_select > 0 && quantityGroupCount + 1 === sc.max_select) {
                                                                        scrollToNextSubcategory(sc);
                                                                    }
                                                                }}
                                                                className="size-11 shrink-0 flex items-center justify-center text-[var(--im-menu-link,#f14400)] cursor-pointer disabled:cursor-default disabled:opacity-40"
                                                            >
                                                                <FontAwesomeIcon icon={icons.faPlus} />
                                                            </button>
                                                        </div>
                                                    )}
                                                </div>
                                            );
                                        }

                                        const isSelected = set?.has(si.id);

                                    return (
                                        <button
                                            key={si.id}
                                            onClick={() => {
                                                toggleSubitem(sc, si);
                                                if (!isSelected && sc.max_select > 0 && (set?.size ?? 0) + 1 === sc.max_select) {
                                                    scrollToNextSubcategory(sc);
                                                }
                                            }}
                                            className="cursor-pointer 2xl:text-lg w-full px-4 py-3 flex justify-between"
                                        >
                                            <div className="text-left">
                                                <p className="font-medium 2xl:text-lg">
                                                    {si.name.replace(/\n/g, " ")}
                                                </p>

                                                {si.price_cents > 0 && (
                                                    <p className="text-[13px] 2xl:text-lg text-[var(--im-menu-muted,#6b7280)]">
                                                        + {formatPrice(si.price_cents)}
                                                    </p>
                                                )}
                                            </div>

                                            <div className="flex items-center ">
                                                {isSingle ? (
                                                    <span
                                                        className={`cursor-pointer size-11 shrink-0 rounded-full border flex items-center justify-center ${
                                                            isSelected
                                                                ? "border-[var(--im-menu-action,#f14400)] bg-[var(--im-menu-action,#f14400)] text-white"
                                                                : "border-[var(--im-menu-border,#d1d5db)] bg-[var(--im-menu-soft,#f3f4f6)] text-[var(--im-menu-subtle,#9ca3af)]"
                                                        }`}
                                                    >
                                                        <FontAwesomeIcon icon={icons.faCheck} className={"text-xs 2xl:text-lg"}/>
                                                    </span>
                                                ) : (
                                                    <span
                                                        className={`size-11 shrink-0 rounded-full border flex items-center justify-center 2xl:text-lg ${
                                                            isSelected
                                                                ? "border-[var(--im-menu-action,#f14400)] bg-[var(--im-menu-action,#f14400)] text-white"
                                                                : "border-[var(--im-menu-border,#d1d5db)] bg-[var(--im-menu-soft,#f3f4f6)] text-[var(--im-menu-subtle,#9ca3af)]"
                                                        }`}
                                                    >
                                                        {isSelected ? "–" : "+"}
                                                    </span>
                                                )}
                                            </div>
                                        </button>
                                    );
                                })}
                            </div>
                        );
                    })}
                </div>

                {!readOnly && !isSubsequentFlavor && <div className="px-4 mt-8">
                    <p className="text-[15px] 2xl:text-lg font-semibold text-[var(--im-menu-muted,#6b7280)]">
                        <FontAwesomeIcon icon={icons.faComment} /> Alguma observação?
                    </p>

                    <textarea
                        value={observation}
                        onChange={(e) =>
                            setObservation(e.target.value.slice(0, 140))
                        }
                        className="w-full mt-2 2xl:mt-4 2xl:text-lg p-3 border border-[var(--im-menu-border,#e5e7eb)] rounded-xl text-sm resize-none"
                        rows={3}
                        placeholder="Ex: tirar cebola..."
                    />
                </div>}
            </>
        );
    };

    const catalogCategories = Array.from(new Map(catalog.filter(p => p.category).map(p => [p.category!.id, p.category!])).values()) as Category[];
    const catalogByCategory = catalog.reduce<ItemsByCategory>((result, product) => {
        const id = product.category_id || product.category?.id || "";
        (result[id] ||= []).push(product);
        return result;
    }, {});

    return (
        <>
        <ModalMobile
            open={open}
            onClose={closeWithAnimation}
            height={0.93}
            dragRegionHeight={48}
            handle={false}
            xPadding={false}
            className={"md:!max-h-[80vh] md:!mb-[11vh] 2xl:max-w-4xl"}
        >

            <div ref={modalStart} className={"md:grid md:grid-cols-2"}>

            <div className="relative w-full h-[260px] md:h-auto md:aspect-square">
                <ItemMediaGallery key={shownItem.id} name={shownItem.name} image={shownItem.image_public_url} media={shownItem.gallery_media} />

                <button
                    type="button"
                    aria-label="Fechar item"
                    onClick={closeWithAnimation}
                    className="absolute z-40 left-4 2xl:text-xl 2xl:w-15 2xl:h-10 cursor-pointer top-6 w-10 h-10 bg-white/95 text-[#1d1d1d] shadow-sm rounded-full flex items-center justify-center"
                >
                    <FontAwesomeIcon icon={icons.faChevronDown} className={"block md:!hidden"} />
                    <FontAwesomeIcon icon={icons.faTimes} className={"!hidden md:!block"} />
                </button>

                <div className="absolute left-4 bottom-4 bg-[var(--im-menu-surface,#fff)] shadow-md rounded-full px-3 2xl:px-5 pr-4 2xl:pr-8 py-2 2xl:py-2 flex items-center gap-2 leading-none">
                    {restaurant.logo_url && (
                        <Image
                            src={restaurant.logo_url}
                            alt=""
                            width={48}
                            height={48}
                            className="w-8 h-8 2xl:w-12 2xl:h-12 rounded-full object-cover"
                        />
                    )}

                    <div>
                        <span className="text-[13px] font-semibold 2xl:text-md">
                            {restaurant.name}
                        </span>
                        {!readOnly && (deliveryTimeText || deliveryTaxText) && (
                            <>
                                <br />
                                <span className="text-[12px] text-[var(--im-menu-muted,#4b5563)] 2xl:text-md">
                                    {deliveryTimeText}
                                    {deliveryTimeText && deliveryTaxText && <> • </>}
                                    {deliveryTaxText && (
                                        <span className="text-[var(--im-menu-success-text,#15b058)]">{deliveryTaxText}</span>
                                    )}
                                </span>
                            </>
                        )}
                    </div>
                </div>
            </div>

            <div ref={detailsScroll} className="pb-32 md:h-[80vh] md:overflow-y-auto md:p-4 md:pb-0">
                <div className={" md:pb-62"}>
                    <div className="mt-3 px-4">

                        <div className="mb-2 grid grid-cols-[minmax(0,1fr)_auto] items-start gap-x-2">
                            <h1 className="break-words text-[22px] font-semibold 2xl:text-3xl">{shownItem.name}</h1>
                            {slug && channel === "delivery" && <ShareProduct key={shownItem.id} slug={slug} item={shownItem} />}
                        </div>

                        {shownItem.description && (
                            <p className="text-[15px] 2xl:text-lg text-[var(--im-menu-text-soft,#374151)] mb-3">
                                {shownItem.description}
                            </p>
                        )}

                        <p className="text-[18px] font-semibold 2xl:text-lg">
                            {pizzaQuote ? <><span className="block text-xs font-normal text-[var(--im-menu-muted,#6b7280)]">Preço Final</span>{formatPrice(unitTotal)}</> : (item.promotion && item.promotion.value > 0) ? <><span className={"text-[var(--im-menu-success-text,#15b058)]"}><MenuDisplayPrice item={item} /></span> <span className={"font-normal text-[var(--im-menu-subtle,#9ca3af)] line-through text-xs"}><MenuDisplayPrice item={item} original /></span></>
                                : <><MenuDisplayPrice item={item} /></>
                            }
                        </p>
                    </div>

                    {renderOptions()}
                </div>
            </div>

            </div>

            {!readOnly && <div className="absolute left-0 right-0 bottom-0 bg-[var(--im-menu-surface,#fff)] border-t border-[var(--im-menu-border,#e5e7eb)] pt-5 pb-14 md:pb-8 px-4 flex items-center gap-3">
                <div className="flex items-center border border-[var(--im-menu-border,#e5e7eb)] rounded-xl shrink-0 min-w-28 justify-between">
                    <button
                        aria-label="Diminuir quantidade"
                        onClick={() => changeQty(-1)}
                        className="size-11 shrink-0 flex items-center justify-center text-[var(--im-menu-subtle,#9ca3af)] cursor-pointer  2xl:text-lg"
                    >
                        <FontAwesomeIcon icon={icons.faMinus} />
                    </button>

                    <span className="text-[16px]  2xl:text-lg">{qty}</span>

                    <button
                        aria-label="Aumentar quantidade"
                        onClick={() => changeQty(1)}
                        className="size-11 shrink-0 flex items-center justify-center text-[var(--im-menu-link,#f14400)] cursor-pointer  2xl:text-lg"
                    >
                        <FontAwesomeIcon icon={icons.faPlus} />
                    </button>
                </div>

                <Tooltip
                    text={disabledReason}
                    showOnClick
                    portal={false}
                    parentClassName="flex-1"
                    size="line"
                    tooltipClassName="text-center"
                >
                    <button
                        aria-disabled={!canAdd || !canOrder}
                        onClick={handleAdd}
                        className={`cursor-pointer w-full 2xl:text-lg rounded-xl px-2 sm:px-5 min-h-11 py-3 flex flex-wrap gap-x-1 items-center justify-between text-sm font-semibold ${
                            !canOrder
                                ? "bg-[var(--im-menu-raised,#e5e7eb)] text-[var(--im-menu-subtle,#9ca3af)]"
                                : canAdd
                                    ? "bg-[var(--im-menu-action,#f14400)] text-white"
                                    : "bg-[var(--im-menu-raised,#e5e7eb)] text-[var(--im-menu-subtle,#9ca3af)]"
                        }`}
                    >
                        <span>{loadingFlavors ? "Carregando..." : needsNextFlavor ? "Próximo Sabor" : "Adicionar"}</span>
                        <span>{formatPrice(displayedTotal)}</span>
                    </button>
                </Tooltip>
            </div>}
        </ModalMobile>
        {flavorSearch && <SearchModal
            categories={catalogCategories}
            itemsByCategory={catalogByCategory}
            flavorStep={{ current: flavors.length + 1, total: flavorCount }}
            onClose={() => setFlavorSearch(false)}
            getFinalPrice={candidate => {
                try {
                    const next = catalog.find(p => p.id === candidate.id)!;
                    return { price: pricePizza([...flavors, next], selectedSubitems, pizzaSettings.pricing_rule).unit_price_cents };
                } catch (e) { return { error: e instanceof Error ? e.message : "Combinação indisponível." }; }
            }}
            onSelect={candidate => {
                const next = catalog.find(p => p.id === candidate.id);
                if (!next) return;
                setExtraFlavors(previous => [...previous, next]);
                setFlavorSearch(false);
            }}
        />}
        </>
    );
}
