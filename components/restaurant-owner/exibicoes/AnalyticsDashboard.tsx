"use client";

import { CARD_AT_DELIVERY_LABELS } from "@/lib/payments/deliveryMethods";
import { useEffect, useMemo, useState } from "react";
import {
    ArcElement,
    BarElement,
    CategoryScale,
    Chart as ChartJS,
    Legend,
    LinearScale,
    LineElement,
    Filler,
    PointElement,
    Tooltip,
    type TooltipItem,
} from "chart.js";
import { Bar, Doughnut, Line } from "react-chartjs-2";

import Pagination from "@/components/ui/Pagination";
import { getLocalAnalyticsDemo } from "@/lib/analytics/demo";
import Card from "@/components/ui/Card";
import PanelFeatureCallout from "@/components/ui/PanelFeatureCallout";
import { PanelIcon } from "@/components/ui/PanelIcon";
import { Wallet, ShoppingBag, Receipt, CircleX } from "lucide-react";
import ListLoader from "@/components/ui/ListLoader";
import CategoryCombinationSelector from "@/components/restaurant-owner/exibicoes/CategoryCombinationSelector";
import {
    CHART_BRAND,
    CHART_CATEGORY_AXIS,
    CHART_VALUE_AXIS,
    CHART_LEGEND,
    STANDARD_CHART_TOOLTIP,
    createBrandAreaGradient,
} from "@/components/restaurant-owner/exibicoes/chartStyles";
import { supabase } from "@/lib/database/supabaseClient";

ChartJS.register(
    ArcElement,
    BarElement,
    CategoryScale,
    LinearScale,
    LineElement,
    Filler,
    PointElement,
    Tooltip,
    Legend
);

type Summary = {
    revenueCents: number;
    createdOrders: number;
    completedOrders: number;
    averageTicketCents: number;
    deliveryRate: number;
    averageDeliveryFeeCents: number;
    cancellationRate: number;
    averageItemsPerOrder: number;
    couponRate: number;
};

type SeriesPoint = {
    date: string;
    orders: number;
};

type RevenuePoint = SeriesPoint & {
    revenueCents: number;
};

type Distribution = {
    key: string;
    orders: number;
    percentage: number;
};

type ItemMetric = {
    name: string;
    quantity: number;
    revenueCents: number;
};

type CategoryMetric = {
    name: string;
    orders: number;
    quantity: number;
};

type CategoryPairMetric = {
    firstCategory: string;
    secondCategory: string;
    orders: number;
    rate: number;
};

type Payload = {
    summary: Summary;
    revenueSeries: RevenuePoint[];
    orderSeries: SeriesPoint[];
    paymentTypes: Distribution[];
    fulfillment: Distribution[];
    hourlyOrders: { hour: number; orders: number }[];
    items: ItemMetric[];
    categories: CategoryMetric[];
    categoryPairs: CategoryPairMetric[];
    consumer: {
        postHogAvailable: boolean;
        series: {
            date: string;
            menuViews: number;
            averageCartCents: number;
        }[];
    };
};

const ITEMS_PER_PAGE = 6;
const DARK = "#1d1d1d";
const CHART_COLORS = [CHART_BRAND, DARK, "#626973", "#3b82f6", "#236639", "#a855f7"];

function formatCurrency(cents: number): string {
    return (cents / 100).toLocaleString("pt-BR", {
        style: "currency",
        currency: "BRL",
    });
}

function formatDate(date: string): string {
    const [year, month, day] = date.split("-").map(Number);
    return new Date(year, month - 1, day).toLocaleDateString("pt-BR", {
        day: "2-digit",
        month: "2-digit",
    });
}

function formatPercent(value: number): string {
    return `${value.toLocaleString("pt-BR", {
        maximumFractionDigits: 1,
    })}%`;
}

function integerTick(value: string | number): string {
    const number = Number(value);
    return Number.isInteger(number) ? number.toLocaleString("pt-BR") : "";
}

function paymentLabel(value: string): string {
    const labels: Record<string, string> = {
        pix: "Pix online",
        "pix-entrega": "Pix na entrega",
        dinheiro: "Dinheiro",
        "trazer-maquininha": "Cartão na entrega",
        ...CARD_AT_DELIVERY_LABELS,
        cartao: "Cartão",
        unknown: "Não informado",
    };
    return labels[value] || value;
}

function fulfillmentLabel(value: string): string {
    if (value === "delivery") return "Entrega";
    if (value === "pickup") return "Retirada";
    return "Não informado";
}

