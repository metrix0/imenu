"use client";

import { useState } from "react";
import type { Conversation } from "@/lib/dev/supportTypes";
import { formatPhone } from "@/lib/dev/supportView";
import DevDialog from "./DevDialog";
import SupportConversation from "./SupportConversation";

export type SupportConversationTarget = Pick<Conversation, "id" | "mode"> &
    Partial<Pick<Conversation, "restaurant_name" | "customer_name" | "phone">> & { possibleHandoff?: boolean };

export type ActiveSupportConversation = {
    conversation: SupportConversationTarget | null;
    description?: string;
    onSent?: () => void;
};

export default function SupportConversationDialog({
    active,
    onClose,
}: {
    active: ActiveSupportConversation | null;
    onClose: () => void;
}) {
    const [sending, setSending] = useState(false);

    const contactName = active?.description || active?.conversation?.restaurant_name || active?.conversation?.customer_name;
    const contactPhone = active?.conversation ? formatPhone(active.conversation.phone ?? null) : undefined;

    return <DevDialog
        title="Conversa"
        description={[contactName, contactPhone].filter(Boolean).join(" · ") || undefined}
        open={Boolean(active)}
        onClose={() => { if (!sending) onClose(); }}
    >
        {active && <div className="space-y-5 p-5 sm:p-6">
            {active.conversation
                ? <SupportConversation key={active.conversation.id} url={"/api/dev/support/drafts?conversation_id=" + active.conversation.id}
                    scrollToBottomOnLoad possibleHandoff={active.conversation.possibleHandoff} onSent={active.onSent} onSendingChange={setSending} />
                : <p className="py-5 text-center text-sm panel-type-sm text-gray-500 panel-text-secondary">Nenhuma conversa registrada.</p>}
        </div>}
    </DevDialog>;
}
