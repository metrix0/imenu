import { fetchCoordinates, fetchAddressByCEP, fetchAddressByCoordinates, calculateDistanceKm } from "./geocodingBase";
import { cities, states } from "./brazilianMunicipalities";

const cases = [
    { input: "Rua Otavio Alves Ourique, 90, Canudos, Novo Hamburgo - Rio Grande do Sul, 93544385, Brasil", city: "Novo Hamburgo", street: "Rua Otavio Alves Ourique", number: "90", uf: "RS", lat: -29.686, lon: -51.12 },
    { input: "Rua Lucas Carneiro, 116, Recanto Tranquilo, Lavrinhas - SP, 12760-142, Brasil", city: "Lavrinhas", street: "Rua Lucas Carneiro", number: "116", uf: "SP", lat: -22.572, lon: -44.902 },
    { input: "Rua das Araras, 64, Jardim Mavisou, Lavrinhas - SP, 12760-246, Brasil", city: "Lavrinhas", street: "Rua das Araras", number: "64", uf: "SP", lat: -22.57, lon: -44.9 },
];
const originalFetch = global.fetch;
const keys = ["NEXT_PUBLIC_ARCGIS_API_KEY", "NEXT_PUBLIC_TOMTOM_API_KEY", "NEXT_PUBLIC_GOOGLE_MAPS_API_KEY"];
const originalKeys = keys.map(k => process.env[k]);
const reply = (data: unknown, ok = true) => ({ ok, json: async () => data }) as Response;
function candidate(c = cases[0], type = "PointAddress", overrides = {}) {
    return { score: 100, attributes: { Addr_type: type, StName: c.street, AddNum: c.number, City: c.city, RegionAbbr: c.uf, Postal: "", ...overrides }, location: { y: c.lat, x: c.lon } };
}
function providers(handler: (url: URL) => Response | Promise<Response>) {
    global.fetch = jest.fn(async input => handler(new URL(String(input)))) as typeof fetch;
}
function arcgisOnly(data: unknown[]) {
    providers(url => reply(url.hostname.includes("arcgis.com") ? { candidates: data } : []));
}
beforeEach(() => {
    keys.forEach(k => process.env[k] = "");
    jest.spyOn(console, "log").mockImplementation(() => undefined);
    jest.spyOn(console, "warn").mockImplementation(() => undefined);
});
afterEach(() => {
    global.fetch = originalFetch;
    keys.forEach((k, i) => originalKeys[i] === undefined ? delete process.env[k] : process.env[k] = originalKeys[i]);
    jest.restoreAllMocks();
    jest.useRealTimers();
});

describe.each(cases)("reported address: $street", c => {
    it("retains an exact number even with missing/stale provider CEP", async () => {
        arcgisOnly([candidate(c)]);
        expect(await fetchCoordinates(c.input)).toEqual({ latitude: c.lat, longitude: c.lon });
    });
    it("accepts a street if the building number is not mapped", async () => {
        arcgisOnly([candidate(c, "StreetName", { AddNum: "" })]);
        expect(await fetchCoordinates(c.input)).toEqual({ latitude: c.lat, longitude: c.lon });
    });
    it("returns the correct municipal reference when every provider is down", async () => {
        providers(() => { throw new Error("offline"); });
        const city = cities.find(([name, uf]) => name === c.city && uf === c.uf)!;
        expect(await fetchCoordinates(c.input)).toEqual({ latitude: city[2], longitude: city[3] });
    });
});

it("uses public ArcGIS without a token even when an API key is set", async () => {
    process.env.NEXT_PUBLIC_ARCGIS_API_KEY = "invalid-key";
    arcgisOnly([candidate(cases[0])]);
    expect(await fetchCoordinates(cases[0].input)).toEqual({ latitude: cases[0].lat, longitude: cases[0].lon });
    const urls = (global.fetch as jest.Mock).mock.calls
        .map(([url]) => new URL(String(url)))
        .filter((url: URL) => url.pathname.endsWith("/findAddressCandidates"));
    expect(urls).toHaveLength(1);
    expect(urls[0].hostname).toBe("geocode.arcgis.com");
    expect(urls[0].searchParams.has("token")).toBe(false);
});

