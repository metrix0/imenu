"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import dynamic from "next/dynamic";
import Image from "next/image";
import Link from "next/link";
import { ArrowRight, ChartNoAxesCombined, Check, ExternalLink, MousePointerClick, QrCode, ShoppingBag } from "lucide-react";
import SignupConfirmationHandler from "@/components/auth/SignupConfirmationHandler";
import Footer from "@/components/common/Footer";
import SupportButton from "@/components/common/SupportButton";
import Button from "@/components/ui/Button";
import CollapsibleSection from "@/components/ui/CollapsibleSection";
import { PageLoader } from "@/components/ui/Loader";
import { PanelIcon, WhatsApp } from "@/components/ui/PanelIcon";
import PanelShortcutPrompt from "@/components/ui/PanelShortcutPrompt";
import LandingPlans from "./LandingPlans";
import styles from "./LandingRevamp.module.css";
import BestSellers from "./BestSellers";
import { LANDING_AI_FEATURES } from "./LandingAiFeatures";
import LandingPhoneAnimation from "./LandingPhoneAnimation";
import useLandingPanel from "./useLandingPanel";

const PublicWhatsAppDemo = dynamic(() => import("./PublicWhatsAppDemo"), { loading: () => <PageLoader /> });
const container = "mx-auto w-full max-w-[1376px] px-5 sm:px-8 lg:px-14";
const title = "text-balance text-[1.75rem] font-extrabold leading-[1.12] tracking-[-0.035em] sm:text-4xl lg:text-[2.75rem]";
const muted = "text-[color:var(--panel-muted)]";
const action = "inline-flex items-center justify-center gap-2 rounded-lg bg-[#d93d00] font-semibold text-white transition-colors hover:bg-[#c43700] focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#d93d00]";
const signup = "/restaurante/registrar";
const questions = [
    ["O cardápio digital é grátis mesmo?", "Sim. O plano grátis não tem prazo de validade, mensalidade ou comissão do iMenu por pedido. Você pode continuar nele mesmo quando suas vendas crescerem."],
    ["Já tenho um cardápio em PDF. Preciso cadastrar tudo de novo?", "Não. Envie seu PDF, fotos ou o link do cardápio. O Scan com IA importa os itens para você revisar os preços e publicar."],
    ["Meu cliente precisa instalar um aplicativo?", "Não. O cardápio abre no navegador pelo link da loja ou pelo QR Code da mesa."],
    ["Como funciona o robô do WhatsApp?", "O robô básico está incluído no plano grátis. Para conversar em linguagem natural e montar pedidos pelo WhatsApp, use o robô com IA do plano pago."],
];

function SignupLink() {
    return <Link href={signup} className={action + " min-h-[52px] w-full px-6 text-base sm:w-auto"}>
        Criar Cardápio Grátis <PanelIcon icon={ArrowRight} iconSize={19} aria-hidden="true" />
    </Link>;
}

function Header() {
    const { showPanelShortcutPrompt, handlePanelLogin, handleEnablePanelShortcut, handleDismissPanelShortcut } = useLandingPanel();
    return <header className={container + " flex items-center justify-between py-4 sm:py-5"}>
        <Image src="/logos/CombinationMarkLogo_Brand.png" alt="iMenu" width={200} height={42} priority className="h-6 w-auto sm:h-7" />
        <nav aria-label="Página inicial" className={"hidden gap-5 whitespace-nowrap text-sm font-medium lg:flex xl:gap-7 xl:text-[15px] " + muted}>
            <a className="hidden hover:text-brand xl:inline" href="#ia">Inteligência Artificial</a>
            <a className="hover:text-brand" href="#demo">Demonstração</a>
            <a className="hover:text-brand" href="#recursos">Recursos</a>
            <a className="hover:text-brand" href="#planos">Planos</a>
            <a className="hover:text-brand" href="#duvidas">Dúvidas</a>
        </nav>
        <div className="flex items-center gap-3">
            <div className="relative z-30">
                <Button variant="secondary" onClick={handlePanelLogin} className="!min-h-10 !px-5 !text-sm">
                    Entrar<span className="hidden xl:inline">&nbsp;no Painel</span>
                </Button>
                <PanelShortcutPrompt open={showPanelShortcutPrompt} onAccept={handleEnablePanelShortcut}
                    onDismiss={handleDismissPanelShortcut} className="right-0" />
            </div>
            <Link href={signup} className={action + " max-md:!hidden min-h-10 px-5 text-sm md:inline-flex"}>Criar Cardápio Grátis</Link>
        </div>
    </header>;
}

