"use client";

import { useEffect, useState } from "react";
import {Eye} from "lucide-react";
import Button from "@/components/ui/Button";
import Badge from "@/components/ui/Badge";
import Tabs from "@/components/ui/Tabs";
import DevDialog from "./DevDialog";
import PagedTable, { type PageData } from "./PagedTable";
import { useDevProfile } from "./DevProfileProvider";
import styles from "./dashboard.module.css";
import { devJson } from "@/lib/dev/client";
import { formatDateTime } from "@/lib/dev/dashboardFormat";
import { formatPhone } from "@/lib/dev/supportView";
import BlastAutomation, { BlastSender, type Automation, type Connections } from "./BlastAutomation";
import { RECOVERY_DAILY_LIMIT, RECOVERY_COOLDOWN_DAYS, RECOVERY_SHARED_COOLDOWN_DAYS, RECOVERY_PRIORITY_LOOKBACK_DAYS } from "@/lib/dev/abandonedBlast";
import { PLUS_FEEDBACK_DAILY_LIMIT } from "@/lib/dev/plusFeedbackBlast";

type Target = { restaurant_id: string; name: string; kind: string };
type Destination = { phone?: string | null; profiles?: Target[] };
type Group = Destination & { id: string; created_at: string; message: string; sender: string; campaign_id: string | null; status?: string; total: number; sent: number; failed: number };
type Recipient = Destination & { id: string; message: string; status: string; error: string | null; sent_at: string | null; scheduled_at?: string };
type Data = PageData<Group> & { automations: Automation[] };
const empty = <T,>(): PageData<T> => ({ rows: [], total: 0, page: 0, pageCount: 1 });
const compactButton = "!min-h-8 !px-3 !py-1.5 whitespace-nowrap";
const automationGroups = [
    { id: "recovery", label: "Recuperação e ativação", description: `${RECOVERY_DAILY_LIMIT}/dia compartilhados · churn antes de ativação · GMV de 30 dias` },
    { id: "plus", label: "iMenu Plus", description: `Feedback: ${PLUS_FEEDBACK_DAILY_LIMIT}/dia independentes · avisos e boas-vindas diretos` },
    { id: "payouts", label: "Repasses", description: "Avisos diretos pelo Blast · deduplicação por loja/dia" },
    { id: "support", label: "Suporte", description: "Follow-up em processamento independente" },
    { id: "manual", label: "Campanhas manuais", description: "Envio direto ou pela fila de campanhas" },
] as const;

