"use client";

import { useEffect, useRef, useState, type ReactNode, type RefObject } from "react";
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
import { LandingSearchableResourceComparison } from "./LandingResourceComparison";
import styles from "./LandingRevamp.module.css";
import BestSellers from "./BestSellers";
import LandingAiShowcase from "./LandingAiShowcase";
import LandingPhoneAnimation from "./LandingPhoneAnimation";
import LandingDemoFailure from "./LandingDemoFailure";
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
            <a className="hidden hover:text-[color:var(--panel-text)] xl:inline" href="#ia">Inteligência Artificial</a>
            <a className="hover:text-[color:var(--panel-text)]" href="#demo">Demonstração</a>
            <a className="hover:text-[color:var(--panel-text)]" href="#recursos">Recursos</a>
            <a className="hover:text-[color:var(--panel-text)]" href="#planos">Planos</a>
            <a className="hover:text-[color:var(--panel-text)]" href="#duvidas">Dúvidas</a>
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
    const stage = useRef<HTMLDivElement>(null);
    useEffect(() => {
        const node = stage.current;
        if (!node || !("IntersectionObserver" in window)) return;
        const observer = new IntersectionObserver(([entry]) => {
            node.dataset.offscreen = String(!entry.isIntersecting);
        });
        observer.observe(node);
        return () => observer.disconnect();
    }, []);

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
            <p className={muted + " mx-auto mt-6 max-w-[30em] text-[15px] leading-normal text-pretty md:mx-0 lg:text-base"}>
                A IA cria sua loja online com uma foto do cardápio. <br className="hidden lg:block" />Receba pedidos pelo link, WhatsApp ou QR Code na mesa.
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
        <div ref={stage} className={styles.stage} aria-hidden="true">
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

type MenuStatus = "loading" | "ready" | "failed";

