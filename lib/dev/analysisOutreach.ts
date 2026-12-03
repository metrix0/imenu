import { query } from "@/lib/database/sql";
import { isProductionAlertRuntime, recordDevAlert } from "./health";
import { ACTIVE_PLUS_FOR_ACCOUNT } from "./plusChurn";

// Customer-facing copy approved; automatic outreach must not run in staging.
export const ANALYSIS_OUTREACH_APPROVED = true;
export const ANALYSIS_OUTREACH_MIN_CENTS = 30_000;
// Rollout boundary: exclude analyses initiated before 03/12/2026 00:00 in São Paulo.
export const ANALYSIS_OUTREACH_START_AT = "2026-12-03T03:00:00Z";
const LOW_POTENTIAL_ALERT_PREFIX = "analysis-outreach:low-potential:";

export function isAnalysisOutreachEnabled() {
    return ANALYSIS_OUTREACH_APPROVED && isProductionAlertRuntime();
}
export const ANALYSIS_OUTREACH_MESSAGE = `Olá! Aqui é a equipe do iMenu! 🧡

Preparamos uma análise personalizada para *{{Nome Restaurante}}*.

{{Potencial}}

Acesse a aba *Vendas IA* no painel para conferir as oportunidades. Com o iMenu Plus, você pode aplicar as melhorias sugeridas.

https://imenuapp.com.br/painel/vendas-ia`;

export type AnalysisOutreachCandidate = {
    run_id: string;
    restaurant_id: string;
    restaurant_name: string;
    owner_phone: string | null;
    store_phone: string | null;
    potential: { available?: boolean; min_cents?: number; max_cents?: number; days?: number } | null;
};

// A run becomes eligible only after the ChatGPT task has independently audited it.
export async function getAnalysisOutreachCandidates(runId: string | null = null) {
    const { rows } = await query<AnalysisOutreachCandidate>(`
        SELECT v.id AS run_id, r.id AS restaurant_id, r.name AS restaurant_name,
               u.raw_user_meta_data->>'phone' AS owner_phone, r.phone AS store_phone,
               v.result->'report'->'potential_estimate' AS potential
        FROM public.ia_vendas_runs v
        JOIN public.restaurants r ON r.id=v.restaurant_id
        LEFT JOIN auth.users u ON u.id=r.user_id
        WHERE v.kind='analysis' AND v.status='completed'
          AND v.created_at > $3::timestamptz
          AND v.finished_at > $3::timestamptz
          AND v.finished_at >= NOW()-INTERVAL '28 days'
          AND v.result->>'detached_at' IS NULL
          AND v.result->'report'->>'status'='complete'
          AND v.result->>'analysis_trigger'='non_plus_high_volume'
          AND v.result->'outreach_ready'='true'::jsonb
          AND NOT EXISTS (${ACTIVE_PLUS_FOR_ACCOUNT()} AND owned.id=r.id)
          AND (SELECT count(*) FROM (
              SELECT 1 FROM public.orders o
              WHERE o.restaurant_id=r.id AND o.status='done'
                AND o.created_at>=NOW()-INTERVAL '30 days' AND o.created_at<=NOW()
              LIMIT 101
          ) recent)>100
          AND ($1::uuid IS NULL OR v.id=$1)
          AND NOT EXISTS (
              SELECT 1 FROM public.whatsapp_outbound_messages sent
              WHERE sent.status='sent'
                AND sent.context->>'analysis_outreach_credit_run_id'=v.id::text
          )
          AND ($1::uuid IS NOT NULL OR NOT EXISTS (
              SELECT 1 FROM public.support_blast_campaigns c WHERE c.id=v.id
          ))
          AND ($1::uuid IS NOT NULL OR NOT EXISTS (
              SELECT 1 FROM public.dev_alerts a
              WHERE a.fingerprint=$2 || v.id::text AND a.phone_notified
          ))
          AND NOT EXISTS (
              SELECT 1 FROM public.ia_vendas_runs newer
              WHERE newer.restaurant_id=v.restaurant_id AND newer.kind='analysis'
                AND newer.status='completed' AND newer.result->>'detached_at' IS NULL
                AND newer.result->'report'->>'status'='complete' AND newer.finished_at>v.finished_at
          )
        ORDER BY v.finished_at,v.id LIMIT 10
    `, [runId, LOW_POTENTIAL_ALERT_PREFIX, ANALYSIS_OUTREACH_START_AT]);
    return rows;
}

function hasValidPotential(p: AnalysisOutreachCandidate["potential"]): p is { available: true; min_cents: number; max_cents: number; days: number } {
    return p?.available === true && typeof p.min_cents === "number" && typeof p.max_cents === "number"
        && Number.isFinite(p.min_cents) && Number.isFinite(p.max_cents) && p.min_cents > 0
        && p.max_cents >= p.min_cents && (p.days === 7 || p.days === 28);
}

