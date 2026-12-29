// app/[slug]/menu-client.tsx
"use client";

import { trackMetaFunnel } from "@/lib/analytics/metaBrowser";
import { metaCommerceData, type TrackMetaFunnelEvent } from "@/lib/analytics/metaEvents";

import { useState, useEffect, useMemo, useRef, useCallback, useLayoutEffect } from "react";
import { flushSync } from "react-dom";
import { getMenuBrandTokens } from "@/lib/menu/brandColor";
import Image from "next/image";
import { useRouter, usePathname } from "next/navigation";
import { Restaurant, Menu, Category, ItemsByCategory, Item, Subitem, Subcategory } from "@/lib/types/types";
import { useCheckoutStore } from "@/lib/stores/costumer/checkoutStore";
import { useCartStore } from "@/lib/stores/costumer/cartStore";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import { icons } from "@/lib/utils/fontawesome";
import { faChair, faChevronRight, faGift, faStar } from "@fortawesome/free-solid-svg-icons";
import RestaurantInfoSheet from "@/components/costumer/RestaurantInfoSheet";
import { supabase } from "@/lib/database/supabaseClient";
import Input from "@/components/ui/Input";
import Button from "@/components/ui/Button";
import { formatPrice, formatPriceNoRS, promotionPrice } from "@/lib/utils/formatPrice";
import ModalMobile from "@/components/ui/HybridModal";
import ItemModal from "./ItemModal";
import { MenuCardMedia, MenuVideoPreviews } from "./menuVideoPreviews";
import CartBar from "@/components/costumer/CartBar"
import CartModal from "./CartModal"
import Tabs from "@/components/ui/Tabs";
import { MenuDisplayPrice } from "./StartingPriceLabels";
import { ReorderContext } from "@/components/costumer/OrderHistory";
import { prepareReorder } from "@/lib/menu/reorder";
import Toast from "@/components/ui/Toast";
import HistoryModal from "@/components/costumer/HistoryModal";
import { useHistoryStore } from "@/lib/stores/costumer/historyStore";
import type { LoyaltyOffer } from "@/lib/types/types";
import type { QrTableMenuContext } from "@/lib/qr-table/types";
import PromotionBanner from "@/components/costumer/PromotionBanner";
import { evaluateAutomaticPromotions, parseAutomaticPromotions, promotionAvailable, promotionCartSubtotal } from "@/lib/promotions/automatic";
import { parseNeighborhoodDeliveryRules } from "@/lib/delivery/neighborhood";
import { getCheckoutFulfillment } from "@/lib/delivery/restaurantLocation";
import { formatVacationDate, isManualOpeningActive, isStoreManuallyClosed, isStoreOnVacation, parseVacationPeriod } from "@/lib/menu/storeHoursOverride";
import { isCategoryAvailable } from "@/lib/menu/categorySchedule";
import { applyMenuOrder, type MenuOrder } from "@/lib/menu/automaticOrder";
import { getNextStoreOpening, getOrderScheduleDate, hasOrderDateAfterVacation, hasOrderHours } from "@/lib/menu/orderAvailability";
import { createMenuSearch } from "@/lib/menu/search";
import { readServiceFeeSettings, serviceFeeBaseCents, serviceFeeCents, serviceFeeChannel, type ServiceFeeChannel } from "@/lib/menu/serviceFee";

import { createMenuRequestCache } from "@/lib/menu/requestCache";
import { useMenuBackNavigation } from "@/lib/menu/useMenuBackNavigation";
import { preloadMenuDetailImage, scheduleMenuDetailPreload } from "@/lib/menu/preloadMenuDetailImage";
import type { MenuBackLayer } from "@/lib/menu/navigationHistory";

const loadItemOptions = createMenuRequestCache(async (itemId: string): Promise<Subcategory[]> => {
    const response = await fetch(`/api/items/${itemId}/subcategories`);
    if (!response.ok) throw new Error("Não foi possível carregar os complementos. Tente novamente.");
    return response.json();
});

function formatStoreWhatsapp(value: unknown) {
    const rawDigits = String(value ?? "").replace(/\D/g, "");
    if (!rawDigits) return null;

    const localDigits =
        rawDigits.startsWith("55") && (rawDigits.length === 12 || rawDigits.length === 13)
            ? rawDigits.slice(2)
            : rawDigits;

    if (localDigits.length !== 10 && localDigits.length !== 11) return null;

    return {
        href: `https://wa.me/55${localDigits}`,
        formatted: localDigits.length === 11
            ? `(${localDigits.slice(0, 2)}) ${localDigits.slice(2, 7)}-${localDigits.slice(7)}`
            : `(${localDigits.slice(0, 2)}) ${localDigits.slice(2, 6)}-${localDigits.slice(6)}`,
    };
}


function formatStoreReopening(opening: Date, now: Date): string {
    const days = Math.round((Date.parse(getOrderScheduleDate(opening)) - Date.parse(getOrderScheduleDate(now))) / 86_400_000);
    const time = opening.toLocaleTimeString("pt-BR", { timeZone: "America/Sao_Paulo", hour: "2-digit", minute: "2-digit" });
    if (days === 0) return `Abre hoje às ${time}`;
    if (days === 1) return `Abre amanhã às ${time}`;
    if (days >= 7) return `Abre em ${formatVacationDate(getOrderScheduleDate(opening))} às ${time}`;
    const weekday = opening.toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo", weekday: "long" });
    const preposition = weekday === "sábado" || weekday === "domingo" ? "no" : "na";
    return `Abre ${preposition} ${weekday} às ${time}`;
}

function ProductPrice({ item }: { item: Item }) {
    const discounted = item.promotion && item.promotion.value > 0;
    return (
        <p className="mt-1 flex flex-wrap items-baseline gap-x-1 text-sm font-semibold tabular-nums 2xl:text-lg">
            <span className={discounted ? "text-[var(--im-menu-success-text,#15803d)]" : undefined}>
                <MenuDisplayPrice item={item} />
            </span>
            {discounted && (
                <del className="text-xs font-normal text-[var(--im-menu-muted,#6b7280)] 2xl:text-sm">
                    <MenuDisplayPrice item={item} original />
                </del>
            )}
        </p>
    );
}

