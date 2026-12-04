"use client";

import { CARD_AT_DELIVERY_METHODS, LEGACY_CARD_METHOD, cardAtDeliveryLabel, isPhysicalPaymentMethod, type PhysicalPaymentMethod } from "@/lib/payments/deliveryMethods";

import { CollapsibleChevron, CollapsibleContent, useCollapsible } from "@/components/ui/CollapsibleSection";
import Textarea from "@/components/ui/Textarea";
import Input from "@/components/ui/Input";
import CheckoutDeliveryFields, { useCheckoutDeliveryAddress, useCheckoutDeliveryConfig } from "@/components/costumer/CheckoutDeliveryFields";
import { createTransientCheckoutStore } from "@/lib/stores/costumer/checkoutStore";
import { getRestaurantDeliveryLocation } from "@/lib/delivery/restaurantLocation";
import { formatCheckoutAddress } from "@/lib/services/crmRules";
import Dropdown from "@/components/ui/Dropdown";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { supabase } from "@/lib/database/supabaseClient";
import Button from "@/components/ui/Button";
import HybridModal from "@/components/ui/HybridModal";
import ModalFlowStep from "@/components/ui/ModalFlowStep";
import { PanelIcon } from "@/components/ui/PanelIcon";

import { formatPrice, promotionPrice } from "@/lib/utils/formatPrice";
import { promotionCartSubtotal } from "@/lib/promotions/automatic";
import { isItemAvailableForChannel } from "@/lib/menu/itemAvailability";
import { isCategoryAvailable, type CategorySchedule } from "@/lib/menu/categorySchedule";
import PromotionSummary from "@/components/costumer/PromotionSummary";
import { evaluateAutomaticPromotions, parseAutomaticPromotions, type AutomaticPromotion } from "@/lib/promotions/automatic";
import Toast from "@/components/ui/Toast";
import PanelItemConfiguratorModal, {
    type PanelOrderConfiguredItem,
    type PanelOrderMenuItem,
    type PanelOrderSelectedSubitem,
    type PanelOrderSubcategory,
} from "@/components/restaurant-owner/PanelItemConfiguratorModal";
import { Search as LucideSearch, Trash2 as LucideTrash2, Minus as LucideMinus, Plus as LucidePlus, Check as LucideCheck } from "lucide-react";

type Category = {
    id: string;
    name: string;
    position?: number | null;
    availability_schedule?: CategorySchedule;
};

type RestaurantTable = {
    id: string;
    name: string;
    public_token: string;
    position?: number | null;
};

type Item = PanelOrderMenuItem & { promotion?: { type: "fixed" | "percent"; value: number } };
type OrderItem = SelectedItem & { promotion?: Item["promotion"]; automatic_promotion_id?: string };
type Subcategory = PanelOrderSubcategory;
type Subitem = PanelOrderSubcategory["subitems"][number];
type SelectedSubitem = PanelOrderSelectedSubitem;
type SelectedItem = PanelOrderConfiguredItem;

