import type { PoolClient } from "pg";
import { query } from "@/lib/database/sql";
import { hasQrTableAccess } from "@/lib/qr-table/types";
import { manualRenewalKindSql, PLUS_RENEWAL_NOTICE_HOURS, type RenewalNoticeKind } from "@/lib/addons/expiry";

export async function readIMenuPlusAccess(restaurantId: string, client?: Pick<PoolClient, "query">) {
    const sql = `SELECT status, current_period_ends_at,
        public.imenu_plus_effective_end(restaurant_addons) AS effective_period_ends_at,
        COALESCE(${manualRenewalKindSql}, CASE
            WHEN public.imenu_plus_effective_end(restaurant_addons) <= NOW()
             AND public.imenu_plus_effective_end(restaurant_addons) > NOW() - INTERVAL '${PLUS_RENEWAL_NOTICE_HOURS} hours'
             AND EXISTS (
                SELECT 1 FROM (
                    SELECT p.due_date, p.billing_type, p.status, p.paid_at, p.amount_cents
                    FROM public.restaurant_addon_payments p
                    WHERE p.addon_id = restaurant_addons.id
                      AND p.due_date = public.imenu_plus_card_due_date(restaurant_addons)
                    ORDER BY p.created_at DESC, p.id DESC
                    LIMIT 1
                ) renewal
                WHERE UPPER(renewal.billing_type) = 'CREDIT_CARD'
                  AND UPPER(renewal.status) IN ('OVERDUE', 'CREDIT_CARD_CAPTURE_REFUSED', 'PENDING')
                  AND renewal.paid_at IS NULL AND renewal.amount_cents > 0
                  AND NOT EXISTS (
                      SELECT 1 FROM public.restaurant_addon_payments paid
                      WHERE paid.addon_id = restaurant_addons.id AND paid.due_date = renewal.due_date
                        AND paid.paid_at IS NOT NULL
                        AND UPPER(paid.status) IN ('CONFIRMED', 'RECEIVED', 'RECEIVED_IN_CASH')
                  )
            ) THEN 'card_renewal'
        END) AS renewal_kind
        FROM public.restaurant_addons WHERE restaurant_id=$1 AND product_key='ia_plus'`;
    const result = client ? await client.query(sql, [restaurantId]) : await query(sql, [restaurantId]);
    const row = result.rows[0] || null;
    const end = row?.effective_period_ends_at ?? row?.current_period_ends_at;
    const active = hasQrTableAccess(row);
    const renewalKind: RenewalNoticeKind | null = row?.renewal_kind ?? null;
    return { active, periodEndsAt: end ? new Date(end).toISOString() : null, renewalKind };
}

export async function hasIMenuPlusAccess(restaurantId: string, client?: Pick<PoolClient, "query">): Promise<boolean> {
    return (await readIMenuPlusAccess(restaurantId, client)).active;
}
