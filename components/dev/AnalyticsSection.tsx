"use client";

import { useEffect, useState } from "react";
import { Chart as ChartJS, CategoryScale, LinearScale, PointElement, LineElement, Tooltip, Legend } from "chart.js";
import styles from "./dashboard.module.css";
import type {DateRange} from "@/lib/utils/dateRange";
import DevLoading from "./DevLoading";
import { MetricCard, MetricChart, ProductChurnCard, ProductOverviewSections } from "./DashboardPresentation";
import { devJson } from "@/lib/dev/client";
import { conversion, formatCurrencyFromCents, formatCount, formatAverage, formatRatio } from "@/lib/dev/dashboardFormat";
import { IA_PLUS_PRICE_LABEL } from "@/lib/addons/products";
import type { ProductChurn, ProductOverview } from "@/lib/analytics/productOverview";

ChartJS.register(CategoryScale, LinearScale, PointElement, LineElement, Tooltip, Legend);
type Point = { label: string; value: number };
type Analytics = {
    productOverview: ProductOverview;
    plusChurn30d: { current: ProductChurn; previous: ProductChurn };
    traffic: { landing: number | null; blog: number | null; previousLanding: number | null };
    previousProductOverview?: ProductOverview;
    previousCards?: Analytics["cards"];
    range: { startAt: string; endAt: string };
    cards: { activatedUsers: number; activeUsers: number; activeCustomerUsers: number; moneyHandledCents: number; onlineMoneyHandledCents: number };
    series: { activatedUsersPerDay: Point[]; activeUsers: Point[]; activeCustomerUsers: Point[]; moneyHandledCents: Point[]; onlineMoneyHandledCents: Point[] };
    acquisitions: { registrations: Point[]; subscriptions: Point[]; previous: {registrations:number;subscriptions:number} };
    cardChanges: Record<string,number|null>;
};

const percentageChange = (current: number, previous: number): number | null =>
    previous === 0 ? (current === 0 ? 0 : null) : (current - previous) / previous * 100;

const change = (current: number, previous: number | null | undefined, existing?: number | null) => {
    if (existing != null) return { change: existing };
    if (previous == null) return {};
    if (previous === 0) return current === 0 ? { change: 0 } : { change: 0, changeLabel: "Novo" };
    return { change: (current - previous) / previous * 100 };
};

function AnalyticsSummary({ data }: { data: Analytics }) {
    const { imenu, ia_plus: plus } = data.productOverview;
    const previous = data.previousProductOverview;
    const rate = conversion(plus.buyers, imenu.buyers);
    const previousRate = previous ? conversion(previous.ia_plus.buyers, previous.imenu.buyers) : null;
    const { landing, blog, previousLanding } = data.traffic;

    return <section aria-label="Resumo do período" className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <MetricCard inlineChange truncateTitle title="Tráfego iMenu"
            value={landing === null ? "—" : formatCount(landing)}
            description={`Visitantes únicos na LP · ${blog === null ? "—" : formatCount(blog)} no blog`}
            {...(landing === null ? {} : change(landing, previousLanding))}
            info="Visitantes únicos da página inicial e do blog no período, contados separadamente no PostHog." />
        <MetricCard inlineChange truncateTitle title="Conversão Ativo/Plus"
            value={rate === null ? "—" : formatRatio(rate)}
            description={`${formatCount(plus.buyers)} compras Plus · ${formatCount(imenu.buyers)} ativados`}
            {...(rate === null ? {} : change(rate, previousRate))}
            info="Primeiras compras confirmadas do iMenu Plus divididas pelas contas que registraram o primeiro pedido no mesmo período." />
        <MetricCard inlineChange truncateTitle title="Mensalidade"
            value={`${IA_PLUS_PRICE_LABEL}/m`} info="Mensalidade do iMenu Plus." />
        <ProductChurnCard title="Churn Plus" periodLabel="Últimos 30 dias"
            metric={data.plusChurn30d.current} previous={data.plusChurn30d.previous} paid comparisonInPoints />
    </section>;
}

