import { query } from "@/lib/database/sql";
import { ACTIVE_PLUS_FOR_ACCOUNT } from "./plusChurn";

// Enable only after the owner approves the customer-facing copy.
export const ANALYSIS_OUTREACH_APPROVED = false;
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
          AND ($1::uuid IS NOT NULL OR NOT EXISTS (
              SELECT 1 FROM public.support_blast_campaigns c WHERE c.id=v.id
          ))
          AND NOT EXISTS (
              SELECT 1 FROM public.ia_vendas_runs newer
              WHERE newer.restaurant_id=v.restaurant_id AND newer.kind='analysis'
                AND newer.status='completed' AND newer.result->>'detached_at' IS NULL
                AND newer.result->'report'->>'status'='complete' AND newer.finished_at>v.finished_at
          )
        ORDER BY v.finished_at,v.id LIMIT 10
    `, [runId]);
    return rows;
}

export function buildAnalysisOutreachMessage(row: Pick<AnalysisOutreachCandidate, "restaurant_name" | "potential">) {
    const p = row.potential;
    const valid = p?.available === true && typeof p.min_cents === "number" && typeof p.max_cents === "number"
        && Number.isFinite(p.min_cents) && Number.isFinite(p.max_cents) && p.min_cents > 0
        && p.max_cents >= p.min_cents && (p.days === 7 || p.days === 28);
    const money = (cents: number) => new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" }).format(cents / 100);
    const potential = valid
        ? "Estimamos um potencial de faturamento adicional de *" + money(p.min_cents!) +
          (p.max_cents === p.min_cents ? "" : " a " + money(p.max_cents!)) +
          " em " + p.days + " dias*, com as melhorias sugeridas."
        : "A análise identifica pontos de melhoria para ajudar você a vender mais.";
    return ANALYSIS_OUTREACH_MESSAGE.replace("{{Nome Restaurante}}", () => row.restaurant_name || "seu restaurante")
        .replace("{{Potencial}}", () => potential);
}