function getDateKeys(startDate: string, endDate: string): string[] {
    const [startYear, startMonth, startDay] = startDate.split("-").map(Number);
    const [endYear, endMonth, endDay] = endDate.split("-").map(Number);
    const current = new Date(startYear, startMonth - 1, startDay);
    const end = new Date(endYear, endMonth - 1, endDay);
    const dates: string[] = [];

    while (current <= end) {
        const year = current.getFullYear();
        const month = String(current.getMonth() + 1).padStart(2, "0");
        const day = String(current.getDate()).padStart(2, "0");
        dates.push(`${year}-${month}-${day}`);
        current.setDate(current.getDate() + 1);
    }

    return dates;
}

function MetricCard({
    label,
    value,
    helper,
    icon,
    featured = false,
}: {
    label: string;
    value: string;
    helper?: string;
    icon?: typeof Wallet;
    featured?: boolean;
}) {
    return (
        <Card className={`min-w-0 !p-3 sm:!p-4 ${featured ? "!border-[#f3d7c7] !shadow-none bg-[linear-gradient(120deg,#fff1ea,#fffaf7)]" : ""}`}>
            <div className="flex items-center gap-2">
                {icon && <span className="flex size-7 shrink-0 items-center justify-center rounded-lg bg-brand/10 text-[#c43700]"><PanelIcon icon={icon} aria-hidden="true" /></span>}
                <p className="text-sm panel-type-sm font-medium text-gray-600 panel-text-secondary">{label}</p>
            </div>
            <p className={`mt-3 break-words font-semibold tabular-nums tracking-tight text-gray-900 panel-text-primary ${featured ? "text-2xl sm:text-3xl" : "text-xl sm:text-2xl"}`}>{value}</p>
            {helper && <p className="mt-1 text-xs panel-type-xs text-gray-500 panel-text-secondary">{helper}</p>}
        </Card>
    );
}

function EmptyChart({ text = "Nenhum dado no período." }: { text?: string }) {
    return (
        <div className="flex h-full items-center justify-center text-center text-sm panel-type-sm text-gray-400">
            {text}
        </div>
    );
}

