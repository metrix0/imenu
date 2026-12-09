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
const difference = (a: number | null, b: number | null) => a === null || b === null ? "—" : ((b - a) * 100).toLocaleString("pt-BR", { maximumFractionDigits: 2, signDisplay: "exceptZero" }) + " p.p.";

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
    const partialA = a ? conversionRate(a.visitors, a.registrations) : null;
    const partialB = b ? conversionRate(b.visitors, b.registrations) : null;
    const rateA = a ? conversionRate(a.matureVisitors, a.matureRegistrations) : null;
    const rateB = b ? conversionRate(b.matureVisitors, b.matureRegistrations) : null;
    return <DevPage title="A/B Testing">
        <section className={styles.section}>
            <header className={styles.sectionHeader}>
                <div><h2>Landing page — Título, botões e recursos de IA</h2><p>Divisão 50/50 · Cadastro confirmado em até {LANDING_EXPERIMENT.windowDays} dias</p></div>
                {data && data.environment !== "preview" && <Badge variant={data.enabled ? "success" : "neutral"}>{data.enabled ? "Ativo" : "Inativo"}</Badge>}
            </header>
            {error ? <p role="alert" className="p-5 text-sm text-red-700">{error}</p> : !data ? <DevLoading /> : <>
                <DataTable rows={data.rows} rowKey={row => row.variant} columns={[
                    { key: "variant", label: "Variante", render: row => <div className="min-w-[220px]"><strong>{row.variant === "A" ? "A · Controle" : "B · Alternativa"}</strong><p className="text-gray-500">{LANDING_EXPERIMENT.headlines[row.variant].join(" · ")}</p><p className="text-gray-500">{LANDING_EXPERIMENT.variants[row.variant]}</p>{row.variant === "B" && <p className="text-gray-500">Seção de recursos de IA</p>}</div> },
                    { key: "visitors", label: "Visitantes", render: row => <div>{formatCount(row.visitors)}<p className="text-gray-500">{percent(conversionRate(data.rows.reduce((sum, item) => sum + item.visitors, 0), row.visitors))} do total</p></div> },
                    { key: "registrations", label: "Cadastros", render: row => formatCount(row.registrations) },
                    { key: "partial", label: "Conversão parcial", render: row => <strong>{percent(conversionRate(row.visitors, row.registrations))}</strong> },
                    { key: "mature", label: "Visitantes com 7 dias completos", render: row => <div>{formatCount(row.matureVisitors)} / {formatCount(row.visitors)}<p className="text-gray-500">{formatCount(row.visitors - row.matureVisitors)} aguardando</p></div> },
                    { key: "converted", label: "Conversão (7 dias)", render: row => <div><strong>{percent(conversionRate(row.matureVisitors, row.matureRegistrations))}</strong><p className="text-gray-500">{formatCount(row.matureRegistrations)} cadastros</p></div> },
                ]} />
                <div className="space-y-2 p-5 text-sm text-gray-600">
                    <p>Diferença parcial B − A: <strong>{difference(partialA, partialB)}</strong></p>
                    <p>Diferença após 7 dias B − A: <strong>{rateA === null || rateB === null ? "Aguardando visitantes com 7 dias completos" : difference(rateA, rateB)}</strong></p>
                    <p>A conversão parcial inclui todos os visitantes. A conversão de 7 dias considera apenas quem já teve 7 dias para confirmar o cadastro.</p>
                </div>
            </>}
        </section>
    </DevPage>;
}
