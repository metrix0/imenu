"use client";

import TextButton from "@/components/ui/TextButton";
import SaveStatus from "@/components/ui/SaveStatus";
import { useAutoSave } from "@/lib/utils/useAutoSave";
import Switch from "@/components/ui/Switch";
import Badge from "@/components/ui/Badge";
import Loader from "@/components/ui/Loader";
import Input from "@/components/ui/Input";
import { useState, useRef, useEffect, ReactNode } from "react";
import { usePathname } from "next/navigation";
import { PanelIcon, iconVariants } from "@/components/ui/PanelIcon";
import {
    faGear,
    faImage,
    faLayerGroup,
} from "@fortawesome/free-solid-svg-icons";
import { icons } from "@/lib/utils/fontawesome";
import { getMenuItemImageUrl, menuImageVariantUrl } from "@/lib/menu/itemImages";
import type { ItemMedia } from "@/lib/menu/itemMedia";
import type { CategorySchedule } from "@/lib/menu/categorySchedule";
import { uploadMenuImage } from "@/lib/database/uploadMenuImage";
import { supabase } from "@/lib/database/supabaseClient";
import ConfirmModal from "@/components/ui/ConfirmModal";
import Button from "@/components/ui/Button";
import ItemSettingsModal from "./ItemSettingsModal";
import AvailabilityScheduleLabel from "./AvailabilityScheduleLabel";
import { useCreationStore } from "@/lib/stores/restaurant-owner/creationStore";
import Toast from "@/components/ui/Toast";
import { Image as LucideImage, Pencil as LucidePencil, Layers as LucideLayers, Settings as LucideSettings, Copy as LucideCopy, Trash2 as LucideTrash2, Check as LucideCheck } from "lucide-react";

export type MenuItemType = {
    id: string;
    name: string;
    price_cents: number;
    description?: string | null;
    image_url?: string | null;
    image_path?: string | null;
    gallery_media?: ItemMedia[];
    is_available: boolean;
    available_for_delivery?: boolean;
    available_for_salao?: boolean;
    availability_schedule?: CategorySchedule;
    category_id: string;
    position?: number;
    stock_enabled?: boolean | null;
    stock_quantity?: number | null;
};

export type MenuItemSettingsUpdate = Pick<MenuItemType, "id"> & Partial<MenuItemType>;

interface MenuItemRowProps {
    item: MenuItemType;
    isNew?: boolean;
    categoryPaused?: boolean;
    onSave: (item: MenuItemType) => Promise<void>;
    onDelete?: (id: string) => void;
    onDuplicate?: (item: MenuItemType) => void;
    onCancel?: () => void;
    onOpenDetails?: () => void;
    onSettingsUpdated?: (item: MenuItemSettingsUpdate) => void;
    onEditingChange?: (isEditing: boolean) => void;
    dragHandle?: ReactNode;
}

const formatPriceInput = (cents: number) =>
    (Math.max(0, cents) / 100).toFixed(2).replace(".", ",");

const sanitizePriceInput = (value: string) => {
    const cleaned = value.replace(/[^\d,.]/g, "");
    const separatorIndex = Math.max(
        cleaned.lastIndexOf(","),
        cleaned.lastIndexOf(".")
    );

    if (separatorIndex === -1) {
        return cleaned.replace(/\D/g, "").slice(0, 9);
    }

    const integerPart = cleaned
        .slice(0, separatorIndex)
        .replace(/\D/g, "")
        .slice(0, 9);
    const decimals = cleaned
        .slice(separatorIndex + 1)
        .replace(/\D/g, "")
        .slice(0, 2);
    return `${integerPart},${decimals}`;
};

const priceInputToCents = (value: string) => {
    const parsed = Number.parseFloat(value.replace(",", "."));
    return Number.isFinite(parsed) && parsed >= 0
        ? Math.round(parsed * 100)
        : 0;
};

type InlineFieldName = "name" | "description" | "price_cents" | "stock_quantity";
const fieldLabels = { name: "Nome do item", description: "Descrição do item", price_cents: "Preço do item", stock_quantity: "Estoque do item" };

