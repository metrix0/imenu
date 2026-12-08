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
    postalMatchOnly?: true;
    latitude?: number | null;
    longitude?: number | null;
};

const ARCGIS_GEOCODE_URL = "https://geocode.arcgis.com/arcgis/rest/services/World/GeocodeServer";
const NOMINATIM_URL = "https://nominatim.openstreetmap.org";
const normalizeGeocodeText = (value: unknown) => String(value ?? "")
    .normalize("NFD").replace(/[\u0300-\u036f]/g, "")
    .toLowerCase().replace(/[^a-z0-9]+/g, " ").replace(/\s+/g, " ").trim();


// Bound both connection and JSON parsing: one hung provider must not block checkout.
const requestJson = async (url: string, timeoutMs = 4000, options?: RequestInit): Promise<any> => {
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    try {
        return await Promise.race([
            (async () => {
                const response = await fetch(url, { ...options, signal: controller.signal });
                return response.ok ? await response.json() : null;
            })(),
            new Promise<null>((resolve) => {
                timer = setTimeout(() => { controller.abort(); resolve(null); }, timeoutMs);
            }),
        ]);
    } catch { return null; }
    finally { clearTimeout(timer!); }
};

// Nominatim requires application identification. Browsers control User-Agent
// and Referer themselves; retain the app origin instead of forging those headers.
const requestNominatim = (url: string) => requestJson(url, 4000,
    typeof window === "undefined"
        ? { headers: { "User-Agent": "iMenu/1.0 (https://imenuapp.com.br)", Accept: "application/json" } }
        : { referrerPolicy: "origin" },
);

type PostalStreetLookup = (city: string, uf: string, cep: string) =>
    Promise<{ street: string; neighborhood: string } | null>;

async function lookupPostalStreet(city: string, uf: string, cep: string, timeoutMs = 4000) {
    return requestJson("/api/checkout/geocode-ibge?" + new URLSearchParams({ city, uf, cep }), timeoutMs);
}

/**
 * 1. Busca dados do endereço via CEP. BrasilAPI remains the primary source.
 * ViaCEP supplies postal address data if BrasilAPI fails. Only then use an
 * exact ArcGIS postal match and the existing IBGE address index.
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

        const via = await requestJson(`https://viacep.com.br/ws/${cleanCep}/json/`);
        if (via && !via.erro &&
            typeof via.cep === "string" && via.cep.replace(/\D/g, "") === cleanCep &&
            typeof via.localidade === "string" && via.localidade.trim() &&
            states.some(([uf]) => uf === via.uf) &&
            typeof via.logradouro === "string" && typeof via.bairro === "string") {
            return {
                cep: cleanCep,
                state: via.uf,
                city: via.localidade.trim(),
                neighborhood: via.bairro.trim(),
                street: via.logradouro.trim(),
                latitude: null,
                longitude: null,
            };
        }

        const params = new URLSearchParams({
            SingleLine: cleanCep.slice(0, 5) + "-" + cleanCep.slice(5) + ", Brasil",
            f: "json", outFields: "Addr_type,City,RegionAbbr,Postal",
            sourceCountry: "BRA", maxLocations: "10", forStorage: "false",
        });
        const result = await requestJson(
            ARCGIS_GEOCODE_URL + "/findAddressCandidates?" + params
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

        const local = await lookupLocal(first.City, first.RegionAbbr, cleanCep).catch(() => null);
        const base = {
            cep: cleanCep, state: first.RegionAbbr, city: first.City,
            latitude: null, longitude: null,
        };
        if (typeof local?.street !== "string" || !local.street.trim() ||
            typeof local.neighborhood !== "string" || !local.neighborhood.trim()) {
            // An exact postal match confirms the municipality, not a citywide CEP.
            // Never use postal centroid coordinates as a restaurant or delivery address.
            return { ...base, neighborhood: "", street: "", postalMatchOnly: true };
        }
        return { ...base, neighborhood: local.neighborhood, street: local.street };
    } catch {
        return null;
    }
}


/**
 * 2. Transforma Endereço (texto) em Coordenadas
 */
// Normalize structural address identifiers without changing the displayed address.
function expandStreetAbbreviations(value: unknown): string {
    return normalizeGeocodeText(value)
        .replace(/\b(?:qd|q)(?= \d+[a-z]?\b)/g, "quadra")
        .replace(/\b(?:cj|conj)(?= [a-z0-9]+\b)/g, "conjunto")
        .replace(/\b(?:edf|edif)\b/g, "edificio")
        .replace(/\blt(?= [a-z0-9]+\b)/g, "lote")
        .replace(/\bbl(?= [a-z0-9]+\b)/g, "bloco");
}

