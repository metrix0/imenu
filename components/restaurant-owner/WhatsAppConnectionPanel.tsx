"use client";

import { useEffect, useMemo, useState, type Dispatch, type SetStateAction } from "react";
import { faWhatsapp } from "@fortawesome/free-brands-svg-icons";
import { QrCode as LucideQrCode, RotateCw as LucideRotateCw, Power as LucidePower, TriangleAlert as LucideTriangleAlert } from "lucide-react";
import { PanelIcon } from "@/components/ui/PanelIcon";
import Badge, { type BadgeVariant } from "@/components/ui/Badge";
import Button from "@/components/ui/Button";
import Card from "@/components/ui/Card";
import Input from "@/components/ui/Input";
import Modal from "@/components/ui/Modal";
import { PageLoader } from "@/components/ui/Loader";
import WarningBox from "@/components/ui/WarningBox";
import { supabase } from "@/lib/database/supabaseClient";
import { ConnectedStorePhonePrompt } from "./loja/StoreWhatsappField";

export type RestaurantInfo = {
    id: string;
    name: string;
    url_slug: string | null;
    logo_url: string | null;
    store_whatsapp: string | null;
    phone: string | null;
};

export type WhatsAppConnection = {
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
    push_name: string | null;
    qr_code_data: string | null;
    qr_updated_at: string | null;
    last_connected_at: string | null;
    last_disconnected_at: string | null;
    last_restart_at: string | null;
    last_event_at: string | null;
    last_error: string | null;
    updated_at: string;
};

export function formatPhone(value: string | null): string {
    const digits = String(value || "").replace(/\D/g, "");
    const local = digits.startsWith("55") ? digits.slice(2) : digits;
    if (local.length === 11) {
        return `(${local.slice(0, 2)}) ${local.slice(2, 7)}-${local.slice(7)}`;
    }
    if (local.length === 10) {
        return `(${local.slice(0, 2)}) ${local.slice(2, 6)}-${local.slice(6)}`;
    }
    return value || "Número conectado";
}

function connectionPresentation(connection: WhatsAppConnection | null): { label: string; variant: BadgeVariant; description: string } {
    if (!connection || connection.desired_state === "disconnected") {
        return {
            label: "Não conectado",
            variant: "neutral",
            description: "Conecte o WhatsApp do restaurante pelo QR Code.",
        };
    }

    switch (connection.status) {
        case "WORKING":
            return {
                label: "Conectado",
                variant: "success",
                description: "O atendimento automático está funcionando.",
            };
        case "SCAN_QR_CODE":
            return {
                label: "Escaneie o QR",
                variant: "info",
                description: "Abra os aparelhos conectados no WhatsApp e escaneie o código.",
            };
        case "PASSKEY_REQUIRED":
            return {
                label: "Novo QR necessário",
                variant: "info",
                description: "Gere um novo QR Code para tentar o vínculo novamente.",
            };
        case "PASSKEY_CONFIRMATION_REQUIRED":
            return {
                label: "Confirme no celular",
                variant: "info",
                description: "O WhatsApp pediu uma confirmação no aparelho principal.",
            };
        case "FAILED":
            return {
                label: "Reconexão necessária",
                variant: "danger",
                description: "Gere um novo QR Code para reconectar o número.",
            };
        case "STARTING":
            return {
                label: "Conectando",
                variant: "warning",
                description: "A conexão está sendo iniciada automaticamente.",
            };
        default:
            return {
                label: "Reconectando",
                variant: "warning",
                description: "O sistema está tentando restaurar a conexão.",
            };
    }
}

export function useWhatsAppConnectionUpdates(restaurantId: string | null | undefined, setConnection: Dispatch<SetStateAction<WhatsAppConnection | null>>, enabled = true) {
    useEffect(() => {
        if (!restaurantId || !enabled) return;
        const channel = supabase
            .channel(`whatsapp-connection-${restaurantId}-${crypto.randomUUID()}`)
            .on(
                "postgres_changes",
                {
                    event: "*",
                    schema: "public",
                    table: "whatsapp_connections",
                    filter: `restaurant_id=eq.${restaurantId}`,
                },
                (payload: any) => {
                    if (payload.eventType === "DELETE") setConnection(null);
                    else setConnection(payload.new as WhatsAppConnection);
                }
            )
            .subscribe();
        return () => {
            void supabase.removeChannel(channel);
        };
    }, [restaurantId, setConnection, enabled]);
}

