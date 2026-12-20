import { PATCH } from "./route";
import { query } from "@/lib/database/sql";
import { requireRestaurantOwner, RestaurantOwnerAuthError } from "@/lib/auth/restaurantOwner";

jest.mock("@/lib/database/sql", () => ({ query: jest.fn() }));
jest.mock("@/lib/auth/restaurantOwner", () => ({
    requireRestaurantOwner: jest.fn(),
    RestaurantOwnerAuthError: class extends Error {
        constructor(message: string, public status: number) { super(message); }
    },
}));

const period = { startDate: "2026-11-15", endDate: "2026-11-20" };
const call = (value: unknown) => PATCH(new Request("http://localhost/vacation", {
    method: "PATCH", body: JSON.stringify({ period: value }),
}), { params: Promise.resolve({ id: "restaurant" }) });

beforeEach(() => {
    jest.clearAllMocks();
    jest.useFakeTimers().setSystemTime(new Date("2026-11-15T18:00:00Z"));
    (requireRestaurantOwner as jest.Mock).mockResolvedValue({ user: { id: "owner" } });
    (query as jest.Mock).mockResolvedValue({ rows: [{ vacation_period: period }] });
});
afterEach(() => jest.useRealTimers());

test("saves and cancels only the owner's vacation period", async () => {
    expect((await call(period)).status).toBe(200);
    expect(query).toHaveBeenCalledWith(expect.stringContaining("WHERE id = $1 AND user_id = $2"), ["restaurant", "owner", JSON.stringify(period)]);
    expect((await call(null)).status).toBe(200);
    expect(query).toHaveBeenLastCalledWith(expect.any(String), ["restaurant", "owner", null]);
});

test("rejects invalid or elapsed periods and unauthorized owners", async () => {
    expect((await call({ startDate: "2026-11-14", endDate: "2026-11-14" })).status).toBe(400);
    expect((await call({ startDate: "2026-11-20", endDate: "2026-11-15" })).status).toBe(400);
    (requireRestaurantOwner as jest.Mock).mockRejectedValue(new RestaurantOwnerAuthError("Acesso negado.", 403));
    expect((await call(period)).status).toBe(403);
    expect(query).not.toHaveBeenCalled();
});