export function meetsAnalysisOutreachMinimum(p: AnalysisOutreachCandidate["potential"]): boolean {
    return hasValidPotential(p) && p.max_cents >= ANALYSIS_OUTREACH_MIN_CENTS;
}

export async function alertAnalysisOutreachBlocked(row: AnalysisOutreachCandidate) {
    const p = row.potential;
    const detail = hasValidPotential(p)
        ? "Limite superior: " + new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" }).format(p.max_cents / 100) + " em " + p.days + " dias."
        : "Estimativa indisponível ou inválida.";
    await recordDevAlert({
        source: "ia-vendas",
        operation: "Blast de potencial de vendas",
        title: "Vendas IA · Blast não enviado",
        message: row.restaurant_name + "\n" + detail + "\nMínimo para envio (limite superior): R$ 300,00.\nAnálise: " + row.run_id,
        severity: "info",
        trigger: "notification",
        deliveryKey: LOW_POTENTIAL_ALERT_PREFIX + row.run_id,
    });
}

export function buildAnalysisOutreachMessage(row: Pick<AnalysisOutreachCandidate, "restaurant_name" | "potential">) {
    const p = row.potential;
    const valid = hasValidPotential(p);
    const money = (cents: number) => new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" }).format(cents / 100);
    const potential = valid
        ? "Estimamos um potencial de faturamento adicional de *" + money(p.min_cents!) +
          (p.max_cents === p.min_cents ? "" : " a " + money(p.max_cents!)) +
          " em " + p.days + " dias*, com as melhorias sugeridas."
        : "A análise identifica pontos de melhoria para ajudar você a vender mais.";
    return ANALYSIS_OUTREACH_MESSAGE.replace("{{Nome Restaurante}}", () => row.restaurant_name || "seu restaurante")
        .replace("{{Potencial}}", () => potential);
}

// Separate potential reminder; the existing high-volume analysis outreach remains unchanged.
export const SALES_POTENTIAL_BLAST_MIN_CENTS = 50_000;
export const SALES_POTENTIAL_BLAST_MESSAGE = `Olá! Aqui é a Júlia do iMenu! 🧡

Concluímos uma nova análise personalizada da {{Nome Restaurante}} e identificamos oportunidades com potencial de gerar até *{{Potencial máximo}} adicionais em faturamento nos próximos {{Dias}} dias*.

As melhorias já estão disponíveis na aba Vendas IA, prontas para sua aprovação!

Estamos à disposição para ajudar! 😊`;
export type SalesPotentialBlastCandidate = AnalysisOutreachCandidate & { campaign_id: string; first_contact: boolean };

export function meetsSalesPotentialBlastMinimum(p: AnalysisOutreachCandidate["potential"]): boolean {
    return hasValidPotential(p) && p.max_cents >= SALES_POTENTIAL_BLAST_MIN_CENTS;
}

export function buildSalesPotentialBlastMessage(row: Pick<AnalysisOutreachCandidate, "restaurant_name" | "potential">): string {
    const p = row.potential;
    if (!hasValidPotential(p) || !meetsSalesPotentialBlastMinimum(p)) throw new Error("Potencial abaixo do mínimo ou indisponível.");
    const upper = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL", minimumFractionDigits: p.max_cents % 100 ? 2 : 0, maximumFractionDigits: 2 }).format(p.max_cents / 100).replace(/\s/g, " ");
    return SALES_POTENTIAL_BLAST_MESSAGE.replace("{{Nome Restaurante}}", () => row.restaurant_name || "seu restaurante")
        .replace("{{Potencial máximo}}", () => upper).replace("{{Dias}}", () => String(p.days));
}

