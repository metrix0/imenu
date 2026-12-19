"use client";

import { useEffect, useRef, useState } from "react";
import dynamic from "next/dynamic";
import Image from "next/image";
import Link from "next/link";
import { ArrowRight, Check, ChevronDown, ExternalLink, MessageCircle, QrCode, ReceiptText, ShoppingBag, Sparkles, Store, TicketPercent } from "lucide-react";
import SignupConfirmationHandler from "@/components/auth/SignupConfirmationHandler";
import Footer from "@/components/common/Footer";
import SupportButton from "@/components/common/SupportButton";
import Button from "@/components/ui/Button";
import Card from "@/components/ui/Card";
import { PageLoader } from "@/components/ui/Loader";
import Modal from "@/components/ui/Modal";
import { PanelIcon, WhatsAppButtonIcon } from "@/components/ui/PanelIcon";
import PanelShortcutPrompt from "@/components/ui/PanelShortcutPrompt";
import { IA_PLUS, IA_PLUS_PRICE_LABEL } from "@/lib/addons/products";
import BestSellers from "./BestSellers";
import { LANDING_AI_FEATURES, LandingAiIllustration } from "./LandingAiFeatures";
import LandingPhoneAnimation from "./LandingPhoneAnimation";
import useLandingPanel from "./useLandingPanel";

const PublicWhatsAppDemo = dynamic(() => import("./PublicWhatsAppDemo"), { loading: () => <PageLoader /> });
const container = "mx-auto w-full max-w-[1240px] px-5 sm:px-8 lg:px-12";
const title = "text-balance text-[1.75rem] font-extrabold leading-[1.12] tracking-[-0.035em] sm:text-4xl lg:text-[2.625rem]";
const muted = "text-[color:var(--panel-muted)]";
const action = "inline-flex items-center justify-center gap-2 rounded-lg bg-[#d93d00] font-semibold text-white transition-colors hover:bg-[#c43700] focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#d93d00]";
const signup = "/restaurante/registrar";
const benefits = [
    { icon: Store, title: "Cardápio online", text: "Organize categorias, fotos, preços e adicionais. Compartilhe um único link nas redes sociais." },
    { icon: ShoppingBag, title: "Delivery e retirada", text: "Defina áreas de entrega, receba encomendas e acompanhe cada pedido no painel." },
    { icon: QrCode, title: "QR Code na mesa", text: "Deixe o cliente pedir pelo celular ou registre o pedido pelo painel do garçom." },
    { icon: MessageCircle, title: "WhatsApp", text: "Use o robô básico para enviar o link do cardápio e as informações da sua loja." },
    { icon: TicketPercent, title: "Cupons e fidelidade", text: "Ofereça descontos e recompense quem volta a comprar." },
    { icon: ReceiptText, title: "Gestão de vendas", text: "Imprima pedidos, acompanhe o faturamento e faça o fechamento do caixa." },
];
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
        <nav aria-label="Página inicial" className={"hidden gap-7 text-sm font-medium lg:flex " + muted}>
            <a className="hover:text-brand" href="#recursos">Recursos</a>
            <a className="hover:text-brand" href="#demo">Demonstração</a>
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
    return <section className={container + " grid items-center gap-7 pt-6 pb-8 md:grid-cols-[1.18fr_1fr] md:gap-0 md:py-10 lg:py-14"}>
        <div className="relative z-10 mx-auto max-w-xl text-center md:mx-0 md:max-w-none md:text-left">
            <h1 className="text-[clamp(1.7rem,9.15vw,3.25rem)] leading-[1.08] font-extrabold tracking-[-0.05em] md:text-[clamp(2rem,4.9vw,3.85rem)]">
                Cardápio Digital<br /> Grátis com<br /> <span className="text-brand">Inteligência Artificial</span>
            </h1>
            <p className={muted + " mx-auto mt-4 max-w-[29rem] text-base leading-relaxed text-pretty md:mx-0 lg:mt-6 lg:text-xl"}>
                Compartilhe seu link ou QR Code e receba pedidos ilimitados no delivery e nas mesas, sem pagar comissão.
            </p>
            <div className="mt-6 flex flex-wrap items-center justify-center gap-x-6 gap-y-4 md:justify-start lg:mt-8">
                <SignupLink />
                <a href="#demo" className="hidden items-center gap-2 font-semibold hover:text-brand lg:inline-flex">
                    Ver demonstração <PanelIcon icon={ChevronDown} iconSize={17} />
                </a>
            </div>
            <div className={muted + " mt-3 flex justify-center gap-4 text-xs sm:text-sm md:justify-start"}>
                {["Sem cartão", "Grátis para sempre"].map(label => <span key={label} className="inline-flex items-center gap-1">
                    <PanelIcon icon={Check} iconSize={16} className="text-green" /> {label}
                </span>)}
            </div>
        </div>
        <a href="#demo" aria-label="Ver demonstrações do cardápio e do robô" className="relative isolate mx-auto aspect-square w-full max-w-[21rem] md:max-w-[31rem]">
            <div className="absolute inset-[6%] rounded-full bg-gradient-to-tr from-[#ff8b45] via-[#ffba87] to-[#fff2e5] ring-1 ring-[#ffe3d1] ring-offset-[12px]" />
            <div className="absolute inset-y-0 left-1/2 w-[47%] -translate-x-1/2 drop-shadow-[0_18px_16px_rgba(83,36,12,0.2)]">
                <div className="absolute -inset-x-[10%] -top-[12.5%] h-[119%] [clip-path:inset(8%_5%_4%_6%_round_15%/7%)]">
                    <LandingPhoneAnimation menuLoop />
                </div>
            </div>
            <PanelIcon icon={Sparkles} iconSize={40} className="absolute top-[9%] right-[8%] rotate-12 fill-white text-brand" />
            <div className="absolute bottom-[17%] left-0 flex items-center gap-2 rounded-xl border border-black/5 bg-white p-2 pr-3 shadow-[0_10px_30px_-8px_rgba(83,36,12,0.24)] lg:gap-3 lg:p-3 lg:pr-5">
                <Image src="/images/menu-examples/pizza-de-exemplo.webp" alt="" width={56} height={56} className="size-9 rounded-lg object-cover lg:size-12" />
                <div className="text-xs lg:text-base">
                    <div className="flex items-center gap-1 font-bold"><PanelIcon icon={Check} className="text-green" iconSize={16} /> Pedido recebido</div>
                    <div className={muted + " mt-0.5 text-[11px] lg:text-sm"}>1× Pizza 4 Queijos</div>
                </div>
            </div>
        </a>
    </section>;
}

