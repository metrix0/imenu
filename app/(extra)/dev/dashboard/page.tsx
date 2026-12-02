"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import {
    BarElement,
    CategoryScale,
    Chart as ChartJS,
    Legend,
    LinearScale,
    LineElement,
    PointElement,
    Tooltip,
} from "chart.js";
import { Bar, Line } from "react-chartjs-2";

import ConsumerPipelineCard from "@/components/common/analytics/ConsumerPipelineCard";
import SalesRankingSection from "@/components/dev/SalesRankingSection";
import IaAssistantConversationsSection from "@/components/dev/IaAssistantConversationsSection";
import Button from "@/components/ui/Button";
import styles from "@/components/dev/dashboard.module.css";
import InfoTooltip from "@/components/ui/Tooltip";
import { PanelIcon } from "@/components/ui/PanelIcon";
import { faCircleInfo } from "@fortawesome/free-solid-svg-icons";
import type { ProductOverview } from "@/lib/analytics/productOverview";
import type { ConsumerPipelineStep } from "@/lib/analytics/consumerPipeline";
import {
    DID_NOT_ACTIVATE_BLAST_MESSAGE,
    DID_NOT_ACTIVATE_BLAST_PREFILL_STORAGE_KEY,
} from "@/lib/dev/didNotActivateBlast";
import { supabase } from "@/lib/database/supabaseClient";
import { addonProductLabel, conversion, escapeMarkdownTableCell, firstPhone, formatAverage, formatCount, formatCurrency, formatCurrencyFromCents, formatDateRange, formatDateTime, formatPhone, formatRatio, formatRestaurantNameForMessage, normalizeWhatsappNumber } from "@/lib/dev/dashboardFormat";
import { CenteredMessage, DashboardLoading, EmptyChart, MetricCard, MetricChart, ProductOverviewSections, QrTableFunnelCard, SectionHeading, lineOptions, qrTableSourceLabel, qrTableStatusLabel } from "@/components/dev/DashboardPresentation";

ChartJS.register(
    CategoryScale,
    LinearScale,
    PointElement,
    LineElement,
    BarElement,
    Tooltip,
    Legend
);

const ALLOWED_DEV_EMAIL = "joaovralmeida@hotmail.com";

type RangeKey = "7d" | "this_week" | "last_week" | "30d" | "90d";
type AccessState = "checking" | "allowed" | "forbidden" | "signed-out";
type SeriesPoint = { label: string; value: number };
type MetricKey =
    | "activatedUsers"
    | "activeUsers"
    | "realActiveUsers"
    | "activeCustomerUsers"
    | "moneyHandledCents"
    | "onlineMoneyHandledCents"
    | "abandonedActiveUsers"
    | "abandonedActiveCustomerUsers";

type DashboardPayload = {
    productOverview: ProductOverview;
    range: {
        key: RangeKey;
        startAt: string;
        endAt: string;
        bucket: "day" | "week";
    };
    cards: Record<MetricKey, number>;
    cardChanges: {
        activatedUsers: number | null;
        activeUsers: number | null;
        realActiveUsers: number | null;
        activeCustomerUsers: number | null;
        moneyHandledCents: number | null;
        onlineMoneyHandledCents: number | null;
    };
    deviceUsage: {
        measuredUsers: number;
        mainlyMobile: number;
        mainlyDesktop: number;
        tied: number;
        mainlyMobilePercentage: number | null;
    };
    series: Record<MetricKey, SeriesPoint[]> & {
        activatedUsersPerDay: SeriesPoint[];
    };
    abandonmentRates: {
        activeUsers: SeriesPoint[];
        activeCustomerUsers: SeriesPoint[];
    };
    abandonedUsers: Array<{
        accountId: string;
        restaurantName: string;
        activeCustomerAbandoned: boolean;
    }>;
    paymentMethods: {
        labels: string[];
        datasets: Array<{
            key: string;
            label: string;
            values: number[];
        }>;
    };
    pipeline: Array<{
        key: string;
        label: string;
        value: number | null;
        conversion: number | null;
        available: boolean;
        note: string | null;
    }>;
    consumerPipeline: ConsumerPipelineStep[];
    consumerTimeline: {
        menuViews: SeriesPoint[];
        cartAdds: SeriesPoint[];
        averageCartCents: SeriesPoint[];
        orders: SeriesPoint[];
    };
    tracking: {
        postHogAvailable: boolean;
        blogViews: number | null;
        publicContentPageViews: number | null;
        totalPageViews: number | null;
        timeline: {
            landingPageViews: SeriesPoint[];
            publicContentPageViews: SeriesPoint[];
        };
    };
    panelTabs: {
        available: boolean;
        totalOpens: number;
        tabs: Array<{
            tab: string;
            opens: number;
            percentage: number;
        }>;
    };
    traffic: {
        available: boolean;
        pages: Array<{
            path: string;
            label: string;
            kind: string;
            visitors: number;
            homeVisitors: number;
            ratio: number;
        }>;
    };
    generatedAt: string;
};

type DashboardDetailsPayload = {
    didNotActivateUsers: Array<{
        restaurantId: string;
        restaurantName: string;
        ownerPhone: string | null;
        orderAttempts: number;
        lastOrderAt: string;
        alreadyBlastedThisMonth: boolean;
    }>;
    abandonedUsers: Array<{
        accountId: string;
        restaurantName: string;
        phone: string | null;
        storeWhatsapp: string | null;
        activeCustomerAbandoned: boolean;
        last30DaysOrders: number;
        last30DaysCustomers: number;
        last30DaysGmvCents: number;
        lastOrderAt: string | null;
    }>;
    trafficSummary: {
        appViews: number | null;
        landingViews: number | null;
    };
    funnelSummary: {
        registrationComplete: number | null;
        step1Views: number | null;
        step2Views: number | null;
        step3Views: number | null;
        step4Views: number | null;
        step5Views: number | null;
        orderedConsumers: number | null;
    };
    monthlyRevenue: {
        addons: Array<{
            productKey: string;
            subscriptionCount: number;
            monthlyRevenueCents: number;
        }>;
        totalMonthlyRevenueCents: number;
        products: Array<{
            productKey: "qr_code_mesa" | "ia_plus";
            payersThisMonth: number;
            confirmedPaymentsThisMonth: number;
            receivedThisMonthCents: number;
            droppedTotal: number;
            dropoffs: Array<{
                restaurantId: string;
                restaurantName: string;
                status: string;
                billingType: string | null;
                attemptedAt: string;
            }>;
        }>;
        billing: {
            currentPayers: number;
            currentPixPayers: number;
            currentCardPayers: number;
            currentPixValueCents: number;
            newPayersThisMonth: number;
            revenueReceivedThisMonthCents: number;
            churn30d: {
                pix: { count: number; base: number };
                card: { count: number; base: number };
                total: { count: number; base: number };
            };
        };
        pixPayers: Array<{
            restaurantId: string;
            restaurantName: string;
            slug: string | null;
            productKey: string;
            amountCents: number;
            paidAt: string;
            currentPeriodEndsAt: string | null;
            active: boolean;
        }>;
    };
    qrTable: {
        onboarding: {
            viewed: number | null;
            selected: number | null;
            learnMore: number | null;
            purchased: number;
        };
        management: {
            viewed: number | null;
            learnMore: number | null;
            purchased: number;
        };
        buyers: Array<{
            restaurantId: string;
            restaurantName: string;
            domain: string | null;
            slug: string | null;
            status: string;
            source: string | null;
            activatedAt: string | null;
            currentPeriodEndsAt: string | null;
            tableCount: number;
        }>;
    };
};

const RANGE_OPTIONS: Array<{ key: RangeKey; label: string }> = [
    { key: "7d", label: "7 dias" },
    { key: "this_week", label: "Esta semana" },
    { key: "last_week", label: "Semana passada" },
    { key: "30d", label: "Últimos 30 dias" },
    { key: "90d", label: "Últimos 90 dias" },
];

const PAYMENT_COLORS = [
    "#f14400",
    "#1d1d1d",
    "#16a34a",
    "#2563eb",
    "#9333ea",
    "#0891b2",
    "#ca8a04",
];

function paymentOptions() {
    return {
        responsive: true,
        maintainAspectRatio: false,
        interaction: { mode: "index" as const, intersect: false },
        plugins: {
            legend: { position: "bottom" as const },
            tooltip: {
                callbacks: {
                    label: (context: any) =>
                        `${context.dataset.label}: ${formatCurrency(
                            Number(context.parsed.y) || 0
                        )}`,
                },
            },
        },
        scales: {
            x: { stacked: true, grid: { display: false } },
            y: {
                stacked: true,
                beginAtZero: true,
                ticks: {
                    callback: (value: string | number) =>
                        formatCurrency(Number(value) || 0),
                },
            },
        },
    };
}

