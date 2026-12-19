"use client";

import { useEffect, useRef, useState } from "react";
import { Store, RotateCcw, SendHorizontal, Crown, ArrowDownLeft, CheckCheck, ShieldCheck } from "lucide-react";
import Badge from "@/components/ui/Badge";
import { PanelIcon } from "@/components/ui/PanelIcon";
import Button from "@/components/ui/Button";
import Input from "@/components/ui/Input";
import Switch from "@/components/ui/Switch";
import { IA_PLUS_WHATSAPP_ORDERING } from "@/lib/addons/products";
import type { WhatsAppDemoMessage } from "@/lib/services/whatsappAutomation";

type Reply = { messages: WhatsAppDemoMessage[]; handedOff: boolean };
type ChatMessage = WhatsAppDemoMessage & { incoming: boolean; time: string };
type Props = {
    name: string;
    logoUrl?: string | null;
    initialAiEnabled?: boolean;
    showAiToggle?: boolean;
    suggestions?: string[];
    sendMessage: (input: { sessionId: string; text: string; aiEnabled: boolean }) => Promise<Reply>;
};

const starterMessages = ["Quero ver o cardápio", "Qual o horário de atendimento?", "Quero fazer um pedido"];

function timeNow() {
    return new Date().toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });
}

// WhatsApp uses single asterisks for bold; also accept Markdown double asterisks.
function renderChatText(text: string) {
    return text.split(/(\*\*[^*\r\n]+\*\*|\*[^*\r\n]+\*)/g).map((part, index) => {
        if (/^\*\*[^*\r\n]+\*\*$/.test(part)) return <strong key={index} className="font-bold">{part.slice(2, -2)}</strong>;
        if (/^\*[^*\r\n]+\*$/.test(part)) return <strong key={index} className="font-bold">{part.slice(1, -1)}</strong>;
        return part;
    });
}

