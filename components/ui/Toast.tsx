"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useReducer, useRef, useState, type ReactNode } from "react";
import { usePathname } from "next/navigation";
import { X } from "lucide-react";
import { PanelIcon } from "./PanelIcon";

export type ToastProps = {
    message: string;
    duration?: number;
    type?: "success" | "error" | "info";
    onClose?: () => void;
    action?: { label: string; onClick: () => void; placement?: "button" | "toast" };
    dismiss?: boolean | string;
    eventKey?: object | string | number;
};

type ToastEntry = ToastProps & { id: number; closing: boolean };
export type ToastQueueState = {
    visible: ToastEntry[];
    queued: ToastEntry[];
    cooldown: boolean;
    transition: number;
};
type QueueAction =
    | { type: "show"; entry: ToastEntry }
    | { type: "dismiss"; id: number }
    | { type: "finish"; id: number }
    | { type: "advance" }
    | { type: "reset" };

const MAX_VISIBLE = 2;
const EXIT_MS = 300;
const STACK_REFLOW_MS = 200;
const QUEUE_DELAY_MS = 600;
export const initialToastQueue: ToastQueueState = { visible: [], queued: [], cooldown: false, transition: 0 };

export function toastQueueReducer(state: ToastQueueState, action: QueueAction): ToastQueueState {
    switch (action.type) {
        case "show":
            if (!state.cooldown && !state.queued.length && state.visible.length < MAX_VISIBLE) {
                return { ...state, visible: [...state.visible, action.entry] };
            }
            return { ...state, queued: [...state.queued, action.entry] };
        case "dismiss":
            return {
                ...state,
                visible: state.visible.map(entry => entry.id === action.id ? { ...entry, closing: true } : entry),
                queued: state.queued.filter(entry => entry.id !== action.id),
            };
        case "finish":
            if (!state.visible.some(entry => entry.id === action.id)) return state;
            return {
                ...state,
                visible: state.visible.filter(entry => entry.id !== action.id),
                cooldown: true,
                transition: state.transition + 1,
            };
        case "advance": {
            if (!state.cooldown) return state;
            if (!state.queued.length || state.visible.length >= MAX_VISIBLE) return { ...state, cooldown: false };
            const visible = [...state.visible, state.queued[0]];
            const queued = state.queued.slice(1);
            return { visible, queued, cooldown: queued.length > 0 && visible.length < MAX_VISIBLE, transition: state.transition + 1 };
        }
        case "reset":
            return initialToastQueue;
    }
}

type ToastManager = { show: (options: ToastProps) => number; dismiss: (id: number) => void };
const ToastContext = createContext<ToastManager | null>(null);

export function useToastManager() {
    return useContext(ToastContext);
}

export function ToastProvider({ children }: { children: ReactNode }) {
    const pathname = usePathname() || "";
    const enabled = pathname === "/painel" || pathname.startsWith("/painel/") ||
        pathname === "/restaurante/criar" || pathname.startsWith("/restaurante/criar/");
    const [state, dispatch] = useReducer(toastQueueReducer, initialToastQueue);
    const sequence = useRef(0);
    const show = useCallback((options: ToastProps) => {
        const id = ++sequence.current;
        dispatch({ type: "show", entry: { ...options, id, closing: false } });
        return id;
    }, []);
    const dismiss = useCallback((id: number) => dispatch({ type: "dismiss", id }), []);
    const finish = useCallback((id: number) => dispatch({ type: "finish", id }), []);
    const manager = useMemo(() => ({ show, dismiss }), [show, dismiss]);

    useEffect(() => {
        if (!enabled) dispatch({ type: "reset" });
    }, [enabled]);
    useEffect(() => {
        if (!state.cooldown) return;
        const timer = window.setTimeout(() => dispatch({ type: "advance" }), QUEUE_DELAY_MS);
        return () => window.clearTimeout(timer);
    }, [state.cooldown, state.transition]);

    return (
        <ToastContext.Provider value={enabled ? manager : null}>
            {children}
            {enabled && state.visible.length > 0 && (
                <div data-ui="toast-stack" className="panel-essencial pointer-events-none fixed left-1/2 top-4 z-[5000] flex w-[calc(100%-2rem)] max-w-[440px] -translate-x-1/2 flex-col sm:left-4 sm:w-auto sm:translate-x-0 sm:items-start">
                    {state.visible.map(entry => <ManagedToast key={entry.id} entry={entry} dismiss={dismiss} finish={finish} />)}
                </div>
            )}
        </ToastContext.Provider>
    );
}

