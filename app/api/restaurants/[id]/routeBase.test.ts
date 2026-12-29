import { GET, PATCH } from "./routeBase";
import { requireRestaurantOwner, RestaurantOwnerAuthError } from "@/lib/auth/restaurantOwner";
import { hasIMenuPlusAccess } from "@/lib/addons/access";
import { DEFAULT_DELIVERY_RANGES } from "@/lib/delivery/defaultRanges";
import { query, withTransaction } from "@/lib/database/sql";
import { seedEmptyMenuExample } from "@/lib/menu/onboarding";
import { seedPizzaExample } from "@/lib/pizza/onboarding";
import { getCreationStepPath, normalizeCreationStep } from "@/lib/restaurantCreation";

jest.mock("@/lib/database/sql", () => ({ query: jest.fn(), withTransaction: jest.fn() }));
jest.mock("@/lib/addons/access", () => ({ hasIMenuPlusAccess: jest.fn() }));
jest.mock("@/lib/menu/onboarding", () => ({ seedEmptyMenuExample: jest.fn() }));
jest.mock("@/lib/pizza/onboarding", () => ({ seedPizzaExample: jest.fn() }));
jest.mock("@/lib/auth/restaurantOwner", () => ({
    ...jest.requireActual("@/lib/auth/restaurantOwner"),
    requireRestaurantOwner: jest.fn(),
}));
const context = { params: Promise.resolve({ id: "restaurant" }) };
const request = (body: unknown) => new Request("http://localhost/api/restaurants/restaurant", {
    method: "PATCH", body: JSON.stringify(body),
});
const row = { id: "restaurant", name: "Restaurante", url_slug: "restaurante", creation_step: 5, first_time: false };
const clientQuery = jest.fn();
beforeEach(() => {
    jest.clearAllMocks();
    clientQuery.mockReset();
    (requireRestaurantOwner as jest.Mock).mockReset();
    (query as jest.Mock).mockImplementation(async (sql: string) =>
        ({ rows: sql.startsWith("SELECT") ? [{ id: "restaurant", url_slug: "restaurante" }] : [row] }));
    clientQuery.mockImplementation(async (sql: string) =>
        ({ rows: sql.startsWith("SELECT") ? [{ first_time: true, name: "Restaurante", pizza_settings: null }] : [row] }));
    (withTransaction as jest.Mock).mockImplementation(async fn => fn({ query: clientQuery }));
});

test.each([{}, { creation_step: 4 }])("syncs the owner contact atomically, including onboarding %p", async extra => {
    (requireRestaurantOwner as jest.Mock).mockResolvedValueOnce({ user: { id: "owner" } });
    clientQuery.mockResolvedValueOnce({ rows: [row] }).mockResolvedValueOnce({ rowCount: 1 });
    const response = await PATCH(request({ phone: "11987654321", ...extra }), context);
    expect(response.status).toBe(200);
    expect(requireRestaurantOwner).toHaveBeenCalledWith(expect.any(Request), "restaurant");
    expect(withTransaction).toHaveBeenCalledTimes(1);
    const [[profile, values], [account, accountValues]] = clientQuery.mock.calls;
    expect(profile).toContain("phone = $2");
    expect(profile).toContain("AND user_id = $");
    expect(values).toEqual(["restaurant", "11987654321", ...Object.values(extra), "owner"]);
    expect(account).toContain("UPDATE auth.users");
    expect(account).toContain("raw_user_meta_data = jsonb_set");
    expect(account).toContain("'{phone}'");
    expect(accountValues).toEqual(["owner", "11987654321"]);
    expect(seedPizzaExample).not.toHaveBeenCalled();
});

test.each([{ phone: "123" }, { phone: "11987654321", user_id: "other" }])("rejects invalid contact updates", async body => {
    (requireRestaurantOwner as jest.Mock).mockResolvedValueOnce({ user: { id: "owner" } });
    expect((await PATCH(request(body), context)).status).toBe(400);
    expect(withTransaction).not.toHaveBeenCalled();
});

test("a denied owner edit cannot write either phone", async () => {
    (requireRestaurantOwner as jest.Mock).mockRejectedValueOnce(new RestaurantOwnerAuthError("Acesso negado.", 403));
    expect((await PATCH(request({ phone: "11987654321" }), context)).status).toBe(403);
    expect(withTransaction).not.toHaveBeenCalled();
});

