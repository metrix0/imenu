/** @jest-environment node */
import { gzipSync } from "node:zlib";
import { unzipSync } from "fflate";
import { requireRestaurantOwner } from "@/lib/auth/restaurantOwner";
import { hasIMenuPlusAccess } from "@/lib/addons/access";
import { query } from "@/lib/database/sql";
import { GET, POST } from "./route";

jest.mock("@/lib/auth/restaurantOwner", () => ({
    requireRestaurantOwner: jest.fn(),
    RestaurantOwnerAuthError: class extends Error {},
}));
jest.mock("@/lib/addons/access", () => ({ hasIMenuPlusAccess: jest.fn() }));
jest.mock("@/lib/database/sql", () => ({ query: jest.fn() }));

const restaurant = "28169002-8044-4a77-bccf-bcf0e159bf1b";
const key = "1".repeat(44);
const request = (args: string) => new Request(`http://localhost/api/nfce?restaurantId=${restaurant}&${args}`);

const oldEnvironment = process.env.NFCE_ENV;
const oldKey = process.env.NFCE_KEY;
beforeEach(() => {
    process.env.NFCE_ENV = "homologacao";
    process.env.NFCE_KEY = "1".repeat(64);
});
afterEach(() => {
    if (oldEnvironment === undefined) delete process.env.NFCE_ENV;
    else process.env.NFCE_ENV = oldEnvironment;
    if (oldKey === undefined) delete process.env.NFCE_KEY;
    else process.env.NFCE_KEY = oldKey;
});

test("exports original XMLs and cancellation records for the selected São Paulo dates, including after Plus expires", async () => {
    jest.mocked(hasIMenuPlusAccess).mockResolvedValue(false);
    jest.mocked(query)
        .mockResolvedValueOnce({ rows: [{
            access_key: key, issued_at: "2026-11-07 20:00:00+00", authorized_xml: gzipSync("<nfeProc/>"), cancellation_xml: gzipSync("<procEventoNFe/>"),
        }], rowCount: 1 })
        .mockResolvedValueOnce({ rows: [], rowCount: 0 });
    const response = await GET(request("action=zip&start=2026-11-01&end=2026-11-22"));
    expect(response.status).toBe(200);
    expect(requireRestaurantOwner).toHaveBeenCalledWith(expect.any(Request), restaurant);
    expect(jest.mocked(query).mock.calls[0][1]).toEqual([restaurant, 2, new Date("2026-11-01T03:00:00Z"), new Date("2026-11-23T03:00:00Z"), null, null]);
    const files = unzipSync(new Uint8Array(await response.arrayBuffer()));
    expect(Buffer.from(files[`${key}-procNFe.xml`]).toString()).toBe("<nfeProc/>");
    expect(Buffer.from(files[`${key}-cancelamento.xml`]).toString()).toBe("<procEventoNFe/>");
});

test("exposes fiscal UI state to Plus owners without enabling fiscal operations", async () => {
    delete process.env.NFCE_ENV;
    jest.mocked(hasIMenuPlusAccess).mockResolvedValue(true);

    const history = await GET(request("action=list"));
    expect(await history.json()).toEqual({ available: false, plus: true, archive: false, configured: false, enabled: false, channels: { salon: true, pickup: true, delivery: false }, identifiedDeliveryOrders: [], notes: [] });
    const settings = await GET(request("action=settings"));
    expect(await settings.json()).toEqual({ available: false, plus: true, environment: null, issuer: null, items: [] });
    expect((await GET(request("action=zip"))).status).toBe(503);
    expect((await POST(request("action=settings"))).status).toBe(403);
    expect(requireRestaurantOwner).toHaveBeenCalledWith(expect.any(Request), restaurant);
    expect(query).not.toHaveBeenCalled();
});

test("preserves the Plus entitlement check without fiscal runtime configuration", async () => {
    delete process.env.NFCE_KEY;
    jest.mocked(hasIMenuPlusAccess).mockResolvedValue(false);
    const history = await GET(request("action=list"));
    expect(await history.json()).toMatchObject({ available: false, plus: false });
    expect((await GET(request("action=settings"))).status).toBe(403);
    expect(query).not.toHaveBeenCalled();
});


test("lists archived fiscal notes for the selected period, newest first and independently of order filters", async () => {
    jest.mocked(query).mockClear();
    jest.mocked(hasIMenuPlusAccess).mockResolvedValue(false);
    const notes = [{ order_id: restaurant, number: 10, series: 1, issued_at: "2026-11-07T20:00:00Z", status: "authorized", display_id: 12, customer_name: "Cliente", order_total_cents: 4500 }];
    jest.mocked(query)
        .mockResolvedValueOnce({ rows: notes, rowCount: 1 })
        .mockResolvedValueOnce({ rows: [{ total: 42 }], rowCount: 1 });
    const response = await GET(request("action=history&start=2026-11-01&end=2026-11-22&page=1"));
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ notes, pageCount: 3 });
    expect(requireRestaurantOwner).toHaveBeenCalledWith(expect.any(Request), restaurant);
    expect(jest.mocked(query).mock.calls[0][0]).toContain("authorized_xml IS NOT NULL");
    expect(jest.mocked(query).mock.calls[0][0]).toContain("ORDER BY issued_at DESC,order_id DESC");
    expect(jest.mocked(query).mock.calls[0][0]).toContain("LEFT JOIN public.orders o ON o.id=d.order_id AND o.restaurant_id=d.restaurant_id");
    expect(jest.mocked(query).mock.calls[0][0]).toContain("o.total_cents AS order_total_cents");
    expect(jest.mocked(query).mock.calls[0][1]).toEqual([restaurant, 2, new Date("2026-11-01T03:00:00Z"), new Date("2026-11-23T03:00:00Z"), 20, 20]);
});


