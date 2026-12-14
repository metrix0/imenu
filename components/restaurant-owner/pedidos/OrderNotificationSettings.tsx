"use client";

import Link from "next/link";
import ConfigurationCard from "@/components/ui/ConfigurationCard";
import Badge from "@/components/ui/Badge";
import Switch from "@/components/ui/Switch";


import { useState, type ReactNode } from "react";
import SaveStatus, { type SaveState } from "@/components/ui/SaveStatus";
import IaPlusSalesModal from "@/components/restaurant-owner/ia-vendas/IaPlusSalesModal";
import { IA_PLUS_WHATSAPP_ORDERING } from "@/lib/addons/products";
import { useAutoSave } from "@/lib/utils/useAutoSave";
import { supabase } from "@/lib/database/supabaseClient";

export default function OrderNotificationSettings({ restaurantId, plus, initialEnabled, initialWithoutRecentInteraction = false, children, templateSaveStatus = "idle", feature = "orderNotifications" }: { restaurantId: string; plus: boolean; initialEnabled: boolean; initialWithoutRecentInteraction?: boolean; children?: ReactNode; templateSaveStatus?: SaveState; feature?: "orderNotifications" | "ai" }) {
    const ai = feature === "ai";
    const title = ai ? IA_PLUS_WHATSAPP_ORDERING.title : "Atualizar cliente sobre pedido automaticamente";
    const [enabled, setEnabled] = useState(initialEnabled);
    const [withoutRecentInteraction, setWithoutRecentInteraction] = useState(initialWithoutRecentInteraction);
    const [sales, setSales] = useState(false);
    const [detailsOpen, setDetailsOpen] = useState(false);
    const canExpand = !ai && Boolean(children) && plus && enabled;
    const save = useAutoSave<boolean>(restaurantId, async (value) => {
        const { data: { session } } = await supabase.auth.getSession();
        if (!session) throw new Error("Sessão expirada.");
        const response = await fetch("/api/whatsapp/settings?restaurantId=" + encodeURIComponent(restaurantId), {
            method: "PATCH",
            headers: { "Content-Type": "application/json", Authorization: "Bearer " + session.access_token },
            body: JSON.stringify({ [ai ? "aiEnabled" : "orderNotificationsEnabled"]: value }),
        });
        if (!response.ok) throw new Error("Não foi possível salvar.");
    });

    const restrictionSave = useAutoSave<boolean>(restaurantId, async (value) => {
        const { data: { session } } = await supabase.auth.getSession();
        if (!session) throw new Error("Sessão expirada.");
        const response = await fetch("/api/whatsapp/settings?restaurantId=" + encodeURIComponent(restaurantId), {
            method: "PATCH",
            headers: { "Content-Type": "application/json", Authorization: "Bearer " + session.access_token },
            body: JSON.stringify({ orderNotificationsWithoutRecentInteraction: value }),
        });
        if (!response.ok) throw new Error("Não foi possível salvar.");
    });
    const statuses = [save.status, restrictionSave.status, templateSaveStatus];
    const status: SaveState = statuses.includes("error") ? "error"
        : statuses.includes("saving") ? "saving"
        : statuses.includes("saved") ? "saved" : "idle";

    const toggle = () => {
        if (!plus) {
            setSales(true);
            return;
        }
        const next = !enabled;
        setEnabled(next);
        setDetailsOpen(next);
        save.schedule(next);
    };

    return (
        <>
            <ConfigurationCard
                title={title}
                plus={plus}
                description={ai ? IA_PLUS_WHATSAPP_ORDERING.description : <>
                    Avise quando o pedido sair para entrega ou estiver pronto no balcão.{" "}
                    Quer avisar o cliente quando o pedido chegar à sua porta?{" "}
                    <Link href="/painel/motoboy-garcom" className="text-brand panel-accent underline-offset-2 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand">Conheça o Painel Motoboy.</Link>
                </>}
                checked={plus && enabled}
                disabled={save.status === "saving"}
                onChange={toggle}
                toggleTooltip={!plus ? (ai ? "Disponível com iMenu Plus. Assine o plano para finalizar pedidos pelo WhatsApp com IA." : "Disponível com iMenu Plus. Assine o plano para ativar as atualizações automáticas de pedidos.") : undefined}
                collapse={!ai && children ? { open: canExpand && detailsOpen, onOpenChange: setDetailsOpen, disabled: !canExpand } : undefined}
                footer={<>
                    {save.status === "error" && <p role="alert" className="mt-2 text-sm panel-type-sm text-red-600">{save.error}</p>}
                    {restrictionSave.status === "error" && <p role="alert" className="mt-2 text-sm panel-type-sm text-red-600">{restrictionSave.error}</p>}
                    <SaveStatus status={status} />
                </>}
            >
                {!ai && children && <>
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                        <span className="text-sm panel-type-sm font-medium text-gray-900 panel-text-primary">Enviar avisos sem restrição de 7 dias</span>
                        <Switch
                            aria-label="Enviar avisos sem restrição de 7 dias"
                            checked={withoutRecentInteraction}
                            disabled={restrictionSave.status === "saving" || !plus || !enabled}
                            onClick={() => {
                                const value = !withoutRecentInteraction;
                                setWithoutRecentInteraction(value);
                                restrictionSave.schedule(value);
                            }}
                        />
                        <Badge variant="notRecommended" uppercase infoText="O envio de muitas mensagens pode fazer o WhatsApp restringir sua conta por 24 horas." infoLabel="Por que não é recomendado?">Não recomendado</Badge>
                    </div>
                    {children}
                </>}
            </ConfigurationCard>
            <IaPlusSalesModal
                open={sales}
                onClose={() => setSales(false)}
                restaurantId={restaurantId}
                contextFeature={ai ? "whatsapp_ai" : "order_notifications"}
                contextMessage={ai ? "Para responder dúvidas e finalizar pedidos pelo WhatsApp com IA, assine o iMenu Plus." : "Para avisar automaticamente quando um pedido sair para entrega ou ficar pronto para retirada, assine o iMenu Plus."}
                onPaid={() => window.location.reload()}
            />
        </>
    );
}

