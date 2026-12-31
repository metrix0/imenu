"use client";

import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { Archive, ArrowLeft, BotOff, Bot, Clock, Mail, MessageCircle, Paperclip, Search, Send, Smile, UserRound, WifiOff } from "lucide-react";

import { faInstagram, faFacebookMessenger } from "@fortawesome/free-brands-svg-icons";
import Badge from "@/components/ui/Badge";
import Button from "@/components/ui/Button";
import TextButton from "@/components/ui/TextButton";
import Tooltip from "@/components/ui/Tooltip";
import { CollapsibleContent } from "@/components/ui/CollapsibleSection";
import { useToastManager } from "@/components/ui/Toast";
import ConfirmModal from "@/components/ui/ConfirmModal";
import WhatsAppBlacklistDialog from "./WhatsAppBlacklistDialog";
import { orderedInboxMessages } from "./inboxMessageHistory";
import HybridModal from "@/components/ui/HybridModal";
import InitialsAvatar from "@/components/ui/InitialsAvatar";
import Input from "@/components/ui/Input";
import ListLoader from "@/components/ui/ListLoader";
import Loader from "@/components/ui/Loader";
import { ScrollLoadTrigger } from "@/components/ui/ScrollLoading";
import { WhatsAppConnectionModal } from "@/components/restaurant-owner/WhatsAppConnectionPanel";
import { PanelIcon, WhatsApp, WhatsAppButtonIcon } from "@/components/ui/PanelIcon";
import Textarea from "@/components/ui/Textarea";
import WarningBox from "@/components/ui/WarningBox";
import CustomerDetailsModal, { CustomerProfileButton } from "@/components/restaurant-owner/clientes/CustomerDetailsModal";
import { crmRequest } from "@/lib/api/crm";
import { PanelModalSlot, usePanelModalCache } from "@/components/restaurant-owner/PanelModalProvider";
import { useRestaurantPlus } from "@/lib/stores/restaurant-owner/creationStore";
import { supabase } from "@/lib/database/supabaseClient";
import { formatPhone } from "@/lib/dev/dashboardFormat";
import type { WhatsAppInboxConnectionState, WhatsAppInboxContact, WhatsAppInboxMessage } from "@/lib/services/whatsappInbox";

const statusBadgeClass = "col-start-1 row-start-1 justify-center transition-opacity duration-200 motion-reduce:transition-none aria-[hidden=true]:opacity-0 max-[360px]:[&>.panel-icon]:!hidden";
const ENDPOINT = "/api/whatsapp/inbox";
const CONVERSATIONS_PER_PAGE = 30;
const INSTAGRAM_RELEASE_AT = Date.parse("2027-01-10T00:00:00-03:00");
const emojiOptions = ["😊", "😂", "❤️", "👍", "🙏", "👋", "😉", "😍", "🎉", "🍔", "🍕", "😋", "✅", "📍", "🛵", "⏱️"];
const formatTime = new Intl.DateTimeFormat("pt-BR", { hour: "2-digit", minute: "2-digit" });
const formatDate = new Intl.DateTimeFormat("pt-BR", { day: "2-digit", month: "short" });
const formatDay = new Intl.DateTimeFormat("pt-BR", { day: "numeric", month: "long" });
const contactName = (contact: WhatsAppInboxContact) => contact.name || (contact.phone ? formatPhone(contact.phone) : "Cliente");
const previewText = (contact: WhatsAppInboxContact) => contact.last_message || (contact.has_media ? "Anexo" : "Sem mensagens registradas");
const instagramContact = (contact: WhatsAppInboxContact) => contact.chat_id.startsWith("ig:");

function instagramReleaseLabel(now = Date.now()) {
    const days = Math.ceil((INSTAGRAM_RELEASE_AT - now) / 86_400_000);
    if (days > 1) return `Em breve (${days} dias)`;
    if (days === 1) return "Em breve (amanhã)";
    if (days === 0) return "Em breve (hoje)";
    return "Em breve";
}

type LocalInboxMessage = Omit<WhatsAppInboxMessage, "send_status"> & { send_status: WhatsAppInboxMessage["send_status"] | "pending"; afterId?: string | null };

type ThreadResult = {
    connected: boolean;
    connectionState: WhatsAppInboxConnectionState;
    conversation: WhatsAppInboxContact | null;
    messages: WhatsAppInboxMessage[];
    hasOlder: boolean;
};
type ListResult = { connected: boolean; connectionState: WhatsAppInboxConnectionState; instagramEnabled?: boolean; instagramConnectionState?: WhatsAppInboxConnectionState; instagramConnected?: boolean; instagramUsername?: string | null; conversations: WhatsAppInboxContact[]; hasMore: boolean };
type InboxChannelStatus = { connectionState: WhatsAppInboxConnectionState; instagramEnabled: boolean; instagramConnectionState: WhatsAppInboxConnectionState };

// The locked view uses illustrative data only; never load a free account's history.
function createInboxPreview(): { list: ListResult; thread: ThreadResult } {
    const at = (minutesAgo: number) => new Date(Date.now() - minutesAgo * 60_000).toISOString();
    const examples = [
        { name: "Mariana Costa", text: "Muito obrigada!", human: true, unread: false },
        { name: "Pedro Santos", text: "Qual é o valor da entrega?", human: false, unread: true },
        { name: "Ana Oliveira", text: "Meu pedido já saiu?", human: false, unread: true },
        { name: "Lucas Silva", text: "Quero fazer um pedido", human: false, unread: false },
        { name: "Camila Souza", text: "Perfeito, vou retirar na loja.", human: true, unread: false },
        { name: "Rafael Lima", text: "Vocês estão abertos hoje?", human: false, unread: false },
        { name: "Beatriz Alves", text: "Pedido confirmado!", human: false, unread: false },
    ];
    const conversations: WhatsAppInboxContact[] = examples.map((item, index) => ({
        chat_id: `preview-${index}`, last_message_id: "0", name: item.name, phone: null, human: item.human, blacklisted: false,
        unread: item.unread, awaiting_handoff: false, last_at: at(index * 19 + 2), last_message: item.text, has_media: false,
    }));
    const messages: WhatsAppInboxMessage[] = [
        { id: "1", actor: "customer", body: "Oi! Gostaria de fazer um pedido para retirar.", has_media: false, media_name: null, send_status: "sent", created_at: at(12) },
        { id: "2", actor: "automation", body: "Olá, Mariana! 😊 Você pode consultar nosso cardápio e fazer seu pedido por aqui.", has_media: false, media_name: null, send_status: "sent", created_at: at(11) },
        { id: "3", actor: "customer", body: "Pode me confirmar se ficou tudo certo?", has_media: false, media_name: null, send_status: "sent", created_at: at(6) },
        { id: "4", actor: "human", body: "Tudo certo! Seu pedido estará pronto em 20 minutos.", has_media: false, media_name: null, send_status: "sent", created_at: at(4) },
        { id: "5", actor: "customer", body: "Muito obrigada!", has_media: false, media_name: null, send_status: "sent", created_at: at(2) },
    ];
    return { list: { connected: true, connectionState: "connected", conversations, hasMore: false },
        thread: { connected: true, connectionState: "connected", conversation: conversations[0], messages, hasOlder: false } };
}

export function useInboxRefresh(restaurantId: string, instagramEnabled = false) {
    const [revision, setRevision] = useState(0);
    const refresh = useCallback(() => setRevision(current => current + 1), []);

    useEffect(() => {
        if (!restaurantId) return;
        let connected = false;
        let scheduled: ReturnType<typeof setTimeout> | undefined;
        const whenVisible = () => {
            if (document.visibilityState === "visible") refresh();
        };
        const signal = () => {
            clearTimeout(scheduled);
            scheduled = setTimeout(whenVisible, 150);
        };
        const channel = supabase
            .channel(`whatsapp-inbox:${restaurantId}:${crypto.randomUUID()}`)
            .on("postgres_changes", {
                event: "*", schema: "public", table: "whatsapp_messages", filter: `restaurant_id=eq.${restaurantId}`,
            }, signal)
            .on("postgres_changes", {
                event: "*", schema: "public", table: "whatsapp_connections", filter: `restaurant_id=eq.${restaurantId}`,
            }, signal);
        if (instagramEnabled) {
            channel.on("postgres_changes", {
                event: "*", schema: "public", table: "instagram_messages", filter: `restaurant_id=eq.${restaurantId}`,
            }, signal).on("postgres_changes", {
                event: "*", schema: "public", table: "instagram_conversations", filter: `restaurant_id=eq.${restaurantId}`,
            }, signal);
        }
        channel.subscribe(status => {
                connected = status === "SUBSCRIBED";
                if (connected) signal();
            });
        const timer = setInterval(() => {
            if (!connected) whenVisible();
        }, 5000);
        const reconciliation = setInterval(() => {
            if (connected) whenVisible();
        }, 15000);
        document.addEventListener("visibilitychange", whenVisible);
        return () => {
            clearTimeout(scheduled);
            clearInterval(timer);
            clearInterval(reconciliation);
            document.removeEventListener("visibilitychange", whenVisible);
            void supabase.removeChannel(channel);
        };
    }, [restaurantId, refresh, instagramEnabled]);

    return { revision, refresh };
}

