"use client";

import { CollapsibleChevron, CollapsibleContent, useCollapsible } from "@/components/ui/CollapsibleSection";

import styles from "./dashboard.module.css";
import DataTable from "@/components/ui/DataTable";
import Button from "@/components/ui/Button";
import { formatRangeDate, type DateRange } from "@/lib/utils/dateRange";
import { CHART_CATEGORY_AXIS, CHART_VALUE_AXIS, STANDARD_CHART_TOOLTIP, createBrandAreaGradient } from "@/components/restaurant-owner/exibicoes/chartStyles";
import { Chart as ChartJS, Filler } from "chart.js";
import { Line } from "react-chartjs-2";
import type { ReactNode } from "react";
import type { ProductChurn, ProductOverview } from "@/lib/analytics/productOverview";
import { formatAverage, formatCount, formatCurrency, formatRatio, conversion } from "@/lib/dev/dashboardFormat";
import InfoTooltip from "@/components/ui/Tooltip";
import { PanelIcon } from "@/components/ui/PanelIcon";

import { Info as LucideInfo } from "lucide-react";

type SeriesPoint = { label: string; value: number };
ChartJS.register(Filler);

export function lineOptions(
    currency = false,
    percentage = false,
    decimal = false,
    showLegend = false,
    labelTooltip = false
) {
    return {
        responsive: true,
        maintainAspectRatio: false,
        animation: false as const,
        interaction: { mode: "index" as const, intersect: false },
        plugins: {
            legend: { display: showLegend },
            tooltip: { ...STANDARD_CHART_TOOLTIP,
                callbacks: {
                    label: (context: any) => {
                        const value = Number(context.parsed.y) || 0;
                        if (percentage) return formatRatio(value);
                        if (decimal) return formatAverage(value);
                        const formatted = currency ? formatCurrency(value) : formatCount(value);
                        return labelTooltip ? `${context.dataset.label}: ${formatted}` : formatted;
                    },
                },
            },
        },
        scales: {
            x: {
                ...CHART_CATEGORY_AXIS,
                ticks: { ...CHART_CATEGORY_AXIS.ticks, maxTicksLimit: 4 },
            },
            y: {
                ...CHART_VALUE_AXIS,
                ...(percentage ? { max: 100 } : {}),
                ticks: {
                    ...CHART_VALUE_AXIS.ticks,
                    maxTicksLimit: 4,
                    precision: percentage || decimal ? 1 : 0,
                    callback: (value: string | number) => {
                        const numericValue = Number(value) || 0;
                        if (percentage) return formatRatio(numericValue);
                        if (decimal) return formatAverage(numericValue);
                        return currency
                            ? formatCurrency(numericValue)
                            : formatCount(numericValue);
                    },
                },
            },
        },
    };
}

export function SectionHeading({
    title,
    description,
}: {
    title: string;
    description?: string;
}) {
    return (
        <div className="mb-4">
            <h2 className="text-xl panel-type-xl font-bold panel-weight-medium text-gray-900 panel-text-primary">{title}</h2>
            {description && <p className="mt-1 text-sm panel-type-sm text-gray-500 panel-text-secondary">{description}</p>}
        </div>
    );
}

export const FUNNEL_MATURATION_DAYS = 7;

export function FunnelMaturationHeader({ title, active, range, onToggle }: {
    title: string;
    active: boolean;
    range: DateRange;
    onToggle: () => void;
}) {
    return <div className="mb-4 flex min-w-0 flex-wrap items-center gap-x-3 gap-y-2">
        <h2 className="text-base panel-type-base font-semibold panel-weight-medium text-gray-900 panel-text-primary">{title}</h2>
        <Button type="button" variant="secondary"
            aria-pressed={active} onClick={onToggle}
            title="Analisa o mesmo intervalo 7 dias antes, mantendo sua duração."
            className={`!min-h-8 !px-3 !py-1.5 text-xs panel-type-xs ${active ? "!bg-[#f1f3f5] !border-[#d1d5db] font-semibold panel-weight-medium" : ""}`}>Maturação</Button>
        {active && <span className="text-xs panel-type-xs text-gray-500 panel-text-secondary">
            Período: {formatRangeDate(range.startDate)} – {formatRangeDate(range.endDate)} (7 dias antes)
        </span>}
    </div>;
}