export default function AnalyticsDashboard({
    restaurantId,
    startDate,
    endDate,
}: {
    restaurantId: string;
    startDate: string;
    endDate: string;
}) {
    const [data, setData] = useState<Payload | null>(null);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState("");
    const [itemPage, setItemPage] = useState(0);

    useEffect(() => {
        const controller = new AbortController();

        const getAccessToken = async (forceRefresh = false) => {
            if (forceRefresh) {
                const {
                    data: { session },
                    error: refreshError,
                } = await supabase.auth.refreshSession();

                if (refreshError || !session?.access_token) return null;
                return session.access_token;
            }

            const {
                data: { session },
                error: sessionError,
            } = await supabase.auth.getSession();

            if (sessionError || !session?.access_token) return null;

            const expiresAt = session.expires_at
                ? session.expires_at * 1000
                : null;

            if (expiresAt && expiresAt <= Date.now() + 30_000) {
                return getAccessToken(true);
            }

            return session.access_token;
        };

        const requestAnalytics = (accessToken: string) =>
            fetch(
                `/api/restaurants/${restaurantId}/analytics?from=${encodeURIComponent(
                    startDate
                )}&to=${encodeURIComponent(endDate)}`,
                {
                    headers: { Authorization: `Bearer ${accessToken}` },
                    cache: "no-store",
                    signal: controller.signal,
                }
            );

        const load = async () => {
            setLoading(true);
            setError("");
            setItemPage(0);

            try {
                const demo = getLocalAnalyticsDemo(startDate, endDate);
                if (demo) { setData(demo.analytics); return; }
                let accessToken = await getAccessToken();
                if (!accessToken) {
                    throw new Error(
                        "Faça login novamente para carregar o Analytics."
                    );
                }

                let response = await requestAnalytics(accessToken);
                if (response.status === 401) {
                    accessToken = await getAccessToken(true);
                    if (!accessToken) {
                        throw new Error("Sua sessão expirou. Entre novamente.");
                    }
                    response = await requestAnalytics(accessToken);
                }

                const payload = (await response.json()) as Payload & {
                    error?: string;
                };

                if (!response.ok) {
                    throw new Error(
                        payload.error ||
                            "Não foi possível carregar o Analytics."
                    );
                }

                setData(payload);
            } catch (caught) {
                if (
                    caught instanceof DOMException &&
                    caught.name === "AbortError"
                ) {
                    return;
                }
                setError(
                    caught instanceof Error
                        ? caught.message
                        : "Não foi possível carregar o Analytics."
                );
            } finally {
                if (!controller.signal.aborted) setLoading(false);
            }
        };

        void load();
        return () => controller.abort();
    }, [restaurantId, startDate, endDate]);

    const itemPages = data
        ? Math.max(1, Math.ceil(data.items.length / ITEMS_PER_PAGE))
        : 1;
    const visibleItems = data?.items.slice(
        itemPage * ITEMS_PER_PAGE,
        itemPage * ITEMS_PER_PAGE + ITEMS_PER_PAGE
    );

    const hourlyOrders = useMemo(() => {
        const byHour = new Map(
            (data?.hourlyOrders || []).map((item) => [item.hour, item.orders])
        );
        return Array.from({ length: 24 }, (_, hour) => ({
            hour,
            orders: byHour.get(hour) || 0,
        }));
    }, [data?.hourlyOrders]);

    const dateKeys = useMemo(
        () => getDateKeys(startDate, endDate),
        [startDate, endDate]
    );

    const normalizedRevenueSeries = useMemo(() => {
        const byDate = new Map(
            (data?.revenueSeries || []).map((point) => [point.date, point])
        );
        return dateKeys.map((date) => ({
            date,
            revenueCents: byDate.get(date)?.revenueCents || 0,
            orders: byDate.get(date)?.orders || 0,
        }));
    }, [data?.revenueSeries, dateKeys]);

    const normalizedOrderSeries = useMemo(() => {
        const byDate = new Map(
            (data?.orderSeries || []).map((point) => [point.date, point.orders])
        );
        return dateKeys.map((date) => ({
            date,
            orders: byDate.get(date) || 0,
        }));
    }, [data?.orderSeries, dateKeys]);

    const consumerAvailable = data?.consumer.postHogAvailable === true;
    const normalizedConsumerSeries = useMemo(() => {
        if (!data?.consumer.postHogAvailable) return [];
        const byDate = new Map(data.consumer.series.map((point) => [point.date, point]));
        return dateKeys.map((date) => ({
            date,
            menuViews: byDate.get(date)?.menuViews ?? 0,
            averageCartCents: byDate.get(date)?.averageCartCents ?? null,
        }));
    }, [data?.consumer, dateKeys]);

    if (loading && !data) {
        return (
            <Card className="min-w-0">
                <ListLoader lines={7} />
            </Card>
        );
    }

    if (error && !data) {
        return (
            <Card className="border-red-200 bg-red-50">
                <p className="text-center text-red-600">{error}</p>
            </Card>
        );
    }

    if (!data) return null;

    const revenueChart = {
        labels: normalizedRevenueSeries.map((point) => formatDate(point.date)),
        datasets: [
            {
                label: "Faturamento",
                data: normalizedRevenueSeries.map(
                    (point) => point.revenueCents / 100
                ),
                fill: true,
                borderColor: CHART_BRAND,
                backgroundColor: createBrandAreaGradient,
                tension: 0.35,
                borderWidth: 2.5,
                pointRadius: normalizedOrderSeries.length === 1 ? 3 : 0,
                pointHoverRadius: 5,
                pointHitRadius: 14,
                pointHoverBackgroundColor: CHART_BRAND,
                pointHoverBorderColor: "#ffffff",
                pointHoverBorderWidth: 2,
            },
        ],
    };

    const consumerAccessChart = {
        labels: normalizedConsumerSeries.map((point) => formatDate(point.date)),
        datasets: [
            {
                label: "Acessos",
                data: normalizedConsumerSeries.map((point) => point.menuViews),
                borderColor: CHART_BRAND,
                backgroundColor: CHART_BRAND,
                tension: 0.3,
                borderWidth: 2,
                pointRadius: normalizedOrderSeries.length === 1 ? 3 : 0,
                pointHoverRadius: 4,
                pointHitRadius: 12,
            },
        ],
    };

    const averageCartChart = {
        labels: normalizedConsumerSeries.map((point) => formatDate(point.date)),
        datasets: [
            {
                label: "Carrinho médio",
                data: normalizedConsumerSeries.map((point) =>
                    point.averageCartCents === null
                        ? null
                        : point.averageCartCents / 100
                ),
                borderColor: DARK,
                backgroundColor: DARK,
                tension: 0.3,
                borderWidth: 2,
                pointRadius: normalizedOrderSeries.length === 1 ? 3 : 0,
                pointHoverRadius: 4,
                pointHitRadius: 12,
            },
        ],
    };

    const orderChart = {
        labels: normalizedOrderSeries.map((point) => formatDate(point.date)),
        datasets: [
            {
                label: "Pedidos criados",
                data: normalizedOrderSeries.map((point) => point.orders),
                borderColor: CHART_BRAND,
                backgroundColor: CHART_BRAND,
                tension: 0.3,
                borderWidth: 2,
                pointRadius: normalizedOrderSeries.length === 1 ? 3 : 0,
                pointHoverRadius: 4,
                pointHitRadius: 12,
            },
        ],
    };

    const paymentChart = {
        labels: data.paymentTypes.map((item) => `${paymentLabel(item.key)} · ${formatPercent(item.percentage)}`),
        datasets: [
            {
                data: data.paymentTypes.map((item) => item.orders),
                backgroundColor: data.paymentTypes.map(
                    (_, index) => CHART_COLORS[index % CHART_COLORS.length]
                ),
                borderColor: "#ffffff",
                borderWidth: 2,
                hoverOffset: 6,
            },
        ],
    };

    const fulfillmentChart = {
        labels: data.fulfillment.map((item) => `${fulfillmentLabel(item.key)} · ${formatPercent(item.percentage)}`),
        datasets: [
            {
                data: data.fulfillment.map((item) => item.orders),
                backgroundColor: data.fulfillment.map(
                    (_, index) => CHART_COLORS[index % CHART_COLORS.length]
                ),
                borderColor: "#ffffff",
                borderWidth: 2,
                hoverOffset: 6,
            },
        ],
    };

    const hourlyChart = {
        labels: hourlyOrders.map(
            (item) => `${String(item.hour).padStart(2, "0")}h`
        ),
        datasets: [
            {
                label: "Pedidos",
                data: hourlyOrders.map((item) => item.orders),
                backgroundColor: CHART_BRAND,
                borderRadius: 4,
                maxBarThickness: 28,
            },
        ],
    };

    const peakOrders = Math.max(0, ...hourlyOrders.map((item) => item.orders));
    const peakHours = hourlyOrders.filter((item) => item.orders === peakOrders && peakOrders > 0).map((item) => `${String(item.hour).padStart(2, "0")}h`);
    const visibleCategories = data.categories.slice(0, 12);
    const categoryChart = {
        labels: visibleCategories.map((item) => item.name),
        datasets: [
            {
                label: "Pedidos",
                data: visibleCategories.map((item) => item.orders),
                backgroundColor: CHART_BRAND,
                borderRadius: 4,
                maxBarThickness: 28,
            },
        ],
    };

    const categoryPairChart = {
        labels: data.categoryPairs.map(
            (item) => `${item.firstCategory} + ${item.secondCategory}`
        ),
        datasets: [
            {
                label: "% dos pedidos",
                data: data.categoryPairs.map((item) => item.rate),
                backgroundColor: DARK,
                borderRadius: 4,
                maxBarThickness: 28,
            },
        ],
    };

    const lineBase = {
        responsive: true,
        maintainAspectRatio: false,
        interaction: { mode: "index" as const, intersect: false },
        plugins: { legend: { display: false } },
    };

    const revenueLineOptions = {
        ...lineBase,
        plugins: {
            legend: { display: false },
            tooltip: {
                ...STANDARD_CHART_TOOLTIP,
                callbacks: {
                    label: (context: TooltipItem<"line">) =>
                        `Faturamento: ${formatCurrency(
                            Number(context.raw) * 100
                        )}`,
                    afterBody: (items: TooltipItem<"line">[]) => {
                        const point =
                            normalizedRevenueSeries[items[0]?.dataIndex];
                        return point
                            ? [
                                  `Pedidos concluídos: ${point.orders.toLocaleString(
                                      "pt-BR"
                                  )}`,
                              ]
                            : [];
                    },
                },
            },
        },
        scales: {
            x: CHART_CATEGORY_AXIS,
            y: {
                ...CHART_VALUE_AXIS,
                ticks: {
                    ...CHART_VALUE_AXIS.ticks,
                    callback: (value: string | number) =>
                        formatCurrency(Number(value) * 100),
                },
            },
        },
    };

    const accessLineOptions = {
        ...lineBase,
        plugins: {
            legend: { display: false },
            tooltip: {
                ...STANDARD_CHART_TOOLTIP,
                callbacks: {
                    label: (context: TooltipItem<"line">) =>
                        `Acessos: ${Number(context.raw).toLocaleString(
                            "pt-BR"
                        )}`,
                },
            },
        },
        scales: {
            x: CHART_CATEGORY_AXIS,
            y: {
                ...CHART_VALUE_AXIS,
                ticks: { ...CHART_VALUE_AXIS.ticks, precision: 0, callback: integerTick },
            },
        },
    };

    const cartLineOptions = {
        ...lineBase,
        plugins: {
            legend: { display: false },
            tooltip: {
                ...STANDARD_CHART_TOOLTIP,
                callbacks: {
                    label: (context: TooltipItem<"line">) =>
                        context.raw === null
                            ? "Carrinho médio: sem valor"
                            : `Carrinho médio: ${formatCurrency(
                                  Number(context.raw) * 100
                              )}`,
                },
            },
        },
        scales: {
            x: CHART_CATEGORY_AXIS,
            y: {
                ...CHART_VALUE_AXIS,
                ticks: {
                    ...CHART_VALUE_AXIS.ticks,
                    callback: (value: string | number) =>
                        formatCurrency(Number(value) * 100),
                },
            },
        },
    };

    const ordersLineOptions = {
        ...lineBase,
        plugins: {
            legend: { display: false },
            tooltip: {
                ...STANDARD_CHART_TOOLTIP,
                callbacks: {
                    label: (context: TooltipItem<"line">) =>
                        `Pedidos criados: ${Number(
                            context.raw
                        ).toLocaleString("pt-BR")}`,
                },
            },
        },
        scales: {
            x: CHART_CATEGORY_AXIS,
            y: {
                ...CHART_VALUE_AXIS,
                ticks: { ...CHART_VALUE_AXIS.ticks, precision: 0, callback: integerTick },
            },
        },
    };

    const hourlyOptions = {
        responsive: true,
        maintainAspectRatio: false,
        plugins: {
            legend: { display: false },
            tooltip: {
                ...STANDARD_CHART_TOOLTIP,
                callbacks: {
                    label: (context: TooltipItem<"bar">) =>
                        `Pedidos: ${Number(context.raw).toLocaleString(
                            "pt-BR"
                        )}`,
                },
            },
        },
        scales: {
            x: CHART_CATEGORY_AXIS,
            y: {
                ...CHART_VALUE_AXIS,
                ticks: { ...CHART_VALUE_AXIS.ticks, precision: 0, callback: integerTick },
            },
        },
    };

    const categoryOptions = {
        responsive: true,
        maintainAspectRatio: false,
        indexAxis: "y" as const,
        plugins: {
            legend: { display: false },
            tooltip: {
                ...STANDARD_CHART_TOOLTIP,
                callbacks: {
                    label: (context: TooltipItem<"bar">) =>
                        `Pedidos: ${Number(context.raw).toLocaleString(
                            "pt-BR"
                        )}`,
                    afterBody: (items: TooltipItem<"bar">[]) => {
                        const category =
                            visibleCategories[items[0]?.dataIndex];
                        if (!category) return [];
                        const share =
                            data.summary.completedOrders > 0
                                ? (category.orders /
                                      data.summary.completedOrders) *
                                  100
                                : 0;
                        return [
                            `Itens vendidos: ${category.quantity.toLocaleString(
                                "pt-BR"
                            )}`,
                            `Presente em ${formatPercent(
                                share
                            )} dos pedidos concluídos`,
                        ];
                    },
                },
            },
        },
        scales: {
            y: { ...CHART_CATEGORY_AXIS, ticks: { ...CHART_CATEGORY_AXIS.ticks, autoSkip: false } },
            x: {
                ...CHART_VALUE_AXIS,
                ticks: { ...CHART_VALUE_AXIS.ticks, precision: 0, callback: integerTick },
            },
        },
    };

    const categoryPairOptions = {
        responsive: true,
        maintainAspectRatio: false,
        indexAxis: "y" as const,
        plugins: {
            legend: { display: false },
            tooltip: {
                ...STANDARD_CHART_TOOLTIP,
                callbacks: {
                    label: (context: TooltipItem<"bar">) => {
                        const pair = data.categoryPairs[context.dataIndex];
                        return pair
                            ? `Taxa: ${formatPercent(pair.rate)}`
                            : "";
                    },
                    afterBody: (items: TooltipItem<"bar">[]) => {
                        const pair = data.categoryPairs[items[0]?.dataIndex];
                        return pair
                            ? [
                                  `Pedidos com a combinação: ${pair.orders.toLocaleString(
                                      "pt-BR"
                                  )}`,
                                  `De ${data.summary.completedOrders.toLocaleString(
                                      "pt-BR"
                                  )} pedidos concluídos`,
                              ]
                            : [];
                    },
                },
            },
        },
        scales: {
            y: { ...CHART_CATEGORY_AXIS, ticks: { ...CHART_CATEGORY_AXIS.ticks, autoSkip: false } },
            x: {
                ...CHART_VALUE_AXIS,
                max: 100,
                ticks: {
                    ...CHART_VALUE_AXIS.ticks,
                    callback: (value: string | number) => `${Number(value)}%`,
                },
            },
        },
    };

    const paymentOptions = {
        responsive: true,
        cutout: "72%",
        maintainAspectRatio: false,
        plugins: {
            legend: CHART_LEGEND,
            tooltip: {
                ...STANDARD_CHART_TOOLTIP,
                callbacks: {
                    label: (context: TooltipItem<"doughnut">) => {
                        const item = data.paymentTypes[context.dataIndex];
                        return item
                            ? `${item.orders.toLocaleString(
                                  "pt-BR"
                              )} pedidos · ${formatPercent(item.percentage)}`
                            : "";
                    },
                },
            },
        },
    };

    const fulfillmentOptions = {
        responsive: true,
        cutout: "72%",
        maintainAspectRatio: false,
        plugins: {
            legend: CHART_LEGEND,
            tooltip: {
                ...STANDARD_CHART_TOOLTIP,
                callbacks: {
                    label: (context: TooltipItem<"doughnut">) => {
                        const item = data.fulfillment[context.dataIndex];
                        return item
                            ? `${item.orders.toLocaleString(
                                  "pt-BR"
                              )} pedidos · ${formatPercent(item.percentage)}`
                            : "";
                    },
                },
            },
        },
    };

    return (
        <div
            className={`space-y-6 panel-section-spacing ${
                loading ? "opacity-60" : "opacity-100"
            }`}
        >
            <section aria-label="Visão geral de vendas" className="space-y-4">
                <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
                    <MetricCard featured icon={Wallet} label="Faturamento" value={formatCurrency(data.summary.revenueCents)} helper="Pedidos concluídos" />
                    <MetricCard icon={ShoppingBag} label="Pedidos concluídos" value={data.summary.completedOrders.toLocaleString("pt-BR")} helper={`${data.summary.createdOrders.toLocaleString("pt-BR")} criados no período`} />
                    <MetricCard icon={Receipt} label="Ticket médio" value={data.summary.completedOrders > 0 ? formatCurrency(data.summary.averageTicketCents) : "—"} />
                    <MetricCard icon={CircleX} label="Cancelamento" value={data.summary.createdOrders > 0 ? formatPercent(data.summary.cancellationRate) : "—"} helper="Dos pedidos criados" />
                </div>
                <div className="grid gap-4 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
            <Card className="min-w-0 overflow-hidden">
                <div className="mb-5">
                    <h2 className="text-lg panel-type-lg font-bold panel-weight-medium text-gray-900 panel-text-primary">
                        Faturamento
                    </h2>
                    <p className="mt-1 text-sm panel-type-sm text-gray-500 panel-text-secondary">
                        Receita de pedidos concluídos no período selecionado.
                    </p>
                </div>
                <div className={data.revenueSeries.length > 0 ? "h-[220px] sm:h-[260px]" : "h-[100px]"}>
                    {data.revenueSeries.length > 0 ? (
                        <Line
                            data={revenueChart}
                            options={revenueLineOptions}
                        />
                    ) : (
                        <EmptyChart />
                    )}
                </div>
            </Card>
                <Card className="min-w-0">
                    <h2 className="text-lg panel-type-lg font-bold panel-weight-medium text-gray-900 panel-text-primary">
                        Pedidos criados
                    </h2>
                    <p className="mb-5 mt-1 text-sm panel-type-sm text-gray-500 panel-text-secondary">Todos os pedidos criados no período.</p>
                    <div className={data.orderSeries.length > 0 ? "h-[220px] sm:h-[260px]" : "h-[100px]"}>
                        {data.orderSeries.length > 0 ? (
                            <Line
                                data={orderChart}
                                options={ordersLineOptions}
                            />
                        ) : (
                            <EmptyChart />
                        )}
                    </div>
                </Card>
                </div>
            </section>

            <PanelFeatureCallout feature="vendas-ia" />

            <section aria-label="Desempenho do cardápio" className="space-y-4">
                <h2 className="text-xl panel-type-xl font-semibold panel-weight-medium">Desempenho do cardápio</h2>
                <div className="grid grid-cols-2 gap-3">
                    <MetricCard label="Itens por pedido" value={data.summary.completedOrders > 0 ? data.summary.averageItemsPerOrder.toLocaleString("pt-BR") : "—"} />
                    <MetricCard label="Uso de cupom" value={data.summary.completedOrders > 0 ? formatPercent(data.summary.couponRate) : "—"} helper="Pedidos concluídos" />
                </div>
            <Card className="min-w-0">
                <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
                    <div>
                        <h2 className="text-xl panel-type-xl font-bold panel-weight-medium text-gray-900 panel-text-primary">
                            Itens mais pedidos
                        </h2>
                        <p className="mt-1 text-sm panel-type-sm text-gray-500 panel-text-secondary">
                            Ranking por quantidade vendida em pedidos concluídos.
                        </p>
                    </div>
                    {data.items.length > ITEMS_PER_PAGE && (
                        <Pagination page={itemPage} pageCount={itemPages} onChange={setItemPage} />
                    )}
                </div>

                {visibleItems && visibleItems.length > 0 ? (
                    <div className="overflow-hidden rounded-xl panel-radius-card border panel-control-border border-gray-200 panel-border-standard">
                        <div className="grid grid-cols-[minmax(0,1fr)_2.5rem_5.5rem] gap-2 bg-gray-50 panel-bg-canvas px-3 py-3 sm:px-4 text-xs panel-type-xs font-medium text-gray-500 panel-text-secondary sm:grid-cols-[minmax(0,1fr)_4rem_8rem] sm:gap-4">
                            <span>Item</span>
                            <span className="text-right">Qtd.</span>
                            <span className="text-right">Receita</span>
                        </div>
                        <div className="divide-y divide-gray-100">
                            {visibleItems.map((item, index) => (
                                <div
                                    key={`${item.name}-${itemPage}-${index}`}
                                    className="grid grid-cols-[minmax(0,1fr)_2.5rem_5.5rem] items-center gap-2 px-3 py-3 sm:px-4 text-sm panel-type-sm sm:grid-cols-[minmax(0,1fr)_4rem_8rem] sm:gap-4"
                                >
                                    <span className="min-w-0 break-words font-medium text-gray-800 panel-text-primary">
                                        <span className="mr-2 text-xs tabular-nums text-gray-500 panel-text-secondary">{itemPage * ITEMS_PER_PAGE + index + 1}.</span>{item.name}
                                    </span>
                                    <span className="text-right font-semibold panel-weight-medium tabular-nums text-gray-900 panel-text-primary">
                                        {item.quantity.toLocaleString("pt-BR")}
                                    </span>
                                    <span className="text-right tabular-nums text-gray-500 panel-text-secondary">
                                        {formatCurrency(item.revenueCents)}
                                    </span>
                                </div>
                            ))}
                        </div>
                    </div>
                ) : (
                    <p className="rounded-xl panel-radius-card bg-gray-50 panel-bg-canvas p-4 text-center text-sm panel-type-sm text-gray-500 panel-text-secondary">
                        Nenhum item vendido no período.
                    </p>
                )}
            </Card>
            </section>

            <section aria-label="Categorias e combinações" className="space-y-4">
                <div>
                    <h2 className="text-xl panel-type-xl font-bold panel-weight-medium text-gray-900 panel-text-primary">
                        Categorias e combinações
                    </h2>
                    <p className="mt-1 text-sm panel-type-sm text-gray-500 panel-text-secondary">
                        Quais categorias aparecem mais nos pedidos e quais são compradas juntas.
                    </p>
                </div>
                <div className="grid gap-4 lg:grid-cols-2">
                    <Card className="min-w-0">
                        <h3 className="mb-4 font-semibold panel-weight-medium text-gray-900 panel-text-primary">
                            Pedidos por categoria
                        </h3>
                        <div className={data.categories.length ? "h-[220px] sm:h-[260px]" : "h-[100px]"}>
                            {data.categories.length > 0 ? (
                                <Bar
                                    data={categoryChart}
                                    options={categoryOptions}
                                />
                            ) : (
                                <EmptyChart />
                            )}
                        </div>
                    </Card>
                    <Card className="min-w-0">
                        <h3 className="mb-1 font-semibold panel-weight-medium text-gray-900 panel-text-primary">
                            Categorias mais combinadas
                        </h3>
                        <p className="mb-4 text-xs panel-type-xs text-gray-500 panel-text-secondary">
                            Percentual dos pedidos concluídos que continham as duas categorias.
                        </p>
                        <div className={data.categoryPairs.length ? "h-[220px] sm:h-[260px]" : "h-[100px]"}>
                            {data.categoryPairs.length > 0 ? (
                                <Bar
                                    data={categoryPairChart}
                                    options={categoryPairOptions}
                                />
                            ) : (
                                <EmptyChart text="Ainda não há combinações suficientes no período." />
                            )}
                        </div>
                    </Card>
                </div>

                <CategoryCombinationSelector
                    restaurantId={restaurantId}
                    startDate={startDate}
                    endDate={endDate}
                />
            </section>

            <section aria-label="Operação" className="space-y-4">
                <h2 className="text-xl panel-type-xl font-semibold panel-weight-medium">Operação</h2>
                <div className="grid grid-cols-2 gap-3">
                    <MetricCard label="Pedidos com entrega" value={data.summary.completedOrders > 0 && data.fulfillment.some((item) => item.key === "delivery" || item.key === "pickup") ? formatPercent(data.summary.deliveryRate) : "—"} helper="Entre pedidos com modalidade identificada" />
                    <MetricCard label="Taxa média de entrega" value={data.summary.averageDeliveryFeeCents > 0 ? formatCurrency(data.summary.averageDeliveryFeeCents) : "—"} helper="Pedidos com taxa de entrega" />
                </div>
                <Card className="min-w-0">
                    <h2 className="mb-1 text-lg panel-type-lg font-bold panel-weight-medium text-gray-900 panel-text-primary">
                        Horários de maior movimento
                    </h2>
                    <p className="mb-4 text-xs panel-type-xs text-gray-500 panel-text-secondary">Pedidos concluídos por horário de criação.</p>
                    {peakHours.length > 0 && <p className="mb-3 text-sm panel-type-sm text-gray-600 panel-text-secondary"><strong className="text-gray-900 panel-text-primary">Pico: {peakHours.join(", ")}</strong> · {peakOrders.toLocaleString("pt-BR")} pedidos por horário</p>}
                    <div className="h-[280px]">
                        {data.summary.completedOrders > 0 ? <Bar data={hourlyChart} options={hourlyOptions} /> : <EmptyChart />}
                    </div>
                </Card>
                <div className="grid gap-4 lg:grid-cols-2">
                <Card className="min-w-0">
                    <h2 className="mb-4 text-lg panel-type-lg font-bold panel-weight-medium text-gray-900 panel-text-primary">
                        Formas de pagamento
                    </h2>
                    <div className="h-[230px]">
                        {data.paymentTypes.length > 0 ? (
                            <Doughnut
                                data={paymentChart}
                                options={paymentOptions}
                            />
                        ) : (
                            <EmptyChart />
                        )}
                    </div>
                </Card>
                <Card className="min-w-0">
                    <h2 className="mb-4 text-lg panel-type-lg font-bold panel-weight-medium text-gray-900 panel-text-primary">
                        Entrega x retirada
                    </h2>
                    <div className="h-[230px]">
                        {data.fulfillment.length > 0 ? (
                            <Doughnut
                                data={fulfillmentChart}
                                options={fulfillmentOptions}
                            />
                        ) : (
                            <EmptyChart />
                        )}
                    </div>
                </Card>

                </div>
            </section>

            <section>
                <div className="mb-4 flex flex-wrap items-end justify-between gap-2">
                    <div>
                        <h2 className="text-xl panel-type-xl font-bold panel-weight-medium text-gray-900 panel-text-primary">
                            Acessos e carrinho
                        </h2>
                        <p className="mt-1 text-sm panel-type-sm text-gray-500 panel-text-secondary">
                            Evolução diária do comportamento no cardápio.
                        </p>
                    </div>
                    {!consumerAvailable && (
                        <span className="rounded-full bg-gray-100 panel-bg-soft px-3 py-1 text-xs panel-type-xs font-medium text-gray-500 panel-text-secondary">
                            Dados de acesso indisponíveis
                        </span>
                    )}
                </div>
                <div className="grid gap-4 lg:grid-cols-2">
                    <Card className="min-w-0">
                        <h3 className="mb-4 font-semibold panel-weight-medium text-gray-900 panel-text-primary">
                            Acessos ao cardápio
                        </h3>
                        <div className={consumerAvailable ? "h-[200px] sm:h-[230px]" : "h-[100px]"}>
                            {consumerAvailable ? <Line data={consumerAccessChart} options={accessLineOptions} /> : <EmptyChart text="Dados de acesso indisponíveis." />}
                        </div>
                    </Card>
                    <Card className="min-w-0">
                        <h3 className="mb-4 font-semibold panel-weight-medium text-gray-900 panel-text-primary">
                            Carrinho médio
                        </h3>
                        <div className={consumerAvailable && data.consumer.series.some((point) => point.averageCartCents > 0) ? "h-[200px] sm:h-[230px]" : "h-[100px]"}>
                            {consumerAvailable && data.consumer.series.some((point) => point.averageCartCents > 0) ? <Line data={averageCartChart} options={cartLineOptions} /> : <EmptyChart text="Nenhum dado de carrinho disponível." />}
                        </div>
                    </Card>

                </div>
            </section>

            {error && <p className="text-sm panel-type-sm text-red-600">{error}</p>}
        </div>
    );
}