function DisconnectedBanner({ onConnect, instagram = false }: { onConnect: () => void; instagram?: boolean }) {
    const channel = instagram ? "Instagram" : "WhatsApp";
    return (
        <WarningBox role="status" icon={WifiOff}
            className="!py-2.5 [&>div]:min-w-0 [&>span:first-child]:!inline-flex [&>span:first-child]:!shrink-0 [&>span:first-child]:!self-center [&>span:first-child>.panel-icon]:!size-[18px]">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
                <p className="leading-5">O {channel} da sua loja está desconectado. Reconecte {instagram ? "sua conta" : "seu número"} para voltar a receber e responder mensagens.</p>
                <Button type="button" variant="warning" className="whitespace-nowrap" onClick={onConnect}>
                    Reconectar {channel}
                </Button>
            </div>
        </WarningBox>
    );
}

const connectorPresentation = {
    connected: { label: "Conectado", dot: "bg-green-600", action: null },
    disconnected: { label: "Desconectado", dot: "bg-amber-500", action: "Reconectar" },
    not_connected: { label: "Não conectado", dot: "bg-gray-400", action: "Conectar" },
    verifying: { label: "Verificando", dot: "bg-gray-400", action: null },
};

const connectorRowClass = "flex h-[19px] w-full items-center justify-between gap-2";
const connectorStatusClass = "inline-flex w-[116px] shrink-0 items-center justify-end gap-1.5 whitespace-nowrap text-[var(--panel-muted)]";

function InboxConnectors({ connectionState, instagramEnabled, instagramConnectionState, instagramInteractive, onConnect, onInstagram, onBlacklist }: {
    connectionState: WhatsAppInboxConnectionState | null; instagramEnabled: boolean | null; instagramConnectionState: WhatsAppInboxConnectionState | null; instagramInteractive: boolean; onConnect: () => void; onInstagram: () => void; onBlacklist: () => void;
}) {
    const whatsapp = connectorPresentation[connectionState ?? "verifying"];
    const instagram = connectorPresentation[instagramConnectionState ?? "verifying"];
    const [instagramLabel, setInstagramLabel] = useState(instagramReleaseLabel);
    useEffect(() => {
        const refresh = () => setInstagramLabel(instagramReleaseLabel());
        refresh();
        const timer = window.setInterval(refresh, 60_000);
        window.addEventListener("focus", refresh);
        document.addEventListener("visibilitychange", refresh);
        return () => {
            window.clearInterval(timer);
            window.removeEventListener("focus", refresh);
            document.removeEventListener("visibilitychange", refresh);
        };
    }, []);

    return (
        <div aria-label="Status dos canais" className="shrink-0 space-y-1.5 border-t border-[#e2e5e9] panel-border-standard px-4 py-2.5 text-xs font-normal panel-type-xs">
            <button type="button" onClick={onConnect} aria-label="Gerenciar conexão do WhatsApp"
                className={`${connectorRowClass} cursor-pointer rounded focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand`}>
                <span className="flex min-w-0 items-center gap-2">
                    <span className="inline-flex shrink-0 items-center gap-2 text-[var(--panel-text)]">
                        <span className="inline-flex size-4 shrink-0 items-center justify-center"><PanelIcon icon={WhatsApp} iconSize={16} className="text-green-600" /></span>WhatsApp
                    </span>
                    {whatsapp.action && <Badge variant="warning">{whatsapp.action}</Badge>}
                </span>
                <span className={connectorStatusClass}>
                    <span className={`size-1.5 rounded-full ${whatsapp.dot}`} aria-hidden="true" />
                    {whatsapp.label}
                </span>
            </button>
            {instagramEnabled ? <button type="button" onClick={onInstagram} disabled={!instagramInteractive} aria-label="Gerenciar conexão do Instagram"
                className={`${connectorRowClass} enabled:cursor-pointer rounded focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand`}>
                <span className="flex min-w-0 items-center gap-2">
                    <span className="inline-flex shrink-0 items-center gap-2 text-[var(--panel-text)]">
                        <span className="inline-flex size-4 shrink-0 items-center justify-center"><PanelIcon icon={faInstagram} className="text-[15px] text-pink-600" /></span>Instagram
                    </span>
                    {instagram.action && <Badge variant="warning">{instagram.action}</Badge>}
                </span>
                <span className={connectorStatusClass}>
                    <span className={`size-1.5 rounded-full ${instagram.dot}`} aria-hidden="true" />
                    {instagram.label}
                </span>
            </button> : <div className={`${connectorRowClass} panel-text-secondary`}>
                <span className="inline-flex items-center gap-2"><span className="inline-flex size-4 shrink-0 items-center justify-center"><PanelIcon icon={faInstagram} className="text-[15px]" /></span>Instagram</span>
                <span className={connectorStatusClass}><span className="size-1.5 rounded-full bg-gray-400" aria-hidden="true" />{instagramEnabled === null ? instagram.label : instagramLabel}</span>
            </div>}
            <div className={`${connectorRowClass} panel-text-secondary`}>
                <span className="inline-flex items-center gap-2"><span className="inline-flex size-4 shrink-0 items-center justify-center"><PanelIcon icon={faFacebookMessenger} className="text-[15px]" /></span>Messenger</span>
                <span className={connectorStatusClass}><span className="size-1.5 rounded-full bg-gray-400" aria-hidden="true" />Em breve</span>
            </div>
            <TextButton onClick={onBlacklist} className="h-[19px] w-full gap-2 text-left font-normal"
                leftIcon={<span className="inline-flex size-4 items-center justify-center"><PanelIcon icon={BotOff} iconSize={15} /></span>}>
                Automações pausadas
            </TextButton>
        </div>
    );
}

function useInboxCustomerProfile(restaurantId: string, global = false, enabled = true) {
    const [contact, setContact] = useState<WhatsAppInboxContact | null>(null);
    const [requestedOpen, setOpen] = useState(false);
    const open = enabled && requestedOpen;
    useEffect(() => { if (!enabled) setOpen(false); }, [enabled]);

    function showProfile(next: WhatsAppInboxContact) {
        setContact(next);
        setOpen(true);
    }

    const dialog = contact && <CustomerDetailsModal key={contact.chat_id} selected={{ phone: contact.phone, name: contact.name, chatId: contact.chat_id }}
        restaurantId={restaurantId} open={open} onClose={() => setOpen(false)} />;
    return { open, showProfile, dialog: global && dialog ? <PanelModalSlot kind="customer" open={open}>{dialog}</PanelModalSlot> : dialog };
}

function InboxEmpty({ list = false, filtered = false, onConnect, onInstagram, waitingForConnection = false }: {
    list?: boolean; filtered?: boolean; onConnect?: () => void; onInstagram?: () => void; waitingForConnection?: boolean;
}) {
    return (
        <div className="grid h-full min-h-32 place-content-center gap-2.5 px-4 text-center">
            <span className="mx-auto grid size-10 place-items-center text-[#626973]">
                <PanelIcon icon={list && !onConnect ? WhatsApp : MessageCircle} iconSize={24} className={list && !onConnect ? "text-green-600" : ""} aria-hidden="true" />
            </span>
            <p className="text-sm font-medium panel-text-primary">
                {onConnect ? "Conecte seus canais" : list ? (filtered ? "Nenhuma conversa encontrada" : "Nenhuma conversa ainda") : waitingForConnection ? "Suas conversas aparecerão aqui" : "Selecione uma conversa"}
            </p>
            {onConnect && <div className="mx-auto w-full max-w-60 space-y-3">
                <p className="text-xs leading-5 panel-text-secondary">Receba e responda mensagens dos seus clientes por aqui.</p>
                <div className="grid gap-2">
                    <Button type="button" leftIcon={<WhatsAppButtonIcon />} onClick={onConnect}>Conectar WhatsApp</Button>
                    {onInstagram && <Button type="button" variant="secondary" leftIcon={<PanelIcon icon={faInstagram} iconSize={16} />} onClick={onInstagram}>
                        Conectar Instagram
                    </Button>}
                </div>
            </div>}
        </div>
    );
}

