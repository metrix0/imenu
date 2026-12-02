import { cities, states } from "./brazilianMunicipalities";
import { normalizeNeighborhoodName } from "../delivery/neighborhood";
// lib/geocoding.ts

// ^ Nota: Se AddressData for usado em muitos lugares, considere mover para types.ts. 
// Por enquanto, vou redefinir um tipo genérico aqui para desacoplar.

export type GeoAddress = {
    cep: string;
    state: string;
    city: string;
    neighborhood: string;
    street: string;
    number?: string;
    complement?: string;
    latitude?: number | null;
    longitude?: number | null;
};

const GOOGLE_API_KEY = process.env.NEXT_PUBLIC_GOOGLE_MAPS_API_KEY;
const TOMTOM_API_KEY = process.env.NEXT_PUBLIC_TOMTOM_API_KEY;


// Bound both connection and JSON parsing: one hung provider must not block checkout.
const requestJson = async (url: string): Promise<any> => {
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    try {
        return await Promise.race([
            (async () => {
                const response = await fetch(url, { signal: controller.signal });
                return response.ok ? await response.json() : null;
            })(),
            new Promise<null>((resolve) => {
                timer = setTimeout(() => { controller.abort(); resolve(null); }, 4000);
            }),
        ]);
    } catch { return null; }
    finally { clearTimeout(timer!); }
};

type PostalStreetLookup = (city: string, uf: string, cep: string) =>
    Promise<{ street: string; neighborhood: string } | null>;

async function lookupPostalStreet(city: string, uf: string, cep: string) {
    return requestJson("/api/checkout/geocode-ibge?" + new URLSearchParams({ city, uf, cep }));
}

/**
 * 1. Busca dados do endereço via CEP. BrasilAPI remains the primary source.
 * If it fails, use an exact ArcGIS postal match to identify the municipality,
 * then resolve the street using the existing IBGE address index.
 */
export async function fetchAddressByCEP(
    cep: string,
    lookupLocal: PostalStreetLookup = lookupPostalStreet,
): Promise<GeoAddress | null> {
    const cleanCep = cep.replace(/\D/g, "");
    if (cleanCep.length !== 8) return null;

    try {
        const data = await requestJson(`https://brasilapi.com.br/api/cep/v1/${cleanCep}`);
        if (data?.city && data?.state) {
            return {
                cep: cleanCep,
                state: data.state,
                city: data.city,
                neighborhood: data.neighborhood,
                street: data.street,
                latitude: null,
                longitude: null
            };
        }

        const params = new URLSearchParams({
            SingleLine: cleanCep.slice(0, 5) + "-" + cleanCep.slice(5) + ", Brasil",
            f: "json", outFields: "Addr_type,City,RegionAbbr,Postal",
            sourceCountry: "BRA", maxLocations: "10", forStorage: "false",
        });
        const result = await requestJson(
            "https://geocode.arcgis.com/arcgis/rest/services/World/GeocodeServer/findAddressCandidates?" + params
        );
        const candidates = Array.isArray(result?.candidates) ? result.candidates : [];
        const matches = candidates.filter((candidate: any) => {
            const a = candidate.attributes;
            return candidate.score >= 95 && ["Postal", "PostalExt"].includes(a?.Addr_type) &&
                String(a.Postal ?? "").replace(/\D/g, "") === cleanCep &&
                typeof a.City === "string" && a.City.trim() &&
                states.some(([uf]) => uf === a.RegionAbbr);
        });
        const first = matches[0]?.attributes;
        if (!first || matches.some((candidate: any) =>
            candidate.attributes.City !== first.City || candidate.attributes.RegionAbbr !== first.RegionAbbr)) return null;

        const local = await lookupLocal(first.City, first.RegionAbbr, cleanCep);
        if (typeof local?.street !== "string" || !local.street.trim() ||
            typeof local.neighborhood !== "string" || !local.neighborhood.trim()) return null;
        return {
            cep: cleanCep, state: first.RegionAbbr, city: first.City,
            neighborhood: local.neighborhood, street: local.street,
            latitude: null, longitude: null,
        };
    } catch {
        return null;
    }
}


/**
 * 2. Transforma Endereço (texto) em Coordenadas
 */
