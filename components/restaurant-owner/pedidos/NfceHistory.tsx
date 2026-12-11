"use client";

import { useEffect, useState, type FormEvent } from "react";
import { useCreationStore } from "@/lib/stores/restaurant-owner/creationStore";
import { Download, FileBadge, FileText, Lock as BadgeLockIcon } from "lucide-react";
import Button from "@/components/ui/Button";
import Badge from "@/components/ui/Badge";
import { PanelIcon, iconVariants as badgeIconVariants } from "@/components/ui/PanelIcon";
import { faLock as faBadgeLock } from "@fortawesome/free-solid-svg-icons";
import CollapsibleSection from "@/components/ui/CollapsibleSection";
import Modal, { useModalExitSnapshot } from "@/components/ui/Modal";
import ConfirmModal from "@/components/ui/ConfirmModal";
import Input from "@/components/ui/Input";
import Tooltip from "@/components/ui/Tooltip";
import IaPlusSalesModal from "@/components/restaurant-owner/ia-vendas/IaPlusSalesModal";
import PanelTabCard from "@/components/restaurant-owner/ia-vendas/PanelTabCard";
import DateRangePicker from "@/components/ui/DateRangePicker";
import DataTable from "@/components/ui/DataTable";
import Pagination from "@/components/ui/Pagination";
import { getPreviousMonthRange } from "@/lib/utils/dateRange";
import { supabase } from "@/lib/database/supabaseClient";
import { CARD_AT_DELIVERY_LABELS } from "@/lib/payments/deliveryMethods";
import { fiscalChannels, fiscalOrderChannel, isFiscalChannelEnabled, type FiscalChannels } from "@/lib/nfce/channels";
import type { NoteSummary, FiscalHistoryRow } from "@/lib/nfce/service";
import type { Order } from "./OrdersTable";

type History = { available: boolean; plus: boolean | null; archive: boolean; configured: boolean; enabled: boolean; channels: FiscalChannels; identifiedDeliveryOrders: string[]; notes: NoteSummary[] };
type HistoryView = History & { ready: boolean; detailsReady: boolean; error: boolean };

export async function nfceRequest(restaurant: string, params: Record<string, string>, init?: RequestInit) {
    const { data: { session } } = await supabase.auth.getSession();
    if (!session) throw new Error("Sua sessão expirou. Entre novamente.");
    const headers = new Headers(init?.headers);
    headers.set("Authorization", "Bearer " + session.access_token);
    const response = await fetch("/api/nfce?" + new URLSearchParams({ restaurantId: restaurant, ...params }), { ...init, headers, cache: "no-store" });
    if (!response.ok) {
        const body = await response.json().catch(() => null);
        throw new Error(body?.error || "Não foi possível acessar as notas fiscais.");
    }
    // Successful settings writes also update the last verified presentation snapshot.
    // Never store certificates, tax IDs, order notes or customer details in browser storage.
    if (params.action === "settings" && init?.method === "POST" && init.body instanceof FormData) {
        try {
            const saved = await response.clone().json();
            const settings = JSON.parse(String(init.body.get("settings") ?? "{}"));
            const store = useCreationStore.getState();
            const previous = store.fiscalSnapshot;
            if (previous?.restaurantId === restaurant) {
                store.rememberFiscal({ ...previous, available: true, configured: saved.enabled === true,
                    enabled: settings.enabled === true, channels: fiscalChannels(settings.channels ?? previous.channels), checkedAt: Date.now() });
            }
        } catch { /* The successful save remains authoritative; the next history read revalidates. */ }
    }
    return response;
}

const emptyHistory: History = { available: false, plus: null, archive: false, configured: false, enabled: false, channels: fiscalChannels(), identifiedDeliveryOrders: [], notes: [] };