function AiFeatures() {
    return <section id="recursos" className={container + " py-12 sm:py-20"}>
        <h2 className={title + " text-center"}>Do cardápio ao pedido, com IA</h2>
        <div className="mt-7 grid gap-5 sm:mt-10 sm:grid-cols-2 lg:grid-cols-4">
            {LANDING_AI_FEATURES.map(feature => <article key={feature.id} className="flex gap-3 sm:block">
                <div className="hidden sm:block"><LandingAiIllustration feature={feature.id} /></div>
                <span className="grid size-10 shrink-0 place-items-center rounded-lg bg-brand/10 text-brand sm:hidden">
                    <PanelIcon icon={feature.icon} iconSize={20} />
                </span>
                <div>
                    <h3 className="text-lg font-bold tracking-tight sm:mt-5">{feature.title.split(":")[0]}</h3>
                    <p className={muted + " mt-1 text-sm leading-relaxed sm:text-base"}>{feature.description}</p>
                </div>
            </article>)}
        </div>
        <p className={muted + " mt-6 text-sm text-pretty sm:mt-8 sm:text-center"}>
            O Scan é grátis e o Assistente tem uso gratuito limitado. Vendas IA e o robô com IA fazem parte do <a href="#planos" className="underline underline-offset-2">plano pago</a>.
        </p>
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
    return <>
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
        <a href={src} target="_blank" rel="noopener" className="flex items-center justify-center gap-2 text-sm font-semibold text-[#c43700]">
            Abrir cardápio em outra aba <PanelIcon icon={ExternalLink} iconSize={16} />
        </a>
    </>;
}

function Demos({ exampleMenu }: { exampleMenu: string }) {
    const [demo, setDemo] = useState<"menu" | "robot" | null>(null);
    useEffect(() => {
        if (new URLSearchParams(window.location.search).get("testar-robo") !== "1") return;
        document.getElementById("testar-robo")?.scrollIntoView({ block: "center", behavior: "instant" });
        setDemo("robot");
    }, []);
    function close() {
        setDemo(null);
        const url = new URL(window.location.href);
        if (url.searchParams.has("testar-robo")) {
            url.searchParams.delete("testar-robo");
            window.history.replaceState(window.history.state, "", url.pathname + url.search + url.hash);
        }
    }
    return <section id="demo" className="bg-[#fff5ef]">
        <div className={container + " grid items-center gap-6 py-10 md:grid-cols-[1fr_1.35fr] md:py-14"}>
            <div>
                <h2 className={title}>Teste como cliente</h2>
                <p className={muted + " mt-3"}>Explore uma pizzaria de exemplo, sem criar uma conta.</p>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
                <Button variant="secondary" onClick={() => setDemo("menu")} className="!min-h-14 !text-base"
                    leftIcon={<PanelIcon icon={ShoppingBag} iconSize={20} className="text-brand" />}>Testar cardápio</Button>
                <Button id="testar-robo" variant="secondary" onClick={() => setDemo("robot")} className="!min-h-14 !text-base"
                    leftIcon={<WhatsAppButtonIcon />}>Testar robô WhatsApp</Button>
            </div>
        </div>
        <Modal open={demo !== null} onClose={close} height={680} fixedHeight showCloseButton className="!max-w-lg" bodyClassName="flex min-h-0 flex-1 flex-col">
            <div className="flex h-full min-h-0 flex-col gap-4 p-4 sm:p-5">
                <h2 className="pr-10 text-lg font-semibold sm:text-xl">{demo === "menu" ? "Testar cardápio" : "Testar robô WhatsApp"}</h2>
                {demo === "menu" && <MenuDemo src={exampleMenu} />}
                {demo === "robot" && <PublicWhatsAppDemo />}
            </div>
        </Modal>
    </section>;
}