function MenuDemo({ src, status, setStatus }: { src: string; status: MenuStatus; setStatus: (status: MenuStatus) => void }) {
    const frame = useRef<HTMLIFrameElement>(null);
    useEffect(() => {
        if (status !== "loading") return;
        // Images and third-party scripts can delay iframe load long after the menu is usable.
        const check = window.setInterval(() => {
            const doc = frame.current?.contentDocument;
            if (!doc || doc.readyState === "loading" || doc.URL === "about:blank") return;
            if (!doc.querySelector("[data-loyalty-history-enabled]")) {
                setStatus("failed");
                return;
            }
            // The item modal locks scrolling. Keep the embedded menu the same width in both states.
            const style = doc.createElement("style");
            style.textContent = "html { scrollbar-width: none } html::-webkit-scrollbar { display: none }";
            doc.head.appendChild(style);
            setStatus("ready");
        }, 200);
        const timer = window.setTimeout(() => setStatus("failed"), 15000);
        return () => { window.clearInterval(check); window.clearTimeout(timer); };
    }, [status, setStatus]);
    return (
        <div className="relative flex min-h-0 flex-1 items-center justify-center overflow-hidden rounded-lg border border-[var(--panel-border)]">
            {status === "failed" ? <LandingDemoFailure message="Não foi possível abrir o cardápio aqui." onRetry={() => setStatus("loading")}>
                <a href={src} target="_blank" rel="noopener" className="inline-flex min-h-10 items-center gap-1.5 rounded text-sm font-medium text-brand hover:text-[#c43700] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand">
                    Abrir em outra aba <PanelIcon icon={ExternalLink} iconSize={14} />
                </a>
            </LandingDemoFailure> : <>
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

function MenuDemoArticle({ src }: { src: string }) {
    const [status, setStatus] = useState<MenuStatus>("loading");
    return <article data-enter="" id="testar-cardapio" className="min-w-0 scroll-mt-5">
        <div className={styles.demoTitle}>
            <h3 className="flex items-center gap-2"><PanelIcon icon={ShoppingBag} iconSize={20} className="text-brand" />Cardápio digital</h3>
            {status !== "failed" && <a href={src} target="_blank" rel="noopener" className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--panel-border)] bg-white px-2.5 text-xs font-medium text-brand hover:text-[#c43700] sm:text-sm">
                Abrir em outra aba <PanelIcon icon={ExternalLink} iconSize={14} />
            </a>}
        </div>
        <DemoSurface><MenuDemo src={src} status={status} setStatus={setStatus} /></DemoSurface>
    </article>;
}

function Demos({ exampleMenu }: { exampleMenu: string }) {
    useEffect(() => {
        if (new URLSearchParams(window.location.search).get("testar-robo") === "1") {
            document.getElementById("testar-robo")?.scrollIntoView({ block: "start", behavior: "instant" });
        }
    }, []);
    return <section id="demo" className="bg-[var(--panel-background)] px-4 py-10 md:py-[5svh]">
        <div data-enter="" className="text-center">
            <h2 className={title}>Experimente <span className="text-brand">como cliente</span></h2>
        </div>
        <div className="mx-auto mt-6 grid max-w-[50rem] gap-10 md:grid-cols-2 md:gap-6 lg:gap-12">
            <MenuDemoArticle src={exampleMenu} />
            <article data-enter="" id="testar-robo" className="min-w-0 scroll-mt-5">
                <h3 className={styles.demoTitle}><PanelIcon icon={WhatsApp} iconSize={20} className="text-[#008069]" />Atendimento pelo WhatsApp</h3>
                <DemoSurface><PublicWhatsAppDemo suggestMessages /></DemoSurface>
            </article>
        </div>
    </section>;
}

const examples = [
    { icon: ShoppingBag, title: "Cardápio online e WhatsApp", images: [1, 2, 3].map(index => `/images/Menu_Mockup_${index}.png`),
        alt: "Cardápio digital de uma hamburgueria com fotos, preços e adicionais",
        text: "Venda pelo cardápio digital e pelo WhatsApp de graça, sem comissão. Receba pedidos para entrega, retirada ou encomenda." },
    { icon: QrCode, title: "QR Code nas mesas", images: ["/images/QRCodeMesa.png"],
        alt: "Cliente abrindo o cardápio pelo QR Code da mesa",
        text: "O cliente aponta a câmera e faz o pedido pelo navegador. Sua equipe também pode lançar os pedidos pelo painel do garçom." },
    { icon: ChartNoAxesCombined, title: "Gestão de pedidos e vendas com IA", images: ["/images/MonitorGraph.png"],
        alt: "Painel de pedidos e gráfico de faturamento do restaurante",
        text: "Gerencie pedidos e acompanhe o faturamento grátis. Com o plano Plus, a IA também sugere como vender mais." },
];
function FreeFeatureShowcase() {
    const [selected, setSelected] = useState(0);
    const [open, setOpen] = useState(true);
    // Next Image calls onLoad after decoding. Keep the current preview until the next one is ready.
    const [loaded, setLoaded] = useState<Set<string>>(() => new Set());
    const [shown, setShown] = useState<number | null>(null);
    function markLoaded(src: string) {
        setLoaded(previous => new Set(previous).add(src));
    }
    useEffect(() => {
        if (examples[selected].images.every(src => loaded.has(src))) setShown(selected);
    }, [loaded, selected]);
    return <div className="grid items-center gap-6 [overflow-anchor:none] md:grid-cols-2 md:gap-12">
        <div data-enter="">
            <h2 className={title}><span className="whitespace-nowrap">Venda sem taxas,</span>{" "}<span className="whitespace-nowrap">sem limites.</span>{" "}<span className="block text-brand">Grátis para sempre.</span></h2>
            <div className={styles.accordion + " mt-6 divide-y divide-[var(--panel-border)]"}>
                {examples.map(({ title, icon, text }, i) => <CollapsibleSection key={title} title={title}
                    titleClassName="text-base font-semibold sm:text-lg" compactHeader chevronSize="md" className="py-3"
                    icon={<PanelIcon icon={icon} iconSize={21} className={open && selected === i ? "text-brand" : muted} />}
                    open={open && selected === i} onOpenChange={expanded => { setSelected(i); setOpen(expanded); }}>
                    <p className={muted + " leading-relaxed"}>{text}</p>
                </CollapsibleSection>)}
            </div>
        </div>
        <div data-enter="" className={styles.showcase}>
            {examples.map(({ title, images, alt }, i) => (
                <div key={title} className={styles.preview} aria-hidden={shown !== i}>
                    {images.map((src, index) => (
                        <Image key={src} src={src} loading="lazy" onLoad={() => markLoaded(src)}
                            alt={index === images.length - 1 ? alt : ""}
                            {...(images.length === 1
                                ? { fill: true, sizes: "(max-width: 767px) 85vw, 500px", className: "object-contain" }
                                : { width: 270, height: 570, sizes: "(max-width: 767px) 32vw, 220px" })} />
                    ))}
                </div>
            ))}
        </div>
    </div>;
}

function FreeFeatures() {
    return <section id="recursos" className={container + " py-12 sm:py-16 lg:pt-24 lg:pb-16"}>
        <FreeFeatureShowcase />
        <section data-enter="" id="comparacao" className="mx-auto mt-8 max-w-4xl sm:mt-10 lg:mt-12">
            <LandingSearchableResourceComparison />
        </section>
    </section>;
}

function LandingSupport({ main }: { main: RefObject<HTMLElement | null> }) {
    const [showSupport, setShowSupport] = useState(true);
    useEffect(() => {
        if (!main.current || !("IntersectionObserver" in window)) return;
        // Keep the support shortcut clear of interactive demos and disclosure controls.
        const narrow = window.matchMedia("(max-width: 1160px)");
        const visible = new Set<Element>();
        const update = () => setShowSupport(!narrow.matches || !visible.size);
        const observer = new IntersectionObserver(entries => {
            for (const entry of entries) {
                if (entry.isIntersecting) visible.add(entry.target);
                else visible.delete(entry.target);
            }
            update();
        });
        narrow.addEventListener("change", update);
        main.current.querySelectorAll("#ia, #demo, #recursos, #comparacao, #planos, #duvidas").forEach(node => observer.observe(node));
        return () => { observer.disconnect(); narrow.removeEventListener("change", update); };
    }, [main]);
    return <SupportButton showFloating={showSupport} floatingClassName="!z-40" bottomClassName="bottom-6" />;
}

export default function LandingRevamp({ exampleMenu }: { exampleMenu: string }) {
    const main = useRef<HTMLElement>(null);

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
            <section id="ia" className={container + " py-12 sm:py-16 lg:py-20"}>
                <h2 data-enter="" className={title + " mb-8 text-center lg:mb-12"}>Venda mais com a <span className="text-brand">IA do iMenu</span></h2>
                <LandingAiShowcase />
            </section>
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
                    <h2 className={title}>Seu cardápio pronto em 3 minutos</h2>
                    <p className="mt-3 mb-6 text-balance text-base sm:text-lg">Comece com uma foto, um PDF ou o link do seu cardápio.</p>
                    <SignupLink />
                </div>
            </section>
        </main>
        <Footer compactDesktop />
        <LandingSupport main={main} />
    </div>;
}