export function useNfceHistory(restaurant: string | null, orders: Order[], refresh: number, ordersLoading: boolean): HistoryView {
    const plusSnapshot = useCreationStore(state => state.plusSnapshot);
    const fiscalSnapshot = useCreationStore(state => state.fiscalSnapshot);
    const [result, setResult] = useState<{ restaurant: string; ids: string; value: History | null } | null>(null);
    const ids = orders.map(order => order.id).join(",");
    const current = result?.restaurant === restaurant && result.ids === ids ? result : null;
    const cached = fiscalSnapshot?.restaurantId === restaurant ? fiscalSnapshot : null;
    const plus = plusSnapshot?.restaurantId === restaurant ? plusSnapshot.active
        : current?.value?.plus ?? null;

    useEffect(() => {
        // Wait for actual visible order IDs instead of starting an empty request
        // that is immediately canceled when the orders arrive.
        if (!restaurant || ordersLoading) return;
        const controller = new AbortController();
        const checkedAt = Date.now();
        nfceRequest(restaurant, { orders: ids }, { signal: controller.signal })
            .then(response => response.json() as Promise<History>)
            .then(value => {
                if (controller.signal.aborted) return;
                const store = useCreationStore.getState();
                if (typeof value.plus === "boolean") store.rememberPlus(restaurant, value.plus, checkedAt);
                const { available, archive, configured, enabled, channels } = value;
                store.rememberFiscal({ restaurantId: restaurant, available, archive, configured, enabled, channels: fiscalChannels(channels), checkedAt });
                setResult({ restaurant, ids, value });
            })
            .catch(() => {
                if (!controller.signal.aborted) setResult(previous =>
                    previous?.restaurant === restaurant && previous.ids === ids && previous.value
                        ? previous : { restaurant, ids, value: null });
            });
        return () => controller.abort();
    }, [restaurant, ids, refresh, ordersLoading]);

    return {
        ...emptyHistory,
        ...current?.value,
        ...(cached ? { available: cached.available, archive: cached.archive, configured: cached.configured,
            enabled: cached.enabled, channels: cached.channels } : {}),
        plus,
        ready: Boolean(cached || current),
        detailsReady: Boolean(current?.value),
        error: current !== null && current.value === null,
    };
}

async function download(restaurant: string, params: Record<string, string>, fallback: string) {
    const response = await nfceRequest(restaurant, params);
    const url = URL.createObjectURL(await response.blob());
    const link = document.createElement("a");
    link.href = url;
    link.download = response.headers.get("Content-Disposition")?.match(/filename="([^"]+)"/)?.[1] || fallback;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    return response.headers.get("X-Nfce-Archive-Receipt");
}

function PdfFileIcon() {
    return <svg width={16} height={16} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.5} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M5 2.75h9.5L20 8.25V21.25H4V3.75a1 1 0 0 1 1-1Z" />
        <path d="M14.5 2.75v5.5H20" />
        <text x="12" y="16.5" textAnchor="middle" fill="currentColor" stroke="none" fontFamily="Arial, sans-serif" fontSize="7.5" fontWeight="700">PDF</text>
    </svg>;
}

function thisMonth() {
    const parts = new Intl.DateTimeFormat("pt-BR", {
        year: "numeric", month: "2-digit", day: "2-digit", timeZone: "America/Sao_Paulo",
    }).formatToParts(new Date());
    const datePart = (type: string) => parts.find(part => part.type === type)!.value;
    const month = `${datePart("year")}-${datePart("month")}`;
    return { startDate: month + "-01", endDate: month + "-" + datePart("day") };
}

