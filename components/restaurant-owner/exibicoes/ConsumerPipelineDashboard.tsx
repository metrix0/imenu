"use client";

import { useEffect, useState } from "react";

import ConsumerPipelineCard from "@/components/common/analytics/ConsumerPipelineCard";
import Card from "@/components/ui/Card";
import ListLoader from "@/components/ui/ListLoader";
import { supabase } from "@/lib/database/supabaseClient";
import type { ConsumerPipelineStep } from "@/lib/analytics/consumerPipeline";

type ConsumerTrafficSource = {
    source: string;
    clicks: number;
    uniqueConsumers: number;
};

type Payload = {
    pipeline: ConsumerPipelineStep[];
    sources: ConsumerTrafficSource[];
    tracking: {
        postHogAvailable: boolean;
    };
};

function formatCount(value: number): string {
    return value.toLocaleString("pt-BR");
}

export default function ConsumerPipelineDashboard({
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

        const requestPipeline = (accessToken: string) =>
            fetch(
                `/api/restaurants/${restaurantId}/consumer-pipeline?from=${encodeURIComponent(
                    startDate
                )}&to=${encodeURIComponent(endDate)}`,
                {
                    headers: {
                        Authorization: `Bearer ${accessToken}`,
                    },
                    cache: "no-store",
                    signal: controller.signal,
                }
            );

        const load = async () => {
            setLoading(true);
            setError("");

            try {
                let accessToken = await getAccessToken();

                if (!accessToken) {
                    throw new Error("Faça login novamente para carregar o funil.");
                }

                let response = await requestPipeline(accessToken);

                if (response.status === 401) {
                    accessToken = await getAccessToken(true);

                    if (!accessToken) {
                        throw new Error("Sua sessão expirou. Entre novamente.");
                    }

                    response = await requestPipeline(accessToken);
                }

                const payload = (await response.json()) as Payload & {
                    error?: string;
                };

                if (!response.ok) {
                    throw new Error(
                        response.status === 401
                            ? "Sua sessão expirou. Entre novamente."
                            : payload.error || "Não foi possível carregar o funil."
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
                        : "Não foi possível carregar o funil."
                );
            } finally {
                if (!controller.signal.aborted) setLoading(false);
            }
        };

        void load();
        return () => controller.abort();
    }, [restaurantId, startDate, endDate]);

    const totalClicks =
        data?.sources.reduce((total, source) => total + source.clicks, 0) || 0;

    return (
        <div className="space-y-4">
            {loading && !data ? (
                <Card>
                    <ListLoader lines={4} />
                </Card>
            ) : error && !data ? (
                <Card className="border-red-200 bg-red-50">
                    <p className="text-center text-red-600">{error}</p>
                </Card>
            ) : data ? (
                <>
                    <div className={loading ? "opacity-60" : "opacity-100"}>
                        <ConsumerPipelineCard
                            steps={data.pipeline}
                            postHogAvailable={data.tracking.postHogAvailable}
                            showTrackingNotice={false}
                        />
                    </div>

                    <Card className={loading ? "opacity-60" : "opacity-100"}>
                        <div className="mb-4">
                            <h3 className="text-lg panel-type-lg font-semibold panel-weight-medium text-gray-900 panel-text-primary">
                                Cliques por origem
                            </h3>
                            <p className="mt-1 text-sm panel-type-sm text-gray-500 panel-text-secondary">
                                Usa utm_source; sem UTM, usa o domínio de referência.
                            </p>
                        </div>

                        {data.sources.length === 0 ? (
                            <p className="rounded-xl panel-radius-card bg-gray-50 panel-bg-canvas p-4 text-center text-sm panel-type-sm text-gray-500 panel-text-secondary">
                                Nenhum clique identificado no período.
                            </p>
                        ) : (
                            <div className="overflow-hidden rounded-xl panel-radius-card border panel-control-border border-gray-200 panel-border-standard">
                                <div className="grid grid-cols-[minmax(0,1fr)_auto_auto] gap-4 bg-gray-50 panel-bg-canvas px-4 py-3 text-xs panel-type-xs font-medium text-gray-500 panel-text-secondary">
                                    <span>Origem</span>
                                    <span className="text-right">Cliques</span>
                                    <span className="text-right">%</span>
                                </div>

                                <div className="divide-y divide-gray-100">
                                    {data.sources.map((source) => (
                                        <div
                                            key={source.source}
                                            className="grid grid-cols-[minmax(0,1fr)_auto_auto] items-center gap-4 px-4 py-3 text-sm panel-type-sm"
                                        >
                                            <div className="min-w-0">
                                                <p className="truncate font-medium text-gray-800 panel-text-primary">
                                                    {source.source}
                                                </p>
                                                <p className="text-xs panel-type-xs text-gray-500 panel-text-secondary">
                                                    {formatCount(source.uniqueConsumers)} consumidores únicos
                                                </p>
                                            </div>
                                            <span className="text-right font-semibold panel-weight-medium text-gray-900 panel-text-primary">
                                                {formatCount(source.clicks)}
                                            </span>
                                            <span className="min-w-12 text-right text-gray-500 panel-text-secondary">
                                                {totalClicks > 0
                                                    ? `${((source.clicks / totalClicks) * 100).toLocaleString(
                                                          "pt-BR",
                                                          {
                                                              maximumFractionDigits: 1,
                                                          }
                                                      )}%`
                                                    : "0%"}
                                            </span>
                                        </div>
                                    ))}
                                </div>
                            </div>
                        )}
                    </Card>

                    {error && <p className="text-sm panel-type-sm text-red-600">{error}</p>}
                </>
            ) : null}
        </div>
    );
}
