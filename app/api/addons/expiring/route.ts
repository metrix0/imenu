import { NextResponse } from "next/server";

import {
    RestaurantOwnerAuthError,
    requireRestaurantOwner,
} from "@/lib/auth/restaurantOwner";
import { query } from "@/lib/database/sql";
import { expiryUsageSql, getUsedPlusFeatures, type UsageRow } from "@/lib/dev/plusUsage";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type ExpiringAddonRow = {
    id: string;
    product_key: string;
    current_period_ends_at: string | Date;
    reminder_kind: "pix" | "card" | "card_renewal";
};

function productName(productKey: string): string {
    if (productKey === "ia_plus") return "iMenu Plus";
    const uppercaseWords = new Set(["qr", "ai", "api"]);
    return productKey
        .split("_")
        .filter(Boolean)
        .map((word) =>
            uppercaseWords.has(word.toLowerCase())
                ? word.toUpperCase()
                : word.charAt(0).toUpperCase() + word.slice(1).toLowerCase()
        )
        .join(" ");
}

export async function GET(request: Request) {
    try {
        const url = new URL(request.url);
        const restaurantId = url.searchParams.get("restaurantId")?.trim() || "";
        const seen = url.searchParams.get("seenExpiryDate");
        const seenExpiryDate = seen && /^\d{4}-\d{2}-\d{2}$/.test(seen) ? seen : null;

        if (!restaurantId) {
            return NextResponse.json(
                { error: "Restaurante não informado." },
                { status: 400 }
            );
        }

        await requireRestaurantOwner(request, restaurantId);

        const result = await query<ExpiringAddonRow>(
            `
            WITH eligible AS (
            SELECT
                id,
                product_key,
                current_period_ends_at,
                CASE WHEN payment_provider = 'asaas' THEN 'card' ELSE 'pix' END AS reminder_kind
            FROM public.restaurant_addons
            WHERE restaurant_id = $1
              AND product_key = 'ia_plus'
              AND current_period_ends_at IS NOT NULL
              AND (
                  (
                      (
                          payment_provider = 'mercadopago'
                          OR (
                              payment_provider = 'payzu'
                              AND UPPER(COALESCE(payzu_payment_method, '')) = 'PIX'
                              AND payzu_recurrence_id IS NULL
                          )
                      )
                      AND status IN ('active', 'canceled', 'past_due')
                  )
                  OR (
                      payment_provider = 'asaas'
                      AND status = 'canceled'
                      AND asaas_subscription_id IS NOT NULL
                      AND EXISTS (
                          SELECT 1
                          FROM public.restaurant_addon_payments payment
                          WHERE payment.addon_id = restaurant_addons.id
                            AND UPPER(COALESCE(payment.billing_type, '')) = 'CREDIT_CARD'
                            AND (
                                payment.paid_at IS NOT NULL
                                OR UPPER(COALESCE(payment.status, '')) IN
                                    ('CONFIRMED', 'RECEIVED', 'RECEIVED_IN_CASH')
                            )
                      )
                  )
              )
              AND (
                    current_period_ends_at AT TIME ZONE 'America/Sao_Paulo'
                  )::date <= (
                    NOW() AT TIME ZONE 'America/Sao_Paulo'
                  )::date

            UNION ALL
            -- Previously paid recurring cards: only after their effective access ends.
            SELECT a.id, a.product_key, public.imenu_plus_effective_end(a) AS current_period_ends_at,
                   'card_renewal' AS reminder_kind
            FROM public.restaurant_addons a
            JOIN public.restaurants r ON r.id = a.restaurant_id
            JOIN LATERAL (
                SELECT p.due_date, p.billing_type, p.status, p.paid_at, p.amount_cents
                FROM public.restaurant_addon_payments p
                WHERE p.addon_id = a.id AND p.due_date = public.imenu_plus_card_due_date(a)
                ORDER BY p.created_at DESC, p.id DESC
                LIMIT 1
            ) renewal ON TRUE
            WHERE a.restaurant_id = $1
              AND a.product_key = 'ia_plus'
              AND a.payment_provider = 'asaas'
              AND a.asaas_subscription_id IS NOT NULL
              AND a.status IN ('active', 'past_due')
              AND a.canceled_at IS NULL
              AND public.imenu_plus_effective_end(a) <= NOW()
              AND NOT public.imenu_plus_has_access(a)
              AND UPPER(renewal.billing_type) = 'CREDIT_CARD'
              AND UPPER(renewal.status) IN ('OVERDUE', 'CREDIT_CARD_CAPTURE_REFUSED', 'PENDING')
              AND renewal.paid_at IS NULL
              AND renewal.amount_cents > 0
              AND NOT EXISTS (
                  SELECT 1 FROM public.restaurant_addon_payments paid
                  WHERE paid.addon_id = a.id AND paid.due_date = renewal.due_date
                    AND paid.paid_at IS NOT NULL
                    AND UPPER(paid.status) IN ('CONFIRMED', 'RECEIVED', 'RECEIVED_IN_CASH')
              )
              AND NOT EXISTS (
                  SELECT 1 FROM public.restaurant_addons other
                  JOIN public.restaurants owned ON owned.id = other.restaurant_id
                  WHERE COALESCE(owned.user_id, owned.id) = COALESCE(r.user_id, r.id)
                    AND other.id <> a.id
                    AND public.imenu_plus_has_access(other)
              )
            )
            SELECT id, product_key, current_period_ends_at, reminder_kind
            FROM eligible
            WHERE ($2::text IS NULL OR TO_CHAR(current_period_ends_at AT TIME ZONE 'America/Sao_Paulo', 'YYYY-MM-DD') <> $2)
            ORDER BY current_period_ends_at ASC, product_key ASC
            `,
            [restaurantId, seenExpiryDate]
        );

        // Only compute adoption for a confirmed expiry, never for ordinary panel visits.
        // Usage is optional: a metrics failure must not suppress the renewal reminder.
        let usedFeatures: ReturnType<typeof getUsedPlusFeatures> = [];
        if (result.rows.length > 0) {
            try {
                const usage = await query<UsageRow>(expiryUsageSql, [
                    restaurantId,
                    result.rows.map(row => row.id),
                ]);
                usedFeatures = getUsedPlusFeatures(usage.rows[0]);
            } catch (error) {
                console.error("[ADDON_EXPIRY] Falha ao verificar uso:", error);
            }
        }

        return NextResponse.json(
            {
                usedFeatures,
                notices: result.rows.map((row) => ({
                    addonId: row.id,
                    productKey: row.product_key,
                    productName: productName(row.product_key),
                    expiresAt: new Date(row.current_period_ends_at).toISOString(),
                    reminderKind: row.reminder_kind,
                })),
            },
            { headers: { "Cache-Control": "private, no-store" } }
        );
    } catch (error) {
        console.error("[ADDON_EXPIRY] Falha ao verificar vencimentos:", error);

        if (error instanceof RestaurantOwnerAuthError) {
            return NextResponse.json(
                { error: error.message },
                { status: error.status }
            );
        }

        return NextResponse.json(
            { error: "Não foi possível verificar os vencimentos." },
            { status: 500 }
        );
    }
}