export function NfceUpgradeButton({ restaurant, onPaid, row = false, compact = false, iconOnly = false }: { restaurant: string; onPaid: () => void | Promise<void>; row?: boolean; compact?: boolean; iconOnly?: boolean }) {
    const [open, setOpen] = useState(false);
    const offerPresent = useModalExitSnapshot(open, open);

    return <>
        {iconOnly ? (
            <button type="button" title="Nota fiscal: Recurso iMenu Plus" aria-label="Nota fiscal: Recurso iMenu Plus"
                data-fiscal-muted="true"
                className="panel-history-action inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-md panel-control-radius text-gray-500 panel-text-secondary opacity-35 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
                onKeyDown={event => event.stopPropagation()}
                onClick={event => { event.stopPropagation(); setOpen(true); }}>
                <PanelIcon icon={FileBadge} aria-hidden="true" />
            </button>
        ) : compact ? (
            <button type="button" className="cursor-pointer rounded-full focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand" onClick={() => setOpen(true)}>
                <Badge variant="orange" icon={badgeIconVariants(BadgeLockIcon, faBadgeLock)}>Recurso iMenu Plus</Badge>
            </button>
        ) : row ? (
            <CollapsibleSection
                title="Emissão automática de Notas Fiscais (NFC-e)"
                description="Emita notas fiscais dos pedidos automaticamente com o iMenu Plus."
                titleBadge={<Badge variant="orange" icon={badgeIconVariants(BadgeLockIcon, faBadgeLock)}>Incluso no iMenu Plus</Badge>}
                toggle={{ checked: false, label: "Ativar emissão automática de NFC-e", onChange: () => setOpen(true) }}
            >
                <Button variant="secondary" onClick={() => setOpen(true)}>Ativar com iMenu Plus</Button>
            </CollapsibleSection>
        ) : (
            <Tooltip text="Recurso exclusivo do iMenu Plus" parentClassName="inline-flex">
                <Button variant="secondary" leftIcon={<PanelIcon icon={FileBadge} aria-hidden="true" />} onClick={() => setOpen(true)}>
                    Notas Fiscais
                </Button>
            </Tooltip>
        )}
        {offerPresent && <IaPlusSalesModal open={open} onClose={() => setOpen(false)} restaurantId={restaurant}
            contextFeature="nfce"
            contextMessage="Com o iMenu Plus, emita NFC-e e baixe os XMLs das suas notas fiscais por período."
            onPaid={() => { setOpen(false); return onPaid(); }} />}
    </>;
}