it("tries another exact provider before accepting an ArcGIS street approximation", async () => {
    process.env.NEXT_PUBLIC_TOMTOM_API_KEY = "test";
    const c = cases[0];
    providers(url => {
        if (url.hostname.includes("arcgis")) return reply({ candidates: [candidate(c, "StreetName", { AddNum: "" })] });
        if (url.hostname === "api.tomtom.com") return reply({ results: [{ address: { streetName: c.street, streetNumber: c.number, municipality: c.city, countrySubdivisionCode: c.uf }, position: { lat: -29.69, lon: -51.13 } }] });
        return reply([]);
    });
    expect(await fetchCoordinates(c.input)).toEqual({ latitude: -29.69, longitude: -51.13 });
});
it("prefers a rooftop from another provider over an interpolated numbered street", async () => {
    const c = cases[0];
    providers(url => url.hostname.includes("arcgis") ? reply({ candidates: [candidate(c, "StreetAddress")] }) : reply([{ address: { road: c.street, house_number: c.number, city: c.city, state: "Rio Grande do Sul" }, lat: -29.69, lon: -51.13 }]));
    expect(await fetchCoordinates(c.input)).toEqual({ latitude: -29.69, longitude: -51.13 });
});
it("accepts a numbered StreetAddress when no rooftop exists", async () => {
    arcgisOnly([candidate(cases[0], "StreetAddress")]);
    expect(await fetchCoordinates(cases[0].input)).toEqual({ latitude: cases[0].lat, longitude: cases[0].lon });
});
describe("ArcGIS interpolation in a different neighborhood", () => {
    const c = cases[0];
    const wrongNeighborhood = candidate(c, "StreetAddress", { Nbrhd: "Outro Bairro" });
    const correctStreet = {
        ...candidate(c, "StreetName", { AddNum: "", Nbrhd: "Canudos" }),
        score: 96,
        location: { y: -29.69, x: -51.13 },
    };

    it("prefers a street in the requested neighborhood even when the interpolation scores higher", async () => {
        arcgisOnly([wrongNeighborhood, correctStreet]);
        expect(await fetchCoordinates(c.input)).toEqual({ latitude: -29.69, longitude: -51.13 });
    });

    it("tries a matching neighborhood from Nominatim before keeping the interpolation", async () => {
        providers(url => {
            if (url.hostname.includes("arcgis.com")) return reply({ candidates: [wrongNeighborhood] });
            return reply([{
                address: { road: c.street, city: c.city, suburb: "Canudos" },
                lat: -29.69,
                lon: -51.13,
            }]);
        });
        expect(await fetchCoordinates(c.input)).toEqual({ latitude: -29.69, longitude: -51.13 });
    });

    it("keeps the original interpolation when the matching point cannot produce a fee", async () => {
        arcgisOnly([wrongNeighborhood, correctStreet]);
        expect(await fetchCoordinates(c.input, () => false)).toEqual({ latitude: c.lat, longitude: c.lon });
    });

    it("keeps the original interpolation when there is no better point", async () => {
        arcgisOnly([wrongNeighborhood]);
        expect(await fetchCoordinates(c.input)).toEqual({ latitude: c.lat, longitude: c.lon });
    });
});
it.each(["TomTom", "Nominatim"])("checks the neighborhood returned by %s", async provider => {
    const c = cases[0];
    process.env.NEXT_PUBLIC_TOMTOM_API_KEY = "test";
    const alternate = { latitude: -29.69, longitude: -51.13 };
    providers(url => {
        if (url.hostname.includes("arcgis.com")) {
            return reply({ candidates: [{
                ...candidate(c, "StreetName", { AddNum: "", Nbrhd: "Canudos" }),
                location: { y: alternate.latitude, x: alternate.longitude },
            }] });
        }
        if (url.hostname === "api.tomtom.com") {
            return reply({ results: provider === "TomTom" ? [{
                address: { streetName: c.street, streetNumber: c.number, municipality: c.city, municipalitySubdivision: "Outro Bairro" },
                position: { lat: c.lat, lon: c.lon },
            }] : [] });
        }
        return reply(provider === "Nominatim" ? [{
            address: { road: c.street, house_number: c.number, city: c.city, suburb: "Outro Bairro" },
            lat: c.lat,
            lon: c.lon,
        }] : []);
    });
    expect(await fetchCoordinates(c.input)).toEqual(alternate);
    expect(await fetchCoordinates(c.input, () => false)).toEqual({ latitude: c.lat, longitude: c.lon });
});

it("tries the matching street when TomTom omits the neighborhood and ArcGIS detects a conflict", async () => {
    const c = cases[0];
    process.env.NEXT_PUBLIC_TOMTOM_API_KEY = "test";
    providers(url => {
        if (url.hostname.includes("arcgis.com")) {
            return reply({ candidates: [
                candidate(c, "StreetAddress", { Nbrhd: "Outro Bairro" }),
                { ...candidate(c, "StreetName", { AddNum: "", Nbrhd: "Canudos" }), location: { y: -29.69, x: -51.13 } },
            ] });
        }
        if (url.hostname === "api.tomtom.com") return reply({ results: [{
            address: { streetName: c.street, streetNumber: c.number, municipality: c.city },
            position: { lat: c.lat, lon: c.lon },
        }] });
        return reply([]);
    });
    expect(await fetchCoordinates(c.input)).toEqual({ latitude: -29.69, longitude: -51.13 });
});

