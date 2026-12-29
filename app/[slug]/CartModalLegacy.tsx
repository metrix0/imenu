// app/[slug]/CartModal.tsx
"use client";
import { createMenuRequestCache } from "@/lib/menu/requestCache";
import { getMenuItemImageUrl, menuImageVariantUrl } from "@/lib/menu/itemImages";
import CheckoutCustomerFields from "@/components/costumer/CheckoutCustomerFields";
import PickupOption from "./PickupOption";
import ServiceFeeSelect from "@/components/costumer/ServiceFeeSelect";
import { getOrderScheduleDate, getOrderScheduleOptions, getSameDayOrderEarliestAt } from "@/lib/menu/orderAvailability";
import { isStoreOnVacation } from "@/lib/menu/storeHoursOverride";

import PromotionSummary from "@/components/costumer/PromotionSummary";
import { RewardItemName } from "@/components/common/RewardBadge";
import { faGift } from "@fortawesome/free-solid-svg-icons";
import type { LoyaltyOffer } from "@/lib/types/types";
import QuantityStepper from "@/components/costumer/QuantityStepper";
import { useHistoryStore } from "@/lib/stores/costumer/historyStore";
import { FREE_DELIVERY_BENEFIT_LABEL, type PromotionResult } from "@/lib/promotions/automatic";

import { useEffect, useId, useLayoutEffect, useState, useRef, useMemo, type ReactNode, type RefObject } from "react";
import Image from "next/image";
import { redeemLoyaltyRewards, useCartStore } from "@/lib/stores/costumer/cartStore";
import { useCheckoutStore } from "@/lib/stores/costumer/checkoutStore";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import { icons } from "@/lib/utils/fontawesome";
import { faPix } from "@fortawesome/free-brands-svg-icons"
import { faCalendarDays } from "@fortawesome/free-solid-svg-icons";
import Input from "@/components/ui/Input";
import Tooltip from "@/components/ui/Tooltip";
import CheckoutDeliveryFields, { useCheckoutDeliveryAddress } from "@/components/costumer/CheckoutDeliveryFields";
import Dropdown from "@/components/ui/Dropdown";
import ModalMobile from "@/components/ui/HybridModal";
import { CollapsibleContent } from "@/components/ui/CollapsibleSection";
import WarningBox from "@/components/ui/WarningBox";
import Toast from "@/components/ui/Toast";
import Loader from "@/components/ui/Loader";
import {formatPriceNoRS, formatPrice, promotionPrice} from "@/lib/utils/formatPrice";
import { supabase } from "@/lib/database/supabaseClient";
import { MenuItemType } from "@/components/restaurant-owner/cardapio/MenuItemRow";
import { Item, type ItemsByCategory } from "@/lib/types/types";
import { rankAutomaticUpsells, type AutomaticUpsellRecommendations } from "@/lib/upsell/recommendations";
import GalleryArrow from "./GalleryArrow";
import { MenuDisplayPrice } from "./StartingPriceLabels";
import type { QrTableMenuContext } from "@/lib/qr-table/types";
import { getCheckoutFulfillment } from "@/lib/delivery/restaurantLocation";
import type { NeighborhoodDeliveryRule } from "@/lib/delivery/neighborhood";
import { CARD_AT_DELIVERY_LABELS, CARD_AT_DELIVERY_METHODS, cardAtDeliveryLabel, isCardAtDeliveryMethod, normalizeAllowedPaymentMethods } from "@/lib/payments/deliveryMethods";

const PAYMENT_OPTIONS = [
    {
        value: "pix",
        label: "Pix",
        icon: faPix,
    },
    {
        value: "pix-entrega",
        label: "Pix (na entrega)",
        icon: faPix,
    },
    {
        value: "dinheiro",
        label: "Dinheiro",
        icon: icons.faMoneyBill,
    },
    ...CARD_AT_DELIVERY_METHODS.map(value => ({
        value,
        label: CARD_AT_DELIVERY_LABELS[value].replace("(Na entrega)", "(na entrega)"),
        icon: icons.faCreditCard,
    })),
];

const scheduleDateLabel = new Intl.DateTimeFormat("pt-BR", {
    timeZone: "UTC",
    weekday: "short",
    day: "2-digit",
    month: "2-digit",
});

function dateFromInput(value: string) {
    return new Date(value + "T12:00:00Z");
}

const loadManualUpsells = createMenuRequestCache(async (restaurantId: string): Promise<Item[]> => {
    const { data: rows, error } = await supabase
        .from("upsell")
        .select("item_id, position")
        .eq("restaurant_id", restaurantId)
        .order("position", { ascending: true });
    if (error) throw error;
    if (!rows?.length) return [];

    const { data: products, error: productsError } = await supabase
        .from("items")
        .select("*")
        .in("id", rows.map(row => row.item_id))
        .eq("is_available", true);
    if (productsError) throw productsError;

    const byId = new Map(products?.map(product => [product.id, product]));
    return rows.flatMap(row => {
        const product = byId.get(row.item_id);
        return product ? [{
            ...product,
            image_public_url: getMenuItemImageUrl(supabase, product.image_path),
        }] : [];
    });
});

const loadAutomaticUpsells = createMenuRequestCache(async (restaurantId: string) => {
    const { data, error } = await supabase.from("automatic_upsell").select("recommendations")
        .eq("restaurant_id", restaurantId).maybeSingle();
    if (error) throw error;
    return (data?.recommendations as AutomaticUpsellRecommendations | null) ?? null;
});

function CheckoutPriceSummary({
    subtotalCents,
    totalCents,
    promotion,
    fulfillmentRow,
    couponRow,
    serviceFeeRow,
}: {
    subtotalCents: number;
    totalCents: number;
    promotion?: PromotionResult["promotion"];
    fulfillmentRow?: ReactNode;
    couponRow?: ReactNode;
    serviceFeeRow?: ReactNode;
}) {
    return (
        <>
            <h2 className="font-semibold text-md mb-4 mt-5 2xl:text-lg">Resumo de valores</h2>
            <div className="flex justify-between text-[15px] mb-2 has-[+[data-ui=service-fee-row]]:mb-0 2xl:text-lg">
                <span>Subtotal</span>
                <span>{formatPrice(subtotalCents)}</span>
            </div>
            {fulfillmentRow}
            {promotion?.benefits.length ? <PromotionSummary promotion={promotion} /> : null}
            {couponRow}
            {serviceFeeRow}
            <div className="flex justify-between font-semibold text-[18px] 2xl:text-xl mt-4">
                <span>Total</span>
                <span>{formatPrice(totalCents)}</span>
            </div>
        </>
    );
}

