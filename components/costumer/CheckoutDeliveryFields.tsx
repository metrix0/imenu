"use client";
import { useEffect, useState, useRef, useMemo } from "react";
import Input from "@/components/ui/Input";
import NeighborhoodInput from "@/components/costumer/NeighborhoodInput";
import WarningBox from "@/components/ui/WarningBox";
import Loader from "@/components/ui/Loader";
import { faLocationDot } from "@fortawesome/free-solid-svg-icons";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import { icons } from "@/lib/utils/fontawesome";
import { createMenuRequestCache } from "@/lib/menu/requestCache";
import type { createTransientCheckoutStore } from "@/lib/stores/costumer/checkoutStore";
import { fetchAddressByCEP, fetchCoordinates, fetchAddressByCoordinates, setNeighborhoodDeliveryGeocodingBypass, type GeoAddress } from "@/lib/api/geocoding";
import { findCheckoutDeliveryTier, getCheckoutDeliveryDistanceKm } from "@/lib/delivery/restaurantLocation";
import { findNeighborhoodDeliveryRule, findSimilarNeighborhoodDeliveryRule, normalizeNeighborhoodName, parseNeighborhoodDeliveryRules, type NeighborhoodDeliveryRule } from "@/lib/delivery/neighborhood";

type DeliveryConfig = {
    mode: "radius" | "neighborhood";
    rules: NeighborhoodDeliveryRule[];
    smallCityModeEnabled: boolean;
};

const loadDeliveryConfig = createMenuRequestCache(async (restaurantId: string): Promise<DeliveryConfig> => {
    const response = await fetch(
        `/api/checkout/delivery-config?restaurantId=${encodeURIComponent(restaurantId)}`,
        { cache: "no-store" }
    );
    if (!response.ok) throw new Error("Não foi possível carregar as configurações de entrega.");

    const data = await response.json();
    return {
        mode: data.mode === "neighborhood" ? "neighborhood" : "radius",
        rules: parseNeighborhoodDeliveryRules(data.rules),
        smallCityModeEnabled: data.smallCityModeEnabled === true,
    };
});

type NeighborhoodValidationResult =
    | "valid"
    | "invalid-neighborhood"
    | "invalid-address";

