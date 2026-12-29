export type ProductKey = "imenu" | "ia_plus" | "qr_code_mesa";
export type ProductPageViews = Record<ProductKey, number | null>;
export type ProductChurn = {
    churnedUsers: number;
    churnBase: number;
    churn: number | null;
};
export type ProductOverviewMetrics = ProductChurn & {
    pageViews: number | null;
    trafficSource: "pageviews" | "tab_opens" | "plus_exposures";
    buyers: number;
    conversion: number | null;
};
export type ProductOverview = Record<ProductKey, ProductOverviewMetrics>;
export type AddonProductMetricsRow = {
    product_key: string;
    buyers: number | string;
    churn_base: number | string;
    churned_users: number | string;
};

// Confirmed first purchases only; renewals and manual grants are not acquisitions.
// Churn is an owner losing all paid access, among owners paying at the period start.
export const ADDON_PRODUCT_METRICS_CTE = `
    WITH paid_addons AS (
        SELECT
            addon.product_key,
            COALESCE(restaurant.user_id::text, addon.restaurant_id::text) AS account_id,
            COALESCE(
                MIN(payment.paid_at),
                CASE
                    WHEN UPPER(addon.payzu_payment_status) IN ('PAID', 'COMPLETED', 'CONFIRMED')
                    THEN addon.activated_at
                END
            ) AS first_paid_at,
            CASE
                -- Plus follows the same paid validity and card grace period as access checks.
                WHEN addon.product_key = 'ia_plus' THEN public.imenu_plus_effective_end(addon)
                -- Legacy prepaid QR access can be marked canceled during its paid validity.
                WHEN addon.payment_provider = 'mercadopago' OR (
                    addon.payment_provider = 'payzu'
                    AND UPPER(addon.payzu_payment_method) = 'PIX'
                    AND NULLIF(addon.payzu_recurrence_id, '') IS NULL
                ) THEN addon.current_period_ends_at
                ELSE LEAST(addon.canceled_at, addon.current_period_ends_at)
            END AS lost_at
        FROM restaurant_addons AS addon
        INNER JOIN restaurants AS restaurant ON restaurant.id = addon.restaurant_id
        LEFT JOIN restaurant_addon_payments AS payment
            ON payment.addon_id = addon.id
           AND payment.paid_at IS NOT NULL
           AND payment.paid_at < $2::timestamptz
           AND payment.amount_cents > 0
           AND UPPER(payment.status) IN (
               'CONFIRMED', 'RECEIVED', 'RECEIVED_IN_CASH', 'PAID', 'COMPLETED', 'APPROVED'
           )
        WHERE addon.product_key IN ('ia_plus', 'qr_code_mesa')
        GROUP BY addon.id, restaurant.user_id
    ),
    paid_accounts AS (
        SELECT
            product_key,
            account_id,
            MIN(first_paid_at) AS first_paid_at,
            BOOL_OR(first_paid_at < $1::timestamptz
                AND (lost_at IS NULL OR lost_at >= $1::timestamptz)) AS paying_at_start,
            BOOL_OR(lost_at IS NULL OR lost_at >= $2::timestamptz) AS paying_at_end
        FROM paid_addons
        WHERE first_paid_at IS NOT NULL AND first_paid_at < $2::timestamptz
        GROUP BY product_key, account_id
    )
`;

export const ADDON_PRODUCT_METRICS_SQL = `${ADDON_PRODUCT_METRICS_CTE}
    SELECT
        product.product_key,
        COUNT(account.account_id) FILTER (
            WHERE account.first_paid_at >= $1::timestamptz
        )::int AS buyers,
        COUNT(account.account_id) FILTER (
            WHERE account.paying_at_start
        )::int AS churn_base,
        COUNT(account.account_id) FILTER (
            WHERE account.paying_at_start AND NOT account.paying_at_end
        )::int AS churned_users
    FROM (VALUES ('ia_plus'), ('qr_code_mesa')) AS product(product_key)
    LEFT JOIN paid_accounts AS account ON account.product_key = product.product_key
    GROUP BY product.product_key
`;

function ratio(part: number, total: number | null): number | null {
    return total === null || total <= 0 ? null : Number(((part / total) * 100).toFixed(1));
}

function buildChurn(churnedUsers: number, churnBase: number): ProductChurn {
    return { churnedUsers, churnBase, churn: ratio(churnedUsers, churnBase) };
}

export function buildAddonChurn(row?: AddonProductMetricsRow): ProductChurn {
    return buildChurn(Number(row?.churned_users) || 0, Number(row?.churn_base) || 0);
}

export function buildProductOverview(
    pageViews: ProductPageViews,
    activatedUsers: number,
    imenuChurn: { count: number; base: number },
    addons: AddonProductMetricsRow[],
    panelTabs?: { available: boolean; tabs: { tab: string; opens: number }[] }
): ProductOverview {
    const metric = (key: ProductKey, buyers: number, churn: ProductChurn): ProductOverviewMetrics => {
        const labels = key === "qr_code_mesa" ? ["Mesas"] : [];
        const opens = panelTabs?.available
            ? panelTabs.tabs.reduce((sum, tab) => sum + (labels.includes(tab.tab) ? tab.opens : 0), 0)
            : 0;
        // Mesas can fall back to tab opens. Plus uses only its explicit exposure events.
        const useTabOpens = key === "qr_code_mesa" && (pageViews[key] === null || pageViews[key] === 0) && opens > 0;
        const traffic = useTabOpens ? opens : pageViews[key];
        return {
            pageViews: traffic,
            trafficSource: key === "ia_plus" ? "plus_exposures" : useTabOpens ? "tab_opens" : "pageviews",
            buyers,
            conversion: ratio(buyers, traffic),
            ...churn,
        };
    };
    const addonMetric = (key: "ia_plus" | "qr_code_mesa") => {
        const row = addons.find((row) => row.product_key === key);
        return metric(key, Number(row?.buyers) || 0, buildAddonChurn(row));
    };
    return {
        imenu: metric("imenu", activatedUsers, buildChurn(imenuChurn.count, imenuChurn.base)),
        ia_plus: addonMetric("ia_plus"),
        qr_code_mesa: addonMetric("qr_code_mesa"),
    };
}
