"use client";

import WhatsAppTestChat from "@/components/common/WhatsAppTestChat";
import { supabase } from "@/lib/database/supabaseClient";

export default function PublicWhatsAppDemo({ name, logoPath }: { name: string; logoPath: string | null }) {
    const logoUrl = logoPath ? supabase.storage.from("restaurant-logos").getPublicUrl(logoPath).data.publicUrl : null;
    return <div className="mx-auto flex h-[min(640px,78dvh)] min-h-[360px] w-full max-w-lg flex-col">
        <WhatsAppTestChat name={name} logoUrl={logoUrl} initialAiEnabled={true} showAiToggle={false}
            sendMessage={async ({ sessionId, text }) => {
                const response = await fetch("/api/whatsapp/demo/public", {
                    method: "POST", headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({ sessionId, text }),
                });
                const data = await response.json();
                if (!response.ok) throw new Error(data.error || "Não foi possível testar o robô.");
                return data;
            }} />
    </div>;
}
