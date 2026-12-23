jest.mock("next/server", () => ({ ...jest.requireActual("next/server"), after: jest.fn() }));
jest.mock("@/lib/push/server", () => ({ notifyOrderReady: jest.fn() }));
jest.mock("@/lib/delivery/integrations", () => ({ dispatchCourier: jest.fn() }));
jest.mock("@/lib/services/whatsappNotification", () => ({ notifyOrderStatusUpdate: jest.fn() }));
import { POST } from "./route";
import { NextResponse } from "next/server";
import { checkoutSignature, customerCookie, parseCheckoutProfile, trustCustomer } from "@/lib/services/checkoutCustomer";
import { menuCookie } from "@/lib/services/menuOrdering";
import type { CategorySchedule } from "@/lib/menu/categorySchedule";
import { query, withTransaction } from "@/lib/database/sql";
import { createMercadoPagoPixCharge } from "@/lib/payments/mercadoPagoPix";
jest.mock("@/lib/database/sql", () => ({ query: jest.fn(), withTransaction: jest.fn() }));
jest.mock("@/lib/payments/mercadoPagoPix", () => ({ createMercadoPagoPixCharge: jest.fn() }));
jest.mock("@/lib/auth/restaurantOwner", () => ({
    ...jest.requireActual("@/lib/auth/restaurantOwner"),
    requireRestaurantOwner: jest.fn().mockResolvedValue({}),
}));
const restaurant = "30000000-0000-4000-8000-000000000001";
const a = "10000000-0000-4000-8000-000000000001", b = "10000000-0000-4000-8000-000000000002";
const table = "40000000-0000-4000-8000-000000000001";
const settings = { enabled: true, pricing_rule: "average", max_flavors: 3, category_ids: ["pizza"] };
const pizza = { pricing_rule: "average", flavors: [{ item_id: a }, { item_id: b }] };
const line = { base_item_id: a, name: "forged", qty: 2, unit_price_cents: 5500, total_cents: 11000, selectedSubitems: [], pizza };
const payload = { restaurantId: restaurant, customer_name: "Teste", customer_phone: "11999990000", items: [line], delivery_fee_cents: 800, paymentMethod: "dinheiro", is_delivery: "entrega" };
let writes: Array<{ sql: string; values: any[] }>;
let rollback: boolean;
let pausedAt: string | null;
let autoAccept: boolean;
let secondaryStock: number;
let secondaryAvailability: {
    available_for_delivery?: boolean;
    available_for_salao?: boolean;
    availability_schedule?: CategorySchedule;
    category_schedule?: CategorySchedule;
};
beforeEach(() => {
    writes = []; rollback = false; pausedAt = null; autoAccept = false; secondaryStock = 5; secondaryAvailability = {};
    jest.spyOn(console, "error").mockImplementation(() => undefined);
    (query as jest.Mock).mockResolvedValue({ rows: [] });
    (createMercadoPagoPixCharge as jest.Mock).mockResolvedValue({ id: "test", qrCodeText: "test" });
    const client = { query: jest.fn(async (sql: string, values: any[]) => {
        if (/INSERT|UPDATE/.test(sql) && !sql.includes("FOR UPDATE")) writes.push({ sql, values });
        if (sql.includes("SELECT url_slug")) return { rows: [{ url_slug: "test", automatic_promotions: [], pizza_settings: settings, paused_at: pausedAt, auto_accept_orders: autoAccept }] };
        if (sql.includes("FROM items i JOIN categories")) return { rows: [a, b].map((id, index) => ({ id, name: index ? "Calabresa" : "Portuguesa", price_cents: 5000 + index * 1000, category_id: "pizza", is_available: true, subcategories: [] })) };
        if (/FROM items\s+WHERE id/.test(sql)) return { rows: [{ id: values[0], restaurant_id: restaurant, name: "Pizza", stock_enabled: true, stock_quantity: values[0] === b ? secondaryStock : 5, is_available: true, ...(values[0] === b ? secondaryAvailability : {}) }] };
        if (sql.includes("FROM public.restaurant_tables AS table_entry")) return { rows: [{ id: table, name: "Mesa 1" }] };
        if (sql.includes("INSERT INTO orders")) return { rows: [{ id: "order-test" }] };
        if (sql.includes("INSERT INTO order_items")) return { rows: [{ id: "line-test" }] };
        if (/SELECT\s+id,\s+restaurant_id,\s+customer_phone/.test(sql)) return { rows: [{ id: "order-test", restaurant_id: restaurant, status: "pending_online_payment", payment_ref: null, loyalty_points_used: 0 }] };
        if (sql.includes("SELECT item_id, quantity")) return { rows: [{ item_id: a, quantity: 2, pizza }] };
        return { rows: [], rowCount: 1 };
    }) };
    (withTransaction as jest.Mock).mockImplementation(async fn => { try { return await fn(client); } catch (e) { rollback = true; throw e; } });
});
afterEach(() => jest.restoreAllMocks());
const send = (patch: Record<string, unknown> = {}) => POST(new Request("https://preview.imenuapp.com.br/api/orders", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ...payload, ...patch }) }));
it("checks the signed profile and store-scoped IP before creating an order or charging Pix", async () => {
    const secret = process.env.CRON_SECRET;
    process.env.CRON_SECRET = "local-test-secret";
    try {
        const saved = trustCustomer(NextResponse.json({}), restaurant, "11988880000");
        (query as jest.Mock).mockResolvedValueOnce({ rows: [{ blocked: true }] });
        const response = await POST(new Request("https://test.invalid/api/orders", {
            method: "POST", body: JSON.stringify({ ...payload, paymentMethod: "pix" }),
            headers: { cookie: saved.headers.get("set-cookie")!, "x-forwarded-for": "192.0.2.1, 203.0.113.1" },
        }));
        expect(response.status).toBe(403);
        expect(query).toHaveBeenCalledWith(expect.stringContaining("customer_order_blocks"), [
            restaurant, "5511999990000", "5511988880000", checkoutSignature(`order-block:${restaurant}:203.0.113.1`),
        ]);
        expect(withTransaction).not.toHaveBeenCalled();
        expect(createMercadoPagoPixCharge).not.toHaveBeenCalled();
    } finally {
        if (secret === undefined) delete process.env.CRON_SECRET;
        else process.env.CRON_SECRET = secret;
    }
});
it.each(["dinheiro", "pix"])("remembers up to eight same-customer menu receipts after %s checkout", async paymentMethod => {
    const secret = process.env.CRON_SECRET;
    process.env.CRON_SECRET = "local-test-secret";
    try {
        const visit = [restaurant, a, b, "sales", Date.now() + 60000].join(".");
        const token = visit + "." + checkoutSignature("menu-order:" + visit);
        const history = Array.from({ length: 8 }, (_, i) => "previous-" + i);
        const saved = trustCustomer(NextResponse.json({}), restaurant, payload.customer_phone,
            { name: "Teste", address: null }, history).cookies.get(customerCookie(restaurant))!;
        const checkout = async (phone: string, sortToken: string) => {
            const response = await POST(new Request("https://test.invalid/api/orders", {
                method: "POST", headers: { "Content-Type": "application/json",
                    cookie: `${saved.name}=${saved.value}; ${menuCookie(restaurant)}=${sortToken}` },
                body: JSON.stringify({ ...payload, paymentMethod, customer_phone: phone }),
            }));
            expect(response.status).toBe(200);
            const cookie = response.cookies.get(saved.name)!;
            expect(cookie.httpOnly).toBe(true);
            return parseCheckoutProfile(cookie.value, restaurant);
        };
        expect(await checkout(payload.customer_phone, token)).toMatchObject({
            verified: false, recentOrders: ["order-test", ...history.slice(0, 7)],
        });
        expect((await checkout("11999992222", token))?.recentOrders).toEqual(["order-test"]);
        expect((await checkout(payload.customer_phone, "invalid"))?.recentOrders).toBeUndefined();
    } finally {
        if (secret === undefined) delete process.env.CRON_SECRET;
        else process.env.CRON_SECRET = secret;
    }
});