export function useCheckoutDeliveryConfig(sourceRestaurant: any, store: ReturnType<typeof createTransientCheckoutStore>, enabled = true, panelOrder = false) {
    const restaurantId = String(sourceRestaurant?.id || "");
    const initialConfig = useMemo<DeliveryConfig>(() => ({
        mode: sourceRestaurant?.delivery_fee_mode === "neighborhood" ? "neighborhood" : "radius",
        rules: parseNeighborhoodDeliveryRules(sourceRestaurant?.delivery_neighborhood_fee_json),
        smallCityModeEnabled: sourceRestaurant?.small_city_mode_enabled === true,
    }), [sourceRestaurant]);
    const [originalInitialConfig] = useState(initialConfig);
    const [loadedConfig, setLoadedConfig] = useState<{ restaurantId: string; config: DeliveryConfig } | null>(null);
    const deliveryConfig = panelOrder
        ? (loadedConfig?.restaurantId === restaurantId ? loadedConfig.config : initialConfig)
        : (loadedConfig?.config ?? originalInitialConfig);

    useEffect(() => {
        if (!enabled || !restaurantId) return;
        let active = true;
        void loadDeliveryConfig(restaurantId)
            .then(config => { if (active) setLoadedConfig({ restaurantId, config }); })
            .catch(() => undefined);
        return () => { active = false; };
    }, [enabled, restaurantId]);

    const neighborhoodMode = deliveryConfig.mode === "neighborhood";

    const validateNeighborhoodDelivery = (
        address: GeoAddress | null
    ): NeighborhoodValidationResult => {
        const checkout = store.getState() as any;
        const targetNeighborhood = normalizeNeighborhoodName(checkout.bairro);

        if (!targetNeighborhood) return "invalid-neighborhood";

        const nameMatch = deliveryConfig.rules.find((rule) =>
            [rule.neighborhood, ...(rule.aliases || [])]
                .map(normalizeNeighborhoodName)
                .filter(Boolean)
                .includes(targetNeighborhood)
        );

        if (!nameMatch) return "invalid-neighborhood";

        const match = findNeighborhoodDeliveryRule(
            deliveryConfig.rules,
            checkout.bairro,
            address?.city ?? checkout.cidade,
            address?.state ?? checkout.estado
        );

        if (!match) return "invalid-address";

        if (address) {
            const addressNeighborhood = normalizeNeighborhoodName(
                address.neighborhood
            );

            if (addressNeighborhood) {
                const similarMatch = findSimilarNeighborhoodDeliveryRule(
                    [match],
                    addressNeighborhood,
                    address.city,
                    address.state
                );

                if (!similarMatch) {
                    return "invalid-address";
                }
            }
        }

        return "valid";
    };

    // Keep the address and CEP validation. Neighborhood fees do not depend on distance.
    if (enabled) setNeighborhoodDeliveryGeocodingBypass(
        neighborhoodMode,
        validateNeighborhoodDelivery
    );

    useEffect(
        () => {
            if (!enabled) return;
            return () => setNeighborhoodDeliveryGeocodingBypass(false);
        },
        [enabled]
    );

    const restaurant = useMemo(() => {
        if (!neighborhoodMode || !sourceRestaurant) return sourceRestaurant;

        return new Proxy(sourceRestaurant, {
            get(target, property, receiver) {
                if (property === "delivery_fee_json") {
                    const checkout = store.getState() as any;
                    const match = findNeighborhoodDeliveryRule(
                        deliveryConfig.rules,
                        checkout.bairro,
                        checkout.cidade,
                        checkout.estado
                    );

                    if (!match) {
                        return [
                            {
                                radius_km: -1,
                                time_minutes: 0,
                                fee_cents: 0,
                            },
                        ];
                    }

                    return [
                        {
                            radius_km: 1,
                            time_minutes: match.time_minutes,
                            fee_cents: match.fee_cents,
                        },
                    ];
                }

                return Reflect.get(target, property, receiver);
            },
        });
    }, [deliveryConfig.rules, neighborhoodMode, sourceRestaurant, store]);

    return {
        restaurant,
        neighborhoodDeliveryRules: neighborhoodMode ? deliveryConfig.rules : undefined,
        smallCityMode: neighborhoodMode && deliveryConfig.smallCityModeEnabled,
    };
}

function isCitywideCep(address: GeoAddress | null) {
    return Boolean(address && !address.postalMatchOnly && !address.street?.trim() && !address.neighborhood?.trim());
}


function formatCep(v: string) {
        v = v.replace(/\D/g, "");
        if (v.length > 5) return v.slice(0, 5) + "-" + v.slice(5, 8);
        return v;
    }


