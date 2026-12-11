"use client";

import { useEffect, useState } from "react";
import { Check, Eye, Info, RotateCcw, Send } from "lucide-react";
import { useDevProfile } from "./DevProfileProvider";
import styles from "./dashboard.module.css";
import Badge from "@/components/ui/Badge";
import Tabs from "@/components/ui/Tabs";
import Tooltip from "@/components/ui/Tooltip";
import Button from "@/components/ui/Button";
import ConfirmModal from "@/components/ui/ConfirmModal";
import PayoutRetryDialog from "./PayoutRetryDialog";
import DataTable, { type TableColumn } from "@/components/ui/DataTable";
import DevDialog from "./DevDialog";
import DevLoading from "./DevLoading";
import PagedTable, { type PageData } from "./PagedTable";
import BlastAutomation from "./BlastAutomation";
import { devJson, DevRequestError } from "@/lib/dev/client";
import { formatCurrencyFromCents as money, formatDateTime } from "@/lib/dev/dashboardFormat";
import { calculateOnePercentPayout, summarizeOnePercentPayouts } from "@/lib/services/payoutSafety";
import { MISSING_PIX_TYPE_REASON, PAYOUT_BLAST_AUTOMATIONS, PAYOUT_RETRY_CONFIRMATION_REQUIRED } from "@/lib/services/payoutAutomation";

type Payable = { restaurantId: string; restaurantName: string; grossCents: number; payzuFeeCents: number; waitingGrossCents: number; canSend: boolean; pixKey: string | null; pixKeyType: string | null; nextEligibleAt: string | null };
type PayoutRestaurantError = { restaurantId: string; restaurantName: string; orderId: string; paymentRef: string; grossCents: number; message: string };
type Dashboard = { asaasBalanceCents: number | null; asaasConfigured: boolean; asaasError: string | null; cutoffAt: string; payables: Payable[]; validationErrors: PayoutRestaurantError[] };
type Overview = { asaasConfigured: boolean; payables: Array<Omit<Payable, "payzuFeeCents"> & { canSend: false }> };
type DisplayPayable = Payable | Overview["payables"][number];
type TroubledPayout = { id: string; restaurant_name: string; amount_cents: number; status: string; failure_reason: string | null; alert_status: string | null };
type History = {
    id: string; restaurant_id: string; alert_status?: string | null; alert_message?: string | null; alert_error?: string | null; restaurant_name: string; created_at: string; amount_cents: number; status: string; failure_reason: string | null;
    run_date?: string; payout_cents?: number; restaurant_count?: number; failed_count?: number; paid_count?: number; processing_count?: number; troubled_payouts?: TroubledPayout[];
    pix_key?: string | null; pix_key_type?: string | null; pix_address_key?: string | null; asaas_transfer_id?: string | null;
    gross_cents?: number | null; payzu_fee_cents?: number | null; discount_cents?: number | null; paid_profit_cents?: number | null;
    transferred_cents?: number | null; asaas_balance_before_payout_cents?: number | null; difference_cents?: number | null;
    payzu_step_status?: string; adjustment_step_status?: string; comparison_step_status?: string; payout_step_status?: string; error_message?: string | null;
};
const statusLabels: Record<string, string> = { failed: "Falhou", cancelled: "Cancelado", canceled: "Cancelado", paid: "Pago", processing: "Processando", pending: "Pendente", completed: "Concluído", partial: "Parcial", blocked: "Bloqueado", running: "Executando", skipped: "Não executado" };
const nullableMoney = (value: number | null | undefined) => value == null ? "—" : money(value);
const payoutFigure = (cents: number) => (cents / 100).toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const runDate = (value?: string) => value ? value.slice(0, 10).split("-").reverse().join("/") : "—";
function PayoutStatus({ status, showInfo = false }: { status?: string; showInfo?: boolean }) {
    const label = status ? statusLabels[status] || status : "—";
    return <Badge variant={status === "failed" || status === "cancelled" || status === "canceled" || status === "blocked" ? "danger" : status === "partial" ? "warning" : status === "paid" || status === "completed" ? "success" : status === "running" || status === "processing" ? "info" : "neutral"}>{showInfo ? <><span className="truncate">{label}</span><Info size={12} className="shrink-0" aria-hidden="true" /></> : label}</Badge>;
}

