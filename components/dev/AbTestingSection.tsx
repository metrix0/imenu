"use client";

import { useEffect, useState } from "react";
import DevPage from "./DevPage";
import DevLoading from "./DevLoading";
import DataTable from "@/components/ui/DataTable";
import Badge from "@/components/ui/Badge";
import { devJson } from "@/lib/dev/client";
import { formatCount } from "@/lib/dev/dashboardFormat";
import { LANDING_EXPERIMENT, conversionRate, type LandingExperimentResult } from "@/lib/analytics/landingExperiment";
import styles from "./dashboard.module.css";

type Results = { rows: LandingExperimentResult[]; environment: "production" | "preview"; enabled: boolean };
const percent = (rate: number | null) => rate === null ? "—" : (rate * 100).toLocaleString("pt-BR", { maximumFractionDigits: 2 }) + "%";

export default function AbTestingSection() {
    const [data, setData] = useState<Results | null>(null);
    const [error, setError] = useState("");
    useEffect(() => {
        const controller = new AbortController();
        void devJson<Results>("/api/dev/ab", { signal: controller.signal })
            .then(result => { if (!controller.signal.aborted) setData(result); })
            .catch(err => { if (!controller.signal.aborted) setError(err.message); });
        return () => controller.abort();
    }, []);
    const a = data?.rows.find(row => row.variant === "A");
    const b = data?.rows.find(row => row.variant === "B");
    const rateA = a ? conversionRate(a.matureVisitors, a.matureRegistrations) : null;
    const rateB = b ? conversionRate(b.matureVisitors, b.matureRegistrations) : null;
    return <DevPage title="A/B Testing">
        <section className={styles.section}>
            <header className={styles.sectionHeader}>
                <div><h2>Landing page — CTA principal</h2><p>Divisão 50/50 · Cadastro confirmado em até {LANDING_EXPERIMENT.windowDays} dias</p></div>
                {data && <Badge variant={data.enabled ? "success" : "neutral"}>{data.enabled ? (data.environment === "preview" ? "Preview" : "Ativo") : "Inativo"}</Badge>}
            </header>
            {error ? <p role="alert" className="p-5 text-sm text-red-700">{error}</p> : !data ? <DevLoading /> : <>
                <DataTable rows={data.rows} rowKey={row => row.variant} columns={[
                    { key: "variant", label: "Variante", render: row => <div><strong>{row.variant === "A" ? "A · Controle" : "B · Alternativa"}</strong><p className="text-gray-500">{LANDING_EXPERIMENT.variants[row.variant]}</p></div> },
                    { key: "visitors", label: "Visitantes", render: row => formatCount(row.visitors) },
                    { key: "registrations", label: "Cadastros", render: row => formatCount(row.registrations) },
                    { key: "mature", label: "Amostra completa", render: row => formatCount(row.matureVisitors) },
                    { key: "converted", label: "Conversão (7 dias)", render: row => percent(conversionRate(row.matureVisitors, row.matureRegistrations)) },
                ]} />
                <div className="space-y-2 p-5 text-sm text-gray-600">
                    <p>Diferença B − A: <strong>{rateA === null || rateB === null ? "Aguardando amostra completa" : ((rateB - rateA) * 100).toLocaleString("pt-BR", { maximumFractionDigits: 2, signDisplay: "exceptZero" }) + " p.p."}</strong></p>
                    <p>As taxas usam apenas visitantes com 7 dias completos de acompanhamento. Resultados são descritivos; não há vencedor automático.</p>
                    {data.environment === "preview" && <p>Dados de preview separados da produção.</p>}
                </div>
            </>}
        </section>
    </DevPage>;
}
