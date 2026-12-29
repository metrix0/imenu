import { ok } from "node:assert/strict";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { checkCnefe, lookupCnefe, lookupCnefePostalAddress } from "./cnefe";
import { streetNamesMatch } from "../api/geocodingBase";

const address = {
    city: "Erechim", uf: "RS", street: "José Demoliner", bairro: "Bairro Demoliner",
    number: "148", cep: "99702609",
};
const origin = { latitude: -27.6402584, longitude: -52.2972858 };
const previousDirectory = process.env.IMENU_CNEFE_DIRECTORY;
let directory: string;

beforeEach(async () => {
    directory = await mkdtemp(join(tmpdir(), "imenu-cnefe-test-"));
    process.env.IMENU_CNEFE_DIRECTORY = directory;
    await writeFile(join(directory, "municipalities.json"), '{"RS":{"erechim":4307005}}');
    const db = new DatabaseSync(join(directory, "RS.sqlite"));
    try {
        db.exec(`
            CREATE TABLE points (city INTEGER, street TEXT, bairro TEXT, number TEXT, cep INTEGER, lat INTEGER, lon INTEGER);
            INSERT INTO points VALUES
                (4307005, 'rua jose demoliner', 'demoliner', '570', 99704735, -27612958, -52225898),
                (4307005, 'rua jose demoliner', 'demoliner', '558', 99704735, -27611809, -52225497),
                (4307005, 'rua jose demoliner', 'centro', '148', 99702609, -27640000, -52280000),
                (4307000, 'rua jose demoliner', 'demoliner', '148', 99702609, -27640000, -52280000);
        `);
    } finally {
        db.close();
    }
});

afterEach(async () => {
    if (previousDirectory === undefined) delete process.env.IMENU_CNEFE_DIRECTORY;
    else process.env.IMENU_CNEFE_DIRECTORY = previousDirectory;
    await rm(directory, { recursive: true, force: true });
});

const lookupTables = `
    CREATE TABLE streets (city INTEGER, street TEXT, PRIMARY KEY (city, street)) WITHOUT ROWID;
    INSERT INTO streets SELECT DISTINCT city, street FROM points;
    CREATE TABLE postal (city INTEGER, cep INTEGER, street TEXT, bairro TEXT, n INTEGER,
                         PRIMARY KEY (city, cep, street, bairro)) WITHOUT ROWID;
    INSERT INTO postal SELECT city, cep, street, bairro, COUNT(*) FROM points GROUP BY city, cep, street, bairro;
    PRAGMA user_version=2;
`;

test("bounds legacy fallbacks and restores typo and CEP matches after indexing a large city", async () => {
    const db = new DatabaseSync(join(directory, "RS.sqlite"));
    try {
        db.exec(`
            CREATE INDEX by_street ON points(city, street);
            WITH RECURSIVE houses(n) AS (VALUES(1) UNION ALL SELECT n + 1 FROM houses WHERE n < 10001)
            INSERT INTO points SELECT 4307005, 'rua vizinha', 'centro', n, 99700000, -27640000, -52280000 FROM houses;
        `);
        const typo = { ...address, street: "José Demoline", number: "570" };
        const expected = { latitude: -27.612958, longitude: -52.225898 };
        expect((await lookupCnefe({ ...address, number: "570" }))?.point).toEqual(expected);
        expect(await lookupCnefe(typo)).toBeNull();
        expect(await lookupCnefePostalAddress("Erechim", "RS", address.cep)).toBeNull();
        db.exec(lookupTables);
        expect((await lookupCnefe(typo))?.point).toEqual(expected);
        expect(await lookupCnefePostalAddress("Erechim", "RS", address.cep)).toEqual({
            street: "Rua Jose Demoliner", neighborhood: "Centro",
        });
    } finally { db.close(); }
});

