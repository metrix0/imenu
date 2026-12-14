"use client";

import type { ReactNode } from "react";
import { PanelIcon, WhatsApp } from "@/components/ui/PanelIcon";

export default function OrderWhatsAppBadge({ onClick, children }: { onClick: () => void; children?: ReactNode }) {
    return (
        <button
            type="button"
            className="inline-flex shrink-0 cursor-pointer items-center gap-1.5 whitespace-nowrap bg-transparent text-inherit font-[inherit] no-underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
            aria-label="Abrir conversa do pedido no WhatsApp"
            title="Abrir conversa do pedido no WhatsApp"
            onClick={event => { event.stopPropagation(); onClick(); }}
            onKeyDown={event => event.stopPropagation()}
        >
            <PanelIcon icon={WhatsApp} className="shrink-0 !text-green-600" />
            {children && <span>{children}</span>}
        </button>
    );
}
