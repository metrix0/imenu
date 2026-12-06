import { assertStaffCompletion, assertStaffRestaurant, assertStaffTableOrder, isStaffDeliveryOrder, getStaffRestaurant } from "./staffAccess";
import { query } from "@/lib/database/sql";

jest.mock("@/lib/database/sql", () => ({ query: jest.fn() }));
jest.mock("@/lib/auth/restaurantOwner", () => ({
    RestaurantOwnerAuthError: class extends Error {},
}));

const staff = { id: "restaurant-a", name: null, url_slug: null };
const table = { restaurant_id: staff.id, is_delivery: "mesa", status: "preparing", table_id: "table-a" };
const delivery = { restaurant_id: staff.id, is_delivery: "entrega", status: "delivering" };

describe("staff order permissions", () => {
    it("allows completing an open table order or ready delivery", () => {
        expect(() => assertStaffCompletion(staff, table, "done")).not.toThrow();
        expect(() => assertStaffCompletion(staff, delivery, "done")).not.toThrow();
    });
    it("denies foreign restaurants and other order operations", () => {
        expect(() => assertStaffRestaurant(staff, "restaurant-b")).toThrow();
        expect(() => assertStaffCompletion(staff, { ...table, restaurant_id: "restaurant-b" }, "done")).toThrow();
        expect(() => assertStaffCompletion(staff, delivery, "canceled")).toThrow();
        expect(() => assertStaffCompletion(staff, { ...delivery, status: "preparing" }, "done")).toThrow();
        expect(() => assertStaffCompletion(staff, { ...table, status: "done" }, "done")).toThrow();
    });
    it("restricts table edits and deletions to open table orders", () => {
        expect(() => assertStaffTableOrder(staff, table)).not.toThrow();
        expect(() => assertStaffTableOrder(staff, delivery)).toThrow();
        expect(() => assertStaffTableOrder(staff, { ...table, table_id: null })).toThrow();
        expect(() => assertStaffTableOrder(staff, { ...table, status: "done" })).toThrow();
    });
    it("restricts arrival notification to ready deliveries", () => {
        expect(isStaffDeliveryOrder(staff, delivery)).toBe(true);
        expect(isStaffDeliveryOrder(staff, table)).toBe(false);
        expect(isStaffDeliveryOrder(staff, { ...delivery, restaurant_id: "restaurant-b" })).toBe(false);
    });
});

describe("staff token validation", () => {
    const token = "12345678-1234-4234-8234-123456789abc";
    const request = (authorization: string) => new Request("https://example.com", { headers: { authorization } });
    beforeEach(() => jest.clearAllMocks());
    it("never treats owner sessions as staff tokens", async () => {
        expect(await getStaffRestaurant(request("Bearer owner-session"))).toBeNull();
        expect(query).not.toHaveBeenCalled();
    });
    it("rejects malformed and unknown tokens", async () => {
        await expect(getStaffRestaurant(request("Staff bad-token"))).rejects.toThrow();
        expect(query).not.toHaveBeenCalled();
        (query as jest.Mock).mockResolvedValueOnce({ rows: [] });
        await expect(getStaffRestaurant(request("Staff " + token))).rejects.toThrow();
    });
    it("resolves a token to only its restaurant", async () => {
        (query as jest.Mock).mockResolvedValueOnce({ rows: [staff] });
        expect(await getStaffRestaurant(request("Staff " + token))).toEqual(staff);
        expect(query).toHaveBeenCalledWith(expect.stringContaining("WHERE staff_access_token = $1"), [token]);
    });
});
