import { query, withTransaction } from "@/lib/database/sql";
import { CUSTOMER_SEGMENTS, purchaseHabits, type CustomerSegment, type PurchaseHabit, type HabitPurchase } from "./crmRules";

export const PURCHASE_SQL =
  "status NOT IN ('canceled','pending_online_payment')";
// Keep product identity and snapshot name from the purchase itself, not the current menu.
export const HABIT_PRODUCTS_SQL = `COALESCE((SELECT jsonb_agg(jsonb_build_object('id',oi.item_id,'name',oi.name)) FROM order_items oi WHERE oi.order_id=o.id AND oi.item_id IS NOT NULL),'[]'::jsonb)`;
const CUSTOMER_PROFILE_SQL = "(c.opted_out_at IS NULL OR c.name IS NOT NULL OR c.address IS NOT NULL)";
export type CustomerRow = {
  blocked?: boolean;
  phone: string;
  name: string | null;
  address: Record<string, string> | null;
  opted_out_at: string | null;
  order_count: number;
  spending_cents: number;
  average_ticket_cents: number;
  last_purchase: string | null;
  segment: CustomerSegment;
  habits: PurchaseHabit[];
  favorite_product: string | null;
};
export async function listCustomers(
  restaurantId: string,
  search = "",
  segment = "",
  page = 1,
  orders = "",
  sort = "last:desc",
) {
  const sortColumns: Record<string, string> = {
    name: "name",
    segment: "CASE segment WHEN 'Destaque' THEN 1 WHEN 'Frequente' THEN 2 WHEN 'Novo' THEN 3 WHEN 'Em risco' THEN 4 WHEN 'Inativo' THEN 5 ELSE 6 END",
    orders: "order_count",
    spent: "spending_cents",
    ticket: "average_ticket_cents",
    last: "last_purchase",
  };
  const [field, direction] = sort.split(":");
  const sortColumn = sortColumns[field] || sortColumns.last;
  const sortDirection = direction === "asc" ? "ASC" : "DESC";
  const result = await query<CustomerRow & { total: string }>(
    `
        WITH metrics AS (
            SELECT public.crm_phone(customer_phone) phone, count(*)::int order_count,
              sum(total_cents)::bigint spending_cents, round(avg(total_cents))::int average_ticket_cents,
              max(created_at) last_purchase
            FROM orders WHERE restaurant_id=$1 AND ${PURCHASE_SQL} GROUP BY 1
        ), customers_with_metrics AS (
            SELECT c.phone,c.name,c.address,c.opted_out_at,
              EXISTS (SELECT 1 FROM public.customer_order_blocks b WHERE b.restaurant_id=c.restaurant_id
                AND b.phone=c.phone AND (b.expires_at IS NULL OR b.expires_at>now())) AS blocked, coalesce(m.order_count,0) order_count, coalesce(m.spending_cents,0) spending_cents,
              coalesce(m.average_ticket_cents,0) average_ticket_cents, m.last_purchase,
              CASE WHEN m.last_purchase IS NULL OR m.last_purchase <= now()-interval '60 days' THEN 'Inativo'
                WHEN m.last_purchase <= now()-interval '30 days' THEN 'Em risco'
                WHEN m.order_count>=10 OR m.spending_cents>=100000 THEN 'Destaque'
                WHEN m.order_count>=3 THEN 'Frequente' ELSE 'Novo' END segment
            FROM customers c LEFT JOIN metrics m USING (phone)
            WHERE c.restaurant_id=$1 AND ${CUSTOMER_PROFILE_SQL}
        ) SELECT *,count(*) OVER() total FROM customers_with_metrics
        WHERE ($2='' OR name ILIKE '%'||$2||'%' OR phone LIKE '%'||$2||'%')
          AND ($3='' OR segment=$3)
          AND ($4='' OR ($4='none' AND order_count=0)
            OR ($4='few' AND order_count BETWEEN 1 AND 2)
            OR ($4='regular' AND order_count BETWEEN 3 AND 9)
            OR ($4='tenPlus' AND order_count>=10))
        ORDER BY ${sortColumn} ${sortDirection} NULLS LAST,phone LIMIT 25 OFFSET $5`,
    [
      restaurantId,
      search.slice(0, 100),
      CUSTOMER_SEGMENTS.includes(segment as CustomerSegment) ? segment : "",
      ["none", "few", "regular", "tenPlus"].includes(orders) ? orders : "",
      (page - 1) * 25,
    ],
  );
  const customers = result.rows.map(({ total, ...row }) => ({
    ...row,
    order_count: Number(row.order_count),
    spending_cents: Number(row.spending_cents),
  }));
  if (!customers.length) return { customers: [], total: 0 };

  // Enrich only the 25 customers on this page, reusing the same purchase
  // filters and favorite-product ranking as the customer detail view.
  const phones = customers.map((customer) => customer.phone);
  const [recentOrders, favorites] = await Promise.all([
    query<HabitPurchase & { phone: string }>(
      `SELECT public.crm_phone(o.customer_phone) AS phone, o.created_at::text AS created_at, ${HABIT_PRODUCTS_SQL} AS products
       FROM orders o
       WHERE o.restaurant_id=$1 AND o.${PURCHASE_SQL}
         AND o.created_at>now()-interval '90 days'
         AND public.crm_phone(o.customer_phone)=ANY($2::text[])`,
      [restaurantId, phones],
    ),
    query<{ phone: string; name: string | null }>(
      `SELECT DISTINCT ON (ranked.phone) ranked.phone, ranked.name
       FROM (
         SELECT public.crm_phone(o.customer_phone) AS phone, oi.item_id,
           MAX(oi.name) AS name, SUM(oi.quantity) AS quantity
         FROM order_items oi JOIN orders o ON o.id=oi.order_id
         WHERE o.restaurant_id=$1 AND o.${PURCHASE_SQL}
           AND public.crm_phone(o.customer_phone)=ANY($2::text[])
         GROUP BY public.crm_phone(o.customer_phone), oi.item_id
       ) ranked
       ORDER BY ranked.phone, ranked.quantity DESC, ranked.name ASC`,
      [restaurantId, phones],
    ),
  ]);
  const purchasesByPhone = new Map<string, HabitPurchase[]>();
  for (const order of recentOrders.rows) {
    const purchases = purchasesByPhone.get(order.phone) || [];
    purchases.push(order);
    purchasesByPhone.set(order.phone, purchases);
  }
  const favoritesByPhone = new Map(
    favorites.rows.map(({ phone, name }) => [phone, name]),
  );
  return {
    customers: customers.map((customer) => ({
      ...customer,
      habits: purchaseHabits(purchasesByPhone.get(customer.phone) || []),
      favorite_product: favoritesByPhone.get(customer.phone) || null,
    })),
    total: Number(result.rows[0]?.total || 0),
  };
}
export async function deleteCustomer(restaurantId: string, phone: string) {
  await withTransaction(async (client) => {
    const { rows: [customer] } = await client.query<{ opted_out_at: string | null }>(
      "SELECT opted_out_at FROM public.customers WHERE restaurant_id=$1 AND phone=$2 FOR UPDATE",
      [restaurantId, phone],
    );
    if (!customer) return;

    if (customer.opted_out_at) {
      // Keep the opt-out record used to suppress automatic offers.
      await client.query(
        "UPDATE public.customers SET name=NULL, address=NULL, marketing_consent=false, updated_at=now() WHERE restaurant_id=$1 AND phone=$2",
        [restaurantId, phone],
      );
    } else {
      await client.query(
        "DELETE FROM public.customers WHERE restaurant_id=$1 AND phone=$2",
        [restaurantId, phone],
      );
    }
  });
}

