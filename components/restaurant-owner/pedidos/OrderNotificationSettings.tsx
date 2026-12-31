"use client";

import PageBadge from "@/components/ui/PageBadge";
import ConfigurationCard from "@/components/ui/ConfigurationCard";
import Badge from "@/components/ui/Badge";
import { MotorRacingHelmet, PanelIcon } from "@/components/ui/PanelIcon";
import { Star as BadgeStarIcon } from "lucide-react";
import SettingsToggle, { SettingsToggleGroup } from "@/components/ui/SettingsToggle";


import { useEffect, useState, type ReactNode } from "react";
import SaveStatus, { type SaveState } from "@/components/ui/SaveStatus";
import IaPlusSalesModal from "@/components/restaurant-owner/ia-vendas/IaPlusSalesModal";
import { IA_PLUS_WHATSAPP_ORDERING } from "@/lib/addons/products";
import { useAutoSave } from "@/lib/utils/useAutoSave";
import { supabase } from "@/lib/database/supabaseClient";

export default function OrderNotificationSettings({ restaurantId, plus, initialEnabled, onEnabledChange, initialWithoutRecentInteraction = false, initialReadyEnabled = true, initialAcceptedEnabled = false, children, templateSaveStatus = "idle", feature = "orderNotifications" }: { restaurantId: string; plus: boolean; initialEnabled: boolean; onEnabledChange?: (value: boolean) => void; initialWithoutRecentInteraction?: boolean; initialReadyEnabled?: boolean; initialAcceptedEnabled?: boolean; children?: ReactNode; templateSaveStatus?: SaveState; feature?: "orderNotifications" | "ai" }) {
    const ai = feature === "ai";
    const title = ai ? IA_PLUS_WHATSAPP_ORDERING.title : "Notificar cliente sobre pedidos no WhatsApp";
    const [requestedEnabled, setEnabled] = useState(initialEnabled);
    const [withoutRecentInteraction, setWithoutRecentInteraction] = useState(initialWithoutRecentInteraction);
    const [readyEnabled, setReadyEnabled] = useState(initialReadyEnabled);
    const [acceptedEnabled, setAcceptedEnabled] = useState(initialAcceptedEnabled);
    const [sales, setSales] = useState(false);
    const [detailsOpen, setDetailsOpen] = useState(false);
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
    // Dependent controls use the last confirmed mode until the server accepts the change.
    const enabled = ai && save.status === "error" ? initialEnabled : requestedEnabled;
    const canExpand = !ai && Boolean(children) && plus && enabled;
    useEffect(() => {
        if (save.status === "saved" && enabled !== initialEnabled) onEnabledChange?.(enabled);
    }, [save.status, enabled, initialEnabled, onEnabledChange]);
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
                description={ai ? IA_PLUS_WHATSAPP_ORDERING.description : "Customize as notificações automáticas para quando o pedido sair para entrega, estiver pronto para retirada, aceito (em preparo) e quando o pedido tiver chegado."}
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
                        <SettingsToggleGroup>
                            <SettingsToggle aligned label="Saiu para entrega ou pronto para retirada"
                                checked={readyEnabled}
                                disabled={readySave.status === "saving" || !plus || !enabled}
                                onChange={(value) => {
                                    setReadyEnabled(value);
                                    readySave.schedule(value);
                                }}
                                after={<Badge variant="recommended" mode="pill" uppercase={false}>Recomendado<PanelIcon icon={BadgeStarIcon} className="shrink-0" aria-hidden="true" /></Badge>}
                            />
                            <SettingsToggle aligned label="Pedido aceito (em preparo)"
                                checked={acceptedEnabled}
                                disabled={acceptedSave.status === "saving" || !plus || !enabled}
                                onChange={(value) => {
                                    setAcceptedEnabled(value);
                                    acceptedSave.schedule(value);
                                }}
                            />
                            <div className="col-span-full grid min-w-0 grid-cols-subgrid items-center">
                                <span className="col-start-1 min-w-0 pr-4 text-sm panel-type-sm font-normal text-gray-900 panel-text-primary">Avisar quando o pedido chegar</span>
                                <PageBadge href="/painel/motoboy-garcom" icon={MotorRacingHelmet} variant="subtle" className="col-start-2 justify-self-start whitespace-nowrap">Painel Motoboy</PageBadge>
                            </div>
                        </SettingsToggleGroup>
                        <div className="mt-5 pt-4">
                            <SettingsToggle label="Proteção de envios" className="pr-11"
                                description="Envia notificações automáticas apenas a clientes que enviaram uma mensagem nos últimos 30 dias, reduzindo o risco de restrições no WhatsApp."
                                checked={!withoutRecentInteraction}
                                disabled={restrictionSave.status === "saving" || !plus || !enabled}
                                onChange={(value) => {
                                    setWithoutRecentInteraction(!value);
                                    restrictionSave.schedule(!value);
                                }}
                                after={<Badge variant="recommended" mode="pill" uppercase={false}>Recomendado<PanelIcon icon={BadgeStarIcon} className="shrink-0" aria-hidden="true" /></Badge>}
                            />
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