function ToastCard({ message, type = "info", action, dismiss, visible, onDismiss, fixed = false }: ToastProps & {
    visible: boolean; onDismiss: () => void; fixed?: boolean;
}) {
    const colors = { success: "bg-[var(--im-menu-toast-success,#16a34a)]", error: "bg-red-600", info: "bg-gray-800" };
    const clickToast = action && action.placement !== "button";
    const runAction = () => {
        try { action?.onClick(); }
        finally { onDismiss(); }
    };
    const actionStyle = "shrink-0 cursor-pointer whitespace-nowrap rounded-md px-2 py-1.5 text-xs panel-type-xs font-medium text-white transition-colors duration-200 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white sm:px-2.5";
    const messageStyle = "min-w-0 flex-auto line-clamp-2 break-words font-normal";
    return (
        <div data-ui="toast" data-type={type} role="status" aria-live="polite" aria-hidden={!visible}
            className={`${fixed ? "fixed left-1/2 top-4 z-[5000] w-[calc(100%-2rem)] max-w-[440px] -translate-x-1/2 sm:left-4 sm:w-auto" : "w-full max-w-full sm:w-fit"} rounded-lg panel-radius-card text-center text-sm panel-type-sm font-medium text-white shadow-xl transition-all duration-300 ${colors[type]} ${visible ? "pointer-events-auto translate-y-0 opacity-100 sm:translate-x-0" : "pointer-events-none -translate-y-3 opacity-0 sm:-translate-x-full sm:translate-y-0"}`}>
            <div className={`flex min-w-0 flex-nowrap items-center gap-x-3 ${clickToast ? "" : "px-4 py-3"} ${action || dismiss ? "text-left" : "justify-center sm:justify-start sm:text-left"}`}>
                {clickToast ? (
                    <button type="button" disabled={!visible} onClick={runAction} className="flex min-w-0 flex-1 cursor-pointer flex-nowrap items-center justify-between gap-x-3 rounded px-4 py-3 text-left focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white">
                        <span className={messageStyle} title={message}>{message}</span>
                        <span className="shrink-0 whitespace-nowrap text-xs panel-type-xs underline underline-offset-2">{action.label}</span>
                    </button>
                ) : <span className={messageStyle} title={message}>{message}</span>}
                {(action?.placement === "button" || dismiss) && (
                    <div className={`ml-auto flex shrink-0 flex-nowrap items-center gap-1.5 ${clickToast ? "pr-3" : ""}`}>
                        {action?.placement === "button" && <button type="button" disabled={!visible} className={`${actionStyle} bg-white/15 hover:bg-white/25`} onClick={runAction}>{action.label}</button>}
                        {typeof dismiss === "string" ? (
                            <button type="button" disabled={!visible} className={`${actionStyle} hover:bg-white/15`} onClick={onDismiss}>{dismiss}</button>
                        ) : dismiss && (
                            <button type="button" disabled={!visible} aria-label="Dispensar notificação" className={`${actionStyle} !px-1.5 hover:bg-white/15`} onClick={onDismiss}><PanelIcon icon={X} iconSize={16} /></button>
                        )}
                    </div>
                )}
            </div>
        </div>
    );
}