function panelTabOptions() {
    return {
        indexAxis: "y" as const,
        responsive: true,
        maintainAspectRatio: false,
        plugins: {
            legend: { display: false },
            tooltip: {
                callbacks: {
                    label: (context: any) =>
                        `${formatRatio(Number(context.parsed.x) || 0)} do uso`,
                },
            },
        },
        scales: {
            x: {
                beginAtZero: true,
                max: 100,
                ticks: {
                    callback: (value: string | number) =>
                        formatRatio(Number(value) || 0),
                },
            },
            y: {
                grid: { display: false },
            },
        },
    };
}

const panelTabValueLabelsPlugin = {
    id: "panelTabValueLabels",
    afterDatasetsDraw(chart: any) {
        const dataset = chart.data.datasets[0];
        const meta = chart.getDatasetMeta(0);
        const { ctx, chartArea } = chart;

        ctx.save();
        ctx.font = "600 12px sans-serif";
        ctx.textBaseline = "middle";

        meta.data.forEach((bar: any, index: number) => {
            const value = Number(dataset.data[index]) || 0;
            const label = formatRatio(value);
            const padding = 8;
            const labelWidth = ctx.measureText(label).width;
            const fitsAfterBar = bar.x + padding + labelWidth <= chartArea.right;

            ctx.textAlign = fitsAfterBar ? "left" : "right";
            ctx.fillStyle = fitsAfterBar ? "#4b5563" : "#ffffff";
            ctx.fillText(label, fitsAfterBar ? bar.x + padding : bar.x - padding, bar.y);
        });

        ctx.restore();
    },
};