export function QrTableFunnelCard({
    title,
    description,
    steps,
}: {
    title: string;
    description?: string;
    steps: Array<{
        label: string;
        value: number | null;
        info?: string;
        conversionBase?: number | null;
        conversionLabel?: string;
    }>;
}) {
    return (
        <article className="rounded-2xl panel-radius-card border panel-control-border border-gray-200 panel-border-standard bg-white p-5 shadow-sm panel-surface-shadow sm:p-6">
            <h3 className="font-semibold panel-weight-medium text-gray-900 panel-text-primary">{title}</h3>
            {description && <p className="mt-1 text-xs panel-type-xs leading-5 text-gray-500 panel-text-secondary">{description}</p>}
            <div className="mt-4 grid gap-3">
                {steps.map((step, index) => {
                    const previous =
                        step.conversionBase !== undefined
                            ? step.conversionBase
                            : index > 0
                              ? steps[index - 1].value
                              : null;
                    const stepConversion = index > 0
                        ? conversion(step.value, previous)
                        : null;
                    const conversionText = step.conversionLabel || "do passo anterior";

                    return (
                        <div
                            key={step.label}
                            className="flex items-center justify-between gap-4 rounded-xl panel-radius-card border panel-control-border border-gray-100 panel-border-standard bg-gray-50 panel-bg-canvas px-4 py-3"
                        >
                            <div>
                                <div className="flex items-center gap-2">
                                    <p className="text-sm panel-type-sm font-medium text-gray-700">{step.label}</p>
                                    {step.info && <InfoTooltip text={step.info} showOnClick>
                                        <button type="button" aria-label={"Sobre " + step.label} className="text-gray-400 hover:text-gray-600">
                                            <PanelIcon icon={LucideInfo} className="text-xs panel-type-xs" />
                                        </button>
                                    </InfoTooltip>}
                                </div>
                                {index > 0 && (
                                    <p className="mt-0.5 text-xs panel-type-xs text-gray-500 panel-text-secondary">
                                        {stepConversion === null
                                            ? "Conversão indisponível"
                                            : `${formatRatio(stepConversion)} ${conversionText}`}
                                    </p>
                                )}
                            </div>
                            <span className="text-2xl panel-type-2xl font-bold panel-weight-medium tabular-nums text-gray-950">
                                {step.value === null ? "—" : formatCount(step.value)}
                            </span>
                        </div>
                    );
                })}
            </div>
        </article>
    );
}

export function qrTableSourceLabel(source: string | null): string {
    if (source === "onboarding") return "Onboarding";
    if (source === "mesas") return "Mesas";
    if (source === "settings") return "Configurações";
    return "—";
}

export function qrTableStatusLabel(status: string): string {
    if (status === "active") return "Ativo";
    if (status === "canceled") return "Cancelado (com acesso)";
    if (status === "past_due") return "Pendente (com acesso)";
    return status;
}

const difference = (current: number | null | undefined, previous: number | null | undefined, rate = false) => {
    if (current == null || previous == null) return {};
    if (previous === 0) return current === 0
        ? { change: 0 }
        : { change: current, changeLabel: rate ? `+${formatRatio(current)} pp` : `+${formatCount(current)}` };
    return { change: (current - previous) / previous * 100 };
};

