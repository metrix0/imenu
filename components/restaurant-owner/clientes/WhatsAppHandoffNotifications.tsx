"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { crmRequest } from "@/lib/api/crm";
import { useModalExitSnapshot } from "@/components/ui/Modal";
import Toast from "@/components/ui/Toast";
import { PanelModalSlot } from "@/components/restaurant-owner/PanelModalProvider";
import { ConversationModal, useInboxRefresh } from "./WhatsAppInbox";

type PendingHandoff = {
    chat_id: string;
    customer_name: string | null;
    handoff_requested_at: string;
};

function handoffKey(handoff: PendingHandoff) {
    return `${handoff.chat_id}:${handoff.handoff_requested_at}`;
}

export default function WhatsAppHandoffNotifications({ restaurantId, plus, onPendingCount }: {
    restaurantId: string;
    plus: boolean;
    onPendingCount: (count: number) => void;
}) {
    const router = useRouter();
    const { revision } = useInboxRefresh(restaurantId);
    const seen = useRef<Set<string> | null>(null);
    const [queue, setQueue] = useState<PendingHandoff[]>([]);
    const [chatId, setChatId] = useState<string | null>(null);
    const retainedChatId = useModalExitSnapshot(Boolean(chatId), chatId);

    useEffect(() => {
        const controller = new AbortController();
        async function refresh() {
            const data: { conversations: PendingHandoff[] } = await crmRequest(
                "/api/whatsapp/settings?handoffsOnly=1&pendingOnly=1", restaurantId, { signal: controller.signal },
            );
            if (controller.signal.aborted) return;
            const handoffs = data.conversations;
            const pendingKeys = new Set(handoffs.map(handoffKey));
            // Existing requests are reflected in the counter. Announce each new request only once.
            const previous = seen.current;
            const newHandoffs = previous ? handoffs.filter(handoff => !previous.has(handoffKey(handoff))).reverse() : [];
            seen.current = new Set([...(previous ?? []), ...pendingKeys]);
            onPendingCount(handoffs.length);
            setQueue(current => [...current.filter(handoff => pendingKeys.has(handoffKey(handoff))), ...newHandoffs]);
        }
        void refresh().catch(() => undefined);
        return () => controller.abort();
    }, [restaurantId, revision, onPendingCount]);

    useEffect(() => {
        if (!plus) setChatId(null);
    }, [plus]);

    const dismiss = useCallback(() => setQueue(current => current.slice(1)), []);
    const notification = queue[0];

    return (
        <>
            {notification && (
                <Toast key={handoffKey(notification)} duration={10000} type="info"
                    message={`${notification.customer_name?.trim() || "Um cliente"} solicitou atendimento humano.`}
                    action={{ label: plus ? "Abrir conversa" : "Ver atendimento", onClick: () => {
                        dismiss();
                        if (plus) setChatId(notification.chat_id);
                        else router.push("/painel/robo-whatsapp#atendimentos-humanos");
                    } }} onClose={dismiss} />
            )}
            {plus && retainedChatId && (
                <PanelModalSlot kind="conversation" open={Boolean(chatId)}>
                    <ConversationModal key={retainedChatId} restaurantId={restaurantId} selection={{ chatId: retainedChatId }}
                        open={Boolean(chatId)} onClose={() => setChatId(null)} allowProfile />
                </PanelModalSlot>
            )}
        </>
    );
}
