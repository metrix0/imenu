import { GET, PATCH } from "./route";
import { requireRestaurantOwner } from "@/lib/auth/restaurantOwner";
import { hasIMenuPlusAccess } from "@/lib/addons/access";
import { query } from "@/lib/database/sql";
import { menuSamples, menuSettings } from "@/lib/services/menuOrdering";

jest.mock("@/lib/auth/restaurantOwner", () => ({
    requireRestaurantOwner: jest.fn(),
    RestaurantOwnerAuthError: class extends Error { status = 403; },
}));
jest.mock("@/lib/addons/access", () => ({ hasIMenuPlusAccess: jest.fn() }));
jest.mock("@/lib/database/sql", () => ({ query: jest.fn() }));
jest.mock("@/lib/services/menuOrdering", () => ({ menuSamples: jest.fn(), menuSettings: jest.fn() }));

const id = "11111111-1111-4111-8111-111111111111";
const pin = "22222222-2222-4222-8222-222222222222";
const context = { params: Promise.resolve({ id }) };
const request = (body?: object) => new Request("http://test/api/menu-order",
    body ? { method: "PATCH", body: JSON.stringify(body) } : {});
const sample = { visitors: 400, buyers: 100, mean: 100, variance: 10000 };

beforeEach(() => {
    jest.resetAllMocks();
    (hasIMenuPlusAccess as jest.Mock).mockResolvedValue(true);
    (query as jest.Mock).mockResolvedValue({ rows: [{ id: pin, name: "Pizza" }], rowCount: 1 });
    (menuSettings as jest.Mock).mockResolvedValue({ enabled: true, pinned: [pin], revision: id });
    (menuSamples as jest.Mock).mockResolvedValue({ manual: sample, automatic: { ...sample, mean: 130 } });
});

test("free and expired owners cannot read or write automatic ordering", async () => {
    (hasIMenuPlusAccess as jest.Mock).mockResolvedValue(false);
    expect((await GET(request(), context)).status).toBe(403);
    expect((await PATCH(request({ enabled: true, pinned: [pin] }), context)).status).toBe(403);
    expect((await PATCH(request({ enabled: false }), context)).status).toBe(403);
    expect(menuSettings).not.toHaveBeenCalled();
    expect(query).not.toHaveBeenCalled();
});

test("ownership is checked before entitlement", async () => {
    (requireRestaurantOwner as jest.Mock).mockRejectedValue(new Error("denied"));
    expect((await GET(request(), context)).status).toBe(500);
    expect((await PATCH(request({ enabled: true }), context)).status).toBe(500);
    expect(hasIMenuPlusAccess).not.toHaveBeenCalled();
});

test("the paid dashboard shows reliable positive uplift and saved pins", async () => {
    const response = await GET(request(), context);
    expect(await response.json()).toMatchObject({ enabled: true, pinned: [pin], configured: true, lift: 30 });
});

test("unavailable experiment results do not prevent loading enabled settings and pins", async () => {
    (menuSamples as jest.Mock).mockRejectedValue(new Error("temporary database timeout"));
    const response = await GET(request(), context);
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ enabled: true, pinned: [pin], configured: true, lift: null });
});

test.each([70, 101])("negative and inconclusive gains (%s) are hidden", async mean => {
    (menuSamples as jest.Mock).mockResolvedValue({ manual: sample, automatic: { ...sample, mean } });
    expect(await (await GET(request(), context)).json()).toMatchObject({ lift: null });
});

test("legacy synthetic dashboard samples are ignored for enabled settings", async () => {
    (menuSettings as jest.Mock).mockResolvedValue({
        enabled: true, pinned: [], revision: id, demo_samples: { manual: sample, automatic: { ...sample, mean: 130 } },
    });
    (menuSamples as jest.Mock).mockResolvedValue({});
    expect(await (await GET(request(), context)).json()).toMatchObject({ lift: null, enabled: true });
    expect(menuSamples).toHaveBeenCalledWith(id, id);
});

test("disabled settings never show lift from legacy synthetic samples", async () => {
    (menuSettings as jest.Mock).mockResolvedValue({
        enabled: false, pinned: [], revision: id, demo_samples: { manual: sample, automatic: { ...sample, mean: 130 } },
    });
    expect(await (await GET(request(), context)).json()).toMatchObject({ lift: null, enabled: false });
    expect(menuSamples).not.toHaveBeenCalled();
});

test("setup can enable automatic ordering without replacing existing pins", async () => {
    expect((await PATCH(request({ enabled: true }), context)).status).toBe(204);
    expect(query).toHaveBeenCalledWith(expect.stringContaining("pinned=COALESCE($3::uuid[], s.pinned)"), [id, true, null]);
    expect((await PATCH(request({ enabled: true, pinned: [pin] }), context)).status).toBe(204);
    expect(query).toHaveBeenCalledWith(expect.stringContaining("id=ANY($3::uuid[])"), [id, true, [pin]]);
});

test("missing settings are distinguished from an explicit off choice", async () => {
    (menuSettings as jest.Mock).mockResolvedValue(undefined);
    expect(await (await GET(request(), context)).json()).toMatchObject({ enabled: false, configured: false, lift: null });
});