type ConnectionPanelProps = {
    restaurantId: string | null | undefined;
    restaurant: RestaurantInfo | null;
    connection: WhatsAppConnection | null;
    setRestaurant: Dispatch<SetStateAction<RestaurantInfo | null>>;
    setConnection: Dispatch<SetStateAction<WhatsAppConnection | null>>;
    showMessage: (message: string, type: "success" | "error") => void;
};

export function WhatsAppConnectionPanel({ restaurantId, restaurant, connection, setRestaurant, setConnection, showMessage }: ConnectionPanelProps) {
    const [whatsAppAction, setWhatsAppAction] = useState<
        "connect" | "reconnect" | "refresh_qr" | "disconnect" | null
    >(null);
    const [showPhonePairing, setShowPhonePairing] = useState(false);
    const [pairingPhone, setPairingPhone] = useState("");
    const [pairingCode, setPairingCode] = useState<string | null>(null);
    const [requestingPairingCode, setRequestingPairingCode] = useState(false);

    const getAuthenticatedSession = async () => {
        const { data: { session } } = await supabase.auth.getSession();
        if (!session) showMessage("Sua sessão expirou. Entre novamente.", "error");
        return session;
    };

    useEffect(() => {
        const savedPhone = [restaurant?.store_whatsapp, restaurant?.phone].find((candidate) => {
            const digits = String(candidate || "").replace(/\D/g, "");
            return /^55\d{10,11}$/.test(digits) || /^\d{10,11}$/.test(digits);
        });
        setPairingPhone(savedPhone ? formatPhone(savedPhone) : "");
    }, [restaurant?.id, restaurant?.store_whatsapp, restaurant?.phone]);

    useEffect(() => {
        if (connection?.status === "WORKING" || connection?.status === "FAILED" ||
            connection?.status === "STOPPED" || connection?.desired_state === "disconnected") {
            setPairingCode(null);
        }
    }, [connection?.status, connection?.desired_state]);

    const requestPairingCode = async () => {
        if (!restaurantId || requestingPairingCode || whatsAppAction) return;
        const enteredPhone = pairingPhone.replace(/\D/g, "");
        const phoneNumber = /^\d{10,11}$/.test(enteredPhone) ? "55" + enteredPhone : enteredPhone;
        if (!/^\d{10,15}$/.test(phoneNumber)) {
            showMessage("Informe um número válido com DDD e código do país.", "error");
            return;
        }
        const session = await getAuthenticatedSession();
        if (!session) return;
        setRequestingPairingCode(true);
        setPairingCode(null);
        try {
            const response = await fetch("/api/whatsapp/connection", {
                method: "POST",
                headers: {
                    "Content-Type": "application/json",
                    Authorization: `Bearer ${session.access_token}`,
                },
                body: JSON.stringify({ restaurantId, action: "request_code", phoneNumber }),
            });
            const data = await response.json();
            if (!response.ok || typeof data.code !== "string") {
                throw new Error(data.error || "Não foi possível gerar o código.");
            }
            setPairingCode(data.code);
        } catch (error) {
            showMessage(error instanceof Error ? error.message : "Erro ao gerar código.", "error");
        } finally {
            setRequestingPairingCode(false);
        }
    };

    const runWhatsAppAction = async (
        action: "connect" | "reconnect" | "refresh_qr" | "disconnect"
    ) => {
        if (!restaurantId || whatsAppAction) return;
        if (
            action === "disconnect" &&
            !window.confirm(
                "Desconectar este número? O atendimento automático parará imediatamente."
            )
        ) {
            return;
        }

        const session = await getAuthenticatedSession();
        if (!session) return;
        setWhatsAppAction(action);
        setPairingCode(null);

        try {
            const response = await fetch("/api/whatsapp/connection", {
                method: "POST",
                headers: {
                    "Content-Type": "application/json",
                    Authorization: `Bearer ${session.access_token}`,
                },
                body: JSON.stringify({ restaurantId, action }),
            });
            const data = await response.json();
            if (!response.ok) {
                throw new Error(data.error || "Não foi possível atualizar a conexão.");
            }
            setRestaurant(data.restaurant);
            setConnection(data.connection);
            if (action === "disconnect") {
                showMessage("WhatsApp desconectado.", "success");
            }
        } catch (error) {
            showMessage(
                error instanceof Error
                    ? error.message
                    : "Não foi possível atualizar a conexão.",
                "error"
            );
        } finally {
            setWhatsAppAction(null);
        }
    };

    const status = useMemo(() => connectionPresentation(connection), [connection]);
    const showQr =
        connection?.desired_state === "connected" &&
        (connection.status === "SCAN_QR_CODE" || connection.status === "FAILED");
    const isConnected =
        connection?.desired_state === "connected" && connection.status === "WORKING";
    const showPairingPanel = showQr || Boolean(pairingCode && !isConnected && connection?.desired_state === "connected");

    return (
        <div className="@container min-w-0">
            <div className="grid grid-cols-[40px_minmax(0,1fr)] items-start gap-x-3 gap-y-4 @min-[640px]:grid-cols-[40px_minmax(0,1fr)_auto]">
                <div className="flex h-10 w-10 items-center justify-center rounded-[10px] bg-green-50 text-xl panel-type-xl text-green-600">
                    <PanelIcon icon={faWhatsapp} />
                </div>
                <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                        <h2 className="!text-base !leading-6 font-semibold panel-weight-medium text-gray-900 panel-text-primary">
                            WhatsApp do restaurante
                        </h2>
                        <Badge variant={status.variant}>{status.label}</Badge>
                    </div>
                    <p className="mt-1 text-sm panel-type-sm text-gray-600 panel-text-secondary">{status.description}</p>
                    {isConnected && (
                        <p className="mt-2 text-sm panel-type-sm font-medium text-gray-800 panel-text-primary">
                            {connection?.push_name || restaurant?.name}
                            {connection?.phone ? ` · ${formatPhone(connection.phone)}` : ""}
                        </p>
                    )}
                </div>
                <div className={`col-span-2 ${!connection || connection.desired_state === "disconnected" || isConnected ? "@min-[640px]:col-span-1 @min-[640px]:justify-self-end" : "@min-[640px]:col-span-3"}`}>
                    {!connection || connection.desired_state === "disconnected" ? (
                        <div className="flex flex-wrap gap-2">
                            <Button
                                onClick={() => runWhatsAppAction("connect")}
                                loading={whatsAppAction === "connect"}
                                className="w-full @min-[480px]:w-auto"
                             leftIcon={<PanelIcon icon={LucideQrCode} />}>

                                Conectar WhatsApp
                            </Button>
                        </div>
                    ) : (
                        <div className="flex flex-wrap gap-2">
                            {(connection.status === "FAILED" ||
                                connection.status === "STOPPED") && (
                                <Button
                                    onClick={() => runWhatsAppAction("reconnect")}
                                    loading={whatsAppAction === "reconnect"}
                                 leftIcon={<PanelIcon icon={LucideRotateCw} />}>

                                    Tentar reconectar
                                </Button>
                            )}
                            {(connection.status === "FAILED" ||
                                connection.status === "SCAN_QR_CODE" ||
                                connection.status === "PASSKEY_REQUIRED") && (
                                <Button
                                    variant={connection.status === "FAILED" ? "secondary" : undefined}
                                    onClick={() => runWhatsAppAction("refresh_qr")}
                                    loading={whatsAppAction === "refresh_qr"}
                                 leftIcon={<PanelIcon icon={LucideRotateCw} />}>

                                    Gerar novo QR Code
                                </Button>
                            )}
                            <Button
                                variant="secondary"
                                onClick={() => runWhatsAppAction("disconnect")}
                                loading={whatsAppAction === "disconnect"}
                             leftIcon={<PanelIcon icon={LucidePower} />}>

                                Desconectar
                            </Button>
                        </div>
                    )}
                </div>
            </div>
            <div
                className={`mt-6 grid transition-[grid-template-rows,opacity,transform] duration-300 ease-out ${
                    showPairingPanel
                        ? "grid-rows-[1fr] translate-y-0 opacity-100"
                        : "pointer-events-none grid-rows-[0fr] -translate-y-2 opacity-0"
                }`}
                aria-hidden={!showPairingPanel}
                hidden={!showPairingPanel}
            >
                <div className="min-h-0 overflow-hidden">
                    <Card className="border panel-control-border border-blue-200 bg-blue-50/40 p-4 sm:p-7">
                        <div className="grid items-start gap-4 sm:grid-cols-[220px_1fr] sm:gap-7">
                            <div className="flex h-52 w-full items-center justify-center sm:h-[220px]">
                                {connection?.qr_code_data ? (
                                    <img
                                        src={connection.qr_code_data}
                                        alt="QR Code para conectar o WhatsApp"
                                        className="h-52 w-52 sm:h-48 sm:w-48"
                                    />
                                ) : (
                                    <div className="text-center text-sm panel-type-sm text-gray-500 panel-text-secondary">
                                        Preparando o novo QR Code…
                                    </div>
                                )}
                            </div>
                            <div>
                                <h3 className="text-lg panel-type-lg font-semibold panel-weight-medium text-gray-900 panel-text-primary">
                                    Escaneie pelo celular do restaurante
                                </h3>
                                <ol className="mt-4 list-decimal space-y-2 pl-5 text-sm panel-type-sm text-gray-700">
                                    <li>Abra o WhatsApp no celular.</li>
                                    <li>Toque no menu <b>⋮</b> no Android ou em <b>Configurações</b> no iPhone.</li>
                                    <li>Toque em <b>Aparelhos conectados</b>.</li>
                                    <li>Toque em <b>Conectar um aparelho</b>.</li>
                                    <li>Aponte a câmera para este QR Code.</li>
                                </ol>
                                <div className="mt-4">
                                    <button
                                        type="button"
                                        onClick={() => setShowPhonePairing((open) => !open)}
                                        aria-expanded={showPhonePairing}
                                        aria-controls="whatsapp-phone-pairing"
                                        className="cursor-pointer text-sm panel-type-sm font-semibold panel-weight-medium text-[#c43700] hover:underline"
                                    >
                                        Sem outro celular? Conectar com código
                                    </button>
                                    <div
                                        id="whatsapp-phone-pairing"
                                        className={`grid transition-[grid-template-rows,opacity,transform] duration-300 ease-out ${
                                            showPhonePairing
                                                ? "grid-rows-[1fr] translate-y-0 opacity-100"
                                                : "pointer-events-none grid-rows-[0fr] -translate-y-1 opacity-0"
                                        }`}
                                        aria-hidden={!showPhonePairing}
                                        inert={!showPhonePairing}
                                    >
                                        <div className="min-h-0 overflow-hidden">
                                            <div className="space-y-3 pt-3">
                                            <p className="text-sm panel-type-sm text-gray-700">
                                                Informe o número do WhatsApp do restaurante para gerar um código.
                                            </p>
                                            <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
                                                <div className="min-w-0 flex-1">
                                                    <Input
                                                        label="Número do WhatsApp"
                                                        type="tel"
                                                        inputMode="tel"
                                                        autoComplete="tel"
                                                        placeholder="(11) 99999-9999"
                                                        value={pairingPhone}
                                                        onChange={(event) => {
                                                            setPairingPhone(event.target.value);
                                                            setPairingCode(null);
                                                        }}
                                                    />
                                                </div>
                                                <Button
                                                    type="button"
                                                    size="field"
                                                    onClick={requestPairingCode}
                                                    loading={requestingPairingCode}
                                                    disabled={whatsAppAction !== null ||
                                                        (connection?.status !== "SCAN_QR_CODE" && connection?.status !== "STARTING")}
                                                >
                                                    Gerar código
                                                </Button>
                                            </div>
                                            <div
                                                className={`grid transition-[grid-template-rows,opacity,transform] duration-300 ease-out ${
                                                    pairingCode
                                                        ? "grid-rows-[1fr] translate-y-0 opacity-100"
                                                        : "pointer-events-none grid-rows-[0fr] -translate-y-1 opacity-0"
                                                }`}
                                                aria-hidden={!pairingCode}
                                                inert={!pairingCode}
                                            >
                                                <div className="min-h-0 overflow-hidden">
                                                    <div className="rounded-[8px] border panel-control-border border-blue-200 bg-white px-4 py-3" role="status">
                                                        <p className="text-xs panel-type-xs text-gray-500 panel-text-secondary">Código de conexão</p>
                                                        <p className="mt-1 select-all font-mono text-2xl panel-type-2xl font-semibold panel-weight-medium tracking-widest text-gray-900 panel-text-primary">
                                                            {pairingCode}
                                                        </p>
                                                    </div>
                                                </div>
                                            </div>
                                            <p className="text-xs panel-type-xs text-gray-600 panel-text-secondary">
                                                No WhatsApp do restaurante, vá em <b>Aparelhos conectados</b>,
                                                toque em <b>Conectar um aparelho</b> e escolha
                                                <b> Conectar com número de telefone</b>. Digite o código acima.
                                                Se não funcionar, use o QR Code.
                                            </p>
                                            </div>
                                        </div>
                                    </div>
                                </div>
                                <WarningBox icon={LucideTriangleAlert} className="mt-4">
                                    Depois de conectar, mensagens enviadas manualmente ao cliente irão pausar o robô naquela conversa por 30 minutos, para não interromper a conversa com atendentes humanos.
                                </WarningBox>
                            </div>
                        </div>
                    </Card>
                </div>
            </div>
            {connection?.status === "PASSKEY_CONFIRMATION_REQUIRED" && (
                <Card className="border panel-control-border border-blue-200 bg-blue-50 p-6">
                    <p className="font-semibold panel-weight-medium text-gray-900 panel-text-primary">Confirme o código no celular</p>
                    <p className="mt-2 text-sm panel-type-sm text-gray-700">
                        Confira se o código exibido pelo WhatsApp é
                        <b> {connection.status_data?.code || "o mesmo mostrado no aparelho"}</b> e confirme no celular.
                    </p>
                </Card>
            )}
        </div>
    );
}

