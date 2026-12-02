"use client";

import { useEffect, useState } from "react";
import { IA_PLUS_BENEFITS, IA_PLUS_BONUSES } from "@/lib/addons/products";
import { devJson } from "@/lib/dev/client";
import { formatCurrencyFromCents, formatCount, formatDateTime } from "@/lib/dev/dashboardFormat";
import Badge from "@/components/ui/Badge";
import Tooltip from "@/components/ui/Tooltip";
import { PageLoader } from "@/components/ui/Loader";
import PagedTable from "./PagedTable";
import { useDevProfile } from "./DevProfileProvider";
import styles from "./dashboard.module.css";

const features = [...IA_PLUS_BENEFITS, ...IA_PLUS_BONUSES];
type Feature = typeof features[number]["id"];
type Restaurant = {
    id: string;
    name: string;
    activatedAt: string | null;
    gmvCents: number;
    previousGmvCents: number;
    usage: Partial<Record<Feature, number | null>>;
    ready?: Partial<Record<Feature, boolean>>;
    salesEngagement?: { views: number; messages: number; applied: number };
};

const measures: Record<Feature, string> = {
    marketing: "Mensagens de marketing enviadas",
    nfce: "NFC-e autorizadas em produção (emissor identificado)",
    assistant: "Mensagens do restaurante no Assistente",
    sales: "Análises visualizadas, mensagens ou melhorias aplicadas",
    whatsapp_ai: "Respostas IA enviadas nas últimas 48h",
    menu_media: "Produtos disponíveis com mídia adicional",
    exclusive_support: "Uso exclusivo não mensurável",
    automatic_upsell: "Ativado na configuração",
    order_notifications: "Notificações de pedidos enviadas",
    menu_pdf: "Downloads não registrados",
    dark_menu: "Ativado na configuração",
};
const settings = new Set<Feature>(["automatic_upsell", "dark_menu"]);
const untracked = new Set<Feature>(["exclusive_support", "menu_pdf"]);
const percent = (value: number | null) => value === null ? "—" : value.toLocaleString("pt-BR", { maximumFractionDigits: 1 }) + "%";
function adoption(restaurant: Restaurant) {
    const applicable = features.filter(feature => restaurant.usage[feature.id] != null);
    const used = applicable.filter(feature => (restaurant.usage[feature.id] ?? 0) > 0);
    return { used: used.length, total: applicable.length, rate: applicable.length ? used.length / applicable.length * 100 : null };
}
function growth(row: Restaurant) {
    return row.previousGmvCents > 0 ? (row.gmvCents / row.previousGmvCents - 1) * 100 : null;
}

