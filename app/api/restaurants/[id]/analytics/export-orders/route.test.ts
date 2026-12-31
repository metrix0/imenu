import { strFromU8, unzipSync } from "fflate/browser";
import { hasIMenuPlusAccess } from "@/lib/addons/access";
import { requireRestaurantOwner, RestaurantOwnerAuthError } from "@/lib/auth/restaurantOwner";
import { query } from "@/lib/database/sql";
import { GET } from "./route";

jest.mock("@/lib/addons/access", () => ({ hasIMenuPlusAccess: jest.fn() }));
jest.mock("@/lib/auth/restaurantOwner", () => ({
    requireRestaurantOwner: jest.fn(),
    RestaurantOwnerAuthError: class extends Error {
        constructor(message: string, public status: number) { super(message); }
    },
}));
jest.mock("@/lib/database/sql", () => ({ query: jest.fn() }));
jest.mock("@/lib/nfce/sefaz", () => ({ fiscalEnvironment: () => 2 }));

const restaurantId = "12345678-1234-4234-8234-123456789abc";
const order = {
    id: "22345678-1234-4234-8234-123456789abc",
    display_id: "9007199254740993",
    excel_date: 46212.5,
    status: "done",
    is_delivery: "entrega",
    payment_method: "pix",
    delivery_cents: 499,
    total_cents: 5549,
    customer_name: "=Cliente & <teste>",
    customer_phone: "0011999991234",
};
const run = (params = "from=2026-12-01&to=2026-12-09") => GET(
    new Request(`http://test/api/restaurants/${restaurantId}/analytics/export-orders?${params}`),
    { params: Promise.resolve({ id: restaurantId }) },
);

beforeEach(() => {
    jest.resetAllMocks();
    (hasIMenuPlusAccess as jest.Mock).mockResolvedValue(true);
});

test.each([401, 403])("rejects ownership failure (%i) before checking Plus or reading orders", async status => {
    (requireRestaurantOwner as jest.Mock).mockRejectedValue(new RestaurantOwnerAuthError("Acesso negado.", status));
    expect((await run()).status).toBe(status);
    expect(hasIMenuPlusAccess).not.toHaveBeenCalled();
    expect(query).not.toHaveBeenCalled();
});

test("rejects inactive Plus before reading orders", async () => {
    (hasIMenuPlusAccess as jest.Mock).mockResolvedValue(false);
    const response = await run();
    expect(response.status).toBe(403);
    expect(await response.json()).toMatchObject({ code: "PLUS_REQUIRED" });
    expect(query).not.toHaveBeenCalled();
});

test.each([
    "from=2026-02-30&to=2026-12-09",
    "from=2026-12-09&to=2026-12-01",
    "from=2026-12-01&to=2026-12-09&status=other",
])("rejects invalid filters (%s)", async params => {
    expect((await run(params)).status).toBe(400);
    expect(query).not.toHaveBeenCalled();
});

test("reports an empty result", async () => {
    (query as jest.Mock).mockResolvedValue({ rows: [] });
    expect((await run()).status).toBe(404);
});

test("defaults to a single sheet without customer columns", async () => {
    (query as jest.Mock).mockResolvedValue({ rows: [order] });
    const response = await run();
    expect(response.status).toBe(200);
    expect(query).toHaveBeenCalledTimes(2);
    expect(query).toHaveBeenNthCalledWith(2, expect.stringContaining("INSERT INTO imenu_private.plus_feature_trials"), [restaurantId, ["orders_export"]]);
    expect((query as jest.Mock).mock.calls[0][1]).toEqual([
        restaurantId, "2026-12-01", "2026-12-09", "all", "America/Sao_Paulo", false, 20001,
    ]);
    const files = unzipSync(new Uint8Array(await response.arrayBuffer()));
    expect(files["xl/worksheets/sheet2.xml"]).toBeUndefined();
    expect(strFromU8(files["xl/worksheets/sheet1.xml"])).not.toContain("Cliente");
    expect(strFromU8(files["xl/worksheets/sheet1.xml"])).not.toContain("Itens do pedido");
});

test("exports the selected items and customers with numeric totals and literal text", async () => {
    (query as jest.Mock)
        .mockResolvedValueOnce({ rows: [order] })
        .mockResolvedValueOnce({ rows: [
            { order_id: order.id, name: "Açaí", quantity: 2, price_cents: 2525, total_cents: 5050, issued: true,
                tax: { ncm: "08119000", cfop: "5102", csosn: "102", origin: "0", cest: "0123456" } },
            { order_id: order.id, name: "Banana", quantity: 1, price_cents: 100, total_cents: 100 },
        ] });

    const response = await run("from=2026-12-01&to=2026-12-09&status=done&items=1&customer=1");
    expect(response.status).toBe(200);
    expect(response.headers.get("Cache-Control")).toBe("private, no-store");
    expect(response.headers.get("Content-Disposition")).toBe('attachment; filename="pedidos-2026-12-01-a-2026-12-09.xlsx"');
    expect((query as jest.Mock).mock.calls[0][1]).toEqual([
        restaurantId, "2026-12-01", "2026-12-09", "done", "America/Sao_Paulo", true, 20001,
    ]);
    expect((query as jest.Mock).mock.calls[1][1]).toEqual([[order.id], 50001, restaurantId, 2]);
    expect((query as jest.Mock).mock.calls[1][0]).toContain("jsonb_array_elements(d.sale->'items')");
    const files = unzipSync(new Uint8Array(await response.arrayBuffer()));
    const orderSheet = strFromU8(files["xl/worksheets/sheet1.xml"]);
    expect(orderSheet).toContain('<c r="B2" s="2"><v>46212.5</v></c>');
    expect(orderSheet).toContain('<c r="G2" s="3"><v>55.49</v></c>');
    expect(orderSheet).toContain('t="inlineStr"><is><t xml:space="preserve">=Cliente &amp; &lt;teste&gt;');
    expect(orderSheet).toContain("0011999991234");
    expect(orderSheet).toContain("9007199254740993");
    expect(orderSheet).toContain("Itens do pedido");
    expect(orderSheet).toContain("2x Açaí; 1x Banana");
    const itemSheet = strFromU8(files["xl/worksheets/sheet2.xml"]);
    expect(itemSheet).toContain("Açaí");
    for (const label of ["NCM", "CFOP", "CSOSN", "Origem", "CEST", "Fonte dos códigos"]) expect(itemSheet).toContain(label);
    for (const [index, code] of ["08119000", "5102", "102", "0", "0123456", "NFC-e"].entries()) {
        expect(itemSheet).toContain(`<c r="${"GHIJKL"[index]}2" t="inlineStr"><is><t xml:space="preserve">${code}</t>`);
        expect(itemSheet).not.toContain(`<c r="${"GHIJKL"[index]}3"`);
    }
});

test("distinguishes current menu codes from an issued invoice", async () => {
    (query as jest.Mock).mockResolvedValueOnce({ rows: [order] }).mockResolvedValueOnce({ rows: [
        { order_id: order.id, name: "Banana", quantity: 1, price_cents: 100, total_cents: 100,
            issued: false, tax: { ncm: "08039000" } },
    ] });
    const response = await run("from=2026-12-01&to=2026-12-09&items=1");
    const files = unzipSync(new Uint8Array(await response.arrayBuffer()));
    const sheet = strFromU8(files["xl/worksheets/sheet2.xml"]);
    expect(sheet).toContain("08039000");
    expect(sheet).toContain("Cadastro atual");
    expect(sheet).not.toContain("NFC-e");
});