function payablePix(row: DisplayPayable) {
    return row.pixKey ? `${row.pixKeyType || "Sem tipo de PIX"} · ${row.pixKey}` : "Não cadastrado";
}

function payableWaiting(row: DisplayPayable) {
    const amount = money(row.waitingGrossCents);
    return row.waitingGrossCents > 0 && row.nextEligibleAt
        ? `${amount} · Até ${formatDateTime(row.nextEligibleAt)}`
        : amount;
}

function payoutAlertLabel(status?: string | null) {
    if (status === "sent") return "Enviado";
    if (status === "failed") return "Falhou";
    if (status === "sending") return "Enviando";
    return "Não enviado";
}

function PayoutDetails({ name, text, className }: { name: string; text: string; className?: string }) {
    return <Tooltip parentClassName={className} size="medium" position="bottom" showOnClick
        text={<div className="whitespace-pre-line [overflow-wrap:anywhere]">{text}</div>}>
        <Button variant="secondary" aria-label={`Detalhes do repasse de ${name}`}>
            <Eye size={16} aria-hidden="true" />
        </Button>
    </Tooltip>;
}

function FailedPayoutStatus({ payout }: { payout: History }) {
    const pixIssue = !payout.pix_key || payout.alert_message?.includes("não tem uma chave PIX")
        ? "Pix não cadastrado"
        : payout.failure_reason === MISSING_PIX_TYPE_REASON ? "Sem tipo de PIX"
        : payout.alert_message?.includes("incorretamente") || /pix.*(invalid|incorret)|invalid.*pix/i.test(payout.failure_reason || "") ? "Pix incorreto" : null;
    const details = [
        `Data: ${formatDateTime(payout.created_at)}`,
        `Status: ${statusLabels[payout.status] || payout.status}`,
        `Motivo: ${payout.failure_reason || "Motivo não registrado."}`,
        `Alerta: ${payoutAlertLabel(payout.alert_status)}${payout.alert_error ? ` · ${payout.alert_error}` : ""}`,
        `PIX atual: ${payout.pix_key || "Não cadastrado"}${pixIssue ? ` · ${pixIssue}` : ""}`,
        `Bruto: ${nullableMoney(payout.gross_cents)} · Gateway: ${nullableMoney(payout.payzu_fee_cents)}`,
        `Desconto: ${payout.gross_cents == null ? "—" : money(payout.gross_cents - payout.amount_cents)} · Lucro: ${nullableMoney(payout.discount_cents)}`,
    ].join("\n");
    return <Tooltip parentClassName={styles.payoutStatusDetails} size="medium" position="bottom" showOnClick
        text={<div className="whitespace-pre-line [overflow-wrap:anywhere]">{details}</div>}>
        <button type="button" className="block max-w-full cursor-pointer rounded-full focus-visible:outline-2"
            aria-label={`${statusLabels[payout.status] || payout.status}: detalhes do repasse de ${payout.restaurant_name}`}>
            <PayoutStatus status={payout.status} showInfo />
        </button>
    </Tooltip>;
}

