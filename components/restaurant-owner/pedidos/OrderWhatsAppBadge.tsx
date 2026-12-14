"use client";

import type { ReactNode } from "react";
import { WhatsAppButtonIcon } from "@/components/ui/PanelIcon";

export default function OrderWhatsAppBadge({ onClick, children }: { onClick: () => void; children?: ReactNode }) {
    return (
        <button
            type="button"
            className="inline-flex shrink-0 cursor-pointer items-center gap-1.5 whitespace-nowrap !text-green-700 hover:!text-green-800 hover:underline underline-offset-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
            aria-label="Abrir conversa do pedido no WhatsApp"
            title="Abrir conversa do pedido no WhatsApp"
            onClick={event => { event.stopPropagation(); onClick(); }}
            onKeyDown={event => event.stopPropagation()}
        >
            <WhatsAppButtonIcon className="shrink-0 !text-inherit" />
            {children}
        </button>
    );
}
