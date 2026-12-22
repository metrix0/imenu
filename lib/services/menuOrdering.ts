import { randomUUID } from "node:crypto";
import { unstable_cache } from "next/cache";
import { cookies } from "next/headers";
import { after } from "next/server";
import { query } from "@/lib/database/sql";
import { chooseVariant, type Samples, type Signal, type Variant } from "@/lib/menu/automaticOrder";
import { checkoutSignature, customerCookie, parseCheckoutProfile, sameSignature } from "./checkoutCustomer";
import { hasIMenuPlusAccess } from "@/lib/addons/access";

export const menuCookie = (id: string) => `imenu_sort_${id}`;

export async function menuSettings(id: string, includeDemo = false) {
    const { rows } = await query<{ enabled: boolean; pinned: string[]; revision: string; demo_samples?: Samples | null }>(
        `SELECT enabled, pinned, revision${includeDemo ? ", demo_samples" : ""} FROM imenu_private.menu_order_settings WHERE restaurant_id=$1`, [id]);
    return rows[0];
}

// Compare complete 24-hour windows, including visitors with no purchases.
// Aggregate before computing variance so repeat orders are not independent samples.
export const menuSamples = unstable_cache(async (id: string, revision: string): Promise<Samples> => {
    const { rows } = await query(`
        WITH visitors AS (
            SELECT v.id, v.variant, coalesce(sum(o.total_cents - coalesce(o.delivery_cents,0)),0) AS amount
            FROM imenu_private.menu_order_visitors v
            LEFT JOIN imenu_private.menu_order_conversions c ON c.visitor_id=v.id
            LEFT JOIN orders o ON o.id=c.order_id AND o.restaurant_id=v.restaurant_id
                AND o.status='done' AND o.created_at BETWEEN v.viewed_at AND v.viewed_at + interval '24 hours'
            WHERE v.restaurant_id=$1 AND v.revision=$2
                AND v.viewed_at BETWEEN now()-interval '31 days' AND now()-interval '1 day'
            GROUP BY v.id
        )
        SELECT arm, count(*)::int AS visitors, count(*) FILTER (WHERE amount>0)::int AS buyers,
            avg(amount)::float AS mean, coalesce(var_samp(amount),0)::float AS variance
        FROM visitors CROSS JOIN LATERAL unnest(CASE WHEN variant='manual' THEN ARRAY[variant]
            ELSE ARRAY[variant,'automatic'] END) AS arms(arm) GROUP BY arm`, [id, revision]);
    return Object.fromEntries(rows.map(row => [row.arm, row]));
}, ["menu-order-samples"], { revalidate: 900 });

const menuSignals = unstable_cache(async (id: string, period: number) => {
    // Shrink sparse meal-period demand toward all-day sales. Ignore one-off
    // purchases until the store has at least five fulfilled orders.
    const { rows } = await query<Signal>(`
        WITH recent AS (
            SELECT id, CASE WHEN extract(hour FROM created_at AT TIME ZONE 'America/Sao_Paulo')::int / 4 = $2
                THEN 2 ELSE 1 END AS weight
            FROM orders WHERE restaurant_id=$1 AND status='done' AND is_delivery IN ('entrega','retirada')
                AND created_at >= now()-interval '60 days'
            ORDER BY created_at DESC LIMIT 3000
        )
        SELECT i.item_id AS id, sum(i.quantity*r.weight)::float AS sales, sum(i.total_cents*r.weight)::float AS revenue
        FROM recent r JOIN order_items i ON i.order_id=r.id
        WHERE i.item_id IS NOT NULL AND (SELECT count(*) FROM recent)>=5
        GROUP BY i.item_id ORDER BY sales DESC LIMIT 3000`, [id, period]);
    return rows;
}, ["menu-order-signals"], { revalidate: 900 });

// Share only public, in-flight reads. The Next cache still owns the 15-minute
// lifetime and serves the previous result during background revalidation.
function shareRead<T, R>(load: (id: string, key: T) => Promise<R>) {
    const pending = new Map<string, Promise<R>>();
    return (id: string, key: T) => {
        const name = `${id}:${key}`;
        const existing = pending.get(name);
        if (existing) return existing;
        const read = load(id, key).finally(() => pending.delete(name));
        pending.set(name, read);
        return read;
    };
}

const readSignals = shareRead(menuSignals);
const readSamples = shareRead(menuSamples);

// Warm and stale reads normally take 1–5 ms. Give a miss a short budget,
// then let it populate the cache without changing this rendered menu.
async function withinMenuBudget<T>(read: Promise<T>): Promise<T | null> {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const timeout = new Promise<null>(resolve => { timer = setTimeout(() => resolve(null), 10); });
    try {
        const value = await Promise.race([read, timeout]);
        if (value === null) after(read);
        return value;
    } finally {
        clearTimeout(timer);
    }
}