// A coded street may have an official name after a dash (e.g. Rua VN 58 - Helena ...).
export function streetNameVariants(value: unknown): string[] {
    const raw = String(value ?? "");
    const alias = /^(?:(?:rua|r\.?|avenida|av\.?)\s+)?[a-z]{1,8}\s+\d+[a-z]?\s*[-–—]\s*(.+)$/i.exec(raw)?.[1];
    const normalized = (name: string) => name.normalize("NFD").replace(/[\u0300-\u036f]/g, "")
        .toLowerCase().replace(/[^a-z0-9]+/g, " ")
        .replace(/\b(rua|avenida|av|r|travessa|estrada|rodovia|praca|alameda|doutor|dr|de|da|do|dos|das)\b/g, " ")
        .replace(/\s+/g, " ").trim();
    return [...new Set([normalized(raw), ...(alias ? [normalized(alias)] : [])].filter(Boolean))];
}

export function streetNamesMatch(left: unknown, right: unknown): boolean {
    return streetNameVariants(left).some(expected => streetNameVariants(right).some(found => {
        if (expected === found) return true;
        if (Math.min(expected.length, found.length) < 8 || Math.abs(expected.length - found.length) > 1) return false;
        // Keep numbered street identifiers distinct; allow one typo in a name.
        if ((expected.match(/\d+/g) || []).join("|") !== (found.match(/\d+/g) || []).join("|")) return false;
        let a = 0, b = 0, differences = 0;
        while (a < expected.length && b < found.length) {
            if (expected[a] === found[b]) { a++; b++; continue; }
            if (++differences > 1) return false;
            if (expected.length > found.length) a++;
            else if (found.length > expected.length) b++;
            else { a++; b++; }
        }
        return differences + Number(a < expected.length) + Number(b < found.length) <= 1;
    }));
}

export type Coordinates = { latitude: number; longitude: number };
export type StreetFallback = {
    origin: Coordinates;
    acceptsRange: (range: { min: number; max: number }) => boolean;
};
type StreetLookup = (
    address: { city: string; uf: string; street: string; bairro: string; number: string; cep: string },
    origin?: Coordinates,
) => Promise<{ point: Coordinates; range?: { min: number; max: number } | null } | null>;

type NumberedLocation = {
    point: Coordinates;
    neighborhood: "match" | "mismatch" | "unknown";
};