function ThreadComposer({ restaurantId, contact, connected, onChange, formId, busy, setBusy, onOptimistic, onSendStatus }: {
    restaurantId: string;
    contact: WhatsAppInboxContact;
    connected: boolean;
    onChange: () => void;
    formId: string;
    busy: boolean;
    setBusy: (busy: boolean) => void;
    onOptimistic: (message: LocalInboxMessage) => void;
    onSendStatus: (requestId: string, status: WhatsAppInboxMessage["send_status"]) => void;
}) {
    const [body, setBody] = useState("");
    const instagram = instagramContact(contact);
    const [attachment, setAttachment] = useState<File | null>(null);
    const [emojiOpen, setEmojiOpen] = useState(false);
    const [error, setError] = useState("");
    const sending = useRef(false);
    const [actionBusy, setActionBusy] = useState(false);
    const sendQueue = useRef(Promise.resolve());
    const queuedCount = useRef(0);
    const fileInput = useRef<HTMLInputElement>(null);
    const textarea = useRef<HTMLTextAreaElement>(null);

    async function submit(action: "send" | "takeover" | "resume") {
        if (!restaurantId || sending.current || !connected || (action === "resume" && contact.blacklisted)) return;
        const payload = { action, chatId: contact.chat_id };
        if (action === "send") {
            const text = body.trim();
            if (!contact.human || (!text && !attachment) || body.length > limit) return;
            const requestId = crypto.randomUUID();
            let requestBody: BodyInit;
            if (attachment) {
                const form = new FormData();
                for (const [key, value] of Object.entries({ ...payload, body: text, requestId })) form.set(key, value);
                form.set("file", attachment);
                requestBody = form;
            } else {
                requestBody = JSON.stringify({ ...payload, body: text, requestId });
            }
            setError("");
            onOptimistic({ id: requestId, request_id: requestId, actor: "human", body: text,
                has_media: Boolean(attachment), media_name: attachment?.name ?? null,
                media_type: attachment?.type ?? null, send_status: "pending", created_at: new Date().toISOString() });
            setBody("");
            setAttachment(null);
            setEmojiOpen(false);
            textarea.current?.focus();
            queuedCount.current++;
            setBusy(true);
            // Keep provider sends in the same order as the operator's submissions.
            sendQueue.current = sendQueue.current.then(async () => {
                try {
                    await crmRequest(ENDPOINT, restaurantId, { method: "POST", body: requestBody });
                    onSendStatus(requestId, "sent");
                } catch {
                    onSendStatus(requestId, "unconfirmed");
                } finally {
                    queuedCount.current--;
                    if (!queuedCount.current) setBusy(false);
                    onChange();
                }
            });
            return;
        }

        if (queuedCount.current) return;
        sending.current = true;
        setActionBusy(true);
        setBusy(true);
        setError("");
        try {
            await crmRequest(ENDPOINT, restaurantId, { method: "POST", body: JSON.stringify(payload) });
        } catch (caught) {
            setError(caught instanceof Error ? caught.message : "Não foi possível concluir a ação.");
        } finally {
            sending.current = false;
            setActionBusy(false);
            setBusy(false);
            onChange();
        }
    }

    function changeText(text: string) {
        setBody(text);
    }

    const limit = instagram ? 1000 : attachment ? 1024 : 4096;
    const disabled = actionBusy || !connected;
    return (
        <div className="shrink-0 bg-[var(--panel-surface)] px-3 py-3 sm:px-6 md:px-8">
            {error && <p role="alert" className="mx-auto mb-2 max-w-3xl text-sm text-red-700">{error}</p>}
            {connected && !contact.human ? (
                <div className="mx-auto max-w-3xl">
                    <Button type="button" variant="secondary" className="w-full !min-h-[58px] max-md:!min-h-[62px] max-[360px]:!min-h-[58px]" leftIcon={<PanelIcon icon={MessageCircle} className="-translate-y-px" />} loading={busy} onClick={() => void submit("takeover")}>
                        O robô está conversando. Clique para assumir
                    </Button>
                </div>
            ) : (
                <form id={formId} onSubmit={event => {
                    event.preventDefault();
                    const submitter = (event.nativeEvent as SubmitEvent).submitter as HTMLButtonElement | null;
                    void submit(submitter?.value === "resume" ? "resume" : "send");
                }} className="mx-auto max-w-3xl space-y-2">
                    {attachment && (
                        <div className="flex items-center gap-2 rounded-lg border border-[#e2e5e9] panel-border-standard px-3 py-2 text-sm">
                            <PanelIcon icon={Paperclip} />
                            <span className="min-w-0 flex-1 truncate">{attachment.name}</span>
                            <button type="button" className="shrink-0 cursor-pointer text-xs font-semibold underline disabled:cursor-not-allowed" disabled={disabled} onClick={() => {
                                setAttachment(null);
                            }}>Remover</button>
                        </div>
                    )}
                    <div className={`relative flex items-end gap-1 rounded-[16px] border panel-control-border border-[var(--panel-border)] bg-[var(--panel-surface)] p-2 max-[360px]:gap-0.5 max-[360px]:p-1.5 ${!connected ? "opacity-50" : ""}`}>
                        {emojiOpen && connected && (
                            <div role="group" aria-label="Emojis" className="absolute bottom-full right-0 z-10 mb-2 grid grid-cols-8 gap-1 rounded-lg border border-[#e2e5e9] bg-white panel-border-standard p-2 shadow-sm">
                                {emojiOptions.map(emoji => (
                                    <button key={emoji} type="button" className="h-8 w-8 cursor-pointer rounded-md hover:bg-gray-100 focus-visible:outline-2 focus-visible:outline-brand"
                                        onClick={() => {
                                            const position = textarea.current?.selectionStart ?? body.length;
                                            const end = textarea.current?.selectionEnd ?? position;
                                            const next = body.slice(0, position) + emoji + body.slice(end);
                                            if (next.length <= limit) changeText(next);
                                            setEmojiOpen(false);
                                            requestAnimationFrame(() => {
                                                textarea.current?.focus();
                                                textarea.current?.setSelectionRange(position + emoji.length, position + emoji.length);
                                            });
                                        }}>{emoji}</button>
                                ))}
                            </div>
                        )}
                        <input type="file" disabled={disabled} className="hidden" ref={fileInput} aria-label="Selecionar anexo" onChange={event => {
                            const file = event.target.files?.[0];
                            event.target.value = "";
                            if (!file) return;
                            if (file.size < 1 || file.size > 8 * 1024 * 1024) {
                                setError("Escolha um arquivo de até 8 MB.");
                                return;
                            }
                            setError("");
                            setAttachment(file);
                        }} />
                        <Textarea ref={textarea} rows={1} placeholder={connected ? "Mensagem" : instagram ? "Instagram desconectado" : "WhatsApp desconectado"} aria-label="Mensagem"
                            className="max-h-40 min-h-10 min-w-0 flex-1 resize-none overflow-y-auto !border-0 !bg-transparent px-2 py-2.5 text-sm panel-type-sm leading-5 !outline-none max-[360px]:px-1"
                            value={body} maxLength={limit} disabled={disabled}
                            onChange={event => changeText(event.target.value)}
                            onKeyDown={event => {
                                if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
                                    event.preventDefault();
                                    if (!event.repeat && body.length <= limit) void submit("send");
                                }
                            }} />
                        {!instagram && <Tooltip text="Retome as automações deste número para usar o robô." disabled={!contact.blacklisted}
                            parentClassName={`!inline-flex shrink-0 ${contact.blacklisted ? "cursor-not-allowed" : ""}`} tooltipClassName="!z-[100]">
                            <TextButton unstyled iconOnly type="button" aria-label="Devolver ao robô" title={contact.blacklisted ? undefined : "Devolver ao robô"}
                                className={`flex h-9 w-9 shrink-0 cursor-pointer items-center justify-center rounded-[8px] text-[var(--panel-muted)] transition-colors enabled:hover:bg-gray-100 enabled:hover:text-[var(--panel-text)] disabled:cursor-not-allowed disabled:opacity-40 ${contact.blacklisted ? "pointer-events-none" : ""}`}
                                disabled={disabled || busy || contact.blacklisted} onClick={() => void submit("resume")}><PanelIcon icon={Bot} iconSize={19} /></TextButton>
                        </Tooltip>}
                        {!instagram && <TextButton unstyled iconOnly type="button" aria-label="Anexar arquivo" title="Anexar arquivo"
                            className="flex h-9 w-9 shrink-0 cursor-pointer items-center justify-center rounded-[8px] text-gray-500 panel-text-secondary transition-colors hover:bg-gray-100 hover:text-gray-900 disabled:cursor-not-allowed disabled:opacity-40"
                            disabled={disabled} onClick={() => fileInput.current?.click()}><PanelIcon icon={Paperclip} iconSize={19} /></TextButton>}
                        <TextButton unstyled iconOnly type="button" aria-label="Emojis" title="Emojis"
                            className="flex h-9 w-9 shrink-0 cursor-pointer items-center justify-center rounded-[8px] text-gray-500 panel-text-secondary transition-colors hover:bg-gray-100 hover:text-gray-900 disabled:cursor-not-allowed disabled:opacity-40"
                            aria-expanded={emojiOpen && connected} disabled={disabled} onClick={() => setEmojiOpen(!emojiOpen)}><PanelIcon icon={Smile} iconSize={19} /></TextButton>
                        <Button type="submit" iconOnly aria-label="Enviar mensagem" title="Enviar mensagem"
                            leftIcon={<PanelIcon icon={Send} />} disabled={disabled || (!body.trim() && !attachment) || body.length > limit} />
                    </div>
                    {body.length > limit && <p className="text-xs text-red-700" role="alert">Reduza a legenda para até {limit} caracteres.</p>}
                </form>
            )}
        </div>
    );
}

async function downloadAttachment(restaurantId: string, message: WhatsAppInboxMessage, instagram: boolean) {
    const { data: { session } } = await supabase.auth.getSession();
    if (!session) throw new Error("Sua sessão expirou. Entre novamente.");
    const params = new URLSearchParams({ restaurantId, media: message.id });
    if (instagram) params.set("channel", "instagram");
    const result = await fetch(`${ENDPOINT}?${params}`, { headers: { Authorization: `Bearer ${session.access_token}` } });
    if (result.status === 410) throw new Error("Anexo expirado.");
    if (!result.ok) throw new Error("O anexo não está disponível.");
    const url = URL.createObjectURL(await result.blob());
    const link = document.createElement("a");
    const filename = result.headers.get("Content-Disposition")?.split("filename*=UTF-8''")[1];
    link.download = filename ? decodeURIComponent(filename) : message.media_name || "anexo";
    link.href = url;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
}

