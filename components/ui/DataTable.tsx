"use client";

import type { HTMLAttributes, ReactNode } from "react";
import ListLoader from "./ListLoader";
import { ArrowDown, ArrowUp, ArrowUpDown, Inbox } from "lucide-react";
import { PanelIcon } from "@/components/ui/PanelIcon";

export function DataTableEmptyState({ message }: { message: ReactNode }) {
    return <div className="flex min-h-[184px] flex-col items-center justify-center gap-4 px-4 py-8 sm:min-h-[200px]">
        <div className="flex h-14 w-14 items-center justify-center rounded-[12px] border panel-control-border border-[#e2e5e9] bg-[#f7f8fa]">
            <PanelIcon icon={Inbox} iconSize={26} className="text-[#818994]" aria-hidden="true" />
        </div>
        <div className="max-w-lg text-sm panel-type-sm font-normal leading-6 text-[#626973]">{message}</div>
    </div>;
}

export type TableColumn<T> = { key: string; label: string; header?: ReactNode; render: (row: T) => ReactNode; className?: string; sortable?: boolean; rowHeader?: boolean };

export default function DataTable<T>({ columns, rows, rowKey, rowVariant, rowAttributes, sectionContent, onRowClick, loading, emptyMessage = "Nenhum resultado encontrado.", sortKey, sortDirection = "desc", onSort }: {
    columns: TableColumn<T>[]; rows: T[]; rowKey: (row: T) => string;
    rowVariant?: (row: T) => "default" | "section";
    rowAttributes?: (row: T) => Pick<HTMLAttributes<HTMLTableRowElement>, "id" | "hidden">;
    sectionContent?: (row: T) => ReactNode;
    onRowClick?: (row: T) => void; loading?: boolean; emptyMessage?: ReactNode;
    sortKey?: string; sortDirection?: "asc" | "desc"; onSort?: (key: string) => void;
}) {
    return <div data-ui="table" className="overflow-x-auto rounded-[10px] border panel-control-border border-[#e2e5e9] bg-white">
        <table className="w-full text-left text-[13px] tabular-nums [&_tbody_tr:last-child_td]:border-b-0 [&_tbody_tr:last-child_th]:border-b-0"><thead className="bg-[#f7f8fa] text-[#626973]"><tr>{columns.map(column => (
            <th key={column.key}
                aria-sort={column.sortable && onSort && sortKey === column.key ? (sortDirection === "asc" ? "ascending" : "descending") : undefined}
                className={`px-4 py-3.5 font-medium normal-case tracking-normal ${column.className ?? ""}`}>
                {column.sortable && onSort ? (
                    <button type="button" onClick={() => onSort(column.key)}
                        title={`Ordenar por ${column.label}`}
                        className="group inline-flex cursor-pointer items-center gap-1.5 text-left transition-colors hover:text-[#1d1d1d] focus-visible:rounded focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#d93d00]">
                        <span>{column.label}</span>
                        {sortKey === column.key
                            ? sortDirection === "asc" ? <PanelIcon icon={ArrowUp} iconSize={13} aria-hidden="true" /> : <PanelIcon icon={ArrowDown} iconSize={13} aria-hidden="true" />
                            : <PanelIcon icon={ArrowUpDown} iconSize={13} aria-hidden="true" className="opacity-0 transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100" />}
                    </button>
                ) : column.header ?? column.label}
            </th>
        ))}</tr></thead>
            <tbody>{loading ? <tr><td colSpan={columns.length} className="border-b border-[#e2e5e9] px-4 py-3.5"><ListLoader lines={6} /></td></tr> : rows.length === 0
                ? <tr>
                    <td colSpan={columns.length} className="px-4 py-0 text-center">
                        <DataTableEmptyState message={emptyMessage} />
                    </td>
                </tr>
                : rows.map(row => <tr key={rowKey(row)} {...rowAttributes?.(row)} tabIndex={onRowClick ? 0 : undefined} className={`transition-colors hover:bg-[#f7f8fa] ${rowVariant?.(row) === "section" ? "bg-[var(--panel-background)] font-medium" : ""} ${onRowClick ? "cursor-pointer" : ""}`}
                    onClick={() => onRowClick?.(row)} onKeyDown={event => { if (event.target === event.currentTarget && onRowClick && ["Enter", " "].includes(event.key)) { event.preventDefault(); onRowClick(row); } }}>
                    {rowVariant?.(row) === "section" && sectionContent ? (
                        <th colSpan={columns.length} scope="row" className="border-b border-[#e2e5e9] px-4 py-3.5 text-left font-medium">{sectionContent(row)}</th>
                    ) : columns.map(column => {
                        const Cell = column.rowHeader ? "th" : "td";
                        return <Cell key={column.key} scope={column.rowHeader ? "row" : undefined} data-label={column.label} className={`border-b border-[#e2e5e9] px-4 py-3.5 ${column.rowHeader ? "text-left font-[inherit]" : ""} ${column.className ?? ""}`}>{column.render(row)}</Cell>;
                    })}
                </tr>)}</tbody>
        </table>
    </div>;
}
