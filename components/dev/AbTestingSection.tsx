"use client";

import { useEffect, useState } from "react";
import DevPage from "./DevPage";
import DevLoading from "./DevLoading";
import DataTable from "@/components/ui/DataTable";
import Badge from "@/components/ui/Badge";
import { devJson } from "@/lib/dev/client";
import { formatCount, formatDateTime } from "@/lib/dev/dashboardFormat";
import { LANDING_EXPERIMENT, conversionRate, type LandingExperimentResult } from "@/lib/analytics/landingExperiment";
import type { ArchivedAbTest } from "@/lib/dev/abTestHistory";
import styles from "./dashboard.module.css";

type LiveResults = { rows: LandingExperimentResult[]; environment: "production" | "preview"; enabled: boolean };
type LiveExperiment = Pick<ArchivedAbTest, "title" | "rows" | "windowDays"> & Pick<LiveResults, "environment" | "enabled">;
type Results = { experiments: ArchivedAbTest[] };
const percent = (rate: number | null) => rate === null ? "—" : (rate * 100).toLocaleString("pt-BR", { maximumFractionDigits: 2 }) + "%";
const difference = (a: number | null, b: number | null) => a === null || b === null ? "—" : ((b - a) * 100).toLocaleString("pt-BR", { maximumFractionDigits: 2, signDisplay: "exceptZero" }) + " p.p.";
const relativeLift = (a: number | null, b: number | null) => a === null || a === 0 || b === null ? "—" : ((b / a - 1) * 100).toLocaleString("pt-BR", { maximumFractionDigits: 1, signDisplay: "exceptZero" }) + "%";

export function ArchivedExperiment({ experiment }: { experiment: ArchivedAbTest }) {
    return <ExperimentResults experiment={experiment} />;
}

function ExperimentResults({ experiment }: { experiment: ArchivedAbTest | LiveExperiment }) {
    const archive = "snapshotAt" in experiment ? experiment : null;
    const a = experiment.rows.find(row => row.variant === "A");
    const b = experiment.rows.find(row => row.variant === "B");
    const partialA = a ? conversionRate(a.visitors, a.registrations) : null;
    const partialB = b ? conversionRate(b.visitors, b.registrations) : null;
    const rateA = a ? conversionRate(a.matureVisitors, a.matureRegistrations) : null;
    const rateB = b ? conversionRate(b.matureVisitors, b.matureRegistrations) : null;
    const totalVisitors = experiment.rows.reduce((sum, row) => sum + row.visitors, 0);

    return <section className={styles.section}>
        <header className={styles.sectionHeader}>
            <div>
                <h2>{experiment.title}</h2>
                <p>{"environment" in experiment && experiment.environment === "preview" ? "Preview" : "Produção"} · Divisão 50/50 · Cadastro em até {experiment.windowDays} dias</p>
                {archive && <p>Resultado registrado em {formatDateTime(archive.snapshotAt)}</p>}
            </div>
            <Badge variant="neutral">{"enabled" in experiment ? (experiment.enabled ? "Em andamento" : "Inativo") : "Encerrado · " + experiment.winner + " adotada"}</Badge>
        </header>
        <DataTable rows={experiment.rows} rowKey={row => row.variant} columns={[
            { key: "variant", label: "Variante", render: row => <div className="min-w-[220px]"><strong>{row.variant} · {row.label}</strong>{row.details.map(detail => <p key={detail} className="text-gray-500">{detail}</p>)}</div> },
            { key: "visitors", label: "Visitantes", render: row => <div>{formatCount(row.visitors)}<p className="text-gray-500">{percent(conversionRate(totalVisitors, row.visitors))} do total</p></div> },
            { key: "registrations", label: "Cadastros", render: row => formatCount(row.registrations) },
            { key: "partial", label: "Conversão parcial", render: row => <strong>{percent(conversionRate(row.visitors, row.registrations))}</strong> },
            { key: "mature", label: `Visitantes com ${experiment.windowDays} dias completos`, render: row => <div>{formatCount(row.matureVisitors)} / {formatCount(row.visitors)}<p className="text-gray-500">{formatCount(row.visitors - row.matureVisitors)} {archive ? "pendentes no registro" : "aguardando"}</p></div> },
            { key: "converted", label: `Conversão (${experiment.windowDays} dias)`, render: row => <div><strong>{percent(conversionRate(row.matureVisitors, row.matureRegistrations))}</strong><p className="text-gray-500">{formatCount(row.matureRegistrations)} cadastros</p></div> },
        ]} />
        <div className="space-y-2 p-5 text-sm text-gray-600">
            <p>Diferença parcial B − A: <strong>{difference(partialA, partialB)} ({relativeLift(partialA, partialB)} relativo)</strong></p>
            <p>Diferença após {experiment.windowDays} dias B − A: <strong>{difference(rateA, rateB)} ({relativeLift(rateA, rateB)} relativo)</strong></p>
            {archive && <>
                <p>Probabilidade de {archive.winner} ser superior (bayesiana): <strong>{percent(archive.probabilityWinner.partial)}</strong> na amostra parcial · <strong>{percent(archive.probabilityWinner.mature)}</strong> nos visitantes com janela completa.</p>
                <p>{archive.decisionNote}</p>
            </>}
            <p>A conversão parcial inclui todos os visitantes. A conversão de {experiment.windowDays} dias considera apenas quem já teve {experiment.windowDays} dias para confirmar o cadastro.</p>
        </div>
    </section>;
}

function RevampResults() {
    const [data, setData] = useState<LiveResults | null>(null);
    const [error, setError] = useState("");
    useEffect(() => {
        const controller = new AbortController();
        void devJson<LiveResults>("/api/dev/ab?experiment=revamp", { signal: controller.signal })
            .then(result => { if (!controller.signal.aborted) setData(result); })
            .catch(err => { if (!controller.signal.aborted) setError(err.message); });
        return () => controller.abort();
    }, []);
    if (error) return <p role="alert" className="p-5 text-sm text-red-700">{error}</p>;
    if (!data) return <DevLoading />;
    return <ExperimentResults experiment={{
        title: "Landing page — Nova página inicial",
        windowDays: LANDING_EXPERIMENT.windowDays,
        environment: data.environment, enabled: data.enabled,
        rows: data.rows.map(row => ({
            ...row, label: row.variant === "A" ? "Página atual" : "Nova página",
            details: [row.variant === "A" ? "Vencedora do primeiro teste" : "Novo layout e demonstrações interativas"],
        })),
    }} />;
}

export default function AbTestingSection() {
    const [data, setData] = useState<Results | null>(null);
    const [error, setError] = useState("");
    useEffect(() => {
        const controller = new AbortController();
        void devJson<Results>("/api/dev/ab?view=history", { signal: controller.signal })
            .then(result => { if (!controller.signal.aborted) setData(result); })
            .catch(err => { if (!controller.signal.aborted) setError(err.message); });
        return () => controller.abort();
    }, []);
    return <DevPage title="A/B Testing">
        <RevampResults />
        {error ? <p role="alert" className="p-5 text-sm text-red-700">{error}</p> : !data ? <DevLoading /> : data.experiments.map(experiment => <ArchivedExperiment key={experiment.id} experiment={experiment} />)}
    </DevPage>;
}