export function ProductChurnCard({ metric, previous, paid = false, title = "Churn", periodLabel, comparisonInPoints = false }: {
    metric: ProductChurn;
    previous?: ProductChurn;
    paid?: boolean;
    title?: string;
    periodLabel?: string;
    comparisonInPoints?: boolean;
}) {
    const lost = formatCount(metric.churnedUsers);
    const retained = formatCount(metric.churnBase - metric.churnedUsers);
    const counts = paid
        ? periodLabel
            ? `${periodLabel} · ${lost} de ${formatCount(metric.churnBase)} pagantes`
            : `${formatCount(metric.churnBase)} pagantes no início · ${lost} perdas`
        : `${retained} ativos · ${lost} abandonados`;
    const previousRate = previous?.churn;
    const points = metric.churn !== null && previousRate != null
        ? Number((metric.churn - previousRate).toFixed(1))
        : null;
    const comparison = comparisonInPoints
        ? {
            change: points,
            changeLabel: points === null ? undefined : `${points > 0 ? "+" : ""}${formatAverage(points)} p.p.`,
        }
        : previousRate == null
            ? difference(metric.churnedUsers, previous?.churnedUsers)
            : difference(metric.churn, previousRate, true);
    const previousInfo = comparisonInPoints && previous && previousRate != null
        ? ` No período anterior, a taxa foi de ${formatRatio(previousRate)} (${formatCount(previous.churnedUsers)} de ${formatCount(previous.churnBase)} pagantes).`
        : "";
    return <MetricCard inlineChange truncateTitle title={title}
        value={metric.churn === null ? "—" : formatRatio(metric.churn)}
        description={counts}
        {...comparison}
        reverseChangeColors
        info={paid
            ? "Contas pagantes no início que ficaram sem acesso ao Plus até o fim do período, após a validade e eventual carência do cartão." + previousInfo
            : "Contas com pedidos em 2 dias do último mês, mas sem pedidos há 14 dias."} />;
}