export default function PlusUsageSection() {
    const [restaurants, setRestaurants] = useState<Restaurant[] | null>(null);
    const [error, setError] = useState("");
    const [page, setPage] = useState(0);
    const [sort, setSort] = useState<{ key: string; direction: "asc" | "desc" }>({ key: "usage", direction: "asc" });
    const { openProfile } = useDevProfile();

    useEffect(() => {
        const controller = new AbortController();
        void devJson<{ restaurants: Restaurant[] }>("/api/dev/quality-assurance/plus-usage", { signal: controller.signal })
            .then(data => { if (!controller.signal.aborted) setRestaurants(data.restaurants); })
            .catch(() => { if (!controller.signal.aborted) setError("Não foi possível carregar a adoção do iMenu Plus."); });
        return () => controller.abort();
    }, []);

    if (error) return <section className={styles.tableSection}><p role="alert" className="text-sm text-red-700">{error}</p></section>;
    if (!restaurants) return <section className={styles.tableSection}><PageLoader /></section>;

    const scored = restaurants.map(row => ({ ...row, ...adoption(row) }));
    const eligible = scored.filter(row => row.rate !== null);
    const low = eligible.filter(row => (row.rate ?? 0) < 30);
    const average = eligible.length ? eligible.reduce((sum, row) => sum + (row.rate ?? 0), 0) / eligible.length : null;
    const gmv = scored.reduce((sum, row) => sum + row.gmvCents, 0);
    const lowGmv = low.reduce((sum, row) => sum + row.gmvCents, 0);
    const sortValue = (row: typeof scored[number]) => sort.key === "gmv" ? row.gmvCents : sort.key === "growth" ? growth(row) : row.rate;
    const sorted = [...scored].sort((a, b) => {
        const av = sortValue(a), bv = sortValue(b);
        if (av === null) return bv === null ? a.name.localeCompare(b.name) : 1;
        if (bv === null) return -1;
        return (sort.direction === "asc" ? av - bv : bv - av) || b.gmvCents - a.gmvCents || a.name.localeCompare(b.name);
    });
    const onSort = (key: string) => {
        setSort(current => ({ key, direction: current.key === key ? current.direction === "asc" ? "desc" : "asc" : key === "usage" ? "asc" : "desc" }));
        setPage(0);
    };

    return <section className={styles.tableSection}>
        <dl className={styles.metricStrip}>
            <div><dt>Restaurantes Plus</dt><dd>{formatCount(scored.length)}</dd><p>Com acesso vigente</p></div>
            <div><dt>Adoção média</dt><dd>{percent(average)}</dd><p>Recursos mensuráveis utilizados</p></div>
            <div><dt>Baixa adoção</dt><dd>{formatCount(low.length)}</dd><p>Menos de 30% dos recursos</p></div>
            <div><dt>GMV médio</dt><dd>{scored.length ? formatCurrencyFromCents(gmv / scored.length) : "—"}</dd><p>Por restaurante Plus · Últimos 30 dias</p></div>
            <div><dt>GMV com baixa adoção</dt><dd>{formatCurrencyFromCents(lowGmv)}</dd><p>{percent(gmv > 0 ? lowGmv / gmv * 100 : null)} do GMV Plus</p></div>
        </dl>
        <h3 className="mt-5 mb-3 text-sm font-medium">Adoção por recurso</h3>
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
            {features.filter(feature => !untracked.has(feature.id)).map(feature => {
                const measured = scored.filter(row => row.usage[feature.id] != null);
                const used = measured.filter(row => (row.usage[feature.id] ?? 0) > 0).length;
                const rate = measured.length ? used / measured.length * 100 : null;
                const configured = scored.filter(row => row.ready?.[feature.id] !== undefined);
                const ready = configured.filter(row => row.ready?.[feature.id] === true).length;
                return <div key={feature.id} className="rounded-[10px] border border-[#e2e5e9] p-3">
                    <div className="flex items-center justify-between gap-2 text-sm"><span>{feature.title}</span><strong className="whitespace-nowrap tabular-nums">{percent(rate)}</strong></div>
                    <div className="my-2 h-1.5 overflow-hidden rounded-full bg-gray-100" aria-hidden="true"><div className="h-full rounded-full bg-[#d93d00]" style={{ width: (rate ?? 0) + "%" }} /></div>
                    <p className="text-xs text-gray-500">{formatCount(used) + " / " + formatCount(measured.length) + " restaurantes"} · {measures[feature.id]}</p>
                    {feature.id === "sales" && <p className="mt-1 text-xs text-gray-500">{formatCount(scored.filter(row => (row.salesEngagement?.views ?? 0) > 0).length)} visualizaram · {formatCount(scored.filter(row => (row.salesEngagement?.messages ?? 0) > 0).length)} conversaram · {formatCount(scored.filter(row => (row.salesEngagement?.applied ?? 0) > 0).length)} aplicaram</p>}
                    {configured.length > 0 && <p className="mt-1 text-xs text-gray-500">{formatCount(ready)} / {formatCount(configured.length)} conectados e habilitados</p>}
                </div>;
            })}
        </div>
        <h3 className="mt-5 mb-3 text-sm font-medium">Uso por restaurante</h3>
        <div className={`${styles.fitTable} ${styles.plusAdoptionTable}`}>
        <PagedTable data={{ rows: sorted.slice(page * 10, page * 10 + 10), total: sorted.length, page, pageCount: Math.max(1, Math.ceil(sorted.length / 10)) }}
            rowKey={row => row.id} onPage={setPage}
            onRowClick={row => openProfile({ id: row.id, name: row.name })}
            sortKey={sort.key} sortDirection={sort.direction} onSort={onSort}
            columns={[
                { key: "restaurant", label: "Restaurante", render: row => <span className="font-medium">{row.name}</span> },
                { key: "usage", label: "Adoção", sortable: true, render: row => <Tooltip size="medium" position="top" text={
                    row.used > 0 ? <ul className="space-y-1 text-left">
                        {features.filter(feature => (row.usage[feature.id] ?? 0) > 0).map(feature => <li key={feature.id}>{feature.title}{settings.has(feature.id) ? "" : " · " + formatCount(row.usage[feature.id] ?? 0)}</li>)}
                    </ul> : "Nenhum recurso utilizado"
                }><Badge variant={row.rate !== null && row.rate < 30 ? "danger" : "neutral"}>{percent(row.rate)}</Badge></Tooltip> },
                { key: "features", label: "Recursos", render: row => row.used + " / " + row.total },
                { key: "gmv", label: "GMV 30d", sortable: true, className: "whitespace-nowrap", render: row => formatCurrencyFromCents(row.gmvCents) },
                { key: "growth", label: "GMV vs. 30d anteriores", sortable: true, render: row => percent(growth(row)) },
                { key: "activated", label: "Plus ativado em", className: "whitespace-nowrap", render: row => formatDateTime(row.activatedAt) },
            ]} />
        </div>
    </section>;
}
