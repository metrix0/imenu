import { readFile, readdir } from "node:fs/promises";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { calculateDistanceKm, streetNamesMatch, streetNameVariants, structuredStreetName, type Coordinates } from "../api/geocodingBase";
import { normalizeNeighborhoodName } from "./neighborhood";

const directory = () => process.env.IMENU_CNEFE_DIRECTORY || "/var/lib/imenu/cnefe";
const normalize = (value: string) => value.normalize("NFD").replace(/[\u0300-\u036f]/g, "")
    .toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
const streetTypes = /^(?:rua|avenida|travessa|estrada|rodovia|praca|alameda|largo|viela|beco) /;
const streetAliases: Record<string, string> = {
    r: "rua", av: "avenida", dr: "doutor", drs: "doutores", dra: "doutora",
    tv: "travessa", estr: "estrada", rod: "rodovia",
};
const states = "RO AC AM RR PA AP TO MA PI CE RN PB PE AL SE BA MG ES RJ SP PR SC RS MS MT GO DF".split(" ");
const maximumPoints = 10_000;

type Municipalities = Record<string, Record<string, number>>;
type Address = { city: string; uf: string; street: string; bairro: string; number: string; cep: string };
type IndexedPoint = { lat: number; lon: number; number: string; cep: number; bairro: string; street: string };

export type CnefeMatch = {
    point: Coordinates;
    range?: { min: number; max: number };
};

async function readMunicipalities(root: string): Promise<Municipalities> {
    return JSON.parse(await readFile(join(root, "municipalities.json"), "utf8"));
}

// Older files have only the (city, street, ...) primary key. Only use a
// city-wide fallback if the complete municipality fits the point budget.
function lookupMode(db: DatabaseSync, city: number) {
    if (db.prepare("PRAGMA user_version").get()?.user_version === 2) return "indexed";
    const overflow = db.prepare("SELECT 1 FROM points WHERE city = ? LIMIT 1 OFFSET ?").get(city, maximumPoints);
    return overflow ? "streetOnly" : "legacy";
}

// A CEP alone is not a house location. Require an unambiguous street and a
// dominant neighborhood within the municipality confirmed by the postal provider.
export async function lookupCnefePostalAddress(city: string, uf: string, cep: string) {
    if (!states.includes(uf) || !/^\d{8}$/.test(cep) || !city.trim()) return null;
    const root = directory();
    let db: DatabaseSync | undefined;
    try {
        const municipalities = await readMunicipalities(root);
        const cityId = municipalities[uf]?.[normalize(city)];
        if (!Number.isInteger(cityId)) return null;
        db = new DatabaseSync(join(root, uf + ".sqlite"), { readOnly: true });
        const mode = lookupMode(db, cityId);
        if (mode === "streetOnly") return null;
        const rows = db.prepare(mode === "indexed"
            ? "SELECT street, bairro, n FROM postal WHERE city = ? AND cep = ? LIMIT 1001"
            : "SELECT street, bairro, COUNT(*) AS n FROM points WHERE city = ? AND cep = ? GROUP BY street, bairro LIMIT 1001"
        ).all(cityId, Number(cep)) as { street: string; bairro: string; n: number }[];
        if (!rows.length || rows.length > 1000 || !rows[0].street ||
            rows.some(row => row.street !== rows[0].street)) return null;
        const total = rows.reduce((sum, row) => sum + row.n, 0);
        const best = rows.reduce((a, b) => b.n > a.n ? b : a);
        if (!best.bairro || best.n / total < 0.8) return null;
        const title = (value: string) => value.replace(/\b[a-z]/g, letter => letter.toUpperCase());
        return { street: title(best.street), neighborhood: title(best.bairro) };
    } catch {
        return null;
    } finally {
        db?.close();
    }
}