// Like support conversations, media is loaded through an authenticated request and
// displayed using short-lived object URLs. Automatic previews never contact WAHA.
function InboxMessageMedia({ restaurantId, message, preview, instagram = false, onReady }: {
    restaurantId: string;
    message: WhatsAppInboxMessage;
    preview?: boolean;
    instagram?: boolean;
    onReady: () => void;
}) {
    const mime = (message.media_type || "").split(";")[0].trim().toLowerCase();
    const image = /^image\/(jpeg|png|gif|webp|avif|bmp)$/.test(mime);
    const audio = /^audio\/(ogg|mpeg|mp4|wav|x-wav|webm|aac|flac|amr)$/.test(mime);
    const expiresAt = new Date(message.created_at).getTime() + 3 * 24 * 60 * 60 * 1000;
    const [expired, setExpired] = useState(() => expiresAt <= Date.now());
    const [src, setSrc] = useState<string | null>(null);
    const [failed, setFailed] = useState(false);
    const [downloading, setDownloading] = useState(false);
    const [error, setError] = useState("");

    useEffect(() => {
        const remaining = expiresAt - Date.now();
        if (remaining <= 0) { setExpired(true); return; }
        const timer = setTimeout(() => setExpired(true), remaining);
        return () => clearTimeout(timer);
    }, [expiresAt]);

    useEffect(() => {
        if (preview || expired || (!image && !audio)) return;
        const controller = new AbortController();
        let objectUrl: string | undefined;
        setSrc(null);
        setFailed(false);
        void (async () => {
            const { data: { session } } = await supabase.auth.getSession();
            if (!session) throw new Error("Sessão indisponível.");
            const params = new URLSearchParams({ restaurantId, media: message.id, preview: "1" });
            if (instagram) params.set("channel", "instagram");
            const response = await fetch(`${ENDPOINT}?${params}`, {
                headers: { Authorization: `Bearer ${session.access_token}` },
                signal: controller.signal,
                cache: "no-store",
            });
            if (response.status === 410) { if (!controller.signal.aborted) setExpired(true); return; }
            if (!response.ok) throw new Error("Mídia indisponível.");
            const blob = await response.blob();
            if (controller.signal.aborted || Date.now() >= expiresAt) return;
            if (blob.type !== mime) throw new Error("Formato de mídia indisponível.");
            objectUrl = URL.createObjectURL(blob);
            setSrc(objectUrl);
        })().catch(() => { if (!controller.signal.aborted) setFailed(true); });
        return () => {
            controller.abort();
            if (objectUrl) URL.revokeObjectURL(objectUrl);
        };
    }, [restaurantId, message.id, mime, image, audio, preview, instagram, expired, expiresAt]);

    const name = message.media_name || (image ? "Imagem" : audio ? "Áudio" : "Anexo");
    const inline = !preview && !expired && !failed && (image || audio);
    return (
        <div className="mt-1 min-w-0 space-y-1">
            {inline && (src ? image ? (
                <a href={src} target="_blank" rel="noreferrer" className="block w-fit max-w-full" aria-label={`Abrir imagem: ${name}`}>
                    {/* The URL comes from the authenticated inbox media endpoint. */}
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={src} alt={name} onLoad={onReady} onError={() => setFailed(true)}
                        className="max-h-64 max-w-full rounded-lg object-contain" />
                </a>
            ) : (
                <audio controls preload="metadata" src={src} aria-label={name}
                    onLoadedMetadata={onReady} onError={() => setFailed(true)} className="h-12 w-64 max-w-full" />
            ) : (
                <div aria-label="Carregando mídia" className="w-56 max-w-full"><ListLoader lines={1} /></div>
            ))}
            {!inline && <button type="button" disabled={expired || downloading || preview} onClick={() => {
                setError("");
                setDownloading(true);
                void downloadAttachment(restaurantId, message, instagram)
                    .catch(caught => setError(caught.message)).finally(() => setDownloading(false));
            }} className="flex max-w-full cursor-pointer items-center gap-1.5 text-xs font-medium underline underline-offset-2 disabled:cursor-not-allowed">
                <PanelIcon icon={Paperclip} iconSize={14} />
                <span className="min-w-0 truncate">{expired ? "Anexo expirado" : downloading ? "Baixando…" : name}</span>
            </button>}
            {error && <p role="alert" className="text-xs text-red-700">{error}</p>}
        </div>
    );
}

type ConversationSelection = { chatId: string } | { orderId: string } | { phone: string };

function ArchiveButton({ contact, onArchive, disabled }: {
    contact: WhatsAppInboxContact;
    onArchive: (contact: WhatsAppInboxContact) => void;
    disabled?: boolean;
}) {
    return <TextButton iconOnly title="Arquivar conversa" aria-label={`Arquivar conversa de ${contactName(contact)}`}
        leftIcon={<PanelIcon icon={Archive} iconSize={16} />} disabled={disabled}
        onClick={event => { event.stopPropagation(); onArchive(contact); }} />;
}

