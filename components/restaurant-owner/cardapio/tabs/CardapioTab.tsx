"use client";

import ScrollLoading, { countGroupedItems, visibleGroups } from "@/components/ui/ScrollLoading";
import { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { PanelIcon } from "@/components/ui/PanelIcon";
import { IA_PLUS_MENU_ORDERING } from "@/lib/addons/products";

import { supabase } from "@/lib/database/supabaseClient";
import Input from "@/components/ui/Input";
import Button from "@/components/ui/Button";
import Dropdown from "@/components/ui/Dropdown";
import CategorySection from "@/components/restaurant-owner/cardapio/CategorySection";
import OrganizeCategoriesModal from "@/components/restaurant-owner/cardapio/OrganizeCategoriesModal";
import { MenuItemType } from "@/components/restaurant-owner/cardapio/MenuItemRow";
import { planItemMove, type ItemOrderChange, type ItemDropTarget } from "@/lib/menu/itemOrder";
import type { Category } from "@/lib/types/types";
import { Sparkles as LucideSparkles, Layers as LucideLayers, Plus as LucidePlus, GripVertical as LucideGripVertical, Search as LucideSearch, ScanLine as LucideScanLine, FileText as LucideFileText, Image as LucideImage } from "lucide-react";

const COLLAPSE_TTL = 6 * 60 * 60 * 1000;
const PREVIOUS_COLLAPSE_TTL = 4 * 60 * 60 * 1000;
const LEGACY_COLLAPSE_TTL = 24 * 60 * 60 * 1000;
type CollapseState = { restaurantId: string; ids: string[]; expiresAt: number };

function readCollapseState(restaurantId: string): CollapseState {
    const empty = { restaurantId, ids: [], expiresAt: 0 };
    try {
        const stored = JSON.parse(localStorage.getItem(`imenu:menu-collapsed:${restaurantId}`) ?? "null");
        if (Array.isArray(stored)) {
            return { restaurantId, ids: stored.filter((id): id is string => typeof id === "string"), expiresAt: Date.now() + COLLAPSE_TTL };
        }
        if (Array.isArray(stored?.ids) && typeof stored.expiresAt === "number") {
            const savedTtl = stored.ttl === COLLAPSE_TTL || stored.ttl === PREVIOUS_COLLAPSE_TTL ? stored.ttl : LEGACY_COLLAPSE_TTL;
            const expiresAt = stored.expiresAt - savedTtl + COLLAPSE_TTL;
            if (expiresAt > Date.now()) {
                return { restaurantId, ids: stored.ids.filter((id: unknown): id is string => typeof id === "string"), expiresAt };
            }
        }
    } catch { /* Collapse remains usable without storage. */ }
    return empty;
}

interface CardapioTabProps {
    categories: Category[];
    items: MenuItemType[];
    restaurantId: string;
    onRefresh: () => void;
    onItemUpdated: (item: MenuItemType) => void;
    onItemsReordered: (changes: ItemOrderChange[]) => void;
    onOrderError: () => void;
    onEditCategory: (cat: Category) => void;
    onOpenItemDetails: (item: MenuItemType) => void;
    onNewCategory: () => void;
    onAIScanMenu?: React.Dispatch<React.SetStateAction<boolean>> | (() => void);
    onOpenSettings?: () => void;
}

export default function CardapioTab({
    categories,
    items,
    restaurantId,
    onRefresh,
    onItemUpdated,
    onItemsReordered,
    onOrderError,
    onEditCategory,
    onOpenItemDetails,
    onNewCategory,
    onAIScanMenu,
    onOpenSettings,
}: CardapioTabProps) {
    const router = useRouter();
    const aiMenuId = useId();
    const aiMenuRef = useRef<HTMLDivElement>(null);
    const aiTriggerRef = useRef<HTMLButtonElement>(null);
    const positionAIMenu = useCallback(() => {
        const menu = aiMenuRef.current;
        const trigger = aiTriggerRef.current;
        if (!menu || !trigger || !menu.matches(":popover-open")) return;
        const rect = trigger.getBoundingClientRect();
        if (!rect.width || rect.bottom <= 0 || rect.top >= window.innerHeight) {
            menu.hidePopover();
            return;
        }
        const available = window.innerWidth - 16;
        menu.style.minWidth = `${Math.min(rect.width, available)}px`;
        menu.style.maxWidth = `${available}px`;
        const width = menu.offsetWidth;
        const below = window.innerHeight - rect.bottom - 12;
        const above = rect.top - 12;
        const upwards = below < menu.scrollHeight && above > below;
        Object.assign(menu.style, {
            left: `${Math.max(8, Math.min(rect.right - width, window.innerWidth - width - 8))}px`,
            top: upwards ? "auto" : `${rect.bottom + 6}px`,
            bottom: upwards ? `${window.innerHeight - rect.top + 6}px` : "auto",
            maxHeight: `${Math.max(44, upwards ? above : below)}px`,
            transformOrigin: upwards ? "bottom" : "top",
        });
    }, []);
    useEffect(() => {
        window.addEventListener("resize", positionAIMenu);
        window.addEventListener("scroll", positionAIMenu, true);
        return () => {
            window.removeEventListener("resize", positionAIMenu);
            window.removeEventListener("scroll", positionAIMenu, true);
        };
    }, [positionAIMenu]);
    const [searchTerm, setSearchTerm] = useState("");
    const [selectedCategoryId, setSelectedCategoryId] = useState("");
    const [collapsedCategories, setCollapsedCategories] = useState(() => readCollapseState(restaurantId));
    const [filteredCollapse, setFilteredCollapse] = useState<{ key: string; ids: string[] }>({ key: "", ids: [] });
    const collapseStorageKey = `imenu:menu-collapsed:${restaurantId}`;
    useLayoutEffect(() => {
        const state = readCollapseState(restaurantId);
        setCollapsedCategories(state);
        try {
            const stored = JSON.parse(localStorage.getItem(collapseStorageKey) ?? "null");
            if (stored && !state.expiresAt) {
                localStorage.removeItem(collapseStorageKey);
            } else if (state.expiresAt && stored?.ttl !== COLLAPSE_TTL) {
                localStorage.setItem(collapseStorageKey, JSON.stringify({ ids: state.ids, expiresAt: state.expiresAt, ttl: COLLAPSE_TTL }));
            }
        } catch { /* optional persistence */ }
    }, [restaurantId, collapseStorageKey]);
    const [localCategories, setLocalCategories] = useState<Category[]>(categories);
    const [draggedCatId, setDraggedCatId] = useState<string | null>(null);
    const [mobileDragPreview, setMobileDragPreview] = useState<{
        name: string;
        x: number;
        y: number;
    } | null>(null);
    const [organizerOpen, setOrganizerOpen] = useState(false);
    const [organizerSaving, setOrganizerSaving] = useState(false);

    const localCategoriesRef = useRef<Category[]>(categories);
    const mobileDraggedCatIdRef = useRef<string | null>(null);
    const activePointerIdRef = useRef<number | null>(null);
    const mobilePointerStartRef = useRef<{ x: number; y: number } | null>(null);
    const mobileDidMoveRef = useRef(false);
    const desktopDidDragRef = useRef(false);
    const desktopCategoryDragIntentRef = useRef<string | null>(null);
    const normalizedRestaurantRef = useRef<string | null>(null);

    useEffect(() => {
        const featured = categories.find((category) => category.position === 1);
        const visibleOrder =
            featured && categories[0]?.id !== featured.id
                ? [
                      featured,
                      ...categories.filter(
                          (category) => category.id !== featured.id
                      ),
                  ]
                : categories;
        const normalized = visibleOrder.map((category, index) => ({
            ...category,
            position: index + 1,
        }));

        setLocalCategories(normalized);
        localCategoriesRef.current = normalized;
        setSelectedCategoryId(current => current && !categories.some(category => category.id === current) ? "" : current);

        const needsNormalization =
            categories.length === normalized.length &&
            categories.some(
                (category, index) =>
                    category.id !== normalized[index]?.id ||
                    category.position !== index + 1
            );

        if (
            needsNormalization &&
            normalizedRestaurantRef.current !== restaurantId
        ) {
            normalizedRestaurantRef.current = restaurantId;
            void Promise.all(
                normalized.map((category) =>
                    supabase
                        .from("categories")
                        .update({ position: category.position })
                        .eq("id", category.id)
                )
            ).then((results) => {
                const failed = results.find((result) => result.error);
                if (failed?.error) {
                    console.error(
                        "Erro ao normalizar ordem das categorias:",
                        failed.error
                    );
                }
            });
        }
    }, [categories, restaurantId]);

    const isFiltering = searchTerm.length > 0 || selectedCategoryId !== "";
    const [itemDropTarget, setItemDropTarget] = useState<ItemDropTarget | null>(null);
    const [itemPreview, setItemPreview] = useState<{ name: string; x: number; y: number } | null>(null);
    const [itemSaving, setItemSaving] = useState(false);
    const itemSavingRef = useRef(false);
    const itemDragRef = useRef<{ id: string; name: string; pointerId?: number; startX: number; startY: number; moved: boolean } | null>(null);
    const itemTargetRef = useRef<ItemDropTarget | null>(null);
    const itemPointerRef = useRef<{ x: number; y: number } | null>(null);
    const itemFrameRef = useRef<number>(0);

    const updateItemTarget = useCallback((x: number, y: number) => {
        const element = document.elementFromPoint(x, y);
        const category = element?.closest<HTMLElement>("[data-category-id]");
        const row = element?.closest<HTMLElement>("[data-menu-item-id]");
        const categoryId = category?.dataset.categoryId;
        const itemId = row?.dataset.menuItemId ?? null;
        const rect = row?.getBoundingClientRect();
        const target = categoryId && itemId !== itemDragRef.current?.id
            ? { categoryId, itemId, after: !!rect && y > rect.top + rect.height / 2 }
            : null;
        const previous = itemTargetRef.current;
        if (previous?.categoryId === target?.categoryId && previous?.itemId === target?.itemId && previous?.after === target?.after) return;
        itemTargetRef.current = target;
        setItemDropTarget(target);
    }, []);

    const clearItemDrag = useCallback(() => {
        itemDragRef.current = null;
        itemTargetRef.current = null;
        itemPointerRef.current = null;
        cancelAnimationFrame(itemFrameRef.current);
        setItemDropTarget(null);
        setItemPreview(null);
    }, []);

    const finishItemDrag = useCallback(async (commit: boolean) => {
        const drag = itemDragRef.current;
        const target = itemTargetRef.current;
        clearItemDrag();
        if (!commit || !drag?.moved || !target || itemSavingRef.current) return;
        if (!categories.some(category => category.id === target.categoryId)) return;
        const changes = planItemMove(items, drag.id, target);
        if (!changes.length) return;
        itemSavingRef.current = true;
        setItemSaving(true);
        try {
            const results = await Promise.allSettled(changes.map(change =>
                supabase.from("items").update({ category_id: change.category_id, position: change.position })
                    .eq("id", change.id).eq("restaurant_id", restaurantId).select("id").single()
            ));
            if (results.some(result => result.status === "rejected" || result.value.error || !result.value.data)) {
                throw new Error("Não foi possível salvar a ordem dos itens.");
            }
            onItemsReordered(changes);
        } catch (error) {
            console.error("Erro ao mover item:", error);
            onOrderError();
            onRefresh();
        } finally {
            itemSavingRef.current = false;
            setItemSaving(false);
        }
    }, [categories, items, restaurantId, clearItemDrag, onItemsReordered, onOrderError, onRefresh]);

    const startItemDrag = (event: React.DragEvent, item: MenuItemType) => {
        event.stopPropagation();
        if (itemSavingRef.current || itemDragRef.current || draggedCatId || mobileDraggedCatIdRef.current) {
            event.preventDefault();
            return;
        }
        itemDragRef.current = { id: item.id, name: item.name, startX: event.clientX, startY: event.clientY, moved: true };
        event.dataTransfer.effectAllowed = "move";
        event.dataTransfer.setData("text/plain", item.id);
    };

    const startItemPointer = (event: React.PointerEvent<HTMLSpanElement>, item: MenuItemType) => {
        if (event.pointerType === "mouse" || !event.isPrimary || itemSavingRef.current || itemDragRef.current || draggedCatId || mobileDraggedCatIdRef.current) return;
        event.preventDefault();
        event.stopPropagation();
        itemDragRef.current = { id: item.id, name: item.name, pointerId: event.pointerId, startX: event.clientX, startY: event.clientY, moved: false };
    };

    useEffect(() => {
        const scrollFrame = () => {
            const point = itemPointerRef.current;
            if (!point || !itemDragRef.current?.moved) return;
            let scroller = document.elementFromPoint(point.x, point.y) as HTMLElement | null;
            while (scroller && !(scroller.scrollHeight > scroller.clientHeight && /auto|scroll/.test(getComputedStyle(scroller).overflowY))) {
                scroller = scroller.parentElement;
            }
            const scrollRoot = scroller ?? document.scrollingElement;
            const rect = scroller?.getBoundingClientRect();
            const top = Math.max(0, rect?.top ?? 0);
            const bottom = Math.min(window.innerHeight, rect?.bottom ?? window.innerHeight);
            const delta = point.y < top + 64 ? -Math.min(20, (top + 64 - point.y) / 3)
                : point.y > bottom - 64 ? Math.min(20, (point.y - bottom + 64) / 3) : 0;
            if (scrollRoot && delta) {
                scrollRoot.scrollTop += delta;
                updateItemTarget(point.x, point.y);
            }
            itemFrameRef.current = requestAnimationFrame(scrollFrame);
        };
        const move = (event: PointerEvent) => {
            const drag = itemDragRef.current;
            if (!drag || drag.pointerId !== event.pointerId) return;
            if (!drag.moved && Math.hypot(event.clientX - drag.startX, event.clientY - drag.startY) < 6) return;
            event.preventDefault();
            const firstMove = !drag.moved;
            drag.moved = true;
            itemPointerRef.current = { x: event.clientX, y: event.clientY };
            setItemPreview({ name: drag.name, x: event.clientX, y: event.clientY });
            updateItemTarget(event.clientX, event.clientY);
            if (firstMove) itemFrameRef.current = requestAnimationFrame(scrollFrame);
        };
        const up = (event: PointerEvent) => {
            if (!itemDragRef.current || itemDragRef.current.pointerId !== event.pointerId) return;
            updateItemTarget(event.clientX, event.clientY);
            void finishItemDrag(true);
        };
        const cancel = (event: PointerEvent) => {
            if (itemDragRef.current?.pointerId === event.pointerId) clearItemDrag();
        };
        const blur = () => clearItemDrag();
        const hidden = () => { if (document.hidden) clearItemDrag(); };
        window.addEventListener("pointermove", move, { passive: false });
        window.addEventListener("pointerup", up);
        window.addEventListener("pointercancel", cancel);
        window.addEventListener("blur", blur);
        document.addEventListener("visibilitychange", hidden);
        return () => {
            window.removeEventListener("pointermove", move);
            window.removeEventListener("pointerup", up);
            window.removeEventListener("pointercancel", cancel);
            window.removeEventListener("blur", blur);
            document.removeEventListener("visibilitychange", hidden);
        };
    }, [clearItemDrag, finishItemDrag, updateItemTarget]);
    useEffect(() => () => cancelAnimationFrame(itemFrameRef.current), []);


    const saveOrder = useCallback(async (finalList: Category[]) => {
        try {
            const normalized = finalList.map((category, index) => ({
                ...category,
                position: index + 1,
            }));
            const results = await Promise.all(
                normalized.map((category) =>
                    supabase
                        .from("categories")
                        .update({ position: category.position })
                        .eq("id", category.id)
                )
            );
            const failed = results.find((result) => result.error);
            if (failed?.error) throw failed.error;
        } catch (error) {
            console.error("Erro ao salvar ordem das categorias:", error);
            throw error;
        }
    }, []);

    const handleDragStart = (e: React.DragEvent, catId: string) => {
        if (desktopCategoryDragIntentRef.current !== catId) {
            e.preventDefault();
            e.stopPropagation();
            return;
        }

        desktopDidDragRef.current = true;
        setDraggedCatId(catId);
        e.dataTransfer.effectAllowed = "move";
        const target = e.currentTarget as HTMLElement;
        setTimeout(() => {
            target.style.opacity = "0.4";
        }, 0);
    };

    const handleDragEnd = (e: React.DragEvent) => {
        const target = e.currentTarget as HTMLElement;
        target.style.opacity = "1";
        setDraggedCatId(null);
        desktopCategoryDragIntentRef.current = null;
        window.setTimeout(() => {
            desktopDidDragRef.current = false;
        }, 0);
    };

    const handleDragOver = (e: React.DragEvent, targetCatId: string) => {
        e.preventDefault();
        if (!draggedCatId || draggedCatId === targetCatId) return;

        const currentList = [...localCategories];
        const draggedIndex = currentList.findIndex(
            (category) => category.id === draggedCatId
        );
        const targetIndex = currentList.findIndex(
            (category) => category.id === targetCatId
        );
        if (draggedIndex === -1 || targetIndex === -1) return;

        const [removed] = currentList.splice(draggedIndex, 1);
        currentList.splice(targetIndex, 0, removed);
        const updatedList = currentList.map((category, index) => ({
            ...category,
            position: index + 1,
        }));
        setLocalCategories(updatedList);
        localCategoriesRef.current = updatedList;
    };

    const handleFinalDragEnd = (e: React.DragEvent) => {
        handleDragEnd(e);
        void saveOrder(localCategoriesRef.current);
    };

    const reorderMobileCategory = useCallback((targetCatId: string) => {
        const draggedCatId = mobileDraggedCatIdRef.current;
        if (!draggedCatId || draggedCatId === targetCatId) return;

        const currentList = [...localCategoriesRef.current];
        const draggedIndex = currentList.findIndex(
            (category) => category.id === draggedCatId
        );
        const targetIndex = currentList.findIndex(
            (category) => category.id === targetCatId
        );
        if (draggedIndex === -1 || targetIndex === -1) return;

        const [removed] = currentList.splice(draggedIndex, 1);
        currentList.splice(targetIndex, 0, removed);
        const updatedList = currentList.map((category, index) => ({
            ...category,
            position: index + 1,
        }));
        localCategoriesRef.current = updatedList;
        setLocalCategories(updatedList);
    }, []);

    const finishMobileDrag = useCallback(
        (pointerId?: number) => {
            if (
                pointerId !== undefined &&
                activePointerIdRef.current !== null &&
                activePointerIdRef.current !== pointerId
            ) {
                return;
            }

            const wasDragging = Boolean(mobileDraggedCatIdRef.current);
            mobileDraggedCatIdRef.current = null;
            activePointerIdRef.current = null;
            mobilePointerStartRef.current = null;
            setMobileDragPreview(null);
            if (wasDragging && mobileDidMoveRef.current) {
                void saveOrder(localCategoriesRef.current);
            }

            window.setTimeout(() => {
                mobileDidMoveRef.current = false;
            }, 0);
        },
        [saveOrder]
    );

    useEffect(() => {
        const handleMove = (event: PointerEvent) => {
            if (
                activePointerIdRef.current !== event.pointerId ||
                !mobileDraggedCatIdRef.current
            ) {
                return;
            }

            const start = mobilePointerStartRef.current;
            if (
                start &&
                Math.hypot(
                    event.clientX - start.x,
                    event.clientY - start.y
                ) > 6
            ) {
                mobileDidMoveRef.current = true;
            }

            if (!mobileDidMoveRef.current) return;

            setMobileDragPreview((current) =>
                current
                    ? { ...current, x: event.clientX, y: event.clientY }
                    : current
            );
            const target = document
                .elementFromPoint(event.clientX, event.clientY)
                ?.closest<HTMLElement>("[data-category-id]");
            const targetCatId = target?.dataset.categoryId;
            if (targetCatId) reorderMobileCategory(targetCatId);
        };

        const handleEnd = (event: PointerEvent) =>
            finishMobileDrag(event.pointerId);
        const handleBlur = () => finishMobileDrag();
        const handleVisibilityChange = () => {
            if (document.hidden) finishMobileDrag();
        };

        window.addEventListener("pointermove", handleMove);
        window.addEventListener("pointerup", handleEnd);
        window.addEventListener("pointercancel", handleEnd);
        window.addEventListener("blur", handleBlur);
        document.addEventListener("visibilitychange", handleVisibilityChange);

        return () => {
            window.removeEventListener("pointermove", handleMove);
            window.removeEventListener("pointerup", handleEnd);
            window.removeEventListener("pointercancel", handleEnd);
            window.removeEventListener("blur", handleBlur);
            document.removeEventListener(
                "visibilitychange",
                handleVisibilityChange
            );
        };
    }, [finishMobileDrag, reorderMobileCategory]);

    const openOrganizer = () => setOrganizerOpen(true);

    const handlePointerStart = (
        e: React.PointerEvent<HTMLSpanElement>,
        catId: string
    ) => {
        if (
            e.pointerType === "mouse" ||
            isFiltering ||
            activePointerIdRef.current !== null
        ) {
            return;
        }

        e.stopPropagation();
        activePointerIdRef.current = e.pointerId;
        mobileDraggedCatIdRef.current = catId;
        mobilePointerStartRef.current = { x: e.clientX, y: e.clientY };
        mobileDidMoveRef.current = false;
        const category = localCategoriesRef.current.find(
            (current) => current.id === catId
        );
        if (category) {
            setMobileDragPreview({
                name: category.name,
                x: e.clientX,
                y: e.clientY,
            });
        }
    };

    const handleHandleClick = (e: React.MouseEvent) => {
        e.stopPropagation();
    };

    const saveOrganizerOrder = async (orderedCategories: Category[]) => {
        if (organizerSaving) return;
        setOrganizerSaving(true);

        const normalized = orderedCategories.map((category, index) => ({
            ...category,
            position: index + 1,
        }));

        try {
            await saveOrder(normalized);
            setLocalCategories(normalized);
            localCategoriesRef.current = normalized;
            setOrganizerOpen(false);
        } finally {
            setOrganizerSaving(false);
        }
    };

    const normalizeSearch = (value: string) => value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
    const normalizedSearch = normalizeSearch(searchTerm.trim());
    const groupedCategories = useMemo(() => localCategories.flatMap(category => {
        if (selectedCategoryId && category.id !== selectedCategoryId) return [];
        const categoryMatches = normalizeSearch(category.name).includes(normalizedSearch);
        const matchingItems = items.filter(item => item.category_id === category.id && (
            categoryMatches || normalizeSearch(`${item.name} ${item.description || ""}`).includes(normalizedSearch)
        )).sort((first, second) => (first.position ?? 0) - (second.position ?? 0));
        return categoryMatches || matchingItems.length > 0 ? [{ category, items: matchingItems }] : [];
    }), [localCategories, items, normalizedSearch, selectedCategoryId]);
    const filterKey = JSON.stringify([restaurantId, normalizedSearch, selectedCategoryId]);
    const filteringCollapse = !!normalizedSearch || !!selectedCategoryId;
    const collapsedIds = filteringCollapse
        ? (filteredCollapse.key === filterKey ? filteredCollapse.ids : [])
        : (collapsedCategories.restaurantId === restaurantId ? collapsedCategories.ids : []);
    const setCategoryExpanded = (id: string, expanded: boolean) => {
        const ids = expanded ? collapsedIds.filter(current => current !== id) : [...new Set([...collapsedIds, id])];
        if (filteringCollapse) {
            setFilteredCollapse({ key: filterKey, ids });
        } else {
            const expiresAt = Date.now() + COLLAPSE_TTL;
            setCollapsedCategories({ restaurantId, ids, expiresAt });
            try { localStorage.setItem(collapseStorageKey, JSON.stringify({ ids, expiresAt, ttl: COLLAPSE_TTL })); } catch { /* optional persistence */ }
        }
    };

    const openAssistant = (draft: string) => {
        aiMenuRef.current?.hidePopover();
        const url = `/painel/assistente-ia?draft=${encodeURIComponent(draft)}`;
        try {
            const token = crypto.randomUUID();
            sessionStorage.setItem("imenu:assistant-auto-send", JSON.stringify([restaurantId, draft, token]));
            router.push(`${url}&send=${token}`);
        } catch {
            router.push(url);
        }
    };

    const scanAction = (className = "", size: "default" | "field" = "default") => (
        <Button
            type="button"
            size={size}
            popoverTarget={aiMenuId}
            onClick={(event) => {
                aiTriggerRef.current = event.currentTarget;
                requestAnimationFrame(positionAIMenu);
            }}
            variant="primary"
            className={`gap-2 !border-violet-600 !bg-violet-600 hover:!border-violet-700 hover:!bg-violet-700 focus-visible:!outline-violet-600 ${className}`}
         leftIcon={<PanelIcon icon={LucideSparkles} />}>

            Inteligência Artificial
        </Button>
    );

    const aiMenu = (
        <div ref={aiMenuRef} id={aiMenuId} popover="auto" onToggle={positionAIMenu} aria-label="Inteligência Artificial"
            className="panel-essencial panel-dropdown-portal fixed inset-auto m-0 w-max overflow-x-auto overflow-y-auto overscroll-contain rounded-[8px] border panel-control-border border-[#e2e5e9] bg-white p-[5px] shadow-[0_6px_20px_#1d1d1d12] origin-top pointer-events-none scale-[0.99] opacity-0 transition-[opacity,scale,display,overlay] transition-discrete duration-200 ease-in-out open:pointer-events-auto open:scale-100 open:opacity-100 starting:open:scale-[0.99] starting:open:opacity-0 motion-reduce:transition-none">
            {[
                { label: "Scanear cardápio", icon: LucideScanLine, onClick: () => { aiMenuRef.current?.hidePopover(); onAIScanMenu?.(true); }, disabled: false },
                { label: "Melhorar descrições", icon: LucideFileText, onClick: () => openAssistant("Melhorar descrições dos meus produtos"), disabled: categories.length === 0 },
                { label: "Melhorar imagens", icon: LucideImage, onClick: () => openAssistant("Melhore as imagens dos meus produtos"), disabled: items.length === 0 },
                { label: "Otimização de cardápio automática", icon: IA_PLUS_MENU_ORDERING.icon, onClick: () => { aiMenuRef.current?.hidePopover(); if (onOpenSettings) onOpenSettings(); else router.push("/painel/cardapio#configuracoes"); }, disabled: false },
            ].map(({ label, icon, onClick, disabled }) => (
                <button key={label} type="button" onClick={onClick} disabled={disabled}
                    className="flex min-h-10 w-full cursor-pointer items-center gap-2 whitespace-nowrap rounded-[5px] px-2.5 py-[9px] text-left text-sm panel-type-sm text-[#1d1d1d] hover:bg-[#f1f3f5] focus-visible:bg-[#f1f3f5] focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-45">
                    <PanelIcon icon={icon} className="h-4 w-4 shrink-0 text-[#626973]" aria-hidden="true" />
                    {label}
                </button>
            ))}
        </div>
    );

    if (categories.length === 0) {
        return (
            <div className="flex flex-col items-center justify-center p-6 bg-white rounded-lg panel-radius-card border panel-control-border border-dashed border-gray-200 panel-border-standard shadow-sm panel-surface-shadow">
                <div className="w-10 h-10 bg-red-50 rounded-full flex items-center justify-center mb-6">
                    <PanelIcon
                        icon={LucideLayers}
                        className="text-2xl panel-type-2xl text-gray-500 panel-text-secondary"
                    />
                </div>
                <h3 className="text-lg panel-type-lg font-bold panel-weight-medium text-gray-900 panel-text-primary mb-2 2xl:text-xl">
                    Você ainda não possui nenhuma categoria criada
                </h3>
                <p className="text-gray-500 panel-text-secondary text-sm panel-type-sm mb-8 text-center max-w-md 2xl:text-base">
                    Adicione uma categoria agora mesmo clicando no botão
                    &quot;Adicionar categoria&quot;
                </p>
                <div className="flex gap-4">
                    <Button
                        variant="secondary"
                        onClick={onNewCategory}
                        className="text-brand panel-accent border-brand/20 hover:bg-brand/5"
                     leftIcon={<PanelIcon icon={LucidePlus} />}>

                        Adicionar categoria
                    </Button>
                    {scanAction()}
                </div>
                {aiMenu}
            </div>
        );
    }

    const categoryOptions = [
        { value: "", label: "Todas as categorias" },
        ...categories.map((category) => ({
            value: category.id,
            label: category.name,
        })),
    ];

    return (
        <div className="w-full min-w-0 max-w-full space-y-6 overflow-x-clip">
            {itemPreview && (
                <div className="pointer-events-none fixed z-[9999] flex max-w-[calc(100vw-2rem)] items-center gap-3 rounded-lg panel-radius-card border panel-control-border border-gray-200 panel-border-standard bg-white px-4 py-3 font-medium text-gray-900 panel-text-primary shadow-xl opacity-95"
                    style={{ left: Math.min(Math.max(8, itemPreview.x + 12), Math.max(8, window.innerWidth - 200)), top: Math.min(itemPreview.y + 12, window.innerHeight - 52) }}>
                    <PanelIcon icon={LucideGripVertical} className="text-gray-400" />
                    <span className="truncate">{itemPreview.name}</span>
                </div>
            )}
            {mobileDragPreview && mobileDidMoveRef.current && (
                <div
                    className="pointer-events-none fixed z-[9999] flex max-w-[calc(100vw-2rem)] items-center gap-3 rounded-xl panel-radius-card border panel-control-border border-gray-200 panel-border-standard bg-white px-4 py-3 font-bold panel-weight-medium text-gray-800 panel-text-primary shadow-xl opacity-95 md:hidden"
                    style={{
                        left: mobileDragPreview.x + 12,
                        top: mobileDragPreview.y + 12,
                    }}
                >
                    <PanelIcon
                        icon={LucideGripVertical}
                        className="text-gray-400"
                    />
                    <span className="truncate">{mobileDragPreview.name}</span>
                </div>
            )}

            <div className="@container">
                <div className="grid min-w-0 max-w-full grid-cols-2 gap-x-2 gap-y-4 pb-4 @min-[960px]:hidden">
                    <div className="col-span-2 min-w-0 flex-1">
                        <Input
                            placeholder="Buscar item ou categoria"
                            icon={<PanelIcon icon={LucideSearch} />}
                            value={searchTerm}
                            onChange={(e) => setSearchTerm(e.target.value)}
                        />
                    </div>
                    <div className="col-span-2 w-full min-w-0">
                        <Dropdown
                            options={categoryOptions}
                            value={selectedCategoryId}
                            onChange={(e) => setSelectedCategoryId(e.target.value)}
                        />
                    </div>
                    <Button
                        variant="secondary"
                        size="field"
                        onClick={onNewCategory}
                        leftIcon={<PanelIcon icon={LucidePlus} aria-hidden="true" />}
                        className="w-full min-w-0 whitespace-nowrap px-1"
                    >
                        Nova categoria
                    </Button>
                    <Button
                        variant="secondary"
                        size="field"
                        onClick={openOrganizer}
                        leftIcon={<PanelIcon icon={LucideGripVertical} aria-hidden="true" />}
                        className="w-full min-w-0 whitespace-nowrap px-1"
                        aria-label="Organizar categorias"
                    >
                        Organizar
                    </Button>
                    {scanAction("col-span-2 w-full", "field")}
                </div>

                <div className="hidden min-w-0 max-w-full flex-nowrap gap-4 @min-[960px]:flex">
                    <div className="min-w-0 flex-1">
                        <Input
                            placeholder="Buscar item ou categoria"
                            icon={<PanelIcon icon={LucideSearch} />}
                            value={searchTerm}
                            onChange={(e) => setSearchTerm(e.target.value)}
                        />
                    </div>
                    <div className="min-w-[140px] flex-[0_1_256px]">
                        <Dropdown
                            options={categoryOptions}
                            value={selectedCategoryId}
                            onChange={(e) => setSelectedCategoryId(e.target.value)}
                        />
                    </div>
                    <Button
                        variant="secondary"
                        size="field"
                        onClick={onNewCategory}
                        leftIcon={<PanelIcon icon={LucidePlus} aria-hidden="true" />}
                        className="shrink-0 whitespace-nowrap px-3"
                    >
                        Adicionar categoria
                    </Button>
                    <Button
                        variant="secondary"
                        size="field"
                        onClick={openOrganizer}
                        leftIcon={<PanelIcon icon={LucideGripVertical} aria-hidden="true" />}
                        className="shrink-0 whitespace-nowrap px-3"
                    >
                        Organizar categorias
                    </Button>
                    {scanAction("shrink-0 whitespace-nowrap px-3", "field")}
                </div>
                {aiMenu}
            </div>

            <div className="min-w-0 max-w-full space-y-4 overflow-x-clip">
                <ScrollLoading key={JSON.stringify([restaurantId, normalizedSearch, selectedCategoryId])} total={countGroupedItems(groupedCategories, group => group.items.length)} batchSize={30}>{limit => visibleGroups(groupedCategories, group => group.items.length, limit).map(({ group: { category, items }, count }) => (
                    <div
                        key={category.id}
                        data-category-id={category.id}
                        draggable={!isFiltering}
                        onMouseDownCapture={(e) => {
                            if (
                                !(e.target as HTMLElement).closest(
                                    "[data-category-drag-handle='true']"
                                )
                            ) {
                                desktopCategoryDragIntentRef.current = null;
                            }
                        }}
                        onDragStart={(e) => handleDragStart(e, category.id)}
                        onDragOver={(e) => {
                            if (itemDragRef.current) {
                                e.preventDefault();
                                e.stopPropagation();
                                e.dataTransfer.dropEffect = "move";
                                updateItemTarget(e.clientX, e.clientY);
                            } else handleDragOver(e, category.id);
                        }}
                        onDrop={(e) => {
                            if (!itemDragRef.current) return;
                            e.preventDefault();
                            e.stopPropagation();
                            updateItemTarget(e.clientX, e.clientY);
                            void finishItemDrag(true);
                        }}
                        onDragEnd={handleFinalDragEnd}
                        className="min-w-0 max-w-full overflow-hidden transition-transform"
                    >
                        <CategorySection
                            category={category}
                            items={items}
                            visibleCount={count}
                            expanded={!collapsedIds.includes(category.id)}
                            onExpandedChange={expanded => setCategoryExpanded(category.id, expanded)}
                            restaurantId={restaurantId}
                            onRefresh={onRefresh}
                            onItemUpdated={onItemUpdated}
                            onItemDragStart={startItemDrag}
                            onItemDragEnd={(event) => { event.stopPropagation(); clearItemDrag(); }}
                            onItemPointerStart={startItemPointer}
                            itemDropTarget={itemDropTarget?.categoryId === category.id ? itemDropTarget : undefined}
                            itemDragDisabled={itemSaving}
                            onEditCategory={() => onEditCategory(category)}
                            onOpenItemDetails={onOpenItemDetails}
                            isFeatured={localCategories[0]?.id === category.id}
                            dragHandle={
                                !isFiltering ? (
                                    <span
                                        data-category-drag-handle="true"
                                        className="inline-flex touch-none"
                                        onMouseDown={(e) => {
                                            e.stopPropagation();
                                            desktopCategoryDragIntentRef.current =
                                                category.id;
                                        }}
                                        onMouseUp={() => {
                                            if (!draggedCatId) {
                                                desktopCategoryDragIntentRef.current =
                                                    null;
                                            }
                                        }}
                                        onPointerDown={(e) =>
                                            handlePointerStart(e, category.id)
                                        }
                                        onClick={handleHandleClick}
                                    >
                                        <PanelIcon icon={LucideGripVertical} />
                                    </span>
                                ) : null
                            }
                        />
                    </div>
                ))}</ScrollLoading>

                {groupedCategories.length === 0 && (
                    <p className="py-10 text-center text-gray-500 panel-text-secondary">
                        Nenhum item ou categoria encontrado.
                    </p>
                )}
            </div>

            <OrganizeCategoriesModal
                open={organizerOpen}
                categories={localCategories}
                saving={organizerSaving}
                onClose={() => setOrganizerOpen(false)}
                onSave={saveOrganizerOrder}
            />
        </div>
    );
}