export async function lookupCnefe(address: Address, origin?: Coordinates): Promise<CnefeMatch | null> {
    const root = directory();
    if (!states.includes(address.uf)) return null;
    const cityName = normalize(address.city);
    const street = normalize(address.street).split(" ").map(word => streetAliases[word] || word).join(" ");
    const bairro = normalizeNeighborhoodName(address.bairro);
    if (!cityName || !street) return null;

    let db: DatabaseSync | undefined;
    try {
        const municipalities = await readMunicipalities(root);
        const city = municipalities[address.uf]?.[cityName];
        if (!Number.isInteger(city)) return null;
        db = new DatabaseSync(join(root, address.uf + ".sqlite"), { readOnly: true });
        const number = normalize(address.number).replace(/ /g, "").replace(/^0+(?=\d)/, "");
        const select = db.prepare(
            "SELECT lat, lon, number, cep, bairro, street FROM points WHERE city = ? AND street = ? LIMIT ?",
        );
        const selectNumber = db.prepare(
            "SELECT lat, lon, number, cep, bairro, street FROM points WHERE city = ? AND street = ? AND number = ? LIMIT ?",
        );
        const names = [street, ...(!streetTypes.test(street)
            ? ["rua", "avenida", "travessa", "estrada", "rodovia", "praca", "alameda", "largo", "viela", "beco"].map(type => type + " " + street)
            : [])];
        const queryPoints = (streets: string[], exactNumber: boolean) => {
            const results: IndexedPoint[] = [];
            for (const name of streets) {
                const remaining = maximumPoints + 1 - results.length;
                const rows = exactNumber ? selectNumber.all(city, name, number, remaining)
                    : select.all(city, name, remaining);
                results.push(...rows as IndexedPoint[]);
                if (results.length > maximumPoints) break;
            }
            return results;
        };
        let exact = number ? queryPoints(names, true) : [];
        let points: IndexedPoint[] = [];
        if (!exact.length && address.uf === "DF" && /^\d{8}$/.test(address.cep)) {
            // Preserve the existing exact-CEP rule for Brasília commercial blocks.
            const block = /^(?:quadra )?(q[a-z]{1,4} \d+[a-z]? conjunto [a-z0-9]+)(?: comercio)?$/.exec(street)?.[1];
            if (block) {
                const district = normalizeNeighborhoodName(address.bairro.split("(")[0]);
                const selectBlock = db.prepare(
                    "SELECT lat, lon, number, cep, bairro, street FROM points WHERE city = ? AND street IN (?, ?) AND bairro = ? AND cep = ? LIMIT ?",
                );
                points = selectBlock.all(city, "edf " + block + " comercio", "edf " + block, district, Number(address.cep), maximumPoints + 1) as IndexedPoint[];
                exact = number ? points.filter(point => point.number === number) : [];
                if (!points.length) return null;
            }
        }
        const mode = !exact.length && !points.length ? lookupMode(db, city) : null;
        if (mode && address.uf === "DF" &&
            /^\d{8}$/.test(address.cep) && structuredStreetName(address.street)) {
            // Match the index's abbreviated street names using exact CEP and district.
            const district = normalizeNeighborhoodName(address.bairro.split("(")[0]);
            if (mode === "streetOnly") return null;
            const postalPoints = db.prepare(mode === "indexed"
                ? `SELECT p.lat, p.lon, p.number, p.cep, p.bairro, p.street
                   FROM postal z CROSS JOIN points p USING (city, street, bairro, cep)
                   WHERE z.city = ? AND z.cep = ? AND z.bairro = ? LIMIT ?`
                : "SELECT lat, lon, number, cep, bairro, street FROM points WHERE city = ? AND cep = ? AND bairro = ? LIMIT ?",
            ).all(city, Number(address.cep), district, maximumPoints + 1) as IndexedPoint[];
            if (postalPoints.length > maximumPoints) return null;
            points = postalPoints.filter(point => streetNamesMatch(address.street, point.street));
            exact = number ? points.filter(point => point.number === number) : [];
            if (!points.length) return null;
        } else if (mode === "streetOnly") {
            points = queryPoints(names, false);
        } else if (mode) {
            const candidates = db.prepare(mode === "indexed"
                ? "SELECT street FROM streets WHERE city = ?"
                : "SELECT DISTINCT street FROM points WHERE city = ?");
            const wantedVariants = streetNameVariants(address.street);
            const equivalent: string[] = [];
            const fuzzy: string[] = [];
            for (const row of candidates.iterate(city)) {
                const name = String(row.street);
                if (names.includes(name) || !streetNamesMatch(address.street, name)) continue;
                if (streetNameVariants(name).some(value => wantedVariants.includes(value))) equivalent.push(name);
                else fuzzy.push(name);
            }
            if (number) {
                exact = queryPoints(equivalent, true);
                if (!exact.length) exact = queryPoints(fuzzy, true);
            }
            if (!exact.length) {
                points = queryPoints(names, false);
                if (!points.length) points = queryPoints(equivalent.length ? equivalent : fuzzy, false);
            }
        }
        // Rank duplicate numbered matches by CEP, then neighborhood. Neither is mandatory.
        const pool = exact.length ? exact : points;
        if (!pool.length || pool.length > maximumPoints) return null;
        const postal = exact.length && address.cep ? pool.filter(point => point.cep === Number(address.cep)) : [];
        const ranked = postal.length ? postal : pool;
        const local = bairro ? ranked.filter(point => point.bairro === bairro) : [];
        const matches = local.length ? local : ranked;
        const locations = matches.map(row => ({ latitude: row.lat / 1_000_000, longitude: row.lon / 1_000_000 }));
        if (!origin) {
            const center = {
                latitude: locations.reduce((sum, point) => sum + point.latitude, 0) / locations.length,
                longitude: locations.reduce((sum, point) => sum + point.longitude, 0) / locations.length,
            };
            const distanceFromCenter = (point: Coordinates) =>
                calculateDistanceKm(center.latitude, center.longitude, point.latitude, point.longitude);
            const point = locations.reduce((best, candidate) =>
                distanceFromCenter(candidate) < distanceFromCenter(best) ? candidate : best);
            return { point };
        }

        let min = Infinity;
        let max = -Infinity;
        const distances = locations.map(point => {
            const distance = calculateDistanceKm(origin.latitude, origin.longitude, point.latitude, point.longitude);
            min = Math.min(min, distance);
            max = Math.max(max, distance);
            return { point, distance };
        });
        if (!Number.isFinite(min) || !Number.isFinite(max)) return null;
        const midpoint = (min + max) / 2;
        const representative = distances.reduce((best, candidate) =>
            Math.abs(candidate.distance - midpoint) < Math.abs(best.distance - midpoint) ? candidate : best);
        return { point: representative.point, range: { min, max } };
    } catch {
        return null;
    } finally {
        db?.close();
    }
}

export async function checkCnefe() {
    const root = directory();
    const operation = "Geocodificação local";
    const observed = (state: "connected" | "degraded" | "failed", detail: string) =>
        ({ state, detail, operation, checkedAt: new Date().toISOString(), status: null });
    try {
        const municipalities = await readMunicipalities(root);
        const count = states.reduce((total, uf) => total + Object.keys(municipalities[uf] || {}).length, 0);
        const files = new Set(await readdir(root));
        const available = states.filter(uf => files.has(uf + ".sqlite"));
        if (!available.length) return observed("failed", "Nenhum índice estadual disponível.");
        const checked = available.filter(uf => {
            let db: DatabaseSync | undefined;
            try {
                db = new DatabaseSync(join(root, uf + ".sqlite"), { readOnly: true });
                return Boolean(db.prepare("SELECT 1 FROM points LIMIT 1").get());
            } catch {
                return false;
            } finally {
                db?.close();
            }
        }).length;
        const detail = `${checked}/27 UFs disponíveis · ${count.toLocaleString("pt-BR")} municípios no catálogo.`;
        return observed(checked === 27 && count === 5570 ? "connected" : checked ? "degraded" : "failed", detail);
    } catch {
        return observed("failed", "Base CNEFE indisponível.");
    }
}