export default function CreatePanelOrderModal({
                                                  isOpen,
                                                  onClose,
                                                  restaurantId,
                                                  onCreated,
                                                  editingOrder,
                                                  fixedTableId,
                                                  fixedTable,
                                              }: {
    isOpen: boolean;
    onClose: () => void;
    restaurantId: string;
    onCreated: () => Promise<void> | void;
    editingOrder?: { id: string } | null;
    fixedTableId?: string;
    fixedTable?: RestaurantTable;
}) {
    const [categories, setCategories] = useState<Category[]>([]);
    const [itemsByCategory, setItemsByCategory] = useState<Record<string, Item[]>>({});
    const [tables, setTables] = useState<RestaurantTable[]>([]);
    const [isLoadingMenu, setIsLoadingMenu] = useState(false);

    const [automaticPromotions, setAutomaticPromotions] = useState<AutomaticPromotion[]>([]);
    const [pizzaSettings, setPizzaSettings] = useState<unknown>(null);
    const [promotionLoadError, setPromotionLoadError] = useState(false);
    const [promotionNow, setPromotionNow] = useState(new Date());
    const [menuVersion, setMenuVersion] = useState(0);
    useEffect(() => {
        if (!isOpen || (!automaticPromotions.length && !categories.some(category => category.availability_schedule != null))) return;
        const timer = window.setInterval(() => setPromotionNow(new Date()), 30_000);
        return () => window.clearInterval(timer);
    }, [isOpen, automaticPromotions, categories]);
    const [selectedItems, setSelectedItems] = useState<SelectedItem[]>([]);
    const [subcategoriesByItemId, setSubcategoriesByItemId] = useState<Record<string, Subcategory[]>>({});
    const [loadingSubcategoriesByItemId, setLoadingSubcategoriesByItemId] = useState<Record<string, boolean>>({});
    const [expandedItems, setExpandedItems] = useState<Record<string, boolean>>({});
    const [configuringItem, setConfiguringItem] = useState<Item | null>(null);
    const [hasNavigatedToConfigurator, setHasNavigatedToConfigurator] = useState(false);
    const [wasOpen, setWasOpen] = useState(isOpen);
    const [selectedTableId, setSelectedTableId] = useState(fixedTableId || "balcao");
    const closingContent = useRef<ReactNode>(null);
    const [configuringSubcategories, setConfiguringSubcategories] = useState<Subcategory[]>([]);
    const [isLoadingItemConfigurator, setIsLoadingItemConfigurator] = useState(false);

    // Reset on reopening so the visible form stays unchanged during the closing transition.
    if (wasOpen !== isOpen) {
        setWasOpen(isOpen);
        if (isOpen) {
            setSelectedTableId(fixedTableId || "balcao");
            setConfiguringItem(null);
            setHasNavigatedToConfigurator(false);
            setConfiguringSubcategories([]);
            setIsLoadingItemConfigurator(false);
        }
    }

    const [customerName, setCustomerName] = useState("");
    const [customerPhone, setCustomerPhone] = useState("");
    const [customerAddress, setCustomerAddress] = useState("");
    const [paymentMethod, setPaymentMethod] = useState<PhysicalPaymentMethod>("dinheiro");
    const [isSubmitting, setIsSubmitting] = useState(false);
    const [isLoadingExisting, setIsLoadingExisting] = useState(false);
    const [editBlockReason, setEditBlockReason] = useState<string | null>(null);
    const [originalDeliveryType, setOriginalDeliveryType] = useState<string | null>(null);
    const [isOnlinePayment, setIsOnlinePayment] = useState(false);
    const [deliveryFeeInput, setDeliveryFeeInput] = useState("");
    const [deliveryRestaurant, setDeliveryRestaurant] = useState<Record<string, any> | null>(null);
    const [panelCheckoutStore] = useState(createTransientCheckoutStore);
    const panelAddress = panelCheckoutStore();
    const isNewDelivery = isOpen && !editingOrder && selectedTableId === "";
    const deliveryConfig = useCheckoutDeliveryConfig(deliveryRestaurant, panelCheckoutStore, isNewDelivery && Boolean(deliveryRestaurant), true);
    const panelDelivery = useCheckoutDeliveryAddress({
        store: panelCheckoutStore, ...deliveryConfig,
        isPickup: false, isTableOrder: !isNewDelivery || !deliveryRestaurant, pickupRequired: false, panelOrder: true,
        missingDeliveryOrigin: !deliveryRestaurant || (!deliveryConfig.neighborhoodDeliveryRules && !getRestaurantDeliveryLocation(deliveryRestaurant).hasRadiusOrigin),
    });

    useEffect(() => {
        if (!isNewDelivery || !deliveryRestaurant) return;
        const fee = panelDelivery.deliveryFeeCents;
        setDeliveryFeeInput(fee === null ? "" : (fee / 100).toFixed(2).replace(".", ","));
    }, [isNewDelivery, deliveryRestaurant, panelDelivery.deliveryFeeCents]);

    useEffect(() => {
        if (!panelDelivery.showNoGeolocationToast) return;
        setToast({ message: "Insira o endereço manualmente!" + panelDelivery.neighborhoodAddressHint, type: "error" });
        panelDelivery.setShowNoGeolocationToast(false);
    }, [panelDelivery.showNoGeolocationToast]);

    const addressDetails = {
        cep: panelAddress.cep, rua: panelAddress.rua, bairro: panelAddress.bairro, numero: panelAddress.numero,
        cidade: panelAddress.cidade, estado: panelAddress.estado, complemento: panelAddress.complemento, referencia: panelAddress.referencia,
    };
    const orderDetails = useCollapsible({ defaultOpen: true });
    const [mobileView, setMobileView] = useState<"menu" | "order">("menu");
    const [menuSearch, setMenuSearch] = useState("");
    const [toast, setToast] = useState<{
        message: string;
        type?: "success" | "error" | "info";
    } | null>(null);

    useEffect(() => {
        if (!isOpen || !restaurantId) return;

        const loadMenu = async () => {
            setIsLoadingMenu(true);

            const [
                { data: categoriesData, error: categoriesError },
                { data: itemsData, error: itemsError },
                { data: tablesData, error: tablesError },
                { data: promotionData, error: promotionError },
                { data: productPromotions, error: productPromotionError },
            ] = await Promise.all([
                supabase
                    .from("categories")
                    .select("id, name, position, availability_schedule")
                    .eq("restaurant_id", restaurantId)
                    .order("position", { ascending: true }),
                supabase
                    .from("items")
                    .select("id, category_id, name, description, price_cents, image_path, is_available, available_for_delivery, available_for_salao, position, stock_enabled, stock_quantity")
                    .eq("restaurant_id", restaurantId)
                    .eq("is_available", true)
                    .order("position", { ascending: true }),
                supabase
                    .from("restaurant_tables")
                    .select("id, name, public_token, position")
                    .eq("restaurant_id", restaurantId)
                    .eq("is_active", true)
                    .order("position", { ascending: true }),
                supabase.from("restaurants").select("automatic_promotions, pizza_settings, id, address, latitude, longitude, delivery_fee_json, delivery_fee_mode, delivery_neighborhood_fee_json, small_city_mode_enabled").eq("id", restaurantId).single(),
                supabase.from("promotions")
                    .select("item_id, type, value")
                    .eq("restaurant_id", restaurantId)
                    .eq("active", true)
                    .lte("starts_at", new Date().toISOString())
                    .or(`ends_at.gte.${new Date().toISOString()},ends_at.is.null`),
            ]);

            if (categoriesError) {
                console.error("Erro ao buscar categorias:", categoriesError);
                setCategories([]);
            } else {
                setCategories((categoriesData as Category[]) || []);
            }

            if (itemsError) {
                console.error("Erro ao buscar itens:", itemsError);
                setItemsByCategory({});
            } else {
                const activeByItem = new Map((productPromotions || []).map(p => [p.item_id, { type: p.type, value: p.value }]));
                const grouped = ((itemsData as Item[]) || []).reduce<Record<string, Item[]>>((acc, item) => {
                    item = { ...item, promotion: activeByItem.get(item.id) as Item["promotion"] };
                    if (!acc[item.category_id]) acc[item.category_id] = [];
                    acc[item.category_id].push(item);
                    return acc;
                }, {});
                setItemsByCategory(grouped);
            }

            if (tablesError) {
                console.error("Erro ao buscar mesas:", tablesError);
                setTables([]);
            } else {
                setTables((tablesData as RestaurantTable[]) || []);
            }

            setPromotionLoadError(Boolean(promotionError || productPromotionError));
            setAutomaticPromotions(parseAutomaticPromotions(promotionData?.automatic_promotions));
            setPizzaSettings(promotionData?.pizza_settings ?? null);
            setDeliveryRestaurant(promotionData ?? null);
            setPromotionNow(new Date());
            setIsLoadingMenu(false);
        };

        loadMenu();
    }, [isOpen, restaurantId, menuVersion]);

    useEffect(() => {
        if (!isOpen || !restaurantId) return;
        let active = true;
        setEditBlockReason(null);
        if (!editingOrder) {
            setSelectedItems([]);
            setCustomerName("");
            setCustomerPhone("");
            setCustomerAddress("");
            panelCheckoutStore.setState(panelCheckoutStore.getInitialState(), true);
            setDeliveryFeeInput("");
            setSelectedTableId(fixedTableId || "balcao");
            setPaymentMethod("dinheiro");
            setOriginalDeliveryType(null);
            setIsOnlinePayment(false);
            return;
        }
        const loadExisting = async () => {
            setIsLoadingExisting(true);
            try {
                const { data, error } = await supabase.from("orders")
                    .select("id, customer_name, customer_phone, customer_address, delivery_cents, payment_method, is_delivery, table_id, coupon_code, loyalty_points_used, loyalty_credited, order_items(id, item_id, name, quantity, price_cents, total_cents, original_value, observation, pizza, order_item_subitems(subitem_id, name, price_cents, quantity))")
                    .eq("id", editingOrder.id).eq("restaurant_id", restaurantId).single();
                if (error || !data) throw new Error("Não foi possível carregar o pedido.");
                const lines = (data.order_items || []) as Array<{
                    id: string; item_id: string | null; name: string; quantity: number;
                    price_cents: number; total_cents: number; original_value: number | null; observation: string | null;
                    pizza: SelectedItem["pizza"];
                    order_item_subitems: Array<{ subitem_id: string | null; name: string; price_cents: number; quantity: number }>;
                }>;
                const ids = [...new Set(lines.flatMap(line => line.order_item_subitems.map(sub => sub.subitem_id).filter((id): id is string => Boolean(id))))];
                const metadata = ids.length ? await supabase.from("subitems").select("id, item_subcategory_id").in("id", ids) : { data: [], error: null };
                if (metadata.error) throw metadata.error;
                if (!active) return;
                const groupIds = new Map<string, string>((metadata.data || []).map(sub => [sub.id, sub.item_subcategory_id] as [string, string]));
                setSelectedItems(lines.map(line => ({
                    id: line.id, base_item_id: line.item_id || "", category_id: "", name: line.name,
                    qty: Number(line.quantity), unit_price_cents: Number(line.original_value ?? line.price_cents),
                    total_cents: Number(line.original_value ?? line.price_cents) * Number(line.quantity), observation: line.observation,
                    pizza: line.pizza || undefined,
                    selectedSubitems: line.order_item_subitems.map(sub => ({
                        subcategoryId: groupIds.get(sub.subitem_id || "") || "",
                        subcategoryName: "", subitemId: sub.subitem_id || "",
                        subitemName: sub.name, price_cents: Number(sub.price_cents),
                        quantity: Number(sub.quantity) || 1,
                    })),
                })));
                setCustomerName(data.customer_name || "");
                setCustomerPhone(data.customer_phone || "");
                setCustomerAddress(data.customer_address || "");
                setSelectedTableId(data.is_delivery === "mesa" ? data.table_id || "" : data.is_delivery === "balcao" ? "balcao" : "");
                setOriginalDeliveryType(data.is_delivery);
                setPaymentMethod(isPhysicalPaymentMethod(data.payment_method) ? data.payment_method : "dinheiro");
                setIsOnlinePayment(data.payment_method === "pix" || data.payment_method === "cartao");
                setDeliveryFeeInput((Number(data.delivery_cents || 0) / 100).toFixed(2).replace(".", ","));
                if (data.coupon_code || Number(data.loyalty_points_used) > 0 || data.loyalty_credited) {
                    setEditBlockReason("Pedidos com cupom ou fidelidade não podem ser alterados por este editor.");
                } else if (lines.some(line => !line.item_id || line.order_item_subitems.some(sub => !sub.subitem_id))) {
                    setEditBlockReason("Este pedido contém itens removidos do cardápio e não pode ser editado.");
                }
            } catch (error) {
                if (active) setEditBlockReason(error instanceof Error ? error.message : "Erro ao carregar pedido.");
            } finally {
                if (active) setIsLoadingExisting(false);
            }
        };
        void loadExisting();
        return () => { active = false; };
    }, [isOpen, editingOrder?.id, restaurantId, fixedTableId]);

    useEffect(() => {
        if (!isOpen) return;
        setMobileView("menu");
        setMenuSearch("");
    }, [isOpen]);

    useEffect(() => {
        if (configuringItem || !hasNavigatedToConfigurator) return;

        const timer = window.setTimeout(
            () => setHasNavigatedToConfigurator(false),
            300
        );

        return () => window.clearTimeout(timer);
    }, [configuringItem, hasNavigatedToConfigurator]);

    const fetchSubcategoriesForItem = async (baseItemId: string) => {
        if (subcategoriesByItemId[baseItemId]) return subcategoriesByItemId[baseItemId];

        setLoadingSubcategoriesByItemId((prev) => ({ ...prev, [baseItemId]: true }));

        try {
            const res = await fetch(`/api/items/${baseItemId}/subcategories`);
            if (!res.ok) {
                console.error("Erro ao carregar complementos:", await res.text());
                setSubcategoriesByItemId((prev) => ({ ...prev, [baseItemId]: [] }));
                return [];
            }

            const normalized: Subcategory[] = await res.json();
            setSubcategoriesByItemId((prev) => ({ ...prev, [baseItemId]: normalized || [] }));
            return normalized || [];
        } catch (err) {
            console.error("Erro ao carregar subcategorias:", err);
            setSubcategoriesByItemId((prev) => ({ ...prev, [baseItemId]: [] }));
            return [];
        } finally {
            setLoadingSubcategoriesByItemId((prev) => ({ ...prev, [baseItemId]: false }));
        }
    };

    const toggleExpanded = async (selectedItemId: string, baseItemId: string) => {
        const next = !expandedItems[selectedItemId];
        setExpandedItems((prev) => ({ ...prev, [selectedItemId]: next }));

        if (next && !subcategoriesByItemId[baseItemId]) {
            await fetchSubcategoriesForItem(baseItemId);
        }
    };

    const getSelectedSetForSubcategory = (item: SelectedItem, subcategoryId: string) => {
        const set = new Set<string>();
        for (const sub of item.selectedSubitems) {
            if (sub.subcategoryId === subcategoryId) {
                set.add(sub.subitemId);
            }
        }
        return set;
    };

    const recalculateSelectedItem = (
        item: SelectedItem,
        nextSelectedSubitems: SelectedSubitem[],
        nextQty?: number
    ): SelectedItem => {
        const basePrice = (() => {
            const allItems = Object.values(itemsByCategory).flat();
            const sourceItem = allItems.find((i) => i.id === item.base_item_id);
            return sourceItem?.price_cents ?? item.unit_price_cents;
        })();

        const extrasTotal = nextSelectedSubitems.reduce(
            (sum, sub) => sum + sub.price_cents * (sub.quantity ?? 1),
            0
        );
        const unit = basePrice + extrasTotal;
        const qty = nextQty ?? item.qty;

        return {
            ...item,
            qty,
            unit_price_cents: unit,
            total_cents: unit * qty,
            selectedSubitems: nextSelectedSubitems,
        };
    };

    const handleAddItem = async (item: Item) => {
        setHasNavigatedToConfigurator(true);
        setConfiguringItem(item);
        const cached = subcategoriesByItemId[item.id];

        if (cached) {
            setConfiguringSubcategories(cached);
            setIsLoadingItemConfigurator(false);
            return;
        }

        setConfiguringSubcategories([]);
        setIsLoadingItemConfigurator(true);
        const subcategories = await fetchSubcategoriesForItem(item.id);
        setConfiguringSubcategories(subcategories);
        setIsLoadingItemConfigurator(false);
    };

    const closeItemConfigurator = () => {
        setConfiguringItem(null);
        setConfiguringSubcategories([]);
        setIsLoadingItemConfigurator(false);
    };

    const handleConfiguredItemAdd = (configuredItem: SelectedItem) => {
        setSelectedItems((previous) => [...previous, configuredItem]);
        closeItemConfigurator();
        if (!fixedTableId) setHasNavigatedToConfigurator(false);
    };

    const handleModalClose = () => {
        onClose();
    };

    const changeSelectedItemQty = (id: string, nextQty: number) => {
        if (nextQty <= 0) {
            setSelectedItems((prev) => prev.filter((x) => x.id !== id));
            setExpandedItems((prev) => {
                const copy = { ...prev };
                delete copy[id];
                return copy;
            });
            return;
        }

        setSelectedItems((prev) =>
            prev.map((x) =>
                x.id === id
                    ? {
                        ...x,
                        qty: nextQty,
                        total_cents: x.unit_price_cents * nextQty,
                    }
                    : x
            )
        );
    };

    const changeSelectedItemObservation = (id: string, nextObservation: string) => {
        setSelectedItems((prev) =>
            prev.map((item) =>
                item.id === id
                    ? { ...item, observation: nextObservation }
                    : item
            )
        );
    };

    const toggleSubitemForSelectedItem = (
        selectedItemId: string,
        sc: Subcategory,
        si: Subitem
    ) => {
        setSelectedItems((prev) =>
            prev.map((item) => {
                if (item.id !== selectedItemId) return item;

                const currentForThisSubcategory = item.selectedSubitems.filter(
                    (sub) => sub.subcategoryId === sc.id
                );
                const currentSet = new Set(currentForThisSubcategory.map((sub) => sub.subitemId));
                const single = sc.max_select === 1 || sc.max_select === 0;

                if (single && currentSet.has(si.id)) {
                    const nextSelectedSubitems = item.selectedSubitems.filter(
                        (sub) => !(sub.subcategoryId === sc.id && sub.subitemId === si.id)
                    );
                    return recalculateSelectedItem(item, nextSelectedSubitems);
                }

                if (single) {
                    const withoutThisSubcategory = item.selectedSubitems.filter(
                        (sub) => sub.subcategoryId !== sc.id
                    );

                    const nextSelectedSubitems = [
                        ...withoutThisSubcategory,
                        {
                            subcategoryId: sc.id,
                            subcategoryName: sc.name,
                            subitemId: si.id,
                            subitemName: si.name,
                            price_cents: si.price_cents,
                        },
                    ];

                    return recalculateSelectedItem(item, nextSelectedSubitems);
                }

                if (currentSet.has(si.id)) {
                    const nextSelectedSubitems = item.selectedSubitems.filter(
                        (sub) => !(sub.subcategoryId === sc.id && sub.subitemId === si.id)
                    );
                    return recalculateSelectedItem(item, nextSelectedSubitems);
                }

                let nextSelectedSubitems = [
                    ...item.selectedSubitems,
                    {
                        subcategoryId: sc.id,
                        subcategoryName: sc.name,
                        subitemId: si.id,
                        subitemName: si.name,
                        price_cents: si.price_cents,
                    },
                ];

                const nextCount = nextSelectedSubitems.filter((sub) => sub.subcategoryId === sc.id).length;

                if (sc.max_select > 0 && nextCount > sc.max_select) {
                    const firstExisting = item.selectedSubitems.find((sub) => sub.subcategoryId === sc.id);
                    if (firstExisting) {
                        nextSelectedSubitems = nextSelectedSubitems.filter(
                            (sub) =>
                                !(
                                    sub.subcategoryId === sc.id &&
                                    sub.subitemId === firstExisting.subitemId
                                )
                        );
                    }
                }

                return recalculateSelectedItem(item, nextSelectedSubitems);
            })
        );
    };

    const isMissingRequiredForSelectedItem = (item: SelectedItem) => {
        const subcategories = subcategoriesByItemId[item.base_item_id] || [];

        return subcategories.some((sc) => {
            if (sc.min_select <= 0) return false;
            const count = item.selectedSubitems
                .filter((sub) => sub.subcategoryId === sc.id)
                .reduce((sum, sub) => sum + (sub.quantity ?? 1), 0);
            return count < sc.min_select;
        });
    };

    const menuItems = useMemo(() => Object.values(itemsByCategory).flat(), [itemsByCategory]);
    const pricedSelectedItems: OrderItem[] = useMemo(() => selectedItems.map(item => ({
        ...item,
        promotion: menuItems.find(menuItem => menuItem.id === item.base_item_id)?.promotion,
    })), [selectedItems, menuItems]);
    const itemsTotalCents = promotionCartSubtotal(pricedSelectedItems);

    const deliveryFeeCents = useMemo(() => {
        const normalized = deliveryFeeInput.replace(/\./g, "").replace(",", ".").trim();
        const value = Number(normalized);

        if (!normalized || Number.isNaN(value) || value < 0) return 0;

        return Math.round(value * 100);
    }, [deliveryFeeInput]);

    const selectedTable = useMemo(
        () => tables.find((table) => table.id === selectedTableId)
            || (fixedTable?.id === selectedTableId ? fixedTable : null),
        [selectedTableId, tables, fixedTable]
    );
    const isCounterOrder = selectedTableId === "balcao";

    const promotionInput = {
        products: menuItems.filter(item => isItemAvailableForChannel(item, selectedTableId ? "mesa" : "entrega")),
        subtotal_cents: itemsTotalCents,
        delivery_cents: selectedTable || isCounterOrder ? 0 : deliveryFeeCents,
        coupon_discount_cents: 0,
        channel: (selectedTable || isCounterOrder ? "mesa" : "delivery") as "mesa" | "delivery",
        pickup: Boolean(editingOrder && originalDeliveryType === "retirada"),
        at: promotionNow,
    };
    const initialPromotion = automaticPromotions.length
        ? evaluateAutomaticPromotions(automaticPromotions, { ...promotionInput, items: pricedSelectedItems })
        : undefined;
    // Gifts are real, zero-priced order lines, like in the customer checkout.
    const giftItems: OrderItem[] = (initialPromotion?.free_products || []).flatMap((gift, index) => {
        const product = menuItems.find(item => item.id === gift.item_id && item.is_available && isItemAvailableForChannel(item, selectedTableId ? "mesa" : "entrega"));
        if (!product || !initialPromotion?.promotion) return [];
        return [{
            id: `gift-${initialPromotion.promotion.id}-${product.id}-${index}`,
            base_item_id: product.id,
            category_id: product.category_id,
            name: product.name,
            qty: gift.quantity,
            unit_price_cents: product.price_cents,
            total_cents: 0,
            observation: null,
            selectedSubitems: [],
            automatic_promotion_id: initialPromotion.promotion.id,
        }];
    });
    const orderItems: OrderItem[] = [...pricedSelectedItems, ...giftItems];
    const promotionResult = automaticPromotions.length
        ? evaluateAutomaticPromotions(automaticPromotions, { ...promotionInput, items: orderItems })
        : undefined;
    const totalCents = promotionResult?.total_cents ?? itemsTotalCents + promotionInput.delivery_cents;
    const selectedItemCount = orderItems.reduce((sum, item) => sum + item.qty, 0);

    const selectedQuantityByItemId = useMemo(() => {
        return selectedItems.reduce<Record<string, number>>((acc, item) => {
            acc[item.base_item_id] = (acc[item.base_item_id] || 0) + item.qty;
            return acc;
        }, {});
    }, [selectedItems]);

    const visibleMenuCategories = useMemo(() => {
        const query = menuSearch.trim().toLocaleLowerCase("pt-BR");

        return categories
            .filter((category) => isCategoryAvailable(category.availability_schedule, promotionNow))
            .map((category) => ({
                category,
                items: (itemsByCategory[category.id] || []).filter((item) => {
                    if (!isItemAvailableForChannel(item, selectedTableId ? "mesa" : "entrega")) return false;
                    if (!query) return true;
                    return `${item.name} ${item.description || ""}`
                        .toLocaleLowerCase("pt-BR")
                        .includes(query);
                }),
            }))
            .filter(({ items }) => items.length > 0);
    }, [categories, itemsByCategory, menuSearch, promotionNow, selectedTableId]);

    const handleSubmit = async () => {
        if (!restaurantId || promotionLoadError || isLoadingMenu || isLoadingExisting || editBlockReason) return;
        if (fixedTableId && !tables.some(table => table.id === fixedTableId)) {
            setToast({ message: "Esta mesa não está mais disponível.", type: "error" });
            return;
        }

        if (selectedItems.length === 0) {
            alert("Adicione ao menos 1 item.");
            return;
        }

        const hasMissingRequired = selectedItems.some((item) => isMissingRequiredForSelectedItem(item));
        if (hasMissingRequired) {
            alert("Preencha as opções obrigatórias dos itens.");
            return;
        }

        setIsSubmitting(true);

        try {
            const { data: { session } } = await supabase.auth.getSession();
            if (!session?.access_token) {
                setToast({ message: "Sua sessão expirou. Entre novamente.", type: "error" });
                return;
            }

            const body = {
                restaurantId,
                panel_order: true,
                expected_promotion: { id: promotionResult?.promotion?.id || null, total_cents: totalCents },
                customer_name: customerName.trim(),
                customer_phone: customerPhone?.trim() || null,
                customer_address: selectedTable || isCounterOrder
                    ? null
                    : isNewDelivery ? formatCheckoutAddress(addressDetails) : customerAddress?.trim() || null,
                ...(isNewDelivery ? { customer_address_details: addressDetails } : {}),
                delivery_fee_cents: selectedTable || isCounterOrder ? 0 : deliveryFeeCents,
                delivery_time_minutes: selectedTable || isCounterOrder ? 0 : 40,
                paymentMethod: selectedTable
                    ? undefined
                    : paymentMethod || "dinheiro",
                is_delivery: selectedTable ? "mesa" : isCounterOrder ? "balcao" : editingOrder && originalDeliveryType === "retirada" ? "retirada" : "entrega",
                table_id: selectedTable?.id,
                table_token: selectedTable?.public_token,
                coupon_discount_cents: 0,
                items: orderItems.map((item) => ({
                    id: item.id,
                    base_item_id: item.base_item_id,
                    name: item.name,
                    qty: item.qty,
                    unit_price_cents: item.unit_price_cents,
                    total_cents: item.total_cents,
                    observation: item.observation,
                    selectedSubitems: item.selectedSubitems,
                    pizza: item.pizza,
                    promotion: item.promotion,
                    automatic_promotion_id: item.automatic_promotion_id,
                })),
            };

            const res = await fetch(editingOrder ? `/api/orders/${editingOrder.id}/edit` : "/api/orders", {
                method: editingOrder ? "PUT" : "POST",
                headers: { "Content-Type": "application/json", Authorization: `Bearer ${session.access_token}` },
                body: JSON.stringify(body),
            });

            const data = await res.json();

            if (!res.ok) {
                if (res.status === 409) setMenuVersion(v => v + 1);
                console.error(data);
                alert(data?.error || (editingOrder ? "Erro ao editar pedido." : "Erro ao criar pedido."));
                return;
            }

            setSelectedItems([]);
            setCustomerName("");
            setCustomerPhone("");
            setCustomerAddress("");
            panelCheckoutStore.setState(panelCheckoutStore.getInitialState(), true);
            setSelectedTableId("balcao");
            setDeliveryFeeInput("");
            setPaymentMethod("dinheiro");
            setExpandedItems({});
            setSubcategoriesByItemId({});
            setLoadingSubcategoriesByItemId({});

            await onCreated();
        } catch (err) {
            console.error(err);
            alert(editingOrder ? "Erro ao editar pedido." : "Erro ao criar pedido.");
        } finally {
            setIsSubmitting(false);
        }
    };

    const content = !isOpen && closingContent.current
        ? closingContent.current
        : (<>
            <div className="h-full min-h-0 overflow-x-hidden">
            {configuringItem ? (
                <ModalFlowStep key={`config-${configuringItem.id}`} animate>
                    <PanelItemConfiguratorModal
                    restaurantId={restaurantId}
                    destination={selectedTableId ? "mesa" : "entrega"}
                    item={configuringItem}
                    subcategories={configuringSubcategories}
                    loading={isLoadingItemConfigurator}
                    pizzaSettings={pizzaSettings}
                    onClose={closeItemConfigurator}
                    onAdd={handleConfiguredItemAdd}
                    />
                </ModalFlowStep>
            ) : (
                <ModalFlowStep
                    key="order"
                    reverse
                    animate={hasNavigatedToConfigurator}
                >
            <div className="panel-create-order flex h-full min-h-0 flex-col bg-white">
                <div className="shrink-0 border-b border-gray-100 panel-border-standard bg-white px-4 pb-4 pt-4 md:px-6 md:py-5">
                    <div className="flex items-center justify-between gap-4">
                        <div>
                            <h2 className="text-xl panel-type-xl font-bold panel-weight-medium text-gray-900 panel-text-primary md:text-2xl">
                                {editingOrder ? "Editar Pedido" : "Adicionar Pedido"}
                            </h2>
                            <p className="mt-1 text-sm panel-type-sm text-gray-500 panel-text-secondary">
                                {editingOrder ? "Atualize os produtos e dados do pedido." : "Escolha os produtos, confira os dados e crie o pedido."}
                            </p>
                        </div>
                    </div>

                    {editBlockReason && <p role="alert" className="mt-3 rounded-xl panel-radius-card bg-red-50 px-3 py-2 text-sm panel-type-sm text-red-700">{editBlockReason}</p>}
                    {isOnlinePayment && !editBlockReason && <p className="mt-3 text-xs panel-type-xs text-gray-500 panel-text-secondary">Pedidos pagos online não podem ter o valor ou destino alterados. O pagamento original será mantido.</p>}
                    <div className="mt-4 grid grid-cols-2 rounded-xl panel-radius-card bg-gray-100 panel-bg-soft p-1 lg:hidden">
                        <button
                            type="button"
                            onClick={() => setMobileView("menu")}
                            className={`cursor-pointer rounded-lg panel-radius-card px-3 py-2.5 text-sm panel-type-sm font-semibold panel-weight-medium transition ${
                                mobileView === "menu"
                                    ? "bg-white text-gray-900 panel-text-primary shadow-sm panel-surface-shadow"
                                    : "text-gray-500 panel-text-secondary"
                            }`}
                        >
                            1. Produtos
                        </button>
                        <button
                            type="button"
                            onClick={() => setMobileView("order")}
                            className={`cursor-pointer rounded-lg panel-radius-card px-3 py-2.5 text-sm panel-type-sm font-semibold panel-weight-medium transition ${
                                mobileView === "order"
                                    ? "bg-white text-gray-900 panel-text-primary shadow-sm panel-surface-shadow"
                                    : "text-gray-500 panel-text-secondary"
                            }`}
                        >
                            2. Revisar{selectedItemCount > 0 ? ` (${selectedItemCount})` : ""}
                        </button>
                    </div>
                </div>

                <div className="grid min-h-0 flex-1 grid-cols-1 lg:grid-cols-2">
                    <section
                        className={`${
                            mobileView === "menu" ? "flex" : "hidden"
                        } min-h-0 flex-col bg-white lg:flex lg:border-r lg:border-gray-100`}
                    >
                        <div className="shrink-0 px-4 pb-3 pt-4 md:px-6">
                            <div className="mb-3 flex items-center justify-between gap-3">
                                <h3 className="font-semibold panel-weight-medium text-gray-900 panel-text-primary">1. Escolha os produtos</h3>
                                {selectedItemCount > 0 && (
                                    <span className="rounded-full bg-brand/10 px-2.5 py-1 text-xs panel-type-xs font-semibold panel-weight-medium text-brand panel-accent">
                                        {selectedItemCount} {selectedItemCount === 1 ? "item" : "itens"}
                                    </span>
                                )}
                            </div>
                            <div className="relative">
                                <PanelIcon
                                    icon={LucideSearch}
                                    className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-sm panel-type-sm text-gray-400"
                                />
                                <Input inline
                                    value={menuSearch}
                                    onChange={(event) => setMenuSearch(event.target.value)}
                                    placeholder="Buscar item..."
                                    className="w-full rounded-xl panel-radius-card border panel-control-border border-gray-200 panel-border-standard bg-gray-50/60 py-3 pl-10 pr-4 text-sm panel-type-sm outline-none transition focus:border-brand focus:bg-white focus:ring-2 focus:ring-brand/10"
                                />
                            </div>
                        </div>

                        <div className="min-h-0 flex-1 overflow-y-auto px-4 pb-5 md:px-6">
                            {isLoadingMenu || isLoadingExisting ? (
                                <div className="flex min-h-40 items-center justify-center text-sm panel-type-sm text-gray-500 panel-text-secondary">
                                    Carregando itens...
                                </div>
                            ) : visibleMenuCategories.length === 0 ? (
                                <div className="flex min-h-40 flex-col items-center justify-center text-center">
                                    <PanelIcon
                                        icon={LucideSearch}
                                        className="mb-3 text-xl panel-type-xl text-gray-300"
                                    />
                                    <p className="text-sm panel-type-sm font-medium text-gray-600 panel-text-secondary">
                                        Nenhum item encontrado
                                    </p>
                                </div>
                            ) : (
                                <div className="space-y-7">
                                    {visibleMenuCategories.map(({ category, items }) => (
                                        <div key={category.id}>
                                            <h4 className="sticky top-0 z-10 mb-2 bg-white/95 py-2 text-sm panel-type-sm font-bold panel-weight-medium uppercase tracking-wide text-gray-500 panel-text-secondary backdrop-blur-sm">
                                                {category.name}
                                            </h4>

                                            <div className="overflow-hidden rounded-xl panel-radius-card border panel-control-border border-gray-200 panel-border-standard bg-white">
                                                {items.map((item, index) => {
                                                    const selectedQty = selectedQuantityByItemId[item.id] || 0;

                                                    return (
                                                        <div
                                                            key={item.id}
                                                            role="button" tabIndex={0}
                                                            onClick={() => void handleAddItem(item)} onKeyDown={(event) => { if (event.target === event.currentTarget && ["Enter", " "].includes(event.key)) { event.preventDefault(); void handleAddItem(item); } }}
                                                            className={`flex w-full cursor-pointer items-center justify-between gap-4 px-4 py-4 text-left transition hover:bg-gray-50 active:bg-gray-100 ${
                                                                index > 0 ? "border-t border-gray-100 panel-border-standard" : ""
                                                            }`}
                                                        >
                                                            <div className="min-w-0 flex-1">
                                                                <div className="flex items-center gap-2">
                                                                    <p className="truncate text-sm panel-type-sm font-semibold panel-weight-medium text-gray-900 panel-text-primary md:text-base">
                                                                        {item.name}
                                                                    </p>
                                                                </div>
                                                                {item.description && (
                                                                    <p className="mt-1 line-clamp-1 text-xs panel-type-xs text-gray-500 panel-text-secondary">
                                                                        {item.description}
                                                                    </p>
                                                                )}
                                                                <p className="mt-2 text-sm panel-type-sm font-bold panel-weight-medium text-gray-900 panel-text-primary">
                                                                    {item.promotion && <span className="mr-2 font-normal text-gray-400 line-through">{formatPrice(item.price_cents)}</span>}
                                                                    {formatPrice(promotionPrice({ ...item, unit_price_cents: item.price_cents, qty: 1 }) ?? item.price_cents)}
                                                                </p>
                                                            </div>

                                                            <div className="flex shrink-0 items-center gap-3">
                                                                {item.stock_enabled && (
                                                                    <span className="hidden text-xs panel-type-xs text-gray-400 sm:inline">
                                                                        Estoque: {item.stock_quantity}
                                                                    </span>
                                                                )}
                                                                <div className="panel-quantity" onClick={event => event.stopPropagation()}>
                                                                    {selectedQty > 0 && <>
                                                                        <button type="button" aria-label={`Remover uma unidade de ${item.name}`} onClick={() => {
                                                                            const selected = [...selectedItems]
                                                                                .reverse()
                                                                                .find(value => value.base_item_id === item.id);
                                                                            if (selected) changeSelectedItemQty(selected.id, selected.qty - 1);
                                                                        }} className="cursor-pointer"><PanelIcon icon={selectedQty === 1 ? LucideTrash2 : LucideMinus} /></button>
                                                                        <span aria-live="polite">{selectedQty}</span>
                                                                    </>}
                                                                    <button type="button" aria-label={`Adicionar uma unidade de ${item.name}`} onClick={() => void handleAddItem(item)} className="cursor-pointer"><PanelIcon icon={LucidePlus} /></button>
                                                                </div>
                                                            </div>
                                                        </div>
                                                    );
                                                })}
                                            </div>
                                        </div>
                                    ))}
                                </div>
                            )}
                        </div>

                        {selectedItemCount > 0 && (
                            <div className="shrink-0 border-t border-gray-100 panel-border-standard bg-white p-4 lg:hidden">
                                <Button
                                    type="button"
                                    className="w-full"
                                    onClick={() => setMobileView("order")}
                                >
                                    Revisar pedido ({selectedItemCount}) · {formatPrice(totalCents)}
                                </Button>
                            </div>
                        )}
                    </section>

                    <section
                        className={`${
                            mobileView === "order" ? "flex" : "hidden"
                        } min-h-0 flex-col bg-gray-50/50 lg:flex`}
                    >
                        <div className="min-h-0 flex-1 overflow-y-auto px-4 py-4 md:px-6 md:py-5">
                            <div className="mb-5 rounded-2xl panel-radius-card border panel-control-border border-gray-200 panel-border-standard bg-white p-4 shadow-sm panel-surface-shadow">
                                <button
                                    {...orderDetails.triggerProps}
                                    className="mb-3 flex w-full cursor-pointer items-center justify-between gap-3 text-left"
                                >
                                    <div>
                                        <h3 className="font-semibold panel-weight-medium text-gray-900 panel-text-primary">
                                            2. Dados do pedido
                                        </h3>
                                        <p className="mt-0.5 text-xs panel-type-xs text-gray-500 panel-text-secondary">
                                            Identifique o cliente e escolha como receber o pedido.
                                        </p>
                                    </div>
                                    <span className="relative flex h-4 w-3.5 shrink-0 items-center justify-end">
                                        <CollapsibleChevron expanded={orderDetails.expanded} className="absolute text-gray-400" />
                                    </span>
                                </button>

                                <CollapsibleContent id={orderDetails.contentId} expanded={orderDetails.expanded}>
                                    <div className="space-y-3 pt-1">
                                        <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                                            <Input
                                                value={customerName}
                                                onChange={(e) => setCustomerName(e.target.value)}
                                                aria-label="Nome do cliente" placeholder="Nome do cliente (opcional)"
                                                className="w-full rounded-xl panel-radius-card border panel-control-border border-gray-200 panel-border-standard bg-white px-4 py-3 outline-none transition focus:border-brand focus:ring-2 focus:ring-brand/10"
                                            />

                                            <Input
                                                value={customerPhone}
                                                onChange={(e) => setCustomerPhone(e.target.value)}
                                                aria-label="Telefone" placeholder="Telefone (opcional)"
                                                className="w-full rounded-xl panel-radius-card border panel-control-border border-gray-200 panel-border-standard bg-white px-4 py-3 outline-none transition focus:border-brand focus:ring-2 focus:ring-brand/10"
                                            />
                                        </div>

                                        <div className="relative w-full">
                                                <Dropdown
                                                    label="Destino do pedido" value={selectedTableId}
                                                    onChange={(e) => setSelectedTableId(e.target.value)}
                                                    disabled={isOnlinePayment || Boolean(fixedTableId)}
                                                    className="w-full appearance-none rounded-xl panel-radius-card border panel-control-border border-gray-200 panel-border-standard bg-white px-4 py-3 pr-10 text-gray-700 outline-none transition hover:border-gray-300 focus:border-brand focus:ring-2 focus:ring-brand/10"
                                                >
                                                    <option value="balcao">Balcão</option>
                                                    <option value="">{editingOrder && originalDeliveryType === "retirada" ? "Retirada" : "Entrega"}</option>
                                                    {tables.map((table) => (
                                                        <option key={table.id} value={table.id}>
                                                            {table.name}
                                                        </option>
                                                    ))}
                                                </Dropdown>
                                        </div>

                                        {selectedTable ? (
                                            <div className="rounded-xl panel-radius-card border panel-control-border border-brand/20 bg-brand/5 px-4 py-3">
                                                <p className="text-sm panel-type-sm font-semibold panel-weight-medium text-gray-900 panel-text-primary">
                                                    Pedido para {selectedTable.name}
                                                </p>
                                                <p className="mt-1 text-xs panel-type-xs text-gray-500 panel-text-secondary">
                                                    Sem endereço, taxa de entrega ou forma de pagamento antecipada.
                                                </p>
                                            </div>
                                        ) : (
                                            <>
                                                {isNewDelivery && <CheckoutDeliveryFields delivery={panelDelivery} placeholderOnlyOptional
                                                    showCalculationWarning={panelAddress.delivery_fee_cents === null && !panelDelivery.loadingCepLookup && Boolean(panelAddress.rua && panelAddress.bairro && panelAddress.numero)} />}
                                                {!isCounterOrder && !isNewDelivery && <Input
                                                    value={customerAddress}
                                                    onChange={(e) => setCustomerAddress(e.target.value)}
                                                    aria-label="Endereço" placeholder="Endereço (opcional)"
                                                    className="w-full rounded-xl panel-radius-card border panel-control-border border-gray-200 panel-border-standard bg-white px-4 py-3 outline-none transition focus:border-brand focus:ring-2 focus:ring-brand/10"
                                                />}

                                                <div className={isCounterOrder ? "grid grid-cols-1" : "grid grid-cols-1 items-end gap-3 md:grid-cols-2"}>
                                                    <div className="relative w-full">
                                                        <Dropdown
                                                            label="Tipo de Pagamento" value={paymentMethod}
                                                            disabled={isOnlinePayment}
                                                            onChange={(e) =>
                                                                setPaymentMethod(e.target.value as PhysicalPaymentMethod)
                                                            }
                                                            className="w-full appearance-none rounded-xl panel-radius-card border panel-control-border border-gray-200 panel-border-standard bg-white px-4 py-3 pr-10 text-gray-700 outline-none transition hover:border-gray-300 focus:border-brand focus:ring-2 focus:ring-brand/10"
                                                        >
                                                            {isOnlinePayment && <option value={paymentMethod}>Pagamento online (mantido)</option>}
                                                            <option value="dinheiro">Dinheiro</option>
                                                            {paymentMethod === LEGACY_CARD_METHOD && <option value={LEGACY_CARD_METHOD}>Cartão</option>}
                                                            {CARD_AT_DELIVERY_METHODS.map(method => (
                                                                <option key={method} value={method}>
                                                                    {cardAtDeliveryLabel(method, isCounterOrder ? "balcao" : editingOrder ? originalDeliveryType : null)}
                                                                </option>
                                                            ))}
                                                            <option value="pix-entrega">Pix</option>
                                                        </Dropdown>
                                                    </div>

                                                    {!isCounterOrder && <Input
                                                        value={deliveryFeeInput}
                                                        onChange={(e) => setDeliveryFeeInput(e.target.value)}
                                                        aria-label="Taxa de entrega" placeholder="Taxa de entrega (opcional)"
                                                        inputMode="decimal"
                                                        className="w-full rounded-xl panel-radius-card border panel-control-border border-gray-200 panel-border-standard bg-white px-4 py-3 outline-none transition focus:border-brand focus:ring-2 focus:ring-brand/10"
                                                    />}
                                                </div>
                                            </>
                                        )}
                                    </div>
                                </CollapsibleContent>
                            </div>

                            <div className="mb-2 flex items-center justify-between gap-3">
                                <h3 className="font-semibold panel-weight-medium text-gray-900 panel-text-primary">Itens selecionados</h3>
                                <button
                                    type="button"
                                    onClick={() => setMobileView("menu")}
                                    className="cursor-pointer text-sm panel-type-sm font-medium text-brand panel-accent lg:hidden"
                                >
                                    + Adicionar itens
                                </button>
                            </div>

                            {selectedItems.length === 0 ? (
                                <button
                                    type="button"
                                    onClick={() => setMobileView("menu")}
                                    className="flex w-full cursor-pointer flex-col items-center justify-center rounded-2xl panel-radius-card border-2 border-dashed border-gray-200 panel-border-standard bg-white px-4 py-10 text-center transition hover:border-brand/40"
                                >
                                    <span className="mb-3 flex h-11 w-11 items-center justify-center rounded-full bg-brand/10 text-brand panel-accent">
                                        <PanelIcon icon={LucidePlus} />
                                    </span>
                                    <span className="text-sm panel-type-sm font-semibold panel-weight-medium text-gray-700">
                                        Adicione itens ao pedido
                                    </span>
                                    <span className="mt-1 text-xs panel-type-xs text-gray-500 panel-text-secondary lg:hidden">
                                        Toque para voltar ao cardápio
                                    </span>
                                </button>
                            ) : (
                                <div className="space-y-3 pb-3">
                                    {selectedItems.map((item) => {
                                        const subcategories = subcategoriesByItemId[item.base_item_id] || [];
                                        const isExpanded = !!expandedItems[item.id];
                                        const isLoadingSubcategories = !!loadingSubcategoriesByItemId[item.base_item_id];
                                        const missingRequired = isMissingRequiredForSelectedItem(item);
                                        const pricedItem = pricedSelectedItems.find(priced => priced.id === item.id);
                                        const displayedUnitCents = pricedItem ? promotionPrice(pricedItem, false) ?? item.unit_price_cents : item.unit_price_cents;
                                        const displayedTotalCents = pricedItem ? promotionPrice(pricedItem) ?? item.total_cents : item.total_cents;

                                        return (
                                            <div key={item.id} className="rounded-2xl panel-radius-card border panel-control-border border-gray-200 panel-border-standard bg-white p-4 shadow-sm panel-surface-shadow">
                                                <div className="flex items-start justify-between gap-3">
                                                    <div className="min-w-0">
                                                        <div className="font-semibold panel-weight-medium text-gray-900 panel-text-primary">{item.name}</div>

                                                        <div className="mt-1 text-sm panel-type-sm text-gray-500 panel-text-secondary">
                                                            {pricedItem?.promotion && <span className="mr-2 line-through text-gray-400">{formatPrice(item.unit_price_cents)}</span>}
                                                            {formatPrice(displayedUnitCents)} cada
                                                        </div>

                                                        {!isExpanded && item.selectedSubitems.length > 0 && (
                                                            <div className="mt-2 space-y-1 text-sm panel-type-sm text-gray-500 panel-text-secondary">
                                                                {item.selectedSubitems.map((sub) => (
                                                                    <div key={`${item.id}-${sub.subitemId}`}>
                                                                        + {sub.subitemName}
                                                                    </div>
                                                                ))}
                                                            </div>
                                                        )}

                                                        {!isExpanded && item.observation && (
                                                            <div className="mt-2 text-sm panel-type-sm text-gray-500 panel-text-secondary">
                                                                Obs: {item.observation}
                                                            </div>
                                                        )}

                                                        {!isExpanded && missingRequired && (
                                                            <div className="mt-2 text-xs panel-type-xs font-medium text-warning">
                                                                Faltam opções obrigatórias.
                                                            </div>
                                                        )}
                                                    </div>

                                                    {!item.pizza && (
                                                        <button
                                                            type="button"
                                                            onClick={() => void toggleExpanded(item.id, item.base_item_id)}
                                                            className="cursor-pointer whitespace-nowrap text-sm panel-type-sm font-medium text-brand panel-accent"
                                                        >
                                                            {isExpanded ? "Fechar" : "Opções"}
                                                        </button>
                                                    )}
                                                </div>

                                                <div className="mt-3 flex items-center justify-between gap-3 border-t border-gray-100 panel-border-standard pt-3">
                                                    <div className="flex items-center gap-2 rounded-xl panel-radius-card bg-gray-50 panel-bg-canvas p-1">
                                                        <button
                                                            type="button"
                                                            onClick={() =>
                                                                changeSelectedItemQty(
                                                                    item.id,
                                                                    item.qty === 1 ? 0 : item.qty - 1
                                                                )
                                                            }
                                                            className="flex h-8 w-8 cursor-pointer items-center justify-center rounded-lg panel-radius-card text-gray-600 panel-text-secondary transition hover:bg-white hover:shadow-sm"
                                                        >
                                                            <PanelIcon
                                                                icon={item.qty === 1 ? LucideTrash2 : LucideMinus}
                                                                className="text-sm panel-type-sm"
                                                            />
                                                        </button>

                                                        <span className="min-w-6 text-center text-sm panel-type-sm font-semibold panel-weight-medium">{item.qty}</span>

                                                        <button
                                                            type="button"
                                                            onClick={() => changeSelectedItemQty(item.id, item.qty + 1)}
                                                            className="flex h-8 w-8 cursor-pointer items-center justify-center rounded-lg panel-radius-card text-gray-600 panel-text-secondary transition hover:bg-white hover:shadow-sm"
                                                        >
                                                            <PanelIcon icon={LucidePlus} className="text-sm panel-type-sm" />
                                                        </button>
                                                    </div>

                                                    <div className="text-right font-bold panel-weight-medium text-gray-900 panel-text-primary">
                                                        {formatPrice(displayedTotalCents)}
                                                    </div>
                                                </div>

                                                {!item.pizza && isExpanded && (
                                                    <div className="mt-4 border-t border-gray-100 panel-border-standard pt-4">
                                                        {isLoadingSubcategories ? (
                                                            <div className="mb-4 text-sm panel-type-sm text-gray-500 panel-text-secondary">
                                                                Carregando complementos...
                                                            </div>
                                                        ) : (
                                                            <div className="space-y-4">
                                                                {subcategories.map((sc) => {
                                                                    const selectedSet = getSelectedSetForSubcategory(item, sc.id);
                                                                    const isSingle = sc.max_select === 1 || sc.max_select === 0;

                                                                    return (
                                                                        <div key={sc.id} className="overflow-hidden rounded-xl panel-radius-card border panel-control-border border-gray-100 panel-border-standard">
                                                                            <div className="flex justify-between gap-3 bg-gray-50 panel-bg-canvas px-4 py-3">
                                                                                <div>
                                                                                    <p className="font-semibold panel-weight-medium text-gray-700">
                                                                                        {sc.name}
                                                                                    </p>
                                                                                    <p className="text-[13px] text-gray-500 panel-text-secondary">
                                                                                        {sc.min_select > 1
                                                                                            ? sc.min_select === sc.max_select
                                                                                                ? `Escolha ${sc.min_select}`
                                                                                                : sc.max_select > 0
                                                                                                    ? `Escolha de ${sc.min_select} a ${sc.max_select}`
                                                                                                    : `Escolha ao menos ${sc.min_select}`
                                                                                            : sc.max_select > 0
                                                                                                ? `Escolha até ${sc.max_select}`
                                                                                                : "Escolha o quanto quiser"}
                                                                                    </p>
                                                                                </div>

                                                                                {sc.min_select > 0 && (
                                                                                    <span className="whitespace-nowrap rounded-full bg-white px-2 py-1 text-[11px] font-semibold panel-weight-medium text-gray-600 panel-text-secondary">
                                                                                        OBRIGATÓRIO
                                                                                    </span>
                                                                                )}
                                                                            </div>

                                                                            <div>
                                                                                {[...sc.subitems]
                                                                                    .sort((a, b) => (a.position ?? 0) - (b.position ?? 0))
                                                                                    .map((si) => {
                                                                                        const isSelected = selectedSet.has(si.id);

                                                                                        return (
                                                                                            <button
                                                                                                key={si.id}
                                                                                                type="button"
                                                                                                onClick={() =>
                                                                                                    toggleSubitemForSelectedItem(item.id, sc, si)
                                                                                                }
                                                                                                className="flex w-full cursor-pointer items-center justify-between border-t border-gray-100 panel-border-standard px-4 py-3 text-left first:border-t-0 hover:bg-gray-50"
                                                                                            >
                                                                                                <div className="pr-4">
                                                                                                    <p className="text-sm panel-type-sm font-medium text-gray-900 panel-text-primary">
                                                                                                        {si.name.replace(/\n/g, " ")}
                                                                                                    </p>

                                                                                                    {si.price_cents > 0 && (
                                                                                                        <p className="text-[13px] text-gray-500 panel-text-secondary">
                                                                                                            + {formatPrice(si.price_cents)}
                                                                                                        </p>
                                                                                                    )}
                                                                                                </div>

                                                                                                <div className="flex items-center">
                                                                                                    {isSingle ? (
                                                                                                        <span
                                                                                                            className={`flex h-7 w-7 items-center justify-center rounded-full border panel-control-border ${
                                                                                                                isSelected
                                                                                                                    ? "border-brand bg-brand panel-primary-action text-white"
                                                                                                                    : "border-gray-300 panel-border-standard bg-gray-100 panel-bg-soft text-gray-400"
                                                                                                            }`}
                                                                                                        >
                                                                                                            <PanelIcon icon={LucideCheck} className="text-xs panel-type-xs" />
                                                                                                        </span>
                                                                                                    ) : (
                                                                                                        <span
                                                                                                            className={`flex h-7 w-7 items-center justify-center rounded-full border panel-control-border ${
                                                                                                                isSelected
                                                                                                                    ? "border-brand bg-brand panel-primary-action text-white"
                                                                                                                    : "border-gray-300 panel-border-standard bg-gray-100 panel-bg-soft text-gray-400"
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
                                                                        </div>
                                                                    );
                                                                })}

                                                                <Textarea
                                                                    value={item.observation || ""}
                                                                    onChange={(e) =>
                                                                        changeSelectedItemObservation(item.id, e.target.value.slice(0, 140))
                                                                    }
                                                                    placeholder="Observação"
                                                                    className="w-full resize-none rounded-xl panel-radius-card border panel-control-border border-gray-200 panel-border-standard px-4 py-3 text-sm panel-type-sm outline-none transition focus:border-brand focus:ring-2 focus:ring-brand/10"
                                                                    rows={3}
                                                                />
                                                            </div>
                                                        )}
                                                    </div>
                                                )}
                                            </div>
                                        );
                                    })}
                                    {giftItems.map(item => (
                                        <div key={item.id} className="rounded-2xl panel-radius-card border panel-control-border border-gray-200 panel-border-standard bg-white p-4 shadow-sm panel-surface-shadow">
                                            <div className="flex items-center justify-between gap-3">
                                                <div className="min-w-0 font-semibold panel-weight-medium text-gray-900 panel-text-primary">{item.name} <span className="ml-1 text-xs panel-type-xs font-medium text-brand panel-accent">Brinde</span></div>
                                                <span className="shrink-0 text-sm panel-type-sm font-semibold panel-weight-medium text-brand panel-accent">{item.qty} × Grátis</span>
                                            </div>
                                        </div>
                                    ))}
                                </div>
                            )}
                        </div>

                        <div className="shrink-0 border-t border-gray-200 panel-border-standard bg-white px-4 py-4 md:px-6">
                            <PromotionSummary promotion={promotionResult?.promotion} />
                            {promotionLoadError && <p role="alert" className="mb-3 text-sm panel-type-sm text-red-600">Não foi possível carregar as promoções. <button onClick={() => setMenuVersion(v => v + 1)} className="underline">Tentar novamente</button></p>}
                            <div className="flex items-center gap-4">
                                <div className="min-w-0 flex-1">
                                    <div className="text-xs panel-type-xs font-medium text-gray-500 panel-text-secondary">Total do pedido</div>
                                    <div className="truncate text-xl panel-type-xl font-bold panel-weight-medium text-gray-900 panel-text-primary">
                                        {formatPrice(totalCents)}
                                    </div>
                                </div>

                                <Button
                                    onClick={() => void handleSubmit()}
                                    loading={isSubmitting}
                                    disabled={selectedItems.length === 0 || promotionLoadError || isLoadingMenu || isLoadingExisting || Boolean(editBlockReason)}
                                    className="min-w-36 bg-brand panel-primary-action text-white border-transparent hover:opacity-90 shadow-sm panel-surface-shadow"
                                >
                                    {editingOrder ? "Salvar alterações" : "Criar pedido"}
                                </Button>
                            </div>
                        </div>
                    </section>
                </div>
            </div>
                </ModalFlowStep>
            )}
            </div>
            {toast && (
                <Toast
                    message={toast.message}
                    type={toast.type}
                    onClose={() => setToast(null)}
                />
            )}
        </>);
    if (isOpen) closingContent.current = content;

    return (
        <HybridModal
            open={isOpen}
            keepMounted
            mobileBackdropDuration={250}
            onClose={handleModalClose}
            height={0.96}
            xPadding={false}
            contentClassName="!overflow-hidden !pb-0"
            className="md:!h-[88dvh] md:!max-h-[900px] md:!max-w-7xl md:!overflow-hidden"
        >
            {content}
        </HybridModal>
    );
}