function InboxThread({ restaurantId, selection, listContact, listConnected, onArchive, archiving, revision, onChange, onBack, onOpenProfile, reconnectWarning, modal, preview, active = true }: {
    restaurantId: string;
    selection: ConversationSelection;
    listContact?: WhatsAppInboxContact;
    listConnected?: boolean;
    onArchive?: (contact: WhatsAppInboxContact) => void;
    archiving?: boolean;
    revision: number;
    onChange: () => void;
    onBack?: () => void;
    reconnectWarning?: { onConnect: () => void; instagram: boolean };
    onOpenProfile?: (contact: WhatsAppInboxContact) => void;
    modal?: boolean;
    preview?: ThreadResult;
    active?: boolean;
}) {
    const formId = useId();
    const [composerBusy, setComposerBusy] = useState(false);
    const [blockOpen, setBlockOpen] = useState(false);
    const [blockBusy, setBlockBusy] = useState(false);
    const [blockError, setBlockError] = useState("");
    const plus = useRestaurantPlus(restaurantId);
    const cache = usePanelModalCache(preview ? null : restaurantId);
    const selectionKey = JSON.stringify(selection);
    type CachedThread = { result: ThreadResult; older: WhatsAppInboxMessage[]; olderRemaining: boolean | null };
    const cutoff = () => Date.now() - 60 * 86400000;
    const readCached = () => {
        const value = plus === true && !preview ? cache?.read<CachedThread>("thread", selectionKey) : null;
        if (!value) return null;
        const keep = (message: WhatsAppInboxMessage) => Date.parse(message.created_at) > cutoff();
        return { ...value, result: { ...value.result, messages: orderedInboxMessages(value.result.messages.filter(keep)) }, older: orderedInboxMessages(value.older.filter(keep)) };
    };
    const cached = readCached();
    const [result, setResult] = useState<ThreadResult | null>(preview ?? cached?.result ?? null);
    const resultRef = useRef(result);
    resultRef.current = result;
    const [older, setOlder] = useState<WhatsAppInboxMessage[]>(cached?.older ?? []);
    const [verified, setVerified] = useState(Boolean(preview));
    const [localMessages, setLocalMessages] = useState<LocalInboxMessage[]>([]);
    const [olderRemaining, setOlderRemaining] = useState<boolean | null>(cached?.olderRemaining ?? null);
    const [loadingOlder, setLoadingOlder] = useState(false);
    const [error, setError] = useState("");
    const scroller = useRef<HTMLDivElement>(null);
    const prependHeight = useRef<number | null>(null);
    const followBottom = useRef(true);
    const readThrough = useRef<string | null>(null);
    const chatId = "chatId" in selection ? selection.chatId : "phone" in selection && verified ? result?.conversation?.chat_id ?? "" : "";
    const orderId = "orderId" in selection ? selection.orderId : "";
    const phone = "phone" in selection ? selection.phone : "";

    const path = useCallback((before?: string) => {
        const params = new URLSearchParams(chatId ? { chatId } : orderId ? { orderId } : { phone });
        if (before) params.set("before", before);
        return `${ENDPOINT}?${params}`;
    }, [chatId, orderId, phone]);

    useLayoutEffect(() => {
        if (preview || !active) return;
        const cached = readCached();
        setResult(cached?.result ?? null);
        setOlder(cached?.older ?? []);
        setOlderRemaining(cached?.olderRemaining ?? null);
        setVerified(false);
    }, [active, cache, selectionKey, plus, preview]);

    useEffect(() => {
        if (preview || !active) return;
        if (plus === false) { setResult(null); setOlder([]); setVerified(false); cache?.clear("thread"); return; }
        const controller = new AbortController();
        void crmRequest(path(), restaurantId, { signal: controller.signal })
            .then((value: ThreadResult) => {
                if (!controller.signal.aborted) {
                    setError("");
                    if (resultRef.current?.conversation?.chat_id && resultRef.current.conversation.chat_id !== value.conversation?.chat_id) {
                        setOlder([]);
                        setOlderRemaining(null);
                        setLocalMessages([]);
                    }
                    setVerified(true);
                    const persisted = new Map(value.messages.filter(message => message.request_id).map(message => [message.request_id, message.id]));
                    setLocalMessages(current => {
                        let lastConfirmed = "0";
                        return current.flatMap(message => {
                            const savedId = persisted.get(message.request_id);
                            if (savedId) {
                                if (BigInt(savedId) > BigInt(lastConfirmed)) lastConfirmed = savedId;
                                return [];
                            }
                            return [BigInt(lastConfirmed) > BigInt(message.afterId ?? "0") ? { ...message, afterId: lastConfirmed } : message];
                        });
                    });
                    setResult(current => {
                        const messages = orderedInboxMessages(value.messages);
                        if (!current?.messages.length || current.conversation?.chat_id !== value.conversation?.chat_id) return { ...value, messages };
                        const first = messages[0];
                        const upcoming = first ? current.messages.filter(message => BigInt(message.id) < BigInt(first.id) && Date.parse(message.created_at) > Date.now() - 60 * 86400000) : current.messages;
                        return { ...value, messages: orderedInboxMessages([...upcoming, ...messages]), hasOlder: upcoming.length ? current.hasOlder : value.hasOlder };
                    });
                }
            })
            .catch(caught => { if (!controller.signal.aborted) { setVerified(false); setResult(null); setOlder([]); cache?.clear("thread"); setError(caught.message); } });
        return () => controller.abort();
    }, [path, restaurantId, revision, preview, active, plus, cache]);

    useEffect(() => {
        if (!active || !verified || preview || plus !== true || !result?.conversation || !cache) return;
        const value = { result, older: older.filter(message => Date.parse(message.created_at) > Date.now() - 60 * 86400000), olderRemaining };
        cache.write("thread", selectionKey, value);
        cache.write("thread", JSON.stringify({ chatId: result.conversation.chat_id }), value);
    }, [active, verified, preview, plus, result, older, olderRemaining, cache, selectionKey]);
    useEffect(() => { if (!active) setVerified(false); }, [active]);

    const pendingContact = !verified && !error && listContact?.chat_id === chatId ? listContact : null;
    const contact = plus === false && !preview ? null : pendingContact ?? result?.conversation;
    const connected = result?.connected ?? listConnected;
    async function toggleBlacklist() {
        if (!contact || blockBusy || preview || !verified || !active) return;
        setBlockBusy(true);
        setBlockError("");
        try {
            await crmRequest(ENDPOINT, restaurantId, { method: "POST", body: JSON.stringify({ action: contact.blacklisted ? "remove_blacklist" : "add_blacklist", chatId: contact.chat_id }) });
            setBlockOpen(false);
            onChange();
        } catch (caught) {
            setBlockError(caught instanceof Error ? caught.message : "Não foi possível concluir a ação.");
        } finally { setBlockBusy(false); }
    }
    const newest = result?.messages.at(-1)?.id;
    useEffect(() => {
        if (preview || !active || !verified || !newest || !contact?.unread || readThrough.current === newest || document.visibilityState !== "visible") return;
        readThrough.current = newest;
        void crmRequest(ENDPOINT, restaurantId, {
            method: "POST",
            body: JSON.stringify({ action: "read", chatId: contact.chat_id, through: newest }),
        }).then(onChange).catch(() => { readThrough.current = null; });
    }, [newest, contact?.chat_id, contact?.unread, restaurantId, revision, onChange, preview, active, verified]);

    const thread = result?.messages;
    useLayoutEffect(() => {
        const el = scroller.current;
        if (!el) return;
        if (prependHeight.current !== null) {
            el.scrollTop += el.scrollHeight - prependHeight.current;
            prependHeight.current = null;
        } else if (followBottom.current) {
            el.scrollTop = el.scrollHeight;
        }
    }, [thread, older, localMessages]);

    const first = older[0]?.id || thread?.[0]?.id;
    const hasOlder = olderRemaining ?? result?.hasOlder;
    const stored: LocalInboxMessage[] = orderedInboxMessages([...older, ...(thread || [])]);
    const persistedIds = new Set(stored.map(message => message.request_id).filter(Boolean));
    // Use database sequence order for saved messages and stable anchors for local messages.
    // Browser and server timestamps can differ, and must not reorder queued sends.
    const history: LocalInboxMessage[] = [...stored, ...localMessages.filter(message => !persistedIds.has(message.request_id))]
        .filter(message => new Date(message.created_at).getTime() > Date.now() - 60 * 24 * 60 * 60 * 1000)
        .sort((a, b) => {
            const aLocal = a.id === a.request_id;
            const bLocal = b.id === b.request_id;
            const aOrder = BigInt(aLocal ? a.afterId ?? "0" : a.id);
            const bOrder = BigInt(bLocal ? b.afterId ?? "0" : b.id);
            return aOrder < bOrder ? -1 : aOrder > bOrder ? 1 : Number(aLocal) - Number(bLocal);
        });
    const dateLabel = (timestamp: string) => {
        const date = new Date(timestamp);
        return date.toDateString() === new Date().toDateString() ? "Hoje" : formatDay.format(date);
    };

    async function loadOlder() {
        if (preview || !active || !verified || !first || loadingOlder) return;
        setLoadingOlder(true);
        try {
            const previous: ThreadResult = await crmRequest(path(first), restaurantId);
            prependHeight.current = scroller.current?.scrollHeight ?? null;
            setOlder(messages => orderedInboxMessages([...previous.messages, ...messages]));
            setOlderRemaining(previous.hasOlder);
            setError("");
        } catch (caught) {
            setError(caught instanceof Error ? caught.message : "Não foi possível carregar o histórico.");
        } finally {
            setLoadingOlder(false);
        }
    }

    if (!contact) return (
        <div className="flex h-full flex-col px-4 py-4">
            {onBack && (modal
                ? <Button variant="secondary" iconOnly aria-label="Voltar ao perfil" className="self-start" leftIcon={<PanelIcon icon={ArrowLeft} />} onClick={onBack} />
                : <Button variant="secondary" onClick={onBack} className="self-start lg:hidden" leftIcon={<PanelIcon icon={ArrowLeft} />}>Conversas</Button>)}
            {!result && !error ? <div className="mt-5"><ListLoader lines={3} /></div> : (
                <p className="my-auto text-center text-sm text-gray-600 panel-text-secondary" role={error ? "alert" : undefined}>{error || "Conversa não encontrada."}</p>
            )}
        </div>
    );

    return (
        <section aria-label="Histórico da conversa" className="flex h-full min-w-0 flex-col">
            <header className={`flex shrink-0 items-center gap-2 border-b sm:gap-2.5 border-[#e2e5e9] bg-white panel-border-standard px-3 sm:px-4 max-[360px]:gap-1 max-[360px]:px-2 ${modal ? "h-[68px] !pr-14" : "h-[72px]"}`}>
                {onBack && <Button variant="secondary" iconOnly aria-label={modal ? "Voltar ao perfil" : "Voltar às conversas"} className={modal ? "shrink-0" : "lg:hidden"}
                    leftIcon={<PanelIcon icon={ArrowLeft} />} onClick={onBack} />}
                <span className="hidden shrink-0 sm:inline-flex"><InitialsAvatar name={contactName(contact)} colorKey={contact.phone || contact.chat_id} /></span>
                <div className="min-w-0 flex-1">
                    <h2 className="truncate !pr-0 !text-sm !leading-5 font-semibold text-gray-900 panel-text-primary sm:!text-base">
                        {onOpenProfile && !preview && !instagramContact(contact) ? <button type="button" className="block max-w-full cursor-pointer truncate text-left hover:brightness-75 focus-visible:outline-2 focus-visible:outline-brand" onClick={() => onOpenProfile(contact)}>{contactName(contact)}</button> : contactName(contact)}
                    </h2>
                    <p className="flex min-w-0 items-center gap-1.5 text-xs text-gray-600 panel-text-secondary"><PanelIcon icon={instagramContact(contact) ? faInstagram : WhatsApp} iconSize={14} className={instagramContact(contact) ? "shrink-0 text-pink-600" : "shrink-0 text-green-600"} /><span className="truncate">{instagramContact(contact) ? "Instagram" : contact.phone ? formatPhone(contact.phone) : "WhatsApp"}</span></p>
                </div>
                {!instagramContact(contact) && <div className={`hidden shrink-0 items-center md:flex ${contact.human && !contact.blacklisted && connected ? "" : "invisible"}`}>
                    <TextButton type="submit" form={formId} name="action" value="resume" className="text-xs font-medium leading-4"
                        disabled={!verified || composerBusy || !contact.human || contact.blacklisted || !connected}
                        leftIcon={<PanelIcon icon={Bot} iconSize={14} />}>
                        <span className="relative top-px">Devolver ao robô</span>
                    </TextButton>
                </div>}
                <span className="inline-grid shrink-0 self-center" aria-live="polite">
                    {!instagramContact(contact) && <Badge variant="danger" icon={BotOff} aria-hidden={!contact.blacklisted} className={statusBadgeClass}>Sem robô</Badge>}
                    <Badge variant="success" icon={MessageCircle} aria-hidden={contact.blacklisted || !contact.human} className={statusBadgeClass}>Humano</Badge>
                    <Badge variant="neutral" icon={Bot} aria-hidden={contact.blacklisted || contact.human} className={statusBadgeClass}>Robô</Badge>
                </span>
                <div className={onArchive ? "flex shrink-0 items-center [&_button]:!size-9 pointer-fine:[&_button]:!size-7 [&_button:focus-visible]:!-outline-offset-2" : "contents"}>
                    {!instagramContact(contact) && <TextButton type="button" iconOnly aria-label={contact.blacklisted ? "Retomar automações deste número" : "Pausar automações deste número"}
                        title={contact.blacklisted ? "Retomar automações deste número" : "Pausar automações deste número"}
                        className={contact.blacklisted ? "!text-red-600 hover:!text-red-700" : ""}
                        leftIcon={<PanelIcon icon={BotOff} iconSize={16} />} disabled={Boolean(preview) || !verified || blockBusy}
                        onClick={() => { setBlockError(""); setBlockOpen(true); }} />}
                    {onArchive && <ArchiveButton contact={contact} onArchive={onArchive} disabled={!verified || composerBusy || archiving} />}
                    {onOpenProfile && !instagramContact(contact) && <CustomerProfileButton name={contactName(contact)} showTooltip={false} onClick={() => onOpenProfile(contact)} />}
                </div>
            </header>
            {!modal && reconnectWarning && <div className="shrink-0 px-3 pt-3 lg:hidden"><DisconnectedBanner {...reconnectWarning} /></div>}
            {error && <p role="alert" className="px-4 py-2 text-sm text-red-700">{error}</p>}
            <div ref={scroller} onScroll={() => {
                const el = scroller.current;
                if (el) followBottom.current = el.scrollHeight - el.scrollTop - el.clientHeight < 64;
            }} className="min-h-0 flex-1 space-y-3 overflow-y-auto bg-[var(--panel-surface)] px-4 py-5 md:px-8">
                {hasOlder && <div className="pb-2 text-center">
                    <Button variant="secondary" loading={loadingOlder} onClick={() => void loadOlder()}>Carregar mensagens anteriores</Button>
                </div>}
                {!result ? <ListLoader lines={3} /> : history.length === 0 && <p className="grid h-full min-h-24 place-items-center text-center text-sm text-gray-600 panel-text-secondary">Nenhuma mensagem registrada nesta conversa.</p>}
                {history.map((message, index) => {
                    const incoming = message.actor === "customer";
                    const unconfirmed = !incoming && message.send_status === "unconfirmed";
                    const local = message.id === message.request_id;
                    const day = dateLabel(message.created_at);
                    const previous = history[index - 1];
                    return (
                        <div key={message.request_id || message.id}>
                            {(!previous || day !== dateLabel(previous.created_at)) && <div className="my-3 flex justify-center"><Badge variant="neutral">{day}</Badge></div>}
                            <div className={`flex ${incoming ? "justify-start" : "justify-end"}`}>
                                <div className={`max-w-[85%] rounded-[18px] px-4 py-2.5 md:max-w-[75%] ${incoming
                                    ? "bg-[var(--panel-background)]"
                                    : unconfirmed ? "bg-[var(--panel-surface)] ring-1 ring-inset ring-[var(--panel-border)]" : "bg-[#e9e9e9]"}`}>
                                    {message.body && <p className="whitespace-pre-wrap break-words text-sm text-gray-900 panel-text-primary">{message.body}</p>}
                                    {message.has_media && (local || message.send_status === "pending"
                                        ? <span className="mt-1 flex min-w-0 items-center gap-1.5 text-xs font-medium"><PanelIcon icon={Paperclip} iconSize={14} /><span className="truncate">{message.media_name || "Anexo"}</span></span>
                                        : <InboxMessageMedia restaurantId={restaurantId} message={{ ...message, send_status: message.send_status }} preview={Boolean(preview)} instagram={instagramContact(contact)}
                                            onReady={() => { if (followBottom.current && scroller.current) scroller.current.scrollTop = scroller.current.scrollHeight; }} />)}
                                    <div className="mt-1 flex flex-wrap items-center justify-end gap-1 text-[11px] leading-4 text-gray-600 panel-text-secondary">
                                        {unconfirmed && <Badge variant="danger" mode="pill" uppercase={false} title={instagramContact(contact) ? "O envio não foi confirmado pelo Instagram" : "O envio não foi confirmado pelo WhatsApp"}><span className="relative top-px">Envio não confirmado</span></Badge>}
                                        {!incoming && <span className={`relative inline-flex shrink-0 items-center gap-1 ${unconfirmed ? "" : "pl-2"}`}>
                                            {message.send_status === "pending" && <span className="absolute -left-2 inline-flex items-center"><PanelIcon icon={Clock} iconSize={12} title="Enviando mensagem" /></span>}
                                            <PanelIcon icon={message.actor === "human" ? UserRound : Bot} iconSize={12} className="shrink-0" />
                                            <span>{message.actor === "human" ? "Atendente" : "Robô"} ·</span>
                                        </span>}
                                        <time className="tabular-nums" dateTime={message.created_at}>{formatTime.format(new Date(message.created_at))}</time>
                                    </div>
                                </div>
                            </div>
                        </div>
                    );
                })}
            </div>
            {result && <ThreadComposer key={contact.chat_id} restaurantId={restaurantId}
                contact={contact} connected={result.connected && verified} onChange={onChange} formId={formId} busy={composerBusy} setBusy={setComposerBusy}
                onOptimistic={message => { followBottom.current = true; setLocalMessages(current => [...current, { ...message, afterId: newest ?? null }]); }}
                onSendStatus={(requestId, status) => setLocalMessages(current => current.map(message =>
                    message.request_id === requestId ? { ...message, send_status: status } : message))} />}
            <ConfirmModal open={blockOpen} onClose={() => { if (!blockBusy) setBlockOpen(false); }}
                title={contact.blacklisted ? "Retomar automações?" : "Pausar automações?"} inlineActions
                icon={BotOff} variant={contact.blacklisted ? "neutral" : "danger"}
                confirmLabel={contact.blacklisted ? "Retomar" : "Pausar"} isLoading={blockBusy}
                description={contact.blacklisted ? "O iMenu poderá voltar a enviar respostas do robô, avisos automáticos de pedidos e campanhas para este número." : "Este número deixará de receber respostas do robô, avisos de pedidos e campanhas. O contato não será bloqueado no WhatsApp e vocês poderão conversar normalmente."}
                content={blockError ? <p role="alert" className="text-sm text-red-700">{blockError}</p> : undefined}
                onConfirm={() => void toggleBlacklist()} />
        </section>
    );
}