export function useCheckoutDeliveryAddress({
    store, restaurant, neighborhoodDeliveryRules, smallCityMode = false, isPickup, isTableOrder, missingDeliveryOrigin, pickupRequired, panelOrder = false,
}: {
    store: ReturnType<typeof createTransientCheckoutStore>;
    restaurant: any;
    neighborhoodDeliveryRules?: NeighborhoodDeliveryRule[];
    smallCityMode?: boolean;
    isPickup: boolean;
    isTableOrder: boolean;
    missingDeliveryOrigin: boolean;
    pickupRequired: boolean;
    panelOrder?: boolean;
}) {
    const { cep, rua, bairro, numero, cidade, estado, complemento, referencia, setField } = store();
    const neighborhoodMode = Array.isArray(neighborhoodDeliveryRules);
    const previousDeliveryAddress = useRef<string | null>(null);
    const deliveryAddressKey = JSON.stringify([restaurant?.id, cep, rua, bairro, numero, isPickup, isTableOrder]);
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

    const [deliveryFeeCents, setDeliveryFeeCents] = useState<number | null>(null);
    const [loadingCepLookup, setLoadingCepLookup] = useState(false);
    const [cepDebounceTimer, setCepDebounceTimer] = useState<number | null>(null);
    useEffect(() => {
        if (!panelOrder) return;
        return () => {
            if (cepDebounceTimer !== null) window.clearTimeout(cepDebounceTimer);
        };
    }, [panelOrder, cepDebounceTimer]);
    const showAddressWarning = store(s => s.showAddressWarning);
    const [cepLocationError, setCepLocationError] = useState(false);
    const [citywideAddressError, setCitywideAddressError] = useState(false);
    const cepLookupRef = useRef<{
        cep: string;
        result: ReturnType<typeof fetchAddressByCEP>;
        address?: GeoAddress;
    } | null>(null);
    const citywideGeocodeRef = useRef<{ address: string; result: ReturnType<typeof fetchCoordinates> } | null>(null);
    const [showNoGeolocationToast, setShowNoGeolocationToast] = useState(false);
    const [loadingUseMyLocation, setLoadingUseMyLocation] = useState(false);
    const setContinueBlocked = store(state => state.setContinueBlocked);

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

    const missingDeliveryRanges = !neighborhoodMode && !isTableOrder && (() => {
        const configured = getDeliveryTiers();
        const ranges = Array.isArray(configured)
            ? configured
            : Array.isArray(configured?.entrega) ? configured.entrega : [];
        return ranges.length === 0;
    })();
    const missingNeighborhoods = neighborhoodMode && !isTableOrder &&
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
        const st = store.getState() as any;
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

        const latest = store.getState() as any;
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
        if (cepDebounceTimer !== null) clearTimeout(cepDebounceTimer);

        const cleanCep = value.replace(/\D/g, "");
        const previousLookup = cepLookupRef.current;
        const knownStreetCep = previousLookup?.cep === cleanCep &&
            previousLookup.address && !isCitywideCep(previousLookup.address);
        const resetCep = !onCitywideSuccess || knownStreetCep;
        if (smallCityMode) {
            // Typing or clearing an optional CEP must not erase the manual address.
            store.setState({ cep: cleanCep } as any);
        } else {
            if (resetCep) setField("cep", cleanCep);
        }

        if (cleanCep.length !== 8) {
            setLoadingCepLookup(false);
            setContinueBlocked(false);
            return;
        }

        setContinueBlocked(true);

        const timer = window.setTimeout(async () => {
            setLoadingCepLookup(true);
            try {
                const addr = await lookupCep(cleanCep, Boolean(onCitywideSuccess && knownStreetCep));
                if (store.getState().cep.replace(/\D/g, "") !== cleanCep) return;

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
                    const checkout = store.getState();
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
        const addressChanged = previousDeliveryAddress.current !== null &&
            previousDeliveryAddress.current !== deliveryAddressKey;
        previousDeliveryAddress.current = deliveryAddressKey;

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
        if (!smallCityMode && (cep.replace(/\D/g, "").length !== 8 || !rua || !bairro || !numero)) {
            if (panelOrder) {
                setDeliveryFeeCents(null);
                setField("delivery_fee_cents", false);
                setField("delivery_time_minutes", null);
            }
            return;
        }

        const savedFee = store.getState().delivery_fee_cents;
        if (!panelOrder && !addressChanged && savedFee !== null && typeof savedFee !== "boolean") {
            // Reopening the cart revalidates the existing quote without clearing it first.
            setDeliveryFeeCents(Number(savedFee));
            void recalcDeliveryFeeFromAddress();
            return;
        }

        setDeliveryFeeCents(null);
        setField("delivery_fee_cents", false);
        setField("delivery_time_minutes", null);

        const timer = window.setTimeout(() => {
            void recalcDeliveryFeeFromAddress();
        }, 400);

        return () => window.clearTimeout(timer);
    }, [deliveryAddressKey, missingDeliveryOrigin, smallCityMode, neighborhoodDeliveryRules, panelOrder ? cidade : undefined, panelOrder ? estado : undefined]);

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
                setContinueBlocked(false);
            },
            { enableHighAccuracy: true, timeout: 10000 }
        );

    }


    return {
        cep, rua, bairro, numero, complemento, referencia, setField,
        neighborhoodMode, neighborhoodDeliveryRules, smallCityMode, isPickup, missingDeliveryOrigin,
        missingDeliveryConfig, missingNeighborhoods, unknownNeighborhood, neighborhoodAddressHint,
        showAddressWarning, cepLocationError, citywideAddressError,
        deliveryFeeCents, setDeliveryFeeCents, setCepLocationError,
        loadingCepLookup, loadingUseMyLocation, showNoGeolocationToast, setShowNoGeolocationToast,
        recalcDeliveryFeeFromAddress, handleCepInput, handleUseMyLocation,
    };
}

