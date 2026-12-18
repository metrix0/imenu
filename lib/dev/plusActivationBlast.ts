import { IA_PLUS_BENEFITS, IA_PLUS_BONUSES } from "@/lib/addons/products";
import { query } from "@/lib/database/sql";
import { measuredFeatures, usageSql, type UsageRow } from "./plusUsage";

export const PLUS_ACTIVATION_MESSAGE = `Oi! Tudo bem? 😊

Você sabia que ainda tem recursos do iMenu Plus que pode aproveitar sem nenhum custo adicional?

{{Recursos}}

Não gostou de algo ou sentiu falta de alguma funcionalidade? Com seu atendimento exclusivo Plus, é só solicitar que resolvemos em até 1 dia útil! 🧡

Quer ajuda para ativar alguma dessas funções?`;

export const PLUS_NO_GMV_MESSAGE = `Oi! Tudo bem? Aqui é a Júlia do iMenu 😊

Vimos que vocês ainda estão sem pedidos pelo iMenu. Queríamos entender, podemos ajudar vocês de alguma forma? 🧡`;

export const PLUS_LOW_GMV_MESSAGE = `Oi! Tudo bem? Aqui é a Júlia do iMenu 😊

Vimos que vocês ainda estão com um volume baixo de pedidos pelo iMenu. Queríamos entender, podemos ajudar vocês de alguma forma? 🧡`;

const MIN_DAILY_GMV_CENTS = 7000;

const excluded = new Set(["nfce", "exclusive_support", "menu_pdf"]);
const emojis: Record<string, string> = {
    marketing: "📢", assistant: "✨", sales: "📈", whatsapp_ai: "🤖",
    menu_media: "📸", automatic_upsell: "🛒", order_notifications: "💬", dark_menu: "🌙",
};

type FeatureUsage = Partial<Record<typeof measuredFeatures[number], number | null>>;

export function getUnusedPlusFeatureBlocks(usage: FeatureUsage): string[] {
    return [...IA_PLUS_BENEFITS, ...IA_PLUS_BONUSES].filter(feature => !excluded.has(feature.id) &&
        measuredFeatures.includes(feature.id as typeof measuredFeatures[number]) &&
        usage[feature.id as typeof measuredFeatures[number]] != null &&
        Number(usage[feature.id as typeof measuredFeatures[number]]) === 0).slice(0, 2).map(feature =>
        `${emojis[feature.id] || "✅"} *${feature.title}*\n${feature.description}`);
}

export function buildPlusActivationMessage(usage: FeatureUsage): string | null {
    const features = [...IA_PLUS_BENEFITS, ...IA_PLUS_BONUSES];
    const applicable = features.filter(feature => measuredFeatures.includes(feature.id as typeof measuredFeatures[number]) &&
        usage[feature.id as typeof measuredFeatures[number]] != null);
    const used = applicable.filter(feature => Number(usage[feature.id as typeof measuredFeatures[number]]) > 0);
    if (!applicable.length || used.length * 2 >= applicable.length) return null;
    const unused = getUnusedPlusFeatureBlocks(usage);
    if (unused.length !== 2) return null;
    return PLUS_ACTIVATION_MESSAGE.replace("{{Recursos}}", unused.join("\n\n"));
}

export const PLUS_ACTIVATION_KEY_PREFIX = "support:plus-activation:";

export type SentPlusActivationBlast = {
    label: string;
    sentAt: string;
};

export async function getSentPlusActivationBlasts(restaurantIds: string[]) {
    if (!restaurantIds.length) return new Map<string, SentPlusActivationBlast>();
    // Outbound records identify the actual restaurant; campaign recipients preserve the personalized text.
    // Match the campaign using its creation day so a delayed dispatch still finds the original variant.
    const { rows } = await query<{ restaurant_id: string; message: string | null; sent_at: string }>(`
        SELECT DISTINCT ON (w.restaurant_id) w.restaurant_id::text,
            COALESCE(recipient.message, w.context->>'message') AS message,
            COALESCE(recipient.sent_at, w.sent_at, w.updated_at) AS sent_at
        FROM public.whatsapp_outbound_messages w
        LEFT JOIN LATERAL (
            SELECT r.message, r.sent_at
            FROM public.support_blast_campaigns c
            JOIN public.support_blast_recipients r ON r.campaign_id = c.id
            WHERE c.id = md5('imenu:plus-activation:' || split_part(w.dedupe_key, ':', 3) || ':' ||
                (c.created_at AT TIME ZONE 'America/Sao_Paulo')::date::text)::uuid
              AND c.created_at <= w.created_at
              AND r.status = 'sent'
            ORDER BY r.sent_at DESC NULLS LAST
            LIMIT 1
        ) recipient ON TRUE
        WHERE w.restaurant_id = ANY($1::uuid[])
          AND w.dedupe_key LIKE $2
          AND w.status = 'sent'
        ORDER BY w.restaurant_id, COALESCE(recipient.sent_at, w.sent_at, w.updated_at) DESC, w.dedupe_key
    `, [restaurantIds, PLUS_ACTIVATION_KEY_PREFIX + "%"]);

    return new Map(rows.map(row => {
        let label = "Ativação Plus";
        if (row.message === PLUS_NO_GMV_MESSAGE) label = "Sem GMV";
        else if (row.message === PLUS_LOW_GMV_MESSAGE) label = "GMV baixo";
        else if (row.message?.startsWith(PLUS_ACTIVATION_MESSAGE.split("{{Recursos}}")[0])) label = "Baixa adoção";
        return [row.restaurant_id, { label, sentAt: row.sent_at }];
    }));
}