test.each([[true, false], [false, false], [true, true]])("history exposes requested NFC-e toggle %s separately from readiness %s", async (enabled, configured) => {
    jest.mocked(query).mockReset();
    jest.mocked(hasIMenuPlusAccess).mockResolvedValue(true);
    jest.mocked(query)
        .mockResolvedValueOnce({ rows: [], rowCount: 0 })
        .mockResolvedValueOnce({ rows: [{ enabled: configured, requested_enabled: enabled }], rowCount: 1 });
    const response = await GET(request("action=list"));
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ plus: true, enabled, configured });
    expect(jest.mocked(query).mock.calls[1][0]).toContain("requestedEnabled");
});

test.each([
    ["3106200", "1234567890123", true],
    ["3304557", "12345678", true],
    ["3550308", "123456789012", true],
    ["3550308", "12345678", false],
    ["9900000", "123456789012", false],
])("validates the issuer registration for municipality %s and IE %s", async (cityCode, ie, expected) => {
    jest.mocked(hasIMenuPlusAccess).mockResolvedValue(true);
    jest.mocked(query).mockReset().mockResolvedValue({ rows: [{ enabled: false }], rowCount: 1 });
    const body = new FormData();
    body.set("settings", JSON.stringify({
        enabled: true, name: "Teste", street: "Rua A", number: "1", district: "Centro",
        city: "Cidade", cityCode, cep: "12345678", cnpj: "11222333000181", ie, series: 1, nextNumber: 1,
        defaultTax: { cfop: "5102", ncm: "21069090", csosn: "102", origin: "0" },
    }));
    expect((await POST(new Request(request("action=settings"), { method: "POST", body }))).status).toBe(200);
    expect(jest.mocked(query).mock.calls[0][1]![6]).toBe(expected);
});

test("saves the separately selected salon, pickup and delivery choices", async () => {
    jest.mocked(hasIMenuPlusAccess).mockResolvedValue(true);
    jest.mocked(query).mockReset().mockResolvedValue({ rows: [{ enabled: false }], rowCount: 1 });
    const body = new FormData();
    body.set("settings", JSON.stringify({ enabled: true, channels: { salon: false, pickup: true, delivery: true } }));
    const response = await POST(new Request(request("action=settings"), { method: "POST", body }));
    expect(response.status).toBe(200);
    const [sql, params] = jest.mocked(query).mock.calls[0];
    expect(sql).toContain("nfce_issuers.data || excluded.data");
    expect(JSON.parse(params![2])).toMatchObject({ requestedEnabled: true, channels: { salon: false, pickup: true, delivery: true } });
});

test("exports a PDF per archived invoice across the selected period without issuing an archive receipt", async () => {
    jest.mocked(query).mockReset();
    jest.mocked(hasIMenuPlusAccess).mockResolvedValue(false);
    const secondKey = "2".repeat(44);
    const xml = (accessKey: string) => gzipSync(`<nfeProc><NFe><infNFe Id="NFe${accessKey}"><ide><tpAmb>2</tpAmb></ide><emit><xNome>Teste</xNome></emit><total><ICMSTot><vNF>10.00</vNF></ICMSTot></total><pag><detPag><tPag>01</tPag><vPag>10.00</vPag></detPag></pag></infNFe><infNFeSupl><qrCode>https://example.com/nfce</qrCode></infNFeSupl></NFe><protNFe><infProt><nProt>123</nProt></infProt></protNFe></nfeProc>`);
    jest.mocked(query)
        .mockResolvedValueOnce({ rows: [{ access_key: key, issued_at: "2026-11-07 20:00:00+00", authorized_xml: xml(key), cancellation_xml: gzipSync("<procEventoNFe/>") }], rowCount: 1 })
        .mockResolvedValueOnce({ rows: [{ access_key: secondKey, issued_at: "2026-11-08 20:00:00+00", authorized_xml: xml(secondKey), cancellation_xml: null }], rowCount: 1 })
        .mockResolvedValueOnce({ rows: [], rowCount: 0 });
    const response = await GET(request("action=zip-pdf&start=2026-11-01&end=2026-11-22&all=1"));
    expect(response.status).toBe(200);
    expect(response.headers.get("Content-Disposition")).toBe('attachment; filename="nfce-pdfs-2026-11-01-2026-11-22.zip"');
    expect(response.headers.get("X-Nfce-Archive-Receipt")).toBeNull();
    expect(jest.mocked(query).mock.calls[0][1]).toEqual([restaurant, 2, new Date("2026-11-01T03:00:00Z"), new Date("2026-11-23T03:00:00Z"), null, null]);
    const files = unzipSync(new Uint8Array(await response.arrayBuffer()));
    expect(Object.keys(files).sort()).toEqual([`danfe-${key}.pdf`, `danfe-${secondKey}.pdf`]);
    for (const pdf of Object.values(files)) expect(Buffer.from(pdf).toString().startsWith("%PDF-1.4")).toBe(true);
});