export default function WhatsAppTestChat({ name, logoUrl, initialAiEnabled = false, showAiToggle = true, suggestions = starterMessages, sendMessage }: Props) {
    const [failedLogo, setFailedLogo] = useState<string | null>(null);
    const [aiEnabled, setAiEnabled] = useState(initialAiEnabled);
    const [messages, setMessages] = useState<ChatMessage[]>([]);
    const [text, setText] = useState("");
    const [pending, setPending] = useState(false);
    const [handedOff, setHandedOff] = useState(false);
    const [error, setError] = useState("");
    const sessionId = useRef("");
    const inFlight = useRef(false);
    const field = useRef<HTMLInputElement>(null);
    const scroll = useRef<HTMLDivElement>(null);

    useEffect(() => {
        if (scroll.current) scroll.current.scrollTop = messages.length ? scroll.current.scrollHeight : 0;
    }, [messages, pending]);

    async function send(value: string) {
        const trimmed = value.trim();
        if (!trimmed || inFlight.current || handedOff) return;
        inFlight.current = true;
        setPending(true);
        setError("");
        if (!sessionId.current) sessionId.current = window.crypto.randomUUID();
        const time = timeNow();
        setMessages(previous => [...previous, { text: trimmed, incoming: false, time }]);
        setText("");
        try {
            const result = await sendMessage({ sessionId: sessionId.current, text: trimmed, aiEnabled: showAiToggle ? aiEnabled : true });
            setMessages(previous => [...previous, ...result.messages.map(message => ({ ...message, incoming: true, time: timeNow() }))]);
            setHandedOff(result.handedOff);
        } catch (caught) {
            setError(caught instanceof Error ? caught.message : "Não foi possível enviar.");
            setText(trimmed);
            setMessages(previous => previous.slice(0, -1));
        } finally {
            inFlight.current = false;
            setPending(false);
        }
    }

    function reset() {
        sessionId.current = "";
        setMessages([]);
        setText("");
        setError("");
        setHandedOff(false);
    }

    return <div className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-[10px] border border-[#d7e1db] bg-white">
        <div className="flex shrink-0 items-center justify-between gap-2 bg-[#075e54] px-3 py-2.5 text-white">
            <div className="flex min-w-0 items-center gap-3">
                <div className="flex h-10 w-10 shrink-0 items-center justify-center overflow-hidden rounded-full bg-white/15">
                    {logoUrl && failedLogo !== logoUrl ? <img src={logoUrl} alt="" className="h-full w-full object-cover" onError={() => setFailedLogo(logoUrl)} /> : <PanelIcon icon={Store} iconSize={22} aria-hidden="true" />}
                </div>
                <div className="min-w-0"><p className="truncate text-sm font-semibold !text-white">{name}</p>
                    <p className="text-xs !text-white/90">{pending ? "Digitando…" : "Teste do robô"}</p></div>
            </div>
            <button type="button" aria-label="Reiniciar conversa" title="Reiniciar conversa" disabled={pending} onClick={reset}
                className="flex size-10 shrink-0 cursor-pointer items-center justify-center rounded-full bg-white/10 transition-colors hover:bg-white/20 disabled:opacity-50"><PanelIcon icon={RotateCcw} iconSize={18} /></button>
        </div>
        {showAiToggle && <div className="flex shrink-0 items-center justify-between gap-3 border-b border-[#e2e5e9] bg-white px-4 py-3">
            <div className="flex flex-wrap items-center gap-2 text-sm font-medium text-[color:var(--panel-text)]">
                {IA_PLUS_WHATSAPP_ORDERING.title}
                <Badge variant="orange" icon={Crown} className="whitespace-nowrap">iMenu Plus</Badge>
            </div>
            <Switch aria-label={IA_PLUS_WHATSAPP_ORDERING.title} checked={aiEnabled} disabled={pending} onClick={() => setAiEnabled(value => !value)} />
        </div>}
        <div ref={scroll} role="log" aria-label="Conversa de teste"
            className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto bg-[#efeae2] p-3"
            style={{ backgroundImage: "radial-gradient(#dbd4c980 1px, transparent 1px)", backgroundSize: "18px 18px" }}>
            <div className="mx-auto flex w-fit items-center gap-1.5 rounded-lg bg-[#fff6d9] px-2.5 py-1.5 text-xs leading-4 text-[#625428]">
                <PanelIcon icon={ShieldCheck} iconSize={15} className="shrink-0" />
                Ambiente de teste. Nenhum pedido ou mensagem real será enviado.
            </div>
            {!messages.length && suggestions.length > 0 && (
                <div className="my-auto flex shrink-0 flex-col items-start gap-2 py-1">
                    <p className="mb-0.5 rounded-lg rounded-tl-none bg-white px-3 py-2.5 text-sm text-[#172321] shadow-sm">
                        Escolha uma pergunta ou escreva a sua.
                    </p>
                    {suggestions.map(suggestion => (
                        <button key={suggestion} type="button"
                            className="flex min-h-11 max-w-full cursor-pointer items-center gap-2 self-end rounded-xl rounded-br-sm bg-[#dcf8d6] px-3 py-2 text-left text-sm font-medium text-[#075e54] shadow-sm transition-colors hover:bg-[#c9f3c0] focus-visible:outline-2 focus-visible:outline-[#075e54]"
                            onClick={() => {
                                setText(suggestion);
                                field.current?.focus({ preventScroll: true });
                            }}>
                            <PanelIcon icon={ArrowDownLeft} iconSize={16} className="shrink-0" />
                            {suggestion}
                        </button>
                    ))}
                </div>
            )}
            {messages.map((message, index) => <div key={index} className={`flex shrink-0 animate-fadeUp motion-reduce:!animate-none ${message.incoming ? "justify-start" : "justify-end"}`}>
                <div className={`max-w-[88%] overflow-hidden rounded-lg px-3 py-2 text-sm text-[#172321] shadow-sm ${message.incoming ? "rounded-tl-none bg-white" : "rounded-tr-none bg-[#d9fdd3]"}`}>
                    <p className="whitespace-pre-wrap break-words !text-[#172321]">{renderChatText(message.text)}</p>
                    {message.options && <div className="mt-2 divide-y divide-[#e2e5e9] border-t border-[#e2e5e9]">
                        {message.options.map(option => <button key={option.rowId} type="button" disabled={pending || handedOff} onClick={() => void send(option.title)}
                            className="block w-full cursor-pointer py-2 text-center text-sm font-medium text-[#087f6d] hover:bg-[#f0f9f5] disabled:opacity-50">{option.title}</button>)}
                    </div>}
                    <div className="mt-1 flex items-center justify-end gap-1 text-[11px] text-[#52636b]">{message.time}{!message.incoming && <PanelIcon icon={CheckCheck} iconSize={14} className="text-[#16759e]" />}</div>
                </div>
            </div>)}
            {pending && <div role="status" className="flex w-fit gap-1 rounded-lg rounded-tl-none bg-white px-4 py-3 shadow-sm">
                <span className="sr-only">Digitando...</span>
                {[0, 1, 2].map(i => <span key={i} className="size-1.5 rounded-full bg-[#667781] motion-safe:animate-bounce"
                    style={{ animationDelay: i * .12 + "s" }} />)}
            </div>}
            {handedOff && <p className="text-center text-xs text-[#625f58]">Atendimento humano solicitado no teste. Reinicie a conversa para testar novamente.</p>}
        </div>
        {error && <p role="alert" className="bg-white px-4 py-2 text-xs text-red-600">{error}</p>}
        <form className="flex shrink-0 items-center gap-2 bg-[#efeae2] px-2.5 pb-2.5 pt-1" onSubmit={event => { event.preventDefault(); void send(text); }}>
            <div className="min-w-0 flex-1"><Input ref={field} aria-label="Mensagem" placeholder="Digite uma mensagem" className="!rounded-full !border-transparent !bg-white !text-[#172321] shadow-sm focus:!border-[#008069]" value={text} maxLength={2000}
                disabled={pending || handedOff} onChange={event => setText(event.target.value)} /></div>
            <Button type="submit" aria-label="Enviar mensagem" iconOnly leftIcon={<PanelIcon icon={SendHorizontal} />} disabled={pending || handedOff || !text.trim()} className="!rounded-full !bg-[#008069] hover:!bg-[#006f5b]" />
        </form>
    </div>;
}