function HistoryTable({ section, revision, onRetry, onMarkPaid, busy = false, canRetry = false }: { section: "failed" | "history" | "runs"; revision: number; onRetry: (payout: History) => void; onMarkPaid?: (payout: History) => void; busy?: boolean; canRetry?: boolean }) {
    const { openProfile } = useDevProfile();
    const [page, setPage] = useState(0);
    const [data, setData] = useState<PageData<History>>({ rows: [], total: 0, page: 0, pageCount: 1 });
    const [selectedRun, setSelectedRun] = useState<History | null>(null);
    const [error, setError] = useState("");
    const [loading, setLoading] = useState(true);
    useEffect(() => {
        const controller = new AbortController(); setLoading(true);
        void devJson<PageData<History>>(`/api/dev/payout?section=${section}&page=${page}`, { signal: controller.signal })
            .then(result => { setData(result); setError(""); }).catch(e => { if (!controller.signal.aborted) setError(e.message); }).finally(() => { if (!controller.signal.aborted) setLoading(false); });
        return () => controller.abort();
    }, [section, page, revision]);
    const failed = section === "failed";
    const columns: TableColumn<History>[] = section === "runs" ? [
        { key: "date", label: "Dia", className: styles.dateCell, render: r => runDate(r.run_date) },
        { key: "amount", label: "Planejado", className: styles.numericCell, render: r => nullableMoney(r.payout_cents) },
        { key: "sent", label: "Envios", render: r => <div className="min-w-0"><p>{r.restaurant_count} restaurante(s)</p><p className="mt-1 text-xs panel-type-xs text-gray-500 panel-text-secondary">{r.paid_count || 0} pagos · {r.processing_count || 0} processando · {r.failed_count || 0} falhas</p></div> },
        { key: "status", label: "Status", render: r => <PayoutStatus status={r.status} /> },
        { key: "error", label: "Erro", render: r => <p className="min-w-0 max-w-64 break-words text-xs panel-type-xs text-red-700">{r.error_message || "—"}</p> },
        { key: "details", label: "", render: r => <button type="button" title="Ver detalhes" aria-label="Ver detalhes da execução" className="cursor-pointer rounded-md panel-control-radius p-2 text-gray-500 panel-text-secondary hover:bg-gray-100 hover:text-brand" onClick={event => { event.stopPropagation(); setSelectedRun(r); }}><Eye size={16} aria-hidden="true" /></button> },
    ] : [
        { key: "name", label: "Restaurante", render: r => <button type="button" title={r.restaurant_name} className={styles.profileLink} onClick={() => openProfile({ id: r.restaurant_id, name: r.restaurant_name })}>{r.restaurant_name}</button> },
        { key: "date", label: "Data", className: styles.dateCell, render: r => {
            const date = formatDateTime(r.created_at);
            return <span title={date}>{date}</span>;
        } },
        ...(!failed ? [
            { key: "pix", label: "PIX", render: (r: History) => {
                const pix = r.pix_address_key || r.pix_key || "Não cadastrado";
                return <span className="block truncate text-xs panel-type-xs" title={pix}>{pix}</span>;
            } },
            { key: "breakdown", label: "Bruto / Gateway / Desconto / Lucro", render: (r: History) => {
                const figures = `${r.gross_cents == null ? "—" : `R$ ${payoutFigure(r.gross_cents)}`} / ${r.payzu_fee_cents == null ? "—" : payoutFigure(r.payzu_fee_cents)} / ${r.gross_cents == null ? "—" : payoutFigure(r.gross_cents - r.amount_cents)} / ${r.discount_cents == null ? "—" : payoutFigure(r.discount_cents)}`;
                return <span className={styles.payoutBreakdown} title={figures}>{figures}</span>;
            } },
        ] : []),
        { key: "amount", label: failed ? "Valor" : "Valor do repasse", className: styles.numericCell, render: r => <span title={money(r.amount_cents)}>{money(r.amount_cents)}</span> },
        { key: "status", label: "Status", render: r => failed ? <FailedPayoutStatus payout={r} /> : <PayoutStatus status={r.status} /> },
        ...(failed ? [
            { key: "alert", label: "Alerta", render: (r: History) => <Badge variant={r.alert_status === "sent" ? "success" : r.alert_status === "failed" ? "danger" : "neutral"}>{payoutAlertLabel(r.alert_status)}</Badge> },
            { key: "actions", label: "", render: (r: History) => <div className={styles.payoutRowActions}>
                    <Button variant="secondary" title="Tentar novamente" aria-label={`Tentar novamente o repasse de ${r.restaurant_name}`} disabled={busy || !canRetry} onClick={() => onRetry(r)}>
                        <RotateCcw className={styles.payoutActionIcon} size={16} aria-hidden="true" /><span>Reenviar</span>
                    </Button>
                    <Button variant="secondary" title="Marcar como pago" aria-label={`Marcar repasse de ${r.restaurant_name} como pago`} disabled={busy} onClick={() => onMarkPaid?.(r)}>
                        <Check className={styles.payoutActionIcon} size={16} aria-hidden="true" /><span>Marcar pago</span>
                    </Button>
                </div> },
        ] : []),
    ];
    return <>
        <section className={`${styles.tableSection} ${styles.payoutTable} ${failed ? styles.payoutFailed : ""}`} aria-label={section === "failed" ? "Repasses com falha" : section === "runs" ? "Histórico" : "Histórico por restaurante"}>
            {section === "failed" && <div className="mb-3.5 flex items-center gap-3"><h2 className="text-lg panel-type-lg font-semibold panel-weight-medium">Repasses com falha</h2>{data.total > 0 && <Badge variant="danger">{data.total} registro(s)</Badge>}</div>}
            {error && <p role="alert" className="text-red-700">{error}</p>}
            <PagedTable pageSize={10} data={data} loading={loading} rowKey={r => r.id} onPage={setPage} columns={columns} onRowClick={section === "runs" ? setSelectedRun : undefined}/>
        </section>
        <DevDialog title={`Execução de ${runDate(selectedRun?.run_date)}`} open={Boolean(selectedRun)} onClose={() => setSelectedRun(null)} wide={section === "runs"}>
            {selectedRun && <div className="space-y-5">
                <dl className={styles.detailMetrics}>{[
                    ["Bruto", selectedRun.gross_cents], ["Gateway", selectedRun.payzu_fee_cents], ["Desconto", selectedRun.discount_cents], ["Lucro líquido pago", selectedRun.paid_profit_cents],
                    ["Planejado para envio", selectedRun.payout_cents], ["Transferido ao Asaas", selectedRun.transferred_cents], ["Saldo Asaas antes do envio", selectedRun.asaas_balance_before_payout_cents], ["Saldo Asaas − planejado", selectedRun.difference_cents],
                ].map(([label, value]) => <div key={label}><dt className="text-xs panel-type-xs text-gray-500 panel-text-secondary">{label}</dt><dd className="mt-2 font-semibold panel-weight-medium tabular-nums">{nullableMoney(value as number | null | undefined)}</dd></div>)}</dl>
                <DataTable rows={[
                    { step: "Transferir saldo", status: selectedRun.payzu_step_status }, { step: "Ajustar para 1% líquido", status: selectedRun.adjustment_step_status },
                    { step: "Comparação de saldo", status: selectedRun.comparison_step_status }, { step: "Enviar aos restaurantes", status: selectedRun.payout_step_status },
                ]} rowKey={r => r.step} columns={[{key:"step",label:"Etapa",render:r=>r.step},{key:"status",label:"Status",render:r=><PayoutStatus status={r.status}/>}]} />
                <p className="text-sm panel-type-sm">{selectedRun.paid_count || 0} pagos · {selectedRun.processing_count || 0} processando · {selectedRun.failed_count || 0} falhas</p>
                <section className="space-y-3">
                    <h3 className="text-base panel-type-base font-semibold panel-weight-medium">Repasses com problema</h3>
                    {selectedRun.troubled_payouts?.length ? <DataTable rows={selectedRun.troubled_payouts} rowKey={row => row.id} columns={[
                        { key: "restaurant", label: "Restaurante", render: row => row.restaurant_name },
                        { key: "amount", label: "Valor", render: row => money(row.amount_cents) },
                        { key: "status", label: "Status", render: row => <PayoutStatus status={row.status} /> },
                        { key: "reason", label: "Motivo", render: row => row.failure_reason || "Motivo não registrado." },
                        { key: "notice", label: "Aviso automático", render: row => <Badge variant={row.alert_status === "sent" ? "success" : row.alert_status === "failed" ? "danger" : "neutral"}>{row.alert_status === "sent" ? "Enviado" : row.alert_status === "failed" ? "Falhou" : row.alert_status === "sending" ? "Enviando" : "Não enviado"}</Badge> },
                    ]} /> : <p className="text-sm panel-type-sm text-gray-500 panel-text-secondary">Nenhum repasse individual com problema registrado.</p>}
                </section>
                {selectedRun.error_message && <p role="alert" className="text-sm panel-type-sm text-red-700">{selectedRun.error_message}</p>}
            </div>}
        </DevDialog>
    </>;
}

