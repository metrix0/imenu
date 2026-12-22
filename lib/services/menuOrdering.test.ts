import { menuExperiment, attributeMenuOrder } from "./menuOrdering";
import { hasIMenuPlusAccess } from "@/lib/addons/access";
import { query } from "@/lib/database/sql";
import { POST as recordVisit } from "@/app/api/menu-order-visit/route";

jest.mock("@/lib/database/sql", () => ({ query: jest.fn() }));
jest.mock("@/lib/addons/access", () => ({ hasIMenuPlusAccess: jest.fn() }));
jest.mock("next/cache", () => ({ unstable_cache: (load: unknown) => load }));
jest.mock("next/headers", () => ({ cookies: jest.fn(async () => ({ get: () => undefined })) }));

const id = "11111111-1111-4111-8111-111111111111";
const revision = "22222222-2222-4222-8222-222222222222";
const originalSecret = process.env.CRON_SECRET;
const settings = { enabled: true, pinned: [], revision, demo_samples: null };

beforeEach(() => {
    jest.resetAllMocks();
    process.env.CRON_SECRET = "test-secret";
    (hasIMenuPlusAccess as jest.Mock).mockResolvedValue(true);
    (query as jest.Mock).mockImplementation(async sql => ({
        rows: sql.includes("SELECT enabled, pinned") ? [settings] : [],
    }));
    jest.spyOn(Math, "random").mockReturnValue(0.75);
    jest.requireMock("next/headers").cookies.mockResolvedValue({ get: () => undefined });
});
afterEach(() => {
    jest.restoreAllMocks();
    if (originalSecret === undefined) delete process.env.CRON_SECRET;
    else process.env.CRON_SECRET = originalSecret;
});

test("expired Plus falls back to manual ordering without any experiment work", async () => {
    (hasIMenuPlusAccess as jest.Mock).mockResolvedValue(false);
    expect(await menuExperiment(id)).toBeNull();
    expect(query).toHaveBeenCalledTimes(1);
});

test("demo samples do not influence real treatment selection", async () => {
    const sample = { visitors: 1000, buyers: 300, mean: 100, variance: 10000 };
    (query as jest.Mock).mockImplementation(async sql => ({
        rows: sql.includes("SELECT enabled, pinned") ? [{
            ...settings, demo_samples: { sales: { ...sample, mean: 500 }, revenue: sample },
        }] : [],
    }));
    expect((await menuExperiment(id))?.variant).toBe("revenue");
    expect((query as jest.Mock).mock.calls[0][0]).not.toContain("demo_samples");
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