export type PlusExposureBreakdown = { exposures: number | null; sources: Record<string, number> | null };
export function ProductOverviewSections({ metrics, previousMetrics, productsOnly, compact = false, plusExposureData }: { metrics: ProductOverview; previousMetrics?: ProductOverview; productsOnly?: (keyof ProductOverview)[]; compact?: boolean; plusExposureData?: PlusExposureBreakdown | null }) {
    const products = [
        { key: "imenu", name: "iMenu", paths: "/", price: "-", priceInfo: "Referência do dashboard: sem mensalidade.", },
        { key: "ia_plus", name: "iMenu Plus", paths: "Planos + Limite IA + Vendas IA + Marketing + Cadastro + Modal", price: "R$ 49,99/m", priceInfo: "Marketing, Assistente IA e Vendas IA.", },
        { key: "qr_code_mesa", name: "iMenu QR", paths: "/painel/mesas", price: "Grátis", priceInfo: "QR Code Mesa gratuito; pagamentos antigos são apenas históricos.", },
    ] as const;
    if (compact) return (
        <div className="grid gap-5">
            {products.filter(p => !productsOnly || productsOnly.includes(p.key)).map(product => {
                const metric = metrics[product.key];
                const previous = previousMetrics?.[product.key];
                const sameTrafficSource = previous?.trafficSource === metric.trafficSource;
                const trafficUnit = metric.trafficSource === "plus_exposures" ? "Usuários únicos (7 dias)" : metric.trafficSource === "pageviews" ? "Views (Unique)" : "Aberturas da aba";
                const trafficInfo = metric.trafficSource === "plus_exposures"
                    ? "PostHog · Desde 10/11/2026: exposições visíveis em Planos, no aviso de limite gratuito do Assistente IA, em Vendas IA, em Marketing, na etapa opcional do cadastro e no modal de venda. Antes disso: histórico aproximado por pageviews de Assistente IA, Vendas IA e Marketing. Deduplicação por ID a cada 7 dias; na transição, IDs antigos e novos podem diferir."
                    : metric.trafficSource === "pageviews"
                        ? `PostHog · ${product.key === "imenu" ? "Página inicial" : "Página Mesas"}. Uma visita por pessoa a cada 7 dias; após 7 dias, conta novamente.`
                        : "PostHog · Aberturas de abas; não são visitantes únicos.";
                const buyerLabel = product.key === "imenu" ? "Usuários ativados" : "Compradores";
                return <section key={product.key} aria-label={product.name} className="space-y-3">
                    <h2 className="text-base panel-type-base font-semibold panel-weight-medium text-gray-900 panel-text-primary">{product.name}</h2>
                    <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
                        {product.key === "ia_plus" ? <PlusExposureMetricCard title="Exposições ao Plus + Modal"
                            value={metric.pageViews === null ? "—" : formatCount(metric.pageViews)}
                            description={trafficUnit}
                            info={trafficInfo}
                            exposureData={plusExposureData ? { ...plusExposureData, exposures: metric.pageViews } : null}
                            {...(sameTrafficSource ? difference(metric.pageViews, previous?.pageViews) : {})} />
                        : <MetricCard inlineChange truncateTitle title="Tráfego"
                            value={metric.pageViews === null ? "—" : formatCount(metric.pageViews)}
                            description={trafficUnit}
                            info={trafficInfo}
                            {...(sameTrafficSource ? difference(metric.pageViews, previous?.pageViews) : {})} />}
                        <MetricCard inlineChange truncateTitle title="Conversão"
                            value={metric.conversion === null ? "—" : formatRatio(metric.conversion)}
                            description={`${formatCount(metric.buyers)} ${buyerLabel.toLowerCase()} · ${trafficUnit}`}
                            {...(sameTrafficSource
                                ? previous?.conversion == null
                                    ? difference(metric.buyers, previous?.buyers)
                                    : difference(metric.conversion, previous.conversion, true)
                                : {})}
                            info={product.key === "imenu"
                                ? "Contas com primeiro pedido ÷ tráfego do período."
                                : "Primeiras compras confirmadas do Plus ÷ tráfego do período."} />
                        <MetricCard inlineChange truncateTitle title="Mensalidade"
                            value={product.price === "-" ? "Gratuito" : product.price}
                            info={product.priceInfo} />
                        <ProductChurnCard metric={metric} previous={previous} paid={product.key !== "imenu"} />
                    </div>
                </section>;
            })}
        </div>
    );
    return (
        <>
            {(productsOnly ? productsOnly.map(key => products.find(product => product.key === key)!) : products).map((product) => {
                const metric = metrics[product.key];
                const views = metric.pageViews === null ? "—" : formatCount(metric.pageViews);
                const trafficUnit = metric.trafficSource === "plus_exposures" ? "exposições únicas" : metric.trafficSource === "tab_opens" ? "aberturas da aba" : "visitas únicas";
                const buyers = formatCount(metric.buyers);
                const churned = formatCount(metric.churnedUsers);
                const base = formatCount(metric.churnBase);
                return (
                    <section key={product.key}>
                        <SectionHeading title={product.name} />
                        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
                            <MetricCard
                                title={`Traffic (${trafficUnit})`}
                                value={views}
                                info={metric.trafficSource === "tab_opens"
                                    ? `PostHog · panel_tab_opened · ${views} aberturas no período; sem visitas de página registradas.`
                                    : metric.trafficSource === "plus_exposures"
                                        ? `PostHog · ${product.paths} · ${views} usuários expostos; deduplicação de 7 dias.`
                                        : `PostHog · ${product.paths} · ${views} visitantes únicos (distinct_id) no período.`}
                            />
                            <MetricCard
                                title={product.key === "imenu" ? "Conversion (usuários ativados)" : "Conversion (compradores)"}
                                value={metric.conversion === null ? "—" : formatRatio(metric.conversion)}
                                info={product.key === "imenu"
                                    ? `${buyers} ativados ÷ ${views} visitas × 100. Pedidos + PostHog · primeiro pedido no período.`
                                    : `${buyers} novos compradores ÷ ${views} ${trafficUnit} × 100. Pagamentos confirmados + PostHog · primeira compra no período.`}
                            />
                            <MetricCard title="Pricing (mensalidade)" value={product.price} info={product.priceInfo} />
                            <MetricCard
                                title={product.key === "imenu" ? "Churn (ativos abandonados)" : "Churn (pagantes perdidos)"}
                                value={metric.churn === null ? "—" : formatRatio(metric.churn)}
                                info={product.key === "imenu"
                                    ? `Pedidos · ${churned} ÷ ${base} × 100. Base: pelo menos 2 dias com pedidos concluídos nos últimos 30 dias; abandono: nenhum dia com pedido concluído nos últimos 14 dias.`
                                    : `Pagamentos/add-ons · ${churned} ÷ ${base} × 100. Base: pagantes no início. A perda de acesso ao Plus segue a validade do período pago e a carência aplicável.`}
                            />
                        </div>
                    </section>
                );
            })}
        </>
    );
}

