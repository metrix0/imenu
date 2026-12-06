"use client";

import { useEffect, useState } from "react";
import { useDevProfile } from "./DevProfileProvider";
import PagedTable, { type PageData } from "./PagedTable";
import { PageLoader } from "@/components/ui/Loader";
import Badge from "@/components/ui/Badge";
import BlastSummaryBadge from "./BlastSummaryBadge";
import { devJson } from "@/lib/dev/client";
import { formatCount, formatCurrencyFromCents, formatDateTime, formatPurchaseElapsedTime, formatRatio } from "@/lib/dev/dashboardFormat";
import styles from "./dashboard.module.css";

const notificationStatuses = {
    sent: { label: "Enviada", variant: "success" },
    sending: { label: "Enviando", variant: "info" },
    failed: { label: "Falha", variant: "danger" },
} as const;

type Purchase = {
    id: string;
    restaurantId: string;
    restaurantName: string;
    paidAt: string | null;
    cancellationAt: string | null;
    purchaseElapsedSeconds: number | null;
    amountCents: number | null;
    method: string;
    provider: string | null;
    origin: string | null;
    isRenewal: boolean;
    isCancellation: boolean;
    churnNotificationSent: boolean;
    feedbackNotificationSent: boolean;
    notificationStatus: keyof typeof notificationStatuses | null;
};
type RevenueData = {
    summary: {
        purchases30: number;
        new30: number;
        renewals30: number;
        gross30: number;
        pix30: number;
        pixGross30: number;
        card30: number;
        cardGross30: number;
        other30: number;
        newMonth: number;
        renewalOpportunities: number;
        renewedOpportunities: number;
    };
    purchases: PageData<Purchase> & { purchaseTotal: number };
};

const share = (part: number, total: number) => formatRatio(total ? part / total * 100 : 0);
const providerLabel = (value: string | null) => ({
    mercadopago: "Mercado Pago", asaas: "Asaas", payzu: "PayZu",
}[value?.toLowerCase() as "mercadopago" | "asaas" | "payzu"] || value || "—");

const originLabel = (value: string | null) => ({
    onboarding: "Onboarding", mesas: "Mesas", settings: "Configurações",
}[value as "onboarding" | "mesas" | "settings"] || value || "—");

const asaasPaymentDateFormat = new Intl.DateTimeFormat("pt-BR", {
    timeZone: "UTC",
    day: "2-digit",
    month: "2-digit",
    year: "2-digit",
});

function formatPaymentDate(purchase: Purchase): string {
    if (!purchase.paidAt) return "—";
    // Asaas calendar dates are stored as midnight UTC.
    if (purchase.provider === "asaas" && /T00:00:00(?:\.0+)?Z$/.test(purchase.paidAt)) {
        return asaasPaymentDateFormat.format(new Date(purchase.paidAt));
    }

    return formatDateTime(purchase.paidAt);
}

