"use client";

import { useState } from "react";
import { useCreationStore, useRestaurantPlus } from "@/lib/stores/restaurant-owner/creationStore";
import WhatsAppInbox from "@/components/restaurant-owner/clientes/WhatsAppInbox";
import WhatsAppPendingHandoffs from "@/components/restaurant-owner/clientes/WhatsAppPendingHandoffs";
import PlusFeaturePaywall from "@/components/restaurant-owner/ia-vendas/PlusFeaturePaywall";
import IaPlusSalesModal from "@/components/restaurant-owner/ia-vendas/IaPlusSalesModal";
import { PageLoader } from "@/components/ui/Loader";

export default function ConversasPage() {
    const restaurantId = useCreationStore(state => state.restaurantId);
    const plus = useRestaurantPlus(restaurantId);
    const [plusOpen, setPlusOpen] = useState(false);
    if (!restaurantId || plus === null) return <PageLoader label="Carregando conversas" />;
    if (!plus) return (
        <div className="h-full min-h-0 overflow-y-auto">
            <h1 className="sr-only">Conversas</h1>
            <PlusFeaturePaywall feature="conversas" onUpgrade={() => setPlusOpen(true)}
                secondaryAction={<WhatsAppPendingHandoffs key={restaurantId} restaurantId={restaurantId} />}
                className="min-h-full" contentClassName="min-h-[650px]">
                <WhatsAppInbox key="preview" restaurantId="" preview />
            </PlusFeaturePaywall>
            <IaPlusSalesModal open={plusOpen} onClose={() => setPlusOpen(false)} restaurantId={restaurantId}
                contextFeature="conversas" contextMessage="Centralize o atendimento aos seus clientes pelo WhatsApp com o iMenu Plus."
                onPaid={() => window.location.reload()} />
        </div>
    );
    return (
        <div className="h-full min-h-0 w-full">
            <h1 className="sr-only">Conversas</h1>
            <WhatsAppInbox key={restaurantId} restaurantId={restaurantId} />
        </div>
    );
}
