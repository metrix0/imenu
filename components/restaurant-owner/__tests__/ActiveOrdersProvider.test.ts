import { ActiveOrdersStore } from "../pedidos/ActiveOrdersProvider";
import { supabase } from "@/lib/database/supabaseClient";
import type { OrderData } from "../OrderCard";

jest.mock("@/lib/database/supabaseClient", () => ({ supabase: { from: jest.fn() } }));
jest.mock("../OrderSoundProvider", () => ({ ORDER_REALTIME_EVENT: "orders-updated" }));

function order(id: string, status: OrderData["status"] = "paid"): OrderData {
    return { id, status, created_at: "2026-10-10T18:00:00Z", customer_name: "Cliente", total_cents: 1000, delivery_cents: 0, order_items: [] };
}

type Result = { data: OrderData[] | null; error: Error | null };
function nextRequest() {
    let resolve!: (result: Result) => void;
    const response = new Promise<Result>(done => { resolve = done; });
    const query = { select: jest.fn().mockReturnThis(), eq: jest.fn().mockReturnThis(), in: jest.fn().mockReturnThis(), order: jest.fn().mockReturnValue(response) };
    (supabase.from as jest.Mock).mockReturnValueOnce(query);
    return { query, resolve };
}

test("a successful snapshot is retained throughout refresh and updated atomically", async () => {
    const store = new ActiveOrdersStore("restaurant-a");
    expect(store.snapshot()).toEqual({ status: "pending", orders: [] });
    const first = nextRequest();
    const initial = store.refresh();
    expect(first.query.eq).toHaveBeenCalledWith("restaurant_id", "restaurant-a");
    first.resolve({ data: [order("first")], error: null });
    await initial;

    const cached = store.snapshot();
    const second = nextRequest();
    const refreshing = store.refresh();
    expect(store.snapshot()).toBe(cached);
    second.resolve({ data: [order("first", "preparing")], error: null });
    await refreshing;
    expect(store.snapshot()).toEqual({ status: "loaded", orders: [order("first", "preparing")] });
    expect(new ActiveOrdersStore("restaurant-b").snapshot()).toEqual({ status: "pending", orders: [] });
});

test("an older response cannot overwrite a newer order status", async () => {
    const store = new ActiveOrdersStore("restaurant-a");
    const first = nextRequest();
    const initial = store.refresh();
    const second = nextRequest();
    const refreshing = store.refresh();
    second.resolve({ data: [order("first", "preparing")], error: null });
    await refreshing;
    first.resolve({ data: [order("first")], error: null });
    await initial;
    expect(store.snapshot().orders).toEqual([order("first", "preparing")]);
});

test("failed refreshes keep the last successful snapshot and empty results are valid", async () => {
    const errorLog = jest.spyOn(console, "error").mockImplementation(() => {});
    try {
        const store = new ActiveOrdersStore("restaurant-a");
        const failed = nextRequest();
        const initial = store.refresh();
        failed.resolve({ data: null, error: new Error("offline") });
        await initial;
        expect(store.snapshot().status).toBe("failed");

        const retry = nextRequest();
        const retried = store.refresh();
        expect(store.snapshot().status).toBe("pending");
        retry.resolve({ data: [], error: null });
        await retried;
        const cached = store.snapshot();
        expect(cached).toEqual({ status: "loaded", orders: [] });

        const laterFailure = nextRequest();
        const refreshing = store.refresh();
        laterFailure.resolve({ data: null, error: new Error("offline") });
        await refreshing;
        expect(store.snapshot()).toBe(cached);
    } finally {
        errorLog.mockRestore();
    }
});