describe("item tax settings", () => {
    const item = "091f09ae-22c9-4236-9543-553d18f865b4";
    const endpoint = `action=item-tax&item=${item}`;
    const valid = { ncm: "08119000", cfop: "5102", csosn: "102", origin: "0", cest: "0123456" };
    const previous = { defaultTax: valid, tax: null };
    const write = (tax: unknown) => POST(new Request(request(endpoint), { method: "POST", body: JSON.stringify({ tax, previous }) }));

    beforeEach(() => {
        jest.mocked(query).mockReset();
        jest.mocked(hasIMenuPlusAccess).mockResolvedValue(true);
    });

    test("requires Plus for read and write, including resets", async () => {
        jest.mocked(hasIMenuPlusAccess).mockResolvedValue(false);
        expect((await GET(request(endpoint))).status).toBe(403);
        expect((await write(null)).status).toBe(403);
        expect(requireRestaurantOwner).toHaveBeenCalledTimes(2);
        expect(query).not.toHaveBeenCalled();
    });

    test("returns only the owned item's codes and store default", async () => {
        jest.mocked(query).mockResolvedValueOnce({ rows: [{ defaultTax: valid, tax: null }], rowCount: 1 });
        expect(await (await GET(request(endpoint))).json()).toEqual({ defaultTax: valid, tax: null });
        expect(query).toHaveBeenCalledWith(expect.stringContaining("WHERE i.restaurant_id=$1 AND i.id=$3"), [restaurant, 2, item]);
    });

    test("rejects unknown items and malformed codes", async () => {
        jest.mocked(query).mockResolvedValue({ rows: [], rowCount: 0 });
        expect((await GET(request(endpoint))).status).toBe(404);
        expect((await write(valid)).status).toBe(422);
        expect((await write({ ...valid, cfop: "6102" })).status).toBe(422);
        expect((await write({ ...valid, ncm: "1234" })).status).toBe(422);
        expect((await write(undefined)).status).toBe(422);
        expect(query).toHaveBeenCalledTimes(2);
    });

    test("scopes changes to one item without changing issuance, certificate or numbering", async () => {
        jest.mocked(query).mockResolvedValue({ rows: [{}], rowCount: 1 });
        expect((await write({ ...valid, ncm: "0811.90.00" })).status).toBe(200);
        const [sql, params] = jest.mocked(query).mock.calls[0];
        expect(sql).toContain("i.restaurant_id=$1 AND i.id=$3");
        expect(sql).toContain("jsonb_set(nfce_issuers.data, '{itemTaxes}'");
        expect(sql).not.toMatch(/certificate|next_number|enabled\s*=/);
        expect(params!.slice(0, 3)).toEqual([restaurant, 2, item]);
        expect(JSON.parse(params![3])).toEqual(valid);
        expect(params![5]).toBe(true);
        expect((await write(null)).status).toBe(200);
        expect(jest.mocked(query).mock.calls[1][1]![3]).toBeNull();
    });

    test("partial drafts cannot overwrite tax configuration on an active issuer", async () => {
        jest.mocked(query).mockResolvedValue({ rows: [], rowCount: 0 });
        const response = await write({ ncm: valid.ncm });
        expect(response.status).toBe(422);
        const [sql, params] = jest.mocked(query).mock.calls[0];
        expect(sql).toContain("$6::boolean OR NOT nfce_issuers.enabled");
        expect(params![5]).toBe(false);
    });

    test("requires the item and default values last seen by the editor and tolerates a lost response", async () => {
        const missing = await POST(new Request(request(endpoint), { method: "POST", body: JSON.stringify({ tax: valid }) }));
        expect(missing.status).toBe(409);
        expect(query).not.toHaveBeenCalled();
        jest.mocked(query).mockResolvedValue({ rows: [{ defaultTax: valid }], rowCount: 1 });
        expect(await (await write({ ...valid, ncm: "0811.90.00" })).json()).toEqual({ defaultTax: valid, tax: valid });
        const [sql, params] = jest.mocked(query).mock.calls[0];
        expect(sql).toContain("IS NOT DISTINCT FROM $4::jsonb");
        expect(sql).toContain("=$7::jsonb");
        expect(JSON.parse(params![6])).toEqual(previous);
    });
});