export function fetchCoordinates(
    fullAddress: string,
    canUseAlternative?: (coordinates: Coordinates) => boolean,
    streetFallback?: StreetFallback,
): Promise<Coordinates>;
export function fetchCoordinates(
    fullAddress: string,
    canUseAlternative: ((coordinates: Coordinates) => boolean) | undefined,
    streetFallback: StreetFallback | undefined,
    requireAddressMatch: boolean,
    lookupStreet?: StreetLookup,
): Promise<Coordinates | null>;
export async function fetchCoordinates(
    fullAddress: string,
    canUseAlternative?: (coordinates: Coordinates) => boolean,
    streetFallback?: StreetFallback,
    requireAddressMatch = false,
    lookupStreet?: StreetLookup,
): Promise<Coordinates | null> {
    const TOMTOM_API_KEY = process.env.NEXT_PUBLIC_TOMTOM_API_KEY;

    const parts = fullAddress.split(",").map((part) => part.trim());
    const cepIndex = parts.findIndex((part) => /^\d{5}-?\d{3}$/.test(part));
    const hasNumberField = cepIndex === 4 || (cepIndex < 0 && parts.length >= 5);
    const wantedStreet = parts[0] || "";
    const wantedNeighborhood = parts[hasNumberField ? 2 : 1] || "";
    const wantedNumber = hasNumberField ? parts[1].match(/^\d+[a-z]?/i)?.[0] || "" : "";
    const wantedCity = (parts[hasNumberField ? 3 : 2] || "").split(/\s+-\s+/)[0];
    const wantedState = (parts[hasNumberField ? 3 : 2] || "").split(/\s+-\s+/).slice(1).join(" - ");
    const wantedCEP = cepIndex >= 0 ? parts[cepIndex].replace(/\D/g, "") : "";
    const addressWithoutNumber = hasNumberField
        ? [parts[0], ...parts.slice(2)].join(", ")
        : fullAddress;

    const normalize = (value: unknown) => String(value ?? "")
        .normalize("NFD").replace(/[\u0300-\u036f]/g, "")
        .toLowerCase().replace(/[^a-z0-9]+/g, " ").replace(/\s+/g, " ").trim();

    const neighborhoodMatches = (actual: unknown) =>
        normalizeNeighborhoodName(actual) === normalizeNeighborhoodName(wantedNeighborhood);

    const neighborhoodStatus = (...names: unknown[]): NumberedLocation["neighborhood"] => {
        const knownNames = names.filter(name => normalizeNeighborhoodName(name));
        if (!normalizeNeighborhoodName(wantedNeighborhood) || knownNames.length === 0) return "unknown";
        return knownNames.some(neighborhoodMatches) ? "match" : "mismatch";
    };

    const streetMatches = (actual: unknown) => streetNamesMatch(wantedStreet, actual);

    const cityMatches = (actual: unknown) =>
        Boolean(wantedCity) && normalize(actual) === normalize(wantedCity);

    const state = states.find(([uf, name]) => normalize(uf) === normalize(wantedState) || normalize(name) === normalize(wantedState));
    const stateMatches = (actual: unknown) => !actual || !state ||
        normalize(actual).replace(/^br /, "") === normalize(state[0]) || normalize(actual) === normalize(state[1]);

    const position = (lat: unknown, lon: unknown) => {
        if (lat == null || lon == null || String(lat).trim() === "" || String(lon).trim() === "") return null;
        const latitude = Number(lat);
        const longitude = Number(lon);
        if (!Number.isFinite(latitude) || !Number.isFinite(longitude) ||
            latitude < -34 || latitude > 6 || longitude < -74 || longitude > -28) return null;
        return { latitude, longitude };
    };

    const geocodeTomTom = async (): Promise<NumberedLocation[]> => {
        if (!TOMTOM_API_KEY) return [];
        try {
            const json = await requestJson(
                "https://api.tomtom.com/search/2/geocode/" + encodeURIComponent(fullAddress) +
                ".json?key=" + TOMTOM_API_KEY + "&countrySet=BR&limit=5&language=pt-BR"
            );
            const results = Array.isArray(json?.results) ? json.results : [];
            const matches = results.filter((result: any) => {
                const address = result.address || {};
                const confidence = result.matchConfidence?.score;
                return streetMatches(address.streetName) &&
                    cityMatches(address.municipality) && stateMatches(address.countrySubdivisionCode || address.countrySubdivision) &&
                    (!wantedNumber || normalize(address.streetNumber) === normalize(wantedNumber)) &&
                    (typeof confidence !== "number" || confidence >= 0.7);
            });
            return matches.flatMap((result: any) => {
                const point = position(result.position?.lat, result.position?.lon);
                const neighborhood = neighborhoodStatus(result.address.municipalitySubdivision);
                return point ? [{ point, neighborhood }] : [];
            });
        } catch (error) {
            console.log("[geocoding] TomTom failed", error);
            return [];
        }
    };

    let postalCandidate: Coordinates | null = null;
    let neighborhoodPostalCandidate: Coordinates | null = null;
    const arcgisInterpolation: { location?: NumberedLocation } = {};
    let requireNeighborhoodMatch = false;
    let exactNeighborhoodMismatch = false;
    const arcgisResponses = new Map<string, any[]>();
    const geocodeArcGIS = async (approximate = false) => {
        try {
            const search = async (address: string): Promise<any[]> => {
                if (arcgisResponses.has(address)) return arcgisResponses.get(address)!;
                const params = new URLSearchParams({
                    SingleLine: address,
                    f: "json",
                    outFields: "Addr_type,StName,AddNum,City,Postal,Match_addr,RegionAbbr,Nbrhd,District",
                    sourceCountry: "BRA",
                    maxLocations: "5",
                    forStorage: "false",
                });
                const host = "https://geocode.arcgis.com";
                const json = await requestJson(
                    host + "/arcgis/rest/services/World/GeocodeServer/findAddressCandidates?" + params.toString()
                );
                const results = Array.isArray(json?.candidates) ? json.candidates : [];
                arcgisResponses.set(address, results);
                return results;
            };

            const candidates = await search(fullAddress);
            const postal = candidates.find((candidate: any) =>
                candidate.attributes?.Addr_type === "Postal" && candidate.score >= 70 &&
                cityMatches(candidate.attributes.City) && stateMatches(candidate.attributes.RegionAbbr) &&
                wantedCEP && String(candidate.attributes.Postal).replace(/\D/g, "").startsWith(wantedCEP.slice(0, 5)) &&
                position(candidate.location?.y, candidate.location?.x));
            if (postal) postalCandidate = position(postal.location.y, postal.location.x);
            // Prefer a postal estimate that independently confirms the requested neighborhood.
            const localPostal = candidates.find((candidate: any) =>
                candidate.attributes?.Addr_type === "Postal" && candidate.score >= 70 &&
                cityMatches(candidate.attributes.City) && stateMatches(candidate.attributes.RegionAbbr) &&
                wantedCEP && String(candidate.attributes.Postal).replace(/\D/g, "").startsWith(wantedCEP.slice(0, 5)) &&
                neighborhoodStatus(candidate.attributes.Nbrhd, candidate.attributes.District) === "match" &&
                position(candidate.location?.y, candidate.location?.x));
            if (localPostal) neighborhoodPostalCandidate = position(localPostal.location.y, localPostal.location.x);
            const exact = [...candidates].sort((a, b) => b.score - a.score).find((candidate: any) => {
                const details = candidate.attributes || {};
                const type = details.Addr_type;
                const matchesAddress = candidate.score >= (wantedNumber ? 94 : 95) &&
                    streetMatches(details.StName) &&
                    cityMatches(details.City) && stateMatches(details.RegionAbbr) &&
                    (!wantedNumber ||
                        (["PointAddress", "Subaddress", "PointAddressInt"].includes(type) &&
                            normalize(details.AddNum) === normalize(wantedNumber))) &&
                    (wantedNumber || ["PointAddress", "StreetAddress", "StreetAddressExt", "StreetName"].includes(type)) &&
                    position(candidate.location?.y, candidate.location?.x);
                const neighborhood = neighborhoodStatus(details.Nbrhd);
                if (matchesAddress && neighborhood === "mismatch") exactNeighborhoodMismatch = true;
                return matchesAddress && neighborhood !== "mismatch";
            });
            if (exact && position(exact.location?.y, exact.location?.x)) {
                console.log("[geocoding] resolved with ArcGIS", {
                    type: exact.attributes.Addr_type, score: exact.score,
                });
                return position(exact.location?.y, exact.location?.x);
            }

            const numberedStreet = candidates.find((candidate: any) => candidate.score >= 90 &&
                candidate.attributes?.Addr_type === "StreetAddress" && wantedNumber &&
                normalize(candidate.attributes.AddNum) === normalize(wantedNumber) &&
                streetMatches(candidate.attributes.StName) && cityMatches(candidate.attributes.City) &&
                stateMatches(candidate.attributes.RegionAbbr) && position(candidate.location?.y, candidate.location?.x));
            if (numberedStreet) {
                const point = position(numberedStreet.location.y, numberedStreet.location.x);
                if (point) arcgisInterpolation.location = {
                    point,
                    neighborhood: neighborhoodStatus(numberedStreet.attributes.Nbrhd),
                };
            }
            if (!approximate) return null;
            // Retry without the number AND CEP: a stale/mistyped CEP must not veto
            // a matching street in the explicitly entered city.
            const streetQuery = [wantedStreet, parts[hasNumberField ? 2 : 1],
                [wantedCity, wantedState].filter(Boolean).join(" - "), "Brasil"].join(", ");
            const streets = [...candidates, ...await search(streetQuery)];
            const street = streets
                .filter((candidate: any) => {
                    const details = candidate.attributes || {};
                    const neighborhood = neighborhoodStatus(details.Nbrhd);
                    return candidate.score >= 70 && streetMatches(details.StName) &&
                        cityMatches(details.City) && stateMatches(details.RegionAbbr) &&
                        neighborhood !== "mismatch" &&
                        (!requireNeighborhoodMatch || neighborhood === "match") &&
                        ["StreetAddress", "StreetAddressExt", "StreetName", "PointAddress", "Subaddress", "PointAddressInt"]
                            .includes(details.Addr_type) &&
                        position(candidate.location?.y, candidate.location?.x);
                })
                .sort((a: any, b: any) => b.score - a.score)[0];
            if (street) return position(street.location.y, street.location.x);
            console.log("[geocoding] ArcGIS rejected: no verified address or street match");
            return null;
        } catch (error) {
            console.log("[geocoding] ArcGIS failed", error);
            return null;
        }
    };

    const geocodeNominatim = async (approximate = false): Promise<NumberedLocation[]> => {
        try {
            const results = await requestJson(
                "https://nominatim.openstreetmap.org/search?format=jsonv2&addressdetails=1&limit=5&countrycodes=br&q=" +
                encodeURIComponent(approximate ? addressWithoutNumber : fullAddress)
            );
            if (!Array.isArray(results)) return [];
            const matches = results.filter((result: any) => {
                const address = result.address || {};
                return streetMatches(address.road || address.pedestrian || address.residential) &&
                    cityMatches(address.city || address.town || address.village || address.municipality) &&
                    stateMatches(address["ISO3166-2-lvl4"] || address.state) &&
                    (approximate || !wantedNumber || normalize(address.house_number) === normalize(wantedNumber));
            });
            return matches.flatMap((result: any) => {
                const point = position(result.lat, result.lon);
                const { neighbourhood, suburb, city_district } = result.address;
                const neighborhood = neighborhoodStatus(neighbourhood, suburb, city_district);
                return point ? [{ point, neighborhood }] : [];
            });
        } catch (error) {
            console.log("[geocoding] Nominatim failed", error);
            return [];
        }
    };

    // Resolve all numbered candidates before accepting ANY less precise fallback.
    // Google forward lookup remains disabled.
    const [arcgisExact, tomTom, nominatim] = await Promise.all([
        geocodeArcGIS(), geocodeTomTom(), geocodeNominatim(),
    ]);
    if (arcgisExact) return arcgisExact;

    const numbered = [...tomTom, ...nominatim];
    const firstNumbered = numbered[0];
    const interpolated = arcgisInterpolation.location;
    const original = firstNumbered?.point ?? interpolated?.point;
    requireNeighborhoodMatch = exactNeighborhoodMismatch || firstNumbered?.neighborhood === "mismatch" ||
        interpolated?.neighborhood === "mismatch";
    if (original && !requireNeighborhoodMatch) return original;

    const usable = (point: Coordinates) => !canUseAlternative || canUseAlternative(point);
    if (requireNeighborhoodMatch) {
        const match = numbered.find(location => location.neighborhood === "match" && usable(location.point));
        if (match) return match.point;
        if (interpolated?.neighborhood === "match" && usable(interpolated.point)) return interpolated.point;
    }

    if (!requireAddressMatch) {
        const arcgisStreet = await geocodeArcGIS(true);
        if (arcgisStreet && (!requireNeighborhoodMatch || usable(arcgisStreet))) return arcgisStreet;
        const nominatimStreet = (await geocodeNominatim(true)).find(location =>
            location.neighborhood !== "mismatch" &&
            (!requireNeighborhoodMatch || (location.neighborhood === "match" && usable(location.point)))
        );
        if (nominatimStreet) return nominatimStreet.point;
    }
    const city = cities.find(([name, uf]) => normalize(name) === normalize(wantedCity) && (!state || uf === state[0]));
    if (state && wantedCity && wantedStreet && wantedNeighborhood) {
        try {
            // The address index uses municipalities. A shop may enter its district as the city.
            const postalAddress = !city && wantedCEP ? await fetchAddressByCEP(wantedCEP) : null;
            const municipality = postalAddress && stateMatches(postalAddress.state)
                ? postalAddress.city
                : wantedCity;
            const address = {
                city: municipality, uf: state[0], street: wantedStreet,
                bairro: wantedNeighborhood, number: wantedNumber, cep: wantedCEP,
            };
            const result = lookupStreet
                ? await lookupStreet(address, streetFallback?.origin)
                : await fetch("/api/checkout/geocode-ibge", {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    signal: AbortSignal.timeout(1500),
                    body: JSON.stringify({ origin: streetFallback?.origin, address }),
                }).then(response => response.ok ? response.json() : null);
            const point = position(result?.point?.latitude, result?.point?.longitude);
            const range = result?.range;
            if (point && (!streetFallback || (Number.isFinite(range?.min) && Number.isFinite(range?.max) &&
                range.min >= 0 && range.min <= range.max && streetFallback.acceptsRange(range)))) {
                return point;
            }
        } catch {
            // An unavailable local index must not interrupt the existing fallback chain.
        }
    }

    if (requireAddressMatch) return null;

    // A generic CEP or city point cannot resolve a known neighborhood mismatch.
    if (original) return original;

    // BrasilAPI v2 may have CEP coordinates even when no house/street is mapped.
    if (wantedCEP) {
        const postal = await requestJson(`https://brasilapi.com.br/api/cep/v2/${wantedCEP}`);
        if (postal && cityMatches(postal.city) && stateMatches(postal.state)) {
            const coords = position(postal.location?.coordinates?.latitude, postal.location?.coordinates?.longitude);
            if (coords) {
                const local = neighborhoodPostalCandidate as Coordinates | null;
                // Correct CEP metadata does not guarantee correct coordinates. Only override
                // when independent neighborhood evidence disagrees substantially or metadata conflicts.
                if (local && (neighborhoodStatus(postal.neighborhood) === "mismatch" ||
                    (postal.street && !streetMatches(postal.street)) ||
                    calculateDistanceKm(coords.latitude, coords.longitude, local.latitude, local.longitude) > 2)) {
                    return local;
                }
                return coords;
            }
        }
    }

    if (neighborhoodPostalCandidate) return neighborhoodPostalCandidate;
    if (postalCandidate) return postalCandidate;

    // This final reference is bundled with the app: outages, rejected credentials,
    // missing CEPs and unmapped streets must NEVER turn a complete address into null.
    const reference = city || state;
    console.warn("[geocoding] using approximate offline reference", { city: wantedCity, state: wantedState, level: city ? "city" : state ? "state" : "country" });
    return reference
        ? { latitude: reference[2], longitude: reference[3] }
        : { latitude: -14.235, longitude: -51.9253 };

}


