"use client";

import { createContext, useCallback, useContext, useEffect, useId, useState, type ReactNode, type ComponentPropsWithRef } from "react";
import { Check, CircleAlert } from "lucide-react";
import Loader from "./Loader";
import { PanelIcon } from "@/components/ui/PanelIcon";

export type SaveState = "idle" | "saving" | "saved" | "error";

function SaveStatusBadge({ status, className = "" }: { status: SaveState; className?: string }) {
    if (status === "idle") return null;
    const Icon = status === "error" ? CircleAlert : Check;
    return (
        <span role="status" aria-live="polite" aria-atomic="true" data-ui="save-status" data-state={status}
            className={`inline-flex shrink-0 items-center gap-2 rounded-full border panel-control-border px-3 py-1.5 text-xs panel-type-xs font-medium ${status === "error" ? "border-red-200 bg-red-50 text-red-700" : status === "saving" ? "border-gray-200 panel-border-standard bg-gray-50 panel-bg-canvas text-gray-600 panel-text-secondary" : "border-green-200 bg-green-50 text-green-800"} ${className}`}>
            {status === "saving" ? <Loader className="!h-3.5 !w-3.5 !border-2 motion-reduce:animate-none!" /> : <PanelIcon icon={Icon} iconSize={14} aria-hidden="true" />}
            {status === "saving" ? "Salvando..." : status === "error" ? "Não salvo" : "Tudo salvo"}
        </span>
    );
}

type Entry = { status: SaveState; changed: boolean };
export function aggregatePageSaveStatus(entries: Record<string, Entry>): SaveState {
    const active = Object.values(entries).filter(entry => entry.changed);
    return !active.length ? "idle"
        : active.some(entry => entry.status === "error" || entry.status === "idle") ? "error"
        : active.some(entry => entry.status === "saving") ? "saving" : "saved";
}
const PageSaveStateContext = createContext<SaveState>("idle");
const PageSaveContext = createContext<((id: string, status: SaveState) => void) | null>(null);

// A page owns one indicator. Sources report independently and keep failures visible.
export function PageSaveStatusProvider({ children }: { children: ReactNode }) {
    const [entries, setEntries] = useState<Record<string, Entry>>({});
    const report = useCallback((id: string, status: SaveState) => {
        setEntries(previous => {
            const old = previous[id];
            const changed = Boolean(old?.changed || status === "saving");
            if (old?.status === status && old.changed === changed) return previous;
            return { ...previous, [id]: { status, changed } };
        });
    }, []);
    const status = aggregatePageSaveStatus(entries);
    return <PageSaveContext.Provider value={report}>
        <PageSaveStateContext.Provider value={status}>{children}</PageSaveStateContext.Provider>
    </PageSaveContext.Provider>;
}

export default function SaveStatus({ status, className = "" }: { status: SaveState; className?: string }) {
    const report = useContext(PageSaveContext);
    const id = useId();
    useEffect(() => { report?.(id, status); }, [report, id, status]);
    // Retain a source's last result if its editor is collapsed/unmounted.
    return report ? null : <SaveStatusBadge status={status} className={className} />;
}

// One page heading: title, description, actions and the aggregated save indicator.
export function PageHeader({ title, description, actions, children, className = "", rowClassName = "flex min-w-0 flex-wrap items-center justify-between gap-3", titleContainerClassName, titleProps, actionsClassName = "ml-auto flex max-w-full shrink-0 flex-wrap items-center justify-end gap-2" }: {
    title?: ReactNode;
    description?: ReactNode;
    actions?: ReactNode;
    rowClassName?: string;
    titleContainerClassName?: string;
    titleProps?: ComponentPropsWithRef<"h1">;
    actionsClassName?: string;
    children?: ReactNode;
    className?: string;
}) {
    const status = useContext(PageSaveStateContext);
    const hasActions = title !== undefined && Boolean(actions);
    return <header className={`flex min-w-0 items-start justify-between gap-4 ${className}`} data-ui="page-save-header">
        <div className="min-w-0 flex-1 [&_h1]:!text-[25px] [&_h1]:!leading-8 [&_h1]:!font-bold [&_h1]:!text-gray-900 md:[&_h1]:!text-[28px] md:[&_h1]:!leading-[34px] [&_h1]:!m-0 [&_h1+p]:!mt-1 [&_h1+p]:!text-sm [&_h1+p]:!leading-5 [&_h1+p]:!text-gray-500">
            {title !== undefined ? <div className={rowClassName}>
                <div className={titleContainerClassName ?? (hasActions ? "min-w-0 flex-auto [&>p]:[contain:inline-size]" : "min-w-0 flex-1")}>
                    <h1 {...titleProps}>{title}</h1>
                    {description && <p>{description}</p>}
                </div>
                {actions && <div className={actionsClassName}>
                    {status !== "idle" && <div className="shrink-0" data-ui="page-save-status"><SaveStatusBadge status={status} /></div>}
                    {actions}
                </div>}
            </div> : null}
            {children}
        </div>
        {!hasActions && status !== "idle" && <div className="shrink-0 pt-1" data-ui="page-save-status">
            <SaveStatusBadge status={status} />
        </div>}
    </header>;
}

// Legacy callers share the exact same heading implementation.
export const PageSaveHeader = PageHeader;