export function MetricCard({
    title,
    value,
    change,
    changeLabel,
    description,
    info,
    children,
    footerAction,
    danger = false,
    reverseChangeColors = false,
    inlineChange = false,
    truncateTitle = false,
}: {
    title: string;
    value: string;
    change?: number | null;
    changeLabel?: string;
    description?: string;
    info?: string;
    children?: ReactNode;
    footerAction?: ReactNode;
    danger?: boolean;
    reverseChangeColors?: boolean;
    inlineChange?: boolean;
    truncateTitle?: boolean;
}) {
    const changeColor = change === null
        ? "text-gray-500 panel-text-secondary"
        : (reverseChangeColors ? (change ?? 0) <= 0 : (change ?? 0) >= 0)
            ? "text-green-600"
            : "text-red-600";
    return (
        <article
            className={`relative rounded-2xl panel-radius-card border panel-control-border bg-white p-5 shadow-sm panel-surface-shadow ${
                danger ? "border-red-200" : "border-gray-200 panel-border-standard"
            }`}
        >
            {info ? (
                <div className="flex min-w-0 items-center justify-between gap-2">
                    <p className={`text-sm panel-type-sm font-medium text-gray-600 panel-text-secondary ${truncateTitle ? "min-w-0 flex-1 truncate whitespace-nowrap" : ""}`} title={truncateTitle ? title : undefined}>{title}</p>
                    <InfoTooltip text={info} size="medium" showOnClick>
                        <button type="button" aria-label={`Informações sobre ${title}`} className="inline-flex h-6 w-6 items-center justify-center text-gray-400 hover:text-brand">
                            <PanelIcon icon={LucideInfo} className="h-3.5 w-3.5" />
                        </button>
                    </InfoTooltip>
                </div>
            ) : (
                <p className={`text-sm panel-type-sm font-medium text-gray-600 panel-text-secondary ${truncateTitle ? "truncate whitespace-nowrap" : ""}`} title={truncateTitle ? title : undefined}>{title}</p>
            )}
            {inlineChange ? <div className="mt-2 flex min-w-0 flex-wrap items-baseline gap-x-2 gap-y-1">
                <p className={`min-w-0 text-3xl panel-type-3xl font-bold panel-weight-medium tracking-tight tabular-nums ${danger ? "text-red-700" : "text-gray-950"}`}>{value}</p>
                {change != null && <span className={`shrink-0 whitespace-nowrap text-sm panel-type-sm font-semibold panel-weight-medium tabular-nums ${changeColor}`}>
                    {changeLabel ?? `${change >= 0 ? "+" : ""}${formatRatio(change)}`}
                </span>}
            </div> : <>
            <p
                className={`mt-2 text-3xl panel-type-3xl font-bold panel-weight-medium tracking-tight ${
                    danger ? "text-red-700" : "text-gray-950"
                }`}
            >
                {value}
            </p>
            {change !== undefined && (
                <p
                    className={`mt-1 text-sm panel-type-sm font-semibold panel-weight-medium ${
                        change === null
                            ? "text-gray-500 panel-text-secondary"
                            : (reverseChangeColors ? change <= 0 : change >= 0)
                              ? "text-green-600"
                              : "text-red-600"
                    }`}
                >
                    {change === null
                        ? "—"
                        : `${change >= 0 ? "+" : ""}${formatRatio(change)}`} {" "}
                    <span className="font-normal text-gray-500 panel-text-secondary">vs. período anterior</span>
                </p>
            )}
            </>}
            {description && <p className={`mt-3 text-xs panel-type-xs leading-5 text-gray-500 panel-text-secondary ${footerAction ? "pr-6" : ""}`}>{description}</p>}
            {children}
            {footerAction && <div className="absolute bottom-3 right-3">{footerAction}</div>}
        </article>
    );
}

