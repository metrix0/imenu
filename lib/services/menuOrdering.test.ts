import { menuExperiment, attributeMenuOrder, menuCookie, parseMenuVisit } from "./menuOrdering";
import { customerCookie, trustCustomer } from "./checkoutCustomer";
import { after, NextResponse } from "next/server";
import { hasIMenuPlusAccess } from "@/lib/addons/access";
import { query } from "@/lib/database/sql";
import { POST as recordVisit } from "@/app/api/menu-order-visit/route";

jest.mock("@/lib/database/sql", () => ({ query: jest.fn() }));
jest.mock("@/lib/addons/access", () => ({ hasIMenuPlusAccess: jest.fn() }));
jest.mock("next/cache", () => ({ unstable_cache: (load: unknown) => load }));
jest.mock("next/server", () => ({ ...jest.requireActual("next/server"), after: jest.fn() }));
jest.mock("next/headers", () => ({ cookies: jest.fn(async () => ({ get: () => undefined })) }));

const id = "11111111-1111-4111-8111-111111111111";
const revision = "22222222-2222-4222-8222-222222222222";
const originalSecret = process.env.CRON_SECRET;
const settings = { pinned: [], revision, favorites: [] };

beforeEach(() => {
    jest.resetAllMocks();
    process.env.CRON_SECRET = "test-secret";
    (hasIMenuPlusAccess as jest.Mock).mockResolvedValue(true);
    (query as jest.Mock).mockImplementation(async sql => ({
        rows: sql.includes("SELECT s.pinned") ? [settings] : [],
    }));
    jest.spyOn(Math, "random").mockReturnValue(0.75);
    jest.requireMock("next/headers").cookies.mockResolvedValue({ get: () => undefined });
});
afterEach(() => {
    jest.useRealTimers();
    jest.restoreAllMocks();
    if (originalSecret === undefined) delete process.env.CRON_SECRET;
    else process.env.CRON_SECRET = originalSecret;
});

test("expired Plus falls back to manual ordering without any experiment work", async () => {
    (query as jest.Mock).mockResolvedValueOnce({ rows: [] });
    expect(await menuExperiment(id)).toBeNull();
    expect(query).toHaveBeenCalledTimes(1);
    const sql = (query as jest.Mock).mock.calls[0][0];
    expect(sql).toContain("s.enabled");
    expect(sql).toContain("a.product_key='ia_plus' AND public.imenu_plus_has_access(a, NOW())");
    expect(sql).not.toContain("order_items");
});

test("demo samples do not influence real treatment selection", async () => {
    const sample = { visitors: 1000, buyers: 300, mean: 100, variance: 10000 };
    (query as jest.Mock).mockImplementation(async sql => ({
        rows: sql.includes("SELECT s.pinned") ? [{
            ...settings, demo_samples: { sales: { ...sample, mean: 500 }, revenue: sample },
        }] : [],
    }));
    expect((await menuExperiment(id))?.variant).toBe("revenue");
    expect((query as jest.Mock).mock.calls[0][0]).not.toContain("demo_samples");
});

test("signed receipts travel only in the private settings lookup, without another round trip", async () => {
    const receipt = trustCustomer(NextResponse.json({}), id, "11999991111",
        { name: null, address: null }, [revision]).cookies.get(customerCookie(id));
    const token = (await menuExperiment(id))!.token;
    jest.requireMock("next/headers").cookies.mockResolvedValue({
        get: (name: string) => name === menuCookie(id) ? { value: token } : receipt,
    });
    (query as jest.Mock).mockClear().mockResolvedValueOnce({ rows: [{ ...settings, favorites: ["pizza"] }] });
    expect(await menuExperiment(id)).toMatchObject({ variant: "revenue", favorites: ["pizza"], token: null });
    const calls = (query as jest.Mock).mock.calls;
    expect(calls).toHaveLength(2);
    expect(calls[0][1]).toEqual([id, [revision], expect.any(Number)]);
    expect(calls[0][0]).toContain("o.restaurant_id=s.restaurant_id AND o.id=ANY($2::uuid[]) AND o.status='done'");
    expect(calls[1][1]).toEqual([id, expect.any(Number)]);
    expect(hasIMenuPlusAccess).not.toHaveBeenCalled();
});

