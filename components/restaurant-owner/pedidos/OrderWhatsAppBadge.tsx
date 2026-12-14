"use client";

import Badge from "@/components/ui/Badge";
import { WhatsAppButtonIcon } from "@/components/ui/PanelIcon";

export default function OrderWhatsAppBadge({ onClick }: { onClick: () => void }) {
    return (
        <button
            type="button"
            className="inline-flex shrink-0 rounded-full focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
            aria-label="Abrir conversa do pedido no WhatsApp"
            title="Abrir conversa do pedido no WhatsApp"
            onClick={event => { event.stopPropagation(); onClick(); }}
            onKeyDown={event => event.stopPropagation()}
        >
            <Badge variant="success" className="!px-1.5 !py-0.5"><WhatsAppButtonIcon /></Badge>
        </button>
    );
}