/**
 * 3. Transforma Coordenadas em Endereço (Reverse Geocoding)
 * Tenta Google Maps primeiro (se tiver chave), fallback para Nominatim.
 */
export async function fetchAddressByCoordinates(lat: number, lon: number): Promise<GeoAddress | null> {
    // Tenta Google Maps API primeiro se a chave existir
    if (GOOGLE_API_KEY) {
        try {
            const res = await fetch(
                `https://maps.googleapis.com/maps/api/geocode/json?latlng=${lat},${lon}&key=${GOOGLE_API_KEY}&language=pt-BR`
            );
            const json = await res.json();
            
            if (json.results && json.results.length > 0) {
                const result = json.results[0];
                const components = result.address_components;
                
                const getComp = (type: string) => components.find((c: any) => c.types.includes(type))?.long_name || "";

                return {
                    cep: getComp("postal_code").replace("-", ""),
                    street: getComp("route"),
                    number: getComp("street_number"),
                    neighborhood: getComp("sublocality") || getComp("neighborhood") || getComp("sublocality_level_1"),
                    city: getComp("administrative_area_level_2") || getComp("locality"),
                    state: getComp("administrative_area_level_1"),
                    latitude: lat,
                    longitude: lon
                };
            }
        } catch (e) {
            console.warn("Google Maps falhou, tentando Nominatim...", e);
        }
    }

    // Fallback: Nominatim (OpenStreetMap)
    try {
        const response = await fetch(
            `https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${lat}&lon=${lon}`,
            { headers: { "User-Agent": "AppDelivery/1.0" } }
        );
        if (!response.ok) return null;
        
        const data = await response.json();
        const addr = data.address || {};

        return {
            cep: (addr.postcode || "").replace(/\D/g, ""),
            street: addr.road || "",
            neighborhood: addr.suburb || addr.neighbourhood || "",
            city: addr.city || addr.town || addr.village || "",
            state: addr.state || "",
            number: addr.house_number || "",
            latitude: lat,
            longitude: lon
        };
    } catch (error) {
        console.error("Erro no Reverse Geocoding:", error);
        return null;
    }
}

/**
 * 4. Calcula distância entre dois pontos (Haversine)
 */
export function calculateDistanceKm(lat1: number, lon1: number, lat2: number, lon2: number): number {
    const toRad = (deg: number) => (deg * Math.PI) / 180;
    const R = 6371; // Raio da terra em KM
    const dLat = toRad(lat2 - lat1);
    const dLon = toRad(lon2 - lon1);
    const a =
        Math.sin(dLat / 2) * Math.sin(dLat / 2) +
        Math.cos(toRad(lat1)) *
        Math.cos(toRad(lat2)) *
        Math.sin(dLon / 2) *
        Math.sin(dLon / 2);
    const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
    return R * c;
}