it("does not let a wrong number hide a later exact number", async () => {
    arcgisOnly([candidate(cases[0], "PointAddress", { AddNum: "92" }), { ...candidate(), score: 98, location: { y: -29.69, x: -51.13 } }]);
    expect(await fetchCoordinates(cases[0].input)).toEqual({ latitude: -29.69, longitude: -51.13 });
});
it("retries the street without the number or erroneous CEP", async () => {
    providers(url => reply(url.hostname.includes("arcgis") ? { candidates: url.searchParams.get("SingleLine")?.includes("93544385") ? [] : [candidate(cases[0], "StreetName")] } : []));
    expect(await fetchCoordinates(cases[0].input)).toEqual({ latitude: cases[0].lat, longitude: cases[0].lon });
});
it("uses valid CEP coordinates before the offline city reference", async () => {
    providers(url => reply(url.hostname === "brasilapi.com.br" ? { city: "Novo Hamburgo", state: "RS", location: { coordinates: { latitude: "-29.69", longitude: "-51.13" } } } : []));
    expect(await fetchCoordinates(cases[0].input)).toEqual({ latitude: -29.69, longitude: -51.13 });
});
it.each([null, "", "NaN", Infinity, 0, 91])("discards invalid coordinates %s and uses the next candidate", async value => {
    arcgisOnly([{ ...candidate(), location: { y: value, x: value } }, { ...candidate(), score: 98 }]);
    // A malformed first record must not prevent a usable result (at least street-level).
    expect(await fetchCoordinates(cases[0].input)).toEqual({ latitude: cases[0].lat, longitude: cases[0].lon });
});
it.each([{ City: "Outra cidade" }, { RegionAbbr: "SP" }, { StName: "Rua totalmente diferente" }])("rejects unrelated candidates %j", async overrides => {
    arcgisOnly([candidate(cases[0], "PointAddress", overrides)]);
    const city = cities.find(([name]) => name === "Novo Hamburgo")!;
    expect(await fetchCoordinates(cases[0].input)).toEqual({ latitude: city[2], longitude: city[3] });
});
it("returns a location for malformed provider bodies and HTTP failures", async () => {
    providers(() => reply({ error: { code: 403 } }, false));
    expect(await fetchCoordinates(cases[1].input)).toEqual(expect.objectContaining({ latitude: expect.any(Number), longitude: expect.any(Number) }));
});
it("bounds a hung connection and JSON body, then uses offline coordinates", async () => {
    jest.useFakeTimers();
    providers(() => new Promise<Response>(() => {}));
    const result = fetchCoordinates(cases[0].input);
    await jest.advanceTimersByTimeAsync(20000);
    expect(await result).toEqual(expect.objectContaining({ latitude: expect.any(Number), longitude: expect.any(Number) }));
    expect(jest.getTimerCount()).toBe(0);
});
it("bounds a hung JSON body", async () => {
    jest.useFakeTimers();
    providers(() => ({ ok: true, json: () => new Promise(() => {}) }) as Response);
    const result = fetchCoordinates(cases[1].input);
    await jest.advanceTimersByTimeAsync(20000);
    expect(await result).toEqual(expect.objectContaining({ latitude: expect.any(Number), longitude: expect.any(Number) }));
});
it("handles the existing no-number/CEP lookup format", async () => {
    providers(() => reply([]));
    const city = cities.find(([name]) => name === "Lavrinhas")!;
    expect(await fetchCoordinates("Rua das Araras, Jardim Mavisou, Lavrinhas - SP, Brasil")).toEqual({ latitude: city[2], longitude: city[3] });
});
it("has an offline fallback even for unknown cities or empty input", async () => {
    providers(() => { throw new Error("offline"); });
    for (const input of ["Rua A, 1, Centro, Cidade Desconhecida - SP, 12345678, Brasil", ""]) {
        const coords = await fetchCoordinates(input);
        expect(Number.isFinite(coords.latitude) && Number.isFinite(coords.longitude)).toBe(true);
    }
});
it("ships valid municipal coordinates and disambiguates same-name cities by state", async () => {
    expect(cities.length).toBeGreaterThan(5500);
    expect(states).toHaveLength(27);
    for (const [, uf, lat, lon] of cities) {
        expect(states.some(([state]) => state === uf)).toBe(true);
        expect(lat).toBeGreaterThan(-34); expect(lat).toBeLessThan(6);
        expect(lon).toBeGreaterThan(-74); expect(lon).toBeLessThan(-28);
    }
    providers(() => reply([]));
    for (const uf of ["SP", "RS"]) {
        const reference = cities.find(([name, state]) => name === "Santa Maria" && state === uf);
        if (reference) expect(await fetchCoordinates(`Rua A, 1, Centro, Santa Maria - ${uf}, 12345678, Brasil`)).toEqual({ latitude: reference[2], longitude: reference[3] });
    }
});
it("bounds CEP lookups used by neighborhood delivery too", async () => {
    jest.useFakeTimers();
    providers(() => new Promise<Response>(() => {}));
    const result = fetchAddressByCEP("12760142");
    await jest.advanceTimersByTimeAsync(12000);
    expect(await result).toBeNull();
});