function groupLabel(row: Group) {
    if (row.id.startsWith("payout-pix-warning:")) return "Aviso preventivo de Pix";
    return row.id.startsWith("automation:recovery:") ? "Recuperação e ativação" : row.id === "automation:plus-feedback" ? "Feedback · 1º mês Plus" : row.id.startsWith("congratulations:") ? "Boas-vindas iMenu Plus" : row.id.startsWith("followup:") ? "Follow-up" : row.id.startsWith("customer:") ? "Automação de clientes" : row.id.startsWith("payout:") ? "Problemas com repasse" : row.id.startsWith("expiry:") ? "Vencimento iMenu Plus" : null;
}
function SendProgress({ row }: { row: Group }) {
    return <div className="tabular-nums"><span className="whitespace-nowrap">{row.sent} / {row.total}</span>{row.failed > 0 && <p className="text-xs text-red-700">{row.failed} falha(s)</p>}</div>;
}
export default function BlastHistorySection({ refreshKey = 0, connections }: { refreshKey?: number; connections: Connections }) {
    const { openProfile } = useDevProfile();
    const [page, setPage] = useState(0);
    const [openAutomationGroups, setOpenAutomationGroups] = useState<string[]>(["recovery"]);
    const [recipientPage, setRecipientPage] = useState(0);
    const [revision, setRevision] = useState(0);
    const [data, setData] = useState<Data | null>(null);
    const [recipients, setRecipients] = useState(empty<Recipient>);
    const [campaigns, setCampaigns] = useState(empty<Group>);
    const [selected, setSelected] = useState<Group | null>(null);
    const [view, setView] = useState("Destinatários");
    const [error, setError] = useState("");
    const [loading, setLoading] = useState(true);
    const [detailsLoading, setDetailsLoading] = useState(true);
    const [action, setAction] = useState("");
    useEffect(() => {
        const controller = new AbortController(); setLoading(true);
        void devJson<Data>(`/api/dev/support?section=blasts&page=${page}`, { signal: controller.signal }).then(result => { setData(result); setError(""); }).catch(e => { if (!controller.signal.aborted) setError(e.message); }).finally(() => { if (!controller.signal.aborted) setLoading(false); });
        return () => controller.abort();
    }, [page, revision, refreshKey]);
    useEffect(() => {
        if (!selected) return;
        const controller = new AbortController(); setDetailsLoading(true);
        void devJson<PageData<Recipient>>(`/api/dev/support?section=blasts&group=${encodeURIComponent(selected.id)}&page=${recipientPage}${view === "Campanhas" ? "&view=campaigns" : ""}`, { signal: controller.signal }).then(result => { if (view === "Campanhas") setCampaigns(result as unknown as PageData<Group>); else setRecipients(result); }).catch(e => { if (!controller.signal.aborted) setError(e.message); }).finally(() => { if (!controller.signal.aborted) setDetailsLoading(false); });
        return () => controller.abort();
    }, [selected, recipientPage, revision, view]);
    const openDetails = (row: Group) => { setRecipientPage(0); setRecipients(empty<Recipient>()); setView("Destinatários"); setSelected(row); };
    async function changeStatus(row: Group, nextStatus: string) {
        setAction(row.id); setError("");
        try { await devJson("/api/dev/support", { method: "POST", body: JSON.stringify({ action: "set_blast_status", id: row.campaign_id, nextStatus }) }); setRevision(r => r + 1); }
        catch (e) { setError((e as Error).message); } finally { setAction(""); }
    }
    const campaignActions = (row: Group) => <div className="flex gap-2" onClick={e => e.stopPropagation()}>{row.status === "running" && <Button variant="secondary" className={compactButton} loading={action === row.id} onClick={() => void changeStatus(row, "pause")}>Pausar</Button>}{row.status === "paused" && <Button variant="secondary" className={compactButton} loading={action === row.id} onClick={() => void changeStatus(row, "resume")}>Retomar</Button>}{["running", "paused"].includes(row.status || "") && <Button variant="secondary" className={compactButton} loading={action === row.id} onClick={() => void changeStatus(row, "cancel")}>Parar</Button>}</div>;
    const destination = (row: Destination, group?: Group) => row.profiles?.length ? <div className="flex flex-wrap gap-x-3 gap-y-1">{row.profiles.map(target => <button key={target.restaurant_id} className={styles.profileLink} title={target.name} onClick={event => { event.stopPropagation(); setSelected(null); openProfile({ id: target.restaurant_id, name: target.name }); }}><span className="max-w-40 truncate">{target.name}</span><Badge variant="neutral" className="shrink-0 whitespace-nowrap">{target.kind === "Dono e loja" ? "Dono/loja" : target.kind}</Badge></button>)}</div> : row.phone ? <span className="whitespace-nowrap">{formatPhone(row.phone)}</span> : group ? <button className={styles.profileLink} onClick={event=>{event.stopPropagation();openDetails(group);}}>{group.total} destinatário(s)</button> : "—";
    return <>
        {error && <p role="alert" className="text-sm panel-type-sm text-red-700">{error}</p>}
        <section className={`${styles.tableSection} ${styles.blastTable} ${styles.blastMain}`} aria-label="Blasts">
            <PagedTable data={data ?? empty<Group>()} loading={loading && data?.page !== page} onPage={setPage} rowKey={r => r.id} onRowClick={openDetails} columns={[
                { key: "date", label: "Data", className: styles.dateCell, render: r => formatDateTime(r.created_at) },
                { key: "message", label: "Blast", render: r => groupLabel(r) ? <Badge variant="neutral">{groupLabel(r)}</Badge> : <p className={styles.blastPreview}>{r.message}</p> },
                { key: "destination", label: "Destino", render: r => destination(r, r) },
                { key: "progress", label: "Envios", render: r => <SendProgress row={r} /> },
                { key: "sender", label: "Remetente", render: r => <BlastSender sender={r.sender} connections={connections} /> },
                { key: "details", label: "", render: r => <button type="button" title="Ver detalhes" aria-label="Ver detalhes do blast" className="cursor-pointer rounded-md panel-control-radius p-2 text-gray-500 panel-text-secondary hover:bg-gray-100 hover:text-brand" onClick={event=>{event.stopPropagation();openDetails(r);}}><Eye size={16} aria-hidden="true"/></button> },
            ]} />
        </section>
        <section className={styles.tableSection}>
            <h2>Regras, grupos e prioridades</h2>
            <div className={`${styles.section} mb-4`}>
                <div className={styles.sectionHeader}>
                    <div><h2>Como os envios são ordenados</h2><p>Não existe uma prioridade global entre envios diretos, follow-ups e campanhas.</p></div>
                </div>
                <div className="grid gap-5 px-5 py-4 text-sm sm:grid-cols-2">
                    <div className="space-y-2"><h3 className="font-medium">Seleção · recuperação e ativação</h3>
                        <p className="text-xs leading-5 text-gray-600 panel-text-secondary">1. Churn antes de ativação.</p>
                        <p className="text-xs leading-5 text-gray-600 panel-text-secondary">2. Na ativação, preferência por quem não recebeu blast em {RECOVERY_PRIORITY_LOOKBACK_DAYS} dias.</p>
                        <p className="text-xs leading-5 text-gray-600 panel-text-secondary">3. Maior GMV de pedidos concluídos fora de mesas nos últimos 30 dias; empate pelo tipo de blast e ID da conta.</p>
                        <p className="text-xs leading-5 text-gray-600 panel-text-secondary">Deduplica conta e telefone; {RECOVERY_COOLDOWN_DAYS} dias de intervalo geral, {RECOVERY_SHARED_COOLDOWN_DAYS} dias para ativação; feedback do Plus não entra no histórico geral de recuperação.</p>
                    </div>
                    <div className="space-y-2"><h3 className="font-medium">Despacho · fila de campanhas</h3>
                        <p className="text-xs leading-5 text-gray-600 panel-text-secondary">A cada 10 min: até 3 destinatários por execução, com pausa de 3–5 s entre processamentos. Ordem por horário agendado e ID, não por grupo.</p>
                        <p className="text-xs leading-5 text-gray-600 panel-text-secondary">Com limite diário: 08:00–21:00. Sem cadência: slots a cada 25 s. Todos os horários em São Paulo.</p>
                        <p className="text-xs leading-5 text-gray-600 panel-text-secondary">Recuperação expira no fim do dia; limites contam tentativas e as condições de elegibilidade são rechecadas antes do envio.</p>
                    </div>
                </div>
            </div>
            <div className="space-y-3">
                {automationGroups.map(group => <BlastAutomation key={group.id} automations={(data?.automations ?? []).filter(row => row.category === group.id)} connections={connections} loading={loading && !data} group={{
                    label: group.label, description: group.description, open: openAutomationGroups.includes(group.id),
                    onOpenChange: open => setOpenAutomationGroups(current => open ? [...current.filter(id => id !== group.id), group.id] : current.filter(id => id !== group.id)),
                }} />)}
            </div>
        </section>
        <DevDialog title={selected ? groupLabel(selected) || "Detalhes do blast" : "Detalhes do blast"} open={Boolean(selected)} onClose={() => setSelected(null)}>
            <div className={`space-y-5 ${styles.blastTable}`}>
                {selected && !selected.id.startsWith("automation:") && <p className="whitespace-pre-wrap break-words text-sm panel-type-sm leading-6">{selected.message}</p>}
                {selected && campaignActions(selected)}
                {selected?.id?.startsWith("automation:") && <Tabs tabs={["Destinatários", "Campanhas"]} active={view} onChange={value => { setView(value); setRecipientPage(0); }} />}
                {view === "Campanhas" ? <PagedTable data={campaigns} loading={detailsLoading} rowKey={r => r.id} onPage={setRecipientPage} columns={[
                    { key: "date", label: "Data", render: r => formatDateTime(r.created_at) },
                    { key: "message", label: "Campanha", render: r => <p className={styles.blastPreview}>{r.message}</p> },
                    { key: "progress", label: "Envios", render: r => <SendProgress row={r} /> },
                    { key: "details", label: "", render: r => <button type="button" title="Ver detalhes" aria-label="Ver detalhes do blast" className="cursor-pointer rounded-md panel-control-radius p-2 text-gray-500 panel-text-secondary hover:bg-gray-100 hover:text-brand" onClick={event=>{event.stopPropagation();openDetails(r);}}><Eye size={16} aria-hidden="true"/></button> },
                    { key: "actions", label: "", render: campaignActions },
                ]} /> : <PagedTable data={recipients} loading={detailsLoading} rowKey={r => r.id} onPage={setRecipientPage} columns={[
                    { key: "destination", label: "Destino", render: r => destination(r) },
                    { key: "phone", label: "Contato", render: r => formatPhone(r.phone || "") },
                    { key: "message", label: "Mensagem", render: r => <p className={styles.blastMessage}>{r.message}</p> },
                    { key: "status", label: "Status", render: r => <span title={r.error || undefined}>{r.status}</span> },
                    { key: "date", label: "Data", className: styles.dateCell, render: r => r.sent_at ? formatDateTime(r.sent_at) : r.scheduled_at ? formatDateTime(r.scheduled_at) : "—" },
                ]} />}
            </div>
        </DevDialog>
    </>;
}
