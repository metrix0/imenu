"use client";

import { useCallback, useEffect, useState } from "react";

import { PanelIcon } from "@/components/ui/PanelIcon";
import Tooltip from "@/components/ui/Tooltip";
import { CHURN_BLAST_AUTOMATIONS, CHURN_BLASTS } from "@/lib/dev/abandonedBlast";
import { devJson } from "@/lib/dev/client";
import { formatRatio } from "@/lib/dev/dashboardFormat";
import type { DateRange } from "@/lib/utils/dateRange";
import BlastAutomation from "./BlastAutomation";
import { CrmList } from "./CrmSection";
import styles from "./dashboard.module.css";
import { Info as LucideInfo } from "lucide-react";

const cohorts = [
    { activity: "churned_plus", name: "Churned iMenu Plus", criteria: CHURN_BLAST_AUTOMATIONS.abandoned_plus.criteria, detail: "O período pago terminou nas datas selecionadas. A conta não tinha outro Plus com acesso vigente ao fim do período." },
    { activity: "churned_imenu", name: "Churned iMenu users", criteria: CHURN_BLAST_AUTOMATIONS.abandoned_imenu.criteria, detail: "Contas sem Plus ativo que chegaram a 14 dias sem pedidos concluídos fora de mesa nas datas selecionadas. Precisam ter concluído pedidos em pelo menos dois dias dos 30 dias anteriores ao abandono." },
    { activity: "single_day", name: "Um único dia de pedidos (14d)", criteria: "Cadastro completo · pedidos em apenas 1 dia nos últimos 14 dias" },
    { activity: "not_activated", name: "Não ativados", criteria: "Cadastro concluído no período · nenhum pedido", detail: "O cadastro foi concluído nas datas selecionadas e há mais de 24 horas. Nenhuma loja da conta registrou um pedido." },
];
const countFormat = new Intl.NumberFormat("pt-BR");

type RenewalSummary = {
    renewalOpportunities: number;
    renewedOpportunities: number;
    cardOpportunities: number;
    cardRenewed: number;
    pixOpportunities: number;
    pixRenewed: number;
};

function RenewalMetric({ title, opportunities, renewed }: { title: string; opportunities?: number; renewed?: number }) {
    return <div>
        <dt>{title}</dt>
        <dd className="tabular-nums">{opportunities && renewed !== undefined ? formatRatio((opportunities - renewed) / opportunities * 100) : "—"}</dd>
        <p>{opportunities !== undefined && renewed !== undefined ? `${countFormat.format(renewed)} de ${countFormat.format(opportunities)} renovações possíveis · histórico` : "Renovações possíveis · histórico"}</p>
    </div>;
}

export default function ChurnSection({ range }: { range: DateRange }) {
    const [renewal, setRenewal] = useState<RenewalSummary | null>(null);
    const [renewalError, setRenewalError] = useState("");
    useEffect(() => {
        const controller = new AbortController();
        void devJson<{ summary: RenewalSummary }>("/api/dev/revenue?summaryOnly=1", { signal: controller.signal })
            .then(data => { if (!controller.signal.aborted) setRenewal(data.summary); })
            .catch(error => { if (!controller.signal.aborted) setRenewalError(error.message); });
        return () => controller.abort();
    }, []);
    const [totals, setTotals] = useState<Record<string, number>>({});
    const updateTotal = useCallback((key: string, total: number) => {
        setTotals(current => current[key] === total ? current : { ...current, [key]: total });
    }, []);
    const periodKey = range.startDate + "|" + range.endDate;

    const renderMetrics = (items: typeof cohorts) => items.map(({ activity, name, criteria, detail }) => {
        const total = totals[activity === "single_day" ? activity : periodKey + "|" + activity];
        return <div key={activity}>
            <dt className="flex items-center gap-1">
                {name}
                {detail && (
                    <Tooltip text={detail} size="medium" showOnClick>
                        <button type="button" aria-label={`Informações sobre ${name}`} className="inline-flex h-6 w-6 items-center justify-center text-gray-400 hover:text-brand">
                            <PanelIcon icon={LucideInfo} className="h-3.5 w-3.5" />
                        </button>
                    </Tooltip>
                )}
            </dt>
            <dd>{total === undefined ? "—" : countFormat.format(total)}</dd>
            <p>{criteria}</p>
        </div>
    });
    const renderTable = ({ activity, name }: typeof cohorts[number]) => (
        <ChurnTable key={activity === "single_day" ? activity : periodKey + "|" + activity}
            activity={activity} title={name} range={activity === "single_day" ? undefined : range}
            onTotalChange={updateTotal} />
    );

    return (
        <div className="min-w-0 max-w-full space-y-6 overflow-x-clip">
            {renewalError && <p role="alert" className="text-sm panel-type-sm text-red-700">{renewalError}</p>}
            <dl className={styles.metricStrip} aria-label="Indicadores de churn Plus">
                {renderMetrics(cohorts.slice(0, 1))}
                <RenewalMetric title="Churn" opportunities={renewal?.renewalOpportunities} renewed={renewal?.renewedOpportunities} />
                <RenewalMetric title="Churn Cartão" opportunities={renewal?.cardOpportunities} renewed={renewal?.cardRenewed} />
                <RenewalMetric title="Churn Pix" opportunities={renewal?.pixOpportunities} renewed={renewal?.pixRenewed} />
            </dl>
            {cohorts.slice(0, 2).map(renderTable)}
            <dl className={styles.metricStrip} aria-label="Indicadores de churn iMenu">
                {renderMetrics(cohorts.slice(1))}
            </dl>
            {cohorts.slice(2).map(renderTable)}
            <BlastAutomation automations={CHURN_BLASTS} />
        </div>
    );
}

function ChurnTable({ activity, title, range, onTotalChange }: {
    activity: string;
    title: string;
    range?: DateRange;
    onTotalChange: (key: string, total: number) => void;
}) {
    const reportTotal = useCallback((key: string, total: number) => {
        onTotalChange(range ? range.startDate + "|" + range.endDate + "|" + key : key, total);
    }, [range, onTotalChange]);
    return <CrmList activity={activity} title={title} range={range} showBlast onTotalChange={reportTotal} />;
}