// Actual ArcGIS responses observed 2026-11-04, rather than idealized score-100 fixtures.
it("accepts the reported Novo Hamburgo interpolated address despite its differing postal code", async () => {
    arcgisOnly([{ score: 99.41, attributes: { Addr_type: "StreetAddress", AddNum: "90", StName: "Otávio Alves Ourique", City: "Novo Hamburgo", RegionAbbr: "RS", Postal: "93544-425" }, location: { y: -29.695852764794, x: -51.085343282747 } }]);
    expect(await fetchCoordinates(cases[0].input)).toEqual({ latitude: -29.695852764794, longitude: -51.085343282747 });
});
it("accepts the actual 89.15-score Araras street result", async () => {
    arcgisOnly([{ score: 89.15, attributes: { Addr_type: "StreetName", AddNum: "", StName: "Araras", City: "Lavrinhas", RegionAbbr: "SP", Postal: "12760-000" }, location: { y: -22.554403197457, x: -44.92227705416 } }]);
    expect(await fetchCoordinates(cases[2].input)).toEqual({ latitude: -22.554403197457, longitude: -44.92227705416 });
});
it("retains the actual Lucas Carneiro postal candidate when finer references are unavailable", async () => {
    arcgisOnly([{ score: 81.25, attributes: { Addr_type: "Postal", StName: "", City: "Lavrinhas", RegionAbbr: "SP", Postal: "12760" }, location: { y: -22.5636654, x: -44.9246267 } }]);
    expect(await fetchCoordinates(cases[1].input)).toEqual({ latitude: -22.5636654, longitude: -44.9246267 });
});
it("does not replace an exact address with a higher-score street", async () => {
    arcgisOnly([candidate(cases[0], "StreetName"), { ...candidate(), score: 97, location: { y: -29.69, x: -51.13 } }]);
    expect(await fetchCoordinates(cases[0].input)).toEqual({ latitude: -29.69, longitude: -51.13 });
});

describe("IBGE street fallback", () => {
    const input = "Rua José Demoliner, 148, Demoliner, Erechim - RS, 99702-609, Brasil";
    const point = { latitude: -27.612958, longitude: -52.225898 };
    const range = { min: 7.65, max: 7.76 };
    const origin = { latitude: -27.6402584, longitude: -52.2972858 };
    const cep = { latitude: -27.64, longitude: -52.28 };

    function mockFallbackProviders() {
        global.fetch = jest.fn(async input => {
            const url = new URL(String(input), "https://i.menu");
            if (url.pathname === "/api/checkout/geocode-ibge") return reply({ point, range });
            if (url.hostname === "brasilapi.com.br") return reply({ city: "Erechim", state: "RS", location: { coordinates: cep } });
            if (url.hostname.includes("arcgis.com")) return reply({ candidates: [] });
            return reply([]);
        }) as typeof fetch;
    }

    test("uses IBGE for a store address without a delivery origin", async () => {
        mockFallbackProviders();
        expect(await fetchCoordinates(input)).toEqual(point);
        const [, options] = (global.fetch as jest.Mock).mock.calls.find(([url]) => url === "/api/checkout/geocode-ibge")!;
        expect(JSON.parse(options.body)).not.toHaveProperty("origin");
    });

    test("looks up the municipality by CEP when the store entered its district as the city", async () => {
        mockFallbackProviders();
        expect(await fetchCoordinates(input.replace("Erechim", "Distrito"))).toEqual(point);
        const [, options] = (global.fetch as jest.Mock).mock.calls.find(([url]) => url === "/api/checkout/geocode-ibge")!;
        expect(JSON.parse(options.body)).toMatchObject({ address: { city: "Erechim", uf: "RS" } });
    });

    test("uses a consistent IBGE range before the CEP fallback", async () => {
        mockFallbackProviders();
        const acceptsRange = jest.fn(() => true);
        expect(await fetchCoordinates(input, undefined, { origin, acceptsRange })).toEqual(point);
        expect(acceptsRange).toHaveBeenCalledWith(range);
        const calls = (global.fetch as jest.Mock).mock.calls;
        const [, options] = calls.find(([url]) => url === "/api/checkout/geocode-ibge")!;
        expect(JSON.parse(options.body)).toMatchObject({ address: { city: "Erechim", uf: "RS", bairro: "Demoliner", number: "148" } });
        expect(calls.some(([url]) => String(url).includes("brasilapi.com.br"))).toBe(false);
    });

    test("continues to CEP when the local range crosses delivery tiers", async () => {
        mockFallbackProviders();
        expect(await fetchCoordinates(input, undefined, { origin, acceptsRange: () => false })).toEqual(cep);
    });

    test("rejects an ArcGIS point in a different bairro", async () => {
        const c = cases[0];
        const valid = { latitude: -29.69, longitude: -51.13 };
        arcgisOnly([
            candidate(c, "PointAddress", { Nbrhd: "Outro Bairro" }),
            { ...candidate(c, "PointAddress", { Nbrhd: "Canudos" }), score: 97, location: { y: valid.latitude, x: valid.longitude } },
        ]);
        expect(await fetchCoordinates(c.input)).toEqual(valid);
    });
});

