// app/[slug]/CartModal.tsx
"use client";
import { createMenuRequestCache } from "@/lib/menu/requestCache";
import { getMenuItemImageUrl, menuImageVariantUrl } from "@/lib/menu/itemImages";
import CheckoutCustomerFields from "@/components/costumer/CheckoutCustomerFields";
import { getOrderScheduleDate, getOrderScheduleOptions, getSameDayOrderEarliestAt } from "@/lib/menu/orderAvailability";

import PromotionSummary from "@/components/costumer/PromotionSummary";
import { faGift } from "@fortawesome/free-solid-svg-icons";
import type { LoyaltyOffer } from "@/lib/types/types";
import { useHistoryStore } from "@/lib/stores/costumer/historyStore";
import type { PromotionResult } from "@/lib/promotions/automatic";

import { useEffect, useState, useRef, useMemo } from "react";
import Image from "next/image";
import { useCartStore } from "@/lib/stores/costumer/cartStore";
import { useCheckoutStore } from "@/lib/stores/costumer/checkoutStore";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import { icons } from "@/lib/utils/fontawesome";
import { faPix } from "@fortawesome/free-brands-svg-icons"
import { faCalendarDays } from "@fortawesome/free-solid-svg-icons";
import Input from "@/components/ui/Input";
import NeighborhoodInput from "@/components/costumer/NeighborhoodInput";
import Dropdown from "@/components/ui/Dropdown";
import ModalMobile from "@/components/ui/HybridModal";
import WarningBox from "@/components/ui/WarningBox";
import Toast from "@/components/ui/Toast";
import Loader from "@/components/ui/Loader";
import {fetchAddressByCEP, fetchCoordinates, fetchAddressByCoordinates, type GeoAddress} from "@/lib/api/geocoding";
import {formatPriceNoRS, formatPrice, promotionPrice} from "@/lib/utils/formatPrice";
import { supabase } from "@/lib/database/supabaseClient";
import { MenuItemType } from "@/components/restaurant-owner/cardapio/MenuItemRow";
import { Item, type ItemsByCategory } from "@/lib/types/types";
import { rankAutomaticUpsells, type AutomaticUpsellRecommendations } from "@/lib/upsell/recommendations";
import { MenuDisplayPrice } from "./StartingPriceLabels";
import type { QrTableMenuContext } from "@/lib/qr-table/types";
import { findCheckoutDeliveryTier, getCheckoutDeliveryDistanceKm, getCheckoutFulfillment } from "@/lib/delivery/restaurantLocation";
import {
    findSimilarNeighborhoodDeliveryRule,
    normalizeNeighborhoodName,
    type NeighborhoodDeliveryRule,
} from "@/lib/delivery/neighborhood";
import { CARD_AT_DELIVERY_LABELS, CARD_AT_DELIVERY_METHODS, cardAtDeliveryLabel, isCardAtDeliveryMethod, normalizeAllowedPaymentMethods } from "@/lib/payments/deliveryMethods";

import OrderCreditForm from "@/components/payments/OrderCreditForm";

const PAYMENT_OPTIONS = [
    {
        value: "pix",
        label: "Pix (Online)",
        icon: faPix,
    },
    { value: "credito-online", label: "Crédito (Online)", icon: icons.faCreditCard },
    {
        value: "pix-entrega",
        label: "Pix (Na entrega)",
        icon: faPix,
    },
    {
        value: "dinheiro",
        label: "Dinheiro",
        icon: icons.faMoneyBill,
    },
    ...CARD_AT_DELIVERY_METHODS.map(value => ({
        value,
        label: CARD_AT_DELIVERY_LABELS[value],
        icon: icons.faCreditCard,
    })),
];

const scheduleDateLabel = new Intl.DateTimeFormat("pt-BR", {
    timeZone: "UTC",
    weekday: "short",
    day: "2-digit",
    month: "2-digit",
});

function isCitywideCep(address: GeoAddress | null) {
    return Boolean(address && !address.street?.trim() && !address.neighborhood?.trim());
}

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

