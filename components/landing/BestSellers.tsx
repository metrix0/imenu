"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { DollarSign, Store, Ticket } from "lucide-react";
import { PanelIcon } from "@/components/ui/PanelIcon";
import Card from "@/components/ui/Card";
import Button from "@/components/ui/Button";

interface BestSeller {
    id: string;
    name: string;
    url_slug: string;
    logo_url: string | null;
    order_count: number;
}

type LandingStats = {
    total_restaurants: number;
    total_orders: number;
    total_gmv_cents: number;
    annualized_gmv_cents: number;
};

const numberFormatter = new Intl.NumberFormat("pt-BR");
const currencyFormatter = new Intl.NumberFormat("pt-BR", {
    style: "currency",
    currency: "BRL",
});

export default function BestSellers({ compact = false }: { compact?: boolean }) {
    const router = useRouter();
    const [restaurants, setRestaurants] = useState<BestSeller[]>([]);
    const [stats, setStats] = useState<LandingStats | null>(null);

    useEffect(() => {
        let active = true;

        void fetch("/api/restaurants/best-sellers")
            .then((response) => (response.ok ? response.json() : null))
            .then((payload) => {
                if (!active) return;

                if (Array.isArray(payload?.restaurants)) {
                    setRestaurants(payload.restaurants);
                }
                if (payload?.stats) {
                    setStats(payload.stats);
                }
            })
            .catch(() => {
                // The ranking is optional and must not block the landing page.
            });

        return () => {
            active = false;
        };
    }, []);

    if (compact) {
        const short = new Intl.NumberFormat("pt-BR", { notation: "compact", maximumFractionDigits: 1 });
        const sales = Math.round((stats?.annualized_gmv_cents || 0) / 100);
        const metrics = stats && stats.total_restaurants > 0 && stats.total_orders > 0 && sales > 0
            ? [
                { icon: DollarSign, value: "R$ " + numberFormatter.format(sales), small: "R$ " + short.format(sales),
                    label: "Vendas por ano", detail: "Estimativa com base nas vendas dos últimos 30 dias × 12" },
                { icon: Ticket, value: numberFormatter.format(stats.total_orders), label: "Pedidos" },
                { icon: Store, value: numberFormatter.format(stats.total_restaurants), label: "Restaurantes" },
            ]
            : [
                { icon: DollarSign, value: "R$ 0", label: "Mensalidade" },
                { icon: Ticket, value: "Ilimitados", label: "Pedidos" },
                { icon: Store, value: "0%", label: "Comissão" },
            ];
        return (
            <dl className="mx-auto grid max-w-6xl grid-cols-[1.1fr_1fr_1.1fr] gap-x-2 px-3 py-7 sm:grid-cols-[1.35fr_1fr_1fr] sm:divide-x sm:divide-[var(--panel-border)] sm:py-10">
                {metrics.map(({ value, small, label, icon, detail }) => (
                    <div key={label} title={detail} className="flex flex-col items-center justify-start gap-2 text-center md:flex-row md:justify-center md:gap-4 md:text-left">
                        <dt className="contents">
                            <span className="grid size-9 place-items-center rounded-[10px] bg-[#fff1ea] text-brand md:size-12">
                                <PanelIcon icon={icon} iconSize={22} aria-hidden="true" />
                            </span>
                            <span className="sr-only">{label} {detail}</span>
                        </dt>
                        <dd>
                            <strong className="block whitespace-nowrap text-[clamp(1rem,4.7vw,2.25rem)] leading-tight font-extrabold tracking-tight">
                                <span className="hidden lg:inline">{value}</span>
                                <span className="lg:hidden">{small ?? value}</span>
                            </strong>
                            <span aria-hidden="true" className="mt-1 block text-xs leading-snug text-balance text-[color:var(--panel-muted)] sm:text-sm lg:text-base">{label}</span>
                        </dd>
                    </div>
                ))}
            </dl>
        );
    }

    if (restaurants.length === 0) return null;

    return (
        <section className="px-6 py-16 sm:px-8 md:px-20 min-[1400px]:px-24 2xl:px-32">
            <div className="mx-auto max-w-6xl min-[1400px]:max-w-7xl">
                <div className="mb-8 text-center min-[1400px]:mb-10">
                    <p className="text-xs font-bold uppercase tracking-[0.2em] text-brand">
                        RESTAURANTES
                    </p>
                    <h2 className="mt-2 text-3xl font-bold text-[color:var(--panel-text)] md:text-4xl">
                        Mais Vendas na Semana
                    </h2>
                </div>

                {stats && (
                    <Card className="mb-8 grid grid-cols-1 overflow-hidden !bg-[var(--panel-background)] !p-0 sm:grid-cols-3 sm:divide-x sm:divide-[var(--panel-border)] min-[1400px]:mb-10">
                        <div className="flex items-center gap-4 px-5 py-5">
                            <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-brand/10 text-base text-brand">
                                <PanelIcon icon={Store} />
                            </span>
                            <div className="min-w-0 text-left">
                                <p className="text-xl font-bold tracking-tight text-[color:var(--panel-text)] [overflow-wrap:anywhere] min-[360px]:text-2xl">
                                    +{numberFormatter.format(stats.total_restaurants)}
                                </p>
                                <p className="mt-0.5 text-sm font-medium text-[color:var(--panel-muted)]">
                                    restaurantes
                                </p>
                            </div>
                        </div>

                        <div className="flex items-center gap-4 border-t border-[var(--panel-border)] px-5 py-5 sm:border-t-0">
                            <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-brand/10 text-base text-brand">
                                <PanelIcon icon={DollarSign} />
                            </span>
                            <div className="min-w-0 text-left">
                                <p className="text-xl font-bold tracking-tight text-[color:var(--panel-text)] [overflow-wrap:anywhere] min-[360px]:text-2xl">
                                    +{currencyFormatter.format(stats.total_gmv_cents / 100)}
                                </p>
                                <p className="mt-0.5 text-sm font-medium text-[color:var(--panel-muted)]">
                                    movimentados
                                </p>
                            </div>
                        </div>

                        <div className="flex items-center gap-4 border-t border-[var(--panel-border)] px-5 py-5 sm:border-t-0">
                            <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-brand/10 text-base text-brand">
                                <PanelIcon icon={Ticket} />
                            </span>
                            <div className="min-w-0 text-left">
                                <p className="text-xl font-bold tracking-tight text-[color:var(--panel-text)] [overflow-wrap:anywhere] min-[360px]:text-2xl">
                                    +{numberFormatter.format(stats.total_orders)}
                                </p>
                                <p className="mt-0.5 text-sm font-medium text-[color:var(--panel-muted)]">
                                    pedidos
                                </p>
                            </div>
                        </div>
                    </Card>
                )}

                <div className="grid grid-cols-1 gap-4 md:grid-cols-3 min-[1400px]:gap-5 2xl:gap-6">
                    {restaurants.map((restaurant, index) => (
                        <Card
                            key={restaurant.id}
                            role="article"
                            className="grid min-w-0 grid-cols-[auto_auto_minmax(0,1fr)] items-center gap-4 max-[359px]:gap-3 md:flex md:flex-col md:text-center"
                        >
                            <span className="text-xl font-bold tracking-tight text-brand">
                                {index + 1}º
                            </span>

                            <div className="size-16 shrink-0 overflow-hidden rounded-[10px] border border-[var(--panel-border)] bg-white max-[359px]:size-12">
                                {restaurant.logo_url ? (
                                    <img
                                        src={restaurant.logo_url}
                                        alt={`Logo de ${restaurant.name}`}
                                        className="h-full w-full object-cover"
                                        loading="lazy"
                                    />
                                ) : (
                                    <div className="flex h-full w-full items-center justify-center text-xl font-bold text-brand">
                                        {restaurant.name.charAt(0).toUpperCase()}
                                    </div>
                                )}
                            </div>

                            <div className="w-full min-w-0 md:flex-none">
                                <h3 className="text-base leading-5 font-bold tracking-tight text-[color:var(--panel-text)] [overflow-wrap:anywhere] md:text-lg md:leading-7">
                                    {restaurant.name}
                                </h3>
                            </div>

                            <Button
                                variant="primary"
                                onClick={() => router.push(`/${restaurant.url_slug}`)}
                                className="col-span-3 w-full whitespace-nowrap md:mt-auto md:w-auto"
                            >
                                Ver cardápio
                            </Button>
                        </Card>
                    ))}
                </div>
            </div>
        </section>
    );
}
