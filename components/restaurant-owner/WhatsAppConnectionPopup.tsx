"use client";

import { useEffect, useMemo, useState } from "react";
import { usePathname } from "next/navigation";
import { PanelIcon } from "@/components/ui/PanelIcon";

import { faWhatsapp } from "@fortawesome/free-brands-svg-icons";

import {
    AUTO_POPUP_PRIORITY,
    useAutoPopup,
} from "@/components/common/AutoPopupProvider";
import { supabase } from "@/lib/database/supabaseClient";
import { useCreationStore } from "@/lib/stores/restaurant-owner/creationStore";
import Modal from "@/components/ui/Modal";
import Button from "@/components/ui/Button";
import Loader from "@/components/ui/Loader";
import { ConnectedStorePhonePrompt } from "./loja/StoreWhatsappField";
import { QrCode as LucideQrCode, TriangleAlert as LucideTriangleAlert, RotateCw as LucideRotateCw } from "lucide-react";

type WhatsAppConnection = {
    restaurant_id: string;
    session_name: string;
    desired_state: "connected" | "disconnected";
    status:
        | "STOPPED"
        | "STARTING"
        | "SCAN_QR_CODE"
        | "PASSKEY_REQUIRED"
        | "PASSKEY_CONFIRMATION_REQUIRED"
        | "WORKING"
        | "FAILED";
    status_data: { code?: string } | null;
    phone: string | null;
    qr_code_data: string | null;
    last_connected_at: string | null;
    last_disconnected_at: string | null;
    last_error: string | null;
    updated_at: string;
};