function CartSuggestions({ items, onSelect }: { items: Item[]; onSelect: (item: Item) => void }) {
    const strip = useRef<HTMLDivElement>(null);
    const [canGoBack, setCanGoBack] = useState(false);
    const [canGoForward, setCanGoForward] = useState(false);

    useLayoutEffect(() => {
        const el = strip.current;
        if (!el) return;
        const update = () => {
            setCanGoBack(el.scrollLeft > 1);
            setCanGoForward(el.scrollWidth - el.clientWidth - el.scrollLeft > 1);
        };
        update();
        const observer = new ResizeObserver(update);
        observer.observe(el);
        el.addEventListener("scroll", update, { passive: true });
        return () => {
            el.removeEventListener("scroll", update);
            observer.disconnect();
        };
    }, [items.length]);

    const move = (direction: -1 | 1) => {
        const el = strip.current;
        if (!el) return;
        const second = el.children[1] as HTMLElement | undefined;
        if (!second) return;
        el.scrollBy({ left: direction * second.offsetLeft, behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
    };

    return (
        <div className="mb-10 md:mb-13">
            <h3 className="text-base font-semibold mb-3">Peça também</h3>
            <div className="relative">
                <div ref={strip} className="relative flex snap-x snap-mandatory items-start gap-3 overflow-x-auto overscroll-x-contain pb-2 hidden-x-scroll">
                    {items.map(item => (
                        <button
                            key={item.id}
                            type="button"
                            onClick={() => onSelect(item)}
                            className="w-[calc((100%_-_1.5rem)/3)] shrink-0 snap-start text-left"
                        >
                            <div className="relative">
                                <Image
                                    src={menuImageVariantUrl(item.image_public_url, 480) || "/placeholders/item.png"}
                                    onError={event => { const fallback = item.image_public_url; if (fallback && menuImageVariantUrl(fallback, 480) !== fallback && event.currentTarget.getAttribute("src") !== fallback) event.currentTarget.src = fallback; }}
                                    alt={item.name}
                                    width={320}
                                    height={320}
                                    className="w-full h-28 md:h-40 aspect-square object-cover rounded-xl"
                                />

                                <div className="absolute bottom-2 right-2 cursor-pointer bg-[var(--im-menu-surface,#fff)] rounded-full w-8 h-8 flex items-center justify-center shadow">
                                    <FontAwesomeIcon icon={icons.faPlus} className="text-sm" />
                                </div>
                            </div>
                            <p className="text-sm font-semibold mt-2 ">
                                <MenuDisplayPrice item={item} undiscounted />
                            </p>
                            <p className="text-sm mt-1 leading-tight line-clamp-2">
                                {item.name}
                            </p>

                        </button>
                    ))}
                </div>
                <div className="pointer-events-none absolute inset-x-0 top-0 h-25 md:h-40">
                    {canGoForward && (
                        <div className="absolute top-0 right-0 h-28 w-10 rounded-r-xl md:h-40" style={{ backgroundImage: "linear-gradient(to left, var(--im-menu-fade, rgba(255, 255, 255, 0.67)), transparent)" }} />
                    )}
                    <GalleryArrow direction={-1} label="Sugestão anterior" disabled={!canGoBack} onClick={() => move(-1)} />
                    <GalleryArrow direction={1} position="right-0" label="Próxima sugestão" disabled={!canGoForward} onClick={() => move(1)} />
                </div>
            </div>
        </div>
    );
}

export default function CartModal({
                                       open,
                                       onClose,
                                       restaurant,
    cartBarRef,
    loyaltyBalanceLoading,
    catalogItemsByCategory,
    selectedCouponCode, onSelectItem, tableOrder, selectedTableId,
    selectedTableName, onTableChange, promotionResult, neighborhoodDeliveryRules, smallCityMode = false, requiresSchedule = false, manuallyClosedToday: closedToday, loyaltyOffer, onOpenLoyalty, deliveryCpfRequired = false,
    serviceFeeOptions = [], serviceFeePercentage = 0, serviceFeeBase = 0, serviceFeeAmount = 0, serviceFeeRequired = false, onServiceFeeChange,
                                   }: {
    cartBarRef: RefObject<HTMLDivElement | null>;
    promotionResult?: PromotionResult;
    serviceFeeOptions?: number[];
    serviceFeePercentage?: number;
    serviceFeeBase?: number;
    serviceFeeAmount?: number;
    serviceFeeRequired?: boolean;
    onServiceFeeChange?: (percentage: number) => void;
    loyaltyOffer?: LoyaltyOffer | null;
    loyaltyBalanceLoading: boolean;
    onOpenLoyalty?: () => void;
    requiresSchedule?: boolean;
    deliveryCpfRequired?: boolean;
    manuallyClosedToday: boolean;
    open: boolean;
    onClose: () => void;
    restaurant: any;
    catalogItemsByCategory: ItemsByCategory;
    step: "cart" | "info" | "checkout";
    setStep: React.Dispatch<React.SetStateAction<"cart" | "info" | "checkout">>;
    selectedCouponCode?: string | null;
    onSelectItem: (item: Item) => void;
    tableOrder?: QrTableMenuContext | null;
    selectedTableId?: string | null;
    selectedTableName?: string | null;
    onTableChange?: (tableId: string) => void;
    neighborhoodDeliveryRules?: NeighborhoodDeliveryRule[];
    smallCityMode?: boolean;

}) {
    const { items, changeQty, removeItem, clear } = useCartStore();

    const {
        step,
        setStep,
        cep,
        rua,
        bairro,
        numero,
        complemento,
        referencia,
        nome,
        celular,
        pagamento,
        setField,
    } = useCheckoutStore();
    const savedPickup = useCheckoutStore((state: any) => Boolean(state.is_pickup));
    const isTableOrder = Boolean(tableOrder);
    const neighborhoodMode = Array.isArray(neighborhoodDeliveryRules);
    const {
        address: restaurantAddress, hasAddress: hasRestaurantAddress,
        deliveryDisabled, missingDeliveryOrigin, pickupAvailable, pickupRequired, isPickup,
    } = getCheckoutFulfillment(restaurant, isTableOrder, savedPickup, neighborhoodMode);
    const [readyToOpen, setReadyToOpen] = useState(false);
    const [visitedInfo, setVisitedInfo] = useState(false);
    const [visitedCheckout, setVisitedCheckout] = useState(false);
    const modalRef = useRef<HTMLDivElement>(null);

    useLayoutEffect(() => {
        const cartBar = cartBarRef.current;
        const modal = modalRef.current;
        if (!cartBar || !modal) return;

        const updateFooterSpace = () => {
            modal.style.setProperty("--checkout-footer-height", `${cartBar.getBoundingClientRect().height}px`);
        };
        updateFooterSpace();

        const observer = new ResizeObserver(updateFooterSpace);
        observer.observe(cartBar, { box: "border-box" });
        return () => observer.disconnect();
    }, [cartBarRef]);

    useEffect(() => {
        if (step !== "cart") setVisitedInfo(true);
        if (step === "checkout") setVisitedCheckout(true);
    }, [step]);

    const cepTrigger = useCheckoutStore((s) => s.cepTrigger);
    const setContinueBlocked = useCheckoutStore(state => state.setContinueBlocked);
    const couponDebounceRef = useRef<number | null>(null);
    const [showDiscountInput, setShowDiscountInput] = useState(false);
    const [manualUpsells, setManualUpsells] = useState<Item[]>([]);
    const [automaticRecommendations, setAutomaticRecommendations] = useState<AutomaticUpsellRecommendations | null>(null);
    const [showOptionalSchedule, setShowOptionalSchedule] = useState(false);
    const [scheduleDropdownOpen, setScheduleDropdownOpen] = useState(false);
    const now = new Date();
    const todayInput = getOrderScheduleDate(now);
    const preorderOnly = restaurant?.preorder_only === true && !isTableOrder;
    const minAdvanceDays = preorderOnly ? Math.max(0, Math.min(59, Number(restaurant?.preorder_min_days) || 0)) : 0;
    const allowFutureScheduling = restaurant?.allow_future_order_scheduling === true || preorderOnly;
    const manuallyClosedToday = !isTableOrder && !preorderOnly && closedToday;
    const availability = preorderOnly
        ? restaurant?.preorder_availability_json
        : restaurant?.availability_json;
    const earliestSameDayAt = isTableOrder ? null : getSameDayOrderEarliestAt(restaurant, now, neighborhoodDeliveryRules);
    const scheduleDateOptions = Array.from({ length: 60 - minAdvanceDays }, (_, index) => {
        const date = dateFromInput(todayInput);
        date.setUTCDate(date.getUTCDate() + minAdvanceDays + index);
        const value = date.toISOString().slice(0, 10);
        const dateLabel = scheduleDateLabel.format(date);
        return {
            value,
            label: minAdvanceDays === 0 && index === 0 ? `Hoje • ${dateLabel}` : dateLabel,
        };
    });
    const availableScheduleDates = allowFutureScheduling
        ? scheduleDateOptions.filter(({ value }) => {
            if (isStoreOnVacation(restaurant?.vacation_period, value)) return false;
            if (value === todayInput) {
                return getOrderScheduleOptions(availability, value, now, manuallyClosedToday, earliestSameDayAt, restaurant?.vacation_period).length > 0;
            }
            const slots = availability?.[dateFromInput(value).getUTCDay()];
            return Array.isArray(slots) && slots.length > 0;
        })
        : [];
    const [requestedScheduleDate, setScheduleDate] = useState<string | null>(null);
    const scheduleDate = availableScheduleDates.find(({ value }) => value === requestedScheduleDate)?.value
        ?? availableScheduleDates[0]?.value ?? todayInput;
    const coupon_code = useCheckoutStore((s) => s.coupon_code);
    const coupon_type = useCheckoutStore((s) => s.coupon_type);
    const storedCouponDiscount = useCheckoutStore((s) => s.coupon_discount_cents);
    const coupon_discount_cents = promotionResult?.coupon_discount_cents ?? storedCouponDiscount;
    const scheduled_for = useCheckoutStore((s) => s.scheduled_for);
    const troco = useCheckoutStore((s: any) => String(s.troco ?? ""));

    const scheduledOptions = getOrderScheduleOptions(
        availability,
        allowFutureScheduling ? scheduleDate : todayInput,
        now,
        manuallyClosedToday,
        earliestSameDayAt,
        restaurant?.vacation_period,
    );
    const mustSchedule = preorderOnly || manuallyClosedToday || requiresSchedule;
    const hasSchedulingChoice = !isTableOrder && (mustSchedule ||
        (allowFutureScheduling ? availableScheduleDates.length > 0 : scheduledOptions.length > 0));
    const showSchedulePicker =
        mustSchedule || showOptionalSchedule || (!mustSchedule && Boolean(scheduled_for));
    const scheduledOptionsKey = `${scheduleDate}|${scheduledOptions.map((option) => option.value).join("|")}`;
    const selectedScheduledOption = scheduledOptions.find(
        (option) => option.value === scheduled_for
    ) ?? (preorderOnly ? undefined : scheduledOptions[0]);

    useEffect(() => {
        if (isTableOrder) {
            if (scheduled_for) setField("scheduled_for", null);
            setShowOptionalSchedule(false);
            setScheduleDropdownOpen(false);
            return;
        }

        if (scheduledOptions.length === 0) {
            if (scheduled_for) setField("scheduled_for", null);
            if (!allowFutureScheduling) {
                setShowOptionalSchedule(false);
            }
            setScheduleDropdownOpen(false);
            return;
        }

        const selectedIsValid = scheduledOptions.some(
            (option) => option.value === scheduled_for
        );

        if (mustSchedule) {
            if (!selectedIsValid) {
                if (preorderOnly) {
                    if (scheduled_for) setField("scheduled_for", null);
                } else {
                    setField("scheduled_for", scheduledOptions[0].value);
                }
            }
            return;
        }

        if (showOptionalSchedule && !selectedIsValid) {
            setField("scheduled_for", scheduledOptions[0].value);
            return;
        }

        if (scheduled_for && !selectedIsValid) {
            setField("scheduled_for", null);
        }
    }, [scheduledOptionsKey, scheduled_for, mustSchedule, isTableOrder, allowFutureScheduling, preorderOnly, showOptionalSchedule]);

    const pickupAddressStart = [
        [restaurantAddress?.street, restaurantAddress?.number].filter(Boolean).join(", "),
        restaurantAddress?.neighborhood,
    ].filter(Boolean);
    const formattedRestaurantAddress = restaurantAddress
        ? [
            ...pickupAddressStart,
            [restaurantAddress.city, restaurantAddress.state].filter(Boolean).join(" - "),
            restaurantAddress.cep ? `CEP ${restaurantAddress.cep}` : null,
        ].filter(Boolean).join(" • ")
        : "";
    const pickupCep = String(restaurantAddress?.cep ?? "").replace(/^(\d{5})(\d{3})$/, "$1-$2");
    const pickupAddress = [
        ...pickupAddressStart,
        [restaurantAddress?.city, restaurantAddress?.state].filter(Boolean).join(" – "),
        pickupCep && `CEP ${pickupCep}`,
    ].filter(Boolean).join(" · ");
    const showPickupOption = !deliveryDisabled && pickupAvailable && (hasRestaurantAddress || missingDeliveryOrigin);
    const deliveryNeedsCpf = deliveryCpfRequired && !deliveryDisabled && !missingDeliveryOrigin;

    const deliveryAddress = useCheckoutDeliveryAddress({
        store: useCheckoutStore, restaurant, neighborhoodDeliveryRules, smallCityMode,
        isPickup, isTableOrder, missingDeliveryOrigin, pickupRequired,
    });
    const { deliveryFeeCents, setDeliveryFeeCents, setCepLocationError, recalcDeliveryFeeFromAddress,
        showNoGeolocationToast, setShowNoGeolocationToast, neighborhoodAddressHint } = deliveryAddress;

    const handlePickupChange = (checked: boolean) => {
        useCheckoutStore.setState({ is_pickup: checked } as any);
        setField("showAddressWarning", false);
        setCepLocationError(false);

        if (checked) {
            setDeliveryFeeCents(0);
            setField("delivery_fee_cents", "0");
            setField("delivery_time_minutes", null);
            if (coupon_type === "delivery") {
                setField("coupon_discount_cents", 0);
            }
            setContinueBlocked(false);
            return;
        }

        setDeliveryFeeCents(null);
        setField("delivery_fee_cents", null);
        setField("delivery_time_minutes", null);
        if (smallCityMode || cep.replace(/\D/g, "").length === 8) {
            window.setTimeout(() => recalcDeliveryFeeFromAddress(), 0);
        }
    };

    useEffect(() => {
        if (!deliveryDisabled || savedPickup) return;
        useCheckoutStore.setState({ is_pickup: true } as any);
        setField("delivery_fee_cents", "0");
        setField("delivery_time_minutes", null);
        setField("showAddressWarning", false);
        if (coupon_type === "delivery") setField("coupon_discount_cents", 0);
    }, [deliveryDisabled, savedPickup, coupon_type, setField]);

    // Default to pickup when delivery is unavailable, without overriding a customer's choice.
    useEffect(() => {
        if (!missingDeliveryOrigin || !pickupAvailable) return;
        useCheckoutStore.setState({ is_pickup: true } as any);
        setDeliveryFeeCents(0);
        setField("delivery_fee_cents", "0");
        setField("delivery_time_minutes", null);
        setField("showAddressWarning", false);
        if (useCheckoutStore.getState().coupon_type === "delivery") {
            setField("coupon_discount_cents", 0);
        }
        setContinueBlocked(false);
    }, [restaurant.id, missingDeliveryOrigin, pickupAvailable, setField, setContinueBlocked]);

    useEffect(() => {
        if (isTableOrder) return;
        if (!deliveryDisabled && !missingDeliveryOrigin && !hasRestaurantAddress && savedPickup) {
            useCheckoutStore.setState({ is_pickup: false } as any);
            setDeliveryFeeCents(null);
            setField("delivery_fee_cents", null);
        }
    }, [deliveryDisabled, missingDeliveryOrigin, hasRestaurantAddress, savedPickup, isTableOrder]);

    useEffect(() => {
        if (!restaurant?.id) return;
        let active = true;
        setManualUpsells([]);
        setAutomaticRecommendations(null);

        void loadManualUpsells(restaurant.id).then(products => {
            if (active) setManualUpsells(products);
        }).catch(() => undefined);
        void loadAutomaticUpsells(restaurant.id).then(recommendations => {
            if (active) setAutomaticRecommendations(recommendations);
        }).catch(() => undefined);

        return () => { active = false; };
    }, [restaurant?.id]);

    const catalogById = useMemo(() => new Map(
        Object.values(catalogItemsByCategory).flat().map(item => [item.id, item] as const)
    ), [catalogItemsByCategory]);

    const upsells = useMemo(() => {
        const productIds = items.flatMap(item => [
            item.base_item_id,
            ...(item.pizza?.flavors?.map(flavor => flavor.item_id) || []),
        ]).filter(Boolean);
        const cartIds = new Set(productIds);
        const categoryIds = productIds
            .map(id => catalogById.get(id)?.category_id)
            .filter((id): id is string => Boolean(id));
        const availableIds = new Set([...catalogById.values()]
            .filter(item => item.is_available).map(item => item.id));
        const autoIds = rankAutomaticUpsells(automaticRecommendations, productIds, categoryIds, availableIds);
        const automaticItems = autoIds.map(id => catalogById.get(id))
            .filter((item): item is Item => Boolean(item));
        const seen = new Set<string>();
        return [...automaticItems, ...manualUpsells].filter(item => {
            if (!item.is_available || cartIds.has(item.id) || seen.has(item.id)) return false;
            seen.add(item.id);
            return true;
        }).slice(0, 5);
    }, [automaticRecommendations, catalogById, items, manualUpsells]);

    useEffect(() => {
        const frame = requestAnimationFrame(() => setReadyToOpen(true));
        return () => cancelAnimationFrame(frame);
    }, []);

    useEffect(() => {
        if (step === "checkout") {
            if (isTableOrder) return;
            if (isPickup) {
                setDeliveryFeeCents(0);
                setField("delivery_fee_cents", "0");
                return;
            }

            const saved = useCheckoutStore.getState().delivery_fee_cents;
            if (saved !== undefined && saved !== null) {
                const feeNumber = Number(saved);
                if (!isNaN(feeNumber)) {
                    setDeliveryFeeCents(feeNumber);
                }
            }
        }
    }, [step, isPickup, isTableOrder]);

    const goBack = () => {
        if (step === "info") setStep("cart");
        else if (step === "checkout") setStep("info");
        else onClose();
    };

    function clearItems() {
        clear();
        setTimeout(onClose, 150);
    }

    useEffect(() => {
        if (!cepTrigger) return;
        useCheckoutStore.setState({ cepTrigger: null });
        if (isPickup || smallCityMode) return;

        setContinueBlocked(true);
        void recalcDeliveryFeeFromAddress()
            .then(feeReady => {
                if (useCheckoutStore.getState().step !== "info") return;
                if (feeReady) {
                    cepTrigger();
                } else {
                    setField("showAddressWarning", true);
                }
            })
            .catch(error => {
                console.error("Delivery fee recalculation failed:", error);
                setField("delivery_fee_cents", null);
                setField("showAddressWarning", true);
            })
            .finally(() => setContinueBlocked(false));
    }, [cepTrigger, isPickup, smallCityMode]);

    useEffect(() => {
        if (isTableOrder) {
            setShowDiscountInput(false);
            return;
        }
        console.log("checkout coupons")

        const checkCoupons = async () => {
            const { count, error } = await supabase
                .from("coupons")
                .select("id", { count: "exact", head: true })
                .eq("restaurant_id", restaurant.id)
                .eq("active", true);

            console.log("coupon count:", count);

            if (error) {
                console.error("Failed to check coupons", error);
                setShowDiscountInput(false);
                return;
            }

            setShowDiscountInput((count ?? 0) > 0);
        };

        checkCoupons();
    },[isTableOrder] );

    const allowedPaymentMethods = useMemo(
        () => normalizeAllowedPaymentMethods(restaurant?.allowed_payment_methods),
        [restaurant?.allowed_payment_methods],
    );

    const showOnlinePixLabel = allowedPaymentMethods.includes("pix-entrega");
    const availablePaymentOptions = PAYMENT_OPTIONS
        .filter((option) => allowedPaymentMethods.includes(option.value))
        .map((option) => {
            if (option.value === "pix" && showOnlinePixLabel) return { ...option, label: "Pix (online)" };
            if (isPickup && option.value === "pix-entrega") return { ...option, label: "Pix (Na retirada)" };
            if (isPickup && isCardAtDeliveryMethod(option.value)) {
                return { ...option, label: cardAtDeliveryLabel(option.value, "retirada") };
            }
            return option;
        });

    useEffect(() => {
        if (isTableOrder) return;
        if (availablePaymentOptions.length === 0) return;

        const isCurrentPaymentAllowed = availablePaymentOptions.some(
            (option) => option.value === pagamento
        );

        if (!isCurrentPaymentAllowed) {
            setField("pagamento", availablePaymentOptions[0].value);
        }
    }, [pagamento, allowedPaymentMethods, isPickup, isTableOrder]);

    const effectiveDeliveryFeeCents =
        isPickup || isTableOrder ? 0 : deliveryFeeCents;
    const appliedPromotion = promotionResult?.promotion;
    const deliveryBenefit = !isPickup && !isTableOrder
        ? appliedPromotion?.benefits.find(benefit => benefit.label === FREE_DELIVERY_BENEFIT_LABEL)
        : undefined;
    const deliveryFeeAfterPromotion = effectiveDeliveryFeeCents === null
        ? null
        : Math.max(0, effectiveDeliveryFeeCents - (deliveryBenefit?.discount_cents ?? 0));
    const remainingPromotion = appliedPromotion && deliveryBenefit
        ? { ...appliedPromotion, benefits: appliedPromotion.benefits.filter(benefit => benefit.label !== FREE_DELIVERY_BENEFIT_LABEL) }
        : appliedPromotion;

    const currentStamps = useHistoryStore(state => state.restaurantId === String(restaurant.id)
        ? (state.loyaltyBalance?.expires_at && Date.parse(state.loyaltyBalance.expires_at) <= Date.now()
            ? 0 : state.loyaltyBalance?.current_count ?? (state.step === "view_history" ? 0 : null)) : null);
    const subtotalCents = items.reduce((total, item) => total + (promotionPrice(item) || item.total_cents), 0);
    const deliveryTotalCents = subtotalCents + (effectiveDeliveryFeeCents ?? 0)
        - Number(coupon_discount_cents || 0) - (appliedPromotion?.discount_cents || 0);
    const serviceFeeRow = onServiceFeeChange && (
        <ServiceFeeSelect
            options={serviceFeeOptions}
            value={serviceFeePercentage}
            baseCents={serviceFeeBase}
            required={serviceFeeRequired}
            onChange={onServiceFeeChange}
        />
    );
    const eligibleTotal = Math.max(0, deliveryTotalCents);
    const loyaltyShortfall = Math.max(0, (loyaltyOffer?.min_order_value_cents ?? 0) - eligibleTotal);
    const redeemingReward = items.some(item => item.is_reward);
    const rewardEarned = loyaltyOffer && currentStamps !== null && currentStamps >= loyaltyOffer.goal_count;
    const cartContentId = useId();
    const showLoyaltyCard = !loyaltyBalanceLoading && !isTableOrder && items.length > 0 && loyaltyOffer
        && (!loyaltyOffer.closing || (currentStamps ?? 0) > 0) && onOpenLoyalty;
    const [rewardToast, setRewardToast] = useState<{ message: string; type: "success" | "error" | "info" } | null>(null);
    const [checkingReward, setCheckingReward] = useState(false);
    const rewardCheck = useRef<AbortController | null>(null);

    useEffect(() => () => {
        rewardCheck.current?.abort();
        rewardCheck.current = null;
    }, [restaurant.id]);

    const handleLoyaltyClick = async () => {
        if (rewardCheck.current) return;
        if (!rewardEarned || redeemingReward) {
            onOpenLoyalty?.();
            return;
        }
        const request = new AbortController();
        rewardCheck.current = request;
        setCheckingReward(true);
        try {
            const result = await redeemLoyaltyRewards(String(restaurant.id), currentStamps ?? 0, request.signal);
            if (request.signal.aborted || result === "aborted") return;
            if (result === "unavailable") {
                setRewardToast({ message: "Recompensa indisponível. Seus selos continuam salvos.", type: "error" });
            } else if (result === "insufficient") {
                await useHistoryStore.getState().fetchHistory(String(restaurant.id));
                if (!request.signal.aborted) setRewardToast({ message: "Consulte seus selos para resgatar a recompensa.", type: "info" });
            } else if (result === "added") {
                setRewardToast({ message: "Recompensa adicionada à sacola!", type: "success" });
            } else {
                setRewardToast({ message: "Uma recompensa já está na sua sacola.", type: "info" });
            }
        } catch {
            if (!request.signal.aborted) setRewardToast({ message: "Não foi possível consultar a recompensa. Tente novamente.", type: "error" });
        } finally {
            if (rewardCheck.current === request) {
                rewardCheck.current = null;
                setCheckingReward(false);
            }
        }
    };
    const showMinimumOrderWarning = !isTableOrder && items.length > 0 && items.reduce((acc,i)=>acc+(promotionPrice(i) || i.total_cents),0) < restaurant.min_order_cents;

    return (
        <div ref={modalRef} className="fixed inset-0 z-41 flex justify-center items-end">
            <ModalMobile
                open={open && readyToOpen}
                dialogLabel={step === "cart" ? "Sacola" : step === "info" ? (isTableOrder ? "Detalhes" : "Endereço") : "Checkout"}
                dialogFooter={cartBarRef}
                onClose={onClose}
                compensateScrollbar
                notifyCloseImmediately
                height={0.93}
                handle={false}
                xPadding={false}
                contentClassName="!overflow-y-hidden !pb-[var(--checkout-footer-height,8rem)] flex flex-col"
                className={"md:!h-[80vh] md:!mb-[12vh] md:!overflow-hidden"}
            >

                {rewardToast && (
                    <Toast message={rewardToast.message} type={rewardToast.type} onClose={() => setRewardToast(null)} />
                )}
                {showNoGeolocationToast && (
                    <Toast
                        message={`Insira o endereço manualmente!${neighborhoodAddressHint}`}
                        type="error"
                        onClose={() => setShowNoGeolocationToast(false)}
                    />
                )}
                
                <div className="sticky top-[0.1%] z-60 flex items-center bg-[var(--im-menu-surface,#fff)] rounded-2xl justify-center pb-3 pt-4 2xl:pt-6 2xl:pb-6 pointer-events-none">
                    <button
                        aria-label={step === "cart" ? "Fechar sacola" : "Voltar"}
                        className="md:hidden absolute left-1.5 size-11 rounded-full flex items-center justify-center text-sm pointer-events-auto cursor-pointer"
                        onClick={goBack}
                    >
                        <FontAwesomeIcon
                            icon={icons.faChevronDown}
                            className={`md:!hidden duration-200 ${step === "cart" ? "rotate-0" : "rotate-90" }`}
                        />
                    </button>
                    <button
                        aria-label="Fechar sacola"
                        className="hidden md:flex absolute right-2.5 2xl:right-5 size-11 rounded-full items-center justify-center text-sm pointer-events-auto cursor-pointer"
                        onClick={onClose}
                    >
                        <FontAwesomeIcon
                            icon={icons.faTimes}
                            className={`hidden md:block text-[var(--im-menu-text-soft,#374151)] hover:text-[var(--im-menu-text,#030712)] text-lg 2xl:text-xl duration-200`}
                        />
                    </button>

                    {step !== "cart" && (
                        <button
                            aria-label="Voltar"
                            className="hidden md:flex absolute left-5 size-11 rounded-full items-center justify-center text-xl pointer-events-auto cursor-pointer"
                            onClick={goBack}

                        >
                        <FontAwesomeIcon
                            icon={icons.faChevronDown}
                            className={`md:block duration-200 rotate-90`}
                        />
                        </button>
                    )}

                    <h1 className="text-[17px] 2xl:text-lg font-semibold ">
                        {step === "cart"
                            ? "SACOLA"
                            : step === "info"
                              ? isTableOrder
                                  ? "DETALHES"
                                  : "ENDEREÇO"
                              : "CHECKOUT"}
                    </h1>

                    {step === "cart" && (
                        <button
                            onClick={clearItems}
                            className="absolute right-5 2xl:left-8 md:right-auto 2xl:text-[1rem] md:left-5 cursor-pointer text-[var(--im-menu-link,#f14400)]  font-semibold text-[12px] pointer-events-auto"
                        >
                            Limpar
                        </button>
                    )}
                </div>

                <div className="w-full flex-1 min-h-0 overflow-clip">

                    <div
                        className="flex h-full transition-transform duration-300 overflow-hidden"
                        style={{
                            width: "300%",
                            transform:
                                step === "cart"
                                    ? "translateX(0%)"
                                    : step === "info"
                                        ? "translateX(-33.33%)"
                                        : "translateX(-66.66%)",
                        }}
                    >

                <div className="w-1/3 shrink-0 min-w-0 h-full min-h-0 px-4 2xl:px-8 overflow-y-auto pt-2 [&::-webkit-scrollbar]:!w-1" inert={step !== "cart"}>
                    <div className="flex items-center gap-3 mt-0.5 mb-4">
                        {restaurant?.logo_url && (
                            <Image
                                src={restaurant.logo_url}
                                alt=""
                                width={60}
                                height={60}
                                className="w-10 h-10 2xl:w-15 2xl:h-15 rounded-full object-cover"
                            />
                        )}

                        <div className="flex flex-col">
                            <span className="font-semibold text-md 2xl:text-lg">
                                {restaurant?.name}
                            </span>
                            <button
                                type="button"
                                onClick={onClose}
                                className="cursor-pointer text-[var(--im-menu-link,#f14400)] font-semibold text-[13px] 2xl:text-lg text-left"
                            >
                                Adicionar mais itens
                            </button>
                        </div>
                    </div>

                    {showMinimumOrderWarning &&
                        <WarningBox
                            icon={icons.faTriangleExclamation}
                            className="my-3 p-4 2xl:text-lg"
                        >
                            O pedido mínimo deste restaurante é de{" "}
                            <b>R$ {(restaurant.min_order_cents / 100)
                                .toFixed(2)
                                .replace(".", ",")}</b>
                        </WarningBox>
                    }

                    {items.map((it, cartIndex) => {
                        const freeItem = promotionResult?.free_items?.find(item => item.cart_index === cartIndex);
                        const lineTotal = promotionPrice(it) || it.unit_price_cents * it.qty;
                        const discountedTotal = Math.max(0, lineTotal - (freeItem?.discount_cents || 0));
                        const itemName = <RewardItemName name={it.name} isReward={it.is_reward} nameClassName="line-clamp-2 font-semibold text-[15px] leading-5 2xl:text-lg" />;
                        return (
                        <div
                            key={it.id}
                            className="flex items-center justify-between py-3 2xl:py-6 w-full"
                        >
                            <div className="flex min-w-0 items-center gap-3 2xl:gap-5">
                                <Image
                                    src={it.image || "/placeholders/item.png"}
                                    alt={it.name}
                                    width={80}
                                    height={80}
                                    className="w-14 h-14 shrink-0 2xl:w-20 2xl:h-20 rounded-xl object-cover"
                                />
                                <div className="min-w-0 [overflow-wrap:anywhere]">
                                    {it.pizza ? (
                                        <Tooltip text={it.name} showOnClick size="medium" parentClassName="!block" tooltipClassName="!z-[100]">
                                            <button type="button" className="block w-full cursor-help text-left">{itemName}</button>
                                        </Tooltip>
                                    ) : itemName}

                                    <p className="font-medium text-sm leading-5 2xl:text-base mt-[3px]">
                                        {freeItem ? <><span className="font-semibold text-[var(--im-menu-success-text,#15803d)]">{discountedTotal === 0 ? "GRÁTIS" : formatPrice(discountedTotal)}</span> <span className="font-normal text-[var(--im-menu-subtle,#9ca3af)] line-through text-xs">{formatPrice(it.unit_price_cents * it.qty)}</span></> : (it.promotion && it.promotion.value > 0) ? <><span className={"text-[var(--im-menu-success-text,#15b058)]"}>{formatPrice(promotionPrice(it) || it.unit_price_cents*it.qty)}</span> <span className={"font-normal text-[var(--im-menu-subtle,#9ca3af)] line-through text-xs"}>{formatPrice(it.unit_price_cents*it.qty)}</span></>
                                            : formatPrice(it.unit_price_cents*it.qty)
                                        }
                                    </p>

                                    {freeItem && discountedTotal > 0 && (
                                        <span className="mt-1 inline-block rounded-full bg-[var(--im-menu-success-bg,#f0fdf4)] px-2 py-1 text-xs font-semibold text-[var(--im-menu-success-text,#15803d)]">{freeItem.quantity}× GRÁTIS</span>
                                    )}

                                    {(it.selectedSubitems?.length > 0 || it.observation) && (
                                        <div className="text-[13px] leading-[18px] 2xl:text-sm text-[var(--im-menu-muted,#6b7280)] mt-1">
                                            {it.selectedSubitems?.map((s) => (
                                                <p key={s.subitemId}>+ {(s.quantity ?? 1) > 1 ? `${s.quantity}x ` : ""}{s.subitemName}</p>
                                            ))}
                                            {it.observation && (
                                                <p className="italic mt-1">Obs: {it.observation}</p>
                                            )}
                                        </div>
                                    )}
                                </div>
                            </div>

                            <QuantityStepper
                                compact
                                className="ml-2 max-md:-mr-2"
                                quantity={it.qty}
                                removeOnDecrease={it.qty === 1}
                                decreaseLabel={it.qty === 1 ? `Remover ${it.name}` : `Diminuir quantidade de ${it.name}`}
                                increaseLabel={`Aumentar quantidade de ${it.name}`}
                                onDecrease={() => it.qty > 1 ? changeQty(it.id, it.qty - 1) : removeItem(it.id)}
                                onIncrease={() => changeQty(it.id, it.qty + 1)}
                            />
                        </div>
                    );})}

                    <PromotionSummary promotion={promotionResult?.promotion} />
                    <div className="relative">
                        <CollapsibleContent id={`${cartContentId}-loyalty`} expanded={Boolean(showLoyaltyCard)} className="motion-safe:[transition-delay:0ms,75ms] motion-safe:[transition-duration:200ms,125ms]">
                            {showLoyaltyCard && (
                                <button type="button" onClick={handleLoyaltyClick} disabled={checkingReward}
                                    className={`mt-4 flex w-full cursor-pointer items-center gap-3 rounded-xl border border-[var(--im-menu-border,#e5e7eb)] bg-[var(--im-menu-soft,#f9fafb)] p-3 text-left ${upsells.length > 0 ? "mb-6" : ""}`}>
                                    <span className="flex shrink-0 -space-x-2">
                                        {loyaltyOffer.rewards.slice(0, 3).map(reward => reward.image
                                            ? <img key={reward.id} src={reward.image} alt="" className="size-9 rounded-lg border border-[var(--im-menu-surface,#fff)] object-cover" />
                                            : <span key={reward.id} className="grid size-9 place-items-center rounded-lg bg-[var(--im-menu-surface,#fff)] text-[var(--im-menu-link,#f14400)]"><FontAwesomeIcon icon={faGift} /></span>)}
                                    </span>
                                    <span className="min-w-0 flex-1 space-y-1">
                                        <span className="block text-sm font-medium">
                                            {redeemingReward ? "Você está resgatando uma recompensa"
                                                : rewardEarned ? "Você ganhou uma recompensa!"
                                                : loyaltyShortfall > 0 ? `Faltam ${formatPrice(loyaltyShortfall)} para ganhar 1 selo`
                                                : "Este pedido vale 1 selo"}
                                        </span>
                                        {!redeemingReward && !rewardEarned && currentStamps !== null && (
                                            <span className="flex items-center gap-2 text-xs">
                                                <progress aria-label="Progresso da fidelidade" value={currentStamps} max={loyaltyOffer.goal_count}
                                                    className="h-2 min-w-0 flex-1 appearance-none overflow-hidden rounded-full bg-[var(--im-menu-border,#e5e7eb)] [&::-webkit-progress-bar]:bg-[var(--im-menu-border,#e5e7eb)] [&::-webkit-progress-value]:bg-[var(--im-menu-action,#f14400)] [&::-moz-progress-bar]:bg-[var(--im-menu-action,#f14400)]" />
                                                {currentStamps}/{loyaltyOffer.goal_count}
                                            </span>
                                        )}
                                        <span className="block text-xs font-semibold text-[var(--im-menu-link,#f14400)]">{rewardEarned && !redeemingReward ? "Clique aqui para resgatar recompensa" : "Ver recompensa"}</span>
                                    </span>
                                </button>
                            )}
                        </CollapsibleContent>
                        <CollapsibleContent id={`${cartContentId}-add-items`} expanded={!showLoyaltyCard} className="motion-safe:[transition-duration:200ms,100ms]">
                            <div aria-hidden="true" className={`pt-6 text-[14px] 2xl:text-lg ${upsells.length > 0 ? "pb-10 md:pb-7" : "pb-20"}`}>
                                <div className="h-[1lh]" />
                            </div>
                            <button
                                type="button"
                                onClick={onClose}
                                className="absolute inset-x-0 top-6 cursor-pointer text-[var(--im-menu-link,#f14400)] font-semibold text-[14px] 2xl:text-lg w-full"
                            >
                                Adicionar mais itens
                            </button>
                        </CollapsibleContent>
                    </div>

                    {upsells.length > 0 && <CartSuggestions items={upsells} onSelect={onSelectItem} />}

                </div>

                <form className={`w-1/3 shrink-0 min-w-0 h-full min-h-0 px-4 overflow-y-auto pt-4 pb-4 md:pb-32 2xl:pb-10 2xl:px-8 ${showPickupOption ? "[scrollbar-gutter:stable]" : ""}`} autoComplete="on" inert={step !== "info"}>
                    {(visitedInfo || step !== "cart") && (isTableOrder ? (
                        <>
                            <div className="space-y-3">
                                {tableOrder?.requiresTableSelection ? (
                                    <Dropdown
                                        label="Mesa"
                                        value={selectedTableId || ""}
                                        onChange={(event) =>
                                            onTableChange?.(event.target.value)
                                        }
                                        options={[
                                            {
                                                value: "",
                                                label: "Selecione sua mesa",
                                            },
                                            ...(tableOrder.tables || []).map(
                                                (table) => ({
                                                    value: table.id,
                                                    label: table.name,
                                                })
                                            ),
                                        ]}
                                    />
                                ) : (
                                    <Input
                                        label="Mesa"
                                        value={
                                            selectedTableName ||
                                            tableOrder?.tableName ||
                                            ""
                                        }
                                        readOnly
                                        locked
                                        className="md:text-sm"
                                    />
                                )}

                                <Input
                                    autoComplete="name"
                                    label="Nome"
                                    placeholder="Rafael"
                                    value={nome}
                                    onChange={(event) =>
                                        setField("nome", event.target.value)
                                    }
                                    className="2xl:text-lg md:text-sm"
                                />
                            </div>
                            <CheckoutPriceSummary
                                subtotalCents={subtotalCents}
                                totalCents={(promotionResult?.total_cents ?? subtotalCents) + serviceFeeAmount}
                                promotion={appliedPromotion}
                                serviceFeeRow={serviceFeeRow}
                            />
                        </>
                    ) : (
                        <>
                    <CheckoutCustomerFields
                        restaurantId={String(restaurant.id)}
                        requiresFiscalCpf={deliveryNeedsCpf && !isPickup}
                        reserveFiscalCpfSpace={showPickupOption && deliveryNeedsCpf}
                    />
                    {deliveryDisabled && (
                        <div className="mb-5 rounded-xl border border-[var(--im-menu-border,#e5e7eb)] bg-[var(--im-menu-soft,#f9fafb)] p-4">
                            <p className="font-semibold text-md 2xl:text-lg">{restaurant.name} aceita apenas retiradas.</p>
                            {formattedRestaurantAddress && (
                                <p className="mt-1 text-sm text-[var(--im-menu-muted,#6b7280)] 2xl:text-base">{formattedRestaurantAddress}</p>
                            )}
                        </div>
                    )}
                    {showPickupOption && (
                        <PickupOption address={pickupAddress} checked={isPickup} onChange={handlePickupChange} />
                    )}

                    {missingDeliveryOrigin && (
                        <WarningBox
                            role="alert"
                            icon={icons.faTriangleExclamation}
                            className="mt-2 mb-8 p-4 2xl:text-lg"
                        >
                            A entrega está indisponível porque o endereço da loja não foi configurado. O restaurante pode corrigir isso na aba <strong>Tempo e Taxa → Endereço do restaurante</strong>.
                        </WarningBox>
                    )}
                    {!deliveryDisabled && (
                    <fieldset
                        disabled={isPickup || missingDeliveryOrigin}
                        className={`motion-safe:transition-opacity motion-safe:duration-250 motion-safe:ease-out ${isPickup || missingDeliveryOrigin ? "pointer-events-none opacity-40" : "opacity-100"}`}
                    >
                        <CheckoutDeliveryFields delivery={deliveryAddress} warningAfterFields={showPickupOption} />
                    </fieldset>
                    )}

                        </>
                    ))}
                </form>

                <div className="w-1/3 shrink-0 min-w-0 h-full min-h-0 px-4 overflow-y-auto pt-4 pb-6 md:pb-32 2xl:px-8" inert={step !== "checkout"}>
                    {(visitedCheckout || step === "checkout") && <>
                        {hasSchedulingChoice && (
                            <div
                                className={`relative grid transition-all duration-300 ease-out ${scheduleDropdownOpen ? "z-[90]" : "z-auto"} ${
                                    showSchedulePicker
                                        ? "mb-6 grid-rows-[1fr] translate-y-0 opacity-100"
                                        : "mb-0 grid-rows-[0fr] -translate-y-2 opacity-0 pointer-events-none"
                                }`}
                            >
                                <div className={showSchedulePicker ? "overflow-visible" : "overflow-hidden"}>
                                    <div
                                        data-ui="checkout-scheduling"
                                        className="rounded-xl border border-[var(--im-menu-success-border,#bbf7d0)] bg-[var(--im-menu-success-bg,#f0fdf4)] p-4"
                                        style={{
                                            backgroundColor: "var(--im-menu-soft, #f0fdf4)",
                                            borderColor: "var(--im-menu-border, #bbf7d0)",
                                        }}
                                    >
                                        <div className="flex items-start justify-between gap-3">
                                            <div>
                                                <h2 className="font-semibold text-md 2xl:text-lg">
                                                    Pedido agendado
                                                </h2>
                                                <p className="mt-1 text-sm text-[var(--im-menu-success-text,#166534)] 2xl:text-base">
                                                    {allowFutureScheduling
                                                        ? `Escolha o dia e horário para ${isPickup ? "retirar" : "receber"} seu pedido.`
                                                        : `Escolha o horário para ${isPickup ? "retirar" : "receber"} seu pedido hoje.`}
                                                </p>
                                            </div>
                                            {!mustSchedule && (
                                                <button
                                                    type="button"
                                                    aria-label="Cancelar agendamento"
                                                    onClick={() => {
                                                        setScheduleDropdownOpen(false);
                                                        setShowOptionalSchedule(false);
                                                        setField("scheduled_for", null);
                                                        setScheduleDate(todayInput);
                                                    }}
                                                    className="flex h-7 w-7 shrink-0 cursor-pointer items-center justify-center rounded-full text-[var(--im-menu-success-text,#166534)] transition hover:bg-[var(--im-menu-success-raised,#dcfce7)]"
                                                >
                                                    <FontAwesomeIcon icon={icons.faTimes} />
                                                </button>
                                            )}
                                        </div>

                                        {allowFutureScheduling && (
                                            <div className="mt-4">
                                                <div className="mb-1.5 flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-[var(--im-menu-success-text,#166534)]">
                                                    <FontAwesomeIcon icon={faCalendarDays} />
                                                    Dia
                                                </div>
                                                <Dropdown
                                                    custom
                                                    aria-label="Dia do agendamento"
                                                    value={scheduleDate}
                                                    options={availableScheduleDates}
                                                    onChange={(event) => {
                                                        setShowOptionalSchedule(true);
                                                        setScheduleDate(event.target.value || todayInput);
                                                        setField("scheduled_for", null);
                                                        setScheduleDropdownOpen(false);
                                                    }}
                                                    className="!rounded-xl !border-[var(--im-menu-border,#bbf7d0)] !bg-[var(--im-menu-soft,#ffffff)] !py-3 !text-sm !font-medium hover:!border-[var(--im-menu-success-border,#86efac)] focus:!border-[var(--im-menu-success-border,#4ade80)] 2xl:!text-lg"
                                                    chevronClassName="!text-[var(--im-menu-success-text,#15803d)]"
                                                />
                                            </div>
                                        )}

                                        {scheduledOptions.length > 0 ? (
                                            <div className="relative mt-3">
                                                <button
                                                    type="button"
                                                    aria-haspopup="listbox"
                                                    aria-expanded={scheduleDropdownOpen}
                                                    onClick={() => setScheduleDropdownOpen((open) => !open)}
                                                    className="flex w-full cursor-pointer items-center justify-between rounded-xl border border-[var(--im-menu-success-border,#bbf7d0)] bg-[var(--im-menu-surface,#fff)] px-3 py-3 text-sm font-medium text-[var(--im-menu-text-soft,#1f2937)] outline-none transition hover:border-[var(--im-menu-success-border,#86efac)] focus:border-[var(--im-menu-success-border,#4ade80)] 2xl:text-lg"
                                                >
                                                    <span className="flex items-center gap-3">
                                                        <FontAwesomeIcon icon={icons.faClock} className="text-[var(--im-menu-success-text,#15803d)]" />
                                                        {preorderOnly && !scheduled_for ? "Selecione um horário" : selectedScheduledOption?.label}
                                                    </span>
                                                    <FontAwesomeIcon
                                                        icon={icons.faChevronDown}
                                                        className={`text-xs text-[var(--im-menu-success-text,#15803d)] transition-transform duration-200 ${scheduleDropdownOpen ? "rotate-180" : ""}`}
                                                    />
                                                </button>

                                                <div
                                                    className={`absolute left-0 right-0 top-full z-[100] mt-2 origin-top overflow-hidden rounded-xl border bg-[var(--im-menu-surface,#fff)] shadow-lg transition-all duration-200 ease-out ${
                                                        scheduleDropdownOpen
                                                            ? "max-h-56 translate-y-0 scale-y-100 border-[var(--im-menu-success-border,#dcfce7)] opacity-100"
                                                            : "pointer-events-none max-h-0 -translate-y-1 scale-y-95 border-transparent opacity-0"
                                                    }`}
                                                >
                                                    <div className="max-h-56 overflow-y-auto p-1.5">
                                                        {scheduledOptions.map((option) => {
                                                            const selected = option.value === selectedScheduledOption?.value;
                                                            return (
                                                                <button
                                                                    key={option.value}
                                                                    type="button"
                                                                    role="option"
                                                                    aria-selected={selected}
                                                                    onClick={() => {
                                                                        setField("scheduled_for", option.value);
                                                                        setScheduleDropdownOpen(false);
                                                                    }}
                                                                    className={`flex w-full cursor-pointer items-center gap-3 rounded-lg px-3.5 py-2.5 text-left text-sm font-medium transition 2xl:text-base ${
                                                                        selected
                                                                            ? "bg-[var(--im-menu-success-bg,#f0fdf4)] text-[var(--im-menu-success-text,#166534)]"
                                                                            : "text-[var(--im-menu-text-soft,#374151)] hover:bg-[var(--im-menu-raised,#f9fafb)]"
                                                                    }`}
                                                                >
                                                                    <FontAwesomeIcon
                                                                        icon={icons.faClock}
                                                                        className={selected ? "text-[var(--im-menu-success-text,#15803d)]" : "text-[var(--im-menu-subtle,#9ca3af)]"}
                                                                    />
                                                                    {option.label}
                                                                </button>
                                                            );
                                                        })}
                                                    </div>
                                                </div>
                                            </div>
                                        ) : (
                                            <p className="mt-3 rounded-lg bg-[var(--im-menu-surface,#fff)] px-4 py-3 text-sm text-[var(--im-menu-muted,#6b7280)]">
                                                {preorderOnly ? "Não há horários disponíveis para este dia." : "O restaurante não possui horários disponíveis neste dia."}
                                            </p>
                                        )}
                                    </div>
                                </div>
                            </div>
                        )}

                        <div className="mb-4 flex items-center justify-between gap-3">
                            <h2 className="font-semibold text-md 2xl:text-lg">
                                Pagamento
                            </h2>
                            {!mustSchedule && hasSchedulingChoice && !showSchedulePicker && (
                                <button
                                    type="button"
                                    onClick={() => {
                                        setShowOptionalSchedule(true);
                                        if (scheduledOptions[0]) {
                                            setField("scheduled_for", scheduledOptions[0].value);
                                        }
                                    }}
                                    className="inline-flex cursor-pointer items-center gap-2 text-sm font-medium text-[var(--im-menu-link,#f14400)] transition hover:opacity-75 2xl:text-base"
                                >
                                    <FontAwesomeIcon icon={faCalendarDays} />
                                    Agendar meu pedido
                                </button>
                            )}
                        </div>

                        <div className="flex flex-col gap-3 mb-5 2xl:text-lg">
                            {availablePaymentOptions.map((option) => (
                                <div key={option.value}>
                                    <button
                                        type="button"
                                        className={`w-full border cursor-pointer p-3 rounded-xl duration-200 text-left flex items-center gap-3 ${
                                            pagamento === option.value
                                                ? "border-[var(--im-menu-action,#f14400)]"
                                                : "border-[var(--im-menu-border,#d1d5db)]"
                                        }`}
                                        onClick={() => setField("pagamento", option.value)}
                                    >
                                        <FontAwesomeIcon icon={option.icon} />
                                        {option.label}
                                    </button>

                                    {option.value === "dinheiro" && (
                                        <div
                                            aria-hidden={pagamento !== "dinheiro"}
                                            className={`overflow-hidden transition-all duration-300 ease-out ${
                                                pagamento === "dinheiro"
                                                    ? "max-h-28 opacity-100 translate-y-0 mt-3"
                                                    : "max-h-0 opacity-0 -translate-y-1 mt-0 pointer-events-none"
                                            }`}
                                        >
                                            <Input
                                                label="Troco para quanto?"
                                                placeholder="50,00"
                                                value={troco}
                                                inputMode="decimal"
                                                icon="R$"
                                                tabIndex={pagamento === "dinheiro" ? 0 : -1}
                                                onChange={(e) => setField("troco", e.target.value)}
                                                className="2xl:text-lg"
                                            />
                                        </div>
                                    )}
                                </div>
                            ))}
                        </div>

                        {pagamento === "pix" &&
                            Math.max(
                                items.reduce((acc, i) => acc + (promotionPrice(i) || i.total_cents), 0) +
                                (effectiveDeliveryFeeCents ?? 0) -
                                (coupon_discount_cents ? Number(coupon_discount_cents) : 0) - (promotionResult?.promotion?.discount_cents || 0) + serviceFeeAmount,
                                0
                            ) < 100 && (
                            <WarningBox
                                icon={icons.faTriangleExclamation}
                                className="mb-5 p-4 2xl:text-lg"
                            >
                                O valor mínimo para PIX Online é R$1,00.
                            </WarningBox>
                        )}

                        {showDiscountInput && (<div className="mb-6">
                            <Input
                                readOnly={!!selectedCouponCode && !!coupon_discount_cents}
                                locked={!!selectedCouponCode && !!coupon_discount_cents}
                                label="Cupom de desconto"
                                placeholder="EX: PROMO10"
                                defaultValue={selectedCouponCode || ""}
                                onChange={(e) => {
                                    const v = e.target.value.toUpperCase();

                                    if (couponDebounceRef.current) {
                                        clearTimeout(couponDebounceRef.current);
                                    }

                                    couponDebounceRef.current = window.setTimeout(() => {
                                        setField("coupon_code", v);
                                    }, 500);
                                }}
                                className="2xl:text-lg"
                                icon={<FontAwesomeIcon icon={icons.faEdit} className={"cursor-pointer"} onClick={() => {selectedCouponCode = null; setField("coupon_code", null); setField("coupon_discount_cents", null); console.log(selectedCouponCode)}} />}
                                iconPosition={"right"}
                            />
                        </div>)}

                        <CheckoutPriceSummary
                            subtotalCents={subtotalCents}
                            totalCents={deliveryTotalCents + serviceFeeAmount}
                            promotion={remainingPromotion}
                            serviceFeeRow={!isTableOrder && serviceFeeRow}
                            fulfillmentRow={(
                                <div className="flex justify-between text-[15px] mb-2 has-[+[data-ui=service-fee-row]]:mb-0 2xl:text-lg">
                                    <span>{isPickup ? "Retirada" : "Taxa de entrega"}</span>
                                    <span className="flex items-baseline gap-2">
                                        {effectiveDeliveryFeeCents !== null && deliveryFeeAfterPromotion !== null && deliveryFeeAfterPromotion < effectiveDeliveryFeeCents && (
                                            <del className="text-xs text-[var(--im-menu-muted,#4b5563)] 2xl:text-sm">
                                                <span className="sr-only">Taxa original </span>
                                                {formatPrice(effectiveDeliveryFeeCents)}
                                            </del>
                                        )}
                                        {deliveryFeeAfterPromotion === null
                                            ? "—"
                                            : deliveryBenefit && deliveryFeeAfterPromotion === 0
                                                ? <span className="font-semibold text-[var(--im-menu-success-text,#15803d)]">Grátis</span>
                                                : formatPrice(deliveryFeeAfterPromotion)}
                                    </span>
                                </div>
                            )}
                            couponRow={coupon_code && coupon_discount_cents ? (
                                <div className="flex justify-between text-[15px] mb-2 has-[+[data-ui=service-fee-row]]:mb-0 2xl:text-lg border-t border-[var(--im-menu-border,#e5e7eb)] pt-2">
                                    <span>Cupom: {coupon_code}</span>
                                    <span>- R$ {formatPriceNoRS(coupon_discount_cents)}</span>
                                </div>
                            ) : null}
                        />
                    </>}
                </div>
                    </div>
                </div>

            </ModalMobile>
        </div>

    );
}
