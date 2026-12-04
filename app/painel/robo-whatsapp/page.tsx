"use client";

import { CollapsibleChevron, CollapsibleContent } from "@/components/ui/CollapsibleSection";

import { PageSaveHeader } from "@/components/ui/SaveStatus";
import {
    useEffect,
    useMemo,
    useRef,
    useState,
} from "react";
import { PanelIcon } from "@/components/ui/PanelIcon";

import { faWhatsapp } from "@fortawesome/free-brands-svg-icons";

import OrderNotificationSettings from "@/components/restaurant-owner/pedidos/OrderNotificationSettings";
import Button from "@/components/ui/Button";
import Input from "@/components/ui/Input";
import Badge, { type BadgeVariant } from "@/components/ui/Badge";
import Card from "@/components/ui/Card";
import DataTable from "@/components/ui/DataTable";
import Pagination from "@/components/ui/Pagination";
import { PageLoader } from "@/components/ui/Loader";
import Toast from "@/components/ui/Toast";
import WarningBox from "@/components/ui/WarningBox";
import SaveStatus from "@/components/ui/SaveStatus";
import PanelFeatureCallout from "@/components/ui/PanelFeatureCallout";
import { useAutoSave } from "@/lib/utils/useAutoSave";
import { TemplateEditor, VariablePicker, type TemplateEditorHandle, type TemplateVariable } from "@/components/ui/WhatsAppTemplateEditor";
import { supabase } from "@/lib/database/supabaseClient";
import OwnerPhonePrompt, { ownerPhonePromptDismissed } from "@/components/restaurant-owner/loja/OwnerPhonePrompt";
import { restaurantContactPhones } from "@/lib/api/restaurantContactPhones";
import { normalizeContactPhone, ownerPhoneIssue, type ContactPhones } from "@/lib/utils/contactPhones";
import type {
    WhatsAppMessageTemplates,
    WhatsAppTemplateKey,
} from "@/lib/services/whatsappMessageTemplates";
import { useCreationStore, useRestaurantPlus } from "@/lib/stores/restaurant-owner/creationStore";
import { Plus as LucidePlus, QrCode as LucideQrCode, RotateCw as LucideRotateCw, Power as LucidePower, TriangleAlert as LucideTriangleAlert } from "lucide-react";

type RestaurantInfo = {
    id: string;
    name: string;
    url_slug: string | null;
    store_whatsapp: string | null;
    phone: string | null;
};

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

type HandoffConversation = {
    chat_id: string;
    customer_name: string | null;
    handoff_phone: string | null;
    handoff_requested_at: string;
    last_owner_message_at: string | null;
};

const HANDOFFS_PAGE_SIZE = 10;

type TemplateField = {
    key: WhatsAppTemplateKey;
    title: string;
    description: string;
    variables: string[];
};

const RESTAURANT_VARIABLES = [
    "NOME_DO_RESTAURANTE",
    "HORARIOS_DE_ABERTURA",
    "LINK_DO_CARDAPIO",
    "PEDIDO_MINIMO",
    "INFORMACOES_DE_ENTREGA",
    "FORMAS_DE_PAGAMENTO",
];

const BASE_VARIABLES = [...RESTAURANT_VARIABLES, "NOME_DO_CLIENTE"];

const TEMPLATE_FIELDS: TemplateField[] = [
    {
        key: "welcome",
        title: "Boas-vindas",
        description: "Enviada no início de uma nova conversa.",
        variables: BASE_VARIABLES,
    },
    {
        key: "menu_link",
        title: "Link do cardápio",
        description: "Enviada quando o cliente pede o cardápio.",
        variables: BASE_VARIABLES,
    },
    {
        key: "delivery",
        title: "Entrega e retirada",
        description: "Usa as taxas, prazos e retirada configurados no iMenu.",
        variables: BASE_VARIABLES,
    },
    {
        key: "payment",
        title: "Formas de pagamento",
        description: "Usa os pagamentos habilitados no restaurante.",
        variables: BASE_VARIABLES,
    },
    {
        key: "order_status_found",
        title: "Status do pedido",
        description: "Enviada quando o robô localiza um pedido recente.",
        variables: [...BASE_VARIABLES, "NUMERO_DO_PEDIDO", "STATUS_DO_PEDIDO"],
    },
    {
        key: "handoff",
        title: "Atendimento humano",
        description: "Confirma que o robô parou e a equipe assumiu.",
        variables: BASE_VARIABLES,
    },
    {
        key: "order_tracking",
        title: "Acompanhamento do pedido",
        description: "Enviada após o cliente compartilhar a comanda iMenu.",
        variables: [...BASE_VARIABLES, "LINK_DE_ACOMPANHAMENTO"],
    },
    {
        key: "status_notification",
        title: "Atualização automática do pedido",
        description: "Enviada quando o pedido sai para entrega, fica pronto no balcão ou o entregador notifica a chegada.",
        variables: [...BASE_VARIABLES, "NUMERO_DO_PEDIDO", "STATUS_DO_PEDIDO"],
    },
];