const PLUS_EXPOSURE_SOURCES = [
    { key: "plus_page", label: "Planos" },
    { key: "assistant_limit", label: "Limite Assistente IA" },
    { key: "sales_section", label: "Vendas IA" },
    { key: "marketing_page", label: "Marketing" },
    { key: "onboarding_complete", label: "Cadastro · iMenu Plus" },
    { key: "sales_modal", label: "Modal de venda" },
    { key: "legacy_pages", label: "Páginas (histórico)" },
] as const;

export function PlusExposureMetricCard({
    title, value, change, changeLabel, description, info, exposureData,
}: {
    title: string;
    value: string;
    change?: number | null;
    changeLabel?: string;
    description?: string;
    info: string;
    exposureData?: PlusExposureBreakdown | null;
}) {
    const disclosure = useCollapsible();
    return <MetricCard inlineChange title={title} value={value} change={change}
        changeLabel={changeLabel} description={description} info={info}
        footerAction={<button {...disclosure.triggerProps} aria-label={disclosure.expanded ? "Recolher origens do Plus" : "Expandir origens do Plus"}
            className="inline-flex h-6 w-6 items-center justify-center rounded text-gray-400 hover:bg-gray-50 hover:text-brand">
            <CollapsibleChevron expanded={disclosure.expanded} />
        </button>}>
        <CollapsibleContent id={disclosure.contentId} expanded={disclosure.expanded}>
            <div className="pt-3">
                <div className="space-y-2 border-t border-gray-100 panel-border-standard pt-3 pb-6">
                    {PLUS_EXPOSURE_SOURCES.filter(({ key }) => {
                        if (key === "sales_modal") return exposureData?.sources?.sales_modal != null;
                        return key !== "legacy_pages" || (exposureData?.sources?.legacy_pages ?? 0) > 0;
                    }).map(source => {
                        const count = exposureData?.sources?.[source.key];
                        const rate = conversion(count ?? null, exposureData?.exposures ?? null);
                        return <div key={source.key} className="flex min-w-0 items-baseline justify-between gap-2 text-xs panel-type-xs">
                            <span className="min-w-0 text-gray-500 panel-text-secondary">{source.label}</span>
                            <span className="shrink-0 whitespace-nowrap font-semibold panel-weight-medium tabular-nums text-gray-800 panel-text-primary">
                                {rate == null ? "—" : formatRatio(rate)} {count == null ? "" : "(" + formatCount(count) + ")"}
                            </span>
                        </div>;
                    })}
                </div>
            </div>
        </CollapsibleContent>
    </MetricCard>;
}