export default function DevDashboardPage() {
    const router = useRouter();
    const [range, setRange] = useState<RangeKey>("7d");
    const [accessState, setAccessState] = useState<AccessState>("checking");
    const [data, setData] = useState<DashboardPayload | null>(null);
    const [details, setDetails] = useState<DashboardDetailsPayload | null>(null);
    const [showAllDidNotActivate, setShowAllDidNotActivate] = useState(false);
    const [showAllAbandoned, setShowAllAbandoned] = useState(false);
    const [abandonmentView, setAbandonmentView] = useState<"percentage" | "absolute">(
        "percentage"
    );
    const [activatedUsersView, setActivatedUsersView] = useState<"total" | "perDay">(
        "total"
    );
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState("");

    const didNotActivateBlastRecipients =
        details?.didNotActivateUsers.filter(
            (user) =>
                Boolean(user.ownerPhone) &&
                !user.alreadyBlastedThisMonth
        ) || [];

    const openDidNotActivateBlast = () => {
        if (!didNotActivateBlastRecipients.length) return;

        const rows = didNotActivateBlastRecipients.map(
            (user) =>
                `| ${escapeMarkdownTableCell(user.restaurantName)} | ${user.ownerPhone} |`
        );
        const phones = [
            "| Nome Restaurante | WhatsApp |",
            "| --- | --- |",
            ...rows,
        ].join("\n");

        window.sessionStorage.setItem(
            DID_NOT_ACTIVATE_BLAST_PREFILL_STORAGE_KEY,
            JSON.stringify({
                phones,
                message: DID_NOT_ACTIVATE_BLAST_MESSAGE,
            })
        );
        router.push("/dev/support?blast=did-not-activate");
    };

    useEffect(() => {
        const controller = new AbortController();

        const loadDashboard = async () => {
            setLoading(true);
            setError("");
            setShowAllDidNotActivate(false);
            setShowAllAbandoned(false);

            try {
                const {
                    data: { session },
                } = await supabase.auth.getSession();

                if (!session?.access_token) {
                    setAccessState("signed-out");
                    setData(null);
                    setDetails(null);
                    return;
                }

                const headers = {
                    Authorization: `Bearer ${session.access_token}`,
                };
                const fetchDashboardEndpoint = async (path: string) => {
                    const request = () =>
                        fetch(path, {
                            headers,
                            cache: "no-store",
                            signal: controller.signal,
                        });

                    let response = await request();
                    if (
                        !controller.signal.aborted &&
                        (response.status >= 500 ||
                            !response.headers.get("content-type")?.includes("application/json"))
                    ) {
                        response = await request();
                    }
                    return response;
                };

                const [response, detailsResponse] = await Promise.all([
                    fetchDashboardEndpoint(`/api/dev/dashboard?range=${range}`),
                    fetchDashboardEndpoint(`/api/dev/dashboard/details?range=${range}`),
                ]);

                if (response.status === 401 || detailsResponse.status === 401) {
                    setAccessState("signed-out");
                    setData(null);
                    setDetails(null);
                    return;
                }

                if (response.status === 403 || detailsResponse.status === 403) {
                    setAccessState("forbidden");
                    setData(null);
                    setDetails(null);
                    return;
                }

                const readJson = async (response: Response, section: string) => {
                    if (!response.headers.get("content-type")?.includes("application/json")) {
                        throw new Error(
                            `Falha ao carregar ${section} (HTTP ${response.status}). O servidor não retornou JSON.`
                        );
                    }
                    try {
                        return await response.json();
                    } catch {
                        throw new Error(`Falha ao carregar ${section}: resposta JSON inválida.`);
                    }
                };

                const [payload, detailsPayload] = await Promise.all([
                    readJson(response, "o dashboard") as Promise<DashboardPayload & { error?: string }>,
                    readJson(detailsResponse, "os detalhes do dashboard") as Promise<DashboardDetailsPayload & { error?: string }>,
                ]);

                if (!response.ok) {
                    throw new Error(payload.error || "Erro ao carregar o dashboard.");
                }
                if (!detailsResponse.ok) {
                    throw new Error(
                        detailsPayload.error || "Erro ao carregar os detalhes do dashboard."
                    );
                }

                setAccessState("allowed");
                setData(payload);
                setDetails(detailsPayload);
            } catch (caught) {
                if (caught instanceof DOMException && caught.name === "AbortError") {
                    return;
                }

                setAccessState("allowed");
                setError(
                    caught instanceof Error
                        ? caught.message
                        : "Erro ao carregar o dashboard."
                );
            } finally {
                if (!controller.signal.aborted) setLoading(false);
            }
        };

        void loadDashboard();
        return () => controller.abort();
    }, [range]);

    const paymentChartData = useMemo(() => {
        if (!data) return { labels: [], datasets: [] };

        return {
            labels: data.paymentMethods.labels,
            datasets: data.paymentMethods.datasets.map((dataset, index) => ({
                label: dataset.label,
                data: dataset.values.map((value) => value / 100),
                backgroundColor: PAYMENT_COLORS[index % PAYMENT_COLORS.length],
                borderWidth: 0,
                borderRadius: 4,
            })),
        };
    }, [data]);

    const paymentMethodShares = useMemo(() => {
        if (!data) return [];

        const methods = data.paymentMethods.datasets.map((dataset) => ({
            key: dataset.key,
            label: dataset.label,
            valueCents: dataset.values.reduce((sum, value) => sum + value, 0),
        }));
        const totalCents = methods.reduce(
            (sum, method) => sum + method.valueCents,
            0
        );

        return methods.map((method) => ({
            ...method,
            percentage:
                totalCents > 0
                    ? Number(((method.valueCents / totalCents) * 100).toFixed(1))
                    : 0,
        }));
    }, [data]);

    const panelTabChartData = useMemo(() => {
        if (!data) return { labels: [], datasets: [] };

        return {
            labels: data.panelTabs.tabs.map((item) => item.tab),
            datasets: [
                {
                    label: "Participação",
                    data: data.panelTabs.tabs.map((item) => item.percentage),
                    backgroundColor: "#f14400",
                    borderWidth: 0,
                    borderRadius: 4,
                },
            ],
        };
    }, [data]);

    if (accessState === "checking") {
        return <CenteredMessage title="Carregando dashboard…" />;
    }

    if (accessState === "signed-out") {
        return (
            <CenteredMessage
                title="Faça login primeiro"
                description={`Entre com ${ALLOWED_DEV_EMAIL} para acessar este dashboard.`}
                actionLabel="Ir para o login"
                onAction={() => router.push("/restaurante/login")}
            />
        );
    }

    if (accessState === "forbidden") {
        return (
            <CenteredMessage
                title="Acesso negado"
                description={`Este dashboard está disponível somente para ${ALLOWED_DEV_EMAIL}.`}
            />
        );
    }

    return (
        <main className="min-h-screen bg-gray-50 panel-bg-canvas px-4 py-8 text-gray-900 panel-text-primary sm:px-6 lg:px-8">
            <div className="mx-auto max-w-[1500px] space-y-8 panel-section-spacing">
                <header className="flex flex-col justify-between gap-5 lg:flex-row lg:items-end">
                    <div>
                        <p className="text-sm panel-type-sm font-medium text-brand panel-accent">/dev/dashboard</p>
                        <h1 className="mt-1 text-3xl panel-type-3xl font-bold panel-weight-medium tracking-tight sm:text-4xl">
                            Dashboard do iMenu
                        </h1>
                        <p className="mt-2 text-sm panel-type-sm text-gray-600 panel-text-secondary">
                            Métricas de ativação, uso, volume financeiro e abandono.
                        </p>
                        {data && (
                            <p className="mt-1 text-xs panel-type-xs text-gray-500 panel-text-secondary">
                                {formatDateRange(data.range.startAt, data.range.endAt)}
                            </p>
                        )}
                    </div>

                    <div className="flex flex-wrap gap-2 rounded-xl panel-radius-card border panel-control-border border-gray-200 panel-border-standard bg-white p-2 shadow-sm panel-surface-shadow">
                        {RANGE_OPTIONS.map((option) => (
                            <button
                                key={option.key}
                                type="button"
                                onClick={() => setRange(option.key)}
                                disabled={loading}
                                className={`rounded-lg panel-radius-card px-4 py-2 text-sm panel-type-sm font-medium transition ${
                                    range === option.key
                                        ? "bg-brand panel-primary-action text-white"
                                        : "text-gray-600 panel-text-secondary hover:bg-gray-100"
                                } disabled:cursor-wait disabled:opacity-60`}
                            >
                                {option.label}
                            </button>
                        ))}
                    </div>
                </header>

                {error && (
                    <div className="rounded-xl panel-radius-card border panel-control-border border-red-200 bg-red-50 p-4 text-sm panel-type-sm text-red-700">
                        {error}
                    </div>
                )}

                {loading && !data ? (
                    <DashboardLoading />
                ) : data ? (
                    <>
                        <ProductOverviewSections metrics={data.productOverview} />
                        <IaAssistantConversationsSection />
                        {details && (
                            <section>
                                <SectionHeading
                                    title="Receita mensal"
                                    description="Receita recorrente, pagantes e saúde da cobrança dos add-ons."
                                />

                                <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
                                    <MetricCard
                                        title="MRR recorrente"
                                        value={formatCurrencyFromCents(
                                            details.monthlyRevenue.totalMonthlyRevenueCents
                                        )}
                                        description="Assinaturas mensais ativas com recorrência real."
                                    />
                                    <MetricCard
                                        title="Pagantes atuais"
                                        value={formatCount(
                                            details.monthlyRevenue.billing.currentPayers
                                        )}
                                        description={`${formatCount(
                                            details.monthlyRevenue.billing.currentCardPayers
                                        )} cartão · ${formatCount(
                                            details.monthlyRevenue.billing.currentPixPayers
                                        )} Pix`}
                                    />
                                    <MetricCard
                                        title="Recebido este mês"
                                        value={formatCurrencyFromCents(
                                            details.monthlyRevenue.billing
                                                .revenueReceivedThisMonthCents
                                        )}
                                        description="Pagamentos de add-ons efetivamente recebidos no mês atual."
                                    />
                                    <MetricCard
                                        title="Novos pagantes este mês"
                                        value={formatCount(
                                            details.monthlyRevenue.billing
                                                .newPayersThisMonth
                                        )}
                                        description="Restaurantes cujo primeiro pagamento de add-on ocorreu neste mês."
                                    />
                                </div>

                                <div className="mt-4 grid gap-4 sm:grid-cols-2">
                                    {details.monthlyRevenue.products.map((product) => (
                                        <MetricCard
                                            key={product.productKey}
                                            title={
                                                product.productKey === "qr_code_mesa"
                                                    ? "Total iMenu QR"
                                                    : "Total iMenu Plus"
                                            }
                                            value={formatCurrencyFromCents(product.receivedThisMonthCents)}
                                            description={`${formatCount(product.payersThisMonth)} restaurantes pagantes · ${formatCount(product.confirmedPaymentsThisMonth)} pagamentos no mês`}
                                            info="Valor efetivamente recebido neste mês, sem pagamentos reembolsados. Abandonos consideram a última tentativa de cobrança do restaurante no mês, cancelada, recusada, vencida ou pendente há mais de 2 horas."
                                        >
                                            <div className="mt-3 border-t border-gray-100 panel-border-standard pt-3">
                                                <p className="text-xs panel-type-xs font-semibold panel-weight-medium text-gray-700">
                                                    {formatCount(product.droppedTotal)}{" "}
                                                    {product.droppedTotal === 1 ? "restaurante não concluiu" : "restaurantes não concluíram"}{" "}
                                                    o pagamento
                                                </p>
                                                {product.dropoffs.length > 0 && (
                                                    <ul className="mt-2 space-y-2">
                                                        {product.dropoffs.map((dropoff) => (
                                                            <li
                                                                key={dropoff.restaurantId}
                                                                className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-xs panel-type-xs"
                                                            >
                                                                <span className="font-medium text-gray-800 panel-text-primary">
                                                                    {dropoff.restaurantName}
                                                                </span>
                                                                <span className="text-gray-500 panel-text-secondary">
                                                                    {dropoff.billingType === "PIX" ? "Pix" : "Cartão"} · {formatDateTime(dropoff.attemptedAt)}
                                                                </span>
                                                            </li>
                                                        ))}
                                                    </ul>
                                                )}
                                                {product.droppedTotal > product.dropoffs.length && (
                                                    <p className="mt-2 text-xs panel-type-xs text-gray-500 panel-text-secondary">
                                                        +{formatCount(product.droppedTotal - product.dropoffs.length)} outros
                                                    </p>
                                                )}
                                            </div>
                                        </MetricCard>
                                    ))}
                                </div>

                                <div className="mt-4 grid gap-4 sm:grid-cols-3">
                                    {(
                                        [
                                            [
                                                "Churn Pix · 30 dias",
                                                details.monthlyRevenue.billing.churn30d.pix,
                                            ],
                                            [
                                                "Churn cartão · 30 dias",
                                                details.monthlyRevenue.billing.churn30d.card,
                                            ],
                                            [
                                                "Churn total · 30 dias",
                                                details.monthlyRevenue.billing.churn30d.total,
                                            ],
                                        ] as const
                                    ).map(([title, churn]) => (
                                        <MetricCard
                                            key={title}
                                            title={title}
                                            value={formatRatio(
                                                churn.base > 0
                                                    ? (churn.count / churn.base) * 100
                                                    : 0
                                            )}
                                            description={`${formatCount(
                                                churn.count
                                            )} de ${formatCount(churn.base)} pagantes`}
                                            danger={churn.count > 0}
                                        />
                                    ))}
                                </div>

                                <div className="mt-4 overflow-hidden rounded-2xl panel-radius-card border panel-control-border border-gray-200 panel-border-standard bg-white shadow-sm panel-surface-shadow">
                                    {details.monthlyRevenue.addons.map((addon) => (
                                        <div
                                            key={addon.productKey}
                                            className="grid gap-1 border-b border-gray-100 panel-border-standard px-5 py-4 sm:grid-cols-[1fr_auto_auto] sm:items-center sm:gap-6"
                                        >
                                            <span className="font-semibold panel-weight-medium text-gray-900 panel-text-primary">
                                                {addonProductLabel(addon.productKey)}
                                            </span>
                                            <span className="text-sm panel-type-sm text-gray-500 panel-text-secondary sm:text-right">
                                                {formatCount(addon.subscriptionCount)}{" "}
                                                {addon.subscriptionCount === 1
                                                    ? "assinatura"
                                                    : "assinaturas"}
                                            </span>
                                            <span className="font-semibold panel-weight-medium tabular-nums text-gray-900 panel-text-primary sm:min-w-32 sm:text-right">
                                                {formatCurrencyFromCents(
                                                    addon.monthlyRevenueCents
                                                )}
                                                /mês
                                            </span>
                                        </div>
                                    ))}
                                    <div className="flex items-center justify-between gap-6 bg-gray-50 panel-bg-canvas px-5 py-4">
                                        <span className="font-semibold panel-weight-medium text-gray-900 panel-text-primary">
                                            Total recorrente
                                        </span>
                                        <span className="text-xl panel-type-xl font-bold panel-weight-medium tabular-nums text-gray-950">
                                            {formatCurrencyFromCents(
                                                details.monthlyRevenue
                                                    .totalMonthlyRevenueCents
                                            )}
                                            /mês
                                        </span>
                                    </div>
                                </div>

                                <div className="mt-4 overflow-hidden rounded-2xl panel-radius-card border panel-control-border border-gray-200 panel-border-standard bg-white shadow-sm panel-surface-shadow">
                                    <div className="flex flex-col gap-1 border-b border-gray-200 panel-border-standard px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
                                        <div>
                                            <h3 className="font-semibold panel-weight-medium text-gray-900 panel-text-primary">
                                                Restaurantes que pagaram via Pix
                                            </h3>
                                            <p className="mt-1 text-xs panel-type-xs text-gray-500 panel-text-secondary">
                                                Somente pagamentos confirmados no histórico de cobrança.
                                            </p>
                                        </div>
                                        <span className="text-sm panel-type-sm font-semibold panel-weight-medium tabular-nums text-gray-700">
                                            {formatCurrencyFromCents(
                                                details.monthlyRevenue.billing
                                                    .currentPixValueCents
                                            )}{" "}
                                            em períodos Pix vigentes
                                        </span>
                                    </div>
                                    {details.monthlyRevenue.pixPayers.length ? (
                                        <div className={styles.fitLegacyTable}>
                                            <table className="w-full text-left text-sm panel-type-sm">
                                                <thead className="border-b border-gray-200 panel-border-standard bg-gray-50 panel-bg-canvas text-xs panel-type-xs uppercase tracking-wide text-gray-500 panel-text-secondary">
                                                    <tr>
                                                        <th className="px-5 py-3 font-semibold panel-weight-medium">Restaurante</th>
                                                        <th className="px-5 py-3 font-semibold panel-weight-medium">Add-on</th>
                                                        <th className="px-5 py-3 font-semibold panel-weight-medium">Pago em</th>
                                                        <th className="px-5 py-3 font-semibold panel-weight-medium">Acesso até</th>
                                                        <th className="px-5 py-3 text-right font-semibold panel-weight-medium">Valor</th>
                                                        <th className="px-5 py-3 font-semibold panel-weight-medium">Situação</th>
                                                    </tr>
                                                </thead>
                                                <tbody className="divide-y divide-gray-100">
                                                    {details.monthlyRevenue.pixPayers.map(
                                                        (payer) => (
                                                            <tr
                                                                key={`${payer.restaurantId}-${payer.productKey}`}
                                                                className="hover:bg-gray-50/70"
                                                            >
                                                                <td data-label="Restaurante" className="px-5 py-4 font-medium text-gray-900 panel-text-primary">
                                                                    {payer.slug ? (
                                                                        <a
                                                                            href={`https://imenuapp.com.br/${payer.slug}`}
                                                                            target="_blank"
                                                                            rel="noreferrer"
                                                                            className="hover:text-brand hover:underline"
                                                                        >
                                                                            {payer.restaurantName}
                                                                        </a>
                                                                    ) : (
                                                                        payer.restaurantName
                                                                    )}
                                                                </td>
                                                                <td data-label="Add-on" className="px-5 py-4 text-gray-600 panel-text-secondary">
                                                                    {addonProductLabel(
                                                                        payer.productKey
                                                                    )}
                                                                </td>
                                                                <td data-label="Pago em" className="px-5 py-4 text-gray-600 panel-text-secondary">
                                                                    {formatDateTime(
                                                                        payer.paidAt
                                                                    )}
                                                                </td>
                                                                <td data-label="Acesso até" className="px-5 py-4 text-gray-600 panel-text-secondary">
                                                                    {formatDateTime(
                                                                        payer.currentPeriodEndsAt
                                                                    )}
                                                                </td>
                                                                <td data-label="Valor" className="px-5 py-4 text-right font-semibold panel-weight-medium tabular-nums text-gray-900 panel-text-primary">
                                                                    {formatCurrencyFromCents(
                                                                        payer.amountCents
                                                                    )}
                                                                </td>
                                                                <td data-label="Situação" className="px-5 py-4">
                                                                    <span
                                                                        className={`inline-flex rounded-full px-3 py-1 text-xs panel-type-xs font-semibold panel-weight-medium ${
                                                                            payer.active
                                                                                ? "bg-green-100 text-green-800"
                                                                                : "bg-gray-100 panel-bg-soft text-gray-600 panel-text-secondary"
                                                                        }`}
                                                                    >
                                                                        {payer.active
                                                                            ? "Vigente"
                                                                            : "Encerrado"}
                                                                    </span>
                                                                </td>
                                                            </tr>
                                                        )
                                                    )}
                                                </tbody>
                                            </table>
                                        </div>
                                    ) : (
                                        <div className="px-5 py-8 text-center text-sm panel-type-sm text-gray-400">
                                            Nenhum pagamento Pix confirmado.
                                        </div>
                                    )}
                                </div>
                            </section>
                        )}

                        <section>
                            <SectionHeading
                                title="Indicadores principais"
                                description="Cada conta é identificada pelo usuário proprietário do restaurante."
                            />
                            <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
                                {(() => {
                                    const periodDays = Math.max(
                                        1,
                                        Math.ceil(
                                            (new Date(data.range.endAt).getTime() -
                                                new Date(data.range.startAt).getTime()) /
                                                (24 * 60 * 60 * 1000)
                                        )
                                    );
                                    return (
                                        <>
                                            <MetricCard
                                                title="Usuários ativados / dia"
                                                value={formatAverage(
                                                    data.cards.activatedUsers / periodDays
                                                )}
                                                description={`${formatCount(
                                                    data.cards.activatedUsers
                                                )} ativados ÷ ${formatCount(periodDays)} dias do período.`}
                                            />
                                            <MetricCard
                                                title="Page views (LP/Blogs)/ dia"
                                                value={
                                                    data.tracking.publicContentPageViews === null
                                                        ? "—"
                                                        : formatAverage(
                                                              data.tracking.publicContentPageViews /
                                                                  periodDays
                                                          )
                                                }
                                                description={
                                                    data.tracking.publicContentPageViews === null
                                                        ? "PostHog indisponível."
                                                        : `${formatCount(
                                                              data.tracking.publicContentPageViews
                                                          )} page views de LPs e blogs ÷ ${formatCount(
                                                              periodDays
                                                          )} dias do período.`
                                                }
                                            />
                                            <MetricCard
                                                title="Assinaturas iMenu Plus"
                                                value={formatCount(
                                                    data.productOverview.ia_plus.buyers
                                                )}
                                                description="Primeiras compras pagas e confirmadas no período selecionado."
                                            />
                                        </>
                                    );
                                })()}
                                <MetricCard
                                    title="Usuários ativados"
                                    value={formatCount(data.cards.activatedUsers)}
                                    change={data.cardChanges.activatedUsers}
                                    description="Fizeram o primeiro pedido no período e não tinham nenhum pedido anterior."
                                />
                                <MetricCard
                                    title="Usuários ativos"
                                    value={formatCount(data.cards.activeUsers)}
                                    change={data.cardChanges.activeUsers}
                                    description="Tiveram pedidos concluídos em pelo menos 2 dias diferentes nos últimos 30 dias e em pelo menos 1 dia nos últimos 14 dias."
                                />
                                <MetricCard
                                    title="Usuários realmente ativos"
                                    value={formatCount(data.cards.realActiveUsers)}
                                    change={data.cardChanges.realActiveUsers}
                                    description="Tiveram pedidos concluídos de pelo menos dois clientes diferentes nos últimos sete dias."
                                />
                                <MetricCard
                                    title="Usuários com clientes ativos"
                                    value={formatCount(data.cards.activeCustomerUsers)}
                                    change={data.cardChanges.activeCustomerUsers}
                                    description="Atingiram quatro pedidos válidos de quatro clientes diferentes nos últimos 30 dias."
                                />
                                <MetricCard
                                    title="Dinheiro movimentado"
                                    value={formatCurrencyFromCents(
                                        data.cards.moneyHandledCents
                                    )}
                                    change={data.cardChanges.moneyHandledCents}
                                    description="Valor dos pedidos válidos, sem cancelados ou Pix online ainda não pagos."
                                />
                                <MetricCard
                                    title="Dinheiro movimentado online"
                                    value={formatCurrencyFromCents(
                                        data.cards.onlineMoneyHandledCents
                                    )}
                                    change={data.cardChanges.onlineMoneyHandledCents}
                                    description="Valor dos pedidos pagos com Pix online."
                                />
                            </div>
                        </section>

                        <section>
                            <SectionHeading
                                title="Evolução dos indicadores"
                                description={`Ativação e valores são agrupados por ${
                                    data.range.bucket === "week" ? "semana" : "dia"
                                }; atividade usa janelas móveis de 7, 14 e 30 dias.`}
                            />
                            <div className="grid gap-5 xl:grid-cols-2">
                                <MetricChart
                                    title={
                                        activatedUsersView === "total"
                                            ? "Usuários ativados"
                                            : "Usuários/dia ativados"
                                    }
                                    series={
                                        activatedUsersView === "total"
                                            ? data.series.activatedUsers
                                            : data.series.activatedUsersPerDay
                                    }
                                    color="#f14400"
                                    decimal={activatedUsersView === "perDay"}
                                    actionLabel={
                                        activatedUsersView === "total"
                                            ? "Usuários/dia ativados"
                                            : "Usuários ativados"
                                    }
                                    onAction={() =>
                                        setActivatedUsersView((current) =>
                                            current === "total" ? "perDay" : "total"
                                        )
                                    }
                                />
                                <MetricChart
                                    title="Usuários ativos"
                                    series={data.series.activeUsers}
                                    color="#16a34a"
                                />
                                <MetricChart
                                    title="Usuários realmente ativos"
                                    series={data.series.realActiveUsers}
                                    color="#2563eb"
                                />
                                <MetricChart
                                    title="Usuários com clientes ativos"
                                    series={data.series.activeCustomerUsers}
                                    color="#9333ea"
                                />
                                <MetricChart
                                    title="Dinheiro movimentado"
                                    series={data.series.moneyHandledCents}
                                    color="#1d1d1d"
                                    currency
                                />
                                <MetricChart
                                    title="Dinheiro movimentado online"
                                    series={data.series.onlineMoneyHandledCents}
                                    color="#0891b2"
                                    currency
                                />
                                <MetricChart
                                    title="Page views (LP e Blog)"
                                    series={data.tracking.timeline.landingPageViews}
                                    color="#f14400"
                                    seriesLabel="LP"
                                    secondarySeries={
                                        data.tracking.timeline.publicContentPageViews
                                    }
                                    secondaryLabel="Blog + LPs"
                                    secondaryColor="#2563eb"
                                />
                            </div>
                        </section>

                        <section>
                            <SectionHeading
                                title="Formas de pagamento"
                                description="Valor movimentado por forma de pagamento ao longo do período."
                            />
                            {paymentMethodShares.length > 0 && (
                                <div className="mb-4 flex flex-wrap gap-x-5 gap-y-2 text-sm panel-type-sm text-gray-600 panel-text-secondary">
                                    {paymentMethodShares.map((method) => (
                                        <span key={method.key}>
                                            <span className="font-medium text-gray-800 panel-text-primary">
                                                {method.label}
                                            </span>{" "}
                                            {formatRatio(method.percentage)}
                                        </span>
                                    ))}
                                </div>
                            )}
                            <div className="rounded-2xl panel-radius-card border panel-control-border border-gray-200 panel-border-standard bg-white p-5 shadow-sm panel-surface-shadow sm:p-6">
                                <div className="h-[360px]">
                                    {data.paymentMethods.datasets.length ? (
                                        <Bar
                                            data={paymentChartData}
                                            options={paymentOptions()}
                                        />
                                    ) : (
                                        <EmptyChart />
                                    )}
                                </div>
                            </div>
                        </section>

                        <section>
                            <SectionHeading
                                title="Uso das abas do painel"
                                description="Distribuição dos cliques nas abas do menu lateral no período selecionado."
                            />
                            <div className="mb-4 grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
                                <MetricCard
                                    title="Principalmente mobile"
                                    value={
                                        data.deviceUsage.mainlyMobilePercentage === null
                                            ? "—"
                                            : formatRatio(
                                                  data.deviceUsage
                                                      .mainlyMobilePercentage
                                              )
                                    }
                                    description={
                                        data.deviceUsage.measuredUsers > 0
                                            ? `${formatCount(
                                                  data.deviceUsage.mainlyMobile
                                              )} de ${formatCount(
                                                  data.deviceUsage.measuredUsers
                                              )} usuários ativos com sessões registradas tiveram mais sessões mobile do que desktop.`
                                            : "Sem sessões registradas para os usuários ativos."
                                    }
                                />
                            </div>
                            <div className="rounded-2xl panel-radius-card border panel-control-border border-gray-200 panel-border-standard bg-white p-5 shadow-sm panel-surface-shadow sm:p-6">
                                {data.panelTabs.available ? (
                                    data.panelTabs.tabs.length ? (
                                        <>
                                            <p className="mb-4 text-sm panel-type-sm text-gray-600 panel-text-secondary">
                                                <span className="font-medium text-gray-800 panel-text-primary">
                                                    Total
                                                </span>{" "}
                                                {formatCount(data.panelTabs.totalOpens)} aberturas
                                            </p>
                                            <div className="h-[420px]">
                                                <Bar
                                                    data={panelTabChartData}
                                                    options={panelTabOptions()}
                                                    plugins={[panelTabValueLabelsPlugin]}
                                                />
                                            </div>
                                        </>
                                    ) : (
                                        <div className="h-[280px]">
                                            <EmptyChart />
                                        </div>
                                    )
                                ) : (
                                    <div className="flex h-[280px] items-center justify-center text-center text-sm panel-type-sm text-gray-500 panel-text-secondary">
                                        Dados de uso das abas indisponíveis no PostHog.
                                    </div>
                                )}
                            </div>
                        </section>

                        <section>
                            <SectionHeading
                                title="Pipeline de aquisição e ativação"
                                description="Os valores e as conversões seguem o período selecionado."
                            />
                            <div className="rounded-2xl panel-radius-card border panel-control-border border-gray-200 panel-border-standard bg-white p-5 shadow-sm panel-surface-shadow sm:p-6">
                                <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                                    {data.pipeline.map((step, index) => {
                                        const isRegistrationComplete =
                                            step.key === "registration_complete";
                                        const isCreationStep = [
                                            "step_1",
                                            "step_2",
                                            "step_3",
                                            "step_4",
                                            "step_5",
                                        ].includes(step.key);
                                        const isSupabaseStep =
                                            isRegistrationComplete ||
                                            isCreationStep ||
                                            step.key === "activated_users";
                                        const supabaseConversion =
                                            step.key === "activated_users"
                                                ? conversion(
                                                      step.value,
                                                      data.pipeline.find(
                                                          (item) => item.key === "step_4"
                                                      )?.value ?? null
                                                  )
                                                : isSupabaseStep
                                                  ? step.conversion
                                                  : null;
                                        const sourceDescription = isSupabaseStep
                                            ? supabaseConversion !== null
                                                ? `Supabase ${supabaseConversion.toLocaleString("pt-BR")}%`
                                                : "Supabase"
                                            : step.key === "register_clicks" &&
                                                step.conversion !== null
                                              ? `PostHog ${step.conversion.toLocaleString("pt-BR")}%`
                                              : step.note ||
                                                (step.available
                                                    ? "Conversão indisponível"
                                                    : "Evento ainda não conectado");

                                        return (
                                            <div
                                                key={step.key}
                                                className={`rounded-xl panel-radius-card border panel-control-border p-4 ${
                                                    step.available
                                                        ? "border-gray-200 panel-border-standard bg-white"
                                                        : "border-dashed border-gray-300 panel-border-standard bg-gray-50 panel-bg-canvas"
                                                }`}
                                            >
                                                <div className="flex items-center gap-3">
                                                    <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-gray-900 text-xs panel-type-xs font-semibold panel-weight-medium text-white">
                                                        {index + 1}
                                                    </span>
                                                    <p className="text-sm panel-type-sm font-medium text-gray-800 panel-text-primary">
                                                        {step.label}
                                                    </p>
                                                </div>
                                                <p className="mt-4 text-2xl panel-type-2xl font-bold panel-weight-medium">
                                                    {step.value === null
                                                        ? "—"
                                                        : formatCount(step.value)}
                                                </p>
                                                <p className="mt-1 text-xs panel-type-xs text-gray-500 panel-text-secondary">
                                                    {sourceDescription}
                                                </p>
                                            </div>
                                        );
                                    })}
                                </div>

                                {(() => {
                                    const landingViews =
                                        data.pipeline.find(
                                            (step) => step.key === "landing_views"
                                        )?.value ?? null;
                                    const registerClicks =
                                        data.pipeline.find(
                                            (step) => step.key === "register_clicks"
                                        )?.value ?? null;
                                    const registrationComplete =
                                        data.pipeline.find(
                                            (step) => step.key === "registration_complete"
                                        )?.value ?? null;
                                    const step4 =
                                        data.pipeline.find(
                                            (step) => step.key === "step_4"
                                        )?.value ?? null;
                                    const step5 =
                                        data.pipeline.find(
                                            (step) => step.key === "step_5"
                                        )?.value ?? null;
                                    const activatedUsers =
                                        data.pipeline.find(
                                            (step) => step.key === "activated_users"
                                        )?.value ?? null;
                                    const landingToRegister = conversion(
                                        registerClicks,
                                        landingViews
                                    );
                                    const registrationToStep4 = conversion(
                                        step4,
                                        registrationComplete
                                    );
                                    const registrationToActivated = conversion(
                                        activatedUsers,
                                        registrationComplete
                                    );
                                    const estimatedLandingToActivated =
                                        landingToRegister !== null &&
                                        registrationToActivated !== null
                                            ? Number(
                                                  (
                                                      (landingToRegister *
                                                          registrationToActivated) /
                                                      100
                                                  ).toFixed(1)
                                              )
                                            : null;
                                    const summary = [
                                        {
                                            label:
                                                "Visualizações LP Únicas → Cliques Registrar Únicos",
                                            value: landingToRegister,
                                        },
                                        {
                                            label: "Registro completo → Passo 4",
                                            value: registrationToStep4,
                                        },
                                        {
                                            label: "Registro completo → Passo 5 (opcional)",
                                            value: conversion(step5, registrationComplete),
                                        },
                                        {
                                            label:
                                                "Registro completo → Usuário ativado",
                                            value: registrationToActivated,
                                        },
                                        {
                                            label:
                                                "Visualizações LP Únicas → Usuário ativado (estimado)",
                                            value: estimatedLandingToActivated,
                                        },
                                    ];

                                    return (
                                        <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                                            {summary.map((item) => (
                                                <div
                                                    key={item.label}
                                                    className="rounded-xl panel-radius-card border panel-control-border border-gray-200 panel-border-standard bg-gray-50 panel-bg-canvas p-4"
                                                >
                                                    <p className="text-xs panel-type-xs font-medium leading-5 text-gray-500 panel-text-secondary">
                                                        {item.label}
                                                    </p>
                                                    <p className="mt-1 text-xl panel-type-xl font-bold panel-weight-medium tabular-nums text-gray-950">
                                                        {item.value === null
                                                            ? "—"
                                                            : formatRatio(item.value)}
                                                    </p>
                                                </div>
                                            ))}
                                        </div>
                                    );
                                })()}

                                {!data.tracking.postHogAvailable && (
                                    <div className="mt-3 rounded-xl panel-radius-card border panel-control-border border-amber-200 bg-amber-50 p-4 text-sm panel-type-sm text-amber-900">
                                        Landing page, acesso ao cadastro e Blog precisam das variáveis
                                        do PostHog no cliente e de POSTHOG_PERSONAL_API_KEY e
                                        POSTHOG_PROJECT_ID no servidor.
                                    </div>
                                )}
                            </div>
                        </section>

                        <section>
                            <div className="mb-4 flex flex-col justify-between gap-3 sm:flex-row sm:items-end">
                                <div>
                                    <h2 className="text-xl panel-type-xl font-bold panel-weight-medium text-gray-900 panel-text-primary">
                                        Não ativaram
                                    </h2>
                                    <p className="mt-1 text-sm panel-type-sm text-gray-500 panel-text-secondary">
                                        Tiveram pedidos ou tentativas em apenas 1 dia diferente nos últimos 14 dias, independentemente do status.
                                    </p>
                                </div>
                                <Button
                                    onClick={openDidNotActivateBlast}
                                    disabled={!didNotActivateBlastRecipients.length}
                                >
                                    Ir para Blast
                                </Button>
                            </div>

                            <div className="grid gap-4 sm:grid-cols-2">
                                <MetricCard
                                    title="Usuários que não ativaram"
                                    value={formatCount(
                                        details?.didNotActivateUsers.length || 0
                                    )}
                                    description="Restaurantes com atividade de pedido em exatamente 1 dia nos últimos 30 dias."
                                    danger
                                />
                                <MetricCard
                                    title="Disponíveis para Blast"
                                    value={formatCount(
                                        didNotActivateBlastRecipients.length
                                    )}
                                    description="Possuem celular do responsável e ainda não receberam esta mesma mensagem neste mês."
                                />
                            </div>

                            <div className="mt-5 overflow-hidden rounded-2xl panel-radius-card border panel-control-border border-gray-200 panel-border-standard bg-white shadow-sm panel-surface-shadow">
                                <div className="border-b border-gray-200 panel-border-standard px-5 py-4">
                                    <h3 className="font-semibold panel-weight-medium text-gray-900 panel-text-primary">
                                        Usuários que não ativaram
                                    </h3>
                                </div>
                                {details?.didNotActivateUsers.length ? (
                                    <>
                                        <div className={styles.fitLegacyTable}>
                                            <table className="w-full text-left text-sm panel-type-sm">
                                                <thead className="border-b border-gray-200 panel-border-standard bg-gray-50 panel-bg-canvas text-xs panel-type-xs uppercase tracking-wide text-gray-500 panel-text-secondary">
                                                    <tr>
                                                        <th className="px-5 py-4 font-semibold panel-weight-medium">Restaurante</th>
                                                        <th className="px-5 py-4 font-semibold panel-weight-medium">Celular do responsável</th>
                                                        <th className="px-5 py-4 text-right font-semibold panel-weight-medium">Tentativas</th>
                                                        <th className="px-5 py-4 font-semibold panel-weight-medium">Última tentativa</th>
                                                    </tr>
                                                </thead>
                                                <tbody className="divide-y divide-gray-100">
                                                    {(showAllDidNotActivate
                                                        ? details.didNotActivateUsers
                                                        : details.didNotActivateUsers.slice(0, 10)
                                                    ).map((user) => (
                                                        <tr
                                                            key={user.restaurantId}
                                                            className="hover:bg-gray-50/70"
                                                        >
                                                            <td data-label="Restaurante" className="px-5 py-4 font-medium text-gray-900 panel-text-primary">
                                                                {user.restaurantName}
                                                            </td>
                                                            <td data-label="Celular do responsável" className="px-5 py-4 text-gray-600 panel-text-secondary">
                                                                {formatPhone(user.ownerPhone)}
                                                            </td>
                                                            <td data-label="Tentativas" className="px-5 py-4 text-right tabular-nums text-gray-700">
                                                                {formatCount(user.orderAttempts)}
                                                            </td>
                                                            <td data-label="Última tentativa" className="px-5 py-4 text-gray-600 panel-text-secondary">
                                                                {formatDateTime(user.lastOrderAt)}
                                                            </td>
                                                        </tr>
                                                    ))}
                                                </tbody>
                                            </table>
                                        </div>
                                        {details.didNotActivateUsers.length > 10 && (
                                            <div className="border-t border-gray-100 panel-border-standard p-3 text-center">
                                                <button
                                                    type="button"
                                                    onClick={() =>
                                                        setShowAllDidNotActivate(
                                                            (value) => !value
                                                        )
                                                    }
                                                    className="rounded-lg panel-radius-card px-4 py-2 text-sm panel-type-sm font-semibold panel-weight-medium text-brand panel-accent transition hover:bg-brand/5"
                                                >
                                                    {showAllDidNotActivate
                                                        ? "Mostrar menos"
                                                        : `Mostrar mais (${details.didNotActivateUsers.length - 10})`}
                                                </button>
                                            </div>
                                        )}
                                    </>
                                ) : (
                                    <div className="px-5 py-8 text-center text-sm panel-type-sm text-gray-400">
                                        Nenhum usuário nessa condição.
                                    </div>
                                )}
                            </div>
                        </section>

                        <section>
                            <div className="mb-4 flex flex-col justify-between gap-3 sm:flex-row sm:items-end">
                                <div>
                                    <h2 className="text-xl panel-type-xl font-bold panel-weight-medium text-gray-900 panel-text-primary">Abandono</h2>
                                    <p className="mt-1 text-sm panel-type-sm text-gray-500 panel-text-secondary">
                                        Situação calculada em relação ao fim do período selecionado e ao fim de cada intervalo do gráfico.
                                    </p>
                                </div>
                                <div className="flex w-fit rounded-xl panel-radius-card border panel-control-border border-gray-200 panel-border-standard bg-white p-1 shadow-sm panel-surface-shadow">
                                    <button
                                        type="button"
                                        onClick={() => setAbandonmentView("percentage")}
                                        className={`rounded-lg panel-radius-card px-4 py-2 text-sm panel-type-sm font-semibold panel-weight-medium transition ${
                                            abandonmentView === "percentage"
                                                ? "bg-gray-900 text-white"
                                                : "text-gray-500 panel-text-secondary hover:bg-gray-100"
                                        }`}
                                    >
                                        %
                                    </button>
                                    <button
                                        type="button"
                                        onClick={() => setAbandonmentView("absolute")}
                                        className={`rounded-lg panel-radius-card px-4 py-2 text-sm panel-type-sm font-semibold panel-weight-medium transition ${
                                            abandonmentView === "absolute"
                                                ? "bg-gray-900 text-white"
                                                : "text-gray-500 panel-text-secondary hover:bg-gray-100"
                                        }`}
                                    >
                                        Bruto
                                    </button>
                                </div>
                            </div>
                            <div className="grid gap-4 sm:grid-cols-2">
                                <MetricCard
                                    title="Usuários ativos abandonados"
                                    value={formatCount(
                                        data.cards.abandonedActiveUsers
                                    )}
                                    description="Tiveram pedidos concluídos em pelo menos 2 dias diferentes nos últimos 30 dias e nenhum dia com pedido concluído nos últimos 14 dias."
                                    danger
                                />
                                <MetricCard
                                    title="Usuários com clientes ativos abandonados"
                                    value={formatCount(
                                        data.cards.abandonedActiveCustomerUsers
                                    )}
                                    description="Atingiram quatro pedidos de clientes diferentes nos 30 dias anteriores e ficaram sete dias sem novos pedidos."
                                    danger
                                />
                            </div>

                            <div className="mt-5 overflow-hidden rounded-2xl panel-radius-card border panel-control-border border-gray-200 panel-border-standard bg-white shadow-sm panel-surface-shadow">
                                <div className="border-b border-gray-200 panel-border-standard px-5 py-4">
                                    <h3 className="font-semibold panel-weight-medium text-gray-900 panel-text-primary">
                                        Usuários ativos abandonados
                                    </h3>
                                </div>
                                {details?.abandonedUsers.length ? (
                                    <>
                                        <div className={styles.fitLegacyTable}>
                                            <table className="w-full text-left text-sm panel-type-sm">
                                                <thead className="border-b border-gray-200 panel-border-standard bg-gray-50 panel-bg-canvas text-xs panel-type-xs uppercase tracking-wide text-gray-500 panel-text-secondary">
                                                    <tr>
                                                        <th className="px-5 py-4 font-semibold panel-weight-medium">Restaurante</th>
                                                        <th className="px-5 py-4 font-semibold panel-weight-medium">Telefone</th>
                                                        <th className="px-5 py-4 font-semibold panel-weight-medium">Telefone loja</th>
                                                        <th className="px-5 py-4 text-right font-semibold panel-weight-medium">Pedidos</th>
                                                        <th className="px-5 py-4 text-right font-semibold panel-weight-medium">Clientes</th>
                                                        <th className="px-5 py-4 text-right font-semibold panel-weight-medium">GMV</th>
                                                        <th className="px-5 py-4 font-semibold panel-weight-medium">Último pedido</th>
                                                        <th className="px-5 py-4 text-right font-semibold panel-weight-medium">Contato</th>
                                                    </tr>
                                                </thead>
                                                <tbody className="divide-y divide-gray-100">
                                                    {(showAllAbandoned
                                                        ? details.abandonedUsers
                                                        : details.abandonedUsers.slice(0, 10)
                                                    ).map((user) => {
                                                        const whatsappNumber =
                                                            normalizeWhatsappNumber(user.phone) ||
                                                            normalizeWhatsappNumber(user.storeWhatsapp);
                                                        return (
                                                            <tr
                                                                key={user.accountId}
                                                                className="hover:bg-gray-50/70"
                                                            >
                                                                <td data-label="Restaurante" className="px-5 py-4 font-medium text-gray-900 panel-text-primary">
                                                                    <span className="inline-flex items-center gap-2">
                                                                        {user.activeCustomerAbandoned && (
                                                                            <span className="text-base panel-type-base text-amber-500">★</span>
                                                                        )}
                                                                        {user.restaurantName}
                                                                    </span>
                                                                </td>
                                                                <td data-label="Telefone" className="px-5 py-4 text-gray-600 panel-text-secondary">
                                                                    {formatPhone(user.phone)}
                                                                </td>
                                                                <td data-label="Telefone loja" className="px-5 py-4 text-gray-600 panel-text-secondary">
                                                                    {formatPhone(user.storeWhatsapp)}
                                                                </td>
                                                                <td data-label="Pedidos" className="px-5 py-4 text-right tabular-nums text-gray-700">
                                                                    {formatCount(user.last30DaysOrders)}
                                                                </td>
                                                                <td data-label="Clientes" className="px-5 py-4 text-right tabular-nums text-gray-700">
                                                                    {formatCount(user.last30DaysCustomers)}
                                                                </td>
                                                                <td data-label="GMV" className="px-5 py-4 text-right font-semibold panel-weight-medium tabular-nums text-gray-900 panel-text-primary">
                                                                    {formatCurrencyFromCents(user.last30DaysGmvCents)}
                                                                </td>
                                                                <td data-label="Último pedido" className="px-5 py-4 text-gray-600 panel-text-secondary">
                                                                    {formatDateTime(user.lastOrderAt)}
                                                                </td>
                                                                <td data-label="Contato" className="px-5 py-4 text-right">
                                                                    <button
                                                                        type="button"
                                                                        disabled={!whatsappNumber}
                                                                        onClick={() => {
                                                                            if (!whatsappNumber) return;
                                                                            const message = `Olá, sou o João do iMenu, entrando em contato por causa do ${formatRestaurantNameForMessage(user.restaurantName)}.\n\nNotamos que não estão tendo pedidos recentemente. Podemos auxiliar com algo?`;
                                                                            window.open(
                                                                                `https://wa.me/${whatsappNumber}?text=${encodeURIComponent(message)}`,
                                                                                "_blank",
                                                                                "noopener,noreferrer"
                                                                            );
                                                                        }}
                                                                        className="rounded-lg panel-radius-card bg-green-600 px-3 py-2 text-xs panel-type-xs font-semibold panel-weight-medium text-white transition hover:bg-green-700 disabled:cursor-not-allowed disabled:bg-gray-200 disabled:text-gray-400"
                                                                    >
                                                                        WhatsApp
                                                                    </button>
                                                                </td>
                                                            </tr>
                                                        );
                                                    })}
                                                </tbody>
                                            </table>
                                        </div>
                                        {details.abandonedUsers.length > 10 && (
                                            <div className="border-t border-gray-100 panel-border-standard p-3 text-center">
                                                <button
                                                    type="button"
                                                    onClick={() => setShowAllAbandoned((value) => !value)}
                                                    className="rounded-lg panel-radius-card px-4 py-2 text-sm panel-type-sm font-semibold panel-weight-medium text-brand panel-accent transition hover:bg-brand/5"
                                                >
                                                    {showAllAbandoned
                                                        ? "Mostrar menos"
                                                        : `Mostrar mais (${details.abandonedUsers.length - 10})`}
                                                </button>
                                            </div>
                                        )}
                                    </>
                                ) : (
                                    <div className="px-5 py-8 text-center text-sm panel-type-sm text-gray-400">
                                        Nenhum usuário ativo abandonado.
                                    </div>
                                )}
                            </div>

                            <div className="mt-5 grid gap-5 xl:grid-cols-2">
                                <MetricChart
                                    title="Usuários ativos abandonados"
                                    series={
                                        abandonmentView === "percentage"
                                            ? data.abandonmentRates.activeUsers
                                            : data.series.abandonedActiveUsers
                                    }
                                    color="#dc2626"
                                    percentage={abandonmentView === "percentage"}
                                />
                                <MetricChart
                                    title="Usuários com clientes ativos abandonados"
                                    series={
                                        abandonmentView === "percentage"
                                            ? data.abandonmentRates.activeCustomerUsers
                                            : data.series.abandonedActiveCustomerUsers
                                    }
                                    color="#ea580c"
                                    percentage={abandonmentView === "percentage"}
                                />
                            </div>
                        </section>

                        <section>
                            <SectionHeading
                                title="Consumidor"
                                description="Funil do consumidor no período selecionado, do cardápio até a criação do pedido."
                            />
                            <ConsumerPipelineCard
                                steps={data.consumerPipeline.map((step) => {
                                    if (step.key !== "ordered") return step;

                                    const postHogOrdered =
                                        details?.funnelSummary.orderedConsumers ?? null;
                                    const orderedConsumers =
                                        postHogOrdered ?? step.value;
                                    const paymentStarted =
                                        data.consumerPipeline.find(
                                            (item) => item.key === "payment_started"
                                        )?.value ?? null;

                                    return {
                                        ...step,
                                        value: orderedConsumers,
                                        secondaryValue:
                                            postHogOrdered !== null
                                                ? step.value
                                                : null,
                                        conversion: conversion(
                                            orderedConsumers,
                                            paymentStarted
                                        ),
                                        available:
                                            postHogOrdered !== null || step.available,
                                        note:
                                            postHogOrdered !== null
                                                ? null
                                                : step.note,
                                    };
                                })}
                                postHogAvailable={
                                    data.tracking.postHogAvailable
                                }
                            />
                        </section>

                        <section>
                            <SectionHeading
                                title="Uso do cardápio ao longo do tempo"
                                description={`Métricas agrupadas por ${
                                    data.range.bucket === "week" ? "semana" : "dia"
                                } no período selecionado.`}
                            />
                            <div className="grid gap-5 xl:grid-cols-2">
                                <MetricChart
                                    title="Visualizações do cardápio"
                                    series={data.consumerTimeline.menuViews}
                                    color="#f14400"
                                />
                                <MetricChart
                                    title="Adições ao carrinho"
                                    series={data.consumerTimeline.cartAdds}
                                    color="#2563eb"
                                />
                                <MetricChart
                                    title="Preço médio do carrinho"
                                    series={data.consumerTimeline.averageCartCents}
                                    color="#16a34a"
                                    currency
                                />
                                <MetricChart
                                    title="Pedidos"
                                    series={data.consumerTimeline.orders}
                                    color="#1d1d1d"
                                />
                            </div>
                        </section>

                        <SalesRankingSection range={range} />

                        <section>
                            <SectionHeading
                                title="Traffic"
                                description="Visitantes únicos que saíram de cada página de conteúdo para a página inicial no período selecionado."
                            />
                            <div className="mb-5 grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
                                <MetricCard
                                    title="Visualizações nas páginas do blog"
                                    value={
                                        data.tracking.blogViews === null
                                            ? "—"
                                            : formatCount(data.tracking.blogViews)
                                    }
                                    description={
                                        data.tracking.postHogAvailable
                                            ? "Soma das visualizações de /blog e de todas as páginas abaixo de /blog no período selecionado. Pageviews registrados pelo PostHog."
                                            : "Soma das visualizações de /blog e de todas as páginas abaixo de /blog no período selecionado. Aguardando a conexão de leitura com o PostHog."
                                    }
                                />
                                <MetricCard
                                    title="Visualizações no app"
                                    value={
                                        details?.trafficSummary.appViews == null
                                            ? "—"
                                            : formatCount(details.trafficSummary.appViews)
                                    }
                                    description="Pageviews nas páginas públicas do iMenu no período selecionado, excluindo landing page, painel, cardápios de restaurantes e rotas internas."
                                />
                                <MetricCard
                                    title="Visualizações da landing page"
                                    value={
                                        details?.trafficSummary.landingViews == null
                                            ? "—"
                                            : formatCount(details.trafficSummary.landingViews)
                                    }
                                    description="Pageviews da página inicial no período selecionado, registrados pelo PostHog."
                                />
                            </div>
                            <div className="overflow-hidden rounded-2xl panel-radius-card border panel-control-border border-gray-200 panel-border-standard bg-white shadow-sm panel-surface-shadow">
                                <div className={styles.fitLegacyTable}>
                                    <table className="w-full text-left text-sm panel-type-sm">
                                        <thead className="border-b border-gray-200 panel-border-standard bg-gray-50 panel-bg-canvas text-xs panel-type-xs uppercase tracking-wide text-gray-500 panel-text-secondary">
                                            <tr>
                                                <th className="px-5 py-4 font-semibold panel-weight-medium">Página</th>
                                                <th className="px-5 py-4 font-semibold panel-weight-medium">Tipo</th>
                                                <th className="px-5 py-4 text-right font-semibold panel-weight-medium">Visitantes</th>
                                                <th className="px-5 py-4 text-right font-semibold panel-weight-medium">Foram ao index</th>
                                                <th className="px-5 py-4 text-right font-semibold panel-weight-medium">Taxa</th>
                                            </tr>
                                        </thead>
                                        <tbody className="divide-y divide-gray-100">
                                            {data.traffic.pages.map((page) => (
                                                <tr key={page.path} className="hover:bg-gray-50/70">
                                                    <td data-label="Página" className="px-5 py-4">
                                                        <a
                                                            href={page.path}
                                                            target="_blank"
                                                            rel="noreferrer"
                                                            className="font-medium text-gray-900 panel-text-primary hover:text-brand hover:underline"
                                                        >
                                                            {page.path}
                                                        </a>
                                                        <p className="mt-1 text-xs panel-type-xs text-gray-500 panel-text-secondary">{page.label}</p>
                                                    </td>
                                                    <td data-label="Tipo" className="px-5 py-4 text-gray-600 panel-text-secondary">{page.kind}</td>
                                                    <td data-label="Visitantes" className="px-5 py-4 text-right tabular-nums text-gray-700">
                                                        {data.traffic.available ? formatCount(page.visitors) : "—"}
                                                    </td>
                                                    <td data-label="Foram ao index" className="px-5 py-4 text-right tabular-nums text-gray-700">
                                                        {data.traffic.available ? formatCount(page.homeVisitors) : "—"}
                                                    </td>
                                                    <td data-label="Taxa" className="px-5 py-4 text-right">
                                                        <span className="inline-flex min-w-16 justify-center rounded-full bg-brand/10 px-3 py-1 font-semibold panel-weight-medium tabular-nums text-brand panel-accent">
                                                            {data.traffic.available ? formatRatio(page.ratio) : "—"}
                                                        </span>
                                                    </td>
                                                </tr>
                                            ))}
                                        </tbody>
                                    </table>
                                </div>
                                {!data.traffic.available && (
                                    <div className="border-t border-amber-200 bg-amber-50 p-4 text-sm panel-type-sm text-amber-900">
                                        A leitura exige POSTHOG_PERSONAL_API_KEY e POSTHOG_PROJECT_ID no servidor.
                                    </div>
                                )}
                                {data.traffic.available && (
                                    <div className="border-t border-gray-200 panel-border-standard bg-gray-50 panel-bg-canvas p-4 text-xs panel-type-xs leading-5 text-gray-500 panel-text-secondary">
                                        Taxa = visitantes únicos que clicaram para ir ao index ÷ visitantes únicos da página. O histórico começa após a publicação deste rastreamento.
                                    </div>
                                )}
                            </div>
                        </section>

                        {details?.qrTable && (
                            <section>
                                <SectionHeading
                                    title="QR Code Mesa"
                                    description="Conversão do iMenu QR Code Mesa e restaurantes com acesso ativo. Compras são confirmações registradas no banco."
                                />

                                <div className="grid gap-5 xl:grid-cols-2">
                                    <QrTableFunnelCard
                                        title="Onboarding"
                                        steps={[
                                            {
                                                label: "Antes de começar",
                                                value: details.qrTable.onboarding.viewed,
                                            },
                                            {
                                                label: "Selecionaram QR Code Mesa",
                                                value: details.qrTable.onboarding.selected,
                                            },
                                            {
                                                label: "Abriram Saiba mais",
                                                value: details.qrTable.onboarding.learnMore,
                                                conversionBase: details.qrTable.onboarding.viewed,
                                                conversionLabel: "de Antes de começar",
                                            },
                                            {
                                                label: "Compraram",
                                                value: details.qrTable.onboarding.purchased,
                                                conversionBase: details.qrTable.onboarding.viewed,
                                                conversionLabel: "de Antes de começar",
                                            },
                                            {
                                                label: "Passo 1",
                                                value:
                                                    data.pipeline.find(
                                                        (step) => step.key === "step_1"
                                                    )?.value ?? null,
                                                conversionBase: details.qrTable.onboarding.viewed,
                                                conversionLabel: "de Antes de começar",
                                            },
                                        ]}
                                    />
                                    <QrTableFunnelCard
                                        title="Mesas e Configurações"
                                        steps={[
                                            {
                                                label: "Acessaram Mesas/Configurações",
                                                value: details.qrTable.management.viewed,
                                            },
                                            {
                                                label: "Abriram Saiba mais",
                                                value: details.qrTable.management.learnMore,
                                            },
                                            {
                                                label: "Compraram",
                                                value: details.qrTable.management.purchased,
                                            },
                                        ]}
                                    />
                                </div>

                                <div className="mt-5 overflow-hidden rounded-2xl panel-radius-card border panel-control-border border-gray-200 panel-border-standard bg-white shadow-sm panel-surface-shadow">
                                    <div className="border-b border-gray-200 panel-border-standard px-5 py-4">
                                        <h3 className="font-semibold panel-weight-medium text-gray-900 panel-text-primary">
                                            Restaurantes ativos
                                        </h3>
                                    </div>
                                    {details.qrTable.buyers.length ? (
                                        <div className={styles.fitLegacyTable}>
                                            <table className="w-full text-left text-sm panel-type-sm">
                                                <thead className="border-b border-gray-200 panel-border-standard bg-gray-50 panel-bg-canvas text-xs panel-type-xs uppercase tracking-wide text-gray-500 panel-text-secondary">
                                                    <tr>
                                                        <th className="px-5 py-4 font-semibold panel-weight-medium">Restaurante</th>
                                                        <th className="px-5 py-4 font-semibold panel-weight-medium">Cardápio</th>
                                                        <th className="px-5 py-4 font-semibold panel-weight-medium">Origem</th>
                                                        <th className="px-5 py-4 font-semibold panel-weight-medium">Ativado em</th>
                                                        <th className="px-5 py-4 text-right font-semibold panel-weight-medium">Mesas</th>
                                                        <th className="px-5 py-4 font-semibold panel-weight-medium">Situação</th>
                                                    </tr>
                                                </thead>
                                                <tbody className="divide-y divide-gray-100">
                                                    {details.qrTable.buyers.map((buyer) => (
                                                        <tr key={buyer.restaurantId} className="hover:bg-gray-50/70">
                                                            <td data-label="Restaurante" className="px-5 py-4 font-medium text-gray-900 panel-text-primary">
                                                                {buyer.restaurantName}
                                                            </td>
                                                            <td data-label="Cardápio" className="px-5 py-4 text-gray-600 panel-text-secondary">
                                                                {buyer.domain || (buyer.slug ? `imenuapp.com.br/${buyer.slug}` : "—")}
                                                            </td>
                                                            <td data-label="Origem" className="px-5 py-4 text-gray-600 panel-text-secondary">
                                                                {qrTableSourceLabel(buyer.source)}
                                                            </td>
                                                            <td data-label="Ativado em" className="px-5 py-4 text-gray-600 panel-text-secondary">
                                                                {formatDateTime(buyer.activatedAt)}
                                                            </td>
                                                            <td data-label="Mesas" className="px-5 py-4 text-right tabular-nums text-gray-700">
                                                                {formatCount(buyer.tableCount)}
                                                            </td>
                                                            <td data-label="Situação" className="px-5 py-4">
                                                                <span className="inline-flex rounded-full bg-green-100 px-3 py-1 text-xs panel-type-xs font-semibold panel-weight-medium text-green-800">
                                                                    {qrTableStatusLabel(buyer.status)}
                                                                </span>
                                                            </td>
                                                        </tr>
                                                    ))}
                                                </tbody>
                                            </table>
                                        </div>
                                    ) : (
                                        <div className="px-5 py-8 text-center text-sm panel-type-sm text-gray-400">
                                            Nenhum restaurante ativo.
                                        </div>
                                    )}
                                </div>
                            </section>
                        )}
                    </>
                ) : null}
            </div>
        </main>
    );
}

