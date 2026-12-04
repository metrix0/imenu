import { createHash } from "node:crypto";
import { runPostHogQuery } from "@/lib/analytics/posthogQuery";
import { query } from "@/lib/database/sql";
import { isProductionAlertRuntime } from "./health";

export const PLUS_CHECKOUT_RECOVERY_MESSAGE = `Oi! Tudo bem? 🧡 Aqui é a Júlia do iMenu!

Vi que você teve interesse no iMenu Plus, mas não concluiu a assinatura. Ficou alguma dúvida ou teve alguma dificuldade com o pagamento?

Estamos à disposição para tirar quaisquer dúvidas! 😉`;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
type CheckoutOpen = { restaurant_id: string; owner_id: string; last_open: number };
export type CheckoutRecoveryCandidate = CheckoutOpen & { owner_phone: string | null; store_phone: string | null };

export function checkoutRecoveryCampaignId(restaurantId: string, lastOpen: number): string {
    const hash = createHash("sha256").update("imenu:plus-checkout-recovery:" + restaurantId.toLowerCase() + ":" + lastOpen).digest("hex");
    return [hash.slice(0, 8), hash.slice(8, 12), hash.slice(12, 16), hash.slice(16, 20), hash.slice(20, 32)].join("-");
}

export function isCheckoutRecoveryReady(lastOpen: number, now = Date.now()): boolean {
    const age = now / 1000 - lastOpen;
    return Number.isFinite(lastOpen) && age >= 3600 && age <= 7 * 86400;
}

export function isCheckoutRecoveryEnabled(now = new Date()): boolean {
    if (!isProductionAlertRuntime()) return false;
    const hour = Number(new Intl.DateTimeFormat("en-US", { timeZone: "America/Sao_Paulo", hour: "numeric", hourCycle: "h23" }).format(now));
    return hour >= 8 && hour < 21;
}

// Checkout events are tied to the authenticated owner and restaurant. The DB,
// not analytics, is authoritative for current access and lifetime payments.
export async function getFreeCheckoutRestaurants(opens: CheckoutOpen[]): Promise<CheckoutRecoveryCandidate[]> {
    if (!opens.length) return [];
    const { rows } = await query<CheckoutRecoveryCandidate>(`
        SELECT r.id AS restaurant_id, r.user_id AS owner_id, e.last_open::double precision AS last_open,
               u.raw_user_meta_data->>'phone' AS owner_phone, r.store_whatsapp AS store_phone
        FROM jsonb_to_recordset($1::jsonb) AS e(restaurant_id uuid, owner_id uuid, last_open bigint)
        JOIN restaurants r ON r.id=e.restaurant_id AND r.user_id=e.owner_id
        JOIN auth.users u ON u.id=r.user_id
        WHERE NOT EXISTS (
            SELECT 1 FROM restaurant_addons a
            WHERE a.restaurant_id=r.id AND a.product_key='ia_plus'
              AND (a.status='active'
                OR (a.status IN ('canceled','past_due') AND a.current_period_ends_at>NOW())
                OR UPPER(COALESCE(a.payzu_payment_status,'')) IN ('PAID','COMPLETED','CONFIRMED','REFUNDED')
                OR UPPER(COALESCE(a.mercadopago_order_status,'')) IN ('APPROVED','REFUNDED')
                OR EXISTS (
                    SELECT 1 FROM restaurant_addon_payments p
                    WHERE p.addon_id=a.id AND p.amount_cents>0
                      AND (p.paid_at IS NOT NULL OR UPPER(p.status) IN
                        ('CONFIRMED','RECEIVED','RECEIVED_IN_CASH','PAID','COMPLETED','APPROVED','REFUNDED'))
                ))
        )
        ORDER BY e.last_open DESC, r.id
    `, [JSON.stringify(opens.map(({restaurant_id, owner_id, last_open}) => ({restaurant_id, owner_id, last_open})))]);
    return rows;
}

export async function getCheckoutRecoveryCandidates(): Promise<CheckoutRecoveryCandidate[]> {
    // Aggregate before applying the one-hour delay: reopening checkout resets
    // the clock. Include recent opens so a queued send can be deferred safely.
    const rows = await runPostHogQuery(`
        SELECT toString(properties.restaurant_id) AS restaurant_id,
               argMax(distinct_id, timestamp) AS owner_id,
               toUnixTimestamp(max(timestamp)) AS last_open
        FROM events
        WHERE event = 'imenu_plus_checkout_viewed'
          AND timestamp >= now() - INTERVAL 7 DAY AND timestamp <= now()
          AND properties.restaurant_id IS NOT NULL
        GROUP BY restaurant_id
        ORDER BY last_open DESC
        LIMIT 1000
    `);
    const opens = rows.flatMap(([restaurant, owner, timestamp]) => {
        const last_open = Number(timestamp);
        if (typeof restaurant !== "string" || typeof owner !== "string" ||
            !UUID.test(restaurant) || !UUID.test(owner) || !Number.isSafeInteger(last_open) || last_open <= 0) return [];
        return [{ restaurant_id: restaurant, owner_id: owner, last_open }];
    });
    return getFreeCheckoutRestaurants(opens);
}
