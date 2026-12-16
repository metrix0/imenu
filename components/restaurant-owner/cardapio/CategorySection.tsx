"use client";

import TextButton from "@/components/ui/TextButton";
import { CollapsibleChevron, CollapsibleContent, useCollapsible } from "@/components/ui/CollapsibleSection";
import { useState, ReactNode, useEffect, useRef } from "react";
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
    expanded: boolean;
    onExpandedChange: (expanded: boolean) => void;
    restaurantId: string;
    onRefresh: () => void;
    onItemUpdated: (item: MenuItemType) => void;
    onEditCategory?: () => void;
    onOpenItemDetails: (item: MenuItemType) => void;
    isFeatured?: boolean;
    dragHandle?: ReactNode;
    onItemDragStart: (event: React.DragEvent, item: MenuItemType) => void;
    onItemDragEnd: (event: React.DragEvent) => void;
    onItemPointerStart: (event: React.PointerEvent<HTMLSpanElement>, item: MenuItemType) => void;
    itemDropTarget?: { itemId: string | null; after: boolean };
    itemDragDisabled: boolean;
}

export default function CategorySection({
    category,
    items,
    visibleCount,
    expanded,
    onExpandedChange,
    restaurantId,
    onRefresh,
    onItemUpdated,
    onEditCategory,
    onOpenItemDetails,
    isFeatured = false,
    dragHandle,
    onItemDragStart,
    onItemDragEnd,
    onItemPointerStart,
    itemDropTarget,
    itemDragDisabled
}: CategorySectionProps) {
    const [animateEntrance, setAnimateEntrance] = useState(expanded);
    const disclosure = useCollapsible({
        open: expanded,
        onOpenChange: next => {
            setAnimateEntrance(false);
            onExpandedChange(next);
        },
    });
    const [isCreating, setIsCreating] = useState(false);
    const [localItems, setLocalItems] = useState<MenuItemType[]>(items);
    const [editingItemIds, setEditingItemIds] = useState<Set<string>>(new Set());
    const localItemsRef = useRef<MenuItemType[]>(items);

    useEffect(() => {
        setLocalItems(items);
        localItemsRef.current = items;
    }, [items]);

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
        <div
            className={`${expanded ? "mb-10" : "mb-0"}${expanded && animateEntrance ? " animate-fadeUp" : ""}`}
            onAnimationEnd={event => {
                if (event.target === event.currentTarget && event.animationName === "fadeUp") setAnimateEntrance(false);
            }}
        >
            <div className={`grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2 px-1 md:flex md:flex-wrap md:justify-between ${!expanded && itemDropTarget && !itemDropTarget.itemId ? "rounded-lg outline outline-2 outline-brand" : ""}`}>
                <div className="flex min-w-0 items-center gap-2">
                    {dragHandle && (
                        <div className="flex shrink-0 items-center justify-center cursor-grab active:cursor-grabbing text-gray-500 panel-text-secondary hover:text-gray-600 p-1">
                            {dragHandle}
                        </div>
                    )}
                    <h3 className="min-w-0 text-xl panel-type-xl font-bold panel-weight-medium text-gray-800 panel-text-primary tracking-tight">
                        <button {...disclosure.triggerProps} className="flex min-w-0 max-w-full cursor-pointer items-center gap-2 text-left" title={category.name}>
                            <CollapsibleChevron expanded={expanded} size="md" className={`text-gray-500 panel-text-secondary ${expanded ? "!rotate-0" : "!-rotate-90"}`} />
                            <span className="min-w-0 truncate md:overflow-visible md:whitespace-normal md:text-clip md:break-words">{category.name}</span>
                        </button>
                    </h3>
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
                    <TextButton unstyled onClick={onEditCategory} className="inline-flex items-center gap-1.5 whitespace-nowrap text-xs panel-type-xs 2xl:text-base font-medium text-gray-400 hover:text-brand transition-colors cursor-pointer">
                        <span>Editar categoria</span>
                        <AvailabilityScheduleLabel schedule={category.availability_schedule} iconOnly className="inline-flex md:hidden" />
                    </TextButton>
                </div>
            </div>

            <CollapsibleContent id={disclosure.contentId} expanded={expanded} className="[overflow-anchor:none] max-md:transition-opacity max-md:duration-100 max-md:motion-reduce:transition-none">
            <div className="pt-3">
            <div className={`bg-white border panel-control-border border-gray-200 panel-border-standard rounded-xl panel-radius-card 2xl:mt-4 overflow-hidden shadow-sm panel-surface-shadow 2xl:shadow-lg ${itemDropTarget && !itemDropTarget.itemId ? "outline outline-2 outline-brand" : ""}`}>
                {localItems.slice(0, visibleCount ?? localItems.length).map((item) => (
                    <div
                        key={item.id}
                        data-menu-item-id={item.id}
                        draggable={!itemDragDisabled && !isCreating && !editingItemIds.has(item.id)}
                        onDragStart={(e) => {
                            if (itemDragDisabled || isCreating || editingItemIds.has(item.id)) {
                                e.preventDefault();
                                e.stopPropagation();
                                return;
                            }
                            onItemDragStart(e, item);
                        }}
                        onDragEnd={onItemDragEnd}
                        className={`relative transition-transform duration-200 ${itemDropTarget?.itemId === item.id ? (itemDropTarget.after ? "after:bottom-0" : "after:top-0") + " after:absolute after:inset-x-0 after:z-10 after:h-0.5 after:bg-brand after:pointer-events-none" : ""}`}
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
                                    data-item-drag-handle={!editingItemIds.has(item.id) ? "true" : undefined}
                                    onPointerDown={!editingItemIds.has(item.id) ? (e) => onItemPointerStart(e, item) : undefined}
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
            </CollapsibleContent>
        </div>
    );
}