export default function RevenueSection() {
    const { openProfile } = useDevProfile();
    const [page, setPage] = useState(0);
    const [activityPage, setActivityPage] = useState(0);
    const [activity, setActivity] = useState<RevenueData["purchases"] | null>(null);
    const [data, setData] = useState<RevenueData | null>(null);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState("");

    useEffect(() => {
        const controller = new AbortController();
        setLoading(true);
        void Promise.all([
            devJson<RevenueData>(`/api/dev/revenue?page=${page}&group=new`, { signal: controller.signal }),
            devJson<RevenueData>(`/api/dev/revenue?page=${activityPage}&group=activity`, { signal: controller.signal }),
        ])
            .then(([result, activityResult]) => { if (!controller.signal.aborted) { setData(result); setActivity(activityResult.purchases); setError(""); } })
            .catch(err => { if (!controller.signal.aborted) setError(err.message); })
            .finally(() => { if (!controller.signal.aborted) setLoading(false); });
        return () => controller.abort();
    }, [page, activityPage]);

    if (!data && loading) return <PageLoader />;
    return <div className="space-y-6">
        {error && <p role="alert" className="text-sm panel-type-sm text-red-700">{error}</p>}
        {data && <>
            <dl className={styles.metricStrip} aria-label="Indicadores de receita iMenu Plus">
                <div>
                    <dt>Pagamentos Plus</dt>
                    <dd className="tabular-nums">{formatCount(data.summary.purchases30)}</dd>
                    <p>{formatCount(data.summary.new30)} novas · {formatCount(data.summary.renewals30)} renovações · 30 dias</p>
                </div>
                <div>
                    <dt>Receita bruta</dt>
                    <dd className="tabular-nums">{formatCurrencyFromCents(data.summary.gross30)}</dd>
                    <p>Todos os pagamentos confirmados · 30 dias</p>
                </div>
                <div>
                    <dt>Novos clientes neste mês</dt>
                    <dd className="tabular-nums">{formatCount(data.summary.newMonth)}</dd>
                    <p>Primeira compra Plus · mês atual</p>
                </div>
                <div>
                    <dt>Churn</dt>
                    <dd className="tabular-nums">{data.summary.renewalOpportunities ? share(data.summary.renewalOpportunities - data.summary.renewedOpportunities, data.summary.renewalOpportunities) : "—"}</dd>
                    <p>{formatCount(data.summary.renewedOpportunities)} de {formatCount(data.summary.renewalOpportunities)} renovações possíveis · histórico</p>
                </div>
            </dl>
            {activity && [
                { title: "Novas compras iMenu Plus", rows: data.purchases, onPage: setPage },
                { title: "Renovações e cancelamentos", rows: activity, onPage: setActivityPage },
            ].map(table => <section key={table.title} className={`${styles.tableSection} ${styles.revenueTable}`}>
                <h2>{table.title} <span className="font-normal text-gray-500 panel-text-secondary">({formatCount(table.rows.total)})</span></h2>
                <PagedTable data={table.rows} loading={loading} onPage={table.onPage} rowKey={row => row.id}
                    onRowClick={row => openProfile({ id: row.restaurantId, name: row.restaurantName })}
                    columns={[
                        { key: "restaurant", label: "Restaurante", render: row => <button type="button" className={styles.profileLink} onClick={event => { event.stopPropagation(); openProfile({ id: row.restaurantId, name: row.restaurantName }); }} title={row.restaurantName}><span className="block max-w-44 truncate">{row.restaurantName}</span></button> },
                        { key: "type", label: "Tipo", className: "whitespace-nowrap", render: row => row.isCancellation ? <span className="font-medium text-red-700">Cancelado</span> : row.isRenewal ? <span className="font-medium text-blue-700">Renovação</span> : "Nova" },
                        { key: "origin", label: "Origem", className: "whitespace-nowrap", render: row => originLabel(row.origin) },
                        { key: "paidAt", label: "Pagamento", className: styles.dateCell, render: row => row.isCancellation ? <span title={row.cancellationAt ? `Cancelado em ${formatDateTime(row.cancellationAt)}` : undefined}>{formatPaymentDate(row)}</span> : formatPaymentDate(row) },
                        { key: "purchaseElapsedSeconds", label: "Até comprar", className: "whitespace-nowrap", render: row => formatPurchaseElapsedTime(row.purchaseElapsedSeconds) },
                        { key: "method", label: "Método", className: "whitespace-nowrap", render: row => row.method },
                        { key: "amount", label: "Valor", className: styles.numericCell, render: row => row.amountCents == null ? "—" : formatCurrencyFromCents(row.amountCents) },
                        { key: "provider", label: "Provedor", className: "whitespace-nowrap", render: row => providerLabel(row.provider) },
                        { key: "notificationStatus", label: "Notificação", className: "whitespace-nowrap", render: row => {
                            if (row.isCancellation) {
                                const complete = row.feedbackNotificationSent && row.churnNotificationSent;
                                return <BlastSummaryBadge complete={complete} details={<>
                                    <div>7d: {row.feedbackNotificationSent ? "Enviada" : "Não enviada"}</div>
                                    <div>Dia do churn: {row.churnNotificationSent ? "Enviada" : "Não enviada"}</div>
                                </>} />;
                            }
                            if (row.isRenewal) return "—";
                            const status = row.notificationStatus && notificationStatuses[row.notificationStatus];
                            return status ? <Badge variant={status.variant}>{status.label}</Badge> : <Badge variant="neutral">Sem registro</Badge>;
                        } },
                    ]} />
            </section>)}
        </>}
    </div>;
}