export default function MenuClientPage({
                                           slug,
                                           restaurant,
                                           categories: sourceCategories,
                                           itemsByCategory: sourceItemsByCategory,
                                           initialMenuTime,
    menuOrder,
    visitToken,
    selectedCouponCode,
    openedProductId,
    tableOrder,
    deliveryCpfRequired = false,
    readOnly = false,
    example = false,
    darkTheme = false,
    brandColor = null,
    metaPixelId,
    metaCapiEnabled = false,
                                       }: {
    slug: string;
    restaurant: Restaurant;
    categories: Category[];
    itemsByCategory: ItemsByCategory;
    initialMenuTime?: string;
    menuOrder?: MenuOrder | null;
    visitToken?: string | null;
    openedProductId?: string | null;
    selectedCouponCode?: string | null;
    tableOrder?: QrTableMenuContext | null;
    deliveryCpfRequired?: boolean;
    readOnly?: boolean;
    example?: boolean;
    darkTheme?: boolean;
    brandColor?: string | null;
    metaPixelId?: string | null;
    metaCapiEnabled?: boolean;
}) {
    useEffect(() => {
        if (!darkTheme) return;
        document.body.dataset.imenuMenuTheme = "dark";
        return () => { delete document.body.dataset.imenuMenuTheme; };
    }, [darkTheme]);

    // Portal dialogs are mounted under body, outside the server-rendered menu wrapper.
    useEffect(() => {
        const style = document.body.style;
        const entries = Object.entries(getMenuBrandTokens(brandColor, darkTheme));
        const previous = entries.map(([key]) => [key, style.getPropertyValue(key), style.getPropertyPriority(key)]);
        entries.forEach(([key, value]) => style.setProperty(key, value));
        return () => previous.forEach(([key, value, priority]) => {
            if (value) style.setProperty(key, value, priority);
            else style.removeProperty(key);
        });
    }, [brandColor, darkTheme]);

    const router = useRouter();
    useEffect(() => {
        if (!visitToken) return;
        void fetch("/api/menu-order-visit", { method: "POST", body: visitToken, keepalive: true }).catch(() => {});
    }, [visitToken]);
    const [menuTime, setMenuTime] = useState(initialMenuTime ?? new Date().toISOString());
    const hasSchedules = useMemo(() => sourceCategories.some(category =>
        category.availability_schedule != null ||
        sourceItemsByCategory[category.id]?.some(item => item.availability_schedule != null),
    ), [sourceCategories, sourceItemsByCategory]);
    const scheduleTime = hasSchedules ? menuTime : null;
    const { categories, itemsByCategory } = useMemo(() => {
        const at = new Date(scheduleTime ?? initialMenuTime ?? Date.now());
        const visibleCategories: Category[] = [];
        const visibleItems: ItemsByCategory = {};

        for (const category of sourceCategories) {
            if (category.is_paused || !isCategoryAvailable(category.availability_schedule, at)) continue;
            const sourceItems = sourceItemsByCategory[category.id] ?? [];
            const items = hasSchedules
                ? sourceItems.filter(item => isCategoryAvailable(item.availability_schedule, at))
                : sourceItems;
            if (!items.length) continue;
            visibleCategories.push(category);
            visibleItems[category.id] = items;
        }

        return applyMenuOrder(visibleCategories, visibleItems, menuOrder);
    }, [sourceCategories, sourceItemsByCategory, scheduleTime, initialMenuTime, hasSchedules, menuOrder]);

    useEffect(() => {
        const refresh = () => setMenuTime(new Date().toISOString());
        const timer = window.setInterval(refresh, 60_000);
        window.addEventListener("focus", refresh);
        document.addEventListener("visibilitychange", refresh);
        return () => {
            window.clearInterval(timer);
            window.removeEventListener("focus", refresh);
            document.removeEventListener("visibilitychange", refresh);
        };
    }, []);

    useEffect(() => scheduleMenuDetailPreload(categories.flatMap(category =>
        itemsByCategory[category.id] ?? []).slice(0, 10).map(item => item.image_public_url)), [categories, itemsByCategory]);

    const [missingProduct, setMissingProduct] = useState(false);
    const [historyOpen, setHistoryOpen] = useState(false);
    const [historyView, setHistoryView] = useState<"orders" | "loyalty">("orders");
    const openHistory = (view: "orders" | "loyalty") => {
        setHistoryView(view);
        setHistoryOpen(true);
    };
    const [restaurantInfoOpen, setRestaurantInfoOpen] = useState(false);
    const [restaurantWhatsapp, setRestaurantWhatsapp] = useState<{
        href: string;
        formatted: string;
    } | null | undefined>(undefined);
    const coupon_code = useCheckoutStore((s) => s.coupon_code);
    const coupon_value = useCheckoutStore((s) => s.coupon_value);
    const coupon_type = useCheckoutStore((s) => s.coupon_type);
    const coupon_id = useCheckoutStore((s) => s.coupon_id);
    const coupon_discount_cents = useCheckoutStore((s) => s.coupon_discount_cents);
    const setField = useCheckoutStore((s) => s.setField);
    const cartBarRef = useRef<HTMLDivElement>(null);
    const [cartClosing, setCartClosing] = useState(false);
    const [cartOpen, setCartOpen] = useState(false);
    const [serviceSelection, setServiceSelection] = useState<{ channel: ServiceFeeChannel; percentage: number } | null>(null);
    const cartStep = useCheckoutStore(s => s.step);
    const setCartStep = useCallback<React.Dispatch<React.SetStateAction<"cart" | "info" | "checkout">>>((next) => {
        const checkout = useCheckoutStore.getState();
        checkout.setStep(typeof next === "function" ? next(checkout.step) : next);
    }, []);
    const closeCart = useCallback(() => {
        setCartOpen(false);
        setCartClosing(false);
        setCartStep("cart");
    }, [setCartStep]);
    useEffect(() => {
        if (!cartClosing) return;
        const timeout = window.setTimeout(closeCart, 300);
        return () => window.clearTimeout(timeout);
    }, [cartClosing, closeCart]);
    const [cartBackLayers, setCartBackLayers] = useState<MenuBackLayer[]>([]);
    const [flavorSearch, setFlavorSearch] = useState(false);
    const [nextOpening, setNextOpening] = useState<Date | null>(null);
    const [isOpenBySchedule, setIsOpenBySchedule] = useState(false);
    const [availabilityChecked, setAvailabilityChecked] = useState(false);
    const [openedItem, setOpenedItem] = useState<{
        item: Item;
        subcategories: Subcategory[];
        loading: boolean;
        error?: string;
    } | null>(null);
    const closeOpenedItem = useCallback(() => {
        setFlavorSearch(false);
        setOpenedItem(null);
    }, []);
    useEffect(() => {
        if (openedItem && !Object.values(itemsByCategory).some(items =>
            items.some(item => item.id === openedItem.item.id))) {
            closeOpenedItem();
        }
    }, [itemsByCategory, openedItem, closeOpenedItem]);
    const [restaurantCartWarningVisible, setRestaurantCartWarningVisible] = useState(false);
    const [orderId, setOrderId] = useState<string | null>(null);
    const [pendingPixPayment, setPendingPixPayment] = useState(false);
    const isTableOrder = Boolean(tableOrder);
    const [loyalty, setLoyalty] = useState<{ restaurantId: string; offer: LoyaltyOffer | null } | null>(null);
    const loyaltyForRestaurant = loyalty?.restaurantId === restaurant.id ? loyalty : null;
    const loyaltyOffer = loyaltyForRestaurant?.offer ?? null;
    const savedPhone = useCheckoutStore(state => state.celular);
    const hasSavedPhone = /^(?:55)?\d{10,11}$/.test(savedPhone.replace(/\D/g, ""));
    const loyaltyBalanceReady = useHistoryStore(state =>
        state.restaurantId === restaurant.id || (!state.loading && state.error !== null));
    const cartLoyaltyLoading = !isTableOrder && (!loyaltyForRestaurant
        || (Boolean(loyaltyOffer) && hasSavedPhone && !loyaltyBalanceReady));
    const showLoyaltyLookup = historyOpen || restaurantInfoOpen || (cartOpen && Boolean(loyaltyOffer));

    useEffect(() => {
        if (readOnly || isTableOrder) return;
        const controller = new AbortController();
        void fetch(`/api/loyalty/status?restaurant_id=${encodeURIComponent(restaurant.id)}`, { signal: controller.signal })
            .then(async response => response.ok ? await response.json() as LoyaltyOffer | null : null)
            .catch(() => null)
            .then(offer => {
                if (!controller.signal.aborted) setLoyalty({ restaurantId: restaurant.id, offer });
            });
        return () => {
            controller.abort();
            useHistoryStore.getState().reset();
        };
    }, [restaurant.id, readOnly, isTableOrder]);

    // Start a retry before the cart can paint with the previous lookup error.
    useLayoutEffect(() => {
        if (readOnly || isTableOrder || !showLoyaltyLookup || !hasSavedPhone) return;
        const history = useHistoryStore.getState();
        if (history.restaurantId === restaurant.id || history.loading) return;
        history.setPhone(savedPhone);
        void history.fetchHistory(restaurant.id);
    }, [showLoyaltyLookup, hasSavedPhone, savedPhone, restaurant.id, readOnly, isTableOrder]);
    const now = new Date(menuTime);
    const vacation = parseVacationPeriod(restaurant.vacation_period);
    const onVacation = isStoreOnVacation(vacation, now);
    const manuallyOpen = !onVacation && (isTableOrder || restaurant.preorder_only !== true) && isManualOpeningActive(restaurant.manual_open_until, now);
    const closedForToday = onVacation || (!manuallyOpen && isStoreManuallyClosed(restaurant.is_closed, now));
    const isRestaurantOpen = !onVacation && (manuallyOpen || isOpenBySchedule);

    useEffect(() => {
        const expiresIn = Date.parse(restaurant.manual_open_until ?? "") - Date.now();
        if (expiresIn <= 0 || !Number.isFinite(expiresIn)) return;
        const timer = window.setTimeout(() => setMenuTime(new Date().toISOString()), expiresIn);
        return () => window.clearTimeout(timer);
    }, [restaurant.manual_open_until]);
    const [searchText, setSearchText] = useState("");
    const desktopSearchInput = useRef<HTMLInputElement>(null);
    const mobileSearchInput = useRef<HTMLInputElement>(null);
    const mobileSearchHeader = useRef<HTMLDivElement>(null);
    const [mobileDraft, setMobileDraft] = useState<string | null>(null);
    const [showMobileSearch, setShowMobileSearch] = useState(false);
    const [mobileSearchFocused, setMobileSearchFocused] = useState(false);
    const [activeTab, setActiveTab] = useState(categories[0]?.name ?? "");
    const [manualScrollLock, setManualScrollLock] = useState(false);
    const query = searchText.trim();
    const mobileSearchVisible = showMobileSearch || mobileSearchFocused || Boolean(mobileDraft?.trim() || query);
    useEffect(() => {
        if (mobileDraft === null) return;
        const timer = window.setTimeout(() => setSearchText(mobileDraft), 200);
        return () => window.clearTimeout(timer);
    }, [mobileDraft]);
    const [couponUsed, setCouponUsed] = useState("");
    const menuCards = useRef<HTMLDivElement>(null);
    useEffect(() => {
        if (readOnly || isTableOrder || restaurant.delivery_disabled !== true) return;
        useCheckoutStore.setState({ is_pickup: true, delivery_fee_cents: "0", delivery_time_minutes: null } as any);
    }, [readOnly, isTableOrder, restaurant.delivery_disabled]);
    const [selectedTableId, setSelectedTableId] = useState(
        tableOrder?.tableId || ""
    );
    const promotionCart = useCartStore(s => s.items);
    const promotionScheduledFor = useCheckoutStore(s => s.scheduled_for);
    const promotionDeliveryFee = useCheckoutStore(s => s.delivery_fee_cents);
    const pickupSelected = useCheckoutStore(s => Boolean((s as any).is_pickup));
    const {isPickup: promotionIsPickup} = getCheckoutFulfillment(restaurant, isTableOrder, pickupSelected);
    const [promotionNow, setPromotionNow] = useState<Date | null>(null);
    const automaticPromotions = parseAutomaticPromotions(restaurant.automatic_promotions);
    const promotionProducts = Object.values(itemsByCategory).flat();
    useEffect(() => {
        if (!restaurant.automatic_promotions?.length) return;
        const update = () => setPromotionNow(new Date());
        update();
        const timer = window.setInterval(update, 60_000);
        window.addEventListener("focus", update);
        return () => { window.clearInterval(timer); window.removeEventListener("focus", update); };
    }, [restaurant.automatic_promotions]);
    const promotionDate = !isTableOrder && promotionScheduledFor ? new Date(promotionScheduledFor) : promotionNow;
    const promotionResult = automaticPromotions.length && promotionDate ? evaluateAutomaticPromotions(automaticPromotions, {
        items: promotionCart, products: promotionProducts,
        subtotal_cents: promotionCartSubtotal(promotionCart),
        delivery_cents: promotionIsPickup ? 0 : Number(promotionDeliveryFee) || 0,
        coupon_discount_cents: promotionIsPickup && coupon_type === "delivery" ? 0 : Number(coupon_discount_cents) || 0,
        coupon_type,
        pickup: promotionIsPickup,
        channel: isTableOrder ? "mesa" : "delivery", at: promotionDate,
    }) : undefined;
    const serviceChannel = serviceFeeChannel(isTableOrder, promotionIsPickup);
    const serviceSettings = readServiceFeeSettings(restaurant.service_fee_settings);
    const serviceOptions = serviceSettings.channels.includes(serviceChannel) ? serviceSettings.percentages : [];
    const serviceFeeRequired = serviceSettings.required && serviceOptions.length > 0;
    const requestedServicePercentage = serviceSelection?.channel === serviceChannel ? serviceSelection.percentage : undefined;
    const allowedServicePercentage = requestedServicePercentage !== undefined && (
        serviceOptions.includes(requestedServicePercentage) || (requestedServicePercentage === 0 && !serviceFeeRequired)
    );
    const servicePercentage = serviceOptions.length === 0 ? 0
        : allowedServicePercentage ? requestedServicePercentage : serviceSettings.defaultPercentage;
    const deliveryCents = isTableOrder || promotionIsPickup ? 0 : Number(promotionDeliveryFee) || 0;
    const serviceCoupon = isTableOrder || (promotionIsPickup && coupon_type === "delivery") ? 0 : Number(coupon_discount_cents) || 0;
    const serviceBase = serviceFeeBaseCents(
        promotionResult?.total_cents ?? promotionCartSubtotal(promotionCart) + deliveryCents - serviceCoupon,
        deliveryCents,
        promotionResult ? promotionResult.delivery_discount_cents ?? 0 : coupon_type === "delivery" ? serviceCoupon : 0,
    );
    const serviceAmount = serviceFeeCents(serviceBase, servicePercentage);
    const visiblePromotions = promotionNow ? automaticPromotions.filter(p => p.show_on_menu &&
        promotionAvailable(p, isTableOrder ? "mesa" : "delivery", promotionNow) &&
        [...p.rules, ...p.benefits].every(r =>
            r.type === "product" ? promotionProducts.some(item => item.id === r.item_id && item.is_available)
            : r.type === "category" ? promotionProducts.some(item => item.category_id === r.category_id && item.is_available)
            : true)) : [];
    const selectedTable = tableOrder?.tables.find(
        (table) => table.id === selectedTableId
    );

    useEffect(() => {
        if (example || (!restaurantInfoOpen && !historyOpen) || isTableOrder || restaurantWhatsapp !== undefined) return;

        let active = true;
        void fetch(`/api/restaurants/${restaurant.id}`)
            .then(async (response) => response.ok ? response.json() : null)
            .then((data) => {
                if (!active) return;
                setRestaurantWhatsapp(formatStoreWhatsapp(data?.store_whatsapp));
            })
            .catch(() => {
                if (active) setRestaurantWhatsapp(null);
            });

        return () => {
            active = false;
        };
    }, [example, restaurantInfoOpen, historyOpen, isTableOrder, restaurant.id, restaurantWhatsapp]);

    useEffect(() => {
        if (!tableOrder) return;

        const checkout = useCheckoutStore.getState();
        checkout.setField("coupon_id", null);
        checkout.setField("coupon_code", null);
        checkout.setField("coupon_type", null);
        checkout.setField("coupon_value", null);
        checkout.setField("coupon_max_value", null);
        checkout.setField("coupon_min_order", null);
        checkout.setField("coupon_discount_cents", null);
        useCheckoutStore.setState({
            is_pickup: false,
            scheduled_for: null,
        } as any);
    }, [tableOrder]);

    const trackMeta = useMemo<TrackMetaFunnelEvent | undefined>(() => metaPixelId
        ? (...event) => trackMetaFunnel(metaPixelId, slug, metaCapiEnabled, ...event)
        : undefined, [metaPixelId, slug, metaCapiEnabled]);

    useEffect(() => {
        if (readOnly || !selectedCouponCode) return;
        if (coupon_code === selectedCouponCode) return;
        setField("coupon_code", selectedCouponCode);
    }, [selectedCouponCode, readOnly]);

    useEffect(() => {
        if (readOnly) return;
        if(coupon_code === couponUsed) return
        if (!useCheckoutStore.getState().coupon_code || !restaurant?.id) {
            const store = useCheckoutStore.getState();
            store.setField("coupon_id", null);
            store.setField("coupon_code", null);
            store.setField("coupon_type", null);
            store.setField("coupon_value", null);
            store.setField("coupon_max_value", null);
            store.setField("coupon_min_order", null);
            store.setField("coupon_discount_cents", null);
            return;
        }

        const fetchCouponOnce = async () => {
            const { data, error } = await supabase
                .from("coupons")
                .select(`
                id,
                code,
                discount_type,
                discount_value,
                max_discount_value,
                min_order_value,
                one_coupon_per_user
            `)
                .eq("code", useCheckoutStore.getState().coupon_code)
                .eq("restaurant_id", restaurant.id)
                .eq("active", true)
                .single();

            if (error || !data) {
                const store = useCheckoutStore.getState();
                store.setField("coupon_id", null);
                store.setField("coupon_code", null);
                store.setField("coupon_type", null);
                store.setField("coupon_value", null);
                store.setField("coupon_max_value", null);
                store.setField("coupon_min_order", null);
                store.setField("coupon_discount_cents", null);
                return;
            }

            const store = useCheckoutStore.getState();
            store.setField("coupon_id", data.id);
            store.setField("coupon_code", data.code);
            store.setField("coupon_type", data.discount_type);
            store.setField("coupon_value", data.discount_value);
            store.setField("coupon_max_value", data.max_discount_value);
            store.setField("coupon_min_order", data.min_order_value);
            store.setField("coupon_one_coupon_per_user", data.one_coupon_per_user)
        };


        fetchCouponOnce();
    }, [coupon_code, restaurant?.id, readOnly]);

    useEffect(() => {
        if (readOnly) return;
        const cart = useCartStore.getState();
        const checkout = useCheckoutStore.getState();

        try {
            if (checkout.coupon_id && checkout.coupon_code && checkout.coupon_one_coupon_per_user === true) {
                const raw = localStorage.getItem(`coupon_used_${checkout.restaurantId}`);
                if (raw) {
                    const stored = JSON.parse(raw);

                    const isSameCoupon =
                        stored.coupon_id === checkout.coupon_id &&
                        stored.coupon_code === checkout.coupon_code;


                    if (isSameCoupon) {
                        setCouponUsed(checkout.coupon_code)
                        checkout.setField("coupon_discount_cents", null);
                        checkout.setField("coupon_id", null);
                        checkout.setField("coupon_type", null);
                        checkout.setField("coupon_code", null);
                        return;
                    }
                }
            }
        } catch (err) {
            console.error("[COUPON] Failed to read stored coupon usage", err);
        }

        if (!checkout.coupon_id || !checkout.coupon_type) {
            checkout.setField("coupon_discount_cents", null);
            return;
        }

        const cartSubtotal = cart.items.reduce(
            (sum, i) => sum + (promotionPrice(i) || i.total_cents),
            0
        );

        const deliveryFee =
            typeof checkout.delivery_fee_cents === "number" || "string"
                ? Number(checkout.delivery_fee_cents)
                : 0;

        if (
            checkout.coupon_min_order &&
            cartSubtotal < checkout.coupon_min_order
        ) {
            checkout.setField("coupon_discount_cents", null);
            return;
        }

        let discountCents = 0;

        if (checkout.coupon_type === "percent") {
            discountCents = Math.floor(
                cartSubtotal * checkout.coupon_value!
            );
        }

        if (checkout.coupon_type === "fixed") {
            discountCents = checkout.coupon_value!;
        }

        if (checkout.coupon_type === "delivery") {
            discountCents = deliveryFee;
        }

        if (
            checkout.coupon_max_value &&
            discountCents > checkout.coupon_max_value
        ) {
            discountCents = checkout.coupon_max_value;
        }

        discountCents = Math.min(
            discountCents,
            cartSubtotal + deliveryFee
        );

        checkout.setField("coupon_discount_cents", discountCents);
    }, [
        readOnly,
        useCartStore((s) => s.items),
        useCheckoutStore((s) => s.delivery_fee_cents),
        useCheckoutStore((s) => s.coupon_type),
        useCheckoutStore((s) => s.coupon_value),
        useCheckoutStore((s) => s.coupon_max_value),
        useCheckoutStore((s) => s.coupon_min_order),
        useCheckoutStore((s) => s.coupon_id),
        useCheckoutStore((s) => s.coupon_code),
    ]);



    useEffect(() => {
        if (example) return;
        const btn = document.querySelector(
            `button[data-tab="${CSS.escape(activeTab)}"]`
        );
        if (btn) {
            btn.scrollIntoView({ behavior: "smooth", inline: "center" });
        }
    }, [activeTab, example]);

    useEffect(() => {
        if (openedProductId) {
            const allItems = Object.values(itemsByCategory).flat();
            const item = allItems.find(i => i.id === openedProductId);
            if (item) {
                handleItemClick(item);
            } else {
                setMissingProduct(true);
            }
        }
    }, []);


    const handleItemClick = useCallback(async (item: Item, retry = false) => {
        if (!item.id) return;

        if (!retry) {
            setFlavorSearch(false);
            trackMeta?.("ViewContent", metaCommerceData([{ id: item.id, quantity: 1 }], item.price_cents));
        }

        setOpenedItem({
            item,
            subcategories: [],
            loading: true,
        });

        try {
            const normalized = await loadItemOptions(item.id);

            setOpenedItem(current => current?.item.id === item.id ? {
                item, subcategories: normalized, loading: false,
            } : current);
        } catch {
            setOpenedItem(current => current?.item.id === item.id ? {
                item, subcategories: [], loading: false, error: "Não foi possível carregar os complementos. Tente novamente.",
            } : current);
        }
    }, [trackMeta]);

    const handleTabChange = (tab: string) => {
        setManualScrollLock(true);
        setActiveTab(tab);

        if (!example) {
            setTimeout(() => {
                const btn = document.querySelector(
                    `button[data-tab="${CSS.escape(tab)}"]`
                );
                if (btn) btn.scrollIntoView({ behavior: "smooth", inline: "center" });
            }, 0);
        }

        const cat = categories.find(c => c.name === tab);
        if (!cat) return;
        const el = document.getElementById(`cat-${cat.id}`);
        if (el) {
            const yOffset = -250;
            const y = el.getBoundingClientRect().top + window.pageYOffset + yOffset;
            window.scrollTo({ top: y, behavior: "smooth" });
        }


        setTimeout(() => setManualScrollLock(false), 600);
    };


    const searchMenu = useMemo(() => createMenuSearch(categories.map(category => ({
        category, items: itemsByCategory[category.id] ?? [],
    }))), [categories, itemsByCategory]);
    const matchingGroups = useMemo(() => searchMenu(query), [searchMenu, query]);
    useEffect(() => {
        if (!matchingGroups.some(({ category }) => category.name === activeTab)) {
            setActiveTab(matchingGroups[0]?.category.name ?? "");
        }
    }, [matchingGroups, activeTab]);
    const filteredItemsByCat = useMemo(() => Object.fromEntries(
        matchingGroups.map(({ category, items }) => [category.id, items]),
    ), [matchingGroups]);
    const scrollToMenuStart = useCallback(() => {
        const menu = menuCards.current;
        const header = mobileSearchHeader.current;
        if (!menu || !header?.offsetHeight) return;

        const top = Math.max(0, window.scrollY + menu.getBoundingClientRect().top - header.offsetHeight - 16);
        if (Math.abs(window.scrollY - top) < 2) return;
        window.scrollTo({
            top,
            behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth",
        });
    }, []);

    const mobileQuery = mobileDraft === null ? "" : query;
    const firstCategory = matchingGroups[0]?.category.name ?? "";
    useEffect(() => {
        if (!mobileQuery) return;
        setActiveTab(firstCategory);
        scrollToMenuStart();
    }, [mobileQuery, firstCategory, scrollToMenuStart]);
    const taxText = () => {
        if (!deliveryTax) return null;

        if(deliveryTax.lowest === deliveryTax.highest){
            return `R$ ${formatPriceNoRS(deliveryTax.lowest)}`
        }
        return `R$ ${formatPriceNoRS(deliveryTax.lowest)}-${formatPriceNoRS(deliveryTax.highest )}`
    }

    useEffect(() => {
        const hScroll = document.querySelector('.scroll-wrapper');
        if (!hScroll) return;

        if (hScroll.scrollWidth > hScroll.clientWidth) {
            hScroll.classList.add('visible');
        }
    }, []);

    const deliveryRules = restaurant.delivery_fee_mode === "neighborhood"
        ? parseNeighborhoodDeliveryRules(restaurant.delivery_neighborhood_fee_json)
        : Array.isArray(restaurant.delivery_fee_json)
            ? restaurant.delivery_fee_json
            : [];

    const deliveryTax = (() => {
        const fees = deliveryRules
            .map((i: { fee_cents: number }) => Number(i.fee_cents))
            .filter(Number.isFinite);

        if (fees.length === 0) return null;

        const lowest = Math.min(...fees);
        const highest = Math.max(...fees);

        return { lowest, highest };
    })();

    const deliveryTime = (() => {
        const times = deliveryRules
            .map((i: { time_minutes: number }) => Number(i.time_minutes))
            .filter(Number.isFinite);

        if (times.length === 0) return null;

        const lowest = Math.min(...times);
        let highest = Math.max(...times);

        if(highest-lowest >= 20){
            highest = lowest+20
        }

        return { lowest, highest };
    })();

    const deliveryText = (()=>{

        if (!deliveryTime) return null;

        if(deliveryTime.lowest === deliveryTime.highest){
            return `${deliveryTime.lowest} min`
        }
        return `${deliveryTime.lowest}-${deliveryTime.highest} min`
    })


    const pickupStreet = [restaurant.address?.street, restaurant.address?.number].filter(Boolean).join(", ");

    const checkRestaurantAvailability = () => {
        setIsOpenBySchedule(false);

        if (!restaurant.availability_json) {
            setNextOpening(null);
            return;
        }


        const availability = restaurant.availability_json;
        const today = new Date().getDay();
        const slots = availability[today] ?? [];

        const now = new Date();

        if (!Array.isArray(slots) || slots.length === 0) {

            if (restaurant.allow_future_order_scheduling === true) {
                for (let i = 1; i <= 7; i++) {
                    const nextDay = (today + i) % 7;
                    const nextSlots = availability[nextDay];

                    if (Array.isArray(nextSlots) && nextSlots.length > 0) {
                        const [openH, openM] = nextSlots[0].open.split(":").map(Number);
                        const next = new Date();
                        next.setDate(now.getDate() + i);
                        next.setHours(openH, openM, 0, 0);
                        setNextOpening(next);
                        return;
                    }
                }
            }

            setNextOpening(null);
            return;
        }


        for (let slot of slots) {
            const [openH, openM] = slot.open.split(":").map(Number);
            const [closeH, closeM] = slot.close.split(":").map(Number);

            const openDate = new Date();
            openDate.setHours(openH, openM, 0, 0);

            const closeDate = new Date();
            closeDate.setHours(closeH, closeM, 0, 0);

            if (now >= openDate && now <= closeDate) {

                setIsOpenBySchedule(true);
                setNextOpening(null);
                return;
            }

            if (now < openDate) {
                setNextOpening(openDate);
                return;
            }
        }

        if (restaurant.allow_future_order_scheduling !== true) {
            setNextOpening(null);
            return;
        }

        for (let i = 1; i <= 7; i++) {
            const nextDay = (today + i) % 7;
            const nextSlots = availability[nextDay];

            if (Array.isArray(nextSlots) && nextSlots.length > 0) {
                const [openH, openM] = nextSlots[0].open.split(":").map(Number);
                const next = new Date();
                next.setDate(now.getDate() + i);
                next.setHours(openH, openM, 0, 0);
                setNextOpening(next);
                return;
            }
        }

        setNextOpening(null);
    };

    const couponLabel = () => {
        if (!coupon_code || !coupon_type ) return null;

        if (coupon_type === "delivery") {
            return `ENTREGA GRÁTIS`;
        }

        if (coupon_value === null) return null;

        if (coupon_type === "percent") {
            return `${coupon_value*100}% OFF`;
        }

        if (coupon_type === "fixed") {
            return `R$ ${formatPriceNoRS(coupon_value!)} OFF`;
        }



        return null;
    };

    useEffect(() => {
        const onScroll = () => {
            const threshold = window.innerHeight * 0.30;
            setShowMobileSearch(current => {
                const next = window.scrollY > threshold;
                return current === next ? current : next;
            });
        };
        window.addEventListener("scroll", onScroll, { passive: true });
        return () => window.removeEventListener("scroll", onScroll);
    }, []);

    useEffect(() => {
        checkRestaurantAvailability();
        setAvailabilityChecked(true);
    }, [restaurant, menuTime]);

    useEffect(() => {
        if (!readOnly && restaurant?.id) {
            useCheckoutStore.getState().setRestaurantId(restaurant.id);
        }
    }, [readOnly, restaurant?.id]);


    const pathname = usePathname();

    useEffect(() => {
        setRestaurantCartWarningVisible(false);
        setOrderId(null);
        setPendingPixPayment(false);
        if (readOnly || typeof document === "undefined") return;

        const prefix = `order_page_entered_id_${restaurant.id}=`;
        const id = document.cookie
            .split("; ")
            .find((row) => row.startsWith(prefix))
            ?.slice(prefix.length);
        if (!id || id === "undefined" || id === "null") return;

        const controller = new AbortController();
        const showReminder = (pendingPix: boolean) => {
            if (controller.signal.aborted) return;
            setOrderId(id);
            setPendingPixPayment(pendingPix);
            setRestaurantCartWarningVisible(true);
        };

        void fetch(`/api/orders/${encodeURIComponent(id)}/status`, {
            cache: "no-store",
            signal: controller.signal,
        }).then(async response => {
            if (response.status === 404) return;
            if (!response.ok) {
                showReminder(false);
                return;
            }
            const order = await response.json();
            if (order.restaurant_id !== restaurant.id) return;
            showReminder(order.payment_method === "pix" &&
                order.status === "pending_online_payment" &&
                order.online_payment_confirmed !== true);
        }).catch(() => showReminder(false));

        return () => controller.abort();
    }, [readOnly, restaurant.id]);

    useEffect(() => {
        const observer = new IntersectionObserver(
            (entries) => {
                if (manualScrollLock) return;
                entries.forEach((e) => {
                    if (e.isIntersecting) {
                        const id = e.target.getAttribute("data-cat")!;
                        const cat = categories.find((c) => c.id.toString() === id);
                        if (cat) setActiveTab(current => current === cat.name ? current : cat.name);
                    }
                });
            },
            {
                root: null,
                rootMargin: "-20% 0px -70% 0px"
            }
        );

        matchingGroups.forEach(({ category: cat }) => {
            const el = document.getElementById(`cat-${cat.id}`);
            if (el) {
                el.setAttribute("data-cat", cat.id.toString());
                observer.observe(el);
            }
        });

        return () => observer.disconnect();
    }, [categories, matchingGroups, manualScrollLock]);

    const canScheduleToday = (() => {
        if (!nextOpening || closedForToday || manuallyOpen) return false;
        const now = new Date();
        return nextOpening.getTime() > now.getTime() &&
            nextOpening.getFullYear() === now.getFullYear() &&
            nextOpening.getMonth() === now.getMonth() &&
            nextOpening.getDate() === now.getDate();
    })();

    const nextStoreOpening = getNextStoreOpening(restaurant, now);
    const vacationReturn = onVacation && restaurant.preorder_only
        ? getNextStoreOpening({ ...restaurant, availability_json: restaurant.preorder_availability_json }, now)
        : nextStoreOpening;
    const warningOpening = closedForToday ? nextStoreOpening : nextOpening ?? nextStoreOpening;
    const hasOpeningHours = hasOrderHours(restaurant.availability_json);
    const canScheduleFuture = vacation && vacation.endDate >= getOrderScheduleDate(now)
        ? (restaurant.preorder_only === true || restaurant.allow_future_order_scheduling === true) && hasOrderDateAfterVacation(
            restaurant.preorder_only ? restaurant.preorder_availability_json : restaurant.availability_json,
            now, vacation, restaurant.preorder_only ? Math.max(0, Math.min(59, Number(restaurant.preorder_min_days) || 0)) : closedForToday ? 1 : 0,
        )
        : restaurant.preorder_only === true
        ? hasOrderHours(restaurant.preorder_availability_json)
        : restaurant.allow_future_order_scheduling === true && (warningOpening !== null || isRestaurantOpen);
    const requiresSchedule = !isTableOrder && (
        restaurant.preorder_only === true || !isRestaurantOpen || closedForToday
    );
    const canOrderFromMenu = isTableOrder
        ? !closedForToday && isRestaurantOpen
        : canScheduleFuture ||
            (restaurant.preorder_only !== true && !closedForToday && (isRestaurantOpen || canScheduleToday));

    const activeReorder = useRef<AbortController | null>(null);
    const [reorderNotice, setReorderNotice] = useState<string | null>(null);
    const clearReorderNotice = useCallback(() => setReorderNotice(null), []);
    useEffect(() => () => {
        activeReorder.current?.abort();
        activeReorder.current = null;
    }, [restaurant.id, canOrderFromMenu]);

    async function repeatOrder(orderId: string) {
        if (activeReorder.current) return;
        const request = new AbortController();
        activeReorder.current = request;
        setHistoryOpen(false);
        setRestaurantInfoOpen(false);
        clearReorderNotice();

        try {
            const { items, skipped } = await prepareReorder(
                restaurant.id, useHistoryStore.getState().customer_phone, orderId,
                promotionProducts, restaurant.pizza_settings, loadItemOptions, request.signal,
            );
            if (request.signal.aborted) return;

            const cart = useCartStore.getState();
            items.forEach(item => cart.addItem(item));
            if (!items.length) {
                setReorderNotice("Nenhum item deste pedido está disponível no momento.");
            } else if (skipped.length) {
                setReorderNotice(skipped.length === 1
                    ? "Item indisponível: " + skipped[0]
                    : skipped.length + " itens indisponíveis ficaram fora da sacola.");
            }
        } catch {
            if (!request.signal.aborted) setReorderNotice("Não foi possível repetir o pedido. Tente novamente.");
        } finally {
            if (activeReorder.current === request) activeReorder.current = null;
        }
    }

    const showClosedStatus = !readOnly && availabilityChecked && (onVacation || (restaurant.preorder_only !== true && (!isRestaurantOpen || closedForToday)));
    const closedThroughToday = closedForToday && (!nextStoreOpening || getOrderScheduleDate(nextStoreOpening) !== getOrderScheduleDate(now));
    const schedulingMessage = isTableOrder ? null : onVacation
        ? (canScheduleFuture ? "Agende seu pedido para quando voltarmos." : null)
        : canScheduleToday
        ? (canScheduleFuture ? "Agende seu pedido para hoje ou outro dia." : "Agende seu pedido para hoje.")
        : canScheduleFuture ? "Agende seu pedido para outro dia." : null;

    const catalog = useMemo(() => matchingGroups.filter(({ items }) => items.length > 0).map(({ category: cat, items }, index) => (
            <div key={cat.id}>
            {cat.position === 1
                ?
                <div key={cat.id}>

                    <h2 className={`text-xl 2xl:text-2xl font-semibold mb-4 break-words ${index === 0 ? "md:pr-104 2xl:pr-120 md:min-h-11 md:pt-2" : ""}`}>
                        <div id={`cat-${cat.id}`} />
                        {cat.name}
                    </h2>
                    <div data-menu-featured-grid className="grid grid-cols-3 md:grid-cols-4 gap-x-3 gap-y-6 md:gap-6 w-full">
                        {items.map((item) => (
                            <button
                                key={item.id}
                                onPointerEnter={event => { if (event.pointerType === "mouse") void preloadMenuDetailImage(item.image_public_url); }}
                                onPointerDown={() => void preloadMenuDetailImage(item.image_public_url)}
                                onClick={() => handleItemClick(item)}
                                className="flex min-w-0 flex-col items-stretch text-left cursor-pointer"
                            >
                                <MenuCardMedia item={item} className="w-full aspect-square rounded-2xl overflow-hidden bg-[var(--im-menu-raised,#e5e7eb)] shadow-sm" />

                                <p className="mt-2 line-clamp-2 text-sm font-medium leading-snug break-words 2xl:text-lg">
                                    {item.name}
                                </p>
                                <ProductPrice item={item} />
                            </button>
                        ))}
                    </div>
                </div>
                :
                <div key={cat.id}>

                    <h2 className={`text-xl 2xl:text-2xl font-semibold mb-4 break-words ${index === 0 ? "md:pr-104 2xl:pr-120 md:min-h-11 md:pt-2" : ""}`}>
                        <div id={`cat-${cat.id}`} />
                        {cat.name}
                    </h2>

                    <div className="space-y-6 md:space-y-0 w-full md:grid md:grid-cols-2 md:gap-x-8 md:gap-y-6">
                        {items.map((item) => (
                            <button
                                key={item.id}
                                onPointerEnter={event => { if (event.pointerType === "mouse") void preloadMenuDetailImage(item.image_public_url); }}
                                onPointerDown={() => void preloadMenuDetailImage(item.image_public_url)}
                                onClick={() => handleItemClick(item)}
                                className="cursor-pointer w-full flex justify-between items-start text-left border-b-1 pb-4 border-[var(--im-menu-border,#e5e7eb)]"
                            >
                                <div className="flex flex-col pr-4 flex-1 items-start justify-start max-w-[70%] ">
                                    <p className="text-sm 2xl:text-lg font-medium leading-snug break-words">
                                        {item.name}
                                    </p>

                                    <p className="text-sm 2xl:text-lg text-[var(--im-menu-muted,#4b5563)] line-clamp-2 mt-1 leading-tight">
                                        {(item.description ?? "").slice(0, 60)}{item.description && item.description.length > 60 ? "…" : ""}
                                    </p>

                                    <ProductPrice item={item} />
                                </div>

                                <MenuCardMedia item={item} className="w-[22vw] h-[22vw] md:size-24 lg:size-28 rounded-2xl overflow-hidden bg-[var(--im-menu-raised,#e5e7eb)] shadow-sm flex-shrink-0" />
                            </button>
                        ))}
                    </div>
                </div>
            }
            </div>
    )), [matchingGroups, handleItemClick]);

    const backLayers: MenuBackLayer[] = [];
    if (openedItem) {
        backLayers.push({ close: closeOpenedItem });
        if (flavorSearch) backLayers.push({ close: () => setFlavorSearch(false) });
    }
    if (!readOnly && canOrderFromMenu && cartOpen) {
        backLayers.push({ close: closeCart });
        if (cartStep !== "cart") backLayers.push({ close: () => setCartStep("cart") });
        if (cartStep === "checkout") backLayers.push({ close: () => setCartStep("info") });
    }
    if (!readOnly && canOrderFromMenu) backLayers.push(...cartBackLayers);
    if (!readOnly && !isTableOrder && historyOpen) backLayers.push({ close: () => setHistoryOpen(false) });
    if (restaurantInfoOpen) backLayers.push({ close: () => setRestaurantInfoOpen(false) });
    if (!readOnly && restaurantCartWarningVisible) backLayers.push({ close: () => setRestaurantCartWarningVisible(false) });
    useMenuBackNavigation(pathname, backLayers);

    const defaultBanner = restaurant.banner_url === "/placeholders/banner.webp";

    return (
        <div className="imenu-menu-canvas min-h-screen bg-[var(--im-menu-bg,#fff)] text-[var(--im-menu-text,#111827)] pb-10">
            <div className="relative w-full h-[21vh] overflow-hidden">
                {restaurant.banner_url && (
                    <>
                        <Image
                            src={restaurant.banner_url}
                            alt="Banner"
                            fill
                            sizes="100vw"
                            preload
                            className={defaultBanner ? "object-cover [.imenu-menu-theme-dark_&]:invert" : "object-cover"}
                        />
                        <div className="absolute inset-0 bg-gradient-to-t from-black/40 via-black/0 to-transparent pointer-events-none" />
                    </>
                )}
            </div>

            <div className="relative -mt-8 md:[--menu-logo-size:5.75rem] 2xl:[--menu-logo-size:7.5rem]">
                {restaurant.logo_url && (
                    <div className="absolute left-1/2 -translate-x-1/2 -top-10 md:-top-8 z-20">
                        <Image
                            src={restaurant.logo_url}
                            width={120}
                            height={120}
                            className="h-[78px] w-[78px] md:size-(--menu-logo-size) rounded-full border-1 border-[var(--im-menu-border,#e5e7eb)] object-cover"
                            alt="Logo"
                        />
                    </div>
                )}

                <div
                    role="button"
                    tabIndex={0}
                    aria-haspopup="dialog"
                    aria-label={`Ver informações de ${restaurant.name}`}
                    onClick={() => setRestaurantInfoOpen(true)}
                    onKeyDown={(event) => {
                        if (event.key === "Enter" || event.key === " ") {
                            event.preventDefault();
                            setRestaurantInfoOpen(true);
                        }
                    }}
                    className="bg-[var(--im-menu-surface,#fff)] mx-auto w-[calc(100%-2rem)] md:w-[calc(100%-4rem)] max-w-5xl px-5 py-4 2xl:py-7 rounded-3xl shadow-[0_2px_10px_rgba(0,0,0,0.08)] cursor-pointer"
                >
                    <div className={`flex items-center justify-between gap-4 ${restaurant.logo_url ? "mt-7 md:mt-6" : ""}`}>
                        <h1 className={`text-[1.2rem] 2xl:text-2xl font-semibold break-words min-w-0 ${restaurant.logo_url ? "md:max-w-[calc(50%-var(--menu-logo-size)/2-1rem)]" : ""}`}>
                            {restaurant.name}
                        </h1>
                        <FontAwesomeIcon icon={faChevronRight} className="shrink-0 text-sm text-[var(--im-menu-subtle,#9ca3af)] 2xl:text-base" />
                    </div>

                    <p className="text-[var(--im-menu-muted,#4b5563)] text-sm 2xl:text-[1rem] mt-1 border-b border-[var(--im-menu-border,#e5e7eb)] pb-2">
                        {onVacation ? "Em férias" : (isRestaurantOpen && !closedForToday) ? "Aberto" : "Fechado" }
                        {readOnly ? " • Somente visualização" : isTableOrder ? (
                            <> • {selectedTable?.name || tableOrder?.tableName || "Atendimento na mesa"}</>
                        ) : (
                            <> • Min{" "}
                                {restaurant.min_order_cents
                                    ? formatPrice(restaurant.min_order_cents)
                                    : "R$ 0,00"}
                            </>
                        )}
                    </p>

                    <div className={"flex flex-wrap items-center justify-between gap-2 mt-3"}>
                        {readOnly ? null : isTableOrder ? (
                            <div className="flex items-center gap-2 text-xs font-bold 2xl:text-[1rem]">
                                <FontAwesomeIcon icon={faChair} />
                                <span>Pedido direto da mesa</span>
                            </div>
                        ) : restaurant.delivery_disabled === true ? (
                            <div className="flex items-center flex-wrap gap-2 text-sm 2xl:text-[1rem] font-medium">
                                <span>{`Retirada${pickupStreet ? ` ${pickupStreet}` : ""}`}</span>
                                {deliveryText() && (
                                    <>
                                        <span>•</span>
                                        <span>{deliveryText()}</span>
                                    </>
                                )}
                            </div>
                        ) : (deliveryText() || taxText()) ? (
                            <div className="flex items-center flex-wrap gap-2 text-sm 2xl:text-[1rem] font-medium">
                                <span>Entrega</span>
                                {deliveryText() && (
                                    <>
                                        <span>•</span>
                                        <span>{deliveryText()}</span>
                                    </>
                                )}
                                {taxText() && (
                                    <>
                                        <span>•</span>
                                        <span className={"text-[var(--im-menu-success-text,#15803d)]"}>{taxText()}</span>
                                    </>
                                )}
                            </div>
                        ) : null}
                        <div className={"hidden md:inline-block"}>
                            {!readOnly && !isTableOrder && (!promotionResult?.promotion || promotionResult.coupon_discount_cents > 0) && (coupon_code && coupon_type) && (
                                <div className="px-2.5 py-1.5 rounded-lg bg-[var(--im-menu-accent-soft,#f144001a)] text-[var(--im-menu-link,#f14400)] text-xs 2xl:text-sm font-normal">
                                    <FontAwesomeIcon icon={icons.faTicket} /> CUPOM {coupon_code} APLICADO - <b>{couponLabel()}</b>
                                </div>
                            )}
                        </div>
                    </div>
                </div>
            </div>
            {!readOnly && !isTableOrder && (!promotionResult?.promotion || promotionResult.coupon_discount_cents > 0) && coupon_code && (
            <div className={"mt-6 -mb-4 mx-5 flex md:hidden justify-center"}>
                    <div className="px-2.5 py-1.5 rounded-lg bg-[var(--im-menu-accent-soft,#f144001a)] text-[var(--im-menu-link,#f14400)] text-xs 2xl:text-sm font-normal">
                        <FontAwesomeIcon icon={icons.faTicket} /> CUPOM {coupon_code} APLICADO - <b>{couponLabel()}</b>
                    </div>
            </div>
            )}

            {showClosedStatus && (
                <div role="status" data-menu-closed-status className="mt-6 mx-auto w-[calc(100%-2rem)] md:w-[calc(100%-4rem)] max-w-5xl flex items-start gap-3 rounded-2xl border border-[var(--im-menu-border,#e5e7eb)] bg-[var(--im-menu-soft,#f9fafb)] px-4 py-3.5">
                    <span aria-hidden="true" className="mt-[7px] h-2 w-2 shrink-0 rounded-full bg-[var(--im-menu-muted,#6b7280)]" />
                    <div className="min-w-0 space-y-0.5 text-sm 2xl:text-base leading-snug">
                        <p className="font-semibold text-[var(--im-menu-text,#111827)]">
                            {onVacation ? "Atendimento em recesso" : closedThroughToday ? "Restaurante fechado hoje" : "Restaurante fechado"}
                        </p>
                        {onVacation && vacation && (
                            <p className="text-[var(--im-menu-muted,#4b5563)]">{vacationReturn
                                ? `Voltaremos a atender em ${formatVacationDate(getOrderScheduleDate(vacationReturn))}.`
                                : `Atendimento suspenso até ${formatVacationDate(vacation.endDate)}.`}</p>
                        )}
                        {!onVacation && nextStoreOpening && (
                            <p className="text-[var(--im-menu-muted,#4b5563)]">{formatStoreReopening(nextStoreOpening, now)}</p>
                        )}
                        {!onVacation && !hasOpeningHours && (
                            <p className="text-[var(--im-menu-muted,#4b5563)]">Horário de funcionamento não informado.</p>
                        )}
                        {schedulingMessage && <p className="text-[var(--im-menu-text-soft,#374151)]">{schedulingMessage}</p>}
                    </div>
                </div>
            )}

            <div
                inert={mobileSearchVisible}
                className={`
        top-7 right-5 absolute flex gap-4 md:hidden
        transition-all duration-300 ease-out
        ${restaurant.logo_url && !readOnly && !isTableOrder && loyaltyOffer ? "[@media(max-width:450px)_and_(max-height:700px)]:left-5 [@media(max-width:450px)_and_(max-height:700px)]:gap-2" : ""}
        ${mobileSearchVisible
                    ? "opacity-0 translate-y-2 pointer-events-none"
                    : "opacity-100 translate-y-0"}
    `}
            >
                {!readOnly && !isTableOrder && loyaltyOffer && (
                    <button type="button" aria-label="Fidelidade"
                        onClick={() => openHistory("loyalty")}
                        className={`cursor-pointer pointer-events-auto size-11 rounded-full bg-black/60 text-white flex justify-center items-center ${restaurant.logo_url ? "[@media(max-width:450px)_and_(max-height:700px)]:mr-auto" : ""}`}>
                        <FontAwesomeIcon icon={faGift} />
                    </button>
                )}
                {!readOnly && !isTableOrder && (
                    <button type="button" aria-label="Histórico de pedidos"
                        onClick={() => openHistory("orders")}
                        className="cursor-pointer pointer-events-auto size-11 rounded-full bg-black/60 text-white flex justify-center items-center">
                        <FontAwesomeIcon icon={icons.faHistory} />
                    </button>
                )}

                <button
                    type="button"
                    aria-label="Buscar no cardápio"
                    onClick={() => {
                        // Remove inert before focusing within the tap that opens the mobile keyboard.
                        flushSync(() => setMobileSearchFocused(true));
                        mobileSearchInput.current?.focus({ preventScroll: true });
                        scrollToMenuStart();
                    }}
                    className="cursor-pointer size-11 rounded-full bg-black/60 text-white flex justify-center items-center"
                >
                    <FontAwesomeIcon icon={icons.faMagnifyingGlass} />
                </button>
            </div>


            <div
                ref={mobileSearchHeader}
                inert={!mobileSearchVisible}
                className={`
        md:hidden fixed w-full top-0 bg-[var(--im-menu-surface,#fff)] z-[40] border-b border-[var(--im-menu-border,#f3f4f6)]
        transition-all duration-300 ease-out
        ${mobileSearchVisible
                    ? "opacity-100 translate-y-0"
                    : "opacity-0 -translate-y-2 pointer-events-none"}
    `}
            >
                <div className="px-4 py-2 shadow-sm flex items-center gap-3">
                    <div className="flex-1 min-w-0 [&_button:hover]:text-[var(--im-menu-text-soft,#374151)]">
                        <Input
                            ref={mobileSearchInput}
                            icon={<FontAwesomeIcon icon={icons.faMagnifyingGlass} />}
                            placeholder="Buscar no cardápio..."
                            aria-label="Buscar no cardápio"
                            inputMode="search"
                            enterKeyHint="search"
                            value={mobileDraft ?? searchText}
                            className="!rounded-xl bg-[var(--im-menu-soft,#f9fafb)] !border-[var(--im-menu-border,#d1d5db)] focus:!border-[var(--im-menu-link,#f14400)]"
                            onFocus={() => setMobileSearchFocused(true)}
                            onBlur={() => setMobileSearchFocused(false)}
                            onChange={(event) => {
                                const value = event.target.value;
                                setMobileDraft(value || null);
                                if (!value) setSearchText("");
                            }}
                            onKeyDown={(event) => {
                                if (event.key === "Enter" && !event.nativeEvent.isComposing) event.currentTarget.blur();
                            }}
                            onClear={() => {
                                setMobileDraft(null);
                                setSearchText("");
                                mobileSearchInput.current?.focus({ preventScroll: true });
                            }}
                        />
                    </div>
                </div>

                {matchingGroups.length > 1 && <div className="hidden-x-scroll mt-1 px-4 overflow-x-auto">
                    <Tabs
                        tabs={matchingGroups.map(({ category }) => category.name)}
                        active={activeTab}
                        onChange={handleTabChange}
                        className="border-none"
                        childClassName="whitespace-nowrap"
                    />
                </div>}
            </div>


            {!readOnly && !query && visiblePromotions.length > 0 && (
                <div className={`${showClosedStatus ? "mt-4" : "mt-8"} mx-auto w-[calc(100%-2rem)] md:w-[calc(100%-4rem)] max-w-5xl space-y-3`}>
                    {visiblePromotions.map(p => <PromotionBanner key={p.id} promotion={p} products={promotionProducts} categories={categories} applied={promotionResult?.promotion?.id === p.id} />)}
                </div>
            )}

            <div ref={menuCards} className={`mt-8 mx-auto w-[calc(100%-2rem)] md:w-[calc(100%-4rem)] max-w-5xl space-y-10 pb-28 relative ${query ? "min-h-[calc(100svh-7rem)] md:min-h-0" : ""}`}>
                <div className="absolute top-0 right-0 hidden md:flex justify-end gap-2">
                    {!readOnly && !isTableOrder && loyaltyOffer && (
                        <Button
                            type="button"
                            variant="secondary"
                            aria-label="Fidelidade"
                            title="Fidelidade"
                            onClick={() => openHistory("loyalty")}
                            className="!rounded-xl border border-[var(--im-menu-border,#d1d5db)]"
                        >
                            <FontAwesomeIcon icon={faGift} className="text-[var(--im-menu-muted,#6b7280)]" />
                        </Button>
                    )}
                    {!readOnly && !isTableOrder && (
                        <Button
                            type="button"
                            variant="secondary"
                            aria-label="Histórico de pedidos"
                            title="Histórico de pedidos"
                            onClick={() => openHistory("orders")}
                            className="!rounded-xl border border-[var(--im-menu-border,#d1d5db)]"
                        >
                            <FontAwesomeIcon icon={icons.faHistory} className="text-[var(--im-menu-muted,#6b7280)]" />
                        </Button>
                    )}
                    <div className="relative">
                        <Input
                            ref={desktopSearchInput}
                            icon={<FontAwesomeIcon icon={icons.faMagnifyingGlass} />}
                            placeholder="Buscar..."
                            value={searchText}
                            onChange={(e) => {
                                setMobileDraft(null);
                                setSearchText(e.target.value);
                            }}
                            className="!py-2 pr-10 !rounded-xl bg-[var(--im-menu-soft,#f9fafb)] !border-[var(--im-menu-border,#d1d5db)] focus:!border-[var(--im-menu-link,#f14400)]"
                        />
                        <button
                            type="button"
                            aria-label="Limpar busca"
                            aria-hidden={!searchText}
                            disabled={!searchText}
                            className={`absolute right-1 top-1/2 flex size-8 -translate-y-1/2 items-center justify-center rounded-md text-[var(--im-menu-muted,#6b7280)] transition-[opacity,scale,color] duration-200 ease-out hover:text-[var(--im-menu-text-soft,#374151)] focus-visible:outline-2 focus-visible:outline-[var(--im-menu-link,#f14400)] motion-reduce:transition-none ${
                                searchText ? "cursor-pointer opacity-100 scale-100" : "pointer-events-none opacity-0 scale-75"
                            }`}
                            onPointerDown={(event) => event.preventDefault()}
                            onClick={() => {
                                setMobileDraft(null);
                                setSearchText("");
                                desktopSearchInput.current?.focus();
                            }}
                        >
                            <FontAwesomeIcon icon={icons.faTimes} aria-hidden="true" />
                        </button>
                    </div>
                </div>


                {query && Object.values(filteredItemsByCat).every(arr => arr.length === 0) && (
                    <div className="flex flex-col items-center justify-center text-center mx-10 pt-16">
                        <img src="/images/meh_emoji.png" alt="Nada encontrado" className="size-20 mb-4" />
                        <p className="text-[var(--im-menu-muted,#6b7280)] text-base break-words max-w-full">Nenhum item encontrado para <b>{searchText}</b>.</p>
                        <button type="button" className="mt-3 min-h-11 cursor-pointer px-4 text-sm font-semibold text-[var(--im-menu-link,#d93d00)]" onClick={() => {
                            setMobileDraft(null);
                            setSearchText("");
                            mobileSearchInput.current?.focus({ preventScroll: true });
                            desktopSearchInput.current?.focus({ preventScroll: true });
                        }}>
                            Limpar busca
                        </button>
                    </div>
                )}

                {catalog}
                <MenuVideoPreviews
                    menu={menuCards}
                    visibleItems={filteredItemsByCat}
                    enabled={!openedItem && !cartOpen && !cartClosing && !historyOpen && !restaurantInfoOpen && !restaurantCartWarningVisible}
                />
            </div>

            {reorderNotice && <Toast type="error" message={reorderNotice} onClose={clearReorderNotice} />}
            {missingProduct && <Toast type="info" message="Este produto está indisponível no momento." onClose={() => setMissingProduct(false)} />}
            {openedItem && (
                <ItemModal
                    channel={isTableOrder ? "mesa" : "delivery"}
                    key={openedItem.item.id}
                    canOrder={canOrderFromMenu}
                    readOnly={readOnly}
                    restaurant={restaurant}
                    item={openedItem.item}
                    subcategories={openedItem.subcategories}
                    loading={openedItem.loading}
                    error={openedItem.error}
                    onRetry={() => void handleItemClick(openedItem.item, true)}
                    onClose={closeOpenedItem}
                    flavorSearch={flavorSearch}
                    setFlavorSearch={setFlavorSearch}
                    deliveryTax={deliveryTax}
                    deliveryTime={deliveryTime}
                    trackMeta={trackMeta}
                    slug={slug}
                />
            )}

            {!readOnly && canOrderFromMenu && (
                <CartBar
                    barRef={cartBarRef}
                    promotionResult={promotionResult}
                    serviceFee={servicePercentage > 0 ? { percentage: servicePercentage, cents: serviceAmount } : undefined}
                    serviceFeeRequired={serviceFeeRequired}
                    onOpenCartAction={() => {
                        if (!cartOpen) {
                            setServiceSelection(null);
                            setCartOpen(true);
                            setCartClosing(false);
                            setCartStep("cart");
                        } else {setCartStep("info");
                        }
                    }}
                    cartOpen={cartOpen}
                    cartClosing={cartClosing}
                    onCloseCartAction={closeCart}
                    restaurant={restaurant}
                    deliveryCpfRequired={deliveryCpfRequired}
                    requiresSchedule={requiresSchedule}
                    closeItemModalOpen={closeOpenedItem}
                    onBackLayersChange={setCartBackLayers}
                    trackMeta={trackMeta}
                    metaPixelId={metaPixelId}
                    slug={slug}
                    tableOrder={tableOrder || null}
                    selectedTableId={selectedTableId || null}
                    selectedTableName={
                        selectedTable?.name || tableOrder?.tableName || null
                    }
                />
            )}


            {!readOnly && canOrderFromMenu && (cartOpen || cartClosing) && (
                <CartModal
                    open={cartOpen}
                    cartBarRef={cartBarRef}
                    catalogItemsByCategory={itemsByCategory}
                    requiresSchedule={requiresSchedule}
                    manuallyClosedToday={closedForToday}
                    promotionResult={promotionResult}
                    serviceFeeOptions={serviceOptions}
                    serviceFeePercentage={servicePercentage}
                    serviceFeeBase={serviceBase}
                    serviceFeeAmount={serviceAmount}
                    serviceFeeRequired={serviceFeeRequired}
                    onServiceFeeChange={percentage => setServiceSelection({ channel: serviceChannel, percentage })}
                    loyaltyOffer={loyaltyOffer}
                    loyaltyLoading={cartLoyaltyLoading}
                    onOpenLoyalty={() => {
                        closeCart();
                        openHistory("loyalty");
                    }}
                    restaurant={restaurant}
                    deliveryCpfRequired={deliveryCpfRequired}
                    onClose={() => {
                        setCartOpen(false);
                        setCartClosing(true);
                    }}
                    step={cartStep}
                    setStep={setCartStep}
                    selectedCouponCode={selectedCouponCode}
                    tableOrder={tableOrder || null}
                    selectedTableId={selectedTableId || null}
                    selectedTableName={
                        selectedTable?.name || tableOrder?.tableName || null
                    }
                    onTableChange={setSelectedTableId}


                    onSelectItem={(item: Item) => {
                        closeCart();
                        handleItemClick(item);
                    }}
                />
            )}

            <ReorderContext.Provider value={canOrderFromMenu && !readOnly && !isTableOrder ? repeatOrder : null}>
            {!readOnly && !isTableOrder && (
                <HistoryModal
                    key={historyView}
                    open={historyOpen}
                    showLoyalty={historyView === "loyalty"}
                    onClose={() => setHistoryOpen(false)}
                    offer={loyaltyOffer}
                    restaurantWhatsapp={restaurantWhatsapp}
                    restaurantId={restaurant.id}
                />
            )}

            <RestaurantInfoSheet
                open={restaurantInfoOpen}
                onClose={() => setRestaurantInfoOpen(false)}
                restaurant={restaurant}
                now={now}
                isOpen={isRestaurantOpen && !closedForToday}
                nextOpening={nextStoreOpening ? formatStoreReopening(nextStoreOpening, now) : null}
                whatsapp={restaurantWhatsapp}
                tableOrder={isTableOrder}
                showOrders={!readOnly && !isTableOrder}
                onOpenHistory={() => {
                    setRestaurantInfoOpen(false);
                    openHistory("orders");
                }}
            />

            </ReorderContext.Provider>

            <ModalMobile
                open={!readOnly && restaurantCartWarningVisible}
                onClose={() => setRestaurantCartWarningVisible(false)}
                height={0.30}
                handle={true}
                contentClassName="!h-auto min-h-0 !pb-0"
                className="flex !h-auto max-h-[90dvh] flex-col md:!py-4 md:!pb-6 2xl:!w-4xl 2xl:!max-w-4xl"
            >
                <div className="px-6 pt-2 text-center max-md:pb-[calc(1rem+env(safe-area-inset-bottom))] 2xl:px-12">
                    <div className="text-[var(--im-menu-text,#1d1d1d)] text-md 2xl:text-xl font-medium mb-2 2xl:mb-4 mt-2">{pendingPixPayment ? "Seu pedido está quase pronto!" : "Pedido identificado."}</div>

                    <p className="text-[var(--im-menu-muted,#6b7280)] mb-4 2xl:mb-8 text-sm 2xl:text-lg">
                        {pendingPixPayment
                            ? "Finalize o pagamento via Pix para confirmar seu pedido com o restaurante."
                            : "Você realizou um pedido aqui recentemente, gostaria de ir até a página deste pedido?"}
                    </p>

                    <button
                        className="bg-[var(--im-menu-action,#f14400)] cursor-pointer text-white w-full py-3 rounded-lg text-sm 2xl:text-lg mb-2"
                        onClick={() => {
                            setRestaurantCartWarningVisible(false);

                            if (!orderId) return;
                            setTimeout(() => {
                                try {
                                    const base =
                                        window.location.host === "dominoslimeira.com.br" ||
                                        window.location.host === "www.dominoslimeira.com.br"
                                            ? "https://www.imenuapp.com.br"
                                            : "";

                                    router.push(`${base}/pedido/${orderId}`);                                } catch (err) {
                                    console.error("navigate error:", err);
                                }
                            }, 180);
                        }}
                    >
                        {pendingPixPayment ? "Finalizar pagamento" : "Ir ao pedido"}
                    </button>

                    <button
                        type="button"
                        className="mx-auto flex min-h-11 cursor-pointer items-center px-4 text-sm text-[var(--im-menu-link,#f14400)] 2xl:text-lg"
                        onClick={() => setRestaurantCartWarningVisible(false)}
                    >
                        {pendingPixPayment ? "Agora não" : "Não, obrigado"}
                    </button>
                </div>
            </ModalMobile>



        </div>


    );
}