function ManagedToast({ entry, dismiss, finish }: {
    entry: ToastEntry;
    dismiss: (id: number) => void;
    finish: (id: number) => void;
}) {
    const [entered, setEntered] = useState(false);
    const [collapsed, setCollapsed] = useState(false);
    const close = useCallback(() => dismiss(entry.id), [dismiss, entry.id]);
    useEffect(() => {
        let enterFrame = 0;
        const initialFrame = requestAnimationFrame(() => {
            enterFrame = requestAnimationFrame(() => setEntered(true));
        });
        return () => { cancelAnimationFrame(initialFrame); cancelAnimationFrame(enterFrame); };
    }, []);
    useEffect(() => {
        if (!entered || entry.closing) return;
        const timer = window.setTimeout(close, entry.duration ?? 3000);
        return () => window.clearTimeout(timer);
    }, [entered, entry.closing, entry.duration, close]);
    useEffect(() => {
        if (!entry.closing) return;
        // The toast keeps its space while it slides away, then the stack contracts.
        const timer = window.setTimeout(() => setCollapsed(true), EXIT_MS);
        return () => window.clearTimeout(timer);
    }, [entry.closing]);
    useEffect(() => {
        if (!collapsed) return;
        const timer = window.setTimeout(() => {
            finish(entry.id);
            entry.onClose?.();
        }, STACK_REFLOW_MS);
        return () => window.clearTimeout(timer);
    }, [collapsed, entry.id, entry.onClose, finish]);

    return (
        <div data-toast-id={entry.id} className={`grid min-w-0 max-w-full grid-cols-[minmax(0,1fr)] transition-[grid-template-rows,margin-bottom] duration-200 ${collapsed ? "mb-0 grid-rows-[0fr]" : "mb-3 grid-rows-[1fr] sm:mb-2"}`}>
            <div className="min-h-0 min-w-0">
                <ToastCard {...entry} visible={entered && !entry.closing} onDismiss={close} />
            </div>
        </div>
    );
}

// Existing declarative callers submit to the manager without owning the toast's lifetime.
function ManagedToastSource({ manager, ...props }: ToastProps & { manager: ToastManager }) {
    const latest = useRef(props);
    latest.current = props;
    const mounted = useRef(false);
    const registration = useRef<{ signature: string; eventKey?: ToastProps["eventKey"]; id: number } | null>(null);
    const signature = JSON.stringify([props.message, props.type, props.duration, props.action?.label, props.action?.placement, props.dismiss]);
    useEffect(() => {
        mounted.current = true;
        if (registration.current?.signature !== signature || registration.current.eventKey !== props.eventKey) {
            const options = latest.current;
            const id = manager.show({
                ...options,
                onClose: () => {
                    if (mounted.current && registration.current?.id === id) latest.current.onClose?.();
                },
            });
            registration.current = { signature, eventKey: props.eventKey, id };
        }
        return () => { mounted.current = false; };
    }, [manager, signature, props.eventKey]);
    return null;
}

function LocalToast(props: ToastProps) {
    const { duration = 3000, onClose } = props;
    const [visible, setVisible] = useState(false);
    const [mounted, setMounted] = useState(true);
    const dismissal = useRef<number | null>(null);
    const close = () => {
        if (dismissal.current !== null) return;
        setVisible(false);
        dismissal.current = window.setTimeout(() => { setMounted(false); onClose?.(); }, EXIT_MS);
    };
    useEffect(() => {
        const enter = requestAnimationFrame(() => setVisible(true));
        const leave = window.setTimeout(() => setVisible(false), duration);
        const remove = window.setTimeout(() => { if (dismissal.current === null) { setMounted(false); onClose?.(); } }, duration + EXIT_MS);
        return () => { cancelAnimationFrame(enter); clearTimeout(leave); clearTimeout(remove); };
    }, [duration, onClose]);
    useEffect(() => () => { if (dismissal.current !== null) clearTimeout(dismissal.current); }, []);
    return mounted ? <ToastCard {...props} visible={visible} onDismiss={close} fixed /> : null;
}

export default function Toast(props: ToastProps) {
    const manager = useToastManager();
    return manager ? <ManagedToastSource {...props} manager={manager} /> : <LocalToast {...props} />;
}
