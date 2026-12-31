"use client";

import { Send, Sparkles } from "lucide-react";
import { memo, useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import Button from "@/components/ui/Button";
import TextButton from "@/components/ui/TextButton";
import Textarea from "@/components/ui/Textarea";
import { humanGreeting, humanReplyShortcuts } from "@/lib/dev/supportView";
import { useSupportPolling } from "@/lib/dev/useSupportPolling";
import DevLoading from "./DevLoading";
import { devJson } from "@/lib/dev/client";
import { supabase } from "@/lib/database/supabaseClient";
import { formatDateTime } from "@/lib/dev/dashboardFormat";

type Message = { id:string; direction:string; body:string; model:string|null; dedupe_key?:string|null; created_at:string; media_mimetype?:string|null; media_filename?:string|null };

type ConversationContext = { id: string; mode: "ai" | "human"; introSession: string | null };
type Props = { url: string; fallback?: string | null; scrollToBottomOnLoad?: boolean; possibleHandoff?: boolean; manualLabel?: string; onSent?: () => void; onSendingChange?: (sending: boolean) => void };

function ReplyComposer({ conversation, messages, possibleHandoff, label, onSent, onSendingChange }: {
    conversation: ConversationContext; messages: Message[]; possibleHandoff?: boolean; label: string;
    onSent: () => void; onSendingChange?: (sending: boolean) => void;
}) {
    const inputId = useId();
    const input = useRef<HTMLTextAreaElement>(null);
    const [reply, setReply] = useState("");
    const [greeting] = useState(humanGreeting);
    const [dismissedIntro, setDismissedIntro] = useState<string | null>(null);
    const introSession = conversation.mode === "human" && conversation.introSession !== dismissedIntro
        ? conversation.introSession : null;
    const prefix = introSession ? greeting + "\n\n" : "";
    const draft = prefix + reply;
    const [sending, setSending] = useState(false);
    const [generating, setGenerating] = useState(false);
    const [error, setError] = useState("");
    const [attempt, setAttempt] = useState<{ id: string; introSession: string | null } | null>(null);
    useEffect(() => {
        if (!attempt?.introSession || sending) return;
        // A dropped HTTP response can still be confirmed by the delivered message in history.
        const key = `support:human:${conversation.id}:${attempt.id}`;
        if (!messages.some(message => message.direction === "outbound" && message.dedupe_key === key)) return;
        setDismissedIntro(attempt.introSession);
        setReply("");
        setAttempt(null);
        setError("");
    }, [attempt, conversation.id, messages, sending]);
    const needsTakeover = conversation.mode === "ai";
    const canSend = !!draft.trim() && draft.trim().length <= 8000 && !sending && !generating;
    function editDraft(value: string) {
        if (prefix && !value.startsWith(prefix)) {
            setDismissedIntro(introSession);
            setReply(value);
        } else setReply(value.slice(prefix.length));
        setAttempt(null);
    }
    async function generateReply() {
        if (sending || generating) return;
        setGenerating(true);
        setError("");
        onSendingChange?.(true);
        try {
            const result = await devJson<{text:string}>("/api/dev/support/drafts", {method:"POST",body:JSON.stringify({id:conversation.id,action:"generate_ai_answer"})});
            setReply(result.text);
            setAttempt(null);
        } catch (caught) {
            setError(caught instanceof Error ? caught.message : "Não foi possível gerar a resposta.");
        } finally {
            setGenerating(false);
            onSendingChange?.(false);
        }
    }
    async function sendReply() {
        if (!canSend) return;
        const request = attempt ?? { id: window.crypto.randomUUID(), introSession };
        setAttempt(request);
        setError("");
        setSending(true);
        onSendingChange?.(true);
        try {
            if (needsTakeover && !possibleHandoff) {
                await devJson("/api/dev/support", {
                    method: "POST",
                    body: JSON.stringify({ action: "set_conversation_mode", id: conversation.id, mode: "human", modeOnly: true }),
                });
            }
            await devJson("/api/dev/support/drafts", {
                method: "POST",
                body: JSON.stringify({
                    id: conversation.id, action: "send_human_message", text: draft.trim(), requestId: request.id,
                    ...(request.introSession ? { introSession: request.introSession } : {}),
                    ...(needsTakeover && possibleHandoff ? { possibleHandoff: true } : {}),
                }),
            });
            setDismissedIntro(conversation.introSession);
            setReply("");
            setAttempt(null);
        } catch (caught) {
            setError(caught instanceof Error ? caught.message : "Não foi possível enviar a mensagem.");
        } finally {
            setSending(false);
            onSendingChange?.(false);
            onSent();
        }
    }
    return <div className="space-y-3">
        <div>
            <div className="mb-2 flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
                <label htmlFor={inputId} className="text-sm panel-type-sm font-medium">{label}</label>
                <div className="flex flex-wrap gap-x-4 gap-y-2">
                    {humanReplyShortcuts.map(({label: name, text}) => {
                        const previous = humanReplyShortcuts.find(shortcut => reply.endsWith(shortcut.text));
                        const base = previous ? reply.slice(0, -previous.text.length) : reply;
                        const next = [base.trimEnd(), text].filter(Boolean).join("\n\n");
                        return <TextButton key={name} title={text} aria-label={`Inserir modelo: ${name}`}
                            className="text-xs panel-type-xs font-medium enabled:text-brand enabled:hover:underline"
                            disabled={sending || generating || reply.includes(text) || prefix.length + next.length > 8000}
                            onClick={() => {
                                editDraft(prefix + next);
                                requestAnimationFrame(() => {
                                    const field = input.current;
                                    if (!field) return;
                                    field.focus({ preventScroll: true });
                                    field.setSelectionRange(field.value.length, field.value.length);
                                    field.scrollTop = field.scrollHeight;
                                });
                            }}>{name}</TextButton>;
                    })}
                </div>
            </div>
            <Textarea ref={input} id={inputId} value={draft} maxLength={8000} rows={4} disabled={sending || generating}
                placeholder="Digite sua resposta..."
                className="w-full resize-y rounded-lg panel-radius-card border panel-control-border border-[#e2e5e9] bg-white p-3 text-sm panel-type-sm focus:border-[#d93d00] focus:outline-none"
                onChange={event => editDraft(event.target.value)}
                onKeyDown={event => {
                    if (event.key !== "Enter" || event.shiftKey || event.nativeEvent.isComposing) return;
                    event.preventDefault();
                    if (!event.repeat) void sendReply();
                }} />
        </div>
        {error && <p role="alert" className="text-sm panel-type-sm text-red-700">{error}</p>}
        {draft.trim().length > 8000 && <p role="alert" className="text-sm text-red-700">Use até 8.000 caracteres.</p>}
        <div className="flex flex-wrap items-center gap-2">
            <Button leftIcon={<Send size={16} aria-hidden="true" />} loading={sending} disabled={!canSend}
                onClick={() => void sendReply()}>{needsTakeover ? "Assumir e enviar" : "Enviar mensagem"}</Button>
            <Button variant="secondary" leftIcon={<Sparkles size={16} aria-hidden="true" />} loading={generating}
                disabled={sending || generating} onClick={() => void generateReply()}>Gerar resposta com IA</Button>
        </div>
    </div>;
}

function SupportMessageMedia({message}: {message:Message}) {
    const [src,setSrc] = useState<string | null>(null);
    const [failed,setFailed] = useState(false);
    useEffect(() => {
        const controller = new AbortController();
        let objectUrl:string | undefined;
        void (async () => {
            const {data:{session}} = await supabase.auth.getSession();
            if (!session) throw new Error("Sessão indisponível.");
            const response = await fetch("/api/dev/support/drafts?media_id="+encodeURIComponent(message.id), {
                headers:{Authorization:"Bearer "+session.access_token},signal:controller.signal,cache:"no-store",
            });
            if (!response.ok) throw new Error("Mídia indisponível.");
            const blob = await response.blob();
            if (controller.signal.aborted) return;
            objectUrl = URL.createObjectURL(blob);
            setSrc(objectUrl);
        })().catch(() => {if(!controller.signal.aborted)setFailed(true);});
        return () => {controller.abort();if(objectUrl)URL.revokeObjectURL(objectUrl);};
    },[message.id]);
    if (failed) return <p className="text-xs text-gray-500">Mídia indisponível.</p>;
    if (!src) return <div className="flex min-h-12 items-center"><DevLoading/></div>;
    const mime = message.media_mimetype || "";
    const name = message.media_filename || "Mídia";
    if (/^image\/(jpeg|png|gif|webp|avif|bmp)$/i.test(mime)) return <a href={src} target="_blank" rel="noreferrer" className="block">
        {/* Object URLs originate from the authenticated support-media endpoint. */}
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={src} alt={name} className="max-h-72 max-w-full rounded-lg object-contain" />
    </a>;
    if (mime.startsWith("audio/")) return <audio controls src={src} className="max-w-full" />;
    if (mime.startsWith("video/")) return <video controls src={src} className="max-h-72 max-w-full rounded-lg" />;
    return <a href={src} download={name} className="break-all underline">{name}</a>;
}

function scrollParent(element: HTMLDivElement | null) {
    for (let parent = element?.parentElement; parent; parent = parent.parentElement) {
        if (/auto|scroll/.test(getComputedStyle(parent).overflowY)) return parent;
    }
    return null;
}

function SupportConversation({url,fallback,scrollToBottomOnLoad=false,possibleHandoff,manualLabel="Resposta",onSent,onSendingChange}: Props) {
    const [messages,setMessages] = useState<Message[]>([]);
    const [conversation,setConversation] = useState<ConversationContext | null>(null);
    const [loading,setLoading] = useState(true);
    const [error,setError] = useState("");
    const [revision,setRevision] = useState(0);
    const conversationRef = useRef<HTMLDivElement>(null);
    const shouldScroll = useRef(false);
    const hasLoaded = useRef(false);
    const load = useCallback(async (signal: AbortSignal) => {
        try {
            const result = await devJson<{messages:Message[];conversation:ConversationContext|null}>(url,{signal});
            if (signal.aborted) return;
            const parent = scrollParent(conversationRef.current);
            shouldScroll.current = scrollToBottomOnLoad && (!hasLoaded.current || !!parent && parent.scrollHeight - parent.scrollTop - parent.clientHeight < 80);
            hasLoaded.current = true;
            setMessages(current => JSON.stringify(current) === JSON.stringify(result.messages) ? current : result.messages);
            setConversation(current => current?.id === result.conversation?.id && current?.mode === result.conversation?.mode
                && current?.introSession === result.conversation?.introSession ? current : result.conversation);
            setError("");
        } catch (caught) {
            if (!signal.aborted) setError(caught instanceof Error ? caught.message : "Não foi possível carregar a conversa.");
        } finally {
            if (!signal.aborted) setLoading(false);
        }
    }, [url, scrollToBottomOnLoad]);
    const refresh = useCallback((signal: AbortSignal) => load(signal), [load, revision]);
    useSupportPolling(refresh, true, 5000);
    useLayoutEffect(() => {
        if (loading || !shouldScroll.current) return;
        const parent = scrollParent(conversationRef.current);
        if (parent) parent.scrollTop = parent.scrollHeight;
        shouldScroll.current = false;
    }, [loading, messages]);
    if(loading)return <div className="flex min-h-32 items-center justify-center"><DevLoading/></div>;
    if(error && !hasLoaded.current)return <p role="alert" className="text-sm panel-type-sm text-red-700">{error}</p>;
    const visible: Message[] = messages.length ? messages : fallback ? [{id:"fallback",direction:"inbound",body:fallback,model:null,created_at:""}] : [];
    return <div className="space-y-5">
        {error && <p role="alert" className="text-sm panel-type-sm text-red-700">{error}</p>}
        <div ref={conversationRef} aria-label="Conversa" className="space-y-5">
        {visible.length ? visible.map(message=>{
            const incoming = message.direction === "inbound";
            return <div key={message.id} data-direction={message.direction} className={`flex ${incoming ? "justify-start" : "justify-end"}`}>
                <div className={`min-w-0 max-w-[85%] text-sm panel-type-sm leading-6 md:max-w-[75%] ${incoming ? "rounded-[18px] bg-[#e9e9e9] px-4 py-2.5" : "flex items-start gap-3 py-1"}`}>
                    {!incoming && <div aria-hidden="true" className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-[#fff1ea] text-[#c43700]"><Sparkles size={14}/></div>}
                    <div className="min-w-0 flex-1">
                        <p className="mb-1 text-[11px] font-semibold panel-weight-medium text-gray-500 panel-text-secondary">{incoming ? "Cliente" : message.model ? "iMenu · IA" : "iMenu"}</p>
                        {message.media_mimetype && <SupportMessageMedia message={message}/>}
                        {(!message.media_mimetype || message.body !== "[Mídia enviada]") && <p className="whitespace-pre-wrap break-words [overflow-wrap:anywhere] text-[#1d1d1d]">{message.body}</p>}
                        {message.created_at && <time dateTime={message.created_at} className="mt-1 block text-right text-[11px] leading-4 text-[#626973]">{formatDateTime(message.created_at)}</time>}
                    </div>
                </div>
            </div>;
        }) : <p className="py-5 text-center text-sm panel-type-sm text-gray-500 panel-text-secondary">Nenhuma mensagem registrada.</p>}
        </div>
        {conversation && <ReplyComposer key={conversation.id} conversation={conversation} messages={messages}
            possibleHandoff={possibleHandoff} label={manualLabel} onSendingChange={onSendingChange}
            onSent={() => { setRevision(value => value + 1); onSent?.(); }} />}
    </div>;
}

export default memo(SupportConversation);