export default function WhatsAppConnectionPopup() {
    const pathname = usePathname();
    const { restaurantId, setRestaurantId } = useCreationStore();
    const [connection, setConnection] = useState<WhatsAppConnection | null>(null);
    const [loadingQr, setLoadingQr] = useState(false);
    const [emptyStoreRestaurant, setEmptyStoreRestaurant] = useState<string | null>(null);
    const [dismissalState, setDismissalState] = useState<{
        incidentKey: string | null;
        dismissed: boolean;
    }>({ incidentKey: null, dismissed: false });

    useEffect(() => {
        if (pathname !== "/painel" && pathname !== "/painel/") return;

        const load = async () => {
            const {
                data: { session },
            } = await supabase.auth.getSession();
            if (!session) return;

            let restId = restaurantId;
            if (!restId) {
                const { data: restaurant } = await supabase
                    .from("restaurants")
                    .select("id")
                    .eq("user_id", session.user.id)
                    .maybeSingle();

                if (!restaurant) return;
                const resolvedRestaurantId = String(restaurant.id);
                restId = resolvedRestaurantId;
                setRestaurantId(resolvedRestaurantId);
            }

            if (!restId) return;
            const resolvedRestaurantId = restId;

            const response = await fetch(
                `/api/whatsapp/connection?restaurantId=${encodeURIComponent(resolvedRestaurantId)}`,
                {
                    headers: {
                        Authorization: `Bearer ${session.access_token}`,
                    },
                    cache: "no-store",
                }
            );

            if (!response.ok) return;
            const data = await response.json();
            setEmptyStoreRestaurant(data.restaurant && !data.restaurant.store_whatsapp?.trim() ? resolvedRestaurantId : null);
            setConnection(data.connection);
        };

        void load();
    }, [pathname, restaurantId, setRestaurantId]);

    useEffect(() => {
        if (!restaurantId) return;

        const channel = supabase
            .channel(`whatsapp-main-popup-${restaurantId}`)
            .on(
                "postgres_changes",
                {
                    event: "*",
                    schema: "public",
                    table: "whatsapp_connections",
                    filter: `restaurant_id=eq.${restaurantId}`,
                },
                (payload: any) => {
                    if (payload.eventType === "DELETE") {
                        setConnection(null);
                        return;
                    }

                    setConnection(payload.new as WhatsAppConnection);
                }
            )
            .subscribe();

        return () => {
            void supabase.removeChannel(channel);
        };
    }, [restaurantId]);

    const incidentKey = useMemo(() => {
        if (!connection) return null;
        return `${connection.status}:${connection.last_disconnected_at || "none"}`;
    }, [connection]);

    useEffect(() => {
        if (!restaurantId || !incidentKey) {
            setDismissalState({ incidentKey, dismissed: false });
            return;
        }

        let dismissed = false;
        try {
            dismissed =
                window.localStorage.getItem(
                    `imenu:whatsapp-popup-dismissed:${restaurantId}`
                ) === incidentKey;
        } catch {
            // The incident can still be shown without persistence.
        }
        setDismissalState({ incidentKey, dismissed });
    }, [incidentKey, restaurantId]);

    const hasConnectionProblem = Boolean(
        connection &&
            connection.desired_state === "connected" &&
            connection.last_connected_at &&
            connection.status !== "WORKING"
    );
    const eligible =
        (pathname === "/painel" || pathname === "/painel/") &&
        hasConnectionProblem &&
        Boolean(incidentKey) &&
        dismissalState.incidentKey === incidentKey &&
        !dismissalState.dismissed;
    const popup = useAutoPopup({
        id: `whatsapp-connection:${restaurantId || "unknown"}:${incidentKey || "none"}`,
        priority: AUTO_POPUP_PRIORITY.operational,
        enabled: eligible,
        bypassSessionLimit: true,
    });

    const generateNewQr = async () => {
        if (!restaurantId || loadingQr) return;

        const {
            data: { session },
        } = await supabase.auth.getSession();
        if (!session) return;

        setLoadingQr(true);
        try {
            const response = await fetch("/api/whatsapp/connection", {
                method: "POST",
                headers: {
                    "Content-Type": "application/json",
                    Authorization: `Bearer ${session.access_token}`,
                },
                body: JSON.stringify({
                    restaurantId,
                    action: "refresh_qr",
                }),
            });

            if (response.ok) {
                const data = await response.json();
                setConnection(data.connection);
            }
        } finally {
            setLoadingQr(false);
        }
    };

    const close = () => {
        if (restaurantId && incidentKey) {
            try {
                window.localStorage.setItem(
                    `imenu:whatsapp-popup-dismissed:${restaurantId}`,
                    incidentKey
                );
            } catch {
                // Current-session dismissal still works without storage.
            }
        }
        setDismissalState({ incidentKey, dismissed: true });
        popup.dismiss();
    };

    const needsQr =
        connection?.status === "SCAN_QR_CODE" ||
        connection?.status === "FAILED" ||
        connection?.status === "PASSKEY_REQUIRED";
    const needsPhoneConfirmation =
        connection?.status === "PASSKEY_CONFIRMATION_REQUIRED";
    const modalHeight = needsQr ? 660 : needsPhoneConfirmation ? 360 : 320;

    return (
        <>
        <Modal
            height={modalHeight}
            open={popup.open}
            onClose={close}
            className="max-w-lg"
        >
            <div className="p-6 sm:p-8">
                <div className="flex items-start gap-4">
                    <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-amber-50 text-xl panel-type-xl text-amber-700">
                        <PanelIcon
                            icon={needsQr ? LucideQrCode : LucideTriangleAlert}
                        />
                    </div>
                    <div>
                        <h2 className="text-xl panel-type-xl font-bold panel-weight-medium text-gray-900 panel-text-primary">
                            WhatsApp desconectado
                        </h2>
                        <p className="mt-1 text-sm panel-type-sm text-gray-600 panel-text-secondary">
                            {connection?.status === "PASSKEY_REQUIRED"
                                ? "O vínculo não foi concluído. Gere um novo QR Code e tente novamente."
                                : needsQr
                                  ? "A sessão expirou e precisa ser conectada novamente."
                                : needsPhoneConfirmation
                                  ? "O WhatsApp pediu uma confirmação no celular principal."
                                  : "O iMenu está tentando restaurar a conexão automaticamente."}
                        </p>
                    </div>
                </div>

                {needsQr && (
                    <div className="mt-6">
                        <div className="mx-auto flex min-h-[220px] w-[220px] items-center justify-center rounded-xl panel-radius-card border panel-control-border border-gray-200 panel-border-standard bg-white p-3 shadow-sm panel-surface-shadow">
                            {connection?.qr_code_data ? (
                                <img
                                    src={connection.qr_code_data}
                                    alt="QR Code para reconectar o WhatsApp"
                                    className="h-48 w-48"
                                />
                            ) : (
                                <div className="text-center text-sm panel-type-sm text-gray-500 panel-text-secondary">
                                    Preparando o QR Code…
                                </div>
                            )}
                        </div>

                        <ol className="mt-5 list-decimal space-y-1.5 pl-5 text-sm panel-type-sm text-gray-700">
                            <li>Abra o WhatsApp no celular do restaurante.</li>
                            <li>Abra <b>Aparelhos conectados</b>.</li>
                            <li>Toque em <b>Conectar um aparelho</b>.</li>
                            <li>Escaneie este QR Code.</li>
                        </ol>
                    </div>
                )}

                {needsPhoneConfirmation && (
                    <div className="mt-6 rounded-lg panel-radius-card border panel-control-border border-blue-200 bg-blue-50 p-4 text-sm panel-type-sm text-blue-900">
                        Confirme o vínculo no celular principal.
                        {connection?.status ===
                            "PASSKEY_CONFIRMATION_REQUIRED" &&
                            connection.status_data?.code && (
                                <span>
                                    {" "}O código mostrado deve ser <b>{connection.status_data.code}</b>.
                                </span>
                            )}
                    </div>
                )}

                {!needsQr && !needsPhoneConfirmation && (
                    <div className="mt-7 flex items-center gap-3 rounded-lg panel-radius-card border panel-control-border border-amber-200 bg-amber-50 p-4 text-sm panel-type-sm text-amber-900">
                        <Loader className="!h-5 !w-5 !border-2" />
                        Reconectando automaticamente…
                    </div>
                )}

                <div className="mt-7 flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
                    <Button variant="secondary" onClick={close}>
                        Fechar
                    </Button>
                    {needsQr && (
                        <Button
                            onClick={generateNewQr}
                            loading={loadingQr}
                        >
                            <PanelIcon icon={LucideRotateCw} className="mr-2" />
                            Gerar novo QR
                        </Button>
                    )}
                    {!needsQr && !needsPhoneConfirmation && (
                        <div className="hidden items-center gap-2 text-sm panel-type-sm font-medium text-green-700 sm:flex">
                            <PanelIcon icon={faWhatsapp} />
                            Sem atualização manual
                        </div>
                    )}
                </div>
            </div>
        </Modal>
        <ConnectedStorePhonePrompt restaurantId={restaurantId} storeWasEmpty={Boolean((pathname === "/painel" || pathname === "/painel/") && restaurantId && emptyStoreRestaurant === restaurantId)} connection={connection} />
        </>
    );
}
