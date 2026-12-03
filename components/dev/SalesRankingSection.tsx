"use client";

import { useEffect, useState } from "react";

import styles from "./dashboard.module.css";
import { supabase } from "@/lib/database/supabaseClient";

type RangeKey = "7d" | "this_week" | "last_week" | "30d" | "90d";

type SalesRankingPayload = {
    summary: {
        totalGmvCents: number;
        totalOrders: number;
        restaurantCount: number;
        averageGmvPerRestaurantCents: number;
        averageGmvPerActiveCustomerRestaurantCents: number;
        active10Restaurants30d: number;
        active10RestaurantPercent30d: number;
        active10GmvSharePercent30d: number;
        sellingRestaurants30d: number;
        activationEligible30d: number;
        activation10In14d30d: number;
        activationQualityPercent30d: number;
        activatedUsersEligible30d: number;
        activatedUsers10In14d30d: number;
        activatedTo10In14dPercent30d: number;
    };
    restaurants: Array<{
        id: string;
        name: string;
        gmvCents: number;
        orders: number;
        averageTicketCents: number;
        sharePercent: number;
    }>;
};

function formatCurrencyFromCents(value?: number | null): string {
    const safeValue = Number.isFinite(value) ? Number(value) : 0;
    return new Intl.NumberFormat("pt-BR", {
        style: "currency",
        currency: "BRL",
        maximumFractionDigits: 2,
    }).format(safeValue / 100);
}

function formatCount(value?: number | null): string {
    return (Number.isFinite(value) ? Number(value) : 0).toLocaleString("pt-BR");
}

function formatPercent(value?: number | null): string {
    const safeValue = Number.isFinite(value) ? Number(value) : 0;
    return `${safeValue.toLocaleString("pt-BR", {
        minimumFractionDigits: safeValue % 1 === 0 ? 0 : 1,
        maximumFractionDigits: 1,
    })}%`;
}