test("looks up the requested city, street and bairro despite a differing CEP", async () => {
    const match = await lookupCnefe({ ...address, number: "999" }, origin);
    const range = match?.range;
    ok(range, "Expected a distance range for the matched address");
    expect(range.min).toBeGreaterThan(7);
    expect(range.max).toBeLessThan(8);
    expect(range.min).toBeLessThan(range.max);
});

test("prefers an exact number in the matching bairro", async () => {
    const match = await lookupCnefe({ ...address, number: "570" }, origin);
    expect(match?.point).toEqual({ latitude: -27.612958, longitude: -52.225898 });
    expect(match?.range?.min).toBe(match?.range?.max);
});

test("returns a mapped point for a store without a delivery origin", async () => {
    const match = await lookupCnefe({ ...address, number: "570" });
    expect(match).toEqual({ point: { latitude: -27.612958, longitude: -52.225898 } });
});

test("finds the exact number across neighborhoods and reports partial coverage", async () => {
    expect((await lookupCnefe({ ...address, bairro: "Outro" }, origin))?.point).toEqual({ latitude: -27.64, longitude: -52.28 });
    expect(await checkCnefe()).toMatchObject({ state: "degraded", detail: expect.stringContaining("1/27") });
    await rm(join(directory, "RS.sqlite"));
    expect(await checkCnefe()).toMatchObject({ state: "failed" });
});

test("matches a Brasília commercial block by its IBGE name and exact CEP", async () => {
    await writeFile(join(directory, "municipalities.json"), '{"DF":{"brasilia":5300108}}');
    const db = new DatabaseSync(join(directory, "DF.sqlite"));
    try {
        db.exec(`
            CREATE TABLE points (city INTEGER, street TEXT, bairro TEXT, number TEXT, cep INTEGER, lat INTEGER, lon INTEGER);
            INSERT INTO points VALUES
                (5300108, 'edf qs 602 conjunto f comercio', 'samambaia norte', '1', 72322506, -15863013, -48091070),
                (5300108, 'edf qs 602 conjunto f comercio', 'samambaia norte', '1', 72322507, -15890000, -48190000);
        `);
    } finally {
        db.close();
    }

    const address = {
        city: "Brasília", uf: "DF", street: "Quadra QS 602 Conjunto F",
        bairro: "Samambaia Norte (Samambaia)", number: "1", cep: "72322506",
    };
    const origin = { latitude: -15.8752393, longitude: -48.0942183 };
    const result = await lookupCnefe(address, origin);
    expect(result?.point).toEqual({ latitude: -15.863013, longitude: -48.09107 });
    expect(result?.range?.max).toBeLessThan(1.5);
    expect(await lookupCnefe({ ...address, cep: "72322999" }, origin)).toBeNull();
});

test("finds a similar street name with an exact house number across neighborhoods", async () => {
    const result = await lookupCnefe({ ...address, street: "José Demoline", bairro: "Outro", number: "570" }, origin);
    expect(result?.point).toEqual({ latitude: -27.612958, longitude: -52.225898 });
});

test("ranks duplicate house numbers by CEP and then neighborhood", async () => {
    const db = new DatabaseSync(join(directory, "RS.sqlite"));
    try {
        db.exec("INSERT INTO points VALUES (4307005, 'rua jose demoliner', 'demoliner', '148', 99704735, -27612958, -52225898)");
    } finally { db.close(); }
    expect((await lookupCnefe(address, origin))?.point).toEqual({ latitude: -27.64, longitude: -52.28 });
    expect((await lookupCnefe({ ...address, cep: "99999999" }, origin))?.point).toEqual({ latitude: -27.612958, longitude: -52.225898 });
});

