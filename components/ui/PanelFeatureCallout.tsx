"use client";

import { useRouter } from "next/navigation";
import Button from "@/components/ui/Button";
import { faFileInvoice } from "@fortawesome/free-solid-svg-icons";
import Card from "@/components/ui/Card";
import { PanelIcon } from "@/components/ui/PanelIcon";
import { Rocket as LucideRocket, Users as LucideUsers, Megaphone as LucideMegaphone, MessagesSquare as LucideMessagesSquare, ArrowRight as LucideArrowRight } from "lucide-react";

const content = {
    conversas: {
        icon: LucideMessagesSquare,
        label: "iMenu Plus",
        title: "Centralize o atendimento com o iMenu Plus",
        description: "Envie e receba mensagens e anexos pelo WhatsApp, acompanhe o histórico dos seus clientes e alterne entre o robô e o atendimento humano.",
        href: "/painel/planos",
        action: "Conhecer o iMenu Plus",
    },
    nfce: {
        icon: faFileInvoice,
        label: "iMenu Plus",
        title: "Emita notas fiscais com o iMenu Plus",
        description: "Tenha emissão ilimitada de NFC-e e baixe os XMLs no histórico de pedidos.",
        href: "/painel/planos",
        action: "Conhecer o iMenu Plus",
    },
    "vendas-ia": {
        icon: LucideRocket,
        label: "Vendas IA",
        title: "Aumente o faturamento em 1 clique",
        description: "A IA analisa suas vendas, compara seu desempenho com mais de 4.000 restaurantes e sugere melhorias que você pode aplicar com 1 clique.",
        href: "/painel/vendas-ia",
        action: "Abrir Vendas IA",
    },
    crm: {
        icon: LucideUsers,
        label: "CRM de clientes",
        title: "Conheça melhor seus clientes",
        description: "Acompanhe o histórico de compras, identifique clientes frequentes e descubra seus hábitos de consumo e produtos favoritos.",
        href: "/painel/clientes",
        action: "Abrir Conversas",
    },
    marketing: {
        icon: LucideMegaphone,
        label: "Automações de Marketing WhatsApp",
        title: "Recuperação de carrinho, mensagens de marketing e mais",
        description: "Com o iMenu Plus, reative clientes, incentive hábitos de compra e recupere carrinhos com mensagens automáticas pelo WhatsApp.",
        href: "/painel/marketing",
        action: "Abrir Marketing",
    },
} as const;

export default function PanelFeatureCallout({ feature }: { feature: keyof typeof content }) {
    const router = useRouter();
    const { icon, label, title, description, href, action } = content[feature];
    return (
        <Card className="overflow-hidden !border-[#f3d7c7] !shadow-none bg-[linear-gradient(115deg,#fffaf6_0%,#fff1e8_54%,#ffdfca_100%)]">
            <div className="flex flex-col gap-5 sm:flex-row sm:items-center sm:justify-between">
                <div className="flex min-w-0 items-start gap-4">
                    <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl panel-radius-card bg-brand/15 text-xl panel-type-xl text-[#c43700]">
                        <PanelIcon icon={icon} />
                    </span>
                    <div className="min-w-0 max-w-2xl">
                        <p className="text-xs panel-type-xs font-semibold panel-weight-medium uppercase tracking-[0.12em] text-[#a82f00]">
                            {label}
                        </p>
                        <h2 className="mt-1 text-lg panel-type-lg font-bold panel-weight-medium text-gray-900 panel-text-primary 2xl:text-xl">
                            {title}
                        </h2>
                        <p className="mt-1 text-sm panel-type-sm leading-6 text-gray-600 panel-text-secondary 2xl:text-base">
                            {description}
                        </p>
                    </div>
                </div>
                <Button
                    type="button"
                    onClick={() => router.push(href)}
                    className="shrink-0"
                    rightIcon={<PanelIcon icon={LucideArrowRight} aria-hidden="true" />}
                >
                    {action}
                </Button>
            </div>
        </Card>
    );
}