function formatPhone(value: string | null): string {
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

function getHandoffPhone(handoff: HandoffConversation): string {
    const digits = (handoff.handoff_phone || "").replace(/\D/g, "");
    const phone = digits.startsWith("55")
        ? digits
        : digits.length === 10 || digits.length === 11 ? "55" + digits : "";
    return /^55\d{10,11}$/.test(phone) ? phone : "";
}

function isHandoffAttended(handoff: HandoffConversation): boolean {
    return Boolean(
        handoff.last_owner_message_at &&
        new Date(handoff.last_owner_message_at).getTime() >=
            new Date(handoff.handoff_requested_at).getTime()
    );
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

export default function RoboWhatsAppPage() {
    const { restaurantId, setRestaurantId } = useCreationStore();
    const plus = useRestaurantPlus(restaurantId);
    const [messagesChanged, setMessagesChanged] = useState(false);
    const [notificationTemplateChanged, setNotificationTemplateChanged] = useState(false);
    const editorRefs = useRef<Record<string, TemplateEditorHandle | null>>({});
    const [notificationSettings,setNotificationSettings]=useState<{enabled:boolean;aiEnabled:boolean}|null>(null);
    const [loading, setLoading] = useState(true);
    const [whatsAppAction, setWhatsAppAction] = useState<
        "connect" | "reconnect" | "refresh_qr" | "disconnect" | null
    >(null);
    const [restaurant, setRestaurant] = useState<RestaurantInfo | null>(null);
    const [ownerPhonePrompt, setOwnerPhonePrompt] = useState<ContactPhones | null>(null);
    const [connection, setConnection] = useState<WhatsAppConnection | null>(null);
    const [showPhonePairing, setShowPhonePairing] = useState(false);
    const [pairingPhone, setPairingPhone] = useState("");
    const [pairingCode, setPairingCode] = useState<string | null>(null);
    const [requestingPairingCode, setRequestingPairingCode] = useState(false);
    const [templates, setTemplates] = useState<WhatsAppMessageTemplates | null>(null);
    const [variables, setVariables] = useState<TemplateVariable[]>([]);
    const [handoffs, setHandoffs] = useState<HandoffConversation[]>([]);
    const [handoffPage, setHandoffPage] = useState(0);
    const [openTemplate, setOpenTemplate] = useState<WhatsAppTemplateKey | null>(null);
    const [openVariables, setOpenVariables] = useState<WhatsAppTemplateKey | null>(null);
    const [showToast, setShowToast] = useState(false);
    const [toastConfig, setToastConfig] = useState<{
        message: string;
        type: "success" | "error";
    }>({ message: "", type: "success" });

    const showMessage = (message: string, type: "success" | "error") => {
        setToastConfig({ message, type });
        setShowToast(true);
    };

    const getAuthenticatedSession = async () => {
        const {
            data: { session },
        } = await supabase.auth.getSession();
        if (!session) {
            showMessage("Sua sessão expirou. Entre novamente.", "error");
            return null;
        }
        return session;
    };

    const { status: saveStatus, error: saveError, schedule: scheduleSave, reset: resetSave } = useAutoSave<WhatsAppMessageTemplates>(restaurantId, async (snapshot) => {
        if (!restaurantId) throw new Error("Restaurante não encontrado.");
        if (Object.values(snapshot).some((message) => !message.trim() || message.length > 4000)) {
            throw new Error("Preencha as mensagens com até 4.000 caracteres para salvar automaticamente.");
        }
        const session = await getAuthenticatedSession();
        if (!session) throw new Error("Sua sessão expirou. Entre novamente.");
        const response = await fetch(
            `/api/whatsapp/settings?restaurantId=${encodeURIComponent(restaurantId)}`,
            {
                method: "PUT",
                headers: {
                    "Content-Type": "application/json",
                    Authorization: `Bearer ${session.access_token}`,
                },
                body: JSON.stringify({ templates: snapshot }),
            }
        );
        const data = await response.json();
        if (!response.ok) throw new Error(data.error || "Erro ao salvar mensagens.");
    });

    useEffect(() => {
        let active = true;
        setLoading(true);
        setTemplates(null);
        setMessagesChanged(false);
        setNotificationTemplateChanged(false);
        const loadPage = async () => {
            const session = await getAuthenticatedSession();
            if (!active) return;
            if (!session?.user) {
                setLoading(false);
                return;
            }

            let resolvedRestaurantId = restaurantId;
            if (!resolvedRestaurantId) {
                const { data } = await supabase
                    .from("restaurants")
                    .select("id")
                    .eq("user_id", session.user.id)
                    .single();
                if (!active) return;
                if (!data) {
                    setLoading(false);
                    return;
                }
                resolvedRestaurantId = String(data.id);
                setRestaurantId(resolvedRestaurantId);
            }

            const headers = { Authorization: `Bearer ${session.access_token}` };
            const query = `restaurantId=${encodeURIComponent(resolvedRestaurantId)}`;
            const checkedAt = Date.now();
            const [connectionResponse, settingsResponse] = await Promise.all([
                fetch(`/api/whatsapp/connection?${query}`, {
                    headers,
                    cache: "no-store",
                }),
                fetch(`/api/whatsapp/settings?${query}`, {
                    headers,
                    cache: "no-store",
                }),
            ]);

            const connectionData = await connectionResponse.json().catch(() => ({}));
            const settingsData = await settingsResponse.json().catch(() => ({}));
            if (!active) return;

            if (connectionResponse.ok) {
                setRestaurant(connectionData.restaurant);
                setConnection(connectionData.connection);
            } else {
                showMessage(
                    connectionData.error || "Não foi possível carregar a conexão do WhatsApp.",
                    "error"
                );
            }

            if (settingsResponse.ok) {
                if (typeof settingsData.plus === "boolean") useCreationStore.getState().rememberPlus(resolvedRestaurantId, settingsData.plus, checkedAt);
                setNotificationSettings({enabled:settingsData.orderNotificationsEnabled===true,aiEnabled:settingsData.aiEnabled===true});
                setTemplates(settingsData.templates);
                setVariables(settingsData.variables || []);
                setHandoffs(settingsData.conversations || []);
                resetSave();
            } else {
                showMessage(
                    settingsData.error || "Não foi possível carregar as mensagens do robô.",
                    "error"
                );
            }

            setLoading(false);
        };

        void loadPage().catch((error) => {
            if (!active) return;
            showMessage(error instanceof Error ? error.message : "Não foi possível carregar o robô WhatsApp.", "error");
            setLoading(false);
        });
        return () => { active = false; };
    }, [restaurantId, setRestaurantId, resetSave]);

    useEffect(() => {
        if (!restaurantId) return;
        const channel = supabase
            .channel(`whatsapp-connection-page-${restaurantId}`)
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
    }, [restaurantId]);

    useEffect(() => {
        setOwnerPhonePrompt(null);
    }, [restaurantId]);

    useEffect(() => {
        if (loading || !restaurantId || connection?.restaurant_id !== restaurantId ||
            connection?.desired_state !== "connected" || connection.status !== "WORKING") return;
        const connectedPhone = normalizeContactPhone(connection.phone);
        if (!connectedPhone) return;
        let active = true;
        const check = async () => {
            let contact = await restaurantContactPhones(restaurantId);
            if (!contact.storeWhatsapp) {
                // Reconcile with the confirmed WAHA identity if realtime arrived
                // just before the webhook initialized the store phone.
                const { data: { session } } = await supabase.auth.getSession();
                if (!session || !active) return;
                const response = await fetch(`/api/whatsapp/connection?restaurantId=${encodeURIComponent(restaurantId)}`, {
                    headers: { Authorization: `Bearer ${session.access_token}` }, cache: "no-store",
                });
                if (!response.ok || !active) return;
                contact = await restaurantContactPhones(restaurantId);
            }
            if (!active) return;
            setRestaurant(current => current?.id === restaurantId ? {
                ...current, store_whatsapp: contact.storeWhatsapp, phone: contact.ownerPhone,
            } : current);
            if (contact.storeWhatsapp === connectedPhone && ownerPhoneIssue(contact) &&
                !ownerPhonePromptDismissed(restaurantId, contact)) setOwnerPhonePrompt(contact);
        };
        void check().catch(error => console.warn("[STORE_PHONE_CHECK]", error));
        return () => { active = false; };
    }, [restaurantId, loading, connection?.restaurant_id, connection?.desired_state, connection?.status, connection?.phone]);

    useEffect(() => {
        setHandoffPage(0);
    }, [restaurantId]);

    useEffect(() => {
        setHandoffPage((current) => Math.min(current, Math.max(0, Math.ceil(handoffs.length / HANDOFFS_PAGE_SIZE) - 1)));
    }, [handoffs.length]);

    useEffect(() => {
        if (!restaurantId) return;

        const refreshHandoffs = async () => {
            const { data: { session } } = await supabase.auth.getSession();
            if (!session) return;
            const response = await fetch(
                `/api/whatsapp/settings?restaurantId=${encodeURIComponent(restaurantId)}&handoffsOnly=1`,
                {
                    headers: { Authorization: `Bearer ${session.access_token}` },
                    cache: "no-store",
                }
            );
            if (!response.ok) return;
            const data = await response.json();
            setHandoffs(data.conversations || []);
        };

        const interval = window.setInterval(() => {
            void refreshHandoffs().catch(() => undefined);
        }, 30_000);
        const onFocus = () => void refreshHandoffs().catch(() => undefined);
        window.addEventListener("focus", onFocus);
        return () => {
            window.clearInterval(interval);
            window.removeEventListener("focus", onFocus);
        };
    }, [restaurantId]);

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

    const updateTemplate = (key: WhatsAppTemplateKey, value: string) => {
        if (!templates || templates[key] === value) return;
        if (key === "status_notification") setNotificationTemplateChanged(true);
        else setMessagesChanged(true);
        const next = { ...templates, [key]: value };
        setTemplates(next);
        scheduleSave(next);
    };

    const status = useMemo(() => connectionPresentation(connection), [connection]);
    const showQr =
        connection?.desired_state === "connected" &&
        (connection.status === "SCAN_QR_CODE" || connection.status === "FAILED");
    const isConnected =
        connection?.desired_state === "connected" && connection.status === "WORKING";
    const showPairingPanel = showQr || Boolean(pairingCode && !isConnected && connection?.desired_state === "connected");
    const pendingHandoffs = handoffs.filter((handoff) =>
        !handoff.last_owner_message_at ||
        new Date(handoff.last_owner_message_at).getTime() <
            new Date(handoff.handoff_requested_at).getTime()
    ).length;

    const renderTemplate = (field: TemplateField) => {
        if (!templates) return null;
        const isOpen = field.key === "status_notification" || openTemplate === field.key;
        return (
            <div key={field.key}>
                {field.key !== "status_notification" && <button
                    type="button"
                    onClick={() => {
                        setOpenTemplate(isOpen ? null : field.key);
                        setOpenVariables(null);
                    }}
                    className="flex w-full cursor-pointer items-center justify-between gap-4 px-4 py-4 text-left"
                    aria-expanded={isOpen}
                    aria-controls={`template-${field.key}`}
                >
                    <span>
                        <span className="block text-sm panel-type-sm font-semibold panel-weight-medium text-gray-900 panel-text-primary">
                            {field.title}
                        </span>
                        {field.description && (
                            <span className="mt-0.5 block text-xs panel-type-xs text-gray-500 panel-text-secondary">
                                {field.description}
                            </span>
                        )}
                    </span>
                    <CollapsibleChevron expanded={isOpen} className="text-gray-400" />
                </button>}

                <CollapsibleContent id={`template-${field.key}`} expanded={isOpen}>
                    <div className={field.key === "status_notification" ? "pt-4" : "border-t border-gray-100 panel-border-standard px-4 pb-5 pt-4"}>
                        <TemplateEditor
                            ref={(editor) => {
                                editorRefs.current[field.key] = editor;
                            }}
                            value={templates[field.key]}
                            variables={variables}
                            ariaLabel={`Mensagem: ${field.key === "status_notification" ? "Atualização automática do pedido" : field.title}`}
                            onChange={(value) => updateTemplate(field.key, value)}
                        />
                        <button
                            type="button"
                            onClick={() =>
                                setOpenVariables(
                                    openVariables === field.key ? null : field.key
                                )
                            }
                            className="mt-3 cursor-pointer rounded-md panel-control-radius border panel-control-border border-brand/20 px-3 py-2 text-sm panel-type-sm font-medium text-brand panel-accent transition-colors hover:bg-brand/5"
                        >
                            <PanelIcon icon={LucidePlus} className="mr-2" />
                            Adicionar variável
                        </button>
                        <VariablePicker
                            allowedVariables={field.variables}
                            variables={variables}
                            open={openVariables === field.key}
                            onSelect={(variable) => {
                                editorRefs.current[field.key]?.insertVariable(variable);
                                setOpenVariables(null);
                            }}
                        />
                    </div>
                </CollapsibleContent>
            </div>
        );
    };

    if (loading) {
        return (
            <PageLoader label="Carregando robô WhatsApp" />
        );
    }

    return (
        <div className="mx-auto max-w-4xl px-4 pb-24 pt-8 sm:px-6">
            <PageSaveHeader>
<div className="mb-6 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
                <div>
                    <h1 className="mb-2 text-3xl panel-type-3xl font-bold panel-weight-medium text-gray-900 panel-text-primary">Robô WhatsApp</h1>
                    <p className="text-gray-600 panel-text-secondary">Conecte o número e personalize as respostas automáticas.</p>
                </div>
            </div>
</PageSaveHeader>

            <div className="space-y-6">
                <section aria-label="WhatsApp do restaurante" className="@container min-w-0">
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
                                    >
                                        <PanelIcon icon={LucideQrCode} className="mr-2" />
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
                                        >
                                            <PanelIcon icon={LucideRotateCw} className="mr-2" />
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
                                        >
                                            <PanelIcon icon={LucideRotateCw} className="mr-2" />
                                            Gerar novo QR Code
                                        </Button>
                                    )}
                                    <Button
                                        variant="secondary"
                                        onClick={() => runWhatsAppAction("disconnect")}
                                        loading={whatsAppAction === "disconnect"}
                                    >
                                        <PanelIcon icon={LucidePower} className="mr-2" />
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

                    <div id="atendimentos-humanos" aria-label="Conversas encaminhadas para atendimento humano" className="mt-6">
                        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                            {pendingHandoffs > 0 && (
                                <Badge variant="warning">
                                    {pendingHandoffs} aguardando
                                </Badge>
                            )}
                        </div>
                        <DataTable
                            rows={handoffs.slice(handoffPage * HANDOFFS_PAGE_SIZE, (handoffPage + 1) * HANDOFFS_PAGE_SIZE)}
                            emptyMessage="As conversas encaminhadas para atendimento humano ficam aqui. Você também receberá uma notificação!"
                            rowKey={(handoff) => handoff.chat_id}
                            columns={[
                                {
                                    key: "customer",
                                    label: "Cliente",
                                    render: (handoff) => {
                                        const phone = getHandoffPhone(handoff);
                                        return (
                                            <div className="min-w-0">
                                                <p className="break-words font-semibold panel-weight-medium text-gray-900 panel-text-primary">{handoff.customer_name || "Cliente"}</p>
                                                <p className="mt-0.5 text-xs panel-type-xs text-gray-500 panel-text-secondary">
                                                    {phone ? formatPhone(phone) : "Telefone indisponível"}
                                                </p>
                                                <div className="mt-2 space-y-2 @min-[720px]:hidden">
                                                    <p className="text-xs panel-type-xs text-gray-500 panel-text-secondary">
                                                        {new Date(handoff.handoff_requested_at).toLocaleString("pt-BR", {
                                                            timeZone: "America/Sao_Paulo",
                                                            dateStyle: "short",
                                                            timeStyle: "short",
                                                        })}
                                                    </p>
                                                    <Badge variant={isHandoffAttended(handoff) ? "success" : "warning"}>
                                                        {isHandoffAttended(handoff) ? "Atendido" : "Aguardando atendimento"}
                                                    </Badge>
                                                </div>
                                            </div>
                                        );
                                    },
                                },
                                {
                                    key: "requested",
                                    label: "Encaminhado",
                                    className: "hidden whitespace-nowrap @min-[720px]:w-40 @min-[720px]:table-cell",
                                    render: (handoff) => new Date(handoff.handoff_requested_at).toLocaleString("pt-BR", {
                                        timeZone: "America/Sao_Paulo",
                                        dateStyle: "short",
                                        timeStyle: "short",
                                    }),
                                },
                                {
                                    key: "status",
                                    label: "Situação",
                                    className: "hidden whitespace-nowrap @min-[720px]:w-48 @min-[720px]:table-cell",
                                    render: (handoff) => (
                                        <Badge variant={isHandoffAttended(handoff) ? "success" : "warning"}>
                                            {isHandoffAttended(handoff) ? "Atendido" : "Aguardando atendimento"}
                                        </Badge>
                                    ),
                                },
                                {
                                    key: "action",
                                    label: "Ação",
                                    className: "w-20 whitespace-nowrap text-right @min-[720px]:w-48",
                                    render: (handoff) => {
                                        const phone = getHandoffPhone(handoff);
                                        return (
                                            <Button
                                                variant="secondary"
                                                disabled={!phone}
                                                aria-label="Abrir WhatsApp"
                                                title="Abrir WhatsApp"
                                                onClick={() => {
                                                    if (phone) window.open(`https://wa.me/${phone}`, "_blank", "noopener,noreferrer");
                                                }}
                                            >
                                                <PanelIcon icon={faWhatsapp} className="@min-[720px]:mr-2" />
                                                <span className="hidden @min-[720px]:inline">Abrir WhatsApp</span>
                                            </Button>
                                        );
                                    },
                                },
                            ]}
                        />
                        {handoffs.length > HANDOFFS_PAGE_SIZE && (
                            <Pagination
                                page={handoffPage}
                                pageCount={Math.ceil(handoffs.length / HANDOFFS_PAGE_SIZE)}
                                onChange={setHandoffPage}
                            />
                        )}
                    </div>
                </section>

                {connection?.status === "PASSKEY_CONFIRMATION_REQUIRED" && (
                    <Card className="border panel-control-border border-blue-200 bg-blue-50 p-6">
                        <p className="font-semibold panel-weight-medium text-gray-900 panel-text-primary">Confirme o código no celular</p>
                        <p className="mt-2 text-sm panel-type-sm text-gray-700">
                            Confira se o código exibido pelo WhatsApp é
                            <b> {connection.status_data?.code || "o mesmo mostrado no aparelho"}</b> e confirme no celular.
                        </p>
                    </Card>
                )}

                {restaurantId && notificationSettings && plus !== null && (
                    <OrderNotificationSettings
                        key={`${restaurantId}:ai`}
                        restaurantId={restaurantId}
                        plus={plus}
                        initialEnabled={notificationSettings.aiEnabled}
                        feature="ai"
                    />
                )}

                {restaurantId && notificationSettings && plus !== null && (
                    <OrderNotificationSettings
                        key={restaurantId}
                        restaurantId={restaurantId}
                        plus={plus}
                        initialEnabled={notificationSettings.enabled}
                        templateSaveStatus={notificationTemplateChanged ? saveStatus : "idle"}
                    >
                        {templates && TEMPLATE_FIELDS.filter((field) => field.key === "status_notification").map((field) =>
                            renderTemplate({ ...field, title: "Personalizar mensagem", description: "" })
                        )}
                    </OrderNotificationSettings>
                )}

                {templates && (
                    <Card className="!p-0">
                        <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-4 sm:px-7">
                            <h2 className="min-w-0 text-lg panel-type-lg font-semibold panel-weight-medium text-gray-900 panel-text-primary">Personalizar mensagens</h2>
                            {messagesChanged && <SaveStatus status={saveStatus} className="ml-auto" />}
                        </div>
                        {saveError ? <p role="alert" className="px-5 pb-4 text-sm panel-type-sm text-red-600 sm:px-7">{saveError}</p> : null}
                        <div id="message-templates" className="divide-y divide-gray-200 border-t border-gray-200 panel-border-standard px-1 sm:px-3">
                            {TEMPLATE_FIELDS.filter((field) => field.key !== "status_notification").map(renderTemplate)}
                        </div>
                    </Card>
                )}

                <PanelFeatureCallout feature="marketing" />
            </div>

            {restaurantId && ownerPhonePrompt && <OwnerPhonePrompt key={ownerPhonePrompt.storeWhatsapp + ':' + ownerPhonePrompt.ownerPhone} restaurantId={restaurantId} contact={ownerPhonePrompt} onClose={() => setOwnerPhonePrompt(null)} />}

            {showToast && (
                <Toast
                    message={toastConfig.message}
                    type={toastConfig.type}
                    onClose={() => setShowToast(false)}
                />
            )}
        </div>
    );
}