export default function PayoutsSection() {
    const { openProfile } = useDevProfile();
    const [validationPage,setValidationPage] = useState(0);
    const [historyTab,setHistoryTab] = useState("Histórico");
    const [data, setData] = useState<Dashboard | null>(null);
    const [overview, setOverview] = useState<Overview | null>(null);
    const [overviewLoading, setOverviewLoading] = useState(true);
    const [overviewError, setOverviewError] = useState("");
    const [verificationLoading, setVerificationLoading] = useState(true);
    const [verificationError, setVerificationError] = useState("");
    const [revision, setRevision] = useState(0);
    const [page, setPage] = useState(0);
    const [error, setError] = useState("");
    const [message, setMessage] = useState("");
    const [sending, setSending] = useState(false);
    const [selectedRestaurantIds,setSelectedRestaurantIds] = useState<string[]>([]);
    const [confirmation, setConfirmation] = useState<{ ids?: string[]; retry?: History; warnAboutLaterPayout?: boolean } | null>(null);
    const [manualPayment, setManualPayment] = useState<{ payable?: Payable; payout?: History } | null>(null);
    useEffect(() => {
        const controller = new AbortController();
        setData(null);
        setOverview(null);
        setSelectedRestaurantIds([]);
        setPage(0);
        setValidationPage(0);
        setOverviewLoading(true);
        setOverviewError("");
        setVerificationLoading(true);
        setVerificationError("");
        const overviewSignal = AbortSignal.any([controller.signal, AbortSignal.timeout(15_000)]);
        const verificationSignal = AbortSignal.any([controller.signal, AbortSignal.timeout(180_000)]);
        void devJson<Overview>("/api/dev/payout?section=overview", { signal: overviewSignal })
            .then(result => { if (!controller.signal.aborted) setOverview(result); })
            .catch(e => { if (!controller.signal.aborted) setOverviewError(overviewSignal.aborted ? "Tempo limite ao carregar os valores brutos." : e.message); })
            .finally(() => { if (!controller.signal.aborted) setOverviewLoading(false); });
        void devJson<Dashboard>("/api/dev/payout", { signal: verificationSignal })
            .then(result => {
                if (controller.signal.aborted) return;
                setData(result);
                setSelectedRestaurantIds(result.payables.filter(row=>row.canSend && row.grossCents > 0).map(row=>row.restaurantId));
            })
            .catch(e => { if (!controller.signal.aborted) setVerificationError(verificationSignal.aborted ? "Tempo limite ao validar pagamentos." : e.message); })
            .finally(() => { if (!controller.signal.aborted) setVerificationLoading(false); });
        return () => controller.abort();
    }, [revision]);
    const display = data ?? overview;
    const payables: DisplayPayable[] = [...(display?.payables || [])].sort((a,b)=>Number(!b.pixKey)-Number(!a.pixKey)||b.grossCents-a.grossCents);
    const net = (row: Payable) => calculateOnePercentPayout(row.grossCents, row.payzuFeeCents).netCents;
    const totals = summarizeOnePercentPayouts(data?.payables || []);
    const gross = data ? totals.grossCents : payables.reduce((sum, row) => sum + row.grossCents, 0);
    const grossIncludingWaiting = gross + payables.reduce((sum, row) => sum + row.waitingGrossCents, 0);
    const eligible = (data?.payables || []).filter(row=>row.canSend && row.grossCents > 0);
    const selectedForBatch = eligible.filter(row=>selectedRestaurantIds.includes(row.restaurantId));
    const selected = eligible.filter(row=>confirmation?.ids?.includes(row.restaurantId));
    const selectedTotal = summarizeOnePercentPayouts(selectedForBatch).netCents;
    async function send(confirmedLaterPayout = false) {
        if (sending || !confirmation || !data || (!confirmation.retry && !selected.length)) return;
        const { retry } = confirmation;
        setSending(true); setError(""); setMessage("");
        try {
            const body = retry
                ? { retryPayoutId: retry.id, confirmedLaterPayout }
                : { discountPercent: 1, adjustToOnePercent: true, restaurantIds: selected.map(row => row.restaurantId), cutoffAt: data.cutoffAt };
            const result = await devJson<{ paidCount?: number; processingCount?: number; failedCount?: number; validationErrors?: PayoutRestaurantError[] }>(
                "/api/dev/payout", { method: "POST", body: JSON.stringify(body) }
            );
            setMessage(`${result.paidCount || 0} pagos · ${result.processingCount || 0} processando · ${result.failedCount || 0} com falha · ${result.validationErrors?.length || 0} pedidos excluídos por validação.`);
            setConfirmation(null); setRevision(r => r + 1);
        } catch (e) {
            if (retry && e instanceof DevRequestError && e.code === PAYOUT_RETRY_CONFIRMATION_REQUIRED) {
                setConfirmation({ retry, warnAboutLaterPayout: true });
            } else {
                if (retry) setConfirmation(null);
                setError((e as Error).message);
            }
        } finally {
            setSending(false);
        }
    }
    async function markPaid() {
        if (!manualPayment || (!manualPayment.payout && (!manualPayment.payable || !data))) return;
        setSending(true); setError(""); setMessage("");
        try {
            const payout = manualPayment.payout;
            const payable = manualPayment.payable;
            const result = await devJson<{ amountCents: number; restaurantName: string }>("/api/dev/payout", {
                method: "POST",
                body: JSON.stringify(payout
                    ? { action: "mark_paid", payoutId: payout.id, expectedAmountCents: payout.amount_cents }
                    : { action: "mark_paid", restaurantId: payable!.restaurantId, cutoffAt: data!.cutoffAt,
                        expectedAmountCents: net(payable!) }),
            });
            setMessage(`${result.restaurantName}: ${money(result.amountCents)} marcado como pago, sem enviar Pix.`);
            setManualPayment(null);
            setRevision(current => current + 1);
        } catch (e) {
            setError((e as Error).message);
        } finally {
            setSending(false);
        }
    }
    const manualName = manualPayment?.payout?.restaurant_name || manualPayment?.payable?.restaurantName || "";
    const manualAmount = manualPayment?.payout?.amount_cents ??
        (manualPayment?.payable ? net(manualPayment.payable) : 0);
    return <>
        {error && <p role="alert" className="text-red-700">{error}</p>}{message && <p role="status" className="text-green-700">{message}</p>}
        <HistoryTable section="failed" revision={revision} canRetry={Boolean(data?.asaasConfigured)} busy={sending} onRetry={payout => setConfirmation({ retry: payout })} onMarkPaid={payout => setManualPayment({ payout })} />
        {!data && overviewError && <p role="alert" className="text-red-700">{overviewError}</p>}
        {!data && verificationError && <div className="flex flex-wrap items-center gap-3"><p role="alert" className="text-red-700">{verificationError}</p><Button variant="secondary" onClick={() => setRevision(r => r + 1)}>Tentar novamente</Button></div>}
        {!display ? (overviewLoading ? <DevLoading /> : null) : <>
            <dl className={styles.metricStrip}><div><dt>Saldo Asaas</dt><dd>{data?.asaasBalanceCents == null ? "—" : money(data.asaasBalanceCents)}</dd>{data?.asaasError ? <p className="mt-2 text-sm panel-type-sm text-red-700">{data.asaasError}</p> : !display.asaasConfigured && <p>Asaas não configurado.</p>}</div><div><dt>Total a repassar (líquido)</dt><dd>{data ? money(totals.netCents) : "—"}</dd><p>{data ? <>{money(gross)} bruto · Gateway {money(totals.payzuFeeCents)} · Desconto {money(totals.discountCents)} · 1% total · {money(grossIncludingWaiting)} c/ à liberar</> : <>{money(gross)} bruto não validado · {money(grossIncludingWaiting)} c/ à liberar</>}</p>{!data && verificationLoading && <p role="status">Validando pagamentos...</p>}</div></dl>
            {data && data.validationErrors?.length > 0 && <section className={`${styles.tableSection} ${styles.payoutTable}`}>
                <h2>Pedidos excluídos por validação <Badge variant="danger">{data.validationErrors.length} pedido(s)</Badge></h2>
                <PagedTable pageSize={10} data={{rows:data.validationErrors.slice(validationPage*10,(validationPage+1)*10),total:data.validationErrors.length,page:validationPage,pageCount:Math.ceil(data.validationErrors.length/10)}} onPage={setValidationPage} rowKey={row => row.orderId} columns={[
                    { key: "restaurant", label: "Restaurante", render: row => row.restaurantName },
                    { key: "payment", label: "Pagamento", render: row => <p className="max-w-36 break-all text-xs panel-type-xs">{row.paymentRef}</p> },
                    { key: "gross", label: "Bruto excluído", className: styles.numericCell, render: row => money(row.grossCents) },
                    { key: "error", label: "Motivo", render: row => <p className="max-w-xl break-words text-xs panel-type-xs text-red-700">{row.message}</p> },
                ]} />
            </section>}
            <section className={`${styles.tableSection} ${styles.payoutTable} ${styles.payoutPayables}`}><div className="mb-3.5 flex flex-wrap items-center justify-between gap-3"><h2 className="text-lg panel-type-lg font-semibold panel-weight-medium">Valores por restaurante</h2><div className="flex w-full flex-wrap items-center gap-3 md:w-auto"><Button className="min-w-0 w-full md:w-auto" leftIcon={<Send size={16} aria-hidden="true" />} disabled={sending || !data?.asaasConfigured || !selectedForBatch.length} onClick={() => setConfirmation({ids:selectedForBatch.map(row=>row.restaurantId)})}>Enviar selecionados — {data ? money(selectedTotal) : "—"}</Button></div></div>
                <PagedTable pageSize={10} data={{ rows: payables.slice(page * 10, (page + 1) * 10), total: payables.length, page, pageCount: Math.ceil(payables.length / 10) }} onPage={setPage} rowKey={r => r.restaurantId} columns={[
                    {key:"select",label:"Selecionar",header:<input type="checkbox" aria-label="Selecionar todos os restaurantes elegíveis" checked={eligible.length > 0 && selectedForBatch.length === eligible.length} ref={element=>{if(element)element.indeterminate=selectedForBatch.length > 0 && selectedForBatch.length < eligible.length;}} disabled={sending || !eligible.length} onChange={event=>setSelectedRestaurantIds(event.target.checked ? eligible.map(row=>row.restaurantId) : [])} className="h-4 w-4 cursor-pointer accent-brand disabled:cursor-not-allowed disabled:opacity-40" />,render:r=><input type="checkbox" aria-label={`Selecionar ${r.restaurantName}`} checked={selectedRestaurantIds.includes(r.restaurantId)} disabled={sending || !r.canSend || r.grossCents <= 0} onChange={event=>setSelectedRestaurantIds(current=>event.target.checked ? [...current.filter(id=>id!==r.restaurantId),r.restaurantId] : current.filter(id=>id!==r.restaurantId))} className="h-4 w-4 cursor-pointer accent-brand disabled:cursor-not-allowed disabled:opacity-40" />},
                    { key: "name", label: "Restaurante", render: r => <button type="button" title={r.restaurantName} className={styles.profileLink} onClick={() => openProfile({ id: r.restaurantId, name: r.restaurantName })}>{r.restaurantName}</button> },
                    { key: "pix", label: "PIX", render: r => <span className="block truncate text-xs panel-type-xs" title={payablePix(r)}>{r.pixKey ? <><span className={r.pixKeyType ? "text-gray-500 panel-text-secondary" : "text-red-700"}>{r.pixKeyType || "Sem tipo de PIX"} · </span>{r.pixKey}</> : <span className="text-red-700">Não cadastrado</span>}</span> },
                    { key: "breakdown", label: "Bruto / Gateway / Desconto / Lucro", render: r => {
                        if (!("payzuFeeCents" in r)) return <span>{money(r.grossCents)} / — / — / —</span>;
                        const payout = calculateOnePercentPayout(r.grossCents, r.payzuFeeCents);
                        const figures = `R$ ${payoutFigure(r.grossCents)} / ${payoutFigure(r.payzuFeeCents)} / ${payoutFigure(r.grossCents - payout.netCents)} / ${payoutFigure(payout.discountCents)}`;
                        return <span className={styles.payoutBreakdown} title={figures}>{figures}</span>;
                    } },
                    { key: "net", label: "Repasse líquido", className: styles.numericCell, render: r => "payzuFeeCents" in r ? <span className="font-semibold panel-weight-medium" title={money(net(r))}>{money(net(r))}</span> : "—" },
                    { key: "waiting", label: "A liberar", className: styles.numericCell, render: r => <span title={payableWaiting(r)}>{money(r.waitingGrossCents)}</span> },
                    { key: "send", label: "", render: r => {
                        if (!("payzuFeeCents" in r)) return <div className={styles.payoutRowActions}>
                            <PayoutDetails name={r.restaurantName} text={`PIX: ${payablePix(r)}\nBruto não validado: ${money(r.grossCents)}\nA liberar: ${payableWaiting(r)}`} className={styles.payoutCompactDetails} />
                            <Button variant="secondary" disabled><Send className={styles.payoutActionIcon} size={16} aria-hidden="true" /><span>Enviar repasse</span></Button>
                            <Button variant="secondary" disabled><Check className={styles.payoutActionIcon} size={16} aria-hidden="true" /><span>Marcar pago</span></Button>
                        </div>;
                        const payout = calculateOnePercentPayout(r.grossCents, r.payzuFeeCents);
                        const details = [
                            `PIX: ${payablePix(r)}`,
                            `Bruto: ${money(r.grossCents)} · Gateway: ${money(r.payzuFeeCents)}`,
                            `Desconto: ${money(r.grossCents - payout.netCents)} · Lucro: ${money(payout.discountCents)}`,
                            `A liberar: ${payableWaiting(r)}`,
                        ].join("\n");
                        return <div className={styles.payoutRowActions}>
                            <PayoutDetails name={r.restaurantName} text={details} className={styles.payoutCompactDetails} />
                            <Button variant="secondary" title="Enviar repasse" aria-label={`Enviar repasse de ${r.restaurantName}`} disabled={sending || !data?.asaasConfigured || !r.canSend || r.grossCents <= 0} onClick={() => setConfirmation({ ids: [r.restaurantId] })}>
                                <Send className={styles.payoutActionIcon} size={16} aria-hidden="true" /><span>Enviar repasse</span>
                            </Button>
                            <Button variant="secondary" title="Marcar como pago" aria-label={`Marcar repasse de ${r.restaurantName} como pago`} disabled={sending || !data || r.grossCents <= 0} onClick={() => setManualPayment({ payable: r })}>
                                <Check className={styles.payoutActionIcon} size={16} aria-hidden="true" /><span>Marcar pago</span>
                            </Button>
                        </div>;
                    } },
                ]} />
            </section>
        </>}
        <Tabs tabs={["Histórico","Histórico por restaurante"]} active={historyTab} onChange={setHistoryTab}/><HistoryTable key={historyTab} section={historyTab==="Histórico"?"runs":"history"} revision={revision} onRetry={()=>undefined}/>
        <BlastAutomation automations={Object.values(PAYOUT_BLAST_AUTOMATIONS)} />
        <ConfirmModal open={Boolean(confirmation?.ids)} onClose={() => { if (!sending) setConfirmation(null); }} onConfirm={() => void send()} isLoading={sending} variant="primary" title="Confirmar repasse" description={`Enviar ${money(selected.reduce((sum, row) => sum + net(row), 0))} para ${selected.length} restaurante(s), com desconto total de 1% do bruto.`} confirmLabel="Confirmar e enviar" />
        <PayoutRetryDialog
            payout={confirmation?.retry}
            warnAboutLaterPayout={confirmation?.warnAboutLaterPayout}
            busy={sending}
            onClose={() => setConfirmation(null)}
            onConfirm={confirmed => void send(confirmed)}
        />
        <ConfirmModal open={Boolean(manualPayment)} onClose={() => { if (!sending) setManualPayment(null); }} onConfirm={() => void markPaid()} isLoading={sending} variant="primary" title="Marcar repasse como pago?" description={`Confirma que ${manualName} já recebeu ${money(manualAmount)}? Essa ação registra o pagamento, sem enviar Pix pelo iMenu.`} confirmLabel="Sim, marcar como pago" />
    </>;
}