export default function CheckoutDeliveryFields({ delivery, placeholderOnlyOptional = false, showCalculationWarning = false, warningAfterFields = false }: {
    delivery: ReturnType<typeof useCheckoutDeliveryAddress>;
    placeholderOnlyOptional?: boolean;
    showCalculationWarning?: boolean;
    warningAfterFields?: boolean;
}) {
    const { cep, rua, bairro, numero, complemento, referencia, setField, neighborhoodMode,
        neighborhoodDeliveryRules, smallCityMode, isPickup, missingDeliveryOrigin, missingDeliveryConfig,
        missingNeighborhoods, unknownNeighborhood, showAddressWarning, cepLocationError, citywideAddressError,
        loadingUseMyLocation, handleCepInput, handleUseMyLocation } = delivery;
    const showAddressError = (citywideAddressError || showAddressWarning || showCalculationWarning) &&
        !isPickup && !missingDeliveryOrigin && !missingDeliveryConfig;
    const addressWarningText = !showAddressError ? "" : citywideAddressError
        ? "Este é um CEP geral da cidade. Se a sua cidade usa um único CEP, peça ao restaurante para ativar o Modo sem CEP nas configurações da loja."
        : unknownNeighborhood && !cepLocationError
            ? "Bairro não encontrado, verifique a grafia."
            : !neighborhoodMode && !cepLocationError
                ? "O restaurante está muito longe deste endereço para entrega!"
                : placeholderOnlyOptional ? "Verifique se o endereço está correto." : "Verifique se o endereço está correto ou tente usar sua localização.";
    const addressKey = JSON.stringify([cep, rua, bairro, numero]);
    const [previousWarning, setPreviousWarning] = useState<{ addressKey: string; text: string } | null>(null);
    useEffect(() => {
        if (!warningAfterFields) return;
        if (addressWarningText) setPreviousWarning({ addressKey, text: addressWarningText });
        else setPreviousWarning(previous => previous?.addressKey === addressKey ? previous : null);
    }, [addressKey, addressWarningText, warningAfterFields]);

    // Retain the trailing warning's height while switching fulfillment or rechecking the same address.
    const warningText = addressWarningText || (warningAfterFields && previousWarning?.addressKey === addressKey ? previousWarning.text : "");
    const addressWarning = warningText && (
        <WarningBox
            role={showAddressError && citywideAddressError ? "alert" : undefined}
            aria-hidden={!showAddressError || undefined}
            icon={icons.faTriangleExclamation}
            className={`${placeholderOnlyOptional ? "" : "mt-2 mb-8 p-4 2xl:text-lg"}${showAddressError ? "" : " invisible"}`}
        >
            {warningText}
        </WarningBox>
    );
    return (
        <>
                        {!placeholderOnlyOptional && (
                            <div className="@container mb-4 md:mx-1 md:pr-4">
                                <div className="flex items-center justify-between gap-2 text-sm @min-[23rem]:text-base 2xl:@min-[25rem]:text-lg">
                                    <h2 className="font-semibold">Entregar no endereço</h2>
                                    <button
                                        className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap text-[var(--im-menu-link,#f14400)] cursor-pointer"
                                        onClick={handleUseMyLocation}
                                        type="button"
                                    >
                                        <span className="flex size-4 shrink-0 items-center justify-center" aria-hidden="true">
                                            {loadingUseMyLocation ? <Loader className="scale-50" /> : <FontAwesomeIcon icon={faLocationDot} />}
                                        </span>
                                        <span>Usar <span className="hidden @min-[21rem]:inline">minha </span>localização</span>
                                    </button>
                                </div>
                            </div>
                        )}

                        {!missingDeliveryOrigin && missingDeliveryConfig && (!isPickup || warningAfterFields) && (
                            <WarningBox
                                role="alert"
                                icon={icons.faTriangleExclamation}
                                className={placeholderOnlyOptional ? "" : "mt-2 mb-8 p-4 2xl:text-lg"}
                            >
                                {missingNeighborhoods
                                    ? "O restaurante não tem bairros de entrega cadastrados."
                                    : "O restaurante não tem faixas de entrega cadastradas."}
                            </WarningBox>
                        )}

                        {!warningAfterFields && addressWarning}

                        <div className={placeholderOnlyOptional ? "min-w-0" : "flex-1 2xl:mt-2 md:text-sm "}>
                            <Input
                                autoComplete="postal-code"
                                label="CEP"
                                 aria-label={placeholderOnlyOptional ? "CEP" : undefined}
                                placeholder={placeholderOnlyOptional || smallCityMode ? "12345-123 (opcional)" : "12345-123"}
                                value={formatCep(cep)}
                                onChange={(e) => handleCepInput(formatCep(e.target.value))}
                                className={placeholderOnlyOptional ? "" : "mb-3 2xl:text-lg 2xl:mb-6"}
                            />

                        </div>

                        <div className={placeholderOnlyOptional ? "grid grid-cols-2 gap-3 items-end" : "grid grid-cols-2 gap-3 2xl:gap-6 md:text-sm"}>
                            <Input
                                autoComplete="address-line1"
                                label="Rua"
                                placeholder={placeholderOnlyOptional ? "Rua das Flores (opcional)" : "Rua das Flores"}
                                value={rua}
                                onChange={(e) => setField("rua", e.target.value)}
                                className={placeholderOnlyOptional ? "min-w-0" : "min-w-0 mb-3 2xl:text-lg 2xl:mb-6"}
                            />

                            {neighborhoodMode ? (
                                <NeighborhoodInput
                                    value={bairro}
                                    rules={neighborhoodDeliveryRules || []}
                                    placeholder={placeholderOnlyOptional ? "Centro (opcional)" : undefined}
                                    onChange={(value) => setField("bairro", value)}
                                    className={placeholderOnlyOptional ? "min-w-0" : "min-w-0 mb-3 2xl:text-lg 2xl:mb-6"}
                                />
                            ) : (
                                <Input
                                    autoComplete="address-level3"
                                    label="Bairro"
                                    placeholder={placeholderOnlyOptional ? "Centro (opcional)" : "Centro"}
                                    value={bairro}
                                    onChange={(e) => setField("bairro", e.target.value)}
                                    className={placeholderOnlyOptional ? "min-w-0" : "min-w-0 mb-3 2xl:text-lg 2xl:mb-6"}
                                />
                            )}
                        </div>

                        <div className={placeholderOnlyOptional ? "grid grid-cols-2 gap-3 items-end" : "flex  gap-3 2xl:gap-6 md:text-sm "}>
                            <Input
                                autoComplete="address-line2"
                                label={"Número"}
                                placeholder={placeholderOnlyOptional ? "1234 (opcional)" : "1234"}
                                value={numero}
                                onChange={(e) => setField("numero", e.target.value)}
                                className={placeholderOnlyOptional ? "" : "mb-3 2xl:text-lg 2xl:mb-6"}
                            />
                            <Input
                                autoComplete="address-line3"
                                label="Complemento"
                                 aria-label={placeholderOnlyOptional ? "Complemento" : undefined}
                                placeholder={placeholderOnlyOptional ? "Apto 123 (opcional)" : "Apto 123 (Opcional)"}
                                value={complemento}
                                onChange={(e) =>
                                    setField("complemento", e.target.value)
                                }
                            />
                        </div>
                        {smallCityMode && (
                            <div className={placeholderOnlyOptional ? "min-w-0" : "mt-3 md:text-sm"}>
                                <Input
                                    autoComplete="off"
                                    label="Ponto de referência do endereço"
                                     aria-label={placeholderOnlyOptional ? "Ponto de referência do endereço" : undefined}
                                    placeholder="Ex: Próximo à praça (opcional)"
                                    value={referencia}
                                    onChange={(event) => setField("referencia", event.target.value)}
                                />
                            </div>
                        )}
                        {warningAfterFields && addressWarning}

        </>
    );
}
