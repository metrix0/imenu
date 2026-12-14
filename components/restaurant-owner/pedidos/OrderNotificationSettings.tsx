"use client";

import { useRouter } from "next/navigation";
import Button from "@/components/ui/Button";
import ConfigurationCard from "@/components/ui/ConfigurationCard";
import Badge from "@/components/ui/Badge";
import { PanelIcon } from "@/components/ui/PanelIcon";
import { Star as BadgeStarIcon } from "lucide-react";
import Switch from "@/components/ui/Switch";


import { useState, type ReactNode } from "react";
import SaveStatus, { type SaveState } from "@/components/ui/SaveStatus";
import IaPlusSalesModal from "@/components/restaurant-owner/ia-vendas/IaPlusSalesModal";
import { IA_PLUS_WHATSAPP_ORDERING } from "@/lib/addons/products";
import { useAutoSave } from "@/lib/utils/useAutoSave";
import { supabase } from "@/lib/database/supabaseClient";

export default function OrderNotificationSettings({ restaurantId, plus, initialEnabled, initialWithoutRecentInteraction = false, initialReadyEnabled = true, initialAcceptedEnabled = false, children, templateSaveStatus = "idle", feature = "orderNotifications" }: { restaurantId: string; plus: boolean; initialEnabled: boolean; initialWithoutRecentInteraction?: boolean; initialReadyEnabled?: boolean; initialAcceptedEnabled?: boolean; children?: ReactNode; templateSaveStatus?: SaveState; feature?: "orderNotifications" | "ai" }) {
    const router = useRouter();
    const ai = feature === "ai";
    const title = ai ? IA_PLUS_WHATSAPP_ORDERING.title : "Avisos automáticos de pedidos";
    const [enabled, setEnabled] = useState(initialEnabled);
    const [withoutRecentInteraction, setWithoutRecentInteraction] = useState(initialWithoutRecentInteraction);
    const [readyEnabled, setReadyEnabled] = useState(initialReadyEnabled);
    const [acceptedEnabled, setAcceptedEnabled] = useState(initialAcceptedEnabled);
    const [sales, setSales] = useState(false);
    const [detailsOpen, setDetailsOpen] = useState(false);
    const canExpand = !ai && Boolean(children) && plus && enabled;
    const patchSetting = async (field: string, value: boolean) => {
        const { data: { session } } = await supabase.auth.getSession();
        if (!session) throw new Error("Sessão expirada.");
        const response = await fetch("/api/whatsapp/settings?restaurantId=" + encodeURIComponent(restaurantId), {
            method: "PATCH",
            headers: { "Content-Type": "application/json", Authorization: "Bearer " + session.access_token },
            body: JSON.stringify({ [field]: value }),
        });
        if (!response.ok) throw new Error("Não foi possível salvar.");
    };
    const save = useAutoSave<boolean>(restaurantId, (value) => patchSetting(ai ? "aiEnabled" : "orderNotificationsEnabled", value));
    const restrictionSave = useAutoSave<boolean>(restaurantId, (value) => patchSetting("orderNotificationsWithoutRecentInteraction", value));
    const readySave = useAutoSave<boolean>(restaurantId, (value) => patchSetting("orderNotificationsReadyEnabled", value));
    const acceptedSave = useAutoSave<boolean>(restaurantId, (value) => patchSetting("orderNotificationsAcceptedEnabled", value));
    const statuses = [save.status, restrictionSave.status, readySave.status, acceptedSave.status, templateSaveStatus];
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
                description={ai ? IA_PLUS_WHATSAPP_ORDERING.description : "Escolha quando avisar seus clientes pelo WhatsApp."}
                checked={plus && enabled}
                disabled={save.status === "saving"}
                onChange={toggle}
                toggleTooltip={!plus ? (ai ? "Disponível com iMenu Plus. Assine o plano para finalizar pedidos pelo WhatsApp com IA." : "Disponível com iMenu Plus. Assine o plano para ativar as atualizações automáticas de pedidos.") : undefined}
                collapse={!ai && children ? { open: canExpand && detailsOpen, onOpenChange: setDetailsOpen, disabled: !canExpand } : undefined}
                footer={<>
                    {save.status === "error" && <p role="alert" className="mt-2 text-sm panel-type-sm text-red-600">{save.error}</p>}
                    {restrictionSave.status === "error" && <p role="alert" className="mt-2 text-sm panel-type-sm text-red-600">{restrictionSave.error}</p>}
                    {readySave.status === "error" && <p role="alert" className="mt-2 text-sm panel-type-sm text-red-600">{readySave.error}</p>}
                    {acceptedSave.status === "error" && <p role="alert" className="mt-2 text-sm panel-type-sm text-red-600">{acceptedSave.error}</p>}
                    <SaveStatus status={status} />
                </>}
            >
                {!ai && children && <>
                    <div className="space-y-3">
                        <div className="flex items-center gap-2">
                            <Switch
                                aria-label="Saiu para entrega ou pronto para retirada"
                                checked={readyEnabled}
                                disabled={readySave.status === "saving" || !plus || !enabled}
                                onClick={() => {
                                    const value = !readyEnabled;
                                    setReadyEnabled(value);
                                    readySave.schedule(value);
                                }}
                            />
                            <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
                                <span className="text-sm panel-type-sm font-medium text-gray-900 panel-text-primary">Saiu para entrega ou pronto para retirada</span>
                                <Badge variant="recommended">Recomendado<PanelIcon icon={BadgeStarIcon} className="shrink-0" aria-hidden="true" /></Badge>
                            </div>
                        </div>
                        <div className="flex items-center gap-2">
                            <Switch
                                aria-label="Pedido aceito (em preparo)"
                                checked={acceptedEnabled}
                                disabled={acceptedSave.status === "saving" || !plus || !enabled}
                                onClick={() => {
                                    const value = !acceptedEnabled;
                                    setAcceptedEnabled(value);
                                    acceptedSave.schedule(value);
                                }}
                            />
                            <span className="text-sm panel-type-sm font-medium text-gray-900 panel-text-primary">Pedido aceito (em preparo)</span>
                        </div>
                        <div className="flex items-center gap-2">
                            <Switch
                                aria-label="Avisos sem restrição de 7 dias"
                                checked={withoutRecentInteraction}
                                disabled={restrictionSave.status === "saving" || !plus || !enabled}
                                onClick={() => {
                                    const value = !withoutRecentInteraction;
                                    setWithoutRecentInteraction(value);
                                    restrictionSave.schedule(value);
                                }}
                            />
                            <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
                                <span className="text-sm panel-type-sm font-medium text-gray-900 panel-text-primary">Avisos sem restrição de 7 dias</span>
                                <Badge variant="notRecommended" infoText="O envio de muitas mensagens pode fazer o WhatsApp restringir sua conta por 24 horas." infoLabel="Por que não é recomendado?">Não recomendado</Badge>
                            </div>
                        </div>
                        <div className="flex flex-wrap items-center gap-2">
                            <span className="text-sm panel-type-sm font-medium text-gray-900 panel-text-primary">Avisar quando o pedido chegar</span>
                            <Button type="button" variant="secondary" onClick={() => router.push("/painel/motoboy-garcom")}>Painel Motoboy</Button>
                        </div>
                    </div>
                    {children}
                </>}
            </ConfigurationCard>
            <IaPlusSalesModal
                open={sales}
                onClose={() => setSales(false)}
                restaurantId={restaurantId}
                contextFeature={ai ? "whatsapp_ai" : "order_notifications"}
                contextMessage={ai ? "Para responder dúvidas e finalizar pedidos pelo WhatsApp com IA, assine o iMenu Plus." : "Para enviar atualizações automáticas de pedidos pelo WhatsApp, assine o iMenu Plus."}
                onPaid={() => window.location.reload()}
            />
        </>
    );
}

