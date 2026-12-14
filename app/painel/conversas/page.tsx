"use client";

import { useCreationStore, useRestaurantPlus } from "@/lib/stores/restaurant-owner/creationStore";
import WhatsAppInbox from "@/components/restaurant-owner/clientes/WhatsAppInbox";
import PanelFeatureCallout from "@/components/ui/PanelFeatureCallout";
import { PageHeader } from "@/components/ui/SaveStatus";
import { PageLoader } from "@/components/ui/Loader";

export default function ConversasPage() {
    const restaurantId = useCreationStore(state => state.restaurantId);
    const plus = useRestaurantPlus(restaurantId);
    if (!restaurantId || plus === null) return <PageLoader label="Carregando conversas" />;
    if (!plus) return (
        <div className="h-full min-h-0 overflow-y-auto">
            <div className="mx-auto max-w-6xl space-y-6 px-4 pb-20 pt-8 sm:px-6">
                <PageHeader title="Conversas" description="Acompanhe e responda às mensagens dos seus clientes." />
                <PanelFeatureCallout feature="conversas" />
            </div>
        </div>
    );
    return (
        <div className="h-full min-h-0 w-full">
            <h1 className="sr-only">Conversas</h1>
            {restaurantId && <WhatsAppInbox key={restaurantId} restaurantId={restaurantId} />}
        </div>
    );
}