type Candidate = { restaurant_id: string; account_id: string; owner_phone: string | null; store_phone: string | null; campaign_id: string;
    best_day_gmv: number | string; total_gmv: number | string };

function lowGmvMessage(candidate: Candidate): string | null {
    if (Number(candidate.best_day_gmv) >= MIN_DAILY_GMV_CENTS) return null;
    return Number(candidate.total_gmv) === 0 ? PLUS_NO_GMV_MESSAGE : PLUS_LOW_GMV_MESSAGE;
}

// Identify the first paid Plus month across every restaurant of the owner,
// not the latest addon activation (which can be reset by reactivation).
export const plusActivationCandidatesSql = `
WITH first_paid AS (
    SELECT COALESCE(r.user_id, r.id) AS account_id,
           MIN(a.restaurant_id::text)::uuid AS restaurant_id,
           MIN(p.paid_at) AS first_paid_at
    FROM public.restaurant_addon_payments p
    JOIN public.restaurant_addons a ON a.id = p.addon_id AND a.product_key = 'ia_plus'
    JOIN public.restaurants r ON r.id = a.restaurant_id
    WHERE p.paid_at IS NOT NULL AND p.amount_cents > 0
      AND UPPER(p.status) IN ('CONFIRMED','RECEIVED','RECEIVED_IN_CASH','PAID','COMPLETED','APPROVED')
    GROUP BY COALESCE(r.user_id, r.id)
    HAVING COUNT(DISTINCT p.id) = 1
), eligible AS (
    SELECT f.restaurant_id, f.account_id::text,
        u.raw_user_meta_data->>'phone' AS owner_phone, r.store_whatsapp AS store_phone,
        md5('imenu:plus-activation:' || f.account_id::text || ':' ||
            COALESCE($1::date, (NOW() AT TIME ZONE 'America/Sao_Paulo')::date)::text)::uuid AS campaign_id,
        f.first_paid_at
    FROM first_paid f
    JOIN public.restaurants r ON r.id = f.restaurant_id
    JOIN auth.users u ON u.id = r.user_id
    WHERE f.first_paid_at <= NOW() - INTERVAL '8 days'
      AND f.first_paid_at > NOW() - INTERVAL '30 days'
      AND NULLIF(TRIM(u.email), '') IS NOT NULL
      AND LOWER(SPLIT_PART(TRIM(u.email), '@', 2)) NOT IN ('johnvitor.com', 'imenuapp.com.br')
      AND EXISTS (
          SELECT 1 FROM public.restaurant_addons a
          WHERE a.restaurant_id = f.restaurant_id AND a.product_key = 'ia_plus'
            AND public.imenu_plus_has_access(a)
      )
      AND NOT EXISTS (
          SELECT 1 FROM public.whatsapp_outbound_messages w
          WHERE w.dedupe_key = $3 || f.account_id::text
      )
)
SELECT eligible.restaurant_id, eligible.account_id, eligible.owner_phone, eligible.store_phone, eligible.campaign_id,
    COALESCE(gmv.best_day_gmv, 0) AS best_day_gmv,
    COALESCE(gmv.total_gmv, 0) AS total_gmv
FROM eligible
LEFT JOIN LATERAL (
    SELECT MAX(daily.gmv) AS best_day_gmv, SUM(daily.gmv) AS total_gmv
    FROM (
        SELECT SUM(o.total_cents) AS gmv
        FROM public.orders o
        WHERE o.restaurant_id = eligible.restaurant_id
          AND o.created_at >= NOW() - INTERVAL '30 days' AND o.created_at < NOW()
          AND o.status IS DISTINCT FROM 'canceled' AND o.status IS DISTINCT FROM 'pending_online_payment'
        GROUP BY (o.created_at AT TIME ZONE 'America/Sao_Paulo')::date
    ) daily
) gmv ON TRUE
WHERE CASE WHEN $2::uuid IS NOT NULL THEN eligible.campaign_id = $2::uuid
           ELSE NOT EXISTS (SELECT 1 FROM public.support_blast_campaigns c WHERE c.id = eligible.campaign_id) END
ORDER BY eligible.first_paid_at, eligible.account_id
`;

export async function getPlusActivationCandidates(day: string | null = null, campaignId: string | null = null) {
    const { rows: candidates } = await query<Candidate>(plusActivationCandidatesSql, [day, campaignId, PLUS_ACTIVATION_KEY_PREFIX]);
    if (!candidates.length) return [];
    const adoptionIds = candidates.filter(candidate => !lowGmvMessage(candidate)).map(candidate => candidate.restaurant_id);
    const usages = adoptionIds.length ? (await query<UsageRow>(usageSql, [adoptionIds])).rows : [];
    const byId = new Map(usages.map(row => [row.id, row]));
    return candidates.flatMap(candidate => {
        const usage = byId.get(candidate.restaurant_id);
        const message = lowGmvMessage(candidate) ?? (usage && buildPlusActivationMessage(usage));
        return message ? [{ ...candidate, message }] : [];
    });
}