describe("specific geocoding for a citywide CEP", () => {
    const address = "Rua Bem-te-vi, 44, Novo Horizonte, Rio Paranaíba - MG, 38810000, Brasil";
    const fixture = { input: address, city: "Rio Paranaíba", street: "Rua Bem-te-vi", number: "44", uf: "MG", lat: -19.2038, lon: -46.2442 };

    it("keeps a numbered address with a citywide CEP", async () => {
        arcgisOnly([candidate(fixture)]);
        expect(await fetchCoordinates(address, undefined, undefined, true))
            .toEqual({ latitude: fixture.lat, longitude: fixture.lon });
    });

    it("rejects a postal/city point while retaining the existing fallback by default", async () => {
        const point = { latitude: -19.19, longitude: -46.24 };
        global.fetch = jest.fn(async input => {
            const url = String(input);
            if (url.includes("/api/cep/v2/")) {
                return reply({ city: fixture.city, state: fixture.uf, location: { coordinates: point } });
            }
            return reply(url.includes("arcgis.com") ? { candidates: [] } : []);
        }) as typeof fetch;
        expect(await fetchCoordinates(address, undefined, undefined, true)).toBeNull();
        expect((global.fetch as jest.Mock).mock.calls.some(([url]) => String(url).includes("/api/cep/v2/"))).toBe(false);
        expect(await fetchCoordinates(address)).toEqual(point);
    });

    it("only accepts a local street estimate when the configured tier covers its distance range", async () => {
        const point = { latitude: fixture.lat, longitude: fixture.lon };
        const range = { min: 0.1, max: 0.4 };
        global.fetch = jest.fn(async input => String(input) === "/api/checkout/geocode-ibge"
            ? reply({ point, range })
            : reply(String(input).includes("arcgis.com") ? { candidates: [] } : [])) as typeof fetch;
        expect(await fetchCoordinates(address, undefined, { origin: point, acceptsRange: ({ max }) => max <= 0.5 }, true)).toEqual(point);
        expect(await fetchCoordinates(address, undefined, { origin: point, acceptsRange: ({ max }) => max <= 0.3 }, true)).toBeNull();
    });
});

describe("Barretos delivery fee regressions", () => {
    test.each([
        ["Avenida Ranulfo Prata, 637, Jardim Universitário, Barretos - SP, 14784478, Brasil", "Ranulfo Prata", "637", 97.08, -20.581761, -48.563061],
        ["Rua VN 58 - Helena do Nascimento Botacini, 252, Conjunto Habitacional Vida Nova, Barretos - SP, 14784846, Brasil", "Helena Do Nascimento Botacini", "252", 94.75, -20.581702, -48.520419],
        ["Rua Termita Cândida de Vasconcelos, 405, Zona de Uso Diversificado Pedro Pinto Paixão, Barretos - SP, 14781140, Brasil", "Termita Candida De Vasconcelos", "405", 96, -20.520547, -48.564261],
    ] as const)("accepts the verified house despite an empty neighborhood: %s", async (input, street, number, score, lat, lon) => {
        arcgisOnly([{ score, attributes: { Addr_type: "PointAddress", StName: street, AddNum: number, City: "Barretos", RegionAbbr: "SP", Nbrhd: "", District: "Barretos" }, location: { y: lat, x: lon } }]);
        expect(await fetchCoordinates(input)).toEqual({ latitude: lat, longitude: lon });
    });
});


