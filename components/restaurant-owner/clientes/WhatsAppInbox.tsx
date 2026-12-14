"use client";

import Link from "next/link";
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { ArrowLeft, Mail, MessageCircle, Paperclip, Search, Send, Smile, WifiOff } from "lucide-react";

import Badge from "@/components/ui/Badge";
import Button from "@/components/ui/Button";
import Card from "@/components/ui/Card";
import HybridModal from "@/components/ui/HybridModal";
import InitialsAvatar from "@/components/ui/InitialsAvatar";
import Input from "@/components/ui/Input";
import ListLoader from "@/components/ui/ListLoader";
import { PanelIcon } from "@/components/ui/PanelIcon";
import Textarea from "@/components/ui/Textarea";
import WarningBox from "@/components/ui/WarningBox";
import CustomerDetailsModal, { CustomerProfileButton } from "@/components/restaurant-owner/clientes/CustomerDetailsModal";
import { crmRequest } from "@/lib/api/crm";
import { supabase } from "@/lib/database/supabaseClient";
import { formatPhone } from "@/lib/dev/dashboardFormat";
import type { WhatsAppInboxContact, WhatsAppInboxMessage } from "@/lib/services/whatsappInbox";

const ENDPOINT = "/api/whatsapp/inbox";
const CONVERSATIONS_PER_PAGE = 40;
const emojiOptions = ["😊", "😂", "❤️", "👍", "🙏", "👋", "😉", "😍", "🎉", "🍔", "🍕", "😋", "✅", "📍", "🛵", "⏱️"];
const formatTime = new Intl.DateTimeFormat("pt-BR", { hour: "2-digit", minute: "2-digit" });
const formatDate = new Intl.DateTimeFormat("pt-BR", { day: "2-digit", month: "short" });
const formatDay = new Intl.DateTimeFormat("pt-BR", { day: "numeric", month: "long" });
const contactName = (contact: WhatsAppInboxContact) => contact.name || (contact.phone ? formatPhone(contact.phone) : "Cliente");
const previewText = (contact: WhatsAppInboxContact) => contact.last_message || (contact.has_media ? "Anexo" : "Sem mensagens registradas");

type ThreadResult = {
    connected: boolean;
    conversation: WhatsAppInboxContact | null;
    messages: WhatsAppInboxMessage[];
    hasOlder: boolean;
};
type ListResult = { connected: boolean; conversations: WhatsAppInboxContact[]; hasMore: boolean };

function useInboxRefresh(restaurantId: string) {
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
            .subscribe(status => {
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
    }, [restaurantId, refresh]);

    return { revision, refresh };
}

function DisconnectedBanner({ variant = "panel" }: { variant?: "panel" | "mobileList" | "composer" }) {
    const placement = {
        panel: "absolute inset-x-0 top-0 z-10 h-10 !rounded-none !border-x-0 !border-t-0 sm:!px-4 [&>div]:min-w-0 [&>div]:flex-1",
        mobileList: "absolute right-3 top-0 z-10 max-w-[calc(100%-1.5rem)] -translate-y-1/2 lg:hidden",
        composer: "w-fit",
    }[variant];

    return (
        <WarningBox role="status" icon={WifiOff}
            className={`!gap-2 !px-2.5 !py-1.5 [&_.panel-icon]:!size-4 ${placement}`}>
            <span className={`flex items-center gap-x-2 ${variant === "panel" ? "justify-between" : "flex-wrap"}`}>
                <span>WhatsApp desconectado</span>
                <Link href="/painel/robo-whatsapp" aria-label="Conectar WhatsApp" className="shrink-0 cursor-pointer font-semibold underline underline-offset-2">
                    Conectar
                </Link>
            </span>
        </WarningBox>
    );
}

function useInboxCustomerProfile(restaurantId: string) {
    const [contact, setContact] = useState<WhatsAppInboxContact | null>(null);
    const [open, setOpen] = useState(false);

    function showProfile(next: WhatsAppInboxContact) {
        setContact(next);
        setOpen(true);
    }

    return {
        open,
        showProfile,
        dialog: contact && <CustomerDetailsModal key={contact.chat_id} selected={{ phone: contact.phone, name: contact.name }}
            restaurantId={restaurantId} open={open} onClose={() => setOpen(false)} />,
    };
}

