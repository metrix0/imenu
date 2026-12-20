"use client";

import type { ReactNode } from "react";
import Image from "next/image";
import { ArrowRight, CalendarClock, ShoppingCart, UserRoundCheck, MessageCircle, Paperclip, Bot } from "lucide-react";
import Card from "@/components/ui/Card";
import Button from "@/components/ui/Button";
import { PanelIcon } from "@/components/ui/PanelIcon";
import { IA_PLUS_PRICE_LABEL } from "@/lib/addons/products";

const presets = {
    marketing: {
        title: "Venda mais para quem já conhece seu restaurante",
        description: "Transforme carrinhos abandonados e clientes inativos em oportunidades de venda. O iMenu envia as mensagens automaticamente pelo WhatsApp.",
        benefits: [
            { icon: ShoppingCart, title: "Recupere vendas perdidas", description: "Incentive a conclusão de pedidos abandonados, com a imagem do produto quando disponível." },
            { icon: UserRoundCheck, title: "Traga clientes de volta", description: "Reative quem está há dias sem comprar, com cupons ou promoções opcionais." },
            { icon: CalendarClock, title: "Incentive compras recorrentes", description: "Aproveite os hábitos de compra para lembrar seus clientes no momento certo." },
        ],
        footerTitle: "Menos trabalho, mais oportunidades:",
        footer: "personalize mensagens e ofertas e acompanhe os envios.",
    },
    conversas: {
        title: "Centralize o atendimento aos seus clientes",
        description: "Acompanhe e responda às conversas do WhatsApp em um só lugar, direto pelo painel do iMenu.",
        benefits: [
            { icon: MessageCircle, title: "Todas as conversas em um só lugar", description: "Organize seus atendimentos e consulte o histórico de mensagens dos últimos 60 dias." },
            { icon: Paperclip, title: "Envie mensagens e anexos", description: "Troque textos, imagens e arquivos com seus clientes. Anexos ficam disponíveis por 3 dias." },
            { icon: Bot, title: "Alterne entre robô e atendimento humano", description: "Assuma uma conversa quando precisar e devolva o atendimento ao robô." },
        ],
        footerTitle: "Mais praticidade no atendimento:",
        footer: "acompanhe as mensagens sem sair do painel.",
    },
} as const;

export default function PlusFeaturePaywall({ feature, children, onUpgrade, locked = true, showOffer = true, secondaryAction, className = "", contentClassName = "" }: {
    feature: keyof typeof presets;
    children: ReactNode;
    onUpgrade: () => void;
    locked?: boolean;
    showOffer?: boolean;
    secondaryAction?: ReactNode;
    className?: string;
    contentClassName?: string;
}) {
    const { title, description, benefits, footerTitle, footer } = presets[feature];
    return (
        <div className={`relative grid ${className}`}>
            <div inert={locked} aria-hidden={locked} data-plus-preview={locked ? "true" : undefined}
                className={`col-start-1 row-start-1 min-w-0 min-h-0 ${contentClassName} ${locked ? "pointer-events-none select-none opacity-30 saturate-50" : ""}`}>
                {children}
            </div>
            {locked && showOffer && (
                <div className="col-start-1 row-start-1 z-10 mt-10 mb-6 flex self-start justify-center px-3 sm:mt-20">
                    <Card className="w-full max-w-2xl overflow-hidden border panel-control-border !border-[#f3d7c7] !p-0 text-left shadow-xl">
                        <div className="border-b border-[#f3d7c7] bg-[linear-gradient(115deg,#fffaf6_0%,#fff1e8_54%,#ffdfca_100%)] p-5 sm:p-7">
                            <div className="relative h-8 w-36 max-w-full">
                                <Image src="/logos/PlusCombinationMarkLogo_Brand.png" alt="iMenu Plus" fill sizes="144px" className="object-contain object-left" />
                            </div>
                            <h2 className="mt-4 text-2xl panel-type-2xl font-bold panel-weight-medium leading-tight text-gray-900 panel-text-primary">{title}</h2>
                            <p className="mt-2 text-sm panel-type-sm leading-6 text-gray-600 panel-text-secondary">{description}</p>
                            <div className="mt-5 flex flex-wrap items-center justify-between gap-3">
                                <div className="flex items-baseline gap-1.5"><strong className="text-3xl font-bold tracking-tight text-gray-900">{IA_PLUS_PRICE_LABEL}</strong><span className="text-xs text-gray-600">/mês</span></div>
                                <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto">
                                    <Button type="button" className="w-full sm:w-auto" onClick={onUpgrade} rightIcon={<PanelIcon icon={ArrowRight} aria-hidden="true" />}>Quero iMenu Plus</Button>
                                    {secondaryAction}
                                </div>
                            </div>
                        </div>
                        <div className="p-5 sm:p-6">
                            <div className="grid gap-2.5">
                                {benefits.map(benefit => (
                                    <div key={benefit.title} className="flex items-start gap-3 rounded-[10px] border border-[#e2e5e9] p-3">
                                        <span className="flex size-10 shrink-0 items-center justify-center rounded-lg panel-radius-card bg-brand/10 text-[#c43700]">
                                            <PanelIcon icon={benefit.icon} iconSize={20} aria-hidden="true" />
                                        </span>
                                        <div>
                                            <h3 className="text-sm panel-type-sm font-semibold panel-weight-medium text-gray-900 panel-text-primary">{benefit.title}</h3>
                                            <p className="mt-1 text-sm panel-type-sm leading-5 text-gray-600 panel-text-secondary">{benefit.description}</p>
                                        </div>
                                    </div>
                                ))}
                            </div>
                            <div className="mt-3 rounded-lg panel-radius-card bg-[#f7f8fa] px-4 py-3">
                                <p className="text-sm panel-type-sm leading-5 text-gray-700"><strong>{footerTitle}</strong> {footer}</p>
                            </div>
                        </div>
                    </Card>
                </div>
            )}
        </div>
    );
}