describe("Erechim conflicting postal fallbacks", () => {
    const input = "Rua Reno Duvílio Viero, 660, Atlântico, Erechim - RS, 99705570, Brasil";
    const local = { latitude: -27.6426585, longitude: -52.235901 };
    const wrong = { latitude: -27.63461, longitude: -52.2754 };
    const nearby = { latitude: -27.6427, longitude: -52.2358 };
    function mockPostal(point: typeof local, district = "Atlântico") {
        providers(url => {
            if (url.hostname.includes("arcgis.com")) return reply({ candidates: [{
                score: 83.35, attributes: { Addr_type: "Postal", Postal: "99705", City: "Erechim",
                    RegionAbbr: "RS", Nbrhd: "", District: district }, location: { y: local.latitude, x: local.longitude },
            }] });
            if (url.hostname === "brasilapi.com.br") return reply({
                city: "Erechim", state: "RS", street: "Rua Reno Duvílio Viero", neighborhood: "Atlântico",
                location: { coordinates: point },
            });
            return reply([]);
        });
    }
    it("rejects the misleading CEP point when ArcGIS confirms the neighborhood", async () => {
        mockPostal(wrong);
        const result = await fetchCoordinates(input);
        expect(result).toEqual(local);
        const distance = calculateDistanceKm(-27.6402584, -52.2972858, result.latitude, result.longitude);
        expect(distance).toBeGreaterThan(6);
        expect(distance).toBeLessThanOrEqual(7);
    });
    it("retains a CEP point agreeing with the neighborhood estimate", async () => {
        mockPostal(nearby);
        expect(await fetchCoordinates(input)).toEqual(nearby);
    });
    it("does not replace CEP coordinates with an unconfirmed neighborhood", async () => {
        mockPostal(wrong, "Outro Bairro");
        expect(await fetchCoordinates(input)).toEqual(wrong);
    });
});

describe("CEP lookup fallback — Primicias Forno & Afeto", () => {
    const postal = { score: 100, attributes: {
        Addr_type: "PostalExt", City: "Guarulhos", RegionAbbr: "SP", Postal: "07179-487"
    } };
    const local = { street: "Rua Sergipe", neighborhood: "Jardim Ponte Alta" };
    const expected = { cep: "07179487", city: "Guarulhos", state: "SP", ...local, latitude: null, longitude: null };

    it("uses the primary provider without calling fallbacks", async () => {
        providers(() => reply(expected));
        const lookup = jest.fn();
        expect(await fetchAddressByCEP("07179-487", lookup)).toEqual(expected);
        expect(lookup).not.toHaveBeenCalled();
        expect(global.fetch).toHaveBeenCalledTimes(1);
    });

    const via = { cep: "07179-487", localidade: "Guarulhos", uf: "SP", logradouro: local.street, bairro: local.neighborhood };

    it("uses ViaCEP after BrasilAPI fails, without ArcGIS or IBGE", async () => {
        providers(url => url.hostname === "viacep.com.br" ? reply(via) : reply({}, false));
        const lookup = jest.fn();
        expect(await fetchAddressByCEP("07179-487", lookup)).toEqual(expected);
        expect(lookup).not.toHaveBeenCalled();
        expect((global.fetch as jest.Mock).mock.calls.map(([url]) => new URL(String(url)).hostname))
            .toEqual(["brasilapi.com.br", "viacep.com.br"]);
    });

    it("preserves verified citywide CEPs and does not invent street or neighborhood", async () => {
        providers(url => url.hostname === "viacep.com.br" ? reply({
            cep: "12345-000", localidade: "Guarulhos", uf: "SP", logradouro: "", bairro: "",
        }) : reply({}, false));
        expect(await fetchAddressByCEP("12345000")).toEqual({
            cep: "12345000", city: "Guarulhos", state: "SP", street: "", neighborhood: "",
            latitude: null, longitude: null,
        });
    });

    it.each([{ erro: true }, { erro: "true" }, { cep: "00000-000" }, { uf: "XX" }, { localidade: "" }, { logradouro: null }])
    ("rejects invalid ViaCEP results %j and retains ArcGIS + IBGE fallback", async overrides => {
        providers(url => url.hostname === "viacep.com.br" ? reply({...via,...overrides}) :
            url.hostname.includes("arcgis.com") ? reply({ candidates: [postal] }) : reply({}, false));
        const lookup = jest.fn().mockResolvedValue(local);
        expect(await fetchAddressByCEP("07179487", lookup)).toEqual(expected);
        expect(lookup).toHaveBeenCalledWith("Guarulhos", "SP", "07179487");
    });

    it("falls back after a hung ViaCEP response", async () => {
        jest.useFakeTimers();
        providers(url => url.hostname === "viacep.com.br" ? new Promise<Response>(() => {}) :
            url.hostname.includes("arcgis.com") ? reply({ candidates: [postal] }) : reply({}, false));
        const result = fetchAddressByCEP("07179487", async () => local);
        await jest.advanceTimersByTimeAsync(4000);
        expect(await result).toEqual(expected);
    });

    it("falls back from BrasilAPI and ViaCEP failures to ArcGIS and the local IBGE route", async () => {
        global.fetch = jest.fn(async input => {
            const url = new URL(String(input), "https://imenuapp.com.br");
            if (url.hostname === "brasilapi.com.br" || url.hostname === "viacep.com.br") return reply({}, false);
            if (url.hostname.includes("arcgis.com")) return reply({ candidates: [postal] });
            expect(url.pathname).toBe("/api/checkout/geocode-ibge");
            expect(Object.fromEntries(url.searchParams)).toEqual({ city: "Guarulhos", uf: "SP", cep: "07179487" });
            return reply(local);
        });
        expect(await fetchAddressByCEP("07179-487")).toEqual(expected);
    });

    it("supports a direct local lookup for server-side callers", async () => {
        providers(url => url.hostname.includes("arcgis.com") ? reply({ candidates: [postal] }) : reply({}, false));
        const lookup = jest.fn().mockResolvedValue(local);
        expect(await fetchAddressByCEP("07179487", lookup)).toEqual(expected);
        expect(lookup).toHaveBeenCalledWith("Guarulhos", "SP", "07179487");
    });

    it("rejects a partial postal match and does not invent an address", async () => {
        providers(url => url.hostname.includes("arcgis.com") ? reply({ candidates: [
            { ...postal, attributes: { ...postal.attributes, Postal: "07179" } }
        ] }) : reply({}, false));
        const lookup = jest.fn();
        expect(await fetchAddressByCEP("07179487", lookup)).toBeNull();
        expect(lookup).not.toHaveBeenCalled();
    });

    it("retains the confirmed municipality without inventing a street, neighborhood or coordinates", async () => {
        providers(url => url.hostname.includes("arcgis.com") ? reply({ candidates: [postal] }) : reply({}, false));
        expect(await fetchAddressByCEP("07179487", async () => null)).toEqual({
            cep: "07179487", city: "Guarulhos", state: "SP", street: "", neighborhood: "",
            latitude: null, longitude: null, postalMatchOnly: true,
        });
    });

    it("retains the reported exact Rio Claro CEP when the IBGE lookup rejects", async () => {
        const exactPostal = { score: 100, attributes: {
            Addr_type: "PostalExt", City: "Rio Claro", RegionAbbr: "SP", Postal: "13506-751",
        }, location: { x: -47.54657232554, y: -22.403038908915 } };
        providers(url => url.hostname.includes("arcgis.com") ? reply({ candidates: [exactPostal] }) : reply({}, false));
        expect(await fetchAddressByCEP("13506-751", async () => { throw new Error("IBGE unavailable"); })).toEqual({
            cep: "13506751", city: "Rio Claro", state: "SP", street: "", neighborhood: "",
            latitude: null, longitude: null, postalMatchOnly: true,
        });
    });

    it("rejects conflicting municipalities even for exact postal matches", async () => {
        providers(url => url.hostname.includes("arcgis.com") ? reply({ candidates: [
            postal, { ...postal, attributes: { ...postal.attributes, City: "Outra cidade" } },
        ] }) : reply({}, false));
        const lookup = jest.fn();
        expect(await fetchAddressByCEP("07179487", lookup)).toBeNull();
        expect(lookup).not.toHaveBeenCalled();
    });
});