function InboxEmpty({ list = false, filtered = false }: { list?: boolean; filtered?: boolean }) {
    return (
        <div className="grid h-full min-h-32 place-content-center gap-2.5 px-4 text-center">
            <span className="mx-auto grid size-10 place-items-center rounded-lg border border-[#e2e5e9] bg-white panel-border-standard text-[#626973]">
                <PanelIcon icon={MessageCircle} iconSize={20} aria-hidden="true" />
            </span>
            <p className="text-sm font-medium panel-text-primary">
                {list ? (filtered ? "Nenhuma conversa encontrada" : "Nenhuma conversa ainda") : "Selecione uma conversa"}
            </p>
        </div>
    );
}

function ThreadComposer({ restaurantId, contact, connected, onChange, showConnectionLink }: {
    restaurantId: string;
    contact: WhatsAppInboxContact;
    connected: boolean;
    onChange: () => void;
    showConnectionLink?: boolean;
}) {
    const [body, setBody] = useState("");
    const [attachment, setAttachment] = useState<File | null>(null);
    const [emojiOpen, setEmojiOpen] = useState(false);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState("");
    const sending = useRef(false);
    const requestId = useRef<string | null>(null);
    const fileInput = useRef<HTMLInputElement>(null);
    const textarea = useRef<HTMLTextAreaElement>(null);

    async function submit(action: "send" | "takeover" | "resume") {
        if (sending.current || !connected || (action === "send" && (!contact.human || (!body.trim() && !attachment)))) return;
        sending.current = true;
        setBusy(true);
        setError("");
        try {
            const payload = { action, chatId: contact.chat_id };
            let requestBody: BodyInit = JSON.stringify(payload);
            if (action === "send") {
                requestId.current ??= crypto.randomUUID();
                if (attachment) {
                    const form = new FormData();
                    for (const [key, value] of Object.entries({ ...payload, body, requestId: requestId.current })) form.set(key, value);
                    form.set("file", attachment);
                    requestBody = form;
                } else {
                    requestBody = JSON.stringify({ ...payload, body, requestId: requestId.current });
                }
            }
            await crmRequest(ENDPOINT, restaurantId, { method: "POST", body: requestBody });
            if (action === "send") {
                setBody("");
                setAttachment(null);
                setEmojiOpen(false);
                requestId.current = null;
            }
        } catch (caught) {
            setError(caught instanceof Error ? caught.message : "Não foi possível concluir a ação.");
        } finally {
            sending.current = false;
            setBusy(false);
            onChange();
        }
    }

    function changeText(text: string) {
        requestId.current = null;
        setBody(text);
    }

    const limit = attachment ? 1024 : 4096;
    return (
        <div className="shrink-0 space-y-2 border-t border-[#e2e5e9] bg-white panel-border-standard px-3 py-3 sm:px-4">
            {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
            {!connected ? (
                <div className="flex min-h-10 items-center">
                    {showConnectionLink ? <DisconnectedBanner variant="composer" /> : (
                        <p className="px-1 text-sm text-gray-600 panel-text-secondary">Conecte o WhatsApp para enviar mensagens.</p>
                    )}
                </div>
            ) : !contact.human ? (
                <Button type="button" variant="secondary" className="w-full" loading={busy} onClick={() => void submit("takeover")}>
                    O robô está conversando. Clique para assumir
                </Button>
            ) : (
                <form onSubmit={event => { event.preventDefault(); void submit("send"); }} className="space-y-2">
                    {attachment && (
                        <div className="flex items-center gap-2 rounded-lg border border-[#e2e5e9] panel-border-standard px-3 py-2 text-sm">
                            <PanelIcon icon={Paperclip} />
                            <span className="min-w-0 flex-1 truncate">{attachment.name}</span>
                            <button type="button" className="shrink-0 cursor-pointer text-xs font-semibold underline disabled:cursor-not-allowed" disabled={busy} onClick={() => {
                                requestId.current = null;
                                setAttachment(null);
                            }}>Remover</button>
                        </div>
                    )}
                    <div className="relative flex items-end gap-2">
                        {emojiOpen && (
                            <div role="group" aria-label="Emojis" className="absolute bottom-full left-0 z-10 mb-2 grid grid-cols-8 gap-1 rounded-lg border border-[#e2e5e9] bg-white panel-border-standard p-2 shadow-sm">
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
                        <input type="file" className="hidden" ref={fileInput} aria-label="Selecionar anexo" onChange={event => {
                            const file = event.target.files?.[0];
                            event.target.value = "";
                            if (!file) return;
                            if (file.size < 1 || file.size > 8 * 1024 * 1024) {
                                setError("Escolha um arquivo de até 8 MB.");
                                return;
                            }
                            requestId.current = null;
                            setError("");
                            setAttachment(file);
                        }} />
                        <Button type="button" variant="secondary" iconOnly aria-label="Anexar arquivo" title="Anexar arquivo"
                            leftIcon={<PanelIcon icon={Paperclip} />} disabled={busy} onClick={() => fileInput.current?.click()} />
                        <Button type="button" variant="secondary" iconOnly aria-label="Emojis" title="Emojis"
                            aria-expanded={emojiOpen} leftIcon={<PanelIcon icon={Smile} />} disabled={busy} onClick={() => setEmojiOpen(!emojiOpen)} />
                        <Textarea ref={textarea} rows={1} placeholder="Mensagem" aria-label="Mensagem"
                            className="min-h-11 min-w-0 flex-1 resize-none rounded-lg border border-[#e2e5e9] panel-border-standard px-3 py-2.5 text-base leading-5 sm:min-h-10 sm:py-2 sm:text-sm"
                            value={body} maxLength={limit} disabled={busy}
                            onChange={event => changeText(event.target.value)}
                            onKeyDown={event => {
                                if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
                                    event.preventDefault();
                                    if (body.length <= limit) void submit("send");
                                }
                            }} />
                        <Button type="submit" iconOnly aria-label="Enviar mensagem" title="Enviar mensagem" loading={busy}
                            leftIcon={<PanelIcon icon={Send} />} disabled={(!body.trim() && !attachment) || body.length > limit} />
                    </div>
                    {body.length > limit && <p className="text-xs text-red-700" role="alert">Reduza a legenda para até {limit} caracteres.</p>}
                    <button type="button" disabled={busy} className="cursor-pointer text-xs font-medium text-gray-600 underline underline-offset-2 panel-text-secondary disabled:cursor-not-allowed"
                        onClick={() => void submit("resume")}>Devolver ao robô</button>
                </form>
            )}
        </div>
    );
}

async function downloadAttachment(restaurantId: string, message: WhatsAppInboxMessage) {
    const { data: { session } } = await supabase.auth.getSession();
    if (!session) throw new Error("Sua sessão expirou. Entre novamente.");
    const params = new URLSearchParams({ restaurantId, media: message.id });
    const result = await fetch(`${ENDPOINT}?${params}`, { headers: { Authorization: `Bearer ${session.access_token}` } });
    if (!result.ok) throw new Error("O anexo não está disponível.");
    const url = URL.createObjectURL(await result.blob());
    const link = document.createElement("a");
    const filename = result.headers.get("Content-Disposition")?.split("filename*=UTF-8''")[1];
    link.download = filename ? decodeURIComponent(filename) : message.media_name || "anexo";
    link.href = url;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function InboxThread({ restaurantId, selection, revision, onChange, onBack, onOpenProfile, modal }: {
    restaurantId: string;
    selection: { chatId: string } | { orderId: string };
    revision: number;
    onChange: () => void;
    onBack?: () => void;
    onOpenProfile: (contact: WhatsAppInboxContact) => void;
    modal?: boolean;
}) {
    const [result, setResult] = useState<ThreadResult | null>(null);
    const [older, setOlder] = useState<WhatsAppInboxMessage[]>([]);
    const [olderRemaining, setOlderRemaining] = useState<boolean | null>(null);
    const [loadingOlder, setLoadingOlder] = useState(false);
    const [error, setError] = useState("");
    const [downloadError, setDownloadError] = useState("");
    const [downloading, setDownloading] = useState<string | null>(null);
    const scroller = useRef<HTMLDivElement>(null);
    const prependHeight = useRef<number | null>(null);
    const followBottom = useRef(true);
    const readThrough = useRef<string | null>(null);
    const chatId = "chatId" in selection ? selection.chatId : "";
    const orderId = "orderId" in selection ? selection.orderId : "";

    const path = useCallback((before?: string) => {
        const params = new URLSearchParams(chatId ? { chatId } : { orderId });
        if (before) params.set("before", before);
        return `${ENDPOINT}?${params}`;
    }, [chatId, orderId]);

    useEffect(() => {
        const controller = new AbortController();
        void crmRequest(path(), restaurantId, { signal: controller.signal })
            .then((value: ThreadResult) => {
                if (!controller.signal.aborted) {
                    setError("");
                    setResult(current => {
                        if (!current?.messages.length) return value;
                        const first = value.messages[0];
                        const upcoming = first ? current.messages.filter(message => BigInt(message.id) < BigInt(first.id)) : current.messages;
                        return { ...value, messages: [...upcoming, ...value.messages], hasOlder: upcoming.length ? current.hasOlder : value.hasOlder };
                    });
                }
            })
            .catch(caught => { if (!controller.signal.aborted) setError(caught.message); });
        return () => controller.abort();
    }, [path, restaurantId, revision]);

    const contact = result?.conversation;
    const newest = result?.messages.at(-1)?.id;
    useEffect(() => {
        if (!newest || !contact?.unread || readThrough.current === newest || document.visibilityState !== "visible") return;
        readThrough.current = newest;
        void crmRequest(ENDPOINT, restaurantId, {
            method: "POST",
            body: JSON.stringify({ action: "read", chatId: contact.chat_id, through: newest }),
        }).then(onChange).catch(() => { readThrough.current = null; });
    }, [newest, contact?.chat_id, contact?.unread, restaurantId, revision, onChange]);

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
    }, [thread, older]);

    const first = older[0]?.id || thread?.[0]?.id;
    const hasOlder = olderRemaining ?? result?.hasOlder;
    const history = [...older, ...(thread || [])];
    const dateLabel = (timestamp: string) => {
        const date = new Date(timestamp);
        return date.toDateString() === new Date().toDateString() ? "Hoje" : formatDay.format(date);
    };

    async function loadOlder() {
        if (!first || loadingOlder) return;
        setLoadingOlder(true);
        try {
            const previous: ThreadResult = await crmRequest(path(first), restaurantId);
            prependHeight.current = scroller.current?.scrollHeight ?? null;
            setOlder(messages => [...previous.messages, ...messages]);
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
            {onBack && <Button variant="secondary" onClick={onBack} className="self-start lg:hidden" leftIcon={<PanelIcon icon={ArrowLeft} />}>Conversas</Button>}
            {!result && !error ? <div className="mt-5"><ListLoader lines={3} /></div> : (
                <p className="my-auto text-center text-sm text-gray-600 panel-text-secondary" role={error ? "alert" : undefined}>{error || "Conversa não encontrada."}</p>
            )}
        </div>
    );

    const showBanner = !modal && !result.connected;

    return (
        <section aria-label="Histórico da conversa" className="flex h-full min-w-0 flex-col">
            <header className={`flex shrink-0 items-center gap-2 border-b sm:gap-2.5 border-[#e2e5e9] bg-white panel-border-standard px-3 sm:px-4 ${modal ? "h-[68px] !pr-14" : "h-[76px] pb-3 pt-5"}`}>
                {onBack && <Button variant="secondary" iconOnly aria-label="Voltar às conversas" className="lg:hidden"
                    leftIcon={<PanelIcon icon={ArrowLeft} />} onClick={onBack} />}
                <InitialsAvatar name={contactName(contact)} colorKey={contact.phone || contact.chat_id} />
                <div className="min-w-0 flex-1">
                    <h2 className="truncate !pr-0 !text-sm !leading-5 font-semibold text-gray-900 panel-text-primary sm:!text-base">{contactName(contact)}</h2>
                    <p className="truncate text-xs text-gray-600 panel-text-secondary">{contact.phone ? formatPhone(contact.phone) : "WhatsApp"}</p>
                </div>
                <Badge variant={contact.human ? "success" : "neutral"}>{contact.human ? "Humano" : "Robô"}</Badge>
                <CustomerProfileButton name={contactName(contact)} onClick={() => onOpenProfile(contact)} />
            </header>
            {error && <p role="alert" className="px-4 py-2 text-sm text-red-700">{error}</p>}
            {downloadError && <p role="alert" className="px-4 py-2 text-sm text-red-700">{downloadError}</p>}
            <div className={`relative flex min-h-0 flex-1 flex-col ${showBanner ? "pt-10" : ""}`}>
                {showBanner && <DisconnectedBanner />}
                <div ref={scroller} onScroll={() => {
                    const el = scroller.current;
                    if (el) followBottom.current = el.scrollHeight - el.scrollTop - el.clientHeight < 64;
                }} className="min-h-0 flex-1 space-y-2 overflow-y-auto bg-[#f7f8fa] panel-bg-canvas px-4 py-4 sm:px-6">
                    {hasOlder && <div className="pb-2 text-center">
                        <Button variant="secondary" loading={loadingOlder} onClick={() => void loadOlder()}>Carregar mensagens anteriores</Button>
                    </div>}
                    {history.length === 0 && <p className="grid h-full min-h-24 place-items-center text-center text-sm text-gray-600 panel-text-secondary">Nenhuma mensagem registrada nesta conversa.</p>}
                    {history.map((message, index) => {
                        const incoming = message.actor === "customer";
                        const day = dateLabel(message.created_at);
                        const previous = history[index - 1];
                        return (
                            <div key={message.id}>
                                {(!previous || day !== dateLabel(previous.created_at)) && <p className="my-3 text-center text-xs text-gray-600 panel-text-secondary">{day}</p>}
                                <div className={`flex ${incoming ? "justify-start" : "justify-end"}`}>
                                    <div className={`max-w-[88%] rounded-lg border px-3 py-2 sm:max-w-[78%] ${incoming
                                        ? "border-[#e2e5e9] bg-white panel-border-standard"
                                        : "border-[#f6d9cb] bg-[#fff1ea] panel-border-standard"}`}>
                                        {message.body && <p className="whitespace-pre-wrap break-words text-sm text-gray-900 panel-text-primary">{message.body}</p>}
                                        {message.has_media && <button type="button" disabled={downloading !== null} onClick={() => {
                                            setDownloadError("");
                                            setDownloading(message.id);
                                            void downloadAttachment(restaurantId, message)
                                                .catch(caught => setDownloadError(caught.message)).finally(() => setDownloading(null));
                                        }} className="mt-1 flex max-w-full cursor-pointer items-center gap-1.5 text-sm font-medium underline underline-offset-2 disabled:cursor-not-allowed">
                                            <PanelIcon icon={Paperclip} />
                                            <span className="min-w-0 truncate">{downloading === message.id ? "Baixando…" : message.media_name || "Baixar anexo"}</span>
                                        </button>}
                                        <p className="mt-1 text-right text-[11px] text-gray-600 panel-text-secondary">
                                            {!incoming && (message.actor === "human" ? "Atendente · " : "Robô · ")}
                                            {formatTime.format(new Date(message.created_at))}
                                            {message.send_status === "unconfirmed" && " · Envio não confirmado"}
                                        </p>
                                    </div>
                                </div>
                            </div>
                        );
                    })}
                </div>
            </div>
            <ThreadComposer key={contact.chat_id} restaurantId={restaurantId} contact={contact} connected={result.connected}
                onChange={onChange} showConnectionLink={modal} />
        </section>
    );
}

export function OrderWhatsAppConversationModal({ restaurantId, orderId, onClose }: {
    restaurantId: string; orderId: string; onClose: () => void;
}) {
    const { revision, refresh } = useInboxRefresh(restaurantId);
    const profile = useInboxCustomerProfile(restaurantId);
    return (
        <>
            <HybridModal open onClose={() => { if (!profile.open) onClose(); }} height={0.85} handle={false} dragRegionHeight={12} xPadding={false}
                className="max-md:[&>[data-ui=modal-close]]:!top-3.5" contentClassName="h-full !p-0 overflow-hidden">
                <div className="h-full min-h-0">
                    <InboxThread key={orderId} restaurantId={restaurantId} selection={{ orderId }} revision={revision}
                        onChange={refresh} onOpenProfile={profile.showProfile} modal />
                </div>
            </HybridModal>
            {profile.dialog}
        </>
    );
}

export default function WhatsAppInbox({ restaurantId }: { restaurantId: string }) {
    const { revision, refresh } = useInboxRefresh(restaurantId);
    const [list, setList] = useState<ListResult | null>(null);
    const [connected, setConnected] = useState<boolean | null>(null);
    const [search, setSearch] = useState("");
    const [term, setTerm] = useState("");
    const [unread, setUnread] = useState(false);
    const [selected, setSelected] = useState<string | null>(null);
    const profile = useInboxCustomerProfile(restaurantId);
    const [error, setError] = useState("");
    const [page, setPage] = useState(0);
    const filter = useRef("");

    useEffect(() => {
        const timer = setTimeout(() => { setTerm(search); setPage(0); }, 250);
        return () => clearTimeout(timer);
    }, [search]);

    useEffect(() => {
        const controller = new AbortController();
        const params = new URLSearchParams({ search: term, unread: unread ? "1" : "0", offset: String(page * CONVERSATIONS_PER_PAGE) });
        const filterKey = `${term}:${unread}:${page}`;
        const sameFilter = filter.current === filterKey;
        if (!sameFilter) {
            setList(null);
            filter.current = filterKey;
        }
        void crmRequest(`${ENDPOINT}?${params}`, restaurantId, { signal: controller.signal })
            .then((result: ListResult) => {
                if (controller.signal.aborted) return;
                setError("");
                setConnected(result.connected);
                setList(result);
            })
            .catch(caught => { if (!controller.signal.aborted) setError(caught.message); });
        return () => controller.abort();
    }, [restaurantId, term, unread, revision, page]);

    return (
        <section aria-label="Conversas do WhatsApp" className="relative">
            {!selected && connected === false && <DisconnectedBanner variant="mobileList" />}
            <Card className={`!p-0 overflow-hidden lg:grid lg:h-[clamp(456px,62dvh,592px)] lg:grid-cols-[minmax(0,20rem)_minmax(0,1fr)] ${selected ? "h-[min(70dvh,calc(100dvh-16rem))] min-h-[300px]" : ""}`}>
                <aside aria-label="Lista de conversas" className={`h-full min-h-0 flex-col border-[#e2e5e9] panel-border-standard lg:flex lg:border-r ${selected ? "hidden" : "flex"}`}>
                    <div className="flex shrink-0 items-center gap-2 border-b border-[#e2e5e9] panel-border-standard px-3 pb-3 pt-5">
                        <div className="min-w-0 flex-1">
                            <Input value={search} onChange={event => setSearch(event.target.value)} aria-label="Buscar conversa por nome ou telefone"
                                placeholder="Nome ou telefone" icon={<PanelIcon icon={Search} />} />
                        </div>
                        <Button
                            type="button"
                            size="field"
                            variant="secondary"
                            title="Não lidas"
                            aria-label="Não lidas"
                            aria-pressed={unread}
                            className={`size-11 shrink-0 !px-0 !py-0 ${unread ? "!border-[#d93d00] !bg-[#d93d00] !text-white hover:!bg-[#c43700]" : ""}`}
                            leftIcon={
                                <span className="relative inline-flex" aria-hidden="true">
                                    <PanelIcon icon={Mail} iconSize={18} />
                                    <span className={`absolute -right-0.5 -top-0.5 size-1.5 rounded-full bg-current ring-2 ${unread ? "ring-[#d93d00]" : "ring-white"}`} />
                                </span>
                            }
                            onClick={() => { setUnread(value => !value); setPage(0); }}
                        />
                    </div>
                    <div className="min-h-0 max-h-[52dvh] flex-1 overflow-y-auto lg:max-h-none">
                        {error && <p className="p-4 text-sm text-red-700" role="alert">{error}</p>}
                        {!error && !list && <div className="p-4"><ListLoader lines={4} /></div>}
                        {list && !list.conversations.length && <InboxEmpty list filtered={Boolean(term || unread)} />}
                        {list?.conversations.map(contact => (
                            <div key={contact.chat_id}
                                className={`relative flex min-w-0 items-center border-b border-[#e2e5e9] pr-2 panel-border-standard ${selected === contact.chat_id
                                    ? "bg-[#fff1ea] before:absolute before:inset-y-0 before:left-0 before:w-0.5 before:bg-[#d93d00]"
                                    : "hover:bg-[#f7f8fa]"}`}>
                                <button type="button" aria-current={selected === contact.chat_id ? "true" : undefined}
                                    aria-label={`${contactName(contact)}${contact.unread ? ", conversa não lida" : ""}`}
                                    className="flex min-h-16 min-w-0 flex-1 cursor-pointer items-center gap-2.5 py-2.5 pl-3 pr-1.5 text-left focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand"
                                    onClick={() => setSelected(contact.chat_id)}>
                                    <InitialsAvatar name={contactName(contact)} colorKey={contact.phone || contact.chat_id} />
                                    <span className="min-w-0 flex-1 space-y-0.5">
                                        <span className={`block truncate text-sm leading-5 panel-text-primary ${contact.unread ? "font-bold" : "font-medium"}`}>{contactName(contact)}</span>
                                        <span className="flex items-center gap-1.5">
                                            {contact.unread && <span className="size-1.5 shrink-0 rounded-full bg-brand" />}
                                            <span className="truncate text-xs leading-4 panel-text-secondary">{previewText(contact)}</span>
                                        </span>
                                    </span>
                                </button>
                                <div className="flex w-16 shrink-0 flex-col items-center py-0.5">
                                    <CustomerProfileButton name={contactName(contact)} onClick={() => profile.showProfile(contact)} />
                                    <time dateTime={contact.last_at} className="whitespace-nowrap text-[11px] leading-4 tabular-nums panel-text-secondary">
                                        {new Date(contact.last_at).toDateString() === new Date().toDateString()
                                            ? formatTime.format(new Date(contact.last_at)) : formatDate.format(new Date(contact.last_at))}
                                    </time>
                                </div>
                            </div>
                        ))}
                        {list && (page > 0 || list.hasMore) && (
                            <div className="flex flex-wrap justify-center gap-2 p-3">
                                {page > 0 && <Button variant="secondary" onClick={() => setPage(current => current - 1)}>Anteriores</Button>}
                                {list.hasMore && <Button variant="secondary" onClick={() => setPage(current => current + 1)}>Próximas</Button>}
                            </div>
                        )}
                    </div>
                </aside>
                <div className={`relative h-full min-h-0 min-w-0 bg-[#f7f8fa] lg:block ${selected ? "block" : "hidden"}`}>
                    {selected ? <InboxThread key={selected} restaurantId={restaurantId} selection={{ chatId: selected }}
                        revision={revision} onChange={refresh} onBack={() => setSelected(null)} onOpenProfile={profile.showProfile} /> : (
                        <>
                            {connected === false && <DisconnectedBanner />}
                            <InboxEmpty />
                        </>
                    )}
                </div>
            </Card>
            {profile.dialog}
        </section>
    );
}