// First contact is immediate; subsequent reminders require 72 hours without
// viewing the report, measured since the later of completion and last reminder.
// Stable campaign IDs prevent duplicate attempts on cron retries.
export async function getSalesPotentialBlastCandidates(campaignId: string | null = null) {
    const { rows } = await query<SalesPotentialBlastCandidate>(`
WITH latest AS (
    SELECT DISTINCT ON (v.restaurant_id) v.id AS run_id, v.restaurant_id, v.finished_at, v.result
    FROM public.ia_vendas_runs v
    WHERE v.kind='analysis' AND v.status='completed'
      AND v.created_at > $4::timestamptz
      AND v.finished_at > $4::timestamptz AND v.finished_at <= NOW()
      AND v.result->>'detached_at' IS NULL AND v.result->'report'->>'status'='complete'
    ORDER BY v.restaurant_id, v.finished_at DESC, v.id DESC
), contacts AS (
    SELECT v.*, r.user_id AS owner_id, r.name AS restaurant_name,
           u.raw_user_meta_data->>'phone' AS owner_phone, r.phone AS store_phone,
           v.result->'report'->'potential_estimate' AS potential,
           COALESCE(
             CASE WHEN normalized.owner_digits ~ '^55[0-9]{10,11}$' THEN normalized.owner_digits
                  WHEN normalized.owner_digits ~ '^[0-9]{10,11}$' AND normalized.owner_digits NOT LIKE '55%' THEN '55'||normalized.owner_digits END,
             CASE WHEN normalized.store_digits ~ '^55[0-9]{10,11}$' THEN normalized.store_digits
                  WHEN normalized.store_digits ~ '^[0-9]{10,11}$' AND normalized.store_digits NOT LIKE '55%' THEN '55'||normalized.store_digits END
           ) AS phone
    FROM latest v JOIN public.restaurants r ON r.id=v.restaurant_id
    JOIN auth.users u ON u.id=r.user_id
    CROSS JOIN LATERAL (
      SELECT regexp_replace(regexp_replace(regexp_replace(COALESCE(u.raw_user_meta_data->>'phone',''),'[^0-9]','','g'),'^0055','55'),'^055([0-9]{10,11})$','55'||chr(92)||'1') AS owner_digits,
             regexp_replace(regexp_replace(regexp_replace(COALESCE(r.phone,''),'[^0-9]','','g'),'^0055','55'),'^055([0-9]{10,11})$','55'||chr(92)||'1') AS store_digits
    ) normalized
    WHERE EXISTS (${ACTIVE_PLUS_FOR_ACCOUNT()} AND owned.id=r.id)
      AND NULLIF(TRIM(u.email),'') IS NOT NULL
      AND LOWER(SPLIT_PART(TRIM(u.email),'@',2)) NOT IN ('johnvitor.com','imenuapp.com.br')
), qualified AS (
    SELECT * FROM contacts
    WHERE phone IS NOT NULL AND potential->'available'='true'::jsonb
      AND CASE WHEN jsonb_typeof(potential->'min_cents')='number' AND jsonb_typeof(potential->'max_cents')='number' THEN
          (potential->>'max_cents')::numeric >= $2::int
          AND (potential->>'min_cents')::numeric > 0
          AND (potential->>'max_cents')::numeric >= (potential->>'min_cents')::numeric
          ELSE false END
      AND potential->'days' IN ('7'::jsonb,'28'::jsonb)
), sent AS (
    SELECT c.id, c.message, recipient.phone, recipient.sent_at, owned.user_id AS owner_id
    FROM public.support_blast_campaigns c
    JOIN public.support_blast_recipients recipient ON recipient.campaign_id=c.id
    LEFT JOIN public.whatsapp_outbound_messages outbound
      ON outbound.dedupe_key LIKE 'support:bulk:%' AND split_part(outbound.dedupe_key,':',4)=c.id::text
      AND outbound.status='sent'
    LEFT JOIN public.restaurants owned ON owned.id=outbound.restaurant_id
    WHERE c.message=$1 AND recipient.status='sent' AND recipient.sent_at IS NOT NULL
), eligible AS (
    SELECT q.*, h.last_type,
       md5('imenu:sales-potential:'||q.owner_id::text||':'||q.run_id::text||':'||
           COALESCE(EXTRACT(EPOCH FROM h.last_type)::text,'first'))::uuid AS campaign_id
    FROM qualified q
    LEFT JOIN LATERAL (
        SELECT MAX(s.sent_at) AS last_type
        FROM sent s WHERE s.owner_id=q.owner_id OR s.phone=q.phone
    ) h ON TRUE
    WHERE (h.last_type IS NULL OR (
          GREATEST(q.finished_at, h.last_type) <= NOW()-INTERVAL '72 hours'
          AND NOT (CASE WHEN jsonb_typeof(q.result->'last_viewed_at_ms')='number'
              THEN (q.result->>'last_viewed_at_ms')::numeric > 0 ELSE false END)
      ))
), ranked AS (
    SELECT DISTINCT ON (owner_id) * FROM eligible
    ORDER BY owner_id, finished_at DESC, run_id DESC
)
SELECT run_id, restaurant_id, restaurant_name, owner_phone, store_phone, potential, campaign_id,
       (last_type IS NULL) AS first_contact
FROM ranked
WHERE ($3::uuid IS NULL OR campaign_id=$3)
  AND ($3::uuid IS NOT NULL OR NOT EXISTS(SELECT 1 FROM support_blast_campaigns c WHERE c.id=ranked.campaign_id))
ORDER BY first_contact DESC, finished_at DESC, run_id DESC
LIMIT 10
    `, [SALES_POTENTIAL_BLAST_MESSAGE, SALES_POTENTIAL_BLAST_MIN_CENTS, campaignId, ANALYSIS_OUTREACH_START_AT]);
    return rows;
}
