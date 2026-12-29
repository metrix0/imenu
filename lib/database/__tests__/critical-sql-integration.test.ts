import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { Client, type PoolClient } from "pg";
import { creditLoyaltyOrder, cancelLoyaltyCredit, lockLoyaltyBalance, redeemManagedLoyalty, restoreLoyaltyReward } from "../../services/loyaltyCycles";

// Use the existing disposable PostgreSQL service in validate-build.yml.
const db = process.env.CHECKOUT_TEST_DATABASE_URL;
const integrationTest = db ? test : test.skip;
const restaurant = "30000000-0000-4000-8000-000000000001";
const item = "10000000-0000-4000-8000-000000000001";
const run = "20000000-0000-4000-8000-000000000001";
const phone = "11999990000";

// Exercise the actual static SQL literals, not a copied version of the query.
// Missing or ambiguous matches fail rather than silently skipping coverage.
function statement(file: string, selector: RegExp): string {
    const source = readFileSync(resolve(process.cwd(), file), "utf8");
    const matches = [...source.matchAll(/([\x60"])\s*((?:SELECT|UPDATE|INSERT INTO|DELETE FROM)\b[\s\S]*?)\1/g)]
        .map(match => match[2])
        .filter(sql => selector.test(sql.replace(/\s+/g, " ").trim()));
    if (matches.length !== 1) throw new Error(file + ": expected one SQL statement matching " + selector + ", found " + matches.length);
    return matches[0];
}

integrationTest("critical order, loyalty, stock, payout and WhatsApp SQL executes in PostgreSQL", async () => {
    const parsed = new URL(db!);
    if (!["127.0.0.1", "localhost"].includes(parsed.hostname) || parsed.pathname !== "/ci") {
        throw new Error("Critical SQL tests require a local disposable 'ci' database.");
    }
    const client = new Client({ connectionString: db, connectionTimeoutMillis: 500, statement_timeout: 1000, query_timeout: 1500 });
    await client.connect();
    try {
        await client.query("BEGIN");
        // Minimal typed test fixtures, not a production schema or production data.
        await client.query(`
        CREATE TYPE public.order_status AS ENUM ('pending_online_payment','pending_physical_payment','paid','preparing','delivering','done','canceled');
        CREATE TABLE public.restaurants (id uuid PRIMARY KEY, name text, auto_accept_orders boolean);
        CREATE TABLE public.orders (
            id uuid PRIMARY KEY DEFAULT gen_random_uuid(), restaurant_id uuid, status public.order_status,
            subtotal_cents integer, delivery_cents integer, total_cents integer, customer_name text,
            customer_phone text, customer_address text, delivery_eta timestamptz, scheduled_for timestamptz,
            payment_method text, is_delivery text, loyalty_points_used integer DEFAULT 0, coupon_id uuid,
            coupon_code text, coupon_discount_cents numeric, table_id uuid, table_name_snapshot text,
            applied_promotion jsonb, whatsapp_chat_id text, pix_auto_refund_status text, updated_at timestamp,
            service_fee_percentage integer, service_fee_cents integer,
            loyalty_credited boolean DEFAULT false, loyalty_credit_cycle_id uuid, loyalty_reward_cycle_id uuid
        );
        CREATE TABLE public.delivery_imported_orders (order_id uuid);
        CREATE TABLE public.items (id uuid PRIMARY KEY, restaurant_id uuid, stock_quantity integer, stock_enabled boolean, is_available boolean);
        CREATE TABLE public.promotions (item_id uuid, restaurant_id uuid, type text, value numeric, active boolean, starts_at timestamptz, ends_at timestamptz);
        CREATE TABLE public.loyalty_balances (
            id uuid PRIMARY KEY DEFAULT gen_random_uuid(), restaurant_id uuid NOT NULL, customer_phone text NOT NULL,
            current_count integer DEFAULT 0, total_lifetime_count integer DEFAULT 0, last_order_at timestamptz,
            expiry_managed boolean NOT NULL DEFAULT false, UNIQUE (restaurant_id, customer_phone)
        );
        CREATE TABLE public.loyalty_cycles (
            id uuid PRIMARY KEY DEFAULT gen_random_uuid(), balance_id uuid NOT NULL REFERENCES public.loyalty_balances(id),
            stamp_count integer NOT NULL, redeemed_count integer NOT NULL DEFAULT 0, started_at timestamptz NOT NULL DEFAULT now(),
            progress_expires_at timestamptz, earned_at timestamptz, reward_expires_at timestamptz, legacy boolean NOT NULL DEFAULT false
        );
        CREATE TABLE public.loyalty_programs (restaurant_id uuid, goal_count integer);
        CREATE TABLE public.payouts (
            id uuid PRIMARY KEY DEFAULT gen_random_uuid(), restaurant_id uuid, amount_cents integer, gross_cents integer,
            payzu_fee_cents integer, discount_cents integer, pix_address_key text, status text, created_at timestamptz,
            paid_at timestamptz, order_count integer, automation_run_id uuid, asaas_attempt text,
            asaas_transfer_id text, failure_reason text
        );
        CREATE UNIQUE INDEX ON public.payouts (automation_run_id, restaurant_id) WHERE automation_run_id IS NOT NULL;
        CREATE TABLE public.whatsapp_conversations (restaurant_id uuid, chat_id text, mode text, order_draft jsonb);
        `);
        const orders = "app/api/orders/route.ts";
        const status = "app/api/orders/[id]/status-order/route.ts";
        const edit = "app/api/orders/[id]/edit/route.ts";
        const payouts = "lib/services/payouts.ts";
        await client.query("INSERT INTO restaurants VALUES ($1,'Fixture',true)", [restaurant]);
        await client.query("INSERT INTO items VALUES ($1,$2,2,true,true)", [item, restaurant]);
        await client.query("INSERT INTO promotions VALUES ($1,$2,'fixed',800,true,now()-interval '1 day',NULL)", [item, restaurant]);
        await client.query("INSERT INTO loyalty_programs VALUES ($1,4)", [restaurant]);
        await client.query("INSERT INTO loyalty_balances (restaurant_id,customer_phone,current_count,total_lifetime_count) VALUES ($1,$2,3,3)", [restaurant, phone]);

        const insertOrder = statement(orders, /^INSERT INTO orders \(/);
        const createOrder = async (customerPhone: string) => (await client.query(insertOrder, [
            restaurant, "pending_physical_payment", 1000, 0, 990, "Fixture", customerPhone, null,
            null, null, "dinheiro", "retirada", 0, null, "TEST", 100, null, null, "{}", null, 10, 90
        ])).rows[0].id as string;
        const orderId = await createOrder(phone);
        expect((await client.query("SELECT service_fee_percentage,service_fee_cents FROM orders WHERE id=$1", [orderId])).rows[0])
            .toEqual({ service_fee_percentage: 10, service_fee_cents: 90 });
        const autoAccept = statement("lib/services/autoAcceptOrders.ts", /^UPDATE public\.orders o SET status/);
        expect((await client.query(autoAccept, [orderId, "pending_physical_payment"])).rowCount).toBe(1);
        expect((await client.query(autoAccept, [orderId, "pending_physical_payment"])).rowCount).toBe(0);

        const promo = statement(edit, /^SELECT p\.item_id, p\.type, p\.value FROM promotions/);
        expect((await client.query(promo, [restaurant, [item]])).rows).toEqual([{ item_id: item, type: "fixed", value: "800" }]);
        const updateOrder = statement(edit, /^UPDATE orders SET customer_name/);
        expect((await client.query(updateOrder, ["Edited", phone, null, 800, 0, 770, 100, "{}", "retirada", null, null, "dinheiro", orderId, restaurant, 70])).rowCount).toBe(1);
        expect((await client.query("SELECT total_cents,coupon_discount_cents,status,service_fee_cents FROM orders WHERE id=$1", [orderId])).rows[0])
            .toEqual({ total_cents: 770, coupon_discount_cents: "100", status: "preparing", service_fee_cents: 70 });

        const reserveStock = statement(orders, /^UPDATE items SET stock_quantity = GREATEST/);
        const restoreStock = statement(status, /^UPDATE items SET stock_quantity = stock_quantity \+ /);
        await client.query(reserveStock, [2, item]);
        expect((await client.query("SELECT stock_quantity,is_available FROM items WHERE id=$1", [item])).rows[0])
            .toEqual({ stock_quantity: 0, is_available: false });
        await client.query(restoreStock, [2, item, restaurant]);
        expect((await client.query("SELECT stock_quantity,is_available FROM items WHERE id=$1", [item])).rows[0])
            .toEqual({ stock_quantity: 2, is_available: true });

        // Regression: existing stamps + newly enabled expiration, using real pg.
        const pg = client as unknown as PoolClient;
        const order = { id: orderId, restaurant_id: restaurant };
        const program = { goal_count: 4, completion_expiry_days: 30, reward_expiry_days: 15 };
        await creditLoyaltyOrder(pg, order, phone, program);
        const balance = (await lockLoyaltyBalance(pg, restaurant, phone))!;
        expect(balance).toMatchObject({ current_count: 4, expiry_managed: true });
        const cycle = (await client.query("SELECT id,legacy,stamp_count,earned_at IS NOT NULL AS earned,reward_expires_at>now() AS valid FROM loyalty_cycles WHERE balance_id=$1", [balance.id])).rows[0];
        expect(cycle).toMatchObject({ legacy: true, stamp_count: 4, earned: true, valid: true });
        expect((await client.query("SELECT loyalty_credited,loyalty_credit_cycle_id FROM orders WHERE id=$1", [orderId])).rows[0])
            .toEqual({ loyalty_credited: true, loyalty_credit_cycle_id: cycle.id });
        const changeStatus = statement(status, /^UPDATE orders SET status = /);
        await client.query(changeStatus, ["done", orderId, null]);
        expect((await client.query("SELECT status FROM orders WHERE id=$1", [orderId])).rows[0].status).toBe("done");

        expect(await redeemManagedLoyalty(pg, balance, 4)).toBe(cycle.id);
        expect((await lockLoyaltyBalance(pg, restaurant, phone))?.current_count).toBe(0);
        await restoreLoyaltyReward(pg, { ...order, loyalty_reward_cycle_id: cycle.id }, phone, 4);
        expect((await lockLoyaltyBalance(pg, restaurant, phone))?.current_count).toBe(4);
        await cancelLoyaltyCredit(pg, { ...order, loyalty_credit_cycle_id: cycle.id }, phone);
        await client.query(changeStatus, ["canceled", orderId, null]);
        expect((await lockLoyaltyBalance(pg, restaurant, phone))?.current_count).toBe(3);
        expect((await client.query("SELECT status,loyalty_credited FROM orders WHERE id=$1", [orderId])).rows[0])
            .toEqual({ status: "canceled", loyalty_credited: false });
        const freshPhone = "11999990001";
        await creditLoyaltyOrder(pg, { id: await createOrder(freshPhone), restaurant_id: restaurant }, freshPhone, program);
        expect((await lockLoyaltyBalance(pg, restaurant, freshPhone))?.current_count).toBe(1);

        const reservePayout = statement(payouts, /^INSERT INTO public\.payouts \( restaurant_id, amount_cents/);
        const payoutArgs = [restaurant, 990, 1000, 0, 10, "fixture@example.invalid", new Date().toISOString(), 1, run, "retry-ready:EMAIL"];
        const payoutId = (await client.query(reservePayout, payoutArgs)).rows[0].id;
        expect((await client.query(reservePayout, payoutArgs)).rowCount).toBe(0);
        await client.query("UPDATE payouts SET asaas_transfer_id='original' WHERE id=$1", [payoutId]);
        const claim = statement(payouts, /^UPDATE public\.payouts p SET asaas_attempt/);
        const claimArgs = [payoutId, "original", "retry-ready:EMAIL", "retry-sent:original"];
        expect((await client.query(claim, claimArgs)).rowCount).toBe(1);
        expect((await client.query(claim, claimArgs)).rowCount).toBe(0);
        const finish = statement(payouts, /^UPDATE public\.payouts SET status = \$4, asaas_transfer_id/);
        expect((await client.query(finish, [payoutId, "retry", "retry-sent:original", "paid", null])).rowCount).toBe(1);
        expect((await client.query("SELECT status,asaas_attempt,paid_at IS NOT NULL AS paid FROM payouts WHERE id=$1", [payoutId])).rows[0])
            .toEqual({ status: "paid", asaas_attempt: "retry-used", paid: true });

        await client.query("INSERT INTO whatsapp_conversations VALUES ($1,'fixture','bot',$2::jsonb)", [restaurant, JSON.stringify({ revision: "one" })]);
        const saveDraft = statement("lib/services/whatsappOrderDraft.ts", /^UPDATE whatsapp_conversations SET order_draft=\$4/);
        const draftArgs = [restaurant, "fixture", "one", JSON.stringify({ revision: "two" })];
        expect((await client.query(saveDraft, draftArgs)).rowCount).toBe(1);
        expect((await client.query(saveDraft, draftArgs)).rowCount).toBe(0);
        expect((await client.query("SELECT order_draft FROM whatsapp_conversations WHERE restaurant_id=$1", [restaurant])).rows[0].order_draft)
            .toEqual({ revision: "two" });
    } finally {
        try { await client.query("ROLLBACK"); } finally { await client.end(); }
    }
}, 4000);
