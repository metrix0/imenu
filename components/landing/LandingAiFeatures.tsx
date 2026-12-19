import Image from "next/image";
import { ArrowRight, Check, FileText, Image as ImageIcon, Link2, ScanLine, ShoppingBag, Sparkles } from "lucide-react";
import { PanelIcon } from "@/components/ui/PanelIcon";
import { IA_PLUS_BENEFITS } from "@/lib/addons/products";

export const LANDING_AI_FEATURES = [
    { id: "scan", title: "Scan de Cardápio com IA", description: "Transforme fotos, PDFs e links no seu cardápio digital em segundos.", icon: ScanLine },
    ...IA_PLUS_BENEFITS.filter(benefit => benefit.id === "assistant" || benefit.id === "sales" || benefit.id === "whatsapp_ai").map(benefit => ({
        ...benefit,
        description: benefit.id === "assistant"
            ? "Crie fotos, melhore descrições e organize qualquer configuração com IA."
            : benefit.id === "sales"
                ? "Analise suas vendas e receba recomendações com aplicação automática."
                : "Responda dúvidas e finalize pedidos automaticamente pelo WhatsApp com IA.",
    })),
] as const;

export function LandingAiIllustration({ feature }: { feature: string }) {
    const tile = "flex size-9 items-center justify-center rounded-lg border border-white/90 bg-white text-brand shadow-sm";
    const panel = "rounded-xl border border-[#eadfd9] bg-white p-3 shadow-[0_8px_22px_-12px_rgba(100,45,20,0.28)]";
    return (
        <div aria-hidden="true" className="relative flex h-44 items-center justify-center overflow-hidden rounded-xl bg-gradient-to-br from-[#fff0e7] via-[#fff8f4] to-[#ffe1cf] px-3">
            {feature === "scan" ? (
                <div className="flex w-full max-w-64 items-center justify-center gap-3">
                    <div className="grid shrink-0 grid-cols-1 gap-1.5">
                        <span className={tile}><PanelIcon icon={ImageIcon} iconSize={18} /></span>
                        <span className={tile}><PanelIcon icon={FileText} iconSize={18} /></span>
                        <span className={tile}><PanelIcon icon={Link2} iconSize={18} /></span>
                    </div>
                    <PanelIcon icon={ArrowRight} iconSize={21} className="shrink-0 text-brand" />
                    <div className={panel + " w-36 min-w-0"}>
                        <div className="mb-2 flex items-center gap-1.5 text-xs font-bold text-[color:var(--panel-text)]"><PanelIcon icon={Check} iconSize={13} className="text-green" /> Cardápio</div>
                        {[0, 1, 2].map(i => <div key={i} className="mb-1.5 flex items-center gap-1.5 last:mb-0"><span className="size-5 shrink-0 rounded bg-[#ffe2d2]" /><span className="h-1.5 flex-1 rounded-full bg-[var(--panel-border)]" /><span className="h-1.5 w-4 rounded-full bg-brand/40" /></div>)}
                    </div>
                </div>
            ) : feature === "assistant" ? (
                <div className="w-full max-w-60 space-y-2">
                    <div className="ml-5 rounded-xl rounded-br-sm bg-brand px-3 py-2 text-xs leading-4 font-medium text-white">Melhore a descrição da pizza</div>
                    <div className={panel + " mr-4 flex items-center gap-2"}>
                        <Image src="/images/menu-examples/pizza-de-exemplo.webp" alt="" width={48} height={48} className="size-12 shrink-0 rounded-lg object-cover" />
                        <div className="min-w-0"><div className="mb-1 flex items-center gap-1 text-xs font-bold text-brand"><PanelIcon icon={Sparkles} iconSize={13} /> Sugestão IA</div><p className="text-[11px] leading-4 text-[color:var(--panel-text)]">Massa crocante e queijo derretido...</p></div>
                    </div>
                </div>
            ) : feature === "sales" ? (
                <div className={panel + " w-full max-w-52"}>
                    <div className="mb-2 flex items-center gap-2 text-xs font-bold text-[color:var(--panel-text)]"><span className="text-brand"><PanelIcon icon={Sparkles} iconSize={15} /></span> Oportunidades de venda</div>
                    <div className="space-y-2">
                        {["Melhorar fotos", "Criar combos", "Revisar preços"].map((label, i) => <div key={label} className="flex items-center gap-2 rounded-md bg-[#fff6f0] px-2 py-1.5"><span className="flex size-5 shrink-0 items-center justify-center rounded-full bg-white text-[10px] font-bold text-brand">{i + 1}</span><span className="text-xs font-medium text-[color:var(--panel-text)]">{label}</span></div>)}
                    </div>
                </div>
            ) : (
                <div className="w-full max-w-60 space-y-2">
                    <div className="mr-5 rounded-xl rounded-bl-sm bg-white px-3 py-2 text-xs text-[color:var(--panel-text)] shadow-sm">Quero uma pizza de calabresa!</div>
                    <div className="ml-6 rounded-xl rounded-br-sm bg-[#dcfce7] px-3 py-2 text-xs leading-4 text-[#166534]">Claro! Qual tamanho você prefere?</div>
                    <div className={panel + " mx-auto flex w-fit items-center gap-2 !px-3 !py-2 text-xs font-semibold text-[color:var(--panel-text)]"}><PanelIcon icon={ShoppingBag} iconSize={16} className="text-green" /> Pedido pelo WhatsApp <PanelIcon icon={Check} iconSize={13} className="text-green" /></div>
                </div>
            )}
        </div>
    );
}