function InlineField({ field, item, className, onSave, onEditingChange, onInvalid }: {
    field: InlineFieldName;
    item: MenuItemType;
    className: string;
    onSave: (update: Partial<MenuItemType>) => Promise<void>;
    onEditingChange?: (editing: boolean) => void;
    onInvalid: (message: string) => void;
}) {
    const price = field === "price_cents";
    const stock = field === "stock_quantity";
    const [draft, setDraft] = useState<string | null>(null);
    const [optimistic, setOptimistic] = useState<string | number | null>(null);
    const value = optimistic ?? item[field] ?? (stock || price ? 0 : "");
    const editable = price ? formatPriceInput(Number(value)) : String(value);
    const display = price ? (Number(value) / 100).toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })
        : stock ? Number(value).toLocaleString("pt-BR") : String(value);
    const save = useAutoSave<string | number>(item.id, async next => {
        await onSave(stock ? { stock_quantity: Number(next), is_available: Number(next) > 0 } : { [field]: next });
        setOptimistic(current => current === next ? null : current);
    });
    const input = (
        <input aria-label={fieldLabels[field]} value={draft ?? display}
            placeholder={field === "description" ? "Sem descrição..." : undefined}
            inputMode={price ? "decimal" : stock ? "numeric" : "text"}
            className={`cursor-text [field-sizing:content] bg-transparent p-0 focus:outline-none! focus:ring-0 focus:shadow-[inset_0_-1px_0_currentColor] ${className}`}
            onFocus={event => {
                setDraft(editable);
                onEditingChange?.(true);
                if (stock) {
                    event.currentTarget.value = editable;
                    event.currentTarget.select();
                }
            }}
            onClick={stock ? event => event.currentTarget.select() : undefined}
            onChange={event => setDraft(price ? sanitizePriceInput(event.target.value) : event.target.value)}
            onKeyDown={event => {
                if (event.key === "Escape") { event.currentTarget.value = editable; event.currentTarget.blur(); }
                if (event.key === "Enter") event.currentTarget.blur();
            }}
            onBlur={event => {
                const raw = event.currentTarget.value;
                setDraft(null);
                onEditingChange?.(false);
                if (raw === editable) return;
                if (field === "name" && !raw.trim()) return onInvalid("Informe o nome do item.");
                if (price && !/\d/.test(raw)) return onInvalid("Informe um preço válido.");
                if (stock && (!/^\d+$/.test(raw) || !Number.isSafeInteger(Number(raw)))) return onInvalid("Informe uma quantidade válida.");
                const next = price ? priceInputToCents(raw) : stock ? Number(raw) : raw.trim();
                if (next !== value) { setOptimistic(next); save.schedule(next); }
            }}
        />
    );
    return <>
        {price ? <label className="inline-flex cursor-text items-baseline whitespace-nowrap">R$&nbsp;{input}</label> : input}
        <SaveStatus status={save.status} />
    </>;
}

const editFieldClassName = "flex h-10 shrink-0 items-center rounded-md panel-control-radius border panel-control-border border-gray-300 panel-border-standard bg-white px-2 focus-within:border-brand";