export function ConversationModal({ restaurantId, selection, open, onClose, allowProfile = false }: {
    restaurantId: string; selection: ConversationSelection; open: boolean; onClose: () => void; allowProfile?: boolean;
}) {
    const { revision, refresh } = useInboxRefresh(open ? restaurantId : "");
    const profile = useInboxCustomerProfile(restaurantId, false, open);
    return (
        <>
            <HybridModal open={open} onClose={() => { if (!profile.open) onClose(); }} height={0.85} handle={false} dragRegionHeight={12} xPadding={false}
                className="max-md:[&>[data-ui=modal-close]]:!top-3.5" contentClassName="h-full !p-0 overflow-hidden">
                <div className="h-full min-h-0">
                    <InboxThread key={JSON.stringify(selection)} restaurantId={restaurantId} selection={selection} revision={revision}
                        onChange={refresh} onOpenProfile={allowProfile ? profile.showProfile : undefined} active={open && !profile.open} modal />
                </div>
            </HybridModal>
            {profile.dialog}
        </>
    );
}

export function OrderWhatsAppConversationModal({ restaurantId, orderId, open, onClose }: {
    restaurantId: string; orderId: string; open: boolean; onClose: () => void;
}) {
    return <ConversationModal restaurantId={restaurantId} selection={{ orderId }} open={open} onClose={onClose} allowProfile />;
}

export function CustomerWhatsAppConversation({ restaurantId, selection, onBack }: {
    restaurantId: string; selection: { chatId: string } | { phone: string }; onBack: () => void;
}) {
    const { revision, refresh } = useInboxRefresh(restaurantId);
    return <InboxThread key={JSON.stringify(selection)} restaurantId={restaurantId} selection={selection}
        revision={revision} onChange={refresh} onBack={onBack} modal />;
}

