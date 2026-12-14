"use client";

import { useCreationStore } from "@/lib/stores/restaurant-owner/creationStore";
import { PageHeader } from "@/components/ui/SaveStatus";
import WhatsAppInbox from "@/components/restaurant-owner/clientes/WhatsAppInbox";

export default function ConversasPage() {
    const restaurantId = useCreationStore(state => state.restaurantId);
    return (
        <div className="mx-auto max-w-6xl space-y-6 px-4 pb-20 pt-8 sm:px-6">
            <PageHeader title="Conversas" description="Acompanhe e responda às mensagens dos seus clientes." />
            {restaurantId && <WhatsAppInbox key={restaurantId} restaurantId={restaurantId} />}
        </div>
    );
}