test("changing store WhatsApp alone leaves the account untouched", async () => {
    const response = await PATCH(request({ store_whatsapp: "11987654321" }), context);
    expect(response.status).toBe(200);
    expect(query).toHaveBeenLastCalledWith(expect.stringContaining("store_whatsapp = $2"), ["restaurant", "11987654321"]);
    expect(withTransaction).not.toHaveBeenCalled();
});

test("a missing account aborts the whole transaction", async () => {
    (requireRestaurantOwner as jest.Mock).mockResolvedValueOnce({ user: { id: "owner" } });
    const log = jest.spyOn(console, "error").mockImplementation(() => {});
    clientQuery.mockResolvedValueOnce({ rows: [row] }).mockResolvedValueOnce({ rowCount: 0 });
    try {
        expect((await PATCH(request({ phone: "11987654321" }), context)).status).toBe(500);
        await expect((withTransaction as jest.Mock).mock.results[0].value).rejects.toThrow();
    } finally {
        log.mockRestore();
    }
});

test.each([
    [true, true, true],
    [true, false, false],
    [false, true, false],
    [false, false, false],
])("watermark disabled=%s, Plus=%s: hidden=%s", async (disabled, plus, hidden) => {
    (query as jest.Mock).mockResolvedValueOnce({ rows: [{ ...row, menu_watermark_disabled: disabled }] });
    (hasIMenuPlusAccess as jest.Mock).mockResolvedValueOnce(plus);
    const response = await GET(new Request("http://localhost/api/restaurants/restaurant"), context);
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ menu_watermark_hidden: hidden });
    if (disabled) expect(hasIMenuPlusAccess).toHaveBeenCalledWith("restaurant");
    else expect(hasIMenuPlusAccess).not.toHaveBeenCalled();
    (hasIMenuPlusAccess as jest.Mock).mockReset();
});

test("watermark remains visible when Plus verification fails", async () => {
    (query as jest.Mock).mockResolvedValueOnce({ rows: [{ ...row, menu_watermark_disabled: true }] });
    (hasIMenuPlusAccess as jest.Mock).mockRejectedValueOnce(new Error("unavailable"));
    const log = jest.spyOn(console, "error").mockImplementation(() => {});
    try {
        const response = await GET(new Request("http://localhost/api/restaurants/restaurant"), context);
        expect(response.status).toBe(200);
        expect(await response.json()).toMatchObject({ menu_watermark_hidden: false });
    } finally {
        log.mockRestore();
    }
});

test("step 5 resumes at Plus rather than restarting the menu", () => {
    expect(normalizeCreationStep(5)).toBe(5);
    expect(getCreationStepPath(5)).toBe("/restaurante/criar/plus");
    expect(normalizeCreationStep(6)).toBe(1);
});

test("advancing to Plus persists step 5 without completing registration or seeding", async () => {
    const response = await PATCH(request({ creation_step: 5 }), context);
    expect(response.status).toBe(200);
    expect(query).toHaveBeenLastCalledWith(expect.stringContaining("creation_step = $2"), ["restaurant", 5]);
    expect(withTransaction).not.toHaveBeenCalled();
    expect(seedEmptyMenuExample).not.toHaveBeenCalled();
    expect(seedPizzaExample).not.toHaveBeenCalled();
    expect((query as jest.Mock).mock.calls.at(-1)![0]).not.toContain("onboarding_completed_at");
});

test("skipping delivery setup advances to Plus and fills only missing radius ranges", async () => {
    const response = await PATCH(request({ creation_step: 5, use_default_delivery_ranges: true }), context);
    expect(response.status).toBe(200);
    const [sql, values] = (query as jest.Mock).mock.calls.at(-1)!;
    expect(sql).toContain("creation_step = $2");
    expect(sql).toContain("delivery_fee_mode IS DISTINCT FROM 'neighborhood'");
    expect(sql).toContain("delivery_fee_json IN ('null'::jsonb, '[]'::jsonb, '{}'::jsonb)");
    expect(sql).toContain("ELSE delivery_fee_json");
    expect(values).toEqual(["restaurant", 5, JSON.stringify(DEFAULT_DELIVERY_RANGES)]);
});