function FreePlan() {
    return <section className={container + " py-12 sm:py-20"}>
        <h2 className={title + " text-center"}>O que você recebe de graça</h2>
        <ul className="mt-8 grid gap-6 sm:grid-cols-2 lg:mt-12 lg:grid-cols-3 lg:gap-10">
            {benefits.map(({ icon, title, text }) => <li key={title} className="flex gap-3">
                <span className="grid size-10 shrink-0 place-items-center rounded-lg bg-brand/10 text-brand">
                    <PanelIcon icon={icon} iconSize={21} />
                </span>
                <div>
                    <h3 className="text-lg font-bold tracking-tight">{title}</h3>
                    <p className={muted + " mt-1 text-sm leading-relaxed sm:text-base"}>{text}</p>
                </div>
            </li>)}
        </ul>
        <Card id="planos" className="mt-10 grid gap-6 sm:mt-14 sm:!p-8 md:grid-cols-2 md:gap-10">
            <div className="flex flex-col items-start justify-center">
                <h3 className="text-2xl font-bold tracking-tight">iMenu Grátis</h3>
                <p className="my-4 text-4xl font-extrabold tracking-tight">R$ 0 <span className={muted + " text-base font-medium tracking-normal"}>/ mês</span></p>
                <p className={muted + " mb-6"}>Todos os recursos acima, sem limite de pedidos e sem comissão por venda.</p>
                <SignupLink />
            </div>
            <div className="border-t border-[var(--panel-border)] pt-6 md:border-t-0 md:border-l md:pt-0 md:pl-10">
                <h3 className="text-lg font-bold">{IA_PLUS.name} <span className={muted + " text-sm font-normal"}>· opcional</span></h3>
                <p className="mt-2 font-semibold">{IA_PLUS_PRICE_LABEL} / mês</p>
                <p className={muted + " mt-2 text-sm leading-relaxed"}>Tudo do grátis, mais automações de marketing, personalização de cores e recursos avançados de IA.</p>
                <details className="group mt-2 text-sm">
                    <summary className="flex cursor-pointer list-none items-center justify-between gap-2 py-3 font-semibold">
                        Comparar planos <PanelIcon icon={ChevronDown} iconSize={17} className="group-open:rotate-180" />
                    </summary>
                    <table className="w-full text-left text-xs sm:text-sm">
                        <thead><tr><th className="py-2">Recurso</th><th>Grátis</th><th>Plus</th></tr></thead>
                        <tbody>{[
                            ["Pedidos", "Ilimitados", "Ilimitados"],
                            ["Scan com IA", "Sim", "Sim"],
                            ["Mídia por item", "1 foto", "Até 3 mídias"],
                            ["Robô WhatsApp", "Básico", "Com IA"],
                            ["Vendas IA", "Não", "Sim"],
                            ["Cores da loja", "Padrão", "Editáveis"],
                        ].map(([name, free, paid]) => <tr key={name} className="border-t border-[var(--panel-border)]">
                            <th className="py-3 pr-1 font-medium">{name}</th><td className="pr-1">{free}</td><td>{paid}</td>
                        </tr>)}</tbody>
                    </table>
                    <Link href="/painel/planos?plus=1" className="mt-3 inline-block font-semibold underline underline-offset-4">Ver todos os benefícios</Link>
                </details>
            </div>
        </Card>
    </section>;
}

export default function LandingRevamp({ exampleMenu }: { exampleMenu: string }) {
    return <div className="isolate bg-white text-[color:var(--panel-text)]">
        <SignupConfirmationHandler />
        <Header />
        <main>
            <Hero />
            <div className="border-y border-[var(--panel-border)] bg-[var(--panel-background)]">
                <BestSellers compact />
            </div>
            <AiFeatures />
            <Demos exampleMenu={exampleMenu} />
            <FreePlan />
            <section id="duvidas" className="mx-auto max-w-3xl px-5 pb-12 sm:pb-20">
                <h2 className={title + " mb-6 text-center"}>Dúvidas frequentes</h2>
                {questions.map(([question, answer]) => <details key={question} className="group border-b border-[var(--panel-border)]">
                    <summary className="flex cursor-pointer list-none items-center justify-between gap-4 py-5 font-semibold">
                        {question} <PanelIcon icon={ChevronDown} iconSize={18} className="shrink-0 group-open:rotate-180" />
                    </summary>
                    <p className={muted + " pb-5 leading-relaxed"}>{answer}</p>
                </details>)}
            </section>
            <section className="bg-[#fff5ef] px-5 py-12 text-center sm:py-16">
                <h2 className={title + " mb-6"}>Crie seu cardápio digital hoje</h2>
                <SignupLink />
            </section>
        </main>
        <Footer compactDesktop />
        <SupportButton floatingClassName="!z-40" bottomClassName="bottom-6" />
    </div>;
}
