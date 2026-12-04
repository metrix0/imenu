"use client";

import { CollapsibleChevron, CollapsibleContent, useCollapsible } from "@/components/ui/CollapsibleSection";

import { useState } from "react";
import PagedTable from "./PagedTable";
import styles from "./dashboard.module.css";
import { DEV_BLAST_PAGE_SIZE } from "@/lib/dev/pagination";
import { statusPresentation } from "@/lib/dev/supportView";
import type { Connection } from "@/lib/dev/supportTypes";

export type MessageVariant = { label?: string; message: string };
export type Automation = { id: string; name: string; message: string | null; messages?: readonly MessageVariant[]; sender: string; criteria: string; trigger: string; limit: number | null; sharedLimit?: boolean; category?: string; priority?: number | null; cooldown?: string; limitLabel?: string };
export type Connections = { support: Connection | null; blast: Connection | null };

export function BlastSender({ sender, connections, inline = false }: { sender: string; connections?: Connections; inline?: boolean }) {
    if (sender === "both") return <span className={inline ? "inline-flex items-center gap-3 whitespace-nowrap" : "flex flex-col gap-1"}><BlastSender sender="blast" connections={connections} /><BlastSender sender="support" connections={connections} /></span>;
    const label = sender === "blast" ? "Blast" : "Suporte";
    if (!connections) return <span className="whitespace-nowrap">{label}</span>;

    const connection = sender === "blast" ? connections.blast : connections.support;
    const status = statusPresentation(connection);
    const healthy = connection?.desired_state === "connected" && connection.status === "WORKING";
    return <span className="inline-flex max-w-full items-center gap-2 whitespace-nowrap" title={connection?.last_error || status.label}>
        <span role="img" aria-label={status.label} className={`h-2 w-2 shrink-0 rounded-full ${healthy ? "bg-green-600" : connection?.status === "UNKNOWN" || !connection ? "bg-gray-400" : "bg-red-600"}`} />
        <span className="truncate">{label}</span>
    </span>;
}

export function BlastMessagePreview({ row }: { row: Pick<Automation, "id" | "message" | "messages"> }) {
    const variants: readonly MessageVariant[] = row.messages?.length ? row.messages : row.message ? [{ message: row.message }] : [];
    const unique = variants.filter((variant, index) => variants.findIndex(item => item.message === variant.message) === index);
    if (!unique.length) return <span className="text-xs text-gray-600">{row.id === "manual" ? "Definida no envio" : row.id === "followup" ? "Gerada pela IA" : "Sem histórico disponível"}</span>;
    return <details>
        <summary className="cursor-pointer whitespace-nowrap text-xs font-medium text-gray-600">{unique.length === 1 ? "Mensagem (1)" : `Mensagens (${unique.length})`}</summary>
        <div className="mt-2 min-w-[180px] space-y-3">
            {unique.map((variant, index) => <div key={index} className={index > 0 ? "border-t border-gray-200 pt-3" : ""}>
                {unique.length > 1 && <p className="mb-1 text-xs font-semibold text-gray-700">{variant.label || `Mensagem ${index + 1}`}</p>}
                <p className={`${styles.blastMessage} text-xs leading-5`}>{variant.message}</p>
            </div>)}
        </div>
    </details>;
}

export default function BlastAutomation({ automations, connections, loading, group }: {
    automations: readonly Automation[];
    connections?: Connections;
    loading?: boolean;
    group?: { label: string; description?: string; sender?: string; open: boolean; onOpenChange: (open: boolean) => void };
}) {
    const [page, setPage] = useState(0);
    const disclosure = useCollapsible(group);
    const pageSize = DEV_BLAST_PAGE_SIZE;
    const ordered = [...automations].sort((a, b) => (a.priority ?? 0) - (b.priority ?? 0));
    const pageCount = Math.max(1, Math.ceil(ordered.length / pageSize));
    const currentPage = Math.min(page, pageCount - 1);
    const table = <PagedTable data={{
        rows: ordered.slice(currentPage * pageSize, (currentPage + 1) * pageSize),
        total: automations.length, page: currentPage, pageCount,
    }} loading={loading} onPage={setPage} rowKey={row => row.id} columns={[
        { key: "priority", label: "Prioridade", className: "align-top tabular-nums", render: row => row.priority ?? <span title="Sem prioridade na fila">∞</span> },
        { key: "name", label: "Blast", className: "min-w-[180px] align-top", render: row => <p className="font-medium">{row.name}</p> },
        { key: "criteria", label: "Critérios", className: "min-w-[210px] align-top", render: row => <p className="max-w-80 text-xs panel-type-xs leading-5 text-gray-600 panel-text-secondary">{row.criteria}</p> },
        { key: "trigger", label: "Gatilho / envio", className: "min-w-[160px] align-top", render: row => <span className="text-xs panel-type-xs leading-5 text-gray-600 panel-text-secondary">{row.trigger}</span> },
        { key: "limit", label: "Limite", className: "min-w-[180px] align-top", render: row => <div className="space-y-1"><p className="font-medium">{row.limitLabel ?? (row.limit === null ? <span title="Sem teto diário global">∞</span> : `${row.limit}/dia${row.sharedLimit ? " (compartilhado)" : ""}`)}</p><p className="text-xs panel-type-xs text-gray-600 panel-text-secondary">{row.cooldown}</p></div> },
        { key: "message", label: "Mensagem", className: "min-w-[130px] align-top", render: row => <BlastMessagePreview row={row} /> },
        { key: "sender", label: "Remetente", className: "min-w-[110px] align-top", render: row => <BlastSender sender={row.sender} connections={connections} /> },
    ]} />;
    const className = `${styles.tableSection} min-w-0`;
    if (group) {
        return <section className={className} aria-label={group.label}>
            <button {...disclosure.triggerProps} className="mb-3 flex w-full cursor-pointer items-center gap-2 rounded-lg panel-radius-card border panel-control-border border-[#e2e5e9] bg-white px-4 py-3 text-left text-sm panel-type-sm font-semibold panel-weight-medium">
                <CollapsibleChevron expanded={disclosure.expanded} size="sm" />
                <span className="min-w-0 flex-1"><span className="block">{group.label} <span className="ml-1 text-xs font-normal text-gray-500">({automations.length})</span></span>{group.description && <span className="mt-1 block text-xs font-normal leading-5 text-gray-600 panel-text-secondary">{group.description}</span>}</span>
                {group.sender && <span className="ml-auto shrink-0 text-xs font-normal text-gray-600 panel-text-secondary"><BlastSender sender={group.sender} connections={connections} inline /></span>}
            </button>
            <CollapsibleContent id={disclosure.contentId} expanded={disclosure.expanded}>
                {table}
            </CollapsibleContent>
        </section>;
    }
    return <section className={className}><h2>Blasts automáticos</h2>{table}</section>;
}