it.each(["entrega", "retirada", "mesa"])("persists one combined line and final price for %s", async channel => {
    const response = await send({ is_delivery: channel, ...(channel === "mesa" ? { table_token: table, table_id: table } : {}) });
    expect(response.status).toBe(200);
    const order = writes.find(w => w.sql.includes("INSERT INTO orders"))!;
    expect(order.values[2]).toBe(11000);
    expect(order.values[4]).toBe(channel === "entrega" ? 11800 : 11000);
    const lines = writes.filter(w => w.sql.includes("INSERT INTO order_items"));
    expect(lines).toHaveLength(1);
    expect(lines[0].values.slice(2, 5)).toEqual(["1/2 Portuguesa + 1/2 Calabresa", 5500, 2]);
    expect(JSON.parse(lines[0].values[8])).toMatchObject({ pricing_rule: "average", flavors: [{ item_id: a }, { item_id: b }] });
    expect(writes.filter(w => w.sql.includes("stock_quantity -")).map(w => w.values)).toEqual([[2, a], [2, b]]);
});
it.each(["", "   "])("allows staff-created table orders without a customer name (%p)", async name => {
    const response = await send({
        panel_order: true, is_delivery: "mesa", customer_name: name,
        table_token: table, table_id: table,
        expected_promotion: { id: null, total_cents: 11000 },
    });
    expect(response.status).toBe(200);
    const order = writes.find(write => write.sql.includes("INSERT INTO orders"));
    expect(order?.values[5]).toBeNull();
});

it("continues to require a name in customer-facing table checkout", async () => {
    const response = await send({ is_delivery: "mesa", customer_name: "", table_token: table, table_id: table });
    expect(response.status).toBe(400);
    expect(writes).toHaveLength(0);
});

