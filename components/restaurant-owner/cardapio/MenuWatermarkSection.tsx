"use client";

import { useEffect, useState } from "react";
import Button from "@/components/ui/Button";
import ConfigurationCard from "@/components/ui/ConfigurationCard";
import SaveStatus, { type SaveState } from "@/components/ui/SaveStatus";
import Toast from "@/components/ui/Toast";
import IaPlusSalesModal from "@/components/restaurant-owner/ia-vendas/IaPlusSalesModal";
import { supabase } from "@/lib/database/supabaseClient";
import { qrTableAuthenticatedFetch } from "@/lib/qr-table/clientApi";
import { useRestaurantPlus } from "@/lib/stores/restaurant-owner/creationStore";
import { useSalesStore } from "@/lib/stores/restaurant-owner/iaVendasStore";

export default function MenuWatermarkSection({ restaurantId }: { restaurantId: string }) {
    const plus = useRestaurantPlus(restaurantId);
    const [enabled, setEnabled] = useState<boolean | null>(null);
    const [loadFailed, setLoadFailed] = useState(false);
    const [loadAttempt, setLoadAttempt] = useState(0);
    const [status, setStatus] = useState<SaveState>("idle");
    const [error, setError] = useState<string | null>(null);
    const [salesOpen, setSalesOpen] = useState(false);

    useEffect(() => {
        let active = true;
        setLoadFailed(false);
        void (async () => {
            try {
                const result = await supabase.from("restaurants").select("menu_watermark_disabled").eq("id", restaurantId).single();
                if (result.error) throw result.error;
                if (active) setEnabled(result.data.menu_watermark_disabled === true);
            } catch {
                if (active) setLoadFailed(true);
            }
        })();
        return () => { active = false; };
    }, [restaurantId, loadAttempt]);

    const saveWatermarkMode = async (next: boolean) => {
        if (status === "saving" || plus === null) return;
        if (!plus) {
            setSalesOpen(true);
            return;
        }
        if (enabled === null) return;
        setStatus("saving");
        setError(null);
        try {
            const response = await qrTableAuthenticatedFetch("/api/menu/watermark", {
                method: "PATCH",
                body: JSON.stringify({ restaurantId, enabled: next }),
            });
            const result = await response.json() as { enabled?: boolean; error?: string };
            if (!response.ok) {
                if (response.status === 403) {
                    void useSalesStore.getState().refreshPlus(restaurantId);
                    setSalesOpen(true);
                }
                throw new Error(result.error || "Não foi possível salvar a marca d'água.");
            }
            if (result.enabled !== next) throw new Error("Não foi possível confirmar a marca d’água salva.");
            setEnabled(result.enabled);
            setStatus("saved");
        } catch (caught) {
            setStatus("error");
            setError(caught instanceof Error ? caught.message : "Erro ao salvar a marca d'água.");
        }
    };

    return <>
        <ConfigurationCard
            title="Desativar marca d’água no cardápio"
            plus={plus ?? undefined}
            description="Remova a assinatura do iMenu no rodapé do cardápio."
            checked={enabled === true && plus === true}
            disabled={status === "saving" || plus === null || (plus === true && enabled === null)}
            onChange={next => void saveWatermarkMode(next)}
            toggleTooltip={plus === false ? "Disponível com iMenu Plus. Assine o plano para remover a marca d’água." : undefined}
            footer={<>
                {loadFailed && plus === true && <div className="mt-3 space-y-2">
                    <p role="alert" className="text-sm panel-type-sm text-red-700">Não foi possível carregar a marca d’água.</p>
                    <Button variant="secondary" onClick={() => setLoadAttempt(value => value + 1)}>Tentar novamente</Button>
                </div>}
                <SaveStatus status={status} />
            </>}
        />
        {error && <Toast message={error} type="error" onClose={() => setError(null)} />}
        <IaPlusSalesModal
            open={salesOpen}
            onClose={() => setSalesOpen(false)}
            restaurantId={restaurantId}
            contextFeature="menu_watermark"
            contextMessage="Com o iMenu Plus, remova a marca d’água do iMenu do seu cardápio."
            onPaid={() => {
                setSalesOpen(false);
                return useSalesStore.getState().refreshPlus(restaurantId);
            }}
        />
    </>;
}