export default function MenuItemRow({
    item,
    isNew = false,
    onSave,
    onDelete,
    onDuplicate,
    onCancel,
    onOpenDetails,
    categoryPaused = false,
    onSettingsUpdated,
    onEditingChange,
    dragHandle,
}: MenuItemRowProps) {
    const restaurantId = useCreationStore((state) => state.restaurantId);
    const compactDuplicate = usePathname() === "/painel/cardapio";
    const desktopInlineEdit = compactDuplicate && !isNew;
    const desktopInfoClassName = desktopInlineEdit
        ? `md:max-lg:basis-full ${item.stock_enabled ? "lg:max-xl:min-w-[300px]" : "lg:max-xl:min-w-[220px]"}`
        : "";
    const desktopActionClassName = desktopInlineEdit
        ? "contents lg:max-xl:flex lg:max-xl:w-[352px] lg:max-xl:shrink-0 lg:max-xl:items-center lg:max-xl:justify-start lg:max-xl:gap-2"
        : "contents";

    const [isEditing, setIsEditing] = useState(isNew);
    const actionsRef = useRef<HTMLDivElement>(null);
    const [duplicateWrapped, setDuplicateWrapped] = useState(false);
    useEffect(() => {
        const actions = actionsRef.current;
        if (!desktopInlineEdit || !actions || isEditing) return;
        const duplicate = actions.querySelector<HTMLElement>('[title="Duplicar item"]');
        if (!duplicate) return;
        const buttons = Array.from(actions.querySelectorAll("button"));
        const measure = () => {
            if (!actions.clientWidth) return;
            // Measure the complete toolbar even when Duplicar currently lives in settings.
            duplicate.style.display = "flex";
            const first = buttons[0].getBoundingClientRect();
            const last = buttons[buttons.length - 1].getBoundingClientRect();
            const wrapped = first.bottom <= last.top;
            duplicate.style.display = wrapped ? "none" : "";
            setDuplicateWrapped(wrapped);
        };
        measure();
        const observer = new ResizeObserver(measure);
        observer.observe(actions);
        buttons.filter(button => button !== duplicate).forEach(button => observer.observe(button));
        return () => observer.disconnect();
    }, [desktopInlineEdit, isEditing]);
    const [isLoading, setIsLoading] = useState(false);
    const [isUploading, setIsUploading] = useState(false);
    const [isDeleteModalOpen, setIsDeleteModalOpen] = useState(false);
    const [name, setName] = useState(item.name ?? "");
    const [description, setDescription] = useState(item.description ?? "");
    const [priceCents, setPriceCents] = useState(item.price_cents ?? 0);
    const [priceInput, setPriceInput] = useState(
        formatPriceInput(item.price_cents ?? 0)
    );
    const [stockInput, setStockInput] = useState(
        String(item.stock_quantity ?? 0)
    );
    const [imageUrl, setImageUrl] = useState(item.image_url ?? null);
    const [imagePath, setImagePath] = useState(item.image_path ?? null);
    const [isAvailable, setIsAvailable] = useState(
        item.is_available ?? false
    );
    const [settingsOpen, setSettingsOpen] = useState(false);
    const [settingsMounted, setSettingsMounted] = useState(false);
    const [toast, setToast] = useState<{
        message: string;
        type?: "success" | "error" | "info";
    } | null>(null);

    const nameInputRef = useRef<HTMLInputElement>(null);
    const fileInputRef = useRef<HTMLInputElement>(null);

    useEffect(() => {
        if (isNew && nameInputRef.current) nameInputRef.current.focus();
    }, [isNew]);

    useEffect(() => {
        if (settingsOpen || !settingsMounted) return;
        const timer = window.setTimeout(() => setSettingsMounted(false), 250);
        return () => window.clearTimeout(timer);
    }, [settingsOpen, settingsMounted]);

    useEffect(() => {
        const nextPrice = item.price_cents ?? 0;
        setPriceCents(nextPrice);
        setPriceInput(formatPriceInput(nextPrice));
    }, [item.price_cents]);

    useEffect(() => {
        setStockInput(String(item.stock_quantity ?? 0));
    }, [item.stock_quantity]);

    useEffect(() => {
        setImageUrl(item.image_url ?? null);
        setImagePath(item.image_path ?? null);
    }, [item.image_url, item.image_path]);

    const handleImageUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
        const file = e.target.files?.[0];
        e.target.value = "";
        if (!file || isUploading) return;

        setIsUploading(true);
        try {
            const path = await uploadMenuImage(file, restaurantId);
            const url = getMenuItemImageUrl(supabase, path);

            if (!isNew) {
                const { error } = await supabase.from("items")
                    .update({ image_path: path })
                    .eq("id", item.id).eq("restaurant_id", restaurantId)
                    .select("id").single();
                if (error) throw error;
                onSettingsUpdated?.({ id: item.id, image_path: path, image_url: url });
            }

            setImagePath(path);
            setImageUrl(url);
        } catch (error) {
            console.error(error);
            alert("Erro ao enviar imagem.");
        } finally {
            setIsUploading(false);
        }
    };

    const handleToggleAvailability = async (e: React.MouseEvent) => {
        e.stopPropagation();

        if (item.stock_enabled && Number(stockInput || 0) <= 0) {
            setToast({
                message:
                    "Não é possível ativar um item sem estoque. Ajuste na aba Estoque.",
                type: "error",
            });
            return;
        }

        const newState = !isAvailable;
        setIsAvailable(newState);

        if (!isNew) {
            try {
                const res = await fetch(
                    `/api/items/${String(item.id)}/toggle`,
                    { method: "PATCH" }
                );
                const json = await res.json();

                if (!res.ok) {
                    throw new Error(json.error || "Failed to toggle");
                }

                setIsAvailable(json.item.is_available);
            } catch (err) {
                console.error(err);
                setIsAvailable(!newState);
            }
        }
    };

    const handleSave = async () => {
        if (!name.trim()) return;

        let nextStockQuantity = item.stock_quantity ?? null;
        let nextIsAvailable = isAvailable;

        if (item.stock_enabled && !isNew) {
            const rawStock = stockInput.trim();
            const parsedStock = Number(rawStock);

            if (
                rawStock === "" ||
                Number.isNaN(parsedStock) ||
                parsedStock < 0 ||
                !Number.isInteger(parsedStock)
            ) {
                setStockInput(String(item.stock_quantity ?? 0));
                setToast({
                    message: "Informe uma quantidade válida.",
                    type: "error",
                });
                return;
            }

            nextStockQuantity = parsedStock;
            if (parsedStock !== Number(item.stock_quantity ?? 0)) {
                nextIsAvailable = parsedStock > 0;
            }
        }

        const nextPriceCents = priceInputToCents(priceInput);
        setPriceCents(nextPriceCents);
        setPriceInput(formatPriceInput(nextPriceCents));
        setIsLoading(true);

        try {
            if (
                item.stock_enabled &&
                !isNew &&
                nextStockQuantity !== item.stock_quantity
            ) {
                const { error } = await supabase
                    .from("items")
                    .update({
                        stock_quantity: nextStockQuantity,
                        is_available: nextIsAvailable,
                    })
                    .eq("id", item.id)
                    .eq("restaurant_id", restaurantId);

                if (error) throw error;
                setIsAvailable(nextIsAvailable);
            }

            await onSave({
                ...item,
                name,
                description,
                price_cents: nextPriceCents,
                image_path: imagePath,
                image_url: imageUrl,
                is_available: nextIsAvailable,
                ...(item.stock_enabled && !isNew
                    ? { stock_quantity: nextStockQuantity }
                    : {}),
            });

            if (isNew) {
                setName("");
                setPriceCents(0);
                setPriceInput(formatPriceInput(0));
                setDescription("");
                setImageUrl(null);
                setImagePath(null);
                if (onCancel) onCancel();
            } else {
                setIsEditing(false);
                onEditingChange?.(false);
            }
        } catch {
            alert("Erro ao salvar.");
        } finally {
            setIsLoading(false);
        }
    };

    const handleCancelEditing = () => {
        if (isNew) {
            onCancel?.();
            return;
        }

        setName(item.name ?? "");
        setDescription(item.description ?? "");
        setPriceCents(item.price_cents ?? 0);
        setPriceInput(formatPriceInput(item.price_cents ?? 0));
        setStockInput(String(item.stock_quantity ?? 0));
        setImageUrl(item.image_url ?? null);
        setImagePath(item.image_path ?? null);
        setIsAvailable(item.is_available ?? false);
        setIsEditing(false);
        onEditingChange?.(false);
    };

    const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
        if (e.key === "Enter") {
            e.currentTarget.blur();
            if (isNew) handleSave();
        }

        if (e.key === "Escape") {
            handleCancelEditing();
        }
    };

    const inlineField = (field: InlineFieldName, className: string) => (
        <InlineField field={field} item={item} className={className} onEditingChange={onEditingChange}
            onInvalid={message => setToast({ message, type: "error" })}
            onSave={async update => {
                const { error } = await supabase.from("items").update(update)
                    .eq("id", item.id).eq("restaurant_id", restaurantId).select("id").single();
                if (error) throw error;
                if (update.is_available !== undefined) setIsAvailable(update.is_available);
                onSettingsUpdated?.({ id: item.id, ...update });
            }}
        />
    );

    const renderStockInput = (className: string) => (
        <input
            aria-label={`Estoque de ${name}`}
            type="number"
            min={0}
            step={1}
            inputMode="numeric"
            value={stockInput}
            onFocus={(e) => e.currentTarget.select()}
            onClick={(e) => e.currentTarget.select()}
            onChange={(e) => setStockInput(e.target.value)}
            onKeyDown={handleKeyDown}
            className={`bg-transparent p-0 text-right font-medium outline-none ring-0 focus:outline-none focus:ring-0 [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none ${className}`}
            disabled={isLoading}
        />
    );

    const renderStockQuantity = (compact = false) => {
        if (!item.stock_enabled || isNew) return null;

        const quantity = Number(stockInput || 0).toLocaleString("pt-BR");
        const editableStock = isEditing || desktopInlineEdit;
        const StockLabel = editableStock ? "label" : "span";

        if (compact) {
            return (
                <StockLabel className={`flex shrink-0 items-center gap-0.5 whitespace-nowrap text-xs panel-type-xs font-medium text-gray-600 panel-text-secondary tabular-nums ${editableStock ? "cursor-text" : ""}`}>
                    <span className="relative inline-grid min-w-[1ch]">
                        <span className={isEditing ? "invisible" : undefined}>{desktopInlineEdit && !isEditing ? inlineField("stock_quantity", "min-w-[1ch] text-right") : quantity}</span>
                        {isEditing && renderStockInput("panel-menu-stock-input absolute inset-0 h-full w-full text-xs panel-type-xs leading-4")}
                    </span>
                    <span>un.</span>
                </StockLabel>
            );
        }

        return (
            <div className={`hidden w-20 shrink-0 items-center justify-end ${desktopInlineEdit ? "lg:flex" : "md:flex"}`}>
                <StockLabel className={`${isEditing ? editFieldClassName : "panel-menu-stock-value flex h-10 shrink-0 items-center border border-transparent px-2"} w-full gap-1 whitespace-nowrap text-sm panel-type-sm font-medium text-gray-600 panel-text-secondary tabular-nums ${editableStock ? "cursor-text" : ""}`}>
                    {isEditing ? renderStockInput("min-w-0 flex-1") : (
                        <span className="min-w-0 flex-1 text-right">{desktopInlineEdit ? inlineField("stock_quantity", "max-w-full text-right") : quantity}</span>
                    )}
                    <span className="shrink-0">un.</span>
                </StockLabel>
            </div>
        );
    };

    const renderCompactPriceAndStock = () => (
        <div className={`mt-1 flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5 ${desktopInlineEdit ? "lg:hidden" : "md:hidden"}`}>
            <span className="relative inline-flex shrink-0 whitespace-nowrap font-medium text-gray-900 panel-text-primary tabular-nums">
                <span className={isEditing ? "invisible" : undefined}>
                    {desktopInlineEdit && !isEditing ? inlineField("price_cents", "text-right") : (priceCents / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" })}
                </span>
                {isEditing && (
                    <span className="absolute inset-0 flex items-center">
                        <span>R$&nbsp;</span>
                        <input
                            aria-label="Preço do item"
                            value={priceInput}
                            inputMode="decimal"
                            onFocus={(e) => e.currentTarget.select()}
                            onChange={(e) => {
                                const nextValue = sanitizePriceInput(e.target.value);
                                setPriceInput(nextValue);
                                setPriceCents(priceInputToCents(nextValue));
                            }}
                            onKeyDown={handleKeyDown}
                            className="min-w-0 flex-1 bg-transparent p-0 outline-none ring-0 focus:outline-none focus:ring-0"
                            disabled={isLoading}
                        />
                    </span>
                )}
            </span>
            {renderStockQuantity(true)}
            <AvailabilityScheduleLabel schedule={item.availability_schedule} iconOnly className="inline-flex shrink-0" />
        </div>
    );

    const renderDragHandle = () =>
        dragHandle ? (
            <div
                className="text-gray-300 hover:text-gray-500 cursor-grab active:cursor-grabbing p-1 -ml-2 max-md:-mr-2 shrink-0"
                onClick={(e) => e.stopPropagation()}
            >
                {dragHandle}
            </div>
        ) : null;

    const renderImageArea = () => (
        <div
            key={`menu-item-image-${item.id || "new"}`}
            onClick={(e) => {
                e.stopPropagation();
                if (!isUploading) fileInputRef.current?.click();
            }}
            className="w-12 h-12 2xl:h-18 2xl:w-18 shrink-0 bg-gray-100 panel-bg-soft rounded-lg panel-radius-card flex items-center justify-center text-gray-400 overflow-hidden border panel-control-border border-gray-200 panel-border-standard cursor-pointer hover:bg-gray-200 transition-all relative group/img"
        >
            <input
                key={`menu-item-file-input-${item.id || "new"}`}
                type="file"
                ref={fileInputRef}
                className="hidden"
                accept="image/*"
                onChange={handleImageUpload}
            />
            {isUploading ? (
                <Loader className="!h-5 !w-5 !border-2" />
            ) : imageUrl ? (
                <>
                    <img
                        src={menuImageVariantUrl(imageUrl, 160) || imageUrl}
                        onError={event => { if (event.currentTarget.src !== imageUrl) event.currentTarget.src = imageUrl; }}
                        alt={name}
                        className={`w-full h-full object-cover ${
                            !isAvailable ? "grayscale" : ""
                        }`}
                    />
                    <div className="absolute inset-0 bg-black/30 flex items-center justify-center opacity-0 group-hover/img:opacity-100 transition-opacity">
                        <PanelIcon
                            icon={iconVariants(LucideImage, faImage)}
                            className="text-white text-xs panel-type-xs"
                        />
                    </div>
                </>
            ) : (
                <PanelIcon icon={iconVariants(LucideImage, faImage)} />
            )}
        </div>
    );

    const renderViewActions = () => (
        <>
            {!isNew && (
                <>
                    {!desktopInlineEdit && <Button
                        variant="secondary"
                        onClick={(e) => {
                            e.stopPropagation();
                            setIsEditing(true);
                            onEditingChange?.(true);
                        }}
                        className="px-3 py-1.5 h-auto text-sm panel-type-sm font-medium text-gray-500 panel-text-secondary hover:border-brand gap-2"
                        title="Editar item"
                     leftIcon={<PanelIcon icon={iconVariants(LucidePencil, icons.faEdit)} />}>

                        <span className={`hidden sm:inline ${desktopInlineEdit ? "md:max-xl:hidden" : ""}`}>Editar</span>
                    </Button>}

                    <Button
                        variant="secondary"
                        onClick={(e) => {
                            e.stopPropagation();
                            if (onOpenDetails) onOpenDetails();
                        }}
                        className="px-3 py-1.5 h-auto text-sm panel-type-sm font-medium text-gray-500 panel-text-secondary hover:border-brand gap-2"
                        title="Gerenciar complementos e opções"
                     leftIcon={<PanelIcon icon={iconVariants(LucideLayers, faLayerGroup)} />}>

                        <span className={`hidden sm:inline ${desktopInlineEdit ? "md:max-xl:hidden" : ""}`}>
                            Complementos
                        </span>
                    </Button>

                    <TextButton unstyled iconOnly
                        type="button"
                        disabled={isUploading}
                        aria-label={`Configurações de ${name}`}
                        onClick={(e) => { e.stopPropagation(); setSettingsMounted(true); setSettingsOpen(true); }}
                        className="cursor-pointer w-8 h-8 2xl:text-2xl flex items-center justify-center text-gray-400 hover:text-brand hover:bg-gray-50 rounded-full transition-colors"
                        title="Configurações do item"
                    >
                        <PanelIcon icon={iconVariants(LucideSettings, faGear)} />
                    </TextButton>

                    <TextButton unstyled iconOnly
                        onClick={(e) => {
                            e.stopPropagation();
                            if (onDuplicate) onDuplicate(item);
                        }}
                        className={`cursor-pointer w-8 h-8 2xl:text-2xl flex items-center justify-center text-gray-400 hover:text-brand hover:bg-gray-50 rounded-full transition-colors`}
                        title="Duplicar item"
                    >
                        <PanelIcon icon={iconVariants(LucideCopy, icons.faCopy)} />
                    </TextButton>
                </>
            )}

            <Switch checked={isAvailable} onClick={handleToggleAvailability} aria-label={isAvailable ? "Pausar item" : "Ativar item"} title={isAvailable ? "Pausar item" : "Ativar item"} />

            <TextButton unstyled iconOnly
                onClick={(e) => {
                    e.stopPropagation();
                    setIsDeleteModalOpen(true);
                }}
                className="cursor-pointer w-8 h-8 2xl:text-2xl flex items-center justify-center text-gray-400 hover:text-red-600 transition-all"
                title="Deletar item"
            >
                <PanelIcon icon={iconVariants(LucideTrash2, icons.faTrash)} />
            </TextButton>
        </>
    );

    const renderEditActions = (className = "") => (
        <>
            <Button
                variant="secondary"
                onMouseDown={(e) => e.preventDefault()}
                onClick={handleCancelEditing}
                disabled={isLoading}
                className={`h-auto px-3 py-1.5 text-sm panel-type-sm ${className}`}
            >
                Cancelar
            </Button>
            <Button
                onMouseDown={(e) => e.preventDefault()}
                onClick={handleSave}
                loading={isLoading}
                className={`h-auto px-3 py-1.5 text-sm panel-type-sm gap-2 ${className}`}
             leftIcon={<PanelIcon icon={iconVariants(LucideCheck, icons.faCheck)} />}>
                {isLoading ? "..." : "Salvar"}
            </Button>
        </>
    );

    const renderDesktopPriceField = () => (
        <div className={`${editFieldClassName} w-28`}>
            <span>R$&nbsp;</span>
            <input
                aria-label="Preço do item"
                value={priceInput}
                inputMode="decimal"
                onFocus={(e) => e.currentTarget.select()}
                onChange={(e) => {
                    const nextValue = sanitizePriceInput(e.target.value);
                    setPriceInput(nextValue);
                    setPriceCents(priceInputToCents(nextValue));
                }}
                onKeyDown={handleKeyDown}
                className="min-w-0 flex-1 bg-transparent p-0 text-left outline-none ring-0 focus:outline-none focus:ring-0"
                disabled={isLoading}
            />
        </div>
    );

    if (!isEditing) {
        const isOutOfStock = item.stock_enabled && Number(stockInput || 0) <= 0;
        return (
            <>
                <div
                    className={`panel-menu-row group flex items-center justify-between p-4 2xl:p-5 bg-white border-b border-gray-100 panel-border-standard hover:bg-gray-50 transition-all ${desktopInlineEdit ? "" : "cursor-pointer"} ${desktopInlineEdit ? "md:max-lg:flex-wrap" : ""} ${
                        (!isAvailable || categoryPaused) ? "opacity-60 bg-gray-50 panel-bg-canvas" : ""
                    }`}
                    onClick={() => {
                        if (desktopInlineEdit) return;
                        setIsEditing(true);
                        onEditingChange?.(true);
                    }}
                >
                    <div className={`flex min-w-0 flex-1 items-center gap-3 overflow-hidden max-md:max-w-full 2xl:gap-4 ${desktopInfoClassName}`}>
                        {renderDragHandle()}

                        {renderImageArea()}

                        <div className="flex min-w-0 flex-1 flex-col 2xl:text-lg">
                            <div className="flex min-w-0 items-center gap-2">
                                {desktopInlineEdit ? inlineField("name", "min-w-0 max-w-full truncate font-medium text-gray-900 panel-text-primary") : <span className="min-w-0 max-w-full truncate font-medium text-gray-900 panel-text-primary">
                                    {name}
                                </span>}
                                {isOutOfStock ? (
                                    <Badge variant="danger">Sem estoque</Badge>
                                ) : !isAvailable && (
                                    <Badge variant="danger">Pausado</Badge>
                                )}
                            </div>

                            {desktopInlineEdit ? inlineField("description", "min-w-0 w-full max-w-[200px] sm:max-w-xs truncate text-xs panel-type-xs 2xl:text-base text-gray-500 panel-text-secondary placeholder:italic placeholder:text-gray-300") : description ? (
                                <span className="text-xs panel-type-xs 2xl:text-base text-gray-500 panel-text-secondary truncate block max-w-[200px] sm:max-w-xs">
                                    {description}
                                </span>
                            ) : (
                                <span className="text-xs panel-type-xs 2xl:text-base text-gray-300 italic">
                                    Sem descrição...
                                </span>
                            )}
                            {renderCompactPriceAndStock()}
                        </div>
                        {renderStockQuantity()}
                    </div>

                    <div ref={actionsRef} className={`flex items-center gap-4 2xl:gap-6 pl-4 2xl:text-lg ${compactDuplicate ? "max-[375px]:!gap-1.5" : ""} ${desktopInlineEdit ? "md:max-lg:ml-auto md:max-lg:max-w-full lg:max-xl:min-w-0 lg:max-xl:!flex-nowrap" : ""}`}>
                        <AvailabilityScheduleLabel schedule={item.availability_schedule} className={`hidden ${desktopInlineEdit ? "lg:inline-flex" : "md:inline-flex"}`} />
                        <div className={desktopActionClassName}>
                            <span className={`hidden shrink-0 font-medium text-gray-900 panel-text-primary whitespace-nowrap ${desktopInlineEdit ? "lg:inline" : "md:inline"}`}>
                                {desktopInlineEdit ? inlineField("price_cents", "text-right") : (priceCents / 100).toLocaleString("pt-BR", {
                                    style: "currency",
                                    currency: "BRL",
                                })}
                            </span>

                            {renderViewActions()}
                        </div>
                    </div>
                </div>

                {settingsMounted && <ItemSettingsModal
                    item={item}
                    restaurantId={restaurantId || ""}
                    open={settingsOpen}
                    onClose={() => setSettingsOpen(false)}
                    onUpdated={(updatedItem) => onSettingsUpdated?.(updatedItem)}
                    onOpenComplements={onOpenDetails}
                    onDuplicate={duplicateWrapped && onDuplicate ? () => onDuplicate(item) : undefined}
                />}

                <ConfirmModal
                    open={isDeleteModalOpen}
                    onClose={() => setIsDeleteModalOpen(false)}
                    onConfirm={() => {
                        if (onDelete) onDelete(item.id);
                        setIsDeleteModalOpen(false);
                    }}
                    title="Excluir Item"
                    description={`Tem certeza que deseja excluir "${name}"?`}
                    confirmLabel="Excluir"
                    variant="danger"
                />
                {toast && (
                    <Toast
                        eventKey={toast}
                        message={toast.message}
                        type={toast.type}
                        onClose={() => setToast(null)}
                    />
                )}
            </>
        );
    }

    return (
        <div
            className={`panel-menu-editor panel-menu-row group flex items-center justify-between p-4 2xl:p-5 bg-white border-b border-gray-100 panel-border-standard transition-all ${desktopInlineEdit ? "md:max-lg:flex-wrap" : ""} ${
                (!isAvailable || categoryPaused) ? "opacity-60 bg-gray-50 panel-bg-canvas" : ""
            }`}
            onClick={(e) => e.stopPropagation()}
        >
            <div className={`flex min-w-0 flex-1 items-center gap-3 overflow-hidden 2xl:gap-4 ${desktopInfoClassName}`}>
                {renderDragHandle()}

                {renderImageArea()}

                <div className="flex min-w-0 flex-1 flex-col 2xl:text-lg">
                    <div className="flex min-w-0 items-center gap-1.5">
                        <input
                            ref={nameInputRef}
                            value={name}
                            onChange={(e) => setName(e.target.value)}
                            onKeyDown={handleKeyDown}
                            placeholder="Nome do item"
                            className={`min-w-[8ch] max-w-full [field-sizing:content] bg-transparent p-0 font-medium text-gray-900 panel-text-primary placeholder-gray-400 outline-none ring-0 focus:outline-none focus:ring-0 ${desktopInlineEdit ? "md:min-w-0 md:max-w-[calc(100%-22px)]" : ""}`}
                            disabled={isLoading}
                        />
                        <PanelIcon
                            icon={iconVariants(LucidePencil, icons.faEdit)}
                            className="shrink-0 text-xs panel-type-xs text-gray-400"
                            aria-hidden="true"
                        />
                    </div>

                    <div className="flex min-w-0 items-center gap-1.5">
                        <input
                            value={description}
                            onChange={(e) => setDescription(e.target.value)}
                            onKeyDown={handleKeyDown}
                            placeholder="Adicionar uma descrição..."
                            className={`min-w-[12ch] max-w-full [field-sizing:content] bg-transparent p-0 text-xs panel-type-xs text-gray-500 panel-text-secondary placeholder-gray-300 outline-none ring-0 focus:outline-none focus:ring-0 2xl:text-base ${desktopInlineEdit ? "md:min-w-0 md:max-w-[calc(100%-22px)]" : ""}`}
                            disabled={isLoading}
                        />
                        <PanelIcon
                            icon={iconVariants(LucidePencil, icons.faEdit)}
                            className="shrink-0 text-xs panel-type-xs text-gray-400"
                            aria-hidden="true"
                        />
                    </div>

                    {renderCompactPriceAndStock()}
                </div>

                {renderStockQuantity()}
            </div>

            <div className={`flex shrink-0 items-center gap-3 pl-4 2xl:text-lg ${desktopInlineEdit ? "md:max-lg:ml-auto lg:relative lg:shrink lg:gap-4 lg:max-xl:min-w-0 lg:max-xl:!flex-nowrap 2xl:gap-6" : "2xl:gap-4"}`}>
                {!desktopInlineEdit && (
                    <div className="hidden items-center gap-1 font-medium text-gray-900 panel-text-primary whitespace-nowrap tabular-nums md:flex">
                        <span>R$</span>
                        <input
                            value={priceInput}
                            inputMode="decimal"
                            onFocus={(e) => e.currentTarget.select()}
                            onChange={(e) => {
                                const nextValue = sanitizePriceInput(e.target.value);
                                setPriceInput(nextValue);
                                setPriceCents(priceInputToCents(nextValue));
                            }}
                            onKeyDown={handleKeyDown}
                            className="w-20 rounded-md panel-control-radius border panel-control-border border-gray-300 panel-border-standard bg-white px-2 py-1.5 text-right outline-none ring-0 focus:border-brand focus:outline-none focus:ring-0"
                            disabled={isLoading}
                        />
                    </div>
                )}
                {desktopInlineEdit && (
                    <div className="hidden xl:contents">
                        <AvailabilityScheduleLabel schedule={item.availability_schedule} className="hidden md:inline-flex" />
                        <div className="relative font-medium text-gray-900 panel-text-primary whitespace-nowrap">
                            <span aria-hidden="true" className="invisible">{(item.price_cents / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" })}</span>
                            <div className="absolute -left-[9px] top-1/2 z-10 flex -translate-y-1/2 items-center gap-3">
                                {renderDesktopPriceField()}
                                {renderEditActions()}
                            </div>
                        </div>
                        {/* Reserve the original action widths on desktop without exposing their controls. */}
                        <div className="contents invisible" inert aria-hidden="true">
                            {renderViewActions()}
                        </div>
                    </div>
                )}
                {desktopInlineEdit && (
                    <>
                        <AvailabilityScheduleLabel schedule={item.availability_schedule} className="hidden lg:max-xl:inline-flex" />
                        <div className={desktopActionClassName}>
                            <div className="hidden shrink-0 lg:block xl:hidden">{renderDesktopPriceField()}</div>
                            {renderEditActions("shrink-0 xl:hidden")}
                        </div>
                    </>
                )}
                {!desktopInlineEdit && renderEditActions()}
            </div>
        </div>
    );
}
