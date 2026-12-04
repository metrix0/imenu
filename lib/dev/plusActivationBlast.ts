import { IA_PLUS_BENEFITS, IA_PLUS_BONUSES } from "@/lib/addons/products";
import { query } from "@/lib/database/sql";
import { measuredFeatures, usageSql, type UsageRow } from "./plusUsage";

export const PLUS_ACTIVATION_MESSAGE = `Oi! Tudo bem? 😊

Você sabia que ainda tem recursos do iMenu Plus que pode aproveitar sem nenhum custo adicional?

{{Recursos}}

Não gostou de algo ou sentiu falta de alguma funcionalidade? Com seu atendimento exclusivo Plus, é só solicitar que resolvemos em até 1 dia útil! 🧡

Quer ajuda para ativar alguma dessas funções?`;

const excluded = new Set(["nfce", "exclusive_support", "menu_pdf"]);
const emojis: Record<string, string> = {
    marketing: "📢", assistant: "✨", sales: "📈", whatsapp_ai: "🤖",
    menu_media: "📸", automatic_upsell: "🛒", order_notifications: "💬", dark_menu: "🌙",
};

export function buildPlusActivationMessage(usage: Partial<Record<typeof measuredFeatures[number], number | null>>): string | null {
    const features = [...IA_PLUS_BENEFITS, ...IA_PLUS_BONUSES];
    const applicable = features.filter(feature => measuredFeatures.includes(feature.id as typeof measuredFeatures[number]) &&
        usage[feature.id as typeof measuredFeatures[number]] != null);
    const used = applicable.filter(feature => Number(usage[feature.id as typeof measuredFeatures[number]]) > 0);
    if (!applicable.length || used.length * 2 >= applicable.length) return null;
    const unused = applicable.filter(feature => !excluded.has(feature.id) &&
        Number(usage[feature.id as typeof measuredFeatures[number]]) === 0).slice(0, 2);
    if (unused.length !== 2) return null;
    return PLUS_ACTIVATION_MESSAGE.replace("{{Recursos}}", unused.map(feature =>
        `${emojis[feature.id] || "✅"} *${feature.title}*\n${feature.description}`).join("\n\n"));
}

export const PLUS_ACTIVATION_KEY_PREFIX = "support:plus-activation:";

type Candidate = { restaurant_id: string; account_id: string; owner_phone: string | null; campaign_id: string };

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
        COALESCE(NULLIF(regexp_replace(COALESCE(r.phone, ''), '[^0-9]', '', 'g'), ''),
                 NULLIF(regexp_replace(COALESCE(u.raw_user_meta_data->>'phone', ''), '[^0-9]', '', 'g'), '')) AS owner_phone,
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
            AND a.status IN ('active','canceled','past_due') AND a.current_period_ends_at > NOW()
      )
      AND NOT EXISTS (
          SELECT 1 FROM public.whatsapp_outbound_messages w
          WHERE w.dedupe_key = $3 || f.account_id::text
      )
)
SELECT restaurant_id, account_id, owner_phone, campaign_id
FROM eligible
WHERE CASE WHEN $2::uuid IS NOT NULL THEN campaign_id = $2::uuid
           ELSE NOT EXISTS (SELECT 1 FROM public.support_blast_campaigns c WHERE c.id = eligible.campaign_id) END
ORDER BY first_paid_at, account_id
`;

export async function getPlusActivationCandidates(day: string | null = null, campaignId: string | null = null) {
    const { rows: candidates } = await query<Candidate>(plusActivationCandidatesSql, [day, campaignId, PLUS_ACTIVATION_KEY_PREFIX]);
    if (!candidates.length) return [];
    const { rows: usages } = await query<UsageRow>(usageSql, [candidates.map(candidate => candidate.restaurant_id)]);
    const byId = new Map(usages.map(row => [row.id, row]));
    return candidates.flatMap(candidate => {
        const usage = byId.get(candidate.restaurant_id);
        const message = usage && buildPlusActivationMessage(usage);
        return message ? [{ ...candidate, message }] : [];
    });
}