function Hero() {
    return <section className={container + " " + styles.hero}>
        <div className={styles.copy}>
            <h1>
                Cardápio Digital Grátis{" "}
                <span className="block text-brand">com Inteligência <span className="relative">Artificial
                    <svg aria-hidden="true" viewBox="0 0 210 18" fill="none" className="absolute -bottom-[0.13em] left-0 w-full overflow-visible">
                        <path d="M2 15Q96 -4 208 9" stroke="currentColor" pathLength="1" strokeWidth="5" strokeLinecap="round" />
                    </svg>
                </span></span>
            </h1>
            <p className={muted + " mx-auto mt-6 max-w-[28em] text-base leading-relaxed text-pretty md:mx-0 lg:mt-8 lg:text-xl"}>
                Envie uma foto do seu cardápio e a IA monta sua loja online. Receba pedidos por link, WhatsApp e QR Code na mesa.
            </p>
            <ul className={styles.promises}>
                {["Grátis para sempre", "Sem limites", "Sem taxas"].map(label => <li key={label}>
                    <PanelIcon icon={Check} iconSize="1.2em" style={{ strokeWidth: 2.75 }} className="text-green" />{label}
                </li>)}
            </ul>
            <div className="mt-5 flex flex-wrap items-center justify-center gap-3 md:justify-start lg:mt-8">
                <SignupLink />
                <a href="#demo" className="hidden min-h-[52px] items-center gap-2 rounded-lg border border-[var(--panel-border)] bg-white px-5 font-semibold transition-colors hover:bg-[var(--panel-background)] lg:inline-flex">
                    <PanelIcon icon={MousePointerClick} iconSize={19} /> Testar agora
                </a>
            </div>
        </div>
        <div className={styles.stage} aria-hidden="true">
            <div className={styles.phone}><LandingPhoneAnimation hd /></div>
            <svg viewBox="0 0 480 540" fill="none" className="pointer-events-none absolute inset-0 size-full text-brand">
                <g stroke="currentColor" strokeLinecap="round" strokeWidth="3.5">
                    <path d="M107 142l-32 -4m36 -13L82 105m40 9L107 81" />
                    <path d="M382 365q42 -20 50 3c8 27 -35 32 -22 4s38 1 43 30" strokeDasharray="5 9" strokeWidth="2.5"/>
                </g>
            </svg>
            <span className={styles.bag}><PanelIcon icon={ShoppingBag} iconSize="1em" /></span>
            <span className={styles.qr}><PanelIcon icon={QrCode} iconSize="1em" /></span>
        </div>
    </section>;
}

function AiFeatures() {
    return <section id="ia" className={container + " grid items-center gap-6 py-12 sm:py-16 lg:grid-cols-[0.95fr_1.2fr] lg:gap-10 lg:py-24"}>
        <div data-enter="">
            <h2 className={title + " text-center"}>O poder da <span className="text-brand">IA</span><br /> no seu restaurante</h2>
            <Image src="/images/ia-assistant-mascot.webp" alt="" width={640} height={480} sizes="(max-width: 1023px) 280px, 480px"
                className="mx-auto w-full max-w-[16rem] sm:max-w-xs lg:max-w-lg" />
        </div>
        <div>
            <div className="grid gap-x-7 gap-y-5 sm:grid-cols-2 sm:gap-y-9">
                {LANDING_AI_FEATURES.map(feature => <article key={feature.id} data-enter="" className="flex gap-3 sm:block">
                    <span className="grid size-11 shrink-0 place-items-center rounded-[10px] bg-[#fff1ea] text-brand">
                        <PanelIcon icon={feature.icon} iconSize={23} />
                    </span>
                    <div>
                        <h3 className="text-lg leading-snug font-bold tracking-tight sm:mt-4">{feature.title.split(":")[0]}</h3>
                        <p className={muted + " mt-1.5 text-sm leading-relaxed sm:text-base"}>{feature.description}</p>
                    </div>
                </article>)}
            </div>
            <p data-enter="" className={muted + " mt-6 border-t border-[var(--panel-border)] pt-5 text-sm leading-relaxed text-pretty sm:mt-8"}>
                O Scan é grátis e o Assistente tem uso gratuito limitado. Vendas IA e o robô com IA fazem parte do <a href="#planos" className="font-medium underline underline-offset-2">plano pago</a>.
            </p>
        </div>
    </section>;
}