test.each([4, 5])("finishing step %s preserves first completion and seeds once", async step => {
    const response = await PATCH(request({ creation_step: step, first_time: false }), context);
    expect(response.status).toBe(200);
    expect(withTransaction).toHaveBeenCalledTimes(1);
    expect(clientQuery.mock.calls[1][0]).toContain("CASE WHEN first_time IS DISTINCT FROM FALSE THEN NOW() ELSE onboarding_completed_at END");
    expect(seedPizzaExample).toHaveBeenCalledTimes(1);
    expect(seedEmptyMenuExample).toHaveBeenCalledTimes(1);
    expect((seedPizzaExample as jest.Mock).mock.invocationCallOrder[0]).toBeLessThan(
        (seedEmptyMenuExample as jest.Mock).mock.invocationCallOrder[0],
    );
    expect(clientQuery.mock.calls[1][1]).toEqual(["restaurant", step, false]);
});

test("first completion opens a shop with empty hours until the next store midnight", async () => {
    jest.useFakeTimers().setSystemTime(new Date("2026-11-15T23:45:00Z"));
    try {
        clientQuery
            .mockResolvedValueOnce({ rows: [{ first_time: true }] })
            .mockResolvedValueOnce({ rows: [{ ...row, availability_json: { 0: [], 1: [] } }] });

        expect((await PATCH(request({ creation_step: 5, first_time: false }), context)).status).toBe(200);
        expect(clientQuery).toHaveBeenCalledWith(
            expect.stringContaining("SET is_closed = NULL, manual_open_until = $2::timestamptz"),
            ["restaurant", "2026-11-16T03:00:00.000Z"],
        );
    } finally {
        jest.useRealTimers();
    }
});

test.each([
    { availability_json: { 1: [{ open: "18:00", close: "22:00" }] } },
    { availability_json: {}, preorder_only: true },
])("first completion keeps the opening policy when the shop has hours or only takes preorders", async (settings) => {
    clientQuery
        .mockResolvedValueOnce({ rows: [{ first_time: true }] })
        .mockResolvedValueOnce({ rows: [{ ...row, ...settings }] });

    expect((await PATCH(request({ creation_step: 5, first_time: false }), context)).status).toBe(200);
    expect(clientQuery).toHaveBeenCalledTimes(2);
});

test("repeated completion keeps the original completion date and does not reseed", async () => {
    clientQuery.mockImplementation(async (sql: string) =>
        ({ rows: sql.startsWith("SELECT") ? [{ first_time: false }] : [row] }));
    expect((await PATCH(request({ creation_step: 5, first_time: false }), context)).status).toBe(200);
    expect(seedPizzaExample).not.toHaveBeenCalled();
    expect(seedEmptyMenuExample).not.toHaveBeenCalled();
    expect(clientQuery).toHaveBeenCalledTimes(2);
});

test("completing onboarding gives an unnamed restaurant a six-digit name and public link", async () => {
    const random = jest.spyOn(Math, "random").mockReturnValueOnce(0.25);
    clientQuery
        .mockResolvedValueOnce({ rows: [{ first_time: true, name: null, pizza_settings: null }] })
        .mockResolvedValueOnce({ rows: [{ ...row, name: null, url_slug: null }] })
        .mockResolvedValueOnce({ rows: [] })
        .mockResolvedValueOnce({ rows: [{ ...row, name: "Sem Nome 325000", url_slug: "sem-nome-325000" }] });

    const response = await PATCH(request({ creation_step: 5, first_time: false }), context);

    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ url_slug: "sem-nome-325000" });
    expect(clientQuery.mock.calls[2][1]).toEqual(["sem-nome-325000", "restaurant"]);
    expect(clientQuery.mock.calls[3][1]).toEqual(["restaurant", "Sem Nome 325000", "sem-nome-325000"]);
    random.mockRestore();
});

test.each([
    [["pix", "pix-entrega", "trazer-maquininha"], ["pix", "pix-entrega", "credito-entrega", "debito-entrega"]],
    [["pix", "credito-entrega"], ["pix", "credito-entrega"]],
    [["pix", "debito-entrega"], ["pix", "debito-entrega"]],
    [["pix", "dinheiro"], ["pix", "dinheiro"]],
])("persists %j as %j without enabling other payment methods", async (methods, expected) => {
    const response = await PATCH(request({ allowed_payment_methods: methods }), context);
    expect(response.status).toBe(200);
    expect(query).toHaveBeenLastCalledWith(expect.stringContaining("allowed_payment_methods = $2"), ["restaurant", expected]);
});
