"use client";

import { useEffect, useState } from "react";
import WhatsAppTestChat from "@/components/common/WhatsAppTestChat";
import { PageLoader } from "@/components/ui/Loader";
import { supabase } from "@/lib/database/supabaseClient";

type DemoRestaurant = { name: string; logoPath: string | null };

export default function PublicWhatsAppDemo({ suggestMessages = false }: { suggestMessages?: boolean }) {
    const [restaurant, setRestaurant] = useState<DemoRestaurant | null>(null);
    const [error, setError] = useState(false);

    useEffect(() => {
        const controller = new AbortController();
        fetch("/api/whatsapp/demo/public", { signal: controller.signal })
            .then(async response => {
                if (!response.ok) throw new Error("Demo unavailable");
                const data: DemoRestaurant = await response.json();
                if (!controller.signal.aborted) setRestaurant(data);
            })
            .catch(() => { if (!controller.signal.aborted) setError(true); });
        return () => controller.abort();
    }, []);

    if (error) return <p role="alert" className="flex flex-1 items-center justify-center text-center text-sm text-gray-500">Demonstração temporariamente indisponível.</p>;
    if (!restaurant) return <div className="flex flex-1 items-center justify-center"><PageLoader /></div>;
    const logoUrl = restaurant.logoPath ? supabase.storage.from("restaurant-logos").getPublicUrl(restaurant.logoPath).data.publicUrl : null;
    return <WhatsAppTestChat name={restaurant.name} logoUrl={logoUrl} initialAiEnabled={true} showAiToggle={false}
        suggestions={suggestMessages ? ["Quais são as promoções?", "Tem pizza de calabresa?", "Quero fazer um pedido"] : undefined}
        sendMessage={async ({ sessionId, text }) => {
            const response = await fetch("/api/whatsapp/demo/public", {
                method: "POST", headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ sessionId, text }),
            });
            const data = await response.json();
            if (!response.ok) throw new Error(data.error || "Não foi possível testar o robô.");
            return data;
        }} />;
}
