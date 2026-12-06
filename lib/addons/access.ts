import type { PoolClient } from "pg";
import { query } from "@/lib/database/sql";
import { hasQrTableAccess } from "@/lib/qr-table/types";

export async function readIMenuPlusAccess(restaurantId: string, client?: Pick<PoolClient, "query">) {
    const sql = "SELECT status,current_period_ends_at,public.imenu_plus_effective_end(restaurant_addons) AS effective_period_ends_at FROM public.restaurant_addons WHERE restaurant_id=$1 AND product_key='ia_plus'";
    const result = client ? await client.query(sql, [restaurantId]) : await query(sql, [restaurantId]);
    const row = result.rows[0] || null;
    const end = row?.effective_period_ends_at ?? row?.current_period_ends_at;
    return { active: hasQrTableAccess(row), periodEndsAt: end ? new Date(end).toISOString() : null };
}

export async function hasIMenuPlusAccess(restaurantId: string, client?: Pick<PoolClient, "query">): Promise<boolean> {
    return (await readIMenuPlusAccess(restaurantId, client)).active;
}