export function structuredStreetName(value: unknown): string | null {
    const name = expandStreetAbbreviations(value)
        .replace(/^edificio /, "")
        .replace(/^area (?=ade )/, "")
        .replace(/^quadra (?=q[a-z]{1,4} \d)/, "");
    return /^(?:quadra \d+[a-z]?|q[a-z]{1,4} \d+[a-z]?|ade \d+[a-z]?|lote \d+[a-z]?|bloco (?:\d+[a-z]?|[a-z]))(?: |$)/.test(name)
        ? name : null;
}

// A coded street may have an official name after a dash (e.g. Rua VN 58 - Helena ...).
export function streetNameVariants(value: unknown): string[] {
    const structured = structuredStreetName(value);
    if (structured) return [structured];
    const raw = String(value ?? "");
    const alias = /^(?:(?:rua|r\.?|avenida|av\.?)\s+)?[a-z]{1,8}\s+\d+[a-z]?\s*[-–—]\s*(.+)$/i.exec(raw)?.[1];
    const normalized = (name: string) => expandStreetAbbreviations(name)
        .replace(/\b(rua|avenida|av|r|travessa|estrada|rodovia|praca|alameda|doutor|dr|de|da|do|dos|das)\b/g, " ")
        .replace(/\s+/g, " ").trim();
    return [...new Set([normalized(raw), ...(alias ? [normalized(alias)] : [])].filter(Boolean))];
}

