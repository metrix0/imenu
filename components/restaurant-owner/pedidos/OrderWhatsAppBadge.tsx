"use client";

import Badge from "@/components/ui/Badge";
import { PanelIcon, WhatsApp } from "@/components/ui/PanelIcon";

export default function OrderWhatsAppBadge({ onClick, sourceBadge = false }: { onClick?: () => void; sourceBadge?: boolean }) {
    if (!onClick) return sourceBadge ? <Badge variant="success">WhatsApp</Badge> : null;
    return (
        <button
            type="button"
            className="inline-flex shrink-0 cursor-pointer items-center gap-1.5 whitespace-nowrap bg-transparent text-inherit font-[inherit] no-underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
            aria-label="Abrir conversa do pedido no WhatsApp"
            title="Abrir conversa do pedido no WhatsApp"
            onClick={event => { event.stopPropagation(); onClick(); }}
            onKeyDown={event => event.stopPropagation()}
        >
            {sourceBadge ? <Badge variant="success" className="cursor-pointer">WhatsApp</Badge> : <PanelIcon icon={WhatsApp} iconSize={16} className="shrink-0 !text-green-600" />}
        </button>
    );
}