it("rolls back before inserting when the second flavor lacks stock", async () => {
    secondaryStock = 1;
    expect((await send()).status).toBe(409);
    expect(rollback).toBe(true);
    expect(writes).toHaveLength(0);
});
it("rejects tampered pizza prices before any order or stock mutation", async () => {
    expect((await send({ items: [{ ...line, unit_price_cents: 100, total_cents: 200 }] })).status).toBe(409);
    expect(writes).toHaveLength(0);
});
it("charges the calculated amount and restores both flavors if PIX fails", async () => {
    (createMercadoPagoPixCharge as jest.Mock).mockRejectedValueOnce(new Error("offline"));
    await send({ paymentMethod: "pix" });
    expect(createMercadoPagoPixCharge).toHaveBeenCalledWith(expect.objectContaining({ amount: 118 }));
    expect(writes.filter(w => w.sql.includes("stock_quantity + $1")).map(w => w.values)).toEqual([[2, a], [2, b]]);
});

it.each([
    ["entrega", { available_for_delivery: false }],
    ["retirada", { available_for_delivery: false }],
    ["mesa", { available_for_salao: false }],
] as const)("rejects an unavailable second pizza flavor for %s before writes", async (channel, availability) => {
    secondaryAvailability = availability;
    const response = await send({ is_delivery: channel, ...(channel === "mesa" ? { table_token: table, table_id: table } : {}) });
    expect(response.status).toBe(409);
    expect(rollback).toBe(true);
    expect(writes).toHaveLength(0);
});

it("checks channel availability during the stock preflight too", async () => {
    (withTransaction as jest.Mock).mockClear();
    (query as jest.Mock).mockImplementation(async (sql, values) => sql.includes('paused_at IS NOT NULL') ? { rows: [] } : ({ rows: [{
        id: values[0], restaurant_id: restaurant, name: "Pizza", is_available: true,
        stock_enabled: false, available_for_delivery: values[0] !== b,
    }] }));
    const response = await POST(new Request("https://preview.imenuapp.com.br/api/orders?stock_check=1", {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload),
    }));
    expect(response.status).toBe(409);
    expect(withTransaction).not.toHaveBeenCalled();
});


it.each(["availability_schedule", "category_schedule"] as const)(
    "rejects a pizza flavor outside its %s before creating an order",
    async (scheduleKey) => {
        jest.useFakeTimers().setSystemTime(new Date("2026-11-23T15:00:00Z"));
        try {
            secondaryAvailability = { [scheduleKey]: [{ days: [2], start: null, end: null }] };
            const response = await send();
            expect(response.status).toBe(409);
            expect(rollback).toBe(true);
            expect(writes).toHaveLength(0);
        } finally {
            jest.useRealTimers();
        }
    },
);

it("checks a scheduled order against its chosen time in stock preflight", async () => {
    (query as jest.Mock).mockImplementation(async (sql, values) => sql.includes('paused_at IS NOT NULL') ? { rows: [] } : ({ rows: [{
        id: values[0], restaurant_id: restaurant, name: "Pizza", is_available: true,
        stock_enabled: false,
        availability_schedule: [{ days: [1], start: "11:00", end: "14:00" }],
    }] }));
    const preflight = (scheduled_for: string) => POST(new Request("https://preview.imenuapp.com.br/api/orders?stock_check=1", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...payload, scheduled_for }),
    }));
    expect((await preflight("2026-11-23T15:00:00Z")).status).toBe(200);
    expect((await preflight("2026-11-23T20:00:00Z")).status).toBe(409);
});

it.each(["entrega", "retirada", "mesa"])("rejects order creation for a paused store (%s)", async channel => {
    pausedAt = "2026-12-04T12:00:00Z";
    expect((await send({ is_delivery: channel, ...(channel === "mesa" ? { table_token: table, table_id: table } : {}) })).status).toBe(409);
    expect(writes).toHaveLength(0);
});
it("blocks stock preflight for a paused restaurant", async () => {
    (query as jest.Mock).mockResolvedValueOnce({ rows: [{ id: restaurant }] });
    const response = await POST(new Request("https://preview.imenuapp.com.br/api/orders?stock_check=1", {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload),
    }));
    expect(response.status).toBe(409);
    expect(writes).toHaveLength(0);
});

it("accepts a new offline order when the restaurant opted in", async () => {
    autoAccept = true;
    expect((await send()).status).toBe(200);
    const acceptance = writes.find(w => w.sql.includes("r.auto_accept_orders IS TRUE"));
    expect(acceptance?.values).toEqual(["order-test", "pending_physical_payment"]);
    expect(acceptance?.sql).toContain("SET status = 'preparing'");
});
it("does not accept an unpaid online Pix or an order when the setting is off", async () => {
    expect((await send()).status).toBe(200);
    expect(writes.some(w => w.sql.includes("r.auto_accept_orders IS TRUE"))).toBe(false);
    writes = [];
    autoAccept = true;
    expect((await send({ paymentMethod: "pix" })).status).toBe(200);
    expect(writes.some(w => w.sql.includes("r.auto_accept_orders IS TRUE"))).toBe(false);
    expect(writes.find(w => w.sql.includes("INSERT INTO orders"))?.values[1]).toBe("pending_online_payment");
});