export function streetNamesMatch(left: unknown, right: unknown): boolean {
    const structuredLeft = structuredStreetName(left);
    const structuredRight = structuredStreetName(right);
    // Do not fuzzy-match numbered or lettered block identifiers.
    if (structuredLeft || structuredRight) return structuredLeft !== null && structuredLeft === structuredRight;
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
    const TOMTOM_API_KEY = process.env.NEXT_PUBLIC_TOMTOM_API_KEY?.trim();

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

    const normalize = normalizeGeocodeText;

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
                ".json?key=" + encodeURIComponent(TOMTOM_API_KEY) + "&countrySet=BR&limit=5&language=pt-BR"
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
                const json = await requestJson(
                    ARCGIS_GEOCODE_URL + "/findAddressCandidates?" + params.toString()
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
            const results = await requestNominatim(
                NOMINATIM_URL + "/search?format=jsonv2&addressdetails=1&limit=5&countrycodes=br&q=" +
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
 * 3. Reverse geocoding uses the same bounded providers and precision hierarchy
 * as forward geocoding. Never replace the original GPS coordinates with a match.
 */
export async function fetchAddressByCoordinates(lat: number, lon: number): Promise<GeoAddress | null> {
    if (!Number.isFinite(lat) || !Number.isFinite(lon) || lat < -34 || lat > 6 || lon < -74 || lon > -28) return null;
    type ReverseCandidate = { address: GeoAddress; precision: number };
    const text = (value: unknown) => typeof value === "string" ? value.trim() : "";
    const normalize = normalizeGeocodeText;
    const candidate = (raw: Partial<GeoAddress>, precision: number): ReverseCandidate | null => {
        const state = states.find(([uf, name]) => [normalize(uf), normalize(name)].includes(normalize(raw.state).replace(/^br /, "")));
        const city = text(raw.city), street = text(raw.street);
        if (!state || !city || !street) return null;
        const cep = text(raw.cep).replace(/\D/g, "");
        const neighborhood = text(raw.neighborhood);
        const number = text(raw.number);
        return { precision, address: {
            cep: cep.length === 8 ? cep : "", state: state[0], city, street,
            neighborhood: normalize(neighborhood) === normalize(city) ? "" : neighborhood,
            number: /^\d+[a-z]?$/i.test(number) ? number : "",
            latitude: lat, longitude: lon,
        } };
    };
    // Reverse services may return distant buildings. Keep a street-level result,
    // but only suggest a house number for a nearby address.
    const nearby = (latitude: unknown, longitude: unknown, maxKm = 0.05) => {
        const y = Number(latitude), x = Number(longitude);
        return latitude != null && longitude != null && Number.isFinite(y) && Number.isFinite(x) &&
            calculateDistanceKm(lat, lon, y, x) <= maxKm;
    };
    const arcgis = async () => {
        const params = new URLSearchParams({ location: `${lon},${lat}`, f: "json",
            langCode: "pt-BR", featureTypes: "PointAddress,Subaddress,StreetAddress,StreetName", forStorage: "false" });
        const result = await requestJson(ARCGIS_GEOCODE_URL + "/reverseGeocode?" + params);
        const a = result?.address;
        if (!a || a.CountryCode !== "BRA" || !["PointAddress", "Subaddress", "StreetAddress", "StreetName"].includes(a.Addr_type) ||
            !nearby(result.location?.y, result.location?.x, 0.15)) return null;
        const number = text(a.AddNum);
        const street = number && text(a.Address).endsWith(" " + number)
            ? text(a.Address).slice(0, -number.length - 1) : text(a.Address);
        const exact = ["PointAddress", "Subaddress"].includes(a.Addr_type);
        const hasNumber = nearby(result.location?.y, result.location?.x) && Boolean(number);
        return candidate({ street, number: hasNumber ? number : "", city: a.City,
            state: a.RegionAbbr || a.Region, neighborhood: a.Neighborhood || a.District, cep: a.Postal },
            hasNumber ? (exact ? 3 : 1) : 0);
    };
    const tomtom = async () => {
        const key = process.env.NEXT_PUBLIC_TOMTOM_API_KEY?.trim();
        if (!key) return null;
        const params = new URLSearchParams({ key, language: "pt-BR", radius: "100" });
        const result = await requestJson(`https://api.tomtom.com/search/2/reverseGeocode/${lat},${lon}.json?` + params);
        const match = result?.addresses?.[0], a = match?.address;
        if (!a || a.countryCode !== "BR") return null;
        const [y, x] = text(match.position).split(",");
        const hasNumber = nearby(y, x) && Boolean(a.streetNumber);
        return candidate({ street: a.streetName, number: hasNumber ? a.streetNumber : "",
            city: a.municipality, state: a.countrySubdivisionCode || a.countrySubdivision,
            neighborhood: a.municipalitySubdivision || a.neighbourhood, cep: a.postalCode }, hasNumber ? 2 : 0);
    };
    const nominatim = async () => {
        const result = await requestNominatim(NOMINATIM_URL + "/reverse?" + new URLSearchParams({
            format: "jsonv2", lat: String(lat), lon: String(lon), addressdetails: "1",
        }));
        const a = result?.address;
        if (!a || a.country_code !== "br" || !nearby(result.lat, result.lon, 0.15)) return null;
        const hasNumber = nearby(result.lat, result.lon) && Boolean(a.house_number);
        return candidate({ street: a.road || a.pedestrian || a.residential,
            number: hasNumber ? a.house_number : "", city: a.city || a.town || a.village || a.municipality,
            state: a["ISO3166-2-lvl4"] || a.state, neighborhood: a.suburb || a.neighbourhood || a.city_district || a.quarter,
            cep: a.postcode }, hasNumber ? 2 : 0);
    };
    const matches = (await Promise.all([arcgis(), tomtom(), nominatim()]))
        .filter((match): match is ReverseCandidate => match !== null)
        .sort((a, b) => b.precision - a.precision);
    if (matches.length) {
        // Only combine missing details from a consistent street, city, state and CEP.
        for (const { address } of matches) {
            for (const { address: other } of matches) {
                if (address.state !== other.state || normalize(address.city) !== normalize(other.city) ||
                    !streetNamesMatch(address.street, other.street) ||
                    (address.cep && other.cep && address.cep !== other.cep) ||
                    (address.number && other.number && address.number !== other.number)) continue;
                address.cep ||= other.cep;
                address.neighborhood ||= other.neighborhood;
            }
        }
        const best = matches[0].address;
        if (!best.neighborhood && best.cep) {
            // Reuse the existing IBGE postal lookup, never scan a state's GPS points.
            const local = await lookupPostalStreet(best.city, best.state, best.cep, 1500);
            if (local && streetNamesMatch(best.street, local.street)) best.neighborhood = text(local.neighborhood);
        }
        return best.neighborhood ? best : matches.find(match => match.address.neighborhood)?.address ?? best;
    }
    // Preserve the existing optional Google fallback only if the shared providers fail.
    const key = process.env.NEXT_PUBLIC_GOOGLE_MAPS_API_KEY;
    if (!key) return null;
    const result = await requestJson("https://maps.googleapis.com/maps/api/geocode/json?" +
        new URLSearchParams({ latlng: `${lat},${lon}`, key, language: "pt-BR" }));
    for (const match of Array.isArray(result?.results) ? result.results : []) {
        const components = match.address_components;
        if (!Array.isArray(components)) continue;
        const component = (type: string, field = "long_name") =>
            components.find((c: any) => c.types?.includes(type))?.[field] || "";
        if (component("country", "short_name") !== "BR" || !nearby(match.geometry?.location?.lat, match.geometry?.location?.lng, 0.15)) continue;
        const address = candidate({ street: component("route"),
            number: nearby(match.geometry?.location?.lat, match.geometry?.location?.lng) ? component("street_number") : "",
            city: component("administrative_area_level_2") || component("locality"),
            state: component("administrative_area_level_1", "short_name"),
            neighborhood: component("sublocality_level_1") || component("sublocality") || component("neighborhood"),
            cep: component("postal_code") }, 0);
        if (address) return address.address;
    }
    return null;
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