export function NfceHistoryButton({ restaurant, history, onPaid }: { restaurant: string; history: HistoryView; onPaid: () => void | Promise<void> }) {
    const [open, setOpen] = useState(false);
    const offerPresent = useModalExitSnapshot(open, open);
    const [receipt, setReceipt] = useState<string | null>(null);
    const [confirmDelete, setConfirmDelete] = useState(false);
    const [removed, setRemoved] = useState(false);
    const [range, setRange] = useState(thisMonth);
    const [page, setPage] = useState(0);
    const [invoiceList, setInvoiceList] = useState<{ notes: FiscalHistoryRow[]; pageCount: number }>({ notes: [], pageCount: 0 });
    const [listLoading, setListLoading] = useState(false);
    const [listError, setListError] = useState("");
    const [downloading, setDownloading] = useState(false);
    const [exportingPdf, setExportingPdf] = useState(false);
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState("");
    const showTable = history.ready && history.available && (history.plus === true ? (history.configured || history.archive) : history.plus === false && history.archive && !removed);
    useEffect(() => {
        if (!open || !showTable) return;
        const controller = new AbortController();
        setListLoading(true);
        setListError("");
        setInvoiceList({ notes: [], pageCount: 0 });
        nfceRequest(restaurant, { action: "history", start: range.startDate, end: range.endDate, page: String(page) }, { signal: controller.signal })
            .then(response => response.json())
            .then(value => { if (!controller.signal.aborted) setInvoiceList(value); })
            .catch(error => { if (!controller.signal.aborted) setListError((error as Error).message); })
            .finally(() => { if (!controller.signal.aborted) setListLoading(false); });
        return () => controller.abort();
    }, [open, showTable, restaurant, range.startDate, range.endDate, page]);
    const exportPeriod = async (period: ReturnType<typeof thisMonth>, pdf = false) => {
        setLoading(true);
        setExportingPdf(pdf);
        setError("");
        try {
            await download(restaurant, { action: pdf ? "zip-pdf" : "zip", start: period.startDate, end: period.endDate }, pdf ? "notas-fiscais-pdfs.zip" : "notas-fiscais.zip");
        } catch (error) {
            setError((error as Error).message);
        } finally { setLoading(false); setExportingPdf(false); }
    };
    const downloadNote = async (order: string, action: "pdf" | "xml") => {
        setDownloading(true);
        setError("");
        try { await download(restaurant, { action, order }, action === "pdf" ? "danfe.pdf" : "nfce.xml"); }
        catch (error) { setError((error as Error).message); }
        finally { setDownloading(false); }
    };
    const downloadArchive = async () => {
        setLoading(true);
        setError("");
        try { setReceipt(await download(restaurant, { action: "zip", all: "1" }, "nfce-arquivo-completo.zip")); }
        catch (error) { setError((error as Error).message); }
        finally { setLoading(false); }
    };
    const finishArchive = async () => {
        setLoading(true);
        try {
            await nfceRequest(restaurant, { action: "archive-received" }, { method: "POST", body: JSON.stringify({ confirmed: true, receipt }) });
            setRemoved(true);
            setConfirmDelete(false);
            setOpen(false);
        } catch (error) {
            setConfirmDelete(false);
            setError((error as Error).message);
        } finally { setLoading(false); }
    };
    const showPlusOffer = history.ready && !history.error && history.plus === false && (!history.archive || removed);
    return <>
        <Tooltip text="Recurso exclusivo do iMenu Plus" disabled={history.plus !== false} parentClassName="inline-flex">
            <Button variant="secondary" leftIcon={<PanelIcon icon={FileBadge} aria-hidden="true" />}
                onClick={() => { setError(""); setListError(""); setInvoiceList({ notes: [], pageCount: 0 }); setListLoading(true); setRange(thisMonth()); setPage(0); setOpen(true); }}>
                Notas Fiscais
            </Button>
        </Tooltip>
        {showPlusOffer ? (
            offerPresent && <IaPlusSalesModal open={open} onClose={() => setOpen(false)} restaurantId={restaurant}
                contextFeature="nfce"
                contextMessage="Com o iMenu Plus, emita NFC-e e baixe os XMLs das suas notas fiscais por período."
                onPaid={() => { setOpen(false); return onPaid(); }} />
        ) : (
        <Modal open={open} onClose={() => setOpen(false)} height={showTable ? 720 : 380} className={showTable ? "!max-w-5xl" : ""} showCloseButton>
            <section className="w-full space-y-5 rounded-lg panel-radius-card bg-white p-6" aria-label="Notas Fiscais">
                <div className="flex flex-wrap items-center justify-between gap-3 pr-10">
                    <h2 className="text-xl panel-type-xl font-bold panel-weight-medium text-gray-900 panel-text-primary">Notas Fiscais</h2>
                    {showTable && <div className="flex flex-wrap items-center gap-2">
                        <Button variant="secondary" size="field" className="px-2.5" leftIcon={<PdfFileIcon />} onClick={() => void exportPeriod(range, true)} loading={loading && exportingPdf} disabled={loading || downloading || listLoading || !!listError || invoiceList.pageCount === 0}>Baixar todos PDFs</Button>
                        <Button size="field" leftIcon={<PanelIcon icon={Download} />} onClick={() => void exportPeriod(range)} loading={loading && !exportingPdf} disabled={loading || downloading || listLoading || !!listError || invoiceList.pageCount === 0}>Baixar todas</Button>
                        <div className="w-40 sm:w-48">
                            <DateRangePicker value={range} showLabel={false} presets={[{ label: "Este mês", getRange: thisMonth }, { label: "Mês anterior", getRange: getPreviousMonthRange }]}
                                onChange={value => { setRange(value); setPage(0); setError(""); }} />
                        </div>
                    </div>}
                </div>
                {history.error && !history.available ? (
                    <p className="text-sm panel-type-sm text-gray-600 panel-text-secondary" role="alert">Não foi possível carregar as notas fiscais.</p>
                ) : !history.ready || history.plus === null ? (
                    <p className="text-sm panel-type-sm text-gray-600 panel-text-secondary" role="status">Verificando acesso às notas fiscais…</p>
                ) : history.plus && !showTable ? (
                    <div className="flex items-start gap-3 rounded-[10px] border panel-control-border border-gray-200 panel-border-standard bg-gray-50/70 p-4 sm:gap-4 sm:p-5">
                        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg panel-radius-card bg-brand/10 text-brand panel-accent" aria-hidden="true">
                            <PanelIcon icon={FileText} className="text-xl panel-type-xl" aria-hidden="true" />
                        </span>
                        <div className="min-w-0">
                            <h3 className="text-base panel-type-base font-semibold panel-weight-medium text-gray-900 panel-text-primary">Configure a emissão de NFC-e</h3>
                            <p className="mt-1 text-sm panel-type-sm leading-6 text-gray-600 panel-text-secondary">
                                Ative a emissão e preencha os dados fiscais em Configurações → Notas Fiscais.
                                Depois de emitir suas notas, você poderá baixar os XMLs aqui.
                            </p>
                            <PanelTabCard tab="configuracoes" sectionId="nfce" />
                        </div>
                    </div>
                ) : (
                    <>
                        {showTable && <>
                            <DataTable rows={invoiceList.notes} rowKey={note => note.order_id} loading={listLoading}
                                emptyMessage={listError || "Nenhuma nota fiscal neste período."}
                                columns={[
                                    { key: "number", label: "Número", render: note => note.number ?? "—" },
                                    { key: "series", label: "Série", render: note => note.series ?? "—" },
                                    { key: "order", label: "Pedido", render: note => note.display_id != null ? <span className="font-semibold panel-weight-medium">#{note.display_id}</span> : "—" },
                                    { key: "customer", label: "Cliente", render: note => <span className="block max-w-[180px] truncate font-medium" title={note.customer_name ?? undefined}>{note.customer_name || "—"}</span> },
                                    { key: "value", label: "Valor do pedido", className: "whitespace-nowrap", render: note => note.order_total_cents == null ? "—" : (note.order_total_cents / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" }) },
                                    { key: "issued_at", label: "Emissão", className: "whitespace-nowrap", render: note => new Date(note.issued_at).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", dateStyle: "short", timeStyle: "short" }) },
                                    { key: "status", label: "Situação", render: note => <Badge variant={note.status === "canceled" ? "danger" : note.status === "authorized" ? "success" : "neutral"}>{stateLabels[note.status] ?? note.status}</Badge> },
                                    { key: "actions", label: "Ações", render: note => <div className="flex shrink-0 items-center gap-1">
                                        <button type="button" title="Baixar PDF" aria-label={`Baixar PDF da nota fiscal ${note.number ?? ""}`}
                                            className="panel-fiscal-download inline-flex h-7 w-7 cursor-pointer items-center justify-center rounded-md panel-control-radius text-gray-500 panel-text-secondary transition-colors focus-visible:outline-2 focus-visible:outline-brand disabled:cursor-not-allowed disabled:opacity-40"
                                            disabled={loading || downloading} onClick={() => void downloadNote(note.order_id, "pdf")}>
                                            <PdfFileIcon />
                                        </button>
                                        <button type="button" title="Baixar XML" aria-label={`Baixar XML da nota fiscal ${note.number ?? ""}`}
                                            className="panel-fiscal-download inline-flex h-7 w-7 cursor-pointer items-center justify-center rounded-md panel-control-radius text-gray-500 panel-text-secondary transition-colors focus-visible:outline-2 focus-visible:outline-brand disabled:cursor-not-allowed disabled:opacity-40"
                                            disabled={loading || downloading} onClick={() => void downloadNote(note.order_id, "xml")}>
                                            <PanelIcon icon={Download} iconSize={16} aria-hidden="true" />
                                        </button>
                                    </div> },
                                ]} />
                            {invoiceList.pageCount > 1 && <Pagination page={page} pageCount={invoiceList.pageCount} onChange={setPage} disabled={listLoading} />}
                        </>}
                        {!history.plus && <div className="flex flex-wrap gap-2">
                            <Button variant="secondary" onClick={() => void downloadArchive()} disabled={loading}>Baixar arquivo completo</Button>
                            {receipt && <Button variant="secondary" onClick={() => setConfirmDelete(true)} disabled={loading}>Confirmar recebimento</Button>}
                        </div>}
                    </>
                )}
                {error && <p role="alert" className="text-sm panel-type-sm text-red-700">{error}</p>}
            </section>
        </Modal>
        )}
        <ConfirmModal open={confirmDelete} onClose={() => setConfirmDelete(false)} onConfirm={() => void finishArchive()}
            title="Excluir a cópia do iMenu?" description="Confirme somente após salvar e abrir o ZIP completo. Guarde seus XMLs pelo prazo fiscal."
            confirmLabel="Confirmar e excluir" isLoading={loading} variant="danger" />
    </>;
}

const stateLabels: Record<string, string> = {
    pending: "Aguardando emissão", processing: "Em processamento", contingency: "Emitida em contingência",
    rejected: "Rejeitada", authorized: "Autorizada", canceled: "Cancelada",
};

export function NfceOrderSection({ order, note, restaurant, configured, channels, hasDeliveryCpf, focus, onChange }: {
    order: Order; note?: NoteSummary; restaurant: string; configured: boolean; channels: FiscalChannels; hasDeliveryCpf: boolean; focus: boolean; onChange: () => void;
}) {
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState("");
    const [edit, setEdit] = useState(false);
    const [cancel, setCancel] = useState(false);
    const [queued, setQueued] = useState(false);
    const [payment, setPayment] = useState("");
    const channel = fiscalOrderChannel(order.is_delivery);
    const channelEnabled = isFiscalChannelEnabled(channels, order.is_delivery);
    const isTable = order.is_delivery === "mesa";
    const requiresPayment = isTable && !order.payment_method;
    const pending = !note?.access_key && (!note || note.status === "rejected");
    const missingDeliveryCpf = channel === "delivery" && !hasDeliveryCpf;
    const canIssue = pending && configured && channelEnabled && !queued
        && !missingDeliveryCpf
        && (isTable ? order.status === "done" : ["preparing", "delivering", "done"].includes(order.status));
    useEffect(() => {
        if (focus) document.getElementById("order-nfce")?.scrollIntoView({ block: "nearest" });
    }, [focus]);
    const run = async (task: () => Promise<void>) => {
        setBusy(true);
        setError("");
        try { await task(); } catch (error) { setError((error as Error).message); }
        finally { setBusy(false); }
    };
    const submit = (event: FormEvent<HTMLFormElement>) => {
        event.preventDefault();
        const body = { order: order.id, payment };
        void run(async () => {
            await nfceRequest(restaurant, { action: "issue" }, { method: "POST", body: JSON.stringify(body) });
            setQueued(true);
            setEdit(false);
            onChange();
        });
    };
    const cancelSubmit = (event: FormEvent<HTMLFormElement>) => {
        event.preventDefault();
        const form = new FormData(event.currentTarget);
        void run(async () => {
            await nfceRequest(restaurant, { action: "cancel" }, {
                method: "POST", body: JSON.stringify({ order: order.id, reason: form.get("reason"), noDispatch: form.get("noDispatch") === "on" }),
            });
            setCancel(false);
            onChange();
        });
    };
    return <section id="order-nfce" className="space-y-1.5 text-xs panel-type-xs" tabIndex={-1}>
        <div className="flex items-center justify-between gap-2">
            <h4 className="text-base panel-type-base 2xl:text-lg font-medium text-gray-900 panel-text-primary">Nota fiscal (NFC-e)</h4>
            <div className="flex shrink-0 items-center gap-1">
                {note && ["authorized", "canceled", "contingency"].includes(note.status) && (
                    <button type="button" title="Baixar PDF" aria-label="Baixar PDF da nota fiscal"
                        className="panel-fiscal-download inline-flex h-7 w-7 cursor-pointer items-center justify-center rounded-md panel-control-radius text-gray-500 panel-text-secondary transition-colors focus-visible:outline-2 focus-visible:outline-brand disabled:cursor-not-allowed disabled:opacity-40"
                        disabled={busy} onClick={() => void run(async () => { await download(restaurant, { action: "pdf", order: order.id }, "danfe.pdf"); })}>
                        <PdfFileIcon />
                    </button>
                )}
                {note && ["authorized", "canceled"].includes(note.status) && (
                    <button type="button" title="Baixar XML" aria-label="Baixar XML da nota fiscal"
                        className="panel-fiscal-download inline-flex h-7 w-7 cursor-pointer items-center justify-center rounded-md panel-control-radius text-gray-500 panel-text-secondary transition-colors focus-visible:outline-2 focus-visible:outline-brand disabled:cursor-not-allowed disabled:opacity-40"
                        disabled={busy} onClick={() => void run(async () => { await download(restaurant, { action: "xml", order: order.id }, "nfce.xml"); })}>
                        <PanelIcon icon={Download} iconSize={16} aria-hidden="true" />
                    </button>
                )}
            </div>
        </div>
        <p className="text-xs panel-type-xs text-gray-600 panel-text-secondary">{note ? stateLabels[note.status] : queued ? "Aguardando emissão"
            : channel && !channelEnabled ? "Emissão desativada para este tipo de pedido"
            : missingDeliveryCpf ? "CPF não informado no pedido" : "Não emitida"}</p>
        {note?.number && <p className="text-xs panel-type-xs text-gray-600 panel-text-secondary">Nº {note.number} · Série {note.series} · {new Date(note.issued_at).toLocaleString("pt-BR")}</p>}
        {note?.access_key && <p className="break-all text-xs panel-type-xs text-gray-600 panel-text-secondary">{note.access_key}</p>}
        {note?.error && <p className="text-xs panel-type-xs text-red-700">{note.error}</p>}
        <div className="flex flex-wrap gap-1.5">
            {note?.status === "authorized" && order.status === "canceled" && <Button variant="secondary" className="!min-h-7 !px-2 !py-1 !text-xs !leading-4 !border-transparent !bg-gray-100 hover:!bg-gray-200" onClick={() => setCancel(value => !value)}>Cancelar nota</Button>}
            {canIssue && <Button variant="secondary" className="!min-h-7 !px-2 !py-1 !text-xs !leading-4 !border-transparent !bg-gray-100 hover:!bg-gray-200" onClick={() => setEdit(value => !value)}>
                {note ? "Corrigir e tentar novamente" : "Emitir NFC-e"}
            </Button>}
        </div>
        {edit && canIssue && <form onSubmit={submit} className="space-y-3">
            <label className="block text-sm panel-type-sm">Pagamento
                <select className="ml-2 rounded-md panel-control-radius border panel-control-border border-gray-300 panel-border-standard p-2" value={payment} required={requiresPayment} onChange={event => setPayment(event.target.value)}>
                    <option value="" disabled={requiresPayment}>{requiresPayment ? "Selecione" : "Do pedido"}</option>
                    {Object.entries({ dinheiro: "Dinheiro", "pix-entrega": "Pix na entrega", ...CARD_AT_DELIVERY_LABELS }).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
                    <option value="pix">Pix online</option>
                </select>
            </label>
            <Button type="submit" loading={busy}>Emitir nota</Button>
        </form>}
        {cancel && <form onSubmit={cancelSubmit} className="space-y-3">
            <Input name="reason" label="Justificativa" minLength={15} maxLength={255} required />
            <label className="flex gap-2 text-sm panel-type-sm"><input type="checkbox" name="noDispatch" required />A mercadoria não saiu do estabelecimento</label>
            <Button type="submit" loading={busy}>Confirmar cancelamento</Button>
        </form>}
        {error && <p role="alert" className="text-xs panel-type-xs text-red-700">{error}</p>}
    </section>;
}
