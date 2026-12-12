"use client";

import { Send, Sparkles } from "lucide-react";
import { useCallback, useId, useLayoutEffect, useRef, useState } from "react";
import Button from "@/components/ui/Button";
import Textarea from "@/components/ui/Textarea";
import { useSupportPolling } from "@/lib/dev/useSupportPolling";
import DevLoading from "./DevLoading";
import { devJson } from "@/lib/dev/client";
import { formatDateTime } from "@/lib/dev/dashboardFormat";

type Message = { id:string; direction:string; body:string; model:string|null; dedupe_key?:string|null; created_at:string };

type ConversationContext = { id: string; mode: "ai" | "human" };
type Props = { url: string; fallback?: string | null; scrollToBottomOnLoad?: boolean; possibleHandoff?: boolean; manualLabel?: string; onSent?: () => void; onSendingChange?: (sending: boolean) => void };

function ReplyComposer({ conversation, possibleHandoff, label, onSent, onSendingChange }: {
    conversation: ConversationContext; possibleHandoff?: boolean; label: string;
    onSent: () => void; onSendingChange?: (sending: boolean) => void;
}) {
    const inputId = useId();
    const [reply, setReply] = useState("");
    const [sending, setSending] = useState(false);
    const [error, setError] = useState("");
    const [requestId, setRequestId] = useState<string | null>(null);
    const needsTakeover = conversation.mode === "ai";
    async function sendReply() {
        if (!reply.trim() || sending) return;
        const id = requestId || window.crypto.randomUUID();
        setRequestId(id);
        setError("");
        setSending(true);
        onSendingChange?.(true);
        try {
            if (needsTakeover && !possibleHandoff) {
                await devJson("/api/dev/support", {
                    method: "POST",
                    body: JSON.stringify({ action: "set_conversation_mode", id: conversation.id, mode: "human" }),
                });
            }
            await devJson("/api/dev/support/drafts", {
                method: "POST",
                body: JSON.stringify({
                    id: conversation.id, action: "send_human_message", text: reply.trim(), requestId: id,
                    ...(needsTakeover && possibleHandoff ? { possibleHandoff: true } : {}),
                }),
            });
            setReply("");
            setRequestId(null);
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
            <label htmlFor={inputId} className="mb-2 block text-sm panel-type-sm font-medium">{label}</label>
            <Textarea id={inputId} value={reply} maxLength={8000} rows={4} disabled={sending}
                placeholder="Digite sua resposta..."
                className="w-full resize-y rounded-lg panel-radius-card border panel-control-border border-[#e2e5e9] bg-white p-3 text-sm panel-type-sm focus:border-[#d93d00] focus:outline-none"
                onChange={event => { setReply(event.target.value); setRequestId(null); }} />
        </div>
        {error && <p role="alert" className="text-sm panel-type-sm text-red-700">{error}</p>}
        <Button leftIcon={<Send size={16} aria-hidden="true" />} loading={sending} disabled={!reply.trim() || sending}
            onClick={() => void sendReply()}>{needsTakeover ? "Assumir e enviar" : "Enviar mensagem"}</Button>
    </div>;
}

function scrollParent(element: HTMLDivElement | null) {
    for (let parent = element?.parentElement; parent; parent = parent.parentElement) {
        if (/auto|scroll/.test(getComputedStyle(parent).overflowY)) return parent;
    }
    return null;
}

export default function SupportConversation({url,fallback,scrollToBottomOnLoad=false,possibleHandoff,manualLabel="Resposta",onSent,onSendingChange}: Props) {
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
            setConversation(result.conversation);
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
    const visible = messages.length ? messages : fallback ? [{id:"fallback",direction:"inbound",body:fallback,model:null,created_at:""}] : [];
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
                        <p className="whitespace-pre-wrap break-words [overflow-wrap:anywhere] text-[#1d1d1d]">{message.body}</p>
                        {message.created_at && <time dateTime={message.created_at} className="mt-1 block text-right text-[11px] leading-4 text-[#626973]">{formatDateTime(message.created_at)}</time>}
                    </div>
                </div>
            </div>;
        }) : <p className="py-5 text-center text-sm panel-type-sm text-gray-500 panel-text-secondary">Nenhuma mensagem registrada.</p>}
        </div>
        {conversation && <ReplyComposer key={conversation.id} conversation={conversation}
            possibleHandoff={possibleHandoff} label={manualLabel} onSendingChange={onSendingChange}
            onSent={() => { setRevision(value => value + 1); onSent?.(); }} />}
    </div>;
}