test("a forged receipt cannot load history and a returning manual visitor skips the aggregates", async () => {
    (Math.random as jest.Mock).mockReturnValue(0.1);
    const token = (await menuExperiment(id))!.token;
    jest.requireMock("next/headers").cookies.mockResolvedValue({
        get: (name: string) => ({ value: name === menuCookie(id) ? token : "bad.signature" }),
    });
    (query as jest.Mock).mockClear();
    expect(await menuExperiment(id)).toMatchObject({ variant: "manual", favorites: [], signals: [] });
    expect(query).toHaveBeenCalledTimes(1);
    expect(query).toHaveBeenCalledWith(expect.not.stringContaining("order_items"), [id]);
});

test("cold opens share work and finish before ranking, without recording a false exposure", async () => {
    jest.useFakeTimers();
    let release!: () => void;
    const pending = new Promise<void>(resolve => { release = resolve; });
    (query as jest.Mock).mockImplementation(async sql => {
        if (sql.includes("SELECT s.pinned")) return { rows: [{ ...settings, favorites: ["pizza"] }] };
        await pending;
        return { rows: sql.includes("WITH recent") ? [{ id: "pizza", sales: 12, revenue: 50 }] : [] };
    });
    const opens = Promise.all([menuExperiment(id), menuExperiment(id)]);
    await jest.advanceTimersByTimeAsync(10);
    const [first, second] = await opens;
    expect(query).toHaveBeenCalledTimes(4); // Two private reads, one sales read and one A/B read.
    expect(first).toMatchObject({ signals: null, favorites: ["pizza"] });
    expect(second?.signals).toBeNull();
    expect(parseMenuVisit(first!.token!)).toMatchObject({ id, variant: null });
    expect(after).toHaveBeenCalled();
    release();
    await Promise.all((after as jest.Mock).mock.calls.map(([task]) => task));
    expect(first?.signals).toBeNull();
    (query as jest.Mock).mockClear();
    const response = await recordVisit(new Request("http://test/api/menu-order-visit", { method: "POST", body: first!.token }));
    expect(response.cookies.get(menuCookie(id))?.value).toBe(first!.token);
    await attributeMenuOrder(id, "order", first!.token!);
    expect(query).not.toHaveBeenCalled();
    jest.requireMock("next/headers").cookies.mockResolvedValue({
        get: (name: string) => name === menuCookie(id) ? { value: first!.token } : undefined,
    });
    const next = await menuExperiment(id);
    expect(next?.signals).toEqual([{ id: "pizza", sales: 12, revenue: 50 }]);
    expect(parseMenuVisit(next!.token!)?.variant).toBe("revenue");
});

test("slow A/B stats do not discard a ready ranking or block assignment", async () => {
    jest.useFakeTimers();
    (query as jest.Mock).mockImplementation(async sql => {
        if (sql.includes("SELECT s.pinned")) return { rows: [settings] };
        if (sql.includes("WITH visitors")) await new Promise(resolve => setTimeout(resolve, 100));
        return { rows: [] };
    });
    const opening = menuExperiment(id);
    await jest.advanceTimersByTimeAsync(10);
    const menu = await opening;
    expect(menu?.signals).toEqual([]);
    expect(parseMenuVisit(menu!.token!)?.variant).toBe("revenue");
    expect(after).toHaveBeenCalledTimes(1);
    await jest.runAllTimersAsync();
});

test("an old experiment token cannot attribute purchases after Plus expiry", async () => {
    const experiment = await menuExperiment(id);
    expect(experiment?.token).toBeTruthy();
    (query as jest.Mock).mockClear();
    (hasIMenuPlusAccess as jest.Mock).mockResolvedValue(false);
    await attributeMenuOrder(id, "order", experiment!.token!);
    expect(query).not.toHaveBeenCalled();
    (hasIMenuPlusAccess as jest.Mock).mockResolvedValue(true);
    await attributeMenuOrder(id, "order", experiment!.token!);
    expect(query).toHaveBeenCalledWith(expect.stringContaining("menu_order_conversions"), expect.arrayContaining(["order", id]));
});

test("a previously issued visitor token is rejected after access ends", async () => {
    const experiment = await menuExperiment(id);
    expect(experiment?.token).toBeTruthy();
    const request = () => new Request("http://test/api/menu-order-visit", { method: "POST", body: experiment!.token! });
    (query as jest.Mock).mockClear();
    (hasIMenuPlusAccess as jest.Mock).mockResolvedValue(false);
    expect((await recordVisit(request())).status).toBe(403);
    expect(query).not.toHaveBeenCalled();
    (hasIMenuPlusAccess as jest.Mock).mockResolvedValue(true);
    expect((await recordVisit(request())).status).toBe(204);
    expect(query).toHaveBeenCalledWith(expect.stringContaining("menu_order_visitors"), expect.arrayContaining([id, revision]));
});
