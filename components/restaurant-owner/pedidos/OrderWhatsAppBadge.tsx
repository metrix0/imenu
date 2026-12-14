"use client";

import Badge from "@/components/ui/Badge";
import { PanelIcon, WhatsApp } from "@/components/ui/PanelIcon";

export default function OrderWhatsAppBadge({ onClick, sourceBadge = false, label = "WhatsApp" }: { onClick?: () => void; sourceBadge?: boolean; label?: string }) {
    if (!onClick) return sourceBadge ? <Badge variant={label === "Ver conversa" ? "neutral" : "success"}>{label}</Badge> : null;
    return (
        <button
            type="button"
            className="inline-flex shrink-0 cursor-pointer items-center gap-1.5 whitespace-nowrap bg-transparent text-inherit font-[inherit] no-underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
            aria-label={label === "WhatsApp" ? "Abrir conversa do pedido no WhatsApp" : label}
            title="Abrir conversa do pedido no WhatsApp"
            onClick={event => { event.stopPropagation(); onClick(); }}
            onKeyDown={event => event.stopPropagation()}
        >
            {sourceBadge ? <Badge variant={label === "Ver conversa" ? "neutral" : "success"} className="cursor-pointer">{label}</Badge> : <PanelIcon icon={WhatsApp} iconSize={16} className="shrink-0 !text-green-600" />}
        </button>
    );
}