export function MetricChart({
    title,
    series,
    color,
    currency = false,
    percentage = false,
    decimal = false,
    seriesLabel,
    secondarySeries,
    secondaryLabel,
    secondaryColor,
    actionLabel,
    onAction, embedded = false, value, change, labelTooltip = false,
}: { embedded?: boolean; value?: string; change?: number | null;
    title: string;
    series: SeriesPoint[];
    color: string;
    currency?: boolean;
    percentage?: boolean;
    decimal?: boolean;
    seriesLabel?: string;
    secondarySeries?: SeriesPoint[];
    secondaryLabel?: string;
    secondaryColor?: string;
    actionLabel?: string;
    onAction?: () => void;
    labelTooltip?: boolean;
}) {
    const chartData = {
        labels: (series.length ? series : secondarySeries || []).map(
            (point) => point.label
        ),
        datasets: [
            {
                label: seriesLabel || title,
                data: series.map((point) =>
                    currency ? point.value / 100 : point.value
                ),
                borderColor: color,
                backgroundColor: secondarySeries?.length ? color : color === "#d93d00" ? createBrandAreaGradient : `${color}12`,
                borderWidth: 2,
                pointRadius: 0,
                pointHoverRadius: 5,
                tension: 0.25,
                fill: !secondarySeries?.length,
            },
            ...(secondarySeries && secondaryLabel && secondaryColor
                ? [
                      {
                          label: secondaryLabel,
                          data: secondarySeries.map((point) => point.value),
                          borderColor: secondaryColor,
                          backgroundColor: secondaryColor,
                          pointRadius: 2,
                          pointHoverRadius: 5,
                          tension: 0.3,
                          fill: false,
                      },
                  ]
                : []),
        ],
    };

    return (
        <article className={embedded ? styles.chartEmbedded : styles.chart}>
            <div className="flex items-center justify-between gap-3">
                <h3 className="text-sm panel-type-sm font-medium text-gray-600 panel-text-secondary">{title}</h3>
                {actionLabel && onAction && (
                    <button
                        type="button"
                        onClick={onAction}
                        className="shrink-0 rounded-lg panel-radius-card border panel-control-border border-gray-200 panel-border-standard px-3 py-1.5 text-xs panel-type-xs font-semibold panel-weight-medium text-gray-600 panel-text-secondary transition hover:bg-gray-50"
                    >
                        {actionLabel}
                    </button>
                )}
            </div>
            {value !== undefined && <div className="mt-3 flex items-baseline gap-3"><p className="text-2xl panel-type-2xl font-semibold panel-weight-medium tabular-nums">{value}</p>{change !== undefined && <InfoTooltip text="Variação em relação ao período anterior." showOnClick><span className={`text-xs panel-type-xs font-medium ${change == null ? "text-gray-500 panel-text-secondary" : change>=0 ? "text-green-700" : "text-red-700"}`}>{change == null ? "Sem base" : `${change>=0?"+":""}${formatRatio(change)}`}</span></InfoTooltip>}</div>}
            <div className={styles.chartCanvas}>
                {series.length || secondarySeries?.length ? (
                    <Line
                        data={chartData}
                        options={lineOptions(
                            currency,
                            percentage,
                            decimal,
                            Boolean(secondarySeries?.length),
                            labelTooltip
                        )}
                    />
                ) : (
                    <EmptyChart />
                )}
            </div>
        </article>
    );
}

export function EmptyChart() {
    return (
        <div className="flex h-full items-center justify-center text-sm panel-type-sm text-gray-400">
            Nenhum dado no período.
        </div>
    );
}

export function DashboardLoading() {
    return (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
            {Array.from({ length: 6 }, (_, index) => (
                <div
                    key={index}
                    className="h-40 animate-pulse rounded-2xl panel-radius-card border panel-control-border border-gray-200 panel-border-standard bg-white"
                />
            ))}
        </div>
    );
}

export function CenteredMessage({
    title,
    description,
    actionLabel,
    onAction,
}: {
    title: string;
    description?: string;
    actionLabel?: string;
    onAction?: () => void;
}) {
    return (
        <main className="flex min-h-screen items-center justify-center bg-gray-50 panel-bg-canvas p-6">
            <div className="w-full max-w-md rounded-2xl panel-radius-card border panel-control-border border-gray-200 panel-border-standard bg-white p-8 text-center shadow-sm panel-surface-shadow">
                <h1 className="text-xl panel-type-xl font-semibold panel-weight-medium text-gray-900 panel-text-primary">{title}</h1>
                {description && (
                    <p className="mt-2 text-sm panel-type-sm text-gray-500 panel-text-secondary">{description}</p>
                )}
                {actionLabel && onAction && (
                    <button
                        type="button"
                        onClick={onAction}
                        className="mt-6 rounded-lg panel-radius-card bg-brand panel-primary-action px-5 py-2.5 text-sm panel-type-sm font-medium text-white"
                    >
                        {actionLabel}
                    </button>
                )}
            </div>
        </main>
    );
}