function MenuDemo({ src }: { src: string }) {
    const frame = useRef<HTMLIFrameElement>(null);
    const [status, setStatus] = useState<"loading" | "ready" | "failed">("loading");
    useEffect(() => {
        if (status !== "loading") return;
        // Images and third-party scripts can delay iframe load long after the menu is usable.
        const check = window.setInterval(() => {
            const doc = frame.current?.contentDocument;
            if (!doc || doc.readyState === "loading" || doc.URL === "about:blank") return;
            setStatus(doc.querySelector("[data-loyalty-history-enabled]") ? "ready" : "failed");
        }, 200);
        const timer = window.setTimeout(() => setStatus("failed"), 15000);
        return () => { window.clearInterval(check); window.clearTimeout(timer); };
    }, [status]);
    return (
        <div className="relative flex min-h-0 flex-1 items-center justify-center overflow-hidden rounded-lg border border-[var(--panel-border)]">
            {status === "failed" ? <div className="space-y-4 p-4 text-center">
                <p>Não foi possível abrir o cardápio aqui.</p>
                <Button variant="secondary" onClick={() => setStatus("loading")}>Tentar novamente</Button>
            </div> : <>
                {status === "loading" && <PageLoader />}
                <iframe ref={frame} src={src} title="Cardápio da Pizzaria La Grucia"
                    className={"absolute inset-0 h-full w-full " + (status === "loading" ? "invisible" : "")}
                    onError={() => setStatus("failed")}
                    onLoad={event => { if (!event.currentTarget.contentDocument) setStatus("failed"); }} />
            </>}
        </div>
    );
}

function DemoSurface({ children }: { children: ReactNode }) {
    const ref = useRef<HTMLDivElement>(null);
    const [ready, setReady] = useState(false);
    useEffect(() => {
        if (!ref.current || !("IntersectionObserver" in window)) {
            setReady(true);
            return;
        }
        const observer = new IntersectionObserver(([entry]) => {
            if (!entry.isIntersecting) return;
            setReady(true);
            observer.disconnect();
        }, { rootMargin: "360px" });
        observer.observe(ref.current);
        return () => observer.disconnect();
    }, []);
    return <div ref={ref} className={styles.surface}>
        {ready ? children : <PageLoader />}
    </div>;
}

function Demos({ exampleMenu }: { exampleMenu: string }) {
    useEffect(() => {
        if (new URLSearchParams(window.location.search).get("testar-robo") === "1") {
            document.getElementById("testar-robo")?.scrollIntoView({ block: "start", behavior: "instant" });
        }
    }, []);
    return <section id="demo" className="bg-[var(--panel-background)] px-4 py-12 sm:px-8 sm:py-16 lg:py-20">
        <div data-enter="" className="text-center">
            <h2 className={title}>Experimente <span className="text-brand">como cliente</span></h2>
            <p className={muted + " mx-auto mt-3 max-w-lg text-balance leading-relaxed"}>Explore o cardápio da Pizzaria La Grucia e converse com o robô, sem precisar de cadastro.</p>
        </div>
        <div className="mx-auto mt-8 grid max-w-5xl gap-10 md:grid-cols-2 md:gap-6 lg:mt-12 lg:gap-12">
            <article data-enter="" id="testar-cardapio" className="min-w-0 scroll-mt-5">
                <h3 className={styles.demoTitle}><PanelIcon icon={MousePointerClick} className="text-brand" iconSize={23} /> Testar cardápio</h3>
                <DemoSurface><MenuDemo src={exampleMenu} /></DemoSurface>
                <a href={exampleMenu} target="_blank" rel="noopener" className="mt-4 flex items-center justify-center gap-2 text-sm font-semibold text-[#c43700] hover:underline">
                    Abrir cardápio em outra aba <PanelIcon icon={ExternalLink} iconSize={16} />
                </a>
            </article>
            <article data-enter="" id="testar-robo" className="min-w-0 scroll-mt-5">
                <h3 className={styles.demoTitle}><PanelIcon icon={WhatsApp} className="text-[#008069]" iconSize={23} /> Testar robô WhatsApp</h3>
                <DemoSurface><PublicWhatsAppDemo suggestMessages /></DemoSurface>
            </article>
        </div>
    </section>;
}