export default function SalesRankingSection({ range }: { range: RangeKey }) {
    const [data, setData] = useState<SalesRankingPayload | null>(null);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState("");
    const [visibleCount, setVisibleCount] = useState(10);

    useEffect(() => {
        const controller = new AbortController();
        setVisibleCount(10);

        const loadRanking = async () => {
            setLoading(true);
            setError("");

            try {
                const {
                    data: { session },
                } = await supabase.auth.getSession();

                if (!session?.access_token) {
                    throw new Error("Sessão não encontrada.");
                }

                const response = await fetch(
                    `/api/dev/sales-ranking?range=${range}`,
                    {
                        headers: {
                            Authorization: `Bearer ${session.access_token}`,
                        },
                        cache: "no-store",
                        signal: controller.signal,
                    }
                );
                const payload = (await response.json()) as SalesRankingPayload & {
                    error?: string;
                };

                if (!response.ok) {
                    throw new Error(
                        payload.error || "Erro ao carregar o ranking de vendas."
                    );
                }

                setData(payload);
            } catch (caught) {
                if (caught instanceof DOMException && caught.name === "AbortError") {
                    return;
                }

                setError(
                    caught instanceof Error
                        ? caught.message
                        : "Erro ao carregar o ranking de vendas."
                );
            } finally {
                if (!controller.signal.aborted) setLoading(false);
            }
        };

        void loadRanking();
        return () => controller.abort();
    }, [range]);

    return (
        <section>
            <div className="mb-4">
                <h2 className="text-xl panel-type-xl font-bold panel-weight-medium text-gray-900 panel-text-primary">
                    Ranking de vendas
                </h2>
                <p className="mt-1 text-sm panel-type-sm text-gray-500 panel-text-secondary">
                    Restaurantes ordenados pelo GMV válido no período selecionado.
                </p>
            </div>

            {loading && !data ? (
                <div className="h-64 animate-pulse rounded-2xl panel-radius-card border panel-control-border border-gray-200 panel-border-standard bg-white" />
            ) : error ? (
                <div className="rounded-2xl panel-radius-card border panel-control-border border-red-200 bg-red-50 p-4 text-sm panel-type-sm text-red-700">
                    {error}
                </div>
            ) : data ? (
                <>
                    <div className="mb-5 grid gap-4 sm:grid-cols-2 xl:grid-cols-5">
                        <SummaryCard
                            label="GMV total"
                            value={formatCurrencyFromCents(
                                data.summary.totalGmvCents
                            )}
                        />
                        <SummaryCard
                            label="Restaurantes com vendas"
                            value={formatCount(data.summary.restaurantCount)}
                        />
                        <SummaryCard
                            label="GMV médio por restaurante com vendas"
                            value={formatCurrencyFromCents(
                                data.summary.averageGmvPerRestaurantCents
                            )}
                        />
                        <SummaryCard
                            label="GMV médio por usuário com clientes ativos"
                            value={formatCurrencyFromCents(
                                data.summary
                                    .averageGmvPerActiveCustomerRestaurantCents
                            )}
                        />
                        <SummaryCard
                            label="Restaurantes ativos (10+ pedidos / 30d)"
                            value={formatCount(
                                data.summary.active10Restaurants30d
                            )}
                        />
                        <SummaryCard
                            label="Qualidade de ativação (14d)"
                            value={formatPercent(
                                data.summary.activationQualityPercent30d
                            )}
                            note={`${formatCount(
                                data.summary.activation10In14d30d
                            )} de ${formatCount(
                                data.summary.activationEligible30d
                            )} chegaram a 10 pedidos nos primeiros 14 dias`}
                        />
                        <SummaryCard
                            label="Ativados → 10 pedidos (14d)"
                            value={formatPercent(
                                data.summary.activatedTo10In14dPercent30d
                            )}
                            note={`${formatCount(
                                data.summary.activatedUsers10In14d30d
                            )} de ${formatCount(
                                data.summary.activatedUsersEligible30d
                            )} usuários ativados chegaram a 10 pedidos nos primeiros 14 dias`}
                        />
                        <SummaryCard
                            label="Restaurantes com 10+ pedidos / 30d"
                            value={formatPercent(
                                data.summary.active10RestaurantPercent30d
                            )}
                            note={`${formatCount(
                                data.summary.active10Restaurants30d
                            )} de ${formatCount(
                                data.summary.sellingRestaurants30d
                            )} com vendas · ${formatPercent(
                                data.summary.active10GmvSharePercent30d
                            )} do GMV`}
                        />
                        <SummaryCard
                            label="Pedidos"
                            value={formatCount(data.summary.totalOrders)}
                        />
                    </div>

                    <p className="mb-5 text-xs panel-type-xs leading-5 text-gray-500 panel-text-secondary">
                        Referência de mercado: não existe uma taxa universal de ativação
                        diretamente comparável entre plataformas. Já a concentração de
                        vendas em uma minoria dos vendedores é comum em marketplaces; um
                        estudo de marketplace P2P encontrou 10% dos produtores gerando
                        81% das vendas.{" "}
                        <a
                            href="https://link.springer.com/article/10.1007/s12525-019-00339-w"
                            target="_blank"
                            rel="noreferrer"
                            className="font-medium text-brand panel-accent hover:underline"
                        >
                            Electronic Markets (2019)
                        </a>
                        .
                    </p>

                    <div className="overflow-hidden rounded-2xl panel-radius-card border panel-control-border border-gray-200 panel-border-standard bg-white shadow-sm panel-surface-shadow">
                        <div className={styles.fitLegacyTable}>
                            <table className="w-full text-left text-sm panel-type-sm">
                                <thead className="border-b border-gray-200 panel-border-standard bg-gray-50 panel-bg-canvas text-xs panel-type-xs uppercase tracking-wide text-gray-500 panel-text-secondary">
                                    <tr>
                                        <th className="px-5 py-3.5 text-center font-semibold panel-weight-medium">
                                            #
                                        </th>
                                        <th className="px-5 py-3.5 font-semibold panel-weight-medium">
                                            Restaurante
                                        </th>
                                        <th className="px-5 py-3.5 text-right font-semibold panel-weight-medium">
                                            GMV
                                        </th>
                                        <th className="px-5 py-3.5 text-right font-semibold panel-weight-medium">
                                            Pedidos
                                        </th>
                                        <th className="px-5 py-3.5 text-right font-semibold panel-weight-medium">
                                            Ticket médio
                                        </th>
                                        <th className="px-5 py-3.5 text-right font-semibold panel-weight-medium">
                                            % do GMV
                                        </th>
                                    </tr>
                                </thead>
                                <tbody className="divide-y divide-gray-100">
                                    {data.restaurants
                                        .slice(0, visibleCount)
                                        .map((restaurant, index) => (
                                            <tr
                                                key={restaurant.id}
                                                className="hover:bg-gray-50/70"
                                            >
                                                <td data-label="#" className="px-5 py-3.5 text-center font-semibold panel-weight-medium tabular-nums text-gray-500 panel-text-secondary">
                                                    {index + 1}
                                                </td>
                                                <td data-label="Restaurante" className="px-5 py-3.5 font-medium text-gray-900 panel-text-primary">
                                                    {restaurant.name}
                                                </td>
                                                <td data-label="GMV" className="px-5 py-3.5 text-right font-semibold panel-weight-medium tabular-nums text-gray-900 panel-text-primary">
                                                    {formatCurrencyFromCents(
                                                        restaurant.gmvCents
                                                    )}
                                                </td>
                                                <td data-label="Pedidos" className="px-5 py-3.5 text-right tabular-nums text-gray-700">
                                                    {formatCount(restaurant.orders)}
                                                </td>
                                                <td data-label="Ticket médio" className="px-5 py-3.5 text-right tabular-nums text-gray-700">
                                                    {formatCurrencyFromCents(
                                                        restaurant.averageTicketCents
                                                    )}
                                                </td>
                                                <td data-label="% do GMV" className="px-5 py-3.5 text-right">
                                                    <span className="inline-flex min-w-16 justify-center rounded-full bg-brand/10 px-3 py-1 font-semibold panel-weight-medium tabular-nums text-brand panel-accent">
                                                        {formatPercent(
                                                            restaurant.sharePercent
                                                        )}
                                                    </span>
                                                </td>
                                            </tr>
                                        ))}
                                </tbody>
                            </table>
                        </div>

                        {!data.restaurants.length && (
                            <div className="p-8 text-center text-sm panel-type-sm text-gray-400">
                                Nenhuma venda válida no período.
                            </div>
                        )}

                        {visibleCount < data.restaurants.length && (
                            <div className="border-t border-gray-200 panel-border-standard bg-gray-50 panel-bg-canvas p-4 text-center">
                                <button
                                    type="button"
                                    onClick={() =>
                                        setVisibleCount((current) => current + 10)
                                    }
                                    className="rounded-lg panel-radius-card border panel-control-border border-gray-200 panel-border-standard bg-white px-4 py-2 text-sm panel-type-sm font-medium text-gray-700 shadow-sm panel-surface-shadow transition hover:border-brand/30 hover:text-brand"
                                >
                                    Mostrar +10
                                </button>
                            </div>
                        )}
                    </div>
                </>
            ) : null}
        </section>
    );
}

function SummaryCard({
    label,
    value,
    note,
}: {
    label: string;
    value: string;
    note?: string;
}) {
    return (
        <div className="rounded-2xl panel-radius-card border panel-control-border border-gray-200 panel-border-standard bg-white p-5 shadow-sm panel-surface-shadow">
            <p className="text-sm panel-type-sm font-medium text-gray-600 panel-text-secondary">{label}</p>
            <p className="mt-2 text-2xl panel-type-2xl font-bold panel-weight-medium tracking-tight text-gray-950">
                {value}
            </p>
            {note && (
                <p className="mt-2 text-xs panel-type-xs leading-5 text-gray-500 panel-text-secondary">{note}</p>
            )}
        </div>
    );
}