export function parseMenuVisit(token: string) {
    const [id, revision, visitor, arm, expires, signature, extra] = token.split(".");
    if (extra !== undefined || !signature || !/^[a-f0-9]{64}$/.test(signature) ||
        !["manual", "sales", "revenue", "pending"].includes(arm) || !(Number(expires) > Date.now())) return null;
    const payload = [id, revision, visitor, arm, expires].join(".");
    if (!sameSignature(signature, checkoutSignature("menu-order:" + payload))) return null;
    return { id, revision, visitor, variant: arm === "pending" ? null : arm as Variant };
}

const menuHour = new Intl.DateTimeFormat("en-GB", { timeZone: "America/Sao_Paulo", hour: "2-digit" });

// Only signed receipts from this restaurant, never a phone-based history search.
// Count each product once per order, including both halves of a pizza.
const favoritesSql = `ARRAY(
    SELECT product.id
    FROM orders o JOIN order_items i ON i.order_id=o.id
    CROSS JOIN LATERAL (
        SELECT i.item_id::text AS id
        UNION ALL
        SELECT flavor->>'item_id' FROM jsonb_array_elements(
            CASE WHEN jsonb_typeof(i.pizza->'flavors')='array' THEN i.pizza->'flavors' ELSE '[]'::jsonb END
        ) AS flavor
    ) product
    WHERE o.restaurant_id=s.restaurant_id AND o.id=ANY($2::uuid[]) AND o.status='done'
        AND o.is_delivery IN ('entrega','retirada') AND o.created_at >= now()-interval '90 days'
        AND product.id IS NOT NULL
    GROUP BY product.id
    ORDER BY count(DISTINCT o.id) DESC,
        count(DISTINCT o.id) FILTER (WHERE extract(hour FROM o.created_at AT TIME ZONE 'America/Sao_Paulo')::int / 4 = $3) DESC,
        max(o.created_at) DESC, product.id
    LIMIT 6
)`;

export async function menuExperiment(id: string) {
    const jar = process.env.CRON_SECRET ? await cookies() : null;
    const visit = parseMenuVisit(jar?.get(menuCookie(id))?.value ?? "");
    const profile = jar?.get(customerCookie(id))?.value;
    const orders = profile ? parseCheckoutProfile(profile, id)?.recentOrders : undefined;
    const period = Math.floor(Number(menuHour.format()) / 4);
    // Keep private preferences out of both shared caches. Gate them in the
    // same round trip as settings and omit the history query for new visitors.
    const { rows: [settings] } = await query<{ pinned: string[]; revision: string; favorites: string[] }>(
        `SELECT s.pinned, s.revision, ${orders?.length ? favoritesSql : "ARRAY[]::text[]"} AS favorites
         FROM imenu_private.menu_order_settings s
         WHERE s.restaurant_id=$1 AND s.enabled AND EXISTS (
            SELECT 1 FROM restaurant_addons a WHERE a.restaurant_id=s.restaurant_id
                AND a.product_key='ia_plus' AND public.imenu_plus_has_access(a, NOW())
         )`, orders?.length ? [id, orders, period] : [id]);
    if (!settings) return null;
    const assigned = visit?.id === id && visit.revision === settings.revision ? visit.variant : null;
    if (assigned === "manual") return { pinned: settings.pinned, favorites: [], signals: [], variant: assigned, token: null };
    const [signals, samples] = await Promise.all([
        withinMenuBudget(readSignals(id, period)),
        jar && !assigned ? withinMenuBudget(readSamples(id, settings.revision)) : null,
    ]);
    if (!jar || assigned) return { ...settings, signals, variant: assigned ?? "sales" as const, token: null };
    // Unranked opens still need signed checkout receipts, but must not enter
    // either experiment arm. With sales but no samples use the initial split.
    const arm = signals ? chooseVariant(samples ?? {}, Math.random()) : "pending";
    const variant: Variant = arm === "pending" ? "sales" : arm;
    const payload = [id, settings.revision, randomUUID(), arm, Date.now() + 30 * 86400000].join(".");
    return { ...settings, signals, variant, token: payload + "." + checkoutSignature("menu-order:" + payload) };
}

export async function attributeMenuOrder(id: string, orderId: string, token: string) {
    const visit = parseMenuVisit(token);
    if (visit?.id !== id || !visit.variant || !(await hasIMenuPlusAccess(id))) return;
    await query(`INSERT INTO imenu_private.menu_order_conversions (visitor_id, order_id)
        SELECT v.id,$1 FROM imenu_private.menu_order_visitors v
        JOIN imenu_private.menu_order_settings s USING (restaurant_id,revision)
        WHERE v.restaurant_id=$2 AND v.id=$3 AND s.enabled AND v.viewed_at >= now()-interval '24 hours'
        ON CONFLICT DO NOTHING`, [orderId, id, visit.visitor]);
}
