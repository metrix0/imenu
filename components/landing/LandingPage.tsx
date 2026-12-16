"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import Image from "next/image";
import Link from "next/link";
import { ArrowRight, Check, ChevronDown, Clock, Crown, ExternalLink, FileText, Image as ImageIcon, Info, Link2, ScanLine, ShoppingBag, Sparkles, WandSparkles, X } from "lucide-react";
import { PanelIcon } from "@/components/ui/PanelIcon";
import Card from "@/components/ui/Card";
import DataTable from "@/components/ui/DataTable";
import Button from "@/components/ui/Button";
import Badge from "@/components/ui/Badge";
import PanelShortcutPrompt from "@/components/ui/PanelShortcutPrompt";
import Tooltip from "@/components/ui/Tooltip";
import Footer from "@/components/common/Footer";
import SupportButton, {
    SupportButtonRef,
} from "@/components/common/SupportButton";
import BestSellers from "@/components/landing/BestSellers";
import LandingPhoneAnimation from "@/components/landing/LandingPhoneAnimation";
import PublicWhatsAppDemo from "@/components/landing/PublicWhatsAppDemo";
import Modal from "@/components/ui/Modal";
import { IA_PLUS_BENEFITS, IA_PLUS_BONUSES, IA_PLUS_PRICE_LABEL } from "@/lib/addons/products";
import SignupConfirmationHandler from "@/components/auth/SignupConfirmationHandler";
import { useLandingExperiment } from "@/lib/analytics/useLandingExperiment";
import { LANDING_EXPERIMENT, type LandingAssignment } from "@/lib/analytics/landingExperiment";
import "@/app/reveal.css";

const LOGOS = [
    {
        id: 1,
        name: "Restaurante 1",
        src: "/images/Menu_Mockup_Logo_3.png",
        secondSrc: "/images/Menu_Mockup_3.png",
    },
    {
        id: 2,
        name: "Restaurante 2",
        src: "/images/Menu_Mockup_Logo_2.png",
        secondSrc: "/images/Menu_Mockup_2.png",
    },
    {
        id: 3,
        name: "Restaurante 3",
        src: "/images/Menu_Mockup_Logo_1.png",
        secondSrc: "/images/Menu_Mockup_1.png",
    },
];

type ResourceRow = readonly [string, string, string];
const RESOURCE_SECTIONS: readonly { title: string; imenu?: string; competitor?: string; rows: readonly ResourceRow[] }[] = [
    {
        title: "Cardápio Digital Ilimitado",
        imenu: "check",
        competitor: "limited",
        rows: [
            ["Pedidos ilimitados", "checkOnly", "limited"],
            ["Zero Taxas", "zeroFees", "taxed"],
            ["Scanear cardápio com IA", "Grátis", "limited"],
            ["Fotos em Alta qualidade", "check", "limited"],
            ["Vídeos e múltiplas fotos por item no cardápio", "iMenu Plus", "limited"],
            ["Horários de exibição por item do cardápio", "check", "limited"],
            ["Cardápio com Tema Escuro", "iMenu Plus", "limited"],
            ["Cores do cardápio", "iMenu Plus", "-"],
            ["Aplicativo para celular", "check", "limited"],
            ["Impressão dos pedidos", "check", "limited"],
            ["Seu domínio customizado", "check", "limited"],
            ["SEO (automático, mais vendas)", "check", "limited"],
            ["Identidade visual personalizada", "check", "limited"],
            ["Sem marca d'água", "check", "limited"],
            ["Painel para Garçom e Motoboy", "check", "limited"],
            ["Download Cardápio em PDF", "iMenu Plus", "limited"],
        ],
    },
    {
        title: "Pedidos e Delivery",
        rows: [
            ["Robô WhatsApp", "check", "limited"],
            ["Robô WhatsApp mais inteligênte com IA", "iMenu Plus", "limited"],
            ["Alta conversão", "check", "limited"],
            ["Cliente acompanha pedido", "tracking", "limited"],
            ["Agendamento de pedido", "check", "limited"],
            ['Modo "Só trabalho com Encomendas"', "check", "limited"],
            ["Recomendação de Produtos no carrinho (Manual)", "check", "limited"],
            ["Notificações de pedidos", "notification", "limited"],
            ["Atualizar cliente sobre status do pedido via WhatsApp Automaticamente", "plusLink", "limited"],
            ["Recomendação de Produtos no carrinho (Automática)", "iMenu Plus", "limited"],
        ],
    },
    {
        title: "Operação e CRM",
        rows: [
            ["CRM", "check", "limited"],
            ["Inbox Omnichannel: Central de Conversas com IA", "iMenu Plus", "limited"],
            ["Rastreio de hábitos de consumo com IA", "iMenu Plus", "limited"],
            ["Gestor de pedidos (balcão)", "check", "limited"],
            ["Suporte humanizado", "support", "limited"],
            ["Painel Financeiro", "check", "limited"],
            ["Notas Fiscais Ilimitadas", "iMenu Plus", "limited"],
            ["Fechamento de Caixa (entradas e retiradas)", "check", "limited"],
            ["QR Code na mesa", "Grátis", "limited"],
            ["Painel do Garçom", "Grátis", "limited"],
            ["Bugs Corrigidos em 1 dia útil", "check", "limited"],
            ["Modo Vitrine (cardápio sem pedidos)", "check", "limited"],
            ["Dividir Pizza em vários sabores", "check", "limited"],
            ["Solicitação de integrações e funcionalidades", "iMenu Plus", "limited"],
            ["API Aberta", "development", "-"],
        ],
    },
    {
        title: "Marketing e Analytics",
        rows: [
            ["Promoções Avançadas", "check", "limited"],
            ["Cupons de desconto", "check", "limited"],
            ["Fidelidade", "check", "limited"],
            ["Google Analytics Integrado", "check", "limited"],
            ["Pixel Meta (Facebook/Instagram) Integrado", "check", "limited"],
            ["Relatórios e Analytics", "analyticsDetails", "limited"],
            ["Link para WhatsApp e redes", "check", "limited"],
            ["Mensagens de Marketing Automáticas", "iMenu Plus", "limited"],
            ["Planilha de pedidos", "iMenu Plus", "-"],
        ],
    },
    {
        title: "Inteligência Artificial",
        rows: [
            ["Assistente IA: para Melhorar o Cardápio", "assistantLimited", "limited"],
            ["Análise avançada com IA", "iMenu Plus", "limited"],
            ["Geração de imagens com IA", "assistantLimited", "limited"],
        ],
    },
];