const examples = [
    { icon: ShoppingBag, title: "Cardápio online e delivery", image: "/images/Menu_Mockup_3.png",
        alt: "Cardápio digital de uma hamburgueria com fotos, preços e adicionais",
        text: "Monte categorias, cadastre adicionais e defina as áreas de entrega. Divulgue um único link para delivery, retirada ou encomendas." },
    { icon: QrCode, title: "QR Code nas mesas", image: "/images/QRCodeMesa.png",
        alt: "Cliente abrindo o cardápio pelo QR Code da mesa",
        text: "O cliente aponta a câmera e faz o pedido pelo navegador. Sua equipe também pode lançar os pedidos pelo painel do garçom." },
    { icon: ChartNoAxesCombined, title: "Gestão de pedidos e vendas", image: "/images/MonitorGraph.png",
        alt: "Painel de pedidos e gráfico de faturamento do restaurante",
        text: "Acompanhe os pedidos do balcão e do delivery, imprima comandas e veja o faturamento antes de fechar o caixa." },
];
function FreeFeatures() {
    const [selected, setSelected] = useState(0);
    const [open, setOpen] = useState(true);
    const example = examples[selected];
    return <section id="recursos" className={container + " grid items-center gap-6 py-12 sm:py-16 md:grid-cols-2 md:gap-12 lg:py-24"}>
        <div data-enter="">
            <h2 className={title}>Do primeiro pedido ao fechamento do caixa. <span className="text-brand">Tudo grátis.</span></h2>
            <div className="mt-6 divide-y divide-[var(--panel-border)]">
                {examples.map(({ title, icon, text }, i) => <CollapsibleSection key={title} title={title}
                    titleClassName="text-base font-semibold sm:text-lg" compactHeader chevronSize="md" className="py-3"
                    icon={<PanelIcon icon={icon} iconSize={21} className={open && selected === i ? "text-brand" : muted} />}
                    open={open && selected === i} onOpenChange={expanded => { setSelected(i); setOpen(expanded); }}>
                    <p className={muted + " leading-relaxed"}>{text}</p>
                </CollapsibleSection>)}
            </div>
        </div>
        <div data-enter="" className={styles.showcase}>
            <div key={selected} className={styles.preview}>
                {selected === 0 ? [1, 2, 3].map(index => <Image key={index} src={`/images/Menu_Mockup_${index}.png`}
                    width={270} height={570} sizes="(max-width: 767px) 32vw, 220px" alt={index === 3 ? example.alt : ""} />)
                    : <Image src={example.image} alt={example.alt} fill sizes="(max-width: 767px) 85vw, 500px" className="object-contain" />}
            </div>
        </div>
    </section>;
}

export default function LandingRevamp({ exampleMenu }: { exampleMenu: string }) {
    const main = useRef<HTMLElement>(null);
    const [showSupport, setShowSupport] = useState(true);
    useEffect(() => {
        const demo = document.getElementById("demo");
        if (!demo || !("IntersectionObserver" in window)) return;
        // Leave both demo surfaces unobstructed where the support shortcut would overlay them.
        const narrow = window.matchMedia("(max-width: 1160px)");
        let inView = false;
        const update = () => setShowSupport(!narrow.matches || !inView);
        const observer = new IntersectionObserver(([entry]) => {
            inView = entry.isIntersecting;
            update();
        });
        narrow.addEventListener("change", update);
        observer.observe(demo);
        return () => { observer.disconnect(); narrow.removeEventListener("change", update); };
    }, []);

    useEffect(() => {
        if (!main.current || !("IntersectionObserver" in window) || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
        // Observe only offscreen sections. Content stays visible without hydration.
        const observer = new IntersectionObserver(entries => {
            for (const entry of entries) {
                if (!entry.isIntersecting) continue;
                entry.target.classList.remove(styles.waiting);
                observer.unobserve(entry.target);
            }
        }, { rootMargin: "0px 0px -4% 0px" });
        const items = main.current.querySelectorAll("[data-enter]");
        for (const el of items) {
            if (el.getBoundingClientRect().top < window.innerHeight) continue;
            el.classList.add(styles.waiting);
            observer.observe(el);
        }
        return () => {
            observer.disconnect();
            items.forEach(el => el.classList.remove(styles.waiting));
        };
    }, []);
    return <div className={styles.page + " isolate bg-white text-[color:var(--panel-text)]"}>
        <SignupConfirmationHandler />
        <Header />
        <main ref={main}>
            <Hero />
            <div className="border-y border-[var(--panel-border)] bg-[var(--panel-background)]">
                <BestSellers compact />
            </div>
            <AiFeatures />
            <Demos exampleMenu={exampleMenu} />
            <FreeFeatures />
            <LandingPlans revamp />
            <section data-enter="" id="duvidas" className="mx-auto max-w-3xl px-5 py-12 sm:py-20">
                <h2 className={title + " mb-6 text-center"}>Dúvidas frequentes</h2>
                {questions.map(([question, answer]) => <CollapsibleSection key={question} title={question} compactHeader
                    titleClassName="text-base font-semibold" chevronSize="md" className="border-b border-[var(--panel-border)] py-3">
                    <p className={muted + " pb-2 leading-relaxed"}>{answer}</p>
                </CollapsibleSection>)}
            </section>
            <section data-enter="" className={container}>
                <div className={styles.closing}>
                    <h2 className={title}>Seu cardápio pronto em minutos</h2>
                    <p className="mt-3 mb-6 text-balance text-base sm:text-lg">Comece com uma foto, um PDF ou o link do seu cardápio.</p>
                    <SignupLink />
                </div>
            </section>
        </main>
        <Footer compactDesktop />
        <SupportButton showFloating={showSupport} floatingClassName="!z-40" bottomClassName="bottom-6" />
    </div>;
}