export default function AnalyticsSection({range,onLoaded,plusExposureData}:{range:DateRange;onLoaded?:()=>void;plusExposureData?: import("./DashboardPresentation").PlusExposureBreakdown|null}) {
    const [data, setData] = useState<Analytics | null>(null);
    const [error, setError] = useState("");
    const [loading, setLoading] = useState(true);
    useEffect(() => {
        const controller = new AbortController(); setLoading(true);
        void devJson<Analytics>(`/api/dev/dashboard?startDate=${range.startDate}&endDate=${range.endDate}&compact=1`, { signal: controller.signal }).then(result => { setData(result); setError(""); }).catch(e => { if (!controller.signal.aborted) setError(e.message); }).finally(() => { if (!controller.signal.aborted) { setLoading(false); onLoaded?.(); } });
        return () => controller.abort();
    }, [range.startDate,range.endDate,onLoaded]);
    const days = data ? Math.max(1, Math.ceil((new Date(data.range.endAt).getTime() - new Date(data.range.startAt).getTime()) / 86400000)) : 1;
    return <>
        {error && <p role="alert" className="text-red-700">{error}</p>}
        {loading ? <DevLoading /> : data && <>
            <AnalyticsSummary data={data} />
            <section aria-label="Indicadores-chave" className="space-y-5">
                <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
                    <MetricCard inlineChange truncateTitle title="Usuários ativados / dia"
                        value={formatAverage(data.cards.activatedUsers / days)}
                        {...change(data.cards.activatedUsers, data.previousCards?.activatedUsers, data.cardChanges.activatedUsers)}
                        description={formatCount(data.cards.activatedUsers) + " usuários ativados no período"}
                        info="Contas que registraram o primeiro pedido no iMenu durante o período selecionado. A média divide esse total pelos dias do período." />
                    <MetricCard inlineChange truncateTitle title="Assinaturas iMenu Plus"
                        value={formatCount(data.productOverview.ia_plus.buyers)}
                        {...change(data.productOverview.ia_plus.buyers, data.acquisitions.previous.subscriptions)}
                        info="Contas com a primeira compra confirmada de iMenu Plus neste período. Renovações não entram." />
                    <MetricCard inlineChange truncateTitle title="Registros"
                        value={formatCount(data.acquisitions.registrations.reduce((sum, point) => sum + point.value, 0))}
                        {...change(data.acquisitions.registrations.reduce((sum, point) => sum + point.value, 0), data.acquisitions.previous.registrations)}
                        info="Novas contas cadastradas no iMenu durante o período selecionado." />
                    <MetricCard inlineChange truncateTitle title="Usuários ativos"
                        value={formatCount(data.cards.activeUsers)}
                        {...change(data.cards.activeUsers, data.previousCards?.activeUsers, data.cardChanges.activeUsers)}
                        info="Contas com pedidos concluídos em pelo menos 2 dias dos últimos 30 dias e em pelo menos 1 dia dos últimos 14 dias." />
                    <MetricCard inlineChange truncateTitle title="Usuários com clientes ativos"
                        value={formatCount(data.cards.activeCustomerUsers)}
                        {...change(data.cards.activeCustomerUsers, data.previousCards?.activeCustomerUsers, data.cardChanges.activeCustomerUsers)}
                        info="Contas com pelo menos 4 pedidos concluídos para 4 clientes distintos nos últimos 30 dias." />
                    <MetricCard inlineChange truncateTitle title="Dinheiro movimentado"
                        value={formatCurrencyFromCents(data.cards.moneyHandledCents)}
                        {...change(data.cards.moneyHandledCents, data.previousCards?.moneyHandledCents, data.cardChanges.moneyHandledCents)}
                        info="Soma dos pedidos movimentados no iMenu durante o período, excluindo cancelados e pagamentos online pendentes." />
                    <MetricCard inlineChange truncateTitle title="Dinheiro movimentado online"
                        value={formatCurrencyFromCents(data.cards.onlineMoneyHandledCents)}
                        {...change(data.cards.onlineMoneyHandledCents, data.previousCards?.onlineMoneyHandledCents, data.cardChanges.onlineMoneyHandledCents)}
                        info="Valor movimentado em pedidos pagos por Pix online no período selecionado." />
                </div>
            </section>
            <ProductOverviewSections metrics={data.productOverview} previousMetrics={data.previousProductOverview}
                productsOnly={["imenu", "ia_plus"]} plusExposureData={plusExposureData} compact />
            <div className={`${styles.section} ${styles.chartGrid} ${styles.analyticsCharts}`}>
                <MetricChart embedded value={formatAverage(data.cards.activatedUsers / days)} change={data.cardChanges.activatedUsers} title="Usuários ativados / dia" series={data.series.activatedUsersPerDay} color="#d93d00" decimal />
                <MetricChart embedded value={formatCount(data.productOverview.ia_plus.buyers)} change={percentageChange(data.productOverview.ia_plus.buyers, data.acquisitions.previous.subscriptions)} title="Assinaturas iMenu Plus" series={data.acquisitions.subscriptions} color="#d93d00" />
                <MetricChart embedded value={formatCount(data.acquisitions.registrations.reduce((sum, point) => sum + point.value, 0))} change={percentageChange(data.acquisitions.registrations.reduce((sum, point) => sum + point.value, 0), data.acquisitions.previous.registrations)} title="Registros" series={data.acquisitions.registrations} color="#2563eb" />
                <MetricChart embedded value={formatCount(data.cards.activeUsers)} change={data.cardChanges.activeUsers} title="Usuários ativos" series={data.series.activeUsers} color="#16a34a" />
                <MetricChart embedded value={formatCount(data.cards.activeCustomerUsers)} change={data.cardChanges.activeCustomerUsers} title="Usuários com clientes ativos" series={data.series.activeCustomerUsers} color="#9333ea" />
                <MetricChart embedded value={formatCurrencyFromCents(data.cards.moneyHandledCents)} change={data.cardChanges.moneyHandledCents} title="Dinheiro movimentado" series={data.series.moneyHandledCents} color="#1d1d1d" currency />
                <MetricChart embedded value={formatCurrencyFromCents(data.cards.onlineMoneyHandledCents)} change={data.cardChanges.onlineMoneyHandledCents} title="Dinheiro movimentado online" series={data.series.onlineMoneyHandledCents} color="#0891b2" currency />
            </div>
        </>}
    </>;
}
