import { isIP } from "node:net";
import { query } from "@/lib/database/sql";
import { checkoutSignature, savedCheckoutProfile } from "./checkoutCustomer";

export async function listCustomerBlocks(id: string) {
  const { rows } = await query(
    `SELECT b.phone, c.name, b.created_at, b.expires_at, b.reason
     FROM public.customer_order_blocks b
     LEFT JOIN public.customers c USING (restaurant_id, phone)
     WHERE b.restaurant_id=$1 AND (b.expires_at IS NULL OR b.expires_at>now())
     ORDER BY b.created_at DESC`, [id],
  );
  return rows;
}

export async function blockCustomer(id: string, phone: string, days: number, reason: string) {
  const result = await query(
    `INSERT INTO public.customer_order_blocks AS b (restaurant_id, phone, reason, expires_at)
     VALUES ($1,$2,$3,now()+nullif($4::int,0)*interval '1 day')
     ON CONFLICT (restaurant_id,phone) DO UPDATE SET
       reason=excluded.reason, created_at=now(), expires_at=excluded.expires_at,
       ip_hash=NULL, ip_until=NULL
     WHERE b.expires_at <= now()`, [id, phone, reason || null, days],
  );
  return result.rowCount > 0;
}

export async function unblockCustomer(id: string, phone: string) {
  await query("DELETE FROM public.customer_order_blocks WHERE restaurant_id=$1 AND phone=$2", [id, phone]);
}

export async function orderBlocked(request: Request, id: string, phone: string) {
  const previousPhone = savedCheckoutProfile(request, id)?.phone ?? null;
  // Caddy supplies the last forwarded address. Scope the digest to this store.
  const ip = request.headers.get("x-forwarded-for")?.split(",").at(-1)?.trim();
  const hash = ip && isIP(ip) && process.env.CRON_SECRET
    ? checkoutSignature(`order-block:${id}:${ip}`) : null;

  // Only a blocked phone or signed profile starts a cooldown. IP-only matches
  // must never extend it for other people on a shared connection.
  const { rows } = await query(
    `WITH matched AS (
       SELECT phone, phone IN ($2,$3) AS direct
       FROM public.customer_order_blocks
       WHERE restaurant_id=$1 AND (expires_at IS NULL OR expires_at>now())
         AND (phone IN ($2,$3) OR (ip_hash=$4 AND ip_until>now()))
     ), cooldown AS (
       UPDATE public.customer_order_blocks b
       SET ip_hash=$4, ip_until=now()+interval '10 minutes'
       FROM matched m WHERE b.restaurant_id=$1 AND b.phone=m.phone AND m.direct
         AND $4 IS NOT NULL AND (b.ip_until IS NULL OR b.ip_until<=now())
     )
     SELECT true AS blocked FROM matched LIMIT 1`,
    [id, phone, previousPhone, hash],
  );
  return rows[0]?.blocked === true;
}