export default function WhatsAppInbox({ restaurantId, preview = false }: { restaurantId: string; preview?: boolean }) {
    const [sample] = useState(() => preview ? createInboxPreview() : null);
    const cache = usePanelModalCache(preview ? null : restaurantId);
    const cachedChannels = cache?.read<InboxChannelStatus>("inbox-channels", "status");
    const [list, setList] = useState<ListResult | null>(sample?.list ?? null);
    const [connectionState, setConnectionState] = useState<WhatsAppInboxConnectionState | null>(sample ? "connected" : null);
    const [instagramEnabled, setInstagramEnabled] = useState<boolean | null>(sample ? false : null);
    const [instagramConnectionState, setInstagramConnectionState] = useState<WhatsAppInboxConnectionState | null>(null);
    const instagramConnected = instagramConnectionState === "connected";
    const [instagramUsername, setInstagramUsername] = useState<string | null>(null);
    const { revision, refresh } = useInboxRefresh(preview ? "" : restaurantId, Boolean(instagramEnabled));
    const [connectionOpen, setConnectionOpen] = useState(false);
    const [instagramOpen, setInstagramOpen] = useState(false);
    const [instagramBusy, setInstagramBusy] = useState(false);
    const [instagramError, setInstagramError] = useState("");
    const [blacklistOpen, setBlacklistOpen] = useState(false);
    const openConnection = () => { if (!preview) setConnectionOpen(true); };
    const openInstagram = () => { if (!preview && instagramEnabled) { setInstagramError(""); setInstagramOpen(true); } };
    const [search, setSearch] = useState("");
    const [term, setTerm] = useState("");
    const [unread, setUnread] = useState(false);
    const [selected, setSelected] = useState<WhatsAppInboxContact | null>(sample?.thread.conversation ?? null);
    const profile = useInboxCustomerProfile(restaurantId, true);
    const [error, setError] = useState("");
    const [page, setPage] = useState(0);
    const [loading, setLoading] = useState(false);
    const [loadingMore, setLoadingMore] = useState(false);
    const filter = useRef("");
    const listScroller = useRef<HTMLDivElement>(null);
    const loaded = useRef<{ filterKey: string; revision: number; page: number; result: ListResult } | null>(null);
    const toasts = useToastManager();
    const rowId = useId();
    const [archiving, setArchiving] = useState<string[]>([]);
    const archiveBusy = archiving.length > 0;
    const [archivePrompt, setArchivePrompt] = useState<"open" | "dismissed" | null>(null);
    const streak = useRef({ count: 0 });
    const resetStreak = () => { streak.current = { count: 0 }; };

    useEffect(() => {
        if (archiveBusy || archivePrompt || streak.current.count < 3 || !list) return;
        streak.current.count = 0;
        if (list.hasMore || list.conversations.length || term || unread) setArchivePrompt("open");
    }, [archiveBusy, archivePrompt, list, term, unread]);

    async function archive(contact?: WhatsAppInboxContact) {
        if (preview || !list) return;
        const series = streak.current;
        const key = contact?.chat_id ?? "all";
        if (!contact) setArchivePrompt("dismissed");
        setArchiving(current => [...current, key]);
        const body = contact ? { action: "archive", chatId: key, through: contact.last_message_id } : { action: "archive_all" };
        try {
            // Keep the row mounted through its exit even when the request is fast.
            await Promise.all([
                crmRequest(ENDPOINT, restaurantId, { method: "POST", body: JSON.stringify(body) }),
                new Promise(resolve => setTimeout(resolve, window.matchMedia("(prefers-reduced-motion: reduce)").matches ? 0 : 220)),
            ]);
            setList(current => current && {
                ...current,
                conversations: contact ? current.conversations.filter(item => item.chat_id !== key) : [],
                hasMore: Boolean(contact && current.hasMore),
            });
            setSelected(current => !contact || current?.chat_id === key ? null : current);
            if (contact) series.count++;
            else setPage(0);
        } catch (caught) {
            resetStreak();
            toasts?.show({ type: "error", message: caught instanceof Error ? caught.message : "Não foi possível arquivar." });
        } finally {
            setArchiving(current => current.filter(id => id !== key));
            refresh();
        }
    }

    const loadMore = useCallback(() => setPage(current => current === loaded.current?.page ? current + 1 : current), []);

    useEffect(() => {
        if (preview || !instagramEnabled) return;
        const url = new URL(window.location.href);
        if (!url.searchParams.has("instagram")) return;
        if (url.searchParams.get("instagram") === "error") {
            setInstagramError(url.searchParams.get("message") || "Não foi possível conectar o Instagram.");
            setInstagramOpen(true);
        }
        url.searchParams.delete("instagram");
        url.searchParams.delete("message");
        window.history.replaceState(window.history.state, "", url);
    }, [preview, instagramEnabled]);

    async function manageInstagram() {
        if (instagramBusy || !instagramEnabled) return;
        setInstagramBusy(true);
        setInstagramError("");
        try {
            const result = await crmRequest("/api/instagram/connection", restaurantId, {
                method: "POST", body: JSON.stringify({ action: instagramConnected ? "disconnect" : "connect" }),
            });
            if (result.url) { window.location.assign(result.url); return; }
            setInstagramConnectionState("not_connected");
            if (connectionState) cache?.write("inbox-channels", "status", { connectionState, instagramEnabled, instagramConnectionState: "not_connected" } satisfies InboxChannelStatus);
            setInstagramUsername(null);
            setInstagramOpen(false);
            refresh();
        } catch (caught) {
            setInstagramError(caught instanceof Error ? caught.message : "Não foi possível atualizar a conexão.");
        } finally { setInstagramBusy(false); }
    }

    useEffect(() => {
        if (preview) return;
        const timer = setTimeout(() => { setTerm(search); setPage(0); }, 250);
        return () => clearTimeout(timer);
    }, [search, preview]);

    useEffect(() => {
        // Reconcile the whole loaded prefix after optimistic removals change page offsets.
        if (preview || archiveBusy) return;
        const controller = new AbortController();
        const filterKey = JSON.stringify([restaurantId, term, unread]);
        const sameFilter = filter.current === filterKey;
        if (!sameFilter) {
            setList(null);
            setError("");
            filter.current = filterKey;
            loaded.current = null;
            if (listScroller.current) listScroller.current.scrollTop = 0;
        }
        const previous = loaded.current;
        const append = previous?.filterKey === filterKey && previous.revision === revision && previous.page + 1 === page;
        setLoading(true);
        setLoadingMore(Boolean(previous && previous.page < page));
        // New pages request 30 rows; refreshes reconcile the loaded prefix in one query.
        const params = new URLSearchParams({ search: term, unread: unread ? "1" : "0",
            offset: String(append ? page * CONVERSATIONS_PER_PAGE : 0),
            limit: String(append ? CONVERSATIONS_PER_PAGE : (page + 1) * CONVERSATIONS_PER_PAGE) });
        void crmRequest(`${ENDPOINT}?${params}`, restaurantId, { signal: controller.signal })
            .then((next: ListResult) => {
                if (controller.signal.aborted) return;
                const conversations = [...(append ? previous.result.conversations : []), ...next.conversations];
                const result: ListResult = {
                    ...next,
                    conversations: [...new Map(conversations.map(contact => [contact.chat_id, contact])).values()],
                };
                loaded.current = { filterKey, revision, page, result };
                setError("");
                const channels: InboxChannelStatus = {
                    connectionState: result.connectionState,
                    instagramEnabled: Boolean(result.instagramEnabled),
                    instagramConnectionState: result.instagramConnectionState ?? (result.instagramConnected ? "connected" : "not_connected"),
                };
                setConnectionState(channels.connectionState);
                setInstagramEnabled(channels.instagramEnabled);
                setInstagramConnectionState(channels.instagramConnectionState);
                cache?.write("inbox-channels", "status", channels);
                setInstagramUsername(result.instagramUsername || null);
                setList(result);
            })
            .catch(caught => { if (!controller.signal.aborted) setError(caught.message); })
            .finally(() => {
                if (!controller.signal.aborted) {
                    setLoading(false);
                    setLoadingMore(false);
                }
            });
        return () => controller.abort();
    }, [restaurantId, term, unread, revision, page, preview, cache, archiveBusy]);

    const reconnectWarning = connectionState === "disconnected" ? { instagram: false, onConnect: openConnection }
        : instagramEnabled && instagramConnectionState === "disconnected" ? { instagram: true, onConnect: openInstagram } : undefined;
    const showSetup = !error && connectionState === "not_connected" && (!instagramEnabled || instagramConnectionState === "not_connected") && list?.conversations.length === 0 && !term && !unread && page === 0;

    return (
        <section aria-label={instagramEnabled ? "Conversas" : "Conversas do WhatsApp"} className="h-full min-h-0" onClick={resetStreak}>
            <div className="h-full min-h-0 overflow-hidden bg-white lg:grid lg:grid-cols-[minmax(0,22rem)_minmax(0,1fr)]">
                <aside aria-label="Lista de conversas" className={`h-full min-h-0 flex-col border-[#e2e5e9] panel-border-standard lg:flex lg:border-r ${selected && !preview ? "hidden" : "flex"}`}>
                    <div className="flex h-[72px] shrink-0 items-center gap-2 border-b border-[#e2e5e9] bg-white panel-border-standard px-3">
                        <div className="min-w-0 flex-1">
                            <Input value={search} onChange={event => { resetStreak(); setSearch(event.target.value); }} aria-label="Buscar conversa por nome ou telefone"
                                placeholder="Buscar conversa" icon={<PanelIcon icon={Search} />} />
                        </div>
                        <Button
                            type="button"
                            size="field"
                            variant="secondary"
                            title="Não lidas"
                            aria-label="Não lidas"
                            aria-pressed={unread}
                            className={`group/unread size-11 shrink-0 !px-0 !py-0 ${unread ? "!border-[#d93d00] !bg-[#d93d00] !text-white hover:!bg-[#c43700]" : ""}`}
                            leftIcon={
                                <span className="relative inline-flex" aria-hidden="true">
                                    <PanelIcon icon={Mail} iconSize={18} />
                                    <span className={`absolute -right-0.5 -top-0.5 size-1.5 rounded-full bg-current ring-2 transition-shadow duration-150 ${unread ? "ring-[#d93d00] group-hover/unread:ring-[#c43700]" : "ring-[var(--im-menu-surface,#fff)] group-hover/unread:ring-[var(--im-menu-soft,#f1f3f5)]"}`} />
                                </span>
                            }
                            onClick={() => { setUnread(value => !value); setPage(0); }}
                        />
                    </div>
                    <div ref={listScroller} className="min-h-0 flex-1 overflow-y-auto overscroll-y-contain [scrollbar-gutter:stable] [overflow-anchor:none]">
                        {error && !list && <p className="p-4 text-sm text-red-700" role="alert">{error}</p>}
                        {!error && !list && <div className="p-4"><ListLoader lines={4} /></div>}
                        {list && !list.conversations.length && <InboxEmpty list filtered={Boolean(term || unread)} onConnect={showSetup ? openConnection : undefined} onInstagram={showSetup && instagramEnabled ? openInstagram : undefined} />}
                        {list?.conversations.map(contact => (
                            <CollapsibleContent key={contact.chat_id} id={`${rowId}-${contact.chat_id}`}
                                expanded={!archiving.includes("all") && !archiving.includes(contact.chat_id)}>
                            <div className={`group/row relative flex min-w-0 items-center [&_button:focus-visible]:!-outline-offset-4 border-b border-[#e2e5e9] panel-border-standard ${selected?.chat_id === contact.chat_id
                                    ? "bg-[#fff1ea] before:absolute before:inset-y-0 before:left-0 before:w-0.5 before:bg-[#d93d00]"
                                    : "hover:bg-[#f7f8fa]"}`}>
                                <button type="button" aria-current={selected?.chat_id === contact.chat_id ? "true" : undefined}
                                    aria-label={`${contactName(contact)}${contact.unread ? ", conversa não lida" : ""}${contact.awaiting_handoff ? ", aguardando atendimento" : ""}`}
                                    className="flex min-h-[76px] min-w-0 flex-1 cursor-pointer items-center gap-3 py-3 pl-3 pr-3.5 text-left focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand"
                                    onClick={event => { event.stopPropagation(); setSelected(contact); }}>
                                    <span className="relative shrink-0">
                                        <InitialsAvatar name={contactName(contact)} colorKey={contact.phone || contact.chat_id} size="lg" />
                                        <span className={`absolute -bottom-0.5 -right-0.5 grid size-[18px] place-items-center rounded-full bg-white ${instagramContact(contact) ? "text-pink-600" : "text-green-600"}`}><PanelIcon icon={instagramContact(contact) ? faInstagram : WhatsApp} iconSize={15} /></span>
                                    </span>
                                    <span className="min-w-0 flex-1 self-center space-y-1">
                                        <span className="flex min-w-0 items-center justify-between gap-2">
                                            <span className="flex min-w-0 items-center gap-1.5">
                                                <span className="min-w-0 truncate text-sm leading-5 font-medium panel-text-primary">{contactName(contact)}</span>
                                                {contact.awaiting_handoff && <Badge variant="warning" className="whitespace-nowrap">Aguardando atendimento</Badge>}
                                            </span>
                                            <time dateTime={contact.last_at} className="shrink-0 whitespace-nowrap text-[11px] leading-4 tabular-nums panel-text-secondary">
                                                {new Date(contact.last_at).toDateString() === new Date().toDateString()
                                                    ? formatTime.format(new Date(contact.last_at)) : formatDate.format(new Date(contact.last_at))}
                                            </time>
                                        </span>
                                        <span className={`flex min-w-0 items-center gap-1.5 ${preview ? "pr-9" : instagramContact(contact) ? "pr-7 pointer-fine:pr-[22px]" : "pr-16 pointer-fine:pr-12"}`}>
                                            {contact.has_media && !contact.last_message && <PanelIcon icon={Paperclip} iconSize={13} className="shrink-0 panel-text-secondary" />}
                                            <span className="min-w-0 flex-1 truncate text-xs leading-4 panel-text-secondary">{previewText(contact)}</span>
                                            {contact.unread && <span className="ml-auto size-2 shrink-0 rounded-full bg-brand" aria-hidden="true" />}
                                        </span>
                                    </span>
                                </button>
                                {!preview && <div className="absolute bottom-2 right-1 flex items-center opacity-0 transition-opacity duration-150 pointer-fine:bottom-[13px] pointer-fine:right-2 [&_button]:!size-9 pointer-fine:[&_button]:!size-[26px] pointer-fine:[&_button:focus-visible]:!-outline-offset-2 group-hover/row:opacity-100 group-has-[:focus-visible]/row:opacity-100 [@media(hover:none)]:opacity-100 pointer-coarse:opacity-100 motion-reduce:transition-none">
                                    <ArchiveButton contact={contact} onArchive={archive} />
                                    {!instagramContact(contact) && <CustomerProfileButton name={contactName(contact)} showTooltip={false} onClick={() => { resetStreak(); profile.showProfile(contact); }} />}
                                </div>}
                            </div>
                            </CollapsibleContent>
                        ))}
                        {list && error && <div className="space-y-2 p-3 text-center">
                            <p className="text-sm text-red-700" role="alert">{error}</p>
                            <Button variant="secondary" onClick={refresh}>Tentar novamente</Button>
                        </div>}
                        {loadingMore && <div className="flex justify-center p-3" role="status" aria-label="Carregando mais conversas">
                            <Loader className="!h-5 !w-5 !border-2" />
                        </div>}
                        {list?.hasMore && !archiveBusy && !loading && !error && <ScrollLoadTrigger rootRef={listScroller} onLoadMore={loadMore} />}
                    </div>
                    {reconnectWarning && <div className="shrink-0 px-3 pb-3"><DisconnectedBanner {...reconnectWarning} /></div>}
                    <InboxConnectors connectionState={connectionState ?? cachedChannels?.connectionState ?? null}
                        instagramEnabled={instagramEnabled ?? cachedChannels?.instagramEnabled ?? null}
                        instagramConnectionState={instagramConnectionState ?? cachedChannels?.instagramConnectionState ?? null}
                        instagramInteractive={instagramEnabled === true}
                        onConnect={openConnection} onInstagram={openInstagram} onBlacklist={() => { if (!preview) setBlacklistOpen(true); }} />
                </aside>
                <div className={`h-full min-h-0 min-w-0 bg-[var(--panel-surface)] lg:block ${selected && !preview ? "block" : "hidden"}`}>
                    {selected ? <InboxThread key={selected.chat_id} restaurantId={restaurantId} selection={{ chatId: selected.chat_id }}
                        listContact={selected} listConnected={list?.connected}
                        onArchive={preview ? undefined : archive} archiving={!list || archiving.includes("all") || archiving.includes(selected.chat_id)}
                        revision={revision} onChange={refresh} onBack={() => setSelected(null)} onOpenProfile={profile.showProfile} reconnectWarning={reconnectWarning} preview={sample?.thread} /> : <InboxEmpty waitingForConnection={showSetup} />}
                </div>
            </div>
            {profile.dialog}
            <ConfirmModal open={archivePrompt === "open"} onClose={() => setArchivePrompt("dismissed")} onConfirm={() => void archive()}
                title="Arquivar todas as conversas?" icon={Archive} variant="primary" confirmLabel="Arquivar todas" cancelLabel="Agora não"
                description={term || unread ? "Isso inclui as conversas fora do filtro. Cada conversa volta à lista quando há uma nova mensagem." : "O histórico fica salvo. Cada conversa volta à lista quando há uma nova mensagem."} />
            {!preview && <WhatsAppBlacklistDialog restaurantId={restaurantId} open={blacklistOpen} onClose={() => setBlacklistOpen(false)} onChange={refresh} />}
            {!preview && <WhatsAppConnectionModal restaurantId={restaurantId} open={connectionOpen}
                onClose={() => { setConnectionOpen(false); refresh(); }} onConnected={refresh} />}
            {instagramEnabled && <ConfirmModal open={instagramOpen} onClose={() => { if (!instagramBusy) setInstagramOpen(false); }}
                title={instagramConnected ? "Desconectar Instagram?" : `${connectorPresentation[instagramConnectionState ?? "not_connected"].action || "Conectar"} Instagram`} icon={faInstagram}
                description={instagramConnected ? `Desconectar @${instagramUsername || "Instagram"}? Você deixará de receber novas mensagens.` : "Entre com sua conta profissional do Instagram e selecione o portfólio empresarial na Meta para receber e responder mensagens."}
                variant={instagramConnected ? "danger" : "primary"} confirmLabel={instagramConnected ? "Desconectar" : connectorPresentation[instagramConnectionState ?? "not_connected"].action || "Conectar"}
                isLoading={instagramBusy} onConfirm={() => void manageInstagram()}
                content={instagramError ? <p role="alert" className="text-sm text-red-700">{instagramError}</p> : undefined} />}
        </section>
    );
}