export default function CartModal({
                                       onClose,
                                       restaurant,
    catalogItemsByCategory,
    selectedCouponCode, onSelectItem, tableOrder, selectedTableId,
    selectedTableName, onTableChange, promotionResult, neighborhoodDeliveryRules, smallCityMode = false, requiresSchedule = false, manuallyClosedToday: closedToday, loyaltyOffer, onOpenLoyalty, deliveryCpfRequired = false
                                   }: {
    promotionResult?: PromotionResult;
    loyaltyOffer?: LoyaltyOffer | null;
    onOpenLoyalty?: () => void;
    requiresSchedule?: boolean;
    deliveryCpfRequired?: boolean;
    manuallyClosedToday: boolean;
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
    const normalizedNeighborhood = normalizeNeighborhoodName(bairro);
    const unknownNeighborhood = neighborhoodMode && Boolean(normalizedNeighborhood) &&
        !neighborhoodDeliveryRules.some((rule) =>
            [rule.neighborhood, ...(rule.aliases || [])]
                .map(normalizeNeighborhoodName)
                .includes(normalizedNeighborhood)
        );
    const neighborhoodAddressHint = neighborhoodMode
        ? " (Verifique se o bairro está escrito corretamente)"
        : "";

    const [openModal, setOpenModal] = useState(false);
    const [visitedInfo, setVisitedInfo] = useState(false);
    const [visitedCheckout, setVisitedCheckout] = useState(false);

    useEffect(() => {
        if (step !== "cart") setVisitedInfo(true);
        if (step === "checkout") setVisitedCheckout(true);
    }, [step]);

    const [deliveryFeeCents, setDeliveryFeeCents] = useState<number | null>(null);
    const [loadingCepLookup, setLoadingCepLookup] = useState(false);
    const [cepDebounceTimer, setCepDebounceTimer] = useState<number | null>(null);
    const [addressError, setAddressError] = useState<string | null>(null);
    const showAddressWarning = useCheckoutStore(s => s.showAddressWarning);
    const [cepLocationError, setCepLocationError] = useState(false);
    const [citywideAddressError, setCitywideAddressError] = useState(false);
    const cepLookupRef = useRef<{
        cep: string;
        result: ReturnType<typeof fetchAddressByCEP>;
        address?: GeoAddress;
    } | null>(null);
    const citywideGeocodeRef = useRef<{ address: string; result: ReturnType<typeof fetchCoordinates> } | null>(null);
    const [showNoGeolocationToast, setShowNoGeolocationToast] = useState(false);
    const cepTrigger = useCheckoutStore((s) => s.cepTrigger);
    const [loadingUseMyLocation, setLoadingUseMyLocation] = useState(false);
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
            if (value === todayInput) {
                return getOrderScheduleOptions(availability, value, now, manuallyClosedToday, earliestSameDayAt).length > 0;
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

    const formattedRestaurantAddress = restaurantAddress
        ? [
            [restaurantAddress.street, restaurantAddress.number].filter(Boolean).join(", "),
            restaurantAddress.neighborhood,
            [restaurantAddress.city, restaurantAddress.state].filter(Boolean).join(" - "),
            restaurantAddress.cep ? `CEP ${restaurantAddress.cep}` : null,
        ].filter(Boolean).join(" • ")
        : "";

    function getDeliveryTiers() {
        try {
            if (!restaurant) return null;
            const raw = restaurant.delivery_fee_json;
            if (!raw) return null;
            if (typeof raw === "string") return JSON.parse(raw);
            return raw;
        } catch (e) {
            return null;
        }
    }

    const missingDeliveryRanges = !neighborhoodMode && !isTableOrder && !isPickup && (() => {
        const configured = getDeliveryTiers();
        const ranges = Array.isArray(configured)
            ? configured
            : Array.isArray(configured?.entrega) ? configured.entrega : [];
        return ranges.length === 0;
    })();
    const missingNeighborhoods = neighborhoodMode && !isTableOrder && !isPickup &&
        !neighborhoodDeliveryRules?.some((rule) => Boolean(normalizeNeighborhoodName(rule.neighborhood)));
    const missingDeliveryConfig = missingDeliveryRanges || missingNeighborhoods;

    function computeFeeFromTiers(distanceKm: number, tiersAny: any): number | null {
        const tier = findCheckoutDeliveryTier(distanceKm, tiersAny);
        return tier ? Number(tier.fee_cents) : null;
    }

    function lookupCep(cep: string, refresh = false) {
        if (!refresh && cepLookupRef.current?.cep === cep) return cepLookupRef.current.result;
        const result = fetchAddressByCEP(cep).then(address => {
            const lookup = cepLookupRef.current;
            if (lookup?.result === result) {
                if (address) lookup.address = address;
                else cepLookupRef.current = null;
            }
            return address;
        });
        cepLookupRef.current = { cep, result };
        return result;
    }

    async function recalcDeliveryFeeFromAddress() {
        if (isTableOrder) return;
        const st = useCheckoutStore.getState() as any;
        if (pickupRequired || st.is_pickup) {
            setDeliveryFeeCents(0);
            setField("delivery_fee_cents", "0");
            setField("delivery_time_minutes", null);
            return;
        }

        setField("showAddressWarning", false);
        setCepLocationError(false);
        setCitywideAddressError(false);
        if (missingDeliveryOrigin || missingDeliveryRanges) {
            setDeliveryFeeCents(null);
            setField("delivery_fee_cents", null);
            setField("delivery_time_minutes", null);
            return;
        }

        if (smallCityMode) {
            if (!String(st.rua || "").trim() || !String(st.bairro || "").trim() || !String(st.numero || "").trim()) {
                setDeliveryFeeCents(null);
                setField("delivery_fee_cents", false);
                setField("delivery_time_minutes", null);
                return;
            }
            const targetNeighborhood = normalizeNeighborhoodName(st.bairro);
            const matchedRule = neighborhoodDeliveryRules?.find(rule =>
                [rule.neighborhood, ...(rule.aliases || [])]
                    .some(name => normalizeNeighborhoodName(name) === targetNeighborhood)
            );
            if (!matchedRule) {
                setDeliveryFeeCents(null);
                setField("delivery_fee_cents", null);
                setField("delivery_time_minutes", null);
                return;
            }
            setDeliveryFeeCents(matchedRule.fee_cents);
            setField("delivery_fee_cents", String(matchedRule.fee_cents));
            setField("delivery_time_minutes", String(matchedRule.time_minutes));
            return;
        }

        if (
            !st.cep ||
            !st.rua ||
            !st.bairro ||
            !st.cidade ||
            !st.estado ||
            !st.numero
        ) {
            setDeliveryFeeCents(null);
            setField("delivery_fee_cents", null);
            setField("delivery_time_minutes", null);
            return;
        }

        const fullAddress = `${st.rua}, ${st.numero}, ${st.bairro}, ${st.cidade} - ${st.estado}, ${st.cep}, Brasil`;

        const restLat = Number(restaurant.latitude);
        const restLon = Number(restaurant.longitude);
        const tiers = getDeliveryTiers();
        const citywideCep = isCitywideCep(await lookupCep(st.cep.replace(/\D/g, "")));
        const geocode = () => fetchCoordinates(fullAddress, (point) => {
            const distance = getCheckoutDeliveryDistanceKm(neighborhoodMode, restLat, restLon, point.latitude, point.longitude);
            const fee = computeFeeFromTiers(distance, tiers);
            return fee !== null && Number.isFinite(fee);
        }, {
            origin: { latitude: restLat, longitude: restLon },
            acceptsRange: ({ min, max }) => {
                const nearest = findCheckoutDeliveryTier(min, tiers);
                const farthest = findCheckoutDeliveryTier(max, tiers);
                return nearest !== null && farthest !== null &&
                    Number(nearest.radius_km) === Number(farthest.radius_km) &&
                    Number.isFinite(Number(farthest.fee_cents));
            },
        }, citywideCep);

        let coordinates = citywideGeocodeRef.current?.address === fullAddress
            ? citywideGeocodeRef.current.result
            : null;
        if (!citywideCep || !coordinates) {
            coordinates = geocode();
            if (citywideCep) {
                citywideGeocodeRef.current = { address: fullAddress, result: coordinates };
            }
        }
        const coords = await coordinates;
        if (citywideGeocodeRef.current?.result === coordinates) citywideGeocodeRef.current = null;

        const latest = useCheckoutStore.getState() as any;
        const latestFullAddress = `${latest.rua}, ${latest.numero}, ${latest.bairro}, ${latest.cidade} - ${latest.estado}, ${latest.cep}, Brasil`;
        if (fullAddress !== latestFullAddress || (citywideCep && latest.is_pickup)) return;

        if (!coords) {
            if (citywideCep) setCitywideAddressError(true);
            setDeliveryFeeCents(null);
            setField("delivery_fee_cents", null);
            setField("delivery_time_minutes", null);
            setCepLocationError(true);
            return;
        }

        if (!neighborhoodMode && (Number.isNaN(restLat) || Number.isNaN(restLon))) {
            setCepLocationError(true);
            return;
        }

        const distKm = getCheckoutDeliveryDistanceKm(
            neighborhoodMode,
            restLat,
            restLon,
            coords.latitude,
            coords.longitude
        );

        const fee = computeFeeFromTiers(distKm, tiers);

        if (fee === null) {
            setDeliveryFeeCents(null);
            setField("delivery_fee_cents", null);
            setField("delivery_time_minutes", null);
            return;
        }

        setDeliveryFeeCents(fee);
        setField("delivery_fee_cents", String(fee));

        const matchedTime = Array.isArray(tiers)
            ? findCheckoutDeliveryTier(distKm, tiers)?.time_minutes ?? null
            : null;

        if (matchedTime !== null) {
            setField("delivery_time_minutes", String(matchedTime));
        }
        return true;
    }

    async function handleCepInput(value: string, onCitywideSuccess?: () => void) {
        if (isPickup || isTableOrder || missingDeliveryOrigin) return;
        setCepLocationError(false);
        setCitywideAddressError(false);
        setContinueBlocked(true)

        const cleanCep = value.replace(/\D/g, "");
        const previousLookup = cepLookupRef.current;
        const knownStreetCep = previousLookup?.cep === cleanCep &&
            previousLookup.address && !isCitywideCep(previousLookup.address);
        const resetCep = !onCitywideSuccess || knownStreetCep;
        if (smallCityMode) {
            // Typing or clearing an optional CEP must not erase the manual address.
            useCheckoutStore.setState({ cep: cleanCep } as any);
            if (cleanCep.length !== 8) {
                setContinueBlocked(false);
                return;
            }
        } else {
            if (resetCep) setField("cep", cleanCep);
            if (cleanCep.length !== 8) return;
        }

        if (cepDebounceTimer) clearTimeout(cepDebounceTimer);

        const timer = window.setTimeout(async () => {
            setLoadingCepLookup(true);
            try {
                const addr = await lookupCep(cleanCep, Boolean(onCitywideSuccess && knownStreetCep));
                if (useCheckoutStore.getState().cep.replace(/\D/g, "") !== cleanCep) return;

                const citywideCep = !smallCityMode && isCitywideCep(addr);
                if (!resetCep && !citywideCep) setField("cep", cleanCep);
                if (!addr) {
                    setCepLocationError(true);
                    if (!smallCityMode) setField("delivery_fee_cents", null);
                    return;
                }

                const matchedNeighborhood = neighborhoodMode
                    ? findSimilarNeighborhoodDeliveryRule(
                          neighborhoodDeliveryRules || [],
                          addr.neighborhood,
                          addr.city,
                          addr.state
                      )
                    : null;

                if (!citywideCep) {
                    setField("rua", addr.street);
                    setField(
                        "bairro",
                        matchedNeighborhood?.neighborhood || addr.neighborhood
                    );
                }
                setField("cidade", addr.city);
                setField("estado", addr.state);

                if (onCitywideSuccess && citywideCep) {
                    const feeReady = await recalcDeliveryFeeFromAddress();
                    const checkout = useCheckoutStore.getState();
                    if (feeReady && checkout.step === "info" && checkout.nome && checkout.celular) {
                        onCitywideSuccess();
                    }
                } else {
                    void recalcDeliveryFeeFromAddress();
                }
            } catch (error) {
                console.error("CEP lookup failed:", error);
                setCepLocationError(true);
                if (!smallCityMode) setField("delivery_fee_cents", null);
            } finally {
                setLoadingCepLookup(false);
                setContinueBlocked(false)
            }
        }, 600);

        setCepDebounceTimer(timer);
    }

    useEffect(() => {
        if (isTableOrder || isPickup) return;
        if (missingDeliveryOrigin) {
            void recalcDeliveryFeeFromAddress();
            return;
        }
        if (smallCityMode && (!rua || !bairro || !numero)) {
            setDeliveryFeeCents(null);
            setField("delivery_fee_cents", false);
            setField("delivery_time_minutes", null);
            return;
        }
        if (!smallCityMode && (cep.replace(/\D/g, "").length !== 8 || !rua || !bairro || !numero)) return;

        setDeliveryFeeCents(null);
        setField("delivery_fee_cents", false);
        setField("delivery_time_minutes", null);

        const timer = window.setTimeout(() => {
            void recalcDeliveryFeeFromAddress();
        }, 400);

        return () => window.clearTimeout(timer);
    }, [cep, rua, bairro, numero, isPickup, isTableOrder, missingDeliveryOrigin, smallCityMode, neighborhoodDeliveryRules]);

    async function handleUseMyLocation() {
        if (isPickup || isTableOrder || missingDeliveryOrigin) return;
        if (!("geolocation" in navigator)){
            console.log("no geo")
            setShowNoGeolocationToast(true)
            return;
        }

        setContinueBlocked(true)
        setField("showAddressWarning", false);
        setCepLocationError(false)
        setLoadingUseMyLocation(true)

        navigator.geolocation.getCurrentPosition(
            async (pos) => {
                try {
                    const lat = pos.coords.latitude;
                    const lon = pos.coords.longitude;

                    setField("lat", String(lat));
                    setField("lon", String(lon));

                    const addr = await fetchAddressByCoordinates(lat, lon);
                    if (neighborhoodMode && !smallCityMode && !addr) {
                        setShowNoGeolocationToast(true);
                        return;
                    }

                    if (addr) {
                        if (addr.cep) setField("cep", addr.cep);
                        if (addr.street) setField("rua", addr.street);
                        if (addr.number) setField("numero", addr.number);
                        if (addr.neighborhood) setField("bairro", addr.neighborhood);
                        if (addr.city) setField("cidade", addr.city);
                        if (addr.state) setField("estado", addr.state);
                    }

                    if (smallCityMode) {
                        await recalcDeliveryFeeFromAddress();
                    } else {
                        const restLat = Number(restaurant.latitude);
                        const restLon = Number(restaurant.longitude);

                        if (neighborhoodMode || (!Number.isNaN(restLat) && !Number.isNaN(restLon))) {
                        const distKm = getCheckoutDeliveryDistanceKm(neighborhoodMode, restLat, restLon, lat, lon);
                        const fee = computeFeeFromTiers(distKm, getDeliveryTiers());

                        if (fee !== null) {
                            setDeliveryFeeCents(fee);
                            setField("delivery_fee_cents", String(fee));
                        }
                        }
                    }
                } catch (err) {
                    console.error("Failed to use location", err);
                    setShowNoGeolocationToast(true)
                } finally {
                    setLoadingUseMyLocation(false);
                    setContinueBlocked(false)
                }
            },
            (error) => {
                console.error("Geolocation error", error);
                setShowNoGeolocationToast(true)
                setLoadingUseMyLocation(false);
            },
            { enableHighAccuracy: true, timeout: 10000 }
        );

    }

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
        requestAnimationFrame(() => setOpenModal(true));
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

    const closeWithAnimation = () => {
        setOpenModal(false);
        setTimeout(() => {
            setStep("cart");
            onClose();
        }, 200);
    };

    const goBack = () => {
        if (step === "info") setStep("cart");
        else if (step === "checkout") setStep("info");
        else closeWithAnimation();
    };

    function clearItems() {
        clear();
        setTimeout(closeWithAnimation, 150);
    }

    function formatCep(v: string) {
        v = v.replace(/\D/g, "");
        if (v.length > 5) return v.slice(0, 5) + "-" + v.slice(5, 8);
        return v;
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

    const availablePaymentOptions = PAYMENT_OPTIONS.filter((option) =>
        allowedPaymentMethods.includes(option.value)
    );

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

    const currentStamps = useHistoryStore(state => state.restaurantId === String(restaurant.id)
        ? state.loyaltyBalance?.current_count ?? (state.step === "view_history" ? 0 : null) : null);
    const eligibleTotal = Math.max(0,
        items.reduce((total, item) => total + (promotionPrice(item) || item.total_cents), 0)
            + (effectiveDeliveryFeeCents ?? 0) - Number(coupon_discount_cents || 0)
            - (promotionResult?.promotion?.discount_cents || 0));
    const loyaltyShortfall = Math.max(0, (loyaltyOffer?.min_order_value_cents ?? 0) - eligibleTotal);
    const redeemingReward = items.some(item => item.is_reward);
    const rewardEarned = loyaltyOffer && currentStamps !== null && currentStamps >= loyaltyOffer.goal_count;
    const showMinimumOrderWarning = !isTableOrder && items.length > 0 && items.reduce((acc,i)=>acc+(promotionPrice(i) || i.total_cents),0) < restaurant.min_order_cents;

    return (
        <div className={`fixed inset-0 z-41 flex justify-center items-end`}>
            <ModalMobile
                open={openModal}
                onClose={closeWithAnimation}
                height={0.93}
                handle={false}
                xPadding={false}
                contentClassName="!overflow-y-hidden flex flex-col"
                className={"md:!h-[80vh] md:!mb-[12vh] md:!overflow-hidden"}
            >

                {showNoGeolocationToast && (
                    <Toast
                        message={`Insira o endereço manualmente!${neighborhoodAddressHint}`}
                        type="error"
                        onClose={() => setShowNoGeolocationToast(false)}
                    />
                )}
                
                <div className="sticky top-[0.1%] z-60 flex items-center bg-[var(--im-menu-surface,#fff)] rounded-2xl justify-center pb-3 pt-4 2xl:pt-6 2xl:pb-6 pointer-events-none">
                    <button
                        className="md:hidden absolute left-5 md:left-auto md:right-5 2xl:right-8 text-sm pointer-events-auto cursor-pointer"
                        onClick={goBack}
                    >
                        <FontAwesomeIcon
                            icon={icons.faChevronDown}
                            className={`md:!hidden duration-200 ${step === "cart" ? "rotate-0" : "rotate-90" }`}
                        />
                    </button>
                    <button
                        className="hidden md:block absolute left-5 md:left-auto md:right-5 2xl:right-8 text-sm pointer-events-auto cursor-pointer"
                        onClick={()=>{setStep("cart");closeWithAnimation()}}
                    >
                        <FontAwesomeIcon
                            icon={icons.faTimes}
                            className={`hidden md:block text-[var(--im-menu-text-soft,#374151)] hover:text-[var(--im-menu-text,#030712)] text-lg 2xl:text-xl duration-200`}
                        />
                    </button>

                    {step !== "cart" && (
                        <button
                            className="hidden md:block absolute left-8 text-xl pointer-events-auto cursor-pointer "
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

                <div className="w-1/3 shrink-0 min-w-0 h-full min-h-0 px-4 2xl:px-8 overflow-y-auto pt-2 " inert={step !== "cart"}>
                    <div className="flex items-center gap-3 mt-2 mb-4">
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
                                onClick={closeWithAnimation}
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

                    <h2 className={`font-semibold text-md 2xl:text-lg ${showMinimumOrderWarning ? "mt-4" : "mt-8"}`}>
                        Itens adicionados
                    </h2>

                    {items.map((it, cartIndex) => {
                        const freeItem = promotionResult?.free_items?.find(item => item.cart_index === cartIndex);
                        const lineTotal = promotionPrice(it) || it.unit_price_cents * it.qty;
                        const discountedTotal = Math.max(0, lineTotal - (freeItem?.discount_cents || 0));
                        return (
                        <div
                            key={it.id}
                            className="flex items-start justify-between py-4 2xl:py-6 w-full"
                        >
                            <div className="flex items-start gap-3 2xl:gap-5">
                                <Image
                                    src={it.image || "/placeholders/item.png"}
                                    alt={it.name}
                                    width={80}
                                    height={80}
                                    className="w-14 h-14 2xl:w-20 2xl:h-20 rounded-xl object-cover"
                                />
                                <div>
                                    <p className={`font-semibold 2xl:text-lg leading-normal ${it.pizza ? "break-words" : "line-clamp-2"}`}>{it.name}</p>

                                    <p className="font-semibold 2xl:text-base sm:text-sm mt-0.5">
                                        {freeItem ? <><span className="font-semibold text-[var(--im-menu-success-text,#15803d)]">{discountedTotal === 0 ? "GRÁTIS" : formatPrice(discountedTotal)}</span> <span className="font-normal text-[var(--im-menu-subtle,#9ca3af)] line-through text-xs">{formatPrice(it.unit_price_cents * it.qty)}</span></> : (it.promotion && it.promotion.value > 0) ? <><span className={"text-[var(--im-menu-success-text,#15b058)]"}>{formatPrice(promotionPrice(it) || it.unit_price_cents*it.qty)}</span> <span className={"font-normal text-[var(--im-menu-subtle,#9ca3af)] line-through text-xs"}>{formatPrice(it.unit_price_cents*it.qty)}</span></>
                                            : formatPrice(it.unit_price_cents*it.qty)
                                        }
                                    </p>

                                    {freeItem && discountedTotal > 0 && (
                                        <span className="mt-1 inline-block rounded-full bg-[var(--im-menu-success-bg,#f0fdf4)] px-2 py-1 text-xs font-semibold text-[var(--im-menu-success-text,#15803d)]">{freeItem.quantity}× GRÁTIS</span>
                                    )}

                                    {(it.selectedSubitems?.length > 0 || it.observation) && (
                                        <div className="text-sm text-[var(--im-menu-muted,#6b7280)] mb-2 mt-2">
                                            {it.selectedSubitems?.map((s) => (
                                                <p key={s.subitemId}>+ {s.subitemName}</p>
                                            ))}
                                            {it.observation && (
                                                <p className="italic mt-1">Obs: {it.observation}</p>
                                            )}
                                        </div>
                                    )}
                                </div>
                            </div>

                            <div className="flex items-center gap-5 bg-[var(--im-menu-soft,#f3f4f6)] px-3 py-3 rounded-lg text-sm 2xl:text-lg mt-[0.33rem]">
                                <button
                                    onClick={() =>
                                        it.qty > 1
                                            ? changeQty(it.id, it.qty - 1)
                                            : removeItem(it.id)
                                    }
                                    className="text-[var(--im-menu-link,#f14400)] cursor-pointer"
                                >
                                    <FontAwesomeIcon icon={it.qty > 1 ? icons.faMinus : icons.faTrash} />
                                </button>

                                <span className="font-medium">{it.qty}</span>

                                <button
                                    onClick={() => changeQty(it.id, it.qty + 1)}
                                    className="text-[var(--im-menu-link,#f14400)] cursor-pointer"
                                >
                                    <FontAwesomeIcon icon={icons.faPlus} />
                                </button>
                            </div>
                        </div>
                    );})}

                    <PromotionSummary promotion={promotionResult?.promotion} />
                    {!isTableOrder && items.length > 0 && loyaltyOffer && onOpenLoyalty && (
                        <button type="button" onClick={onOpenLoyalty}
                            className="mt-4 flex w-full cursor-pointer items-center gap-3 rounded-xl border border-[var(--im-menu-border,#e5e7eb)] bg-[var(--im-menu-soft,#f9fafb)] p-3 text-left">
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
                                <span className="block text-xs font-semibold text-[var(--im-menu-link,#f14400)]">Ver recompensa</span>
                            </span>
                        </button>
                    )}
                    <div className="mt-6 mb-20">
                        <button
                            onClick={closeWithAnimation}
                            className="cursor-pointer text-[var(--im-menu-link,#f14400)] font-semibold text-[14px] 2xl:text-lg w-full mt-8"
                        >
                            Adicionar mais itens
                        </button>
                    </div>

                    {upsells.length > 0 && (
                    <div className="-mt-10 mb-10 md:-mt-13 md:mb-13 relative overflow-hidden">
                        <h3 className="text-base font-semibold mb-3">Peça também</h3>
                        <div className={"pointer-events-none w-[20%] h-full absolute -right-1 -top-1 z-232"} style={{ backgroundImage: "linear-gradient(to left, var(--im-menu-fade, rgba(255, 255, 255, 0.67)), transparent)" }}></div>

                        <div className="flex relative gap-3 overflow-x-auto pb-2 items-start hidden-x-scroll">
                            {upsells.map(item => (
                                <button
                                    key={item.id}
                                    onClick={() => onSelectItem(item)}
                                    className="w-[28.3vw] md:w-[33%] h-auto aspect-square flex-shrink-0 text-left"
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
                    </div>
                    )}

                </div>

                <form className="w-1/3 shrink-0 min-w-0 h-full min-h-0 px-4 overflow-y-auto pt-4 pb-32 2xl:pb-10 2xl:px-8" autoComplete="on" inert={step !== "info"}>
                    {(visitedInfo || step !== "cart") && (isTableOrder ? (
                        <div className="space-y-6">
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

                            <div className="rounded-xl border border-[var(--im-menu-border,#e5e7eb)] bg-[var(--im-menu-soft,#f9fafb)] p-4">
                                <h2 className="mb-4 font-semibold text-[var(--im-menu-text,#111827)] 2xl:text-lg">
                                    Resumo de valores
                                </h2>
                                <div className="flex justify-between text-[15px] text-[var(--im-menu-muted,#4b5563)] 2xl:text-lg">
                                    <span>Subtotal</span>
                                    <span>
                                        {formatPrice(
                                            items.reduce(
                                                (total, item) =>
                                                    total +
                                                    (promotionPrice(item) ||
                                                        item.total_cents),
                                                0
                                            )
                                        )}
                                    </span>
                                </div>
                                <PromotionSummary promotion={promotionResult?.promotion} />
                                <div className="mt-3 flex justify-between border-t border-[var(--im-menu-border,#e5e7eb)] pt-3 text-lg font-bold text-[var(--im-menu-text,#111827)] 2xl:text-xl">
                                    <span>Total</span>
                                    <span>
                                        {formatPrice(
                                            promotionResult?.total_cents ?? items.reduce(
                                                (total, item) =>
                                                    total +
                                                    (promotionPrice(item) ||
                                                        item.total_cents),
                                                0
                                            )
                                        )}
                                    </span>
                                </div>
                            </div>
                        </div>
                    ) : (
                        <>
                    <CheckoutCustomerFields restaurantId={String(restaurant.id)} requiresFiscalCpf={deliveryCpfRequired && !isPickup && !missingDeliveryOrigin} />
                    {deliveryDisabled && (
                        <div className="mb-5 rounded-xl border border-[var(--im-menu-border,#e5e7eb)] bg-[var(--im-menu-soft,#f9fafb)] p-4">
                            <p className="font-semibold text-md 2xl:text-lg">{restaurant.name} aceita apenas retiradas.</p>
                            {formattedRestaurantAddress && (
                                <p className="mt-1 text-sm text-[var(--im-menu-muted,#6b7280)] 2xl:text-base">{formattedRestaurantAddress}</p>
                            )}
                        </div>
                    )}
                    {!deliveryDisabled && pickupAvailable && (hasRestaurantAddress || missingDeliveryOrigin) && (
                        <label className={`mb-5 flex items-center gap-3 rounded-xl border p-4 transition-colors cursor-pointer ${isPickup ? "border-[var(--im-menu-action,#f14400)] bg-[var(--im-menu-accent-soft,#f144000d)]" : "border-[var(--im-menu-border,#e5e7eb)] bg-[var(--im-menu-surface,#fff)] hover:border-[var(--im-menu-border,#d1d5db)]"}`}>
                            <input
                                type="checkbox"
                                checked={isPickup}
                                onChange={(event) => handlePickupChange(event.target.checked)}
                                className="sr-only"
                            />
                            <span
                                aria-hidden="true"
                                className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-md border transition-colors ${isPickup ? "border-[var(--im-menu-action,#f14400)] bg-[var(--im-menu-action,#f14400)]" : "border-[var(--im-menu-border,#d1d5db)] bg-[var(--im-menu-surface,#fff)]"}`}
                            >
                                {isPickup && <FontAwesomeIcon icon={icons.faCheck} className="text-[11px] text-white" />}
                            </span>
                            <span className="flex min-w-0 flex-col">
                                <span className="font-semibold text-md 2xl:text-lg">Retirar pedido no balcão</span>
                                {formattedRestaurantAddress && (
                                    <span className="mt-1 text-sm text-[var(--im-menu-muted,#6b7280)] 2xl:text-base">{formattedRestaurantAddress}</span>
                                )}
                            </span>
                        </label>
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
                        className={`transition-opacity ${isPickup || missingDeliveryOrigin ? "pointer-events-none opacity-40" : "opacity-100"}`}
                    >
                        <div className={"md:flex md:justify-between md:pr-4 md:mx-1 md:mb-4"}>
                            <h2 className="font-semibold text-md 2xl:text-lg mb-4 md:mb-0">
                                Entregar no endereço
                            </h2>

                            <button
                                className={`relative inline-flex justify-center items-center gap-1 text-[var(--im-menu-link,#f14400)] text-md 2xl:text-lg cursor-pointer mb-5 md:mb-0`}
                                onClick={handleUseMyLocation}
                                type="button"
                            >
                                {loadingUseMyLocation && (<Loader className={"scale-75 absolute -right-9 md:-left-9 md:right-0"}/>)}
                                <FontAwesomeIcon icon={icons.faLocationCrosshairs}/> Usar minha localização
                            </button>
                        </div>

                        {!missingDeliveryOrigin && missingDeliveryConfig && (
                            <WarningBox
                                role="alert"
                                icon={icons.faTriangleExclamation}
                                className="mt-2 mb-8 p-4 2xl:text-lg"
                            >
                                {missingNeighborhoods
                                    ? "O restaurante não tem bairros de entrega cadastrados."
                                    : "O restaurante não tem faixas de entrega cadastradas."}
                            </WarningBox>
                        )}

                        {(citywideAddressError || showAddressWarning) && !isPickup && !missingDeliveryOrigin && !missingDeliveryConfig &&
                            <WarningBox
                                role={citywideAddressError ? "alert" : undefined}
                                icon={icons.faTriangleExclamation}
                                className="mt-2 mb-8 p-4 2xl:text-lg"
                            >
                                {citywideAddressError
                                    ? "Este é um CEP geral da cidade. Se a sua cidade usa um único CEP, peça ao restaurante para ativar o Modo sem CEP nas configurações da loja."
                                    : unknownNeighborhood && !cepLocationError
                                        ? "Bairro não encontrado, verifique a grafia."
                                        : !neighborhoodMode && !cepLocationError
                                            ? "O restaurante está muito longe deste endereço para entrega!"
                                            : "Verifique se o endereço está correto ou tente usar sua localização."}
                            </WarningBox>
                        }

                        <div className="flex-1 2xl:mt-2 md:text-sm ">
                            <Input
                                autoComplete="postal-code"
                                label="CEP"
                                placeholder={smallCityMode ? "12345-123 (opcional)" : "12345-123"}
                                value={formatCep(cep)}
                                onChange={(e) => handleCepInput(formatCep(e.target.value))}
                                className="mb-3 2xl:text-lg 2xl:mb-6"
                            />

                        </div>

                        <div className="grid grid-cols-2 gap-3 2xl:gap-6 md:text-sm">
                            <Input
                                autoComplete="address-line1"
                                label="Rua"
                                placeholder="Rua das Flores"
                                value={rua}
                                onChange={(e) => setField("rua", e.target.value)}
                                className="min-w-0 mb-3 2xl:text-lg 2xl:mb-6"
                            />

                            {neighborhoodMode ? (
                                <NeighborhoodInput
                                    value={bairro}
                                    rules={neighborhoodDeliveryRules || []}
                                    onChange={(value) => setField("bairro", value)}
                                    className="min-w-0 mb-3 2xl:text-lg 2xl:mb-6"
                                />
                            ) : (
                                <Input
                                    autoComplete="address-level3"
                                    label="Bairro"
                                    placeholder="Centro"
                                    value={bairro}
                                    onChange={(e) => setField("bairro", e.target.value)}
                                    className="min-w-0 mb-3 2xl:text-lg 2xl:mb-6"
                                />
                            )}
                        </div>

                        <div className="flex  gap-3 2xl:gap-6 md:text-sm ">
                            <Input
                                autoComplete="address-line2"
                                label={"Número"}
                                placeholder="1234"
                                value={numero}
                                onChange={(e) => setField("numero", e.target.value)}
                                className="mb-3 2xl:text-lg 2xl:mb-6"
                            />
                            <Input
                                autoComplete="address-line3"
                                label={"Complemento"}
                                placeholder="Apto 123 (Opcional)"
                                value={complemento}
                                onChange={(e) =>
                                    setField("complemento", e.target.value)
                                }
                            />
                        </div>
                        {smallCityMode && (
                            <div className="mt-3 md:text-sm">
                                <Input
                                    autoComplete="off"
                                    label="Ponto de referência do endereço"
                                    placeholder="Ex: Próximo à praça (opcional)"
                                    value={referencia}
                                    onChange={(event) => setField("referencia", event.target.value)}
                                />
                            </div>
                        )}
                    </fieldset>
                    )}

                        </>
                    ))}
                </form>

                <div className="w-1/3 shrink-0 min-w-0 h-full min-h-0 px-4 overflow-y-auto pt-4 md:pb-32 2xl:px-8" inert={step !== "checkout"}>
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
                                        {isCardAtDeliveryMethod(option.value)
                                            ? cardAtDeliveryLabel(option.value, isPickup ? "retirada" : null)
                                            : option.value === "pix-entrega" && isPickup ? "Pix (Na retirada)" : option.label}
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

                        {step === "checkout" && pagamento === "credito-online" && <OrderCreditForm amount={(promotionResult?.total_cents ?? Math.max(0,
                            items.reduce((sum, item) => sum + (promotionPrice(item) ?? item.total_cents), 0) +
                            (effectiveDeliveryFeeCents ?? 0) - Number(coupon_discount_cents || 0)
                        )) / 100} />}
                        {pagamento === "pix" &&
                            Math.max(
                                items.reduce((acc, i) => acc + (promotionPrice(i) || i.total_cents), 0) +
                                (effectiveDeliveryFeeCents ?? 0) -
                                (coupon_discount_cents ? Number(coupon_discount_cents) : 0) - (promotionResult?.promotion?.discount_cents || 0),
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

                            <h2 className="font-semibold text-md mb-4 mt-5 2xl:text-lg">
                            Resumo de valores
                        </h2>

                        <div className="flex justify-between text-[15px] mb-2 2xl:text-lg">
                            <span>Subtotal</span>
                            <span>
                                R$
                                {(items.reduce(
                                        (acc, i) => acc + (promotionPrice(i) || i.total_cents),
                                        0
                                    ) /
                                    100)
                                    .toFixed(2)
                                    .replace(".", ",")}
                            </span>
                        </div>

                        <div className="flex justify-between text-[15px] mb-2 2xl:text-lg">
                            <span>{isPickup ? "Retirada" : "Taxa de entrega"}</span>

                            <span className="text-[var(--im-menu-success-text,#15803d)]">
                                {effectiveDeliveryFeeCents === null
                                    ? "—"
                                    : `R$ ${(effectiveDeliveryFeeCents / 100).toFixed(2).replace(".", ",")}`}
                            </span>
                        </div>

                        <PromotionSummary promotion={promotionResult?.promotion} />

                        { (coupon_code && coupon_discount_cents) && (
                        <div className="flex justify-between text-[15px] mb-2 2xl:text-lg border-t border-[var(--im-menu-border,#e5e7eb)] pt-2">
                            <span>Cupom: {coupon_code}</span>
                            <span>

                                - R$ {formatPriceNoRS(coupon_discount_cents ? coupon_discount_cents : 0)}
                            </span>
                        </div>)}

                        <div className="flex justify-between font-semibold text-[18px] 2xl:text-xl mt-4">
                            <span>Total</span>
                            <span>
                                R$
                                {(items.reduce(
                                        (acc, i) => acc + (promotionPrice(i) || i.total_cents),
                                        0
                                    ) /
                                    100 +
                                    (((effectiveDeliveryFeeCents ?? 0) / 100)-(coupon_discount_cents ? coupon_discount_cents / 100 : 0)) - (promotionResult?.promotion?.discount_cents || 0) / 100
                                )
                                    .toFixed(2)
                                    .replace(".", ",")}
                            </span>
                        </div>
                    </>}
                </div>
                    </div>
                </div>

            </ModalMobile>
        </div>

    );
}
