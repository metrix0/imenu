"use client";

import { useState, ReactNode, useEffect, useRef, useCallback } from "react";
import { PanelIcon } from "@/components/ui/PanelIcon";

import { supabase } from "@/lib/database/supabaseClient";
import Tooltip from "@/components/ui/Tooltip";
import Badge from "@/components/ui/Badge";
import MenuItemRow, { MenuItemType } from "./MenuItemRow";
import AvailabilityScheduleLabel from "./AvailabilityScheduleLabel";
import type { Category } from "@/lib/types/types";
import { GripVertical as LucideGripVertical, Star as LucideStar, Plus as LucidePlus } from "lucide-react";

interface CategorySectionProps {
    category: Category;
    items: MenuItemType[];
    visibleCount?: number;
    restaurantId: string;
    onRefresh: () => void;
    onItemUpdated: (item: MenuItemType) => void;
    onEditCategory?: () => void;
    onOpenItemDetails: (item: MenuItemType) => void;
    isFeatured?: boolean;
    dragHandle?: ReactNode;
}

export default function CategorySection({
    category,
    items,
    visibleCount,
    restaurantId,
    onRefresh,
    onItemUpdated,
    onEditCategory,
    onOpenItemDetails,
    isFeatured = false,
    dragHandle
}: CategorySectionProps) {
    const [isCreating, setIsCreating] = useState(false);
    const [localItems, setLocalItems] = useState<MenuItemType[]>(items);
    const [editingItemIds, setEditingItemIds] = useState<Set<string>>(new Set());
    const [desktopDraggedItemId, setDesktopDraggedItemId] = useState<string | null>(null);
    const [mobileDragPreview, setMobileDragPreview] = useState<{ name: string; x: number; y: number } | null>(null);
    const localItemsRef = useRef<MenuItemType[]>(items);
    const mobileDraggedItemIdRef = useRef<string | null>(null);
    const activePointerIdRef = useRef<number | null>(null);

    useEffect(() => {
        setLocalItems(items);
        localItemsRef.current = items;
    }, [items]);

    const reorderMobileItem = useCallback((targetItemId: string) => {
        const draggedItemId = mobileDraggedItemIdRef.current;
        if (!draggedItemId || draggedItemId === targetItemId) return;

        const currentList = [...localItemsRef.current];
        const draggedIndex = currentList.findIndex((item) => item.id === draggedItemId);
        const targetIndex = currentList.findIndex((item) => item.id === targetItemId);
        if (draggedIndex === -1 || targetIndex === -1) return;

        const [removed] = currentList.splice(draggedIndex, 1);
        currentList.splice(targetIndex, 0, removed);

        const updatedList = currentList.map((item, index) => ({ ...item, position: index }));
        localItemsRef.current = updatedList;
        setLocalItems(updatedList);
    }, []);

    const saveItemOrder = useCallback(async (finalList: MenuItemType[]) => {
        try {
            const results = await Promise.all(
                finalList.map((item) =>
                    supabase.from("items").update({ position: item.position }).eq("id", item.id)
                )
            );
            const failed = results.find((result) => result.error);
            if (failed?.error) throw failed.error;
        } catch (error) {
            console.error("Erro ao salvar ordem dos itens:", error);
        }
    }, []);

    const finishMobileDrag = useCallback((pointerId?: number) => {
        if (
            pointerId !== undefined &&
            activePointerIdRef.current !== null &&
            activePointerIdRef.current !== pointerId
        ) return;

        const wasDragging = Boolean(mobileDraggedItemIdRef.current);
        mobileDraggedItemIdRef.current = null;
        activePointerIdRef.current = null;
        setMobileDragPreview(null);
        if (wasDragging) void saveItemOrder(localItemsRef.current);
    }, [saveItemOrder]);

    useEffect(() => {
        const handleMove = (event: PointerEvent) => {
            if (
                activePointerIdRef.current !== event.pointerId ||
                !mobileDraggedItemIdRef.current ||
                isCreating
            ) return;

            setMobileDragPreview((current) => current ? { ...current, x: event.clientX, y: event.clientY } : current);
            const target = document.elementFromPoint(event.clientX, event.clientY)?.closest<HTMLElement>("[data-menu-item-id]");
            const targetItemId = target?.dataset.menuItemId;
            if (targetItemId) reorderMobileItem(targetItemId);
        };

        const handleEnd = (event: PointerEvent) => finishMobileDrag(event.pointerId);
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
            document.removeEventListener("visibilitychange", handleVisibilityChange);
        };
    }, [finishMobileDrag, isCreating, reorderMobileItem]);

    const handleDragStart = (e: React.DragEvent, itemId: string) => {
        e.stopPropagation();
        setDesktopDraggedItemId(itemId);
        e.dataTransfer.effectAllowed = "move";
        e.dataTransfer.setData("text/plain", itemId);

        const emptyImg = new Image();
        emptyImg.src = "data:image/gif;base64,R0lGODlhAQABAIAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7";
        e.dataTransfer.setDragImage(emptyImg, 0, 0);
    };

    const handleDragEnd = (e: React.DragEvent) => {
        e.stopPropagation();
        setDesktopDraggedItemId(null);
        void saveItemOrder(localItemsRef.current);
    };

    const handleDragOver = (e: React.DragEvent, targetItemId: string) => {
        e.preventDefault();
        e.stopPropagation();

        if (!desktopDraggedItemId || desktopDraggedItemId === targetItemId) return;

        const currentList = [...localItems];
        const draggedIndex = currentList.findIndex((item) => item.id === desktopDraggedItemId);
        const targetIndex = currentList.findIndex((item) => item.id === targetItemId);
        if (draggedIndex === -1 || targetIndex === -1) return;

        const [removed] = currentList.splice(draggedIndex, 1);
        currentList.splice(targetIndex, 0, removed);

        const updatedList = currentList.map((item, index) => ({ ...item, position: index }));
        localItemsRef.current = updatedList;
        setLocalItems(updatedList);
    };

    const handlePointerStart = (e: React.PointerEvent<HTMLSpanElement>, itemId: string) => {
        if (e.pointerType === "mouse" || isCreating || activePointerIdRef.current !== null) return;
        e.stopPropagation();
        activePointerIdRef.current = e.pointerId;
        mobileDraggedItemIdRef.current = itemId;
        const item = localItemsRef.current.find((current) => current.id === itemId);
        if (item) setMobileDragPreview({ name: item.name, x: e.clientX, y: e.clientY });
    };

    const handleCreateItem = async (partialItem: MenuItemType) => {
        const { error } = await supabase.from("items").insert({
            name: partialItem.name,
            description: partialItem.description,
            price_cents: partialItem.price_cents,
            image_path: partialItem.image_path,
            category_id: category.id,
            restaurant_id: restaurantId,
            is_available: true,
            position: items.length
        });
        if (error) throw error;
        setIsCreating(false);
        onRefresh();
    };

    const handleUpdateItem = async (updatedItem: MenuItemType) => {
        const { error } = await supabase
            .from("items")
            .update({
                name: updatedItem.name,
                description: updatedItem.description,
                price_cents: updatedItem.price_cents,
                is_available: updatedItem.is_available
            })
            .eq("id", updatedItem.id);
        if (error) throw error;

        const nextItems = localItemsRef.current.map((item) =>
            item.id === updatedItem.id ? { ...item, ...updatedItem } : item
        );
        localItemsRef.current = nextItems;
        setLocalItems(nextItems);
        onItemUpdated(updatedItem);
    };

    const handleDeleteItem = async (id: string) => {
        const { error } = await supabase.from("items").delete().eq("id", id);
        if (error) {
            alert("Erro ao deletar item.");
            return;
        }
        onRefresh();
    };

    const handleDuplicateItem = async (originalItem: MenuItemType) => {
        const { error } = await supabase.from("items").insert({
            name: `${originalItem.name} (Cópia)`,
            description: originalItem.description,
            price_cents: originalItem.price_cents,
            image_path: originalItem.image_path,
            gallery_media: originalItem.gallery_media ?? [],
            category_id: category.id,
            restaurant_id: restaurantId,
            is_available: false,
            available_for_delivery: originalItem.available_for_delivery !== false,
            available_for_salao: originalItem.available_for_salao !== false,
            availability_schedule: originalItem.availability_schedule ?? null,
            position: items.length
        });

        if (error) {
            alert("Erro ao duplicar item.");
            console.error(error);
        } else {
            onRefresh();
        }
    };

    return (
        <div className="mb-10 animate-fadeUp">
            {mobileDragPreview && (
                <div
                    className="pointer-events-none fixed z-[9999] flex max-w-[calc(100vw-2rem)] items-center gap-3 rounded-lg panel-radius-card border panel-control-border border-gray-200 panel-border-standard bg-white px-4 py-3 font-medium text-gray-900 panel-text-primary shadow-xl opacity-95 md:hidden"
                    style={{ left: mobileDragPreview.x + 12, top: mobileDragPreview.y + 12 }}
                >
                    <PanelIcon icon={LucideGripVertical} className="text-gray-400" />
                    <span className="truncate">{mobileDragPreview.name}</span>
                </div>
            )}

            <div className="mb-3 grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2 px-1 md:flex md:flex-wrap md:justify-between">
                <div className="flex min-w-0 items-center gap-3">
                    {dragHandle && (
                        <div className="flex shrink-0 items-center justify-center cursor-grab active:cursor-grabbing text-gray-300 hover:text-gray-500 p-1">
                            {dragHandle}
                        </div>
                    )}
                    <h3 className="min-w-0 truncate text-xl panel-type-xl font-bold panel-weight-medium text-gray-800 panel-text-primary tracking-tight md:overflow-visible md:whitespace-normal md:text-clip md:break-words" title={category.name}>{category.name}</h3>
                    {isFeatured && (
                        <Tooltip text="A primeira categoria é destacada no cardápio." position="right" parentClassName="!flex shrink-0 items-center" showOnClick>
                            <PanelIcon icon={LucideStar} className="text-brand panel-accent text-sm panel-type-sm cursor-help" />
                        </Tooltip>
                    )}
                    {category.is_paused && (
                        <button type="button" onClick={onEditCategory} aria-label="Pausada — editar categoria" className="inline-flex shrink-0 cursor-pointer rounded-full">
                            <Badge variant="danger" className="cursor-pointer">Pausada</Badge>
                        </button>
                    )}
                </div>

                <div className="flex shrink-0 items-center justify-end gap-3">
                    <AvailabilityScheduleLabel schedule={category.availability_schedule} className="hidden md:inline-flex" />
                    <button onClick={onEditCategory} className="inline-flex items-center gap-1.5 whitespace-nowrap text-xs panel-type-xs 2xl:text-base font-medium text-gray-400 hover:text-brand transition-colors cursor-pointer">
                        <span>Editar categoria</span>
                        <AvailabilityScheduleLabel schedule={category.availability_schedule} iconOnly className="inline-flex md:hidden" />
                    </button>
                </div>
            </div>

            <div className="bg-white border panel-control-border border-gray-200 panel-border-standard rounded-xl panel-radius-card 2xl:mt-4 overflow-hidden shadow-sm panel-surface-shadow 2xl:shadow-lg">
                {localItems.slice(0, visibleCount ?? localItems.length).map((item) => (
                    <div
                        key={item.id}
                        data-menu-item-id={item.id}
                        draggable={!isCreating && !editingItemIds.has(item.id)}
                        onDragStart={(e) => handleDragStart(e, item.id)}
                        onDragOver={(e) => handleDragOver(e, item.id)}
                        onDragEnd={handleDragEnd}
                        className="transition-transform duration-200"
                    >
                        <MenuItemRow
                            item={item}
                            categoryPaused={category.is_paused}
                            onSave={handleUpdateItem}
                            onSettingsUpdated={(updatedItem) => {
                                const nextItems = localItemsRef.current.map(current => current.id === updatedItem.id
                                    ? { ...current, ...updatedItem }
                                    : current);
                                localItemsRef.current = nextItems;
                                setLocalItems(nextItems);
                                const updated = nextItems.find(current => current.id === updatedItem.id);
                                if (updated) onItemUpdated(updated);
                            }}
                            onDelete={handleDeleteItem}
                            onOpenDetails={() => onOpenItemDetails(item)}
                            onDuplicate={handleDuplicateItem}
                            onEditingChange={(isEditing) =>
                                setEditingItemIds((current) => {
                                    const next = new Set(current);
                                    if (isEditing) next.add(item.id);
                                    else next.delete(item.id);
                                    return next;
                                })
                            }
                            dragHandle={!isCreating ? (
                                <span
                                    className="inline-flex touch-none"
                                    onPointerDown={(e) => handlePointerStart(e, item.id)}
                                >
                                    <PanelIcon icon={LucideGripVertical} className="text-sm panel-type-sm" />
                                </span>
                            ) : null}
                        />
                    </div>
                ))}

                {isCreating && (
                    <MenuItemRow
                        item={{ id: "new", name: "", price_cents: 0, is_available: true, category_id: category.id }}
                        isNew={true}
                        categoryPaused={category.is_paused}
                        onSave={handleCreateItem}
                        onCancel={() => setIsCreating(false)}
                    />
                )}

                {!isCreating && (
                    <button onClick={() => setIsCreating(true)} className="cursor-pointer 2xl:text-base w-full py-4 px-4 2xl:px-6 2xl:py-6 text-left text-brand panel-accent text-sm panel-type-sm font-semibold panel-weight-medium hover:bg-orange-50/50 transition-colors flex items-center gap-3 group">
                        <PanelIcon icon={LucidePlus} className="text-base panel-type-base" />
                        <div>
                            Adicionar item em <span className="ml-1">{category.name}</span>
                        </div>
                    </button>
                )}
            </div>
        </div>
    );
}
