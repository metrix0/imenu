import type { PoolClient } from "pg";
import { query } from "@/lib/database/sql";
import { hasQrTableAccess } from "@/lib/qr-table/types";

export async function readIMenuPlusAccess(restaurantId: string, client?: Pick<PoolClient, "query">) {
    const sql = "SELECT status,current_period_ends_at FROM public.restaurant_addons WHERE restaurant_id=$1 AND product_key='ia_plus'";
    const result = client ? await client.query(sql, [restaurantId]) : await query(sql, [restaurantId]);
    const row = result.rows[0] || null;
    return { active: hasQrTableAccess(row), periodEndsAt: row?.current_period_ends_at ? new Date(row.current_period_ends_at).toISOString() : null };
}

export async function hasIMenuPlusAccess(restaurantId: string, client?: Pick<PoolClient, "query">): Promise<boolean> {
    return (await readIMenuPlusAccess(restaurantId, client)).active;
}
