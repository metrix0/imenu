"use client";

import { useEffect, useRef, useState } from "react";
import { crmRequest } from "@/lib/api/crm";
import { useModalExitSnapshot } from "@/components/ui/Modal";
import { useToastManager } from "@/components/ui/Toast";
import { PanelModalSlot } from "@/components/restaurant-owner/PanelModalProvider";
import { ConversationModal, useInboxRefresh } from "./WhatsAppInbox";
import IaPlusSalesModal from "@/components/restaurant-owner/ia-vendas/IaPlusSalesModal";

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
    const { revision } = useInboxRefresh(restaurantId);
    const toasts = useToastManager();
    const seen = useRef<Set<string> | null>(null);
    const notifications = useRef(new Map<string, number>());
    const currentPlus = useRef(plus);
    currentPlus.current = plus;
    const [plusOpen, setPlusOpen] = useState(false);
    const [chatId, setChatId] = useState<string | null>(null);
    const retainedChatId = useModalExitSnapshot(Boolean(chatId), chatId);

    useEffect(() => {
        if (!toasts) return;
        const active = notifications.current;
        return () => {
            for (const id of active.values()) toasts.dismiss(id);
            active.clear();
        };
    }, [toasts]);

    useEffect(() => {
        if (!toasts) return;
        const manager = toasts;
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
            for (const [key, id] of notifications.current) {
                if (pendingKeys.has(key)) continue;
                manager.dismiss(id);
                notifications.current.delete(key);
            }
            for (const handoff of newHandoffs) {
                const key = handoffKey(handoff);
                const id = manager.show({
                    duration: 10 * 60 * 1000,
                    type: "info",
                    message: `${handoff.customer_name?.trim() || "Um cliente"} solicitou atendimento humano.`,
                    dismiss: "Fechar",
                    action: {
                        label: currentPlus.current ? "Abrir conversa" : "Ver atendimento",
                        placement: "button",
                        onClick: () => {
                            if (currentPlus.current) setChatId(handoff.chat_id);
                            else setPlusOpen(true);
                        },
                    },
                    onClose: () => notifications.current.delete(key),
                });
                notifications.current.set(key, id);
            }
        }
        void refresh().catch(() => undefined);
        return () => controller.abort();
    }, [restaurantId, revision, onPendingCount, toasts]);

    useEffect(() => {
        if (!plus) setChatId(null);
        else setPlusOpen(false);
    }, [plus]);

    return (
        <>
            <IaPlusSalesModal open={!plus && plusOpen} onClose={() => setPlusOpen(false)} restaurantId={restaurantId}
                contextFeature="conversas" contextMessage="Com o iMenu Plus, você pode responder aos clientes que pediram atendimento humano diretamente pelo painel do iMenu."
                onPaid={() => window.location.reload()} />
            {plus && retainedChatId && (
                <PanelModalSlot kind="conversation" open={Boolean(chatId)}>
                    <ConversationModal key={retainedChatId} restaurantId={restaurantId} selection={{ chatId: retainedChatId }}
                        open={Boolean(chatId)} onClose={() => setChatId(null)} allowProfile />
                </PanelModalSlot>
            )}
        </>
    );
}
