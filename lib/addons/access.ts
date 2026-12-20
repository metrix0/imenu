import type { PoolClient } from "pg";
import { query } from "@/lib/database/sql";
import { hasQrTableAccess } from "@/lib/qr-table/types";
import { manualRenewalEligibilitySql, type ManualRenewalKind } from "@/lib/addons/expiry";

export async function readIMenuPlusAccess(restaurantId: string, client?: Pick<PoolClient, "query">) {
    const sql = `SELECT status,current_period_ends_at,public.imenu_plus_effective_end(restaurant_addons) AS effective_period_ends_at,
        CASE WHEN ${manualRenewalEligibilitySql}
             THEN CASE WHEN payment_provider = 'asaas' THEN 'card' ELSE 'pix' END
        END AS renewal_kind
        FROM public.restaurant_addons WHERE restaurant_id=$1 AND product_key='ia_plus'`;
    const result = client ? await client.query(sql, [restaurantId]) : await query(sql, [restaurantId]);
    const row = result.rows[0] || null;
    const end = row?.effective_period_ends_at ?? row?.current_period_ends_at;
    const active = hasQrTableAccess(row);
    const renewalKind: ManualRenewalKind | null = active ? row?.renewal_kind ?? null : null;
    return { active, periodEndsAt: end ? new Date(end).toISOString() : null, renewalKind };
}

export async function hasIMenuPlusAccess(restaurantId: string, client?: Pick<PoolClient, "query">): Promise<boolean> {
    return (await readIMenuPlusAccess(restaurantId, client)).active;
}