describe("shared reverse geocoding", () => {
    const lat = -22.41, lon = -47.56;
    const arcgis = (overrides = {}, location = { x: lon, y: lat }) => ({
        address: { CountryCode: "BRA", Addr_type: "PointAddress", Address: "Rua das Flores 123", AddNum: "123",
            City: "Rio Claro", RegionAbbr: "SP", Neighborhood: "Centro", Postal: "13500-040", ...overrides }, location,
    });
    const osm = { lat: String(lat), lon: String(lon), address: { country_code: "br", road: "Rua das Flores",
        city: "Rio Claro", state: "São Paulo", suburb: "Centro", postcode: "13500-040", house_number: "456" } };
    it("prefers a nearby ArcGIS point over other numbered matches and retains GPS coordinates", async () => {
        process.env.NEXT_PUBLIC_TOMTOM_API_KEY = "test";
        providers(url => reply(url.hostname.includes("arcgis") ? arcgis({}, { x: lon + 0.0001, y: lat }) :
            url.hostname.includes("tomtom") ? { addresses: [{ position: `${lat},${lon}`, address: {
                countryCode: "BR", streetName: "Rua das Flores", streetNumber: "789", municipality: "Rio Claro",
                countrySubdivisionCode: "SP", municipalitySubdivision: "Centro", postalCode: "13500-040",
            } }] } : osm));
        expect(await fetchAddressByCoordinates(lat, lon)).toEqual({ street: "Rua das Flores", number: "123",
            cep: "13500040", city: "Rio Claro", state: "SP", neighborhood: "Centro", latitude: lat, longitude: lon });
    });
    it("prefers a nearby numbered Nominatim address over an ArcGIS street interpolation", async () => {
        providers(url => reply(url.hostname.includes("arcgis") ? arcgis({ Addr_type: "StreetAddress" }) : osm));
        expect(await fetchAddressByCoordinates(lat, lon)).toMatchObject({ number: "456", state: "SP" });
    });
    it("uses TomTom if ArcGIS is unavailable", async () => {
        process.env.NEXT_PUBLIC_TOMTOM_API_KEY = "test";
        providers(url => reply(url.hostname.includes("tomtom") ? { addresses: [{ position: `${lat},${lon}`,
            address: { countryCode: "BR", streetName: "Rua das Flores", streetNumber: "123", municipality: "Rio Claro",
                countrySubdivisionCode: "BR-SP", municipalitySubdivision: "Centro", postalCode: "13500-040" } }] } : null));
        expect(await fetchAddressByCoordinates(lat, lon)).toMatchObject({ street: "Rua das Flores", number: "123", state: "SP" });
    });
    it("reuses IBGE to fill a missing neighborhood only on a matching street", async () => {
        global.fetch = jest.fn(async input => {
            const url = String(input);
            if (url.startsWith("/api/checkout/geocode-ibge?")) return reply({ street: "Rua das Flores", neighborhood: "Centro" });
            return reply(url.includes("arcgis") ? arcgis({ Neighborhood: "", District: "Rio Claro" }) : null);
        }) as typeof fetch;
        expect(await fetchAddressByCoordinates(lat, lon)).toMatchObject({ neighborhood: "Centro" });
        expect(global.fetch).toHaveBeenCalledWith(expect.stringContaining("/api/checkout/geocode-ibge?"), expect.anything());
    });
    it("rejects distant results and POIs, without inventing an address from city coordinates", async () => {
        providers(url => reply(url.hostname.includes("arcgis") ? arcgis({ Addr_type: "POI" }) :
            { ...osm, lat: String(lat + 1) }));
        expect(await fetchAddressByCoordinates(lat, lon)).toBeNull();
    });
    it("returns null after bounded provider failures", async () => {
        jest.useFakeTimers();
        global.fetch = jest.fn(() => new Promise(() => {})) as typeof fetch;
        const result = fetchAddressByCoordinates(lat, lon);
        await jest.advanceTimersByTimeAsync(4000);
        await expect(result).resolves.toBeNull();
    });
});