export function WhatsAppConnectionModal({ open, onClose, restaurantId, onConnected }: {
    open: boolean;
    onClose: () => void;
    restaurantId: string;
    onConnected: () => void;
}) {
    const [restaurant, setRestaurant] = useState<RestaurantInfo | null>(null);
    const [connection, setConnection] = useState<WhatsAppConnection | null>(null);
    const [loading, setLoading] = useState(true);
    const [loadFailed, setLoadFailed] = useState(false);
    const [message, setMessage] = useState<{ text: string; type: "success" | "error" } | null>(null);
    const [attempt, setAttempt] = useState(0);
    const [storeWasEmpty, setStoreWasEmpty] = useState(false);
    useWhatsAppConnectionUpdates(restaurantId, setConnection, open);

    useEffect(() => {
        if (!open) return;
        const controller = new AbortController();
        setLoading(true);
        setLoadFailed(false);
        setMessage(null);
        setConnection(null);
        setRestaurant(null);
        setStoreWasEmpty(false);
        void (async () => {
            const { data: { session } } = await supabase.auth.getSession();
            if (!session) throw new Error("Sua sessão expirou. Entre novamente.");
            const response = await fetch(`/api/whatsapp/connection?restaurantId=${encodeURIComponent(restaurantId)}`, {
                headers: { Authorization: `Bearer ${session.access_token}` },
                cache: "no-store",
                signal: controller.signal,
            });
            const data = await response.json();
            if (!response.ok) throw new Error(data.error || "Não foi possível carregar a conexão do WhatsApp.");
            if (controller.signal.aborted) return;
            setRestaurant(data.restaurant);
            setConnection(data.connection);
            setStoreWasEmpty(Boolean(data.restaurant && !data.restaurant.store_whatsapp?.trim()));
        })().catch(error => {
            if (!controller.signal.aborted) {
                setLoadFailed(true);
                setMessage({ text: error instanceof Error ? error.message : "Não foi possível carregar a conexão do WhatsApp.", type: "error" });
            }
        }).finally(() => { if (!controller.signal.aborted) setLoading(false); });
        return () => controller.abort();
    }, [open, restaurantId, attempt]);

    const connected = connection?.desired_state === "connected" && connection.status === "WORKING";
    useEffect(() => { if (open && connected) onConnected(); }, [open, connected, onConnected]);
    const initialConnection = !connection || connection.desired_state === "disconnected";

    return (
        <>
            <Modal open={open} onClose={onClose} height={connected ? 340 : 760} fixedHeight={connected} showCloseButton
                className={initialConnection ? "!max-w-lg" : "!max-w-3xl"}>
                <div className={initialConnection ? "min-h-[240px] space-y-6 p-6 sm:p-8" : "space-y-5 p-5 sm:p-6"}>
                    <h2 className="pr-10 text-xl font-semibold panel-weight-medium">Conectar WhatsApp</h2>
                    {message && <p role={message.type === "error" ? "alert" : "status"} className={`text-sm ${message.type === "error" ? "text-red-700" : "text-green-700"}`}>{message.text}</p>}
                    {loading ? <PageLoader label="Carregando conexão do WhatsApp" /> : loadFailed ? (
                        <Button variant="secondary" onClick={() => setAttempt(value => value + 1)}>Tentar novamente</Button>
                    ) : (
                        <WhatsAppConnectionPanel restaurantId={restaurantId} restaurant={restaurant} connection={connection}
                            setRestaurant={setRestaurant} setConnection={setConnection}
                            showMessage={(text, type) => setMessage({ text, type })} />
                    )}
                </div>
            </Modal>
            <ConnectedStorePhonePrompt restaurantId={restaurantId} storeWasEmpty={!open && storeWasEmpty} connection={connection} />
        </>
    );
}
