"use client";
import { useEffect, useState } from "react";

interface ToastProps { message: string; duration?: number; type?: "success" | "error" | "info"; onClose?: () => void; action?: { label: string; onClick: () => void }; }

export default function Toast({ message, duration = 3000, type = "info", onClose, action }: ToastProps) {
    const [visible, setVisible] = useState(false);
    const [mounted, setMounted] = useState(true);

    useEffect(() => {
        const enter = requestAnimationFrame(() => setVisible(true));
        const leave = window.setTimeout(() => setVisible(false), duration);
        const remove = window.setTimeout(() => { setMounted(false); onClose?.(); }, duration + 300);
        return () => { cancelAnimationFrame(enter); clearTimeout(leave); clearTimeout(remove); };
    }, [duration, onClose]);

    if (!mounted) return null;
    const colors = { success: "bg-[var(--im-menu-toast-success,#16a34a)]", error: "bg-red-600", info: "bg-gray-800" };
    return (
        <div className={`fixed left-1/2 top-4 z-[5000] w-[calc(100%-2rem)] max-w-md -translate-x-1/2 rounded-lg panel-radius-card text-center text-sm panel-type-sm font-medium text-white shadow-xl transition-all duration-300 sm:left-4 sm:w-auto sm:max-w-lg sm:text-left ${colors[type]} ${action ? "" : "px-4 py-3"} ${visible ? "translate-y-0 opacity-100 sm:translate-x-0" : "-translate-y-3 opacity-0 sm:-translate-x-full sm:translate-y-0"}`} role="status" aria-live="polite">
            {action ? (
                <button type="button" onClick={action.onClick} className="flex w-full cursor-pointer flex-wrap items-center justify-between gap-x-4 gap-y-1 rounded-lg px-4 py-3 text-left focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white">
                    <span className="min-w-0 break-words">{message}</span>
                    <span className="shrink-0 text-xs panel-type-xs underline underline-offset-2">{action.label}</span>
                </button>
            ) : <span className="break-words">{message}</span>}
        </div>
    );
}
