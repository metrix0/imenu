"use client";

import { useCreationStore } from "@/lib/stores/restaurant-owner/creationStore";
import WhatsAppInbox from "@/components/restaurant-owner/clientes/WhatsAppInbox";

export default function ConversasPage() {
    const restaurantId = useCreationStore(state => state.restaurantId);
    return (
        <div className="h-full min-h-0 w-full">
            <h1 className="sr-only">Conversas</h1>
            {restaurantId && <WhatsAppInbox key={restaurantId} restaurantId={restaurantId} />}
        </div>
    );
}