test("resolves an exact CEP within the confirmed city and ignores a minority neighborhood", async () => {
    await writeFile(join(directory, "municipalities.json"), '{"SP":{"guarulhos":3518800}}');
    const db = new DatabaseSync(join(directory, "SP.sqlite"));
    try {
        db.exec(`
            CREATE TABLE points (city INTEGER, street TEXT, bairro TEXT, number TEXT, cep INTEGER, lat INTEGER, lon INTEGER);
            INSERT INTO points VALUES
                (3518800, 'rua sergipe', 'jardim ponte alta', '100', 7179487, -23399000, -46423000),
                (3518800, 'rua sergipe', 'jardim ponte alta', '192', 7179487, -23398605, -46423497),
                (3518800, 'rua sergipe', 'jardim ponte alta', '194', 7179487, -23398600, -46423490),
                (3518800, 'rua sergipe', 'jardim ponte alta', '196', 7179487, -23398500, -46423490),
                (3518800, 'rua sergipe', 'jardim rosa de franca', '200', 7179487, -23398500, -46423490),
                (3518801, 'rua errada', 'centro', '100', 7179487, -23399000, -46423000);
        `);
        expect(await lookupCnefePostalAddress("Guarulhos", "SP", "07179487")).toEqual({
            street: "Rua Sergipe", neighborhood: "Jardim Ponte Alta",
        });
        expect(await lookupCnefePostalAddress("Guarulhos", "SP", "07179488")).toBeNull();
        db.exec("INSERT INTO points VALUES (3518800, 'rua outra', 'centro', '100', 7179487, -23399000, -46423000)");
        expect(await lookupCnefePostalAddress("Guarulhos", "SP", "07179487")).toBeNull();
    } finally { db.close(); }
});


test("normalizes structured address abbreviations without confusing identifiers", () => {
    expect(streetNamesMatch("Quadra 403 Conjunto 2", "EDF QD 403 CJ 2")).toBe(true);
    expect(streetNamesMatch("Área ADE 600 Conjunto 8", "EDF AREA ADE 600 CONJ 8")).toBe(true);
    expect(streetNamesMatch("QD 403 CJ 2 LT 10 BL A", "Quadra 403 Conjunto 2 Lote 10 Bloco A")).toBe(true);
    expect(streetNamesMatch("Quadra 403 Conjunto A", "QD 403 CJ B")).toBe(false);
    expect(streetNamesMatch("ADE 600 Conjunto 8", "EDF AREA ADE 600 CONJUNTO 7")).toBe(false);
});

test.each([false, true])("resolves Recanto das Emas blocks by exact CEP and bairro (indexed=%s)", async indexed => {
    await writeFile(join(directory, "municipalities.json"), '{"DF":{"brasilia":5300108}}');
    const db = new DatabaseSync(join(directory, "DF.sqlite"));
    try {
        db.exec(
            "CREATE TABLE points (city INTEGER, street TEXT, bairro TEXT, number TEXT, cep INTEGER, lat INTEGER, lon INTEGER);" +
            "INSERT INTO points VALUES " +
            "(5300108, 'edf qd 403 cj 2', 'recanto das emas', '', 72630302, -15910038, -48060119)," +
            "(5300108, 'edf qd 403 cj 2', 'outro bairro', '14', 72630302, -15779720, -47929720)," +
            "(5300108, 'edf area ade 600 conjunto 8', 'recanto das emas', '', 72640008, -15916675, -48050800)," +
            "(5300108, 'edf area ade 600 conjunto 7', 'recanto das emas', '', 72640007, -15916515, -48050289);"
        );
        if (indexed) db.exec(lookupTables);
    } finally { db.close(); }
    const address = { city: "Brasília", uf: "DF", bairro: "Recanto das Emas", street: "Quadra 403 Conjunto 2", number: "14", cep: "72630302" };
    const store = await lookupCnefe(address);
    expect(store?.point).toEqual({ latitude: -15.910038, longitude: -48.060119 });
    const delivery = { ...address, street: "Área ADE 600 Conjunto 8", number: "10", cep: "72640008" };
    expect((await lookupCnefe(delivery, store?.point))?.range?.max).toBeLessThan(2);
    expect(await lookupCnefe({ ...delivery, cep: "72640007" })).toBeNull();
});