describe("geocoding provider request identification", () => {
    it("trims TomTom credentials for forward and reverse lookups", async () => {
        process.env.NEXT_PUBLIC_TOMTOM_API_KEY = "  test-key\n";
        providers(url => reply(url.hostname.includes("arcgis") ? { candidates: [candidate(cases[0])] } : []));
        await fetchCoordinates(cases[0].input);
        await fetchAddressByCoordinates(-22.41, -47.56);
        const urls = (global.fetch as jest.Mock).mock.calls.map(([url]) => new URL(String(url), "https://i.menu"));
        const requests = urls.filter(url => url.hostname === "api.tomtom.com");
        expect(requests).toHaveLength(2);
        expect(requests.every(url => url.searchParams.get("key") === "test-key")).toBe(true);
    });

    it("identifies forward and reverse Nominatim requests on the server", async () => {
        providers(url => reply(url.hostname.includes("arcgis") ? { candidates: [candidate(cases[0])] } : []));
        await fetchCoordinates(cases[0].input);
        await fetchAddressByCoordinates(-22.41, -47.56);
        const requests = (global.fetch as jest.Mock).mock.calls.filter(([url]) => String(url).includes("nominatim.openstreetmap.org"));
        expect(requests).toHaveLength(2);
        for (const [, options] of requests) {
            expect(options.headers["User-Agent"]).toContain("iMenu");
        }
    });

    it("uses a browser-controlled origin referrer for Nominatim", async () => {
        const originalWindow = Object.getOwnPropertyDescriptor(globalThis, "window");
        Object.defineProperty(globalThis, "window", { configurable: true, value: {} });
        try {
            providers(url => reply(url.hostname.includes("arcgis") ? { candidates: [candidate(cases[0])] } : []));
            await fetchCoordinates(cases[0].input);
            await fetchAddressByCoordinates(-22.41, -47.56);
            const requests = (global.fetch as jest.Mock).mock.calls.filter(([url]) => String(url).includes("nominatim.openstreetmap.org"));
            expect(requests).toHaveLength(2);
            for (const [, options] of requests) {
                expect(options.referrerPolicy).toBe("origin");
                expect(options.headers).toBeUndefined();
            }
        } finally {
            if (originalWindow) Object.defineProperty(globalThis, "window", originalWindow);
            else Reflect.deleteProperty(globalThis, "window");
        }
    });
});