export async function customerDetails(restaurantId: string, phone: string, orderPage = 1) {
  const offset = (Math.max(1, orderPage) - 1) * 10;
  const [profile, orders, orderCount, favorites, habitOrders] = await Promise.all([
    query(
      `SELECT c.phone,c.name,c.address,c.opted_out_at FROM customers c WHERE c.restaurant_id=$1 AND c.phone=$2 AND ${CUSTOMER_PROFILE_SQL}`,
      [restaurantId, phone],
    ),
    query(
      `SELECT id,display_id,status,total_cents,created_at FROM orders WHERE restaurant_id=$1 AND public.crm_phone(customer_phone)=$2 ORDER BY created_at DESC,id DESC LIMIT 10 OFFSET $3`,
      [restaurantId, phone, offset],
    ),
    query<{ total: number; order_count: number; spending_cents: string | number; average_ticket_cents: number }>(
      `SELECT count(*)::int total, (count(*) FILTER (WHERE ${PURCHASE_SQL}))::int order_count,
       coalesce(sum(total_cents) FILTER (WHERE ${PURCHASE_SQL}),0)::bigint spending_cents,
       coalesce(round(avg(total_cents) FILTER (WHERE ${PURCHASE_SQL})),0)::int average_ticket_cents
       FROM orders WHERE restaurant_id=$1 AND public.crm_phone(customer_phone)=$2`,
      [restaurantId, phone],
    ),
    query(
      `SELECT oi.item_id, max(oi.name) name,sum(oi.quantity)::int quantity FROM order_items oi JOIN orders o ON o.id=oi.order_id WHERE o.restaurant_id=$1 AND public.crm_phone(o.customer_phone)=$2 AND o.${PURCHASE_SQL} GROUP BY oi.item_id ORDER BY quantity DESC, name ASC, oi.item_id`,
      [restaurantId, phone],
    ),
    query<HabitPurchase>(
      `SELECT o.created_at::text created_at, ${HABIT_PRODUCTS_SQL} AS products FROM orders o WHERE o.restaurant_id=$1 AND public.crm_phone(o.customer_phone)=$2 AND o.${PURCHASE_SQL} AND o.created_at>now()-interval '90 days' ORDER BY o.created_at DESC`,
      [restaurantId, phone],
    ),
  ]);
  return {
    customer: profile.rows[0] || null,
    orders: orders.rows,
    orderTotal: orderCount.rows[0]?.total || 0,
    metrics: {
      order_count: Number(orderCount.rows[0]?.order_count ?? 0),
      spending_cents: Number(orderCount.rows[0]?.spending_cents ?? 0),
      average_ticket_cents: Number(orderCount.rows[0]?.average_ticket_cents ?? 0),
    },
    favorites: favorites.rows,
    habits: purchaseHabits(habitOrders.rows),
  };
}