const LANDING_AI_FEATURES = [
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

function LandingAiIllustration({ feature }: { feature: string }) {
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

const FREE_PLAN_FEATURES = [
    "Cardápio digital completo",
    "Pedidos delivery ilimitados",
    "Robô WhatsApp",
    "QR Code Mesa e Painel Garçom",
    "Modo Vitrine",
    "Cupons e relatórios",
    "Assistente IA com uso gratuito limitado",
    "Pedidos agendados e encomendas",
    "Gestão de pedidos no balcão",
    "Impressão de pedidos",
    "Painel financeiro e fechamento de caixa",
    "Google Analytics e Pixel Meta",
] as const;

const LANDING_HERO_PRIMARY_BUTTON =
    "!min-h-12 !rounded-lg !border !border-[#d93d00] !bg-[#d93d00] !px-6 !py-[13px] !text-base !leading-5 !font-medium !whitespace-nowrap !text-white !shadow-none hover:!border-[#c43700] hover:!bg-[#c43700] focus:!ring-[#d93d00]";
const LANDING_HERO_SECONDARY_BUTTON =
    "!min-h-12 !rounded-lg !border !border-[#e2e5e9] !bg-white !px-6 !py-[13px] !text-base !leading-5 !font-medium !whitespace-nowrap !text-[#1d1d1d] !shadow-none hover:!bg-[#f1f3f5] focus:!ring-[#d93d00]";
const PANEL_LOGIN_CLICK_COUNT_KEY = "imenu:landing-panel-login-clicks";
const PANEL_AUTO_REDIRECT_KEY = "imenu:landing-panel-auto-redirect";
const PANEL_PROMPT_DISMISSED_KEY = "imenu:landing-panel-prompt-dismissed";
const PANEL_PROMPT_CLICK_THRESHOLD = 2;

function ResourceAvailabilityLabel({ kind, label }: { kind: "free" | "limited" | "taxed"; label?: string }) {
    const free = kind === "free";

    return (
        <Badge variant={free ? "success" : "danger"} icon={free ? Check : X} className="max-w-full whitespace-normal text-center">
            {label ?? (free ? "Grátis" : kind === "taxed" ? "Pago ou taxado" : "Pago ou limitado")}
        </Badge>
    );
}

function ResourceImenuValue({ value }: { value?: string }) {
    if (!value) return null;

    if (value === "check" || value === "checkOnly" || value === "Grátis") {
        return <ResourceAvailabilityLabel kind="free" />;
    }
    if (value === "zeroFees") {
        return (
            <Tooltip text="Sem taxa por transação. O Pix Online tem taxa de 0,99% por pedido." showOnClick>
                <button type="button" aria-label="Detalhes da taxa do Pix Online" className="cursor-help">
                    <Badge variant="success" icon={Check}>
                        Grátis
                        <PanelIcon icon={Info} iconSize={13} className="shrink-0" aria-hidden="true" />
                    </Badge>
                </button>
            </Tooltip>
        );
    }
    if (value === "tracking") return <ResourceAvailabilityLabel kind="free" label="Grátis (Página e WhatsApp)" />;
    if (value === "notification") return <ResourceAvailabilityLabel kind="free" label="No seu e do cliente (WhatsApp/Painel)" />;
    if (value === "support") return <ResourceAvailabilityLabel kind="free" label="Todos os dias" />;
    if (value === "analyticsDetails") return <ResourceAvailabilityLabel kind="free" label="Cliques, visualizações do cardápio, valor médio do carrinho e origem dos acessos" />;
    if (value === "assistantLimited") return <ResourceAvailabilityLabel kind="free" label="Grátis, com limites" />;
    if (value === "plusLink" || value === "iMenu Plus") {
        return (
            <a href="#planos" className="inline-flex rounded-full focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand" aria-label="Conhecer o iMenu Plus">
                <Badge variant="brand" icon={Crown}>
                    iMenu Plus
                    <PanelIcon icon={ExternalLink} iconSize={12} aria-hidden="true" />
                </Badge>
            </a>
        );
    }
    if (value === "development") {
        return (
            <Tooltip text="Funcionalidade em desenvolvimento." color="bg-orange" showOnClick>
                <span role="img" aria-label="Em desenvolvimento" className="inline-flex cursor-help items-center justify-center">
                    <PanelIcon icon={Clock} className="text-orange" aria-hidden="true" />
                </span>
            </Tooltip>
        );
    }
    return value;
}

function ResourceCompetitorValue({ value }: { value?: string }) {
    if (value === "limited") return <ResourceAvailabilityLabel kind="limited" />;
    if (value === "taxed") return <ResourceAvailabilityLabel kind="taxed" />;
    return value ?? null;
}

export default function LandingPage({ assignment }: { assignment: LandingAssignment | null }) {
    const router = useRouter();
    const supportBtnRef = useRef<SupportButtonRef>(null);
    const { variant: heroVariant, attach: heroExperimentRef } = useLandingExperiment(assignment);
    const [selected, setSelected] = useState(1);
    const [autoRotate, setAutoRotate] = useState(true);
    const [loading, setLoading] = useState(true);
    const [showPanelShortcutPrompt, setShowPanelShortcutPrompt] = useState(false);
    const [testOpen, setTestOpen] = useState(false);

    useEffect(() => {
        try {
            if (new URLSearchParams(window.location.search).get("testar-robo") === "1") return;
            if (window.localStorage.getItem(PANEL_AUTO_REDIRECT_KEY) === "true") {
                router.replace("/painel");
                return;
            }

            const clickCount = Number.parseInt(
                window.localStorage.getItem(PANEL_LOGIN_CLICK_COUNT_KEY) || "0",
                10
            );
            const dismissed =
                window.localStorage.getItem(PANEL_PROMPT_DISMISSED_KEY) === "true";

            if (clickCount >= PANEL_PROMPT_CLICK_THRESHOLD && !dismissed) {
                setShowPanelShortcutPrompt(true);
            }
        } catch {
            // Browser storage can be unavailable; normal landing behavior still works.
        }
    }, [router]);

    const handlePanelLogin = () => {
        try {
            const currentCount = Number.parseInt(
                window.localStorage.getItem(PANEL_LOGIN_CLICK_COUNT_KEY) || "0",
                10
            );
            window.localStorage.setItem(
                PANEL_LOGIN_CLICK_COUNT_KEY,
                String(Number.isFinite(currentCount) ? currentCount + 1 : 1)
            );
        } catch {
            // Browser storage can be unavailable; navigation should still work.
        }

        router.push("/painel");
    };

    const handleEnablePanelShortcut = () => {
        try {
            window.localStorage.setItem(PANEL_AUTO_REDIRECT_KEY, "true");
        } catch {
            // Browser storage can be unavailable; continue to the panel anyway.
        }

        setShowPanelShortcutPrompt(false);
        router.push("/painel");
    };

    const handleDismissPanelShortcut = () => {
        try {
            window.localStorage.setItem(PANEL_PROMPT_DISMISSED_KEY, "true");
        } catch {
            // Browser storage can be unavailable; closing the prompt still works.
        }

        setShowPanelShortcutPrompt(false);
    };

    useEffect(() => {
        const timer = window.setTimeout(() => setLoading(false), 1000);
        return () => window.clearTimeout(timer);
    }, []);

    useEffect(() => {
        if (loading || new URLSearchParams(window.location.search).get("testar-robo") !== "1") return;
        document.getElementById("testar-robo")?.scrollIntoView({ block: "center", behavior: "instant" });
        const frame = window.requestAnimationFrame(() => setTestOpen(true));
        return () => window.cancelAnimationFrame(frame);
    }, [loading]);

    function closeTest() {
        setTestOpen(false);
        const url = new URL(window.location.href);
        if (url.searchParams.has("testar-robo")) {
            url.searchParams.delete("testar-robo");
            window.history.replaceState(window.history.state, "", url.pathname + url.search + url.hash);
        }
    }

    useEffect(() => {
        document.title = "iMenu - Cardápio Digital";
    }, []);

    useEffect(() => {
        const elements = document.querySelectorAll(".reveal");
        const observer = new IntersectionObserver(
            (entries) => {
                entries.forEach((entry) => {
                    if (entry.isIntersecting) {
                        entry.target.classList.add("visible");
                        observer.unobserve(entry.target);
                    }
                });
            },
            { threshold: 0.1 }
        );

        elements.forEach((element) => observer.observe(element));
        return () => observer.disconnect();
    }, []);

    useEffect(() => {
        LOGOS.forEach((logo) => {
            const image = new window.Image();
            image.src = logo.secondSrc;
        });
    }, []);

    useEffect(() => {
        if (!autoRotate) return;

        const timer = window.setInterval(() => {
            setSelected((current) => {
                const index = LOGOS.findIndex((logo) => logo.id === current);
                return LOGOS[(index + 1) % LOGOS.length].id;
            });
        }, 4500);

        return () => window.clearInterval(timer);
    }, [autoRotate]);

    return (
        <div className="isolate w-full max-w-screen overflow-x-clip">
            <SignupConfirmationHandler />
            <header className={`flex w-full flex-col items-center justify-between gap-4 border-[var(--panel-border)] bg-white px-8 py-7 md:flex-row md:gap-0 md:py-5 min-[1400px]:px-12 min-[1400px]:py-6 2xl:px-16 2xl:py-8 ${heroVariant === "A" ? "max-[359px]:pb-0" : ""}`}>
                <div className="flex items-center gap-2 text-xl font-bold text-brand">
                    <Image
                        src="/logos/CombinationMarkLogo_Brand.png"
                        alt="iMenu Logo"
                        width={200}
                        height={42}
                        className="h-6 w-auto cursor-pointer md:ml-4 min-[1400px]:ml-6 min-[1400px]:h-8 2xl:ml-8 2xl:h-10"
                        onClick={() => router.push("#")}
                    />
                </div>

                <nav className="z-30 hidden items-center gap-8 md:flex text-[13px] font-medium md:z-auto min-[1400px]:gap-10 2xl:gap-11">
                    <a
                        href="#"
                        className="hidden !text-[13px] !font-medium text-[color:var(--panel-muted)] transition-colors hover:text-[#1d1d1d] md:block"
                    >
                        Home
                    </a>
                    <a
                        href="#recursos"
                        className="hidden !text-[13px] !font-medium text-[color:var(--panel-muted)] transition-colors hover:text-[#1d1d1d] md:block"
                    >
                        Recursos
                    </a>
                    <a
                        href="#planos"
                        className="hidden !text-[13px] !font-medium text-[color:var(--panel-muted)] transition-colors hover:text-[#1d1d1d] md:block"
                    >
                        Planos
                    </a>

                    <div className="hidden h-6 w-px bg-[var(--panel-border)] md:block min-[1400px]:h-7 2xl:h-8" />

                    <div className="hidden items-center gap-2 md:flex">
                        <div className="relative z-50">
                            <Button
                                variant="secondary"
                                onClick={handlePanelLogin}
                            >
                                Entrar no Painel
                            </Button>
                            <PanelShortcutPrompt
                                open={showPanelShortcutPrompt}
                                onAccept={handleEnablePanelShortcut}
                                onDismiss={handleDismissPanelShortcut}
                                className="right-0 hidden md:block"
                            />
                        </div>

                        <Button
                            onClick={() => router.push("/restaurante/registrar")}
                        >
                            {LANDING_EXPERIMENT.variants[heroVariant]}
                        </Button>
                    </div>
                </nav>
            </header>

            <section className="relative mx-auto grid h-full grid-cols-1 gap-0 px-6 pb-6 md:gap-10 text-center md:h-[89svh] md:grid-cols-2 md:px-15 md:py-20 md:text-left min-[1400px]:gap-14 min-[1400px]:px-20 2xl:max-w-[1920px] 2xl:px-24">
                <div className="flex min-w-0 flex-col justify-start md:justify-center">
                    <div className="flex items-center justify-center md:hidden">
                        <div className={`relative top-0 z-1 h-[min(48svh,400px)] w-full max-w-[400px] overflow-hidden ${heroVariant === "A" ? "max-[359px]:h-[min(44svh,320px)]" : ""}`}>
                            <LandingPhoneAnimation />
                        </div>
                    </div>

                    {heroVariant === "B" ? (
                    <h1 ref={heroExperimentRef} className="mt-4 mb-2 text-2xl leading-tight font-extrabold text-text md:-mt-4 md:text-5xl min-[1400px]:text-[3.5rem] 2xl:text-[4rem]" style={{ containerType: "inline-size" }}>
                        {LANDING_EXPERIMENT.headlines.B[0]}
                        <br />
                        <span className="text-brand" style={{ fontSize: "min(0.85em, 7.5cqw)" }}>{LANDING_EXPERIMENT.headlines.B[1]}</span>
                    </h1>
                    ) : (
                    <h1 ref={heroExperimentRef} className="mt-4 mb-2 text-[clamp(1.25rem,6.25vw,1.5rem)] leading-tight font-extrabold text-text md:-mt-4 md:text-[clamp(1.5rem,3.375vw,3rem)] min-[1400px]:text-[3.5rem] 2xl:text-[4rem]">
                        O novo Cardápio Digital
                        <br />
                        <span className="text-brand">100% Gratuito</span>
                    </h1>
                    )}
                    <h2 className={`mt-2 leading-normal text-[color:var(--panel-muted)] md:mt-0 md:leading-7 min-[1400px]:text-lg min-[1400px]:leading-8 2xl:text-[1.4rem] ${heroVariant === "A" ? "max-[359px]:text-sm" : ""}`}>
                        Cardápio digital para Restaurantes e Delivery. Pronto em 3
                        minutos com{" "}
                        <Tooltip
                            text="Nossa IA lê fotos, PDFs e links de cardápios e gera seu cardápio em segundos!"
                            position="top"
                        >
                            <u className="cursor-pointer">
                                <span className="md:hidden">IA</span>
                                <span className="hidden md:inline">Inteligência Artificial</span>
                            </u>
                        </Tooltip>.
                    </h2>
                    <div className="mt-5 hidden flex-nowrap items-center gap-x-2.5 text-base leading-normal font-normal whitespace-nowrap text-[color:var(--panel-muted)] md:flex md:leading-7 md:max-lg:gap-x-1.5 md:max-lg:text-xs min-[1400px]:text-lg min-[1400px]:leading-[1.6]">
                        {["Grátis", "Sem cartão", "Sem limites de Pedidos", "Sem taxas"].map((benefit) => (
                            <span key={benefit} className={`${benefit === "Sem cartão" ? "hidden xl:inline-flex" : "inline-flex"} items-center gap-[0.25em]`}>
                                <PanelIcon icon={Check} iconSize="1.25em" style={{ strokeWidth: 2.5 }} className="shrink-0 text-green" />
                                {benefit}
                            </span>
                        ))}
                    </div>

                    <div className="mt-5 flex flex-col items-center md:mt-6 md:items-start min-[1400px]:mt-8 2xl:mt-9">
                        <div className={`flex w-full flex-row flex-nowrap items-center justify-center md:w-auto md:justify-start min-[1400px]:gap-5 2xl:gap-6 ${heroVariant === "B" ? "gap-2 lg:gap-4" : "gap-2 md:gap-4"}`}>
                            <Button
                                onClick={() => router.push("/restaurante/registrar")}
                                className={`${heroVariant === "B" ? LANDING_HERO_PRIMARY_BUTTON.replace("!px-6", "!px-3 lg:!px-6") : LANDING_HERO_PRIMARY_BUTTON} max-md:!px-3 max-md:!text-sm`}
                            >
                                {LANDING_EXPERIMENT.variants[heroVariant]}
                            </Button>
                            <div className="relative">
                                <Button
                                    variant="secondary"
                                    onClick={handlePanelLogin}
                                    className={`${heroVariant === "B" ? LANDING_HERO_SECONDARY_BUTTON.replace("!px-6", "!px-3 lg:!px-6") : LANDING_HERO_SECONDARY_BUTTON} max-md:!px-3 max-md:!text-sm`}
                                    aria-label="Entrar no Painel"
                                >
                                    {heroVariant === "B" ? <><span className="lg:hidden">Entrar</span><span className="hidden lg:inline">Entrar no Painel</span></> : "Entrar no Painel"}
                                </Button>
                                <PanelShortcutPrompt
                                    open={showPanelShortcutPrompt}
                                    onAccept={handleEnablePanelShortcut}
                                    onDismiss={handleDismissPanelShortcut}
                                    className="left-1/2 -translate-x-1/2 md:hidden"
                                />
                            </div>
                        </div>
                        <div className="mt-3 flex flex-wrap items-center justify-center gap-x-1.5 gap-y-1 text-xs leading-4 font-normal whitespace-nowrap text-[color:var(--panel-muted)] md:hidden">
                            {["Sem cartão", "Sem limites de Pedidos", "Sem taxas"].map((benefit) => (
                                <span key={benefit} className="inline-flex items-center gap-[0.25em]">
                                    <PanelIcon icon={Check} iconSize="1.25em" style={{ strokeWidth: 2.5 }} className="shrink-0 text-green" />
                                    {benefit}
                                </span>
                            ))}
                        </div>
                        <p className="mt-2 hidden text-left text-xs leading-4 text-[color:var(--panel-muted)] md:block">
                            <strong className="font-bold">Não é</strong> teste grátis. O iMenu é grátis para sempre.
                        </p>
                    </div>
                </div>

                <div className="hidden items-center justify-center md:flex">
                    <div className="absolute top-0 hidden h-full w-100 overflow-hidden md:block min-[1400px]:w-112 2xl:w-128">
                        <LandingPhoneAnimation />
                    </div>
                </div>
            </section>

            {heroVariant === "B" && (
                <section aria-labelledby="landing-ai-heading" className="bg-[var(--panel-background)] px-6 py-14 md:px-20 md:py-16 min-[1400px]:px-24 2xl:px-32">
                    <div className="mx-auto max-w-6xl min-[1400px]:max-w-7xl">
                        <h2 id="landing-ai-heading" className="mb-8 text-center text-3xl font-bold text-brand md:mb-10 md:text-4xl min-[1400px]:text-[2.75rem] 2xl:text-[3.2rem]">
                            O poder da IA <span className="text-text">no seu restaurante</span>
                        </h2>
                        <div className="grid gap-4 sm:grid-cols-2 min-[1400px]:gap-5">
                            {LANDING_AI_FEATURES.map(feature => {
                                const Icon = feature.icon;
                                return (
                                    <Card key={feature.id} role="article" className="grid min-w-0 gap-4 xl:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] xl:items-center">
                                        <LandingAiIllustration feature={feature.id} />
                                        <div className="min-w-0 px-1 pb-1 xl:px-0">
                                            <PanelIcon icon={Icon} iconSize={24} aria-hidden="true" className="mb-3 text-brand" />
                                            <h3 className="text-lg leading-tight font-bold text-[color:var(--panel-text)] min-[1400px]:text-xl">{feature.title}</h3>
                                            <p className="mt-2 text-sm leading-6 text-[color:var(--panel-muted)]">{feature.description}</p>
                                        </div>
                                    </Card>
                                );
                            })}
                        </div>
                    </div>
                </section>
            )}

            <section className="mx-auto h-auto max-w-[1920px] px-8 py-16 md:min-h-[100vh] min-[1400px]:py-20 2xl:py-26">
                <h2 className="reveal fade-up mb-4 text-center text-3xl font-bold text-brand max-[359px]:text-2xl md:mb-13 md:text-4xl min-[1400px]:mb-16 min-[1400px]:!text-[40px] min-[1400px]:leading-[44.4px] 2xl:mb-20">
                    Totalmente Grátis
                    <br />
                    <span className="text-2xl text-text max-[359px]:text-xl md:text-[100%] min-[1400px]:leading-[53.3px]">
                        sem taxas, sem limites
                    </span>
                </h2>

                <div className="flex flex-col gap-4 md:mx-6 md:flex-row md:gap-6 xl:mx-18 xl:gap-12 min-[1400px]:mx-24 2xl:mx-28">
                    <div className="flex h-auto min-w-0 flex-1 flex-col items-center gap-8 md:flex-row md:items-start md:gap-4 md:max-xl:flex-[1.25] xl:gap-10 min-[1400px]:gap-12 2xl:min-w-0 2xl:gap-16">
                        <div
                            id="logos"
                            className="reveal fade-up flex h-full flex-row items-center justify-center gap-5 pt-4 md:flex-col min-[1400px]:gap-6 2xl:gap-8"
                        >
                            {LOGOS.map((logo) => (
                                <button
                                    key={logo.id}
                                    type="button"
                                    onClick={() => {
                                        setSelected(logo.id);
                                        setAutoRotate(false);
                                    }}
                                    className={`cursor-pointer rounded-full p-1 transition-transform duration-300 ${
                                        selected === logo.id
                                            ? "scale-125 opacity-100 md:scale-115"
                                            : "opacity-60"
                                    }`}
                                >
                                    <span className="flex h-12 w-12 items-center justify-center overflow-hidden rounded-full bg-[var(--panel-border)] duration-200 hover:scale-110 min-[1400px]:h-16 min-[1400px]:w-16 2xl:h-20 2xl:w-20">
                                        <Image
                                            src={logo.src}
                                            alt={logo.name}
                                            width={80}
                                            height={80}
                                            className={`h-full w-full object-contain transition duration-300 ${
                                                selected === logo.id
                                                    ? "grayscale-0"
                                                    : "grayscale-75 md:grayscale-50"
                                            }`}
                                        />
                                    </span>
                                </button>
                            ))}
                        </div>

                        <div className="reveal fade-right delay-300 max-md:!opacity-100 max-md:!transform-none max-md:!transition-none relative z-50 flex h-full min-w-0 flex-1 flex-col gap-8 md:flex-row md:max-xl:gap-4 min-[1400px]:gap-10 2xl:gap-12 2xl:min-w-[34.5rem]">
                            <div className="w-full min-w-0 md:w-[45%] min-[1400px]:w-[47%] 2xl:w-[50%]">
                                <div className="relative mx-auto aspect-[9/16] h-full max-h-[65svh] w-full max-w-sm overflow-hidden min-[1400px]:max-h-[68svh]">
                                    <div
                                        key={selected}
                                        className="absolute inset-0 animate-fadeUp"
                                    >
                                        <Image
                                            src={
                                                LOGOS.find(
                                                    (logo) =>
                                                        logo.id === selected
                                                )?.secondSrc ||
                                                "/iMenu Menu.png"
                                            }
                                            alt="Preview do cardápio digital"
                                            fill
                                            sizes="(max-width: 768px) 90vw, 35vw"
                                            priority
                                            className="rounded-xl object-contain drop-shadow-[0_5px_5px_rgba(0,0,0,0.1)] 2xl:rounded-2xl"
                                        />
                                    </div>
                                </div>
                            </div>

                            <div className="z-40 mt-4 ml-0 flex w-full flex-col justify-center gap-8 text-center md:mt-0 md:ml-3 md:w-[43%] md:text-left md:max-xl:ml-0 md:max-xl:w-[50%] md:max-xl:min-w-0 md:max-xl:gap-5 min-[1400px]:gap-10 2xl:gap-11">
                                <div>
                                    <h3 className="mb-1 text-lg font-bold md:max-xl:text-base min-[1400px]:mb-2.5 min-[1400px]:text-xl">
                                        Venda sem taxas
                                    </h3>
                                    <p className="text-[color:var(--panel-muted)] md:max-xl:text-sm md:max-xl:leading-5 min-[1400px]:leading-[26.4px]">
                                        Receba 100% do valor que você vendeu.
                                    </p>
                                </div>
                                <div>
                                    <h3 className="mb-1 text-lg font-bold md:max-xl:text-base min-[1400px]:mb-2.5 min-[1400px]:text-xl">
                                        Criado em 5 minutos
                                    </h3>
                                    <div className="z-50 text-[color:var(--panel-muted)] md:max-xl:text-sm md:max-xl:leading-5 min-[1400px]:leading-[26.4px]">
                                        A{" "}
                                        <Tooltip
                                            text="Nossa IA lê fotos, PDFs e links de cardápios e gera seu cardápio em segundos!"
                                            position="right"
                                        >
                                            <u className="cursor-pointer">
                                                Inteligência Artificial
                                            </u>
                                        </Tooltip>{" "}
                                        reconhece a foto do seu cardápio.
                                    </div>
                                </div>
                                <div className="flex flex-col gap-8 min-[1400px]:gap-5">
                                    <Button
                                        id="testar-robo"
                                        variant="secondary"
                                        onClick={() =>
                                            window.location.assign(
                                                "https://www.imenuapp.com.br/pizzaria-la-grucia"
                                            )
                                        }
                                        className="whitespace-nowrap md:max-xl:whitespace-normal md:max-xl:!px-2 min-[1400px]:!min-h-11 min-[1400px]:!text-sm"
                                    >
                                        Ver cardápio de exemplo
                                    </Button>
                                    <Button
                                        onClick={() => router.push("/restaurante/registrar")}
                                        className="mb-3 whitespace-nowrap min-[1400px]:!min-h-11 min-[1400px]:!text-sm"
                                    >
                                        {LANDING_EXPERIMENT.variants[heroVariant]}
                                    </Button>
                                </div>
                            </div>
                        </div>
                    </div>

                    <div className="relative z-1 mt-10 flex min-w-0 flex-1 items-center justify-center md:mt-0 md:h-[63svh]">
                        <div className="reveal fade-left delay-500 relative z-1 h-full w-full">
                            <Image
                                src="/images/MonitorGraph.png"
                                alt="Destaque do painel e resultados"
                                width={1080}
                                height={1920}
                                className="z-1 mt-0 ml-0 h-[105%] w-auto md:-mt-5 md:ml-7 md:max-xl:!mt-0 md:max-xl:!ml-0 md:max-xl:h-full md:max-xl:w-full md:max-xl:object-contain min-[1400px]:ml-10 2xl:-mt-10 2xl:ml-20"
                            />
                        </div>
                    </div>
                </div>
            </section>

            <section
                id="recursos"
                className="mx-0 px-4 pt-30 md:mx-24 md:px-8 md:pt-20 md:pb-8 min-[1400px]:mx-28 min-[1400px]:pt-24 min-[1400px]:pb-10 2xl:mx-38"
            >
                <h2 className="reveal fade-left mb-3 text-center text-4xl font-bold text-brand md:text-left min-[1400px]:text-[2.75rem] 2xl:text-[3.2rem]">
                    Venda mais <span className="hidden md:inline-block">com iMenu</span>
                    <br />
                    <span className="text-text">e lucre mais</span>
                </h2>
                <div className="reveal fade-left delay-200 mb-12 text-center text-[color:var(--panel-muted)] md:mb-18 md:text-left min-[1400px]:mb-20 min-[1400px]:text-lg 2xl:mb-24 2xl:text-xl">
                    <h2>Compare os benefícios entre o iMenu e outros cardápios digitais:</h2>
                    <Link href="/cardapio-digital-gratuito" className="mt-2 inline-block font-semibold text-[#b63500] underline underline-offset-4">
                        Cardápio digital grátis
                    </Link>
                </div>

                <div className="mx-auto max-w-md md:hidden">
                    <Card>
                        <h3 className="text-lg font-semibold text-[color:var(--panel-text)]">Tudo isso grátis no iMenu</h3>
                        <ul className="mt-4 space-y-3">
                            {FREE_PLAN_FEATURES.slice(0, 6).map((feature) => (
                                <li key={feature} className="flex items-start gap-3 text-sm leading-5 text-[color:var(--panel-text)]">
                                    <span className="mt-0.5 flex size-5 shrink-0 items-center justify-center rounded-full bg-green-50 text-green-600">
                                        <PanelIcon icon={Check} aria-hidden="true" className="text-[10px]" />
                                    </span>
                                    <span>{feature}</span>
                                </li>
                            ))}
                        </ul>
                        <Button
                            className="mt-6 w-full gap-2 !min-h-11 !text-sm"
                            onClick={() => router.push("/restaurante/registrar")}
                        >
                            Criar meu cardápio grátis
                            <PanelIcon icon={ArrowRight} aria-hidden="true" />
                        </Button>
                    </Card>

                    <Card className="mt-3 overflow-hidden !p-0">
                    <details className="group">
                        <summary className="flex cursor-pointer list-none items-center justify-between gap-3 px-4 py-3 text-sm font-semibold text-[color:var(--panel-text)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand [&::-webkit-details-marker]:hidden">
                            Ver comparação completa
                            <PanelIcon icon={ChevronDown} iconSize={18} aria-hidden="true" className="shrink-0 text-[color:var(--panel-muted)] transition-transform group-open:rotate-180" />
                        </summary>
                        <div className="space-y-5 border-t border-[var(--panel-border)] px-4 py-5">
                            {RESOURCE_SECTIONS.map((section) => (
                                <section key={section.title}>
                                    <h4 className="text-sm font-semibold text-[color:var(--panel-text)]">{section.title}</h4>
                                    {(section.imenu || section.competitor) && (
                                        <div className="mt-2 grid grid-cols-2 gap-3 rounded-lg bg-[var(--panel-background)] p-3">
                                            <div className="min-w-0">
                                                <p className="mb-1 text-xs text-[color:var(--panel-muted)]">iMenu</p>
                                                <ResourceImenuValue value={section.imenu} />
                                            </div>
                                            <div className="min-w-0">
                                                <p className="mb-1 text-xs text-[color:var(--panel-muted)]">Concorrentes</p>
                                                <ResourceCompetitorValue value={section.competitor} />
                                            </div>
                                        </div>
                                    )}
                                    <ul className="mt-2 divide-y divide-[var(--panel-border)]">
                                        {section.rows.map(([feature, imenu, competitor]) => (
                                            <li key={feature} className="py-3">
                                                <p className="text-sm font-medium leading-5 text-[color:var(--panel-text)]">{feature}</p>
                                                <div className="mt-2 grid grid-cols-2 gap-3">
                                                    <div className="min-w-0">
                                                        <p className="mb-1 text-xs text-[color:var(--panel-muted)]">iMenu</p>
                                                        <ResourceImenuValue value={imenu} />
                                                    </div>
                                                    <div className="min-w-0">
                                                        <p className="mb-1 text-xs text-[color:var(--panel-muted)]">Concorrentes</p>
                                                        <ResourceCompetitorValue value={competitor} />
                                                    </div>
                                                </div>
                                            </li>
                                        ))}
                                    </ul>
                                </section>
                            ))}
                        </div>
                    </details>
                    </Card>
                </div>

                <div className="landing-resource-table mx-auto hidden w-[80%] min-w-0 md:block">
                    <DataTable
                        rows={RESOURCE_SECTIONS.flatMap((section) => [
                            { key: section.title, title: section.title, imenu: section.imenu, competitor: section.competitor, section: true },
                            ...section.rows.map(([title, imenu, competitor]) => ({ key: section.title + ":" + title, title, imenu, competitor, section: false })),
                        ])}
                        rowKey={(row) => row.key}
                        rowVariant={(row) => row.section ? "section" : "default"}
                        columns={[
                            {
                                key: "feature",
                                label: "Recursos",
                                rowHeader: true,
                                className: "w-[30%]",
                                render: (row) => <span data-resource-section={row.section || undefined} className={row.section ? "font-semibold" : "block pl-4 font-normal"}>{row.title}</span>,
                            },
                            {
                                key: "imenu",
                                label: "iMenu",
                                header: <img src="/logos/CombinationMarkLogo_Black.png" alt="iMenu" className="w-18 opacity-70 min-[1400px]:w-20 2xl:w-24" />,
                                className: "w-[33%] text-center",
                                render: (row) => <ResourceImenuValue value={row.imenu} />,
                            },
                            {
                                key: "competitor",
                                label: "Concorrentes",
                                className: "w-[37%] text-center",
                                render: (row) => <ResourceCompetitorValue value={row.competitor} />,
                            },
                        ]}
                    />
                </div>
            </section>

            <section
                id="planos"
                aria-labelledby="planos-heading"
                className="scroll-mt-8 bg-[var(--panel-background)] px-4 pt-24 pb-16 md:px-20 md:pt-16 md:pb-16 min-[1400px]:px-24 2xl:px-32"
            >
                <div className="mx-auto max-w-6xl min-[1400px]:max-w-7xl">
                    <div className="mb-10 text-center md:mb-12">
                        <p className="text-xs font-bold uppercase tracking-[0.2em] text-brand">
                            PLANOS
                        </p>
                        <h2 id="planos-heading" className="mt-3 text-4xl font-bold text-brand max-[359px]:text-3xl">
                            Comece grátis. <span className="text-text">Cresça com o Plus.</span>
                        </h2>
                        <p className="mx-auto mt-4 max-w-2xl text-base leading-7 text-[color:var(--panel-muted)] md:text-lg">
                            Compare o que está incluído em cada plano e escolha o ideal para seu restaurante.
                        </p>
                    </div>

                    <div className="grid items-start gap-5 lg:grid-cols-2 lg:gap-y-0 min-[1400px]:gap-x-7">
                        <Card role="article" className="flex min-w-0 flex-col overflow-hidden !p-0 lg:grid lg:row-span-2 lg:grid-rows-subgrid lg:gap-0 lg:self-stretch lg:!border-0 lg:!bg-transparent lg:overflow-visible">
                            <div className="flex flex-col border-b border-[var(--panel-border)] bg-white p-5 sm:p-6 lg:rounded-t-[10px] lg:border lg:border-[#e2e5e9] lg:border-b-[var(--panel-border)]">
                            <div className="flex items-center">
                                <h3 className="relative h-8 w-32">
                                    <Image src="/logos/CombinationMarkLogo_Brand.png" alt="iMenu" fill sizes="128px" className="object-contain object-left" />
                                </h3>
                            </div>
                            <p className="mt-3 !text-lg font-semibold !leading-6 text-[color:var(--panel-text)] sm:!text-xl lg:min-h-12 xl:min-h-6">
                                <span className="md:hidden">Cardápio digital, gestão e WhatsApp.</span>
                                <span className="hidden md:inline">Seu cardápio digital, pedidos e gestão em um só lugar.</span>
                            </p>
                            <p className="mt-2 !text-sm !leading-5 text-[color:var(--panel-muted)] lg:min-h-15 xl:min-h-10">Grátis para sempre, sem limites e sem taxas</p>
                            <div className="mt-auto flex flex-wrap items-baseline gap-2 pt-4">
                                <strong className="!text-[28px] font-bold !leading-9 tracking-tight text-[color:var(--panel-text)]">Grátis</strong>
                            </div>
                            <Button variant="secondary" className="mt-3 w-full !min-h-10 !text-sm" onClick={() => router.push("/restaurante/registrar")} rightIcon={<PanelIcon icon={ArrowRight} iconSize={16} aria-hidden="true" />}>Criar meu cardápio grátis</Button>
                            </div>
                            <div className="p-5 sm:p-6 lg:self-start lg:rounded-b-[10px] lg:border lg:border-t-0 lg:border-[#e2e5e9] lg:bg-white">
                                <p className="mb-4 text-sm font-semibold text-[color:var(--panel-text)]">Incluído no iMenu</p>
                                <ul className="grid gap-x-5 gap-y-2.5 sm:grid-cols-2 lg:grid-cols-1 xl:grid-cols-2">
                                    {FREE_PLAN_FEATURES.map((title) => (
                                        <li key={title} className="flex items-start gap-2 text-sm leading-5 text-[color:var(--panel-text)]">
                                            <PanelIcon icon={Check} aria-hidden="true" className="mt-1 shrink-0 text-brand" />
                                            <span>{title}</span>
                                        </li>
                                    ))}
                                </ul>
                            </div>
                        </Card>

                        <Card role="article" className="flex min-w-0 flex-col overflow-hidden !p-0 lg:grid lg:row-span-2 lg:grid-rows-subgrid lg:gap-0 lg:self-stretch lg:!border-0 lg:!bg-transparent lg:overflow-visible">
                            <div className="flex flex-col border-b border-[var(--panel-border)] bg-[linear-gradient(115deg,#fffaf6_0%,#fff1e8_54%,#ffdfca_100%)] p-5 sm:p-6 lg:rounded-t-[10px] lg:border lg:border-[#e2e5e9] lg:border-b-[var(--panel-border)]">
                            <div className="flex items-center">
                                <h3 className="relative h-8 w-32">
                                    <Image src="/logos/PlusCombinationMarkLogo_Brand.png" alt="iMenu Plus" fill sizes="128px" className="object-contain object-left" />
                                </h3>
                            </div>
                            <p className="mt-3 !text-lg font-semibold !leading-6 text-[color:var(--panel-text)] sm:!text-xl lg:min-h-12 xl:min-h-6">
                                Restaurantes iMenu Plus vendem <strong className="font-bold text-[#c43700]"><span className="whitespace-nowrap">3 vezes</span> mais</strong>.
                            </p>
                            <p className="mt-2 !text-sm !leading-5 text-[color:var(--panel-muted)] lg:min-h-15 xl:min-h-10">Venda mais, conquiste clientes que voltam a comprar e economize tempo com automações e inteligência artificial.</p>
                            <div className="mt-auto flex items-baseline gap-2 pt-4">
                                <strong className="!text-[28px] font-bold !leading-9 tracking-tight text-[color:var(--panel-text)]">{IA_PLUS_PRICE_LABEL}</strong>
                                <span className="text-xs text-[color:var(--panel-muted)]">/mês</span>
                            </div>
                            <Button className="mt-3 w-full !min-h-10 !text-sm" onClick={() => router.push("/painel/planos?plus=1")} rightIcon={<PanelIcon icon={ArrowRight} iconSize={16} aria-hidden="true" />}>Quero iMenu Plus</Button>
                            </div>
                            <div className="p-5 sm:p-6 lg:self-start lg:rounded-b-[10px] lg:border lg:border-t-0 lg:border-[#e2e5e9] lg:bg-white">
                                <p className="mb-4 text-sm font-semibold text-[color:var(--panel-text)]">
                                    Tudo do iMenu, mais:
                                </p>
                                <ul className="grid gap-2.5">
                                    {IA_PLUS_BENEFITS.map((benefit) => {
                                        const Icon = benefit.icon;
                                        return (
                                            <li key={benefit.title} className="flex min-w-0 items-start gap-3 border-b border-[var(--panel-border)] pb-3 last:border-b-0 last:pb-0">
                                                <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-brand/10 text-[#c43700]"><PanelIcon icon={Icon} iconSize={18} aria-hidden="true" /></span>
                                                <div>
                                                    <strong className="text-sm font-semibold text-[color:var(--panel-text)]">{benefit.title}</strong>
                                                    <p className="mt-0.5 !text-xs !leading-5 text-[color:var(--panel-muted)]">{benefit.description}</p>
                                                </div>
                                            </li>
                                        );
                                    })}
                                </ul>
                                <div className="mt-5 rounded-[10px] bg-[var(--panel-background)] p-4">
                                    <p className="mb-3 text-sm font-semibold text-[color:var(--panel-text)]">+{IA_PLUS_BONUSES.length} Bônus no Plus</p>
                                    <ul className="grid gap-x-5 gap-y-3 sm:grid-cols-2">
                                        {IA_PLUS_BONUSES.map((bonus) => {
                                            const Icon = bonus.icon;
                                            return (
                                                <li key={bonus.title} className="flex items-start gap-2.5 text-xs leading-5 text-[color:var(--panel-text)]">
                                                    <PanelIcon icon={Icon} iconSize={17} aria-hidden="true" className="mt-0.5 shrink-0 text-brand" />
                                                    <span>{bonus.title}</span>
                                                </li>
                                            );
                                        })}
                                    </ul>
                                </div>
                            </div>
                        </Card>
                    </div>
                </div>
            </section>

            <BestSellers />

            <section className="relative mx-6 mt-20 md:mx-24 min-[1400px]:mx-28 min-[1400px]:mt-24 2xl:mx-38">
                <div aria-hidden="true" className="absolute inset-x-10 -bottom-5 h-16 rounded-full bg-brand/30 blur-2xl" />
                <div className="relative isolate overflow-hidden rounded-[2rem] border border-orange-300/60 bg-gradient-to-br from-[#ff7424] via-brand to-dark-brand px-6 py-14 text-center text-white shadow-[0_34px_90px_-34px_rgba(201,63,11,0.9)] md:px-12 md:py-18 min-[1400px]:px-16">
                    <div aria-hidden="true" className="absolute -left-24 -top-32 h-80 w-80 rounded-full bg-white/20 blur-3xl" />
                    <div aria-hidden="true" className="absolute -bottom-36 -right-20 h-96 w-96 rounded-full bg-orange-200/25 blur-3xl" />
                    <div aria-hidden="true" className="absolute left-1/2 top-1/2 h-[32rem] w-[32rem] -translate-x-1/2 -translate-y-1/2 rounded-full border border-white/10" />
                    <div aria-hidden="true" className="absolute left-1/2 top-1/2 h-[44rem] w-[44rem] -translate-x-1/2 -translate-y-1/2 rounded-full border border-white/10" />
                    <div aria-hidden="true" className="absolute inset-x-16 top-0 h-px bg-gradient-to-r from-transparent via-white/80 to-transparent" />

                    <div className="relative mx-auto max-w-4xl">
                        <span className="inline-flex items-center gap-2.5 rounded-full border border-white/25 bg-white/15 py-1.5 pl-1.5 pr-4 text-sm font-medium shadow-lg shadow-orange-950/10 backdrop-blur-md">
                            <span className="flex h-7 w-7 items-center justify-center rounded-full bg-white text-brand shadow-sm">
                                <PanelIcon icon={WandSparkles} className="h-3.5 w-3.5" />
                            </span>
                            100% gratuito
                        </span>
                        <h2 className="mx-auto mt-6 max-w-4xl text-3xl font-bold leading-tight tracking-tight max-[359px]:text-2xl md:text-5xl">
                            Seu cardápio pronto em 5 minutos{" "}
                            <span className="relative inline-block whitespace-nowrap">
                                <span className="relative z-10">com IA.</span>
                                <span aria-hidden="true" className="absolute inset-x-0 bottom-1 h-3 -rotate-1 rounded-full bg-orange-200/35" />
                            </span>
                        </h2>
                        <p className="mx-auto mt-5 max-w-2xl text-base leading-7 text-white/85 md:text-lg min-[1400px]:max-w-3xl">
                            Crie uma experiência profissional, receba pedidos e gerencie
                            tudo em um só lugar — sem mensalidade e sem pegadinhas.
                        </p>

                        <div className="mx-auto mt-8 grid max-w-3xl gap-3 text-sm font-medium text-white/95 sm:grid-cols-3 min-[1400px]:max-w-4xl min-[1400px]:gap-4">
                            {["Pedidos ilimitados", "Cardápio Digital Completo", "Grátis para sempre"].map((benefit) => (
                                <span key={benefit} className="inline-flex items-center justify-center gap-2.5 rounded-2xl border border-white/15 bg-white/10 px-4 py-3 shadow-lg shadow-orange-950/10 backdrop-blur-sm">
                                    <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-white text-brand">
                                        <PanelIcon icon={Check} className="h-2.5 w-2.5" />
                                    </span>
                                    {benefit}
                                </span>
                            ))}
                        </div>

                        <Button
                            onClick={() => router.push("/restaurante/registrar")}
                            className="group mt-9 gap-3 !rounded-2xl !bg-white !px-6 !py-3 !text-base !font-medium !text-brand !transition-all !duration-300 shadow-2xl shadow-orange-950/20 hover:!-translate-y-1 hover:!bg-orange-50 hover:!shadow-[0_24px_50px_-18px_rgba(92,28,5,0.65)] min-[1400px]:!px-8 min-[1400px]:!py-3.5 min-[1400px]:!text-lg"
                        >
                            Criar meu cardápio grátis
                            <span className="flex h-8 w-8 items-center justify-center rounded-full bg-brand text-white transition-transform group-hover:translate-x-0.5 min-[1400px]:h-9 min-[1400px]:w-9">
                                <PanelIcon icon={ArrowRight} className="h-3.5 w-3.5" />
                            </span>
                        </Button>
                    </div>
                </div>
            </section>

            <Modal open={testOpen} onClose={closeTest} height={680} fixedHeight showCloseButton className="!max-w-lg" bodyClassName="flex min-h-0 flex-1 flex-col">
                <div className="flex h-full min-h-0 flex-col gap-4 p-4 sm:p-5">
                    <h2 className="pr-12 text-xl font-semibold">Testar robô WhatsApp</h2>
                    {testOpen && <PublicWhatsAppDemo />}
                </div>
            </Modal>

            <Footer compactDesktop />
            <SupportButton
                ref={supportBtnRef}
                floatingClassName="!z-[60]"
                bottomClassName={`!transition-normal duration-300 ${
                    loading ? "-bottom-24" : "bottom-6"
                }`}
            />

        </div>
    );
}
