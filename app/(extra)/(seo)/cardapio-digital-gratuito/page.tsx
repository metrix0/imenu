import Link from "next/link";
import Script from "next/script";
import {
    ArrowRight, ChevronDown, ClipboardCheck, FileUp, Link2, QrCode, ShoppingBag,
} from "lucide-react";
import PublicWhatsAppDemo from "@/components/landing/PublicWhatsAppDemo";
import { IA_PLUS_WHATSAPP_ORDERING } from "@/lib/addons/products";
import { PUBLIC_DEMO_RESTAURANT } from "@/lib/services/whatsappPublicDemo";

export const metadata = {
    title: "Cardápio Digital Gratuito para Restaurantes | iMenu",
    description:
        "Crie seu cardápio digital grátis com pedidos ilimitados, link próprio e QR Code. Experimente um cardápio de exemplo e publique o seu com o iMenu.",
    alternates: {
        canonical: "https://www.imenuapp.com.br/cardapio-digital-gratuito",
    },
};

const signup = "/restaurante/registrar";
const exampleMenu = `/${PUBLIC_DEMO_RESTAURANT.slug}`;
const primaryLink = "inline-flex min-h-12 items-center justify-center gap-2 rounded-lg bg-[#d93d00] px-5 py-3 font-semibold text-white transition-colors hover:bg-[#c43700] focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#d93d00]";
const secondaryLink = "inline-flex min-h-12 items-center justify-center rounded-lg border border-[#e2e5e9] bg-white px-5 py-3 font-semibold text-[#1d1d1d] transition-colors hover:bg-[#f1f3f5] focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#626973]";

const benefits = [
    {
        icon: ShoppingBag,
        title: "Pedidos ilimitados",
        text: "Receba pedidos de delivery e retirada sem mensalidade ou comissão por pedido.",
    },
    {
        icon: Link2,
        title: "Um link para compartilhar",
        text: "Divulgue seu cardápio no WhatsApp, Instagram ou Google e atualize preços e produtos no mesmo link.",
    },
    {
        icon: QrCode,
        title: "QR Code para o salão",
        text: "Coloque o QR Code nas mesas para que seus clientes abram o cardápio e façam pedidos pelo celular.",
    },
];

const steps = [
    {
        icon: FileUp,
        title: "Importe seu cardápio",
        text: "Envie uma foto ou PDF. A IA identifica os itens e preços. Se preferir, cadastre os produtos manualmente.",
    },
    {
        icon: ClipboardCheck,
        title: "Revise os produtos",
        text: "Confira as categorias, os preços e os adicionais antes de publicar.",
    },
    {
        icon: Link2,
        title: "Publique e compartilhe",
        text: "Copie seu link para divulgar online ou coloque o QR Code nas mesas.",
    },
];

const questions = [
    {
        question: "O cardápio digital do iMenu é grátis mesmo?",
        answer: "Sim. O plano gratuito inclui o cardápio digital, pedidos ilimitados, link para compartilhar e QR Code para mesas, sem mensalidade ou comissão do iMenu por pedido.",
    },
    {
        question: "Posso importar o cardápio que já tenho?",
        answer: "Sim. Envie uma foto, um PDF ou um link público compatível. A IA identifica os produtos e você revisa o resultado antes de publicar.",
    },
    {
        question: "O robô de WhatsApp com IA está no plano grátis?",
        answer: "O plano grátis inclui o robô básico de WhatsApp. O robô que conversa sobre o cardápio e finaliza pedidos com IA faz parte do iMenu Plus. Você pode experimentar a demonstração nesta página.",
    },
];

export default function Page() {
    return (
        <div className="bg-white text-[#1d1d1d]">
            <section className="bg-[#fff4ed]">
                <div id="free-menu-hero" className="relative mx-auto grid max-w-6xl items-center gap-5 px-5 pt-6 pb-8 sm:px-8 md:grid-cols-2 md:gap-8 lg:gap-16">
                    <div className="min-w-0">
                        <h1 className="max-w-2xl text-balance text-[clamp(2.25rem,5vw,4rem)] font-extrabold leading-[1.04] tracking-[-0.045em]">
                            Crie seu cardápio digital <span className="text-[#c43700]">grátis</span>
                        </h1>
                        <p className="mt-5 max-w-md text-lg leading-relaxed text-gray-700">
                            Publique seu cardápio com link e QR Code. Receba pedidos ilimitados sem mensalidade ou comissão por pedido.
                        </p>
                        <div className="mt-7 flex flex-wrap gap-3">
                            <Link href={signup} className={primaryLink}>
                                Criar meu cardápio
                                <ArrowRight aria-hidden="true" size={18} />
                            </Link>
                            <Link id="free-menu-example-link" href={exampleMenu} target="_blank" rel="noopener" className={secondaryLink}>
                                Abrir cardápio de exemplo
                            </Link>
                        </div>
                        <svg aria-hidden="true" viewBox="0 0 48 48" fill="none" className="mx-auto mt-4 h-10 w-10 text-[#c43700] md:hidden">
                            <path d="M13 5 C13 21 24 26 24 40 M13 29 L24 40 L35 29" stroke="currentColor" strokeWidth="2.8" strokeLinecap="round" strokeLinejoin="round" />
                        </svg>
                    </div>
                    <iframe
                        id="free-menu-demo"
                        src={exampleMenu}
                        title="Cardápio da Pizzaria La Grucia"
                        className="block mx-auto h-[30rem] w-full min-w-0 max-w-[28rem] md:mx-0 rounded-2xl border border-[#e2e5e9] bg-white shadow-[0_20px_55px_-36px_rgba(144,47,9,0.5)] sm:h-[37rem]"
                    />
                    <svg aria-hidden="true" id="free-menu-arrow" fill="none" className="pointer-events-none absolute inset-0 hidden h-full w-full overflow-visible text-[#c43700] md:block">
                        <path stroke="currentColor" strokeWidth="2.8" strokeLinecap="round" strokeLinejoin="round" />
                    </svg>
                    <Script id="free-menu-demo-scrollbar" strategy="afterInteractive">{`
                        (() => {
                            const reserveScrollbar = (frame) => {
                                if (frame?.id !== "free-menu-demo") return;
                                try {
                                    const root = frame.contentDocument?.documentElement;
                                    if (root) {
                                        root.style.scrollbarGutter = "auto";
                                        root.style.scrollbarWidth = "none";
                                    }
                                } catch { /* The frame may be navigating. */ }
                            };
                            document.addEventListener("load", (event) => reserveScrollbar(event.target), true);
                            reserveScrollbar(document.getElementById("free-menu-demo"));
                            const hero = document.getElementById("free-menu-hero");
                            const button = document.getElementById("free-menu-example-link");
                            const frame = document.getElementById("free-menu-demo");
                            const arrow = document.querySelector("#free-menu-arrow path");
                            if (!hero || !button || !frame || !arrow) return;
                            const alignArrow = () => {
                                const h = hero.getBoundingClientRect();
                                const b = button.getBoundingClientRect();
                                const f = frame.getBoundingClientRect();
                                const x = b.right - h.left + 12;
                                const y = b.top + b.height / 2 - h.top;
                                const endX = f.left - h.left - 14;
                                const endY = Math.max(f.top + 50 - h.top, y - 28);
                                const span = endX - x;
                                if (span < 34) { arrow.removeAttribute("d"); return; }
                                arrow.setAttribute("d", "M" + x + " " + y + " C" + (x + span * .45) + " " + (y + 10) + " " + (endX - span * .25) + " " + (endY + 10) + " " + endX + " " + endY + " M" + (endX - 16) + " " + (endY - 5) + " L" + endX + " " + endY + " L" + (endX - 10) + " " + (endY + 13));
                            };
                            const observer = new ResizeObserver(() => {
                                if (!hero.isConnected) { observer.disconnect(); return; }
                                alignArrow();
                            });
                            [hero, button, frame].forEach((el) => observer.observe(el));
                            alignArrow();
                        })();
                    `}</Script>
                </div>
            </section>

            <section aria-labelledby="recursos-gratis" className="mx-auto max-w-6xl px-5 py-12 sm:px-8 sm:py-16 md:py-20">
                <h2 id="recursos-gratis" className="text-3xl font-extrabold tracking-tight sm:text-4xl">
                    O que está incluído no plano grátis
                </h2>
                <ul className="mt-8 grid gap-6 md:grid-cols-3">
                    {benefits.map(({ icon: Icon, title, text }) => (
                        <li key={title} className="rounded-2xl bg-[#f7f8fa] p-5 sm:p-6">
                            <Icon aria-hidden="true" className="mb-4 text-[#c43700]" size={24} />
                            <h3 className="text-xl font-bold">{title}</h3>
                            <p className="mt-2 leading-relaxed text-gray-600">{text}</p>
                        </li>
                    ))}
                </ul>
            </section>

            <section aria-labelledby="publicar-cardapio" className="bg-[#f7f8fa]">
                <div className="mx-auto max-w-6xl px-5 py-12 sm:px-8 sm:py-16">
                    <h2 id="publicar-cardapio" className="text-3xl font-extrabold tracking-tight sm:text-4xl">
                        Do cardápio impresso ao primeiro pedido
                    </h2>
                    <ol className="mt-8 grid gap-7 md:grid-cols-3">
                        {steps.map(({ icon: Icon, title, text }) => (
                            <li key={title} className="flex items-start gap-4">
                                <span className="flex size-11 shrink-0 items-center justify-center rounded-xl bg-[#fff0e8] text-[#c43700]">
                                    <Icon aria-hidden="true" size={21} />
                                </span>
                                <div>
                                    <h3 className="text-lg font-bold">{title}</h3>
                                    <p className="mt-1 leading-relaxed text-gray-600">{text}</p>
                                </div>
                            </li>
                        ))}
                    </ol>
                </div>
            </section>

            <div className="mx-auto max-w-6xl px-5 pt-12 sm:px-8 sm:pt-16">
                <section aria-labelledby="robo-whatsapp" className="grid items-center gap-6 rounded-2xl bg-[#f7f8fa] p-4 sm:p-8 md:grid-cols-2 md:gap-10">
                    <div>
                        <h2 id="robo-whatsapp" className="text-3xl font-extrabold tracking-tight sm:text-4xl">
                            Testar robô WhatsApp
                        </h2>
                        <p className="mt-3 max-w-md leading-relaxed text-gray-600">
                            Pergunte sobre os sabores ou simule um pedido com a Pizzaria La Grucia. O {IA_PLUS_WHATSAPP_ORDERING.title} faz parte do iMenu Plus.
                        </p>
                    </div>
                    <div className="flex h-[28rem] min-w-0 flex-col sm:h-[30rem]">
                        <PublicWhatsAppDemo />
                    </div>
                </section>
            </div>

            <section aria-labelledby="perguntas" className="mx-auto grid max-w-6xl gap-7 px-5 py-12 sm:px-8 sm:py-16 md:grid-cols-[0.7fr_1.3fr] md:gap-12">
                <div>
                    <h2 id="perguntas" className="text-3xl font-extrabold tracking-tight sm:text-4xl">Perguntas frequentes</h2>
                    <Link href="/cardapio-digital" className="mt-3 inline-flex items-center gap-2 font-semibold text-[#b63500] underline underline-offset-4">
                        Compare 5 opções de cardápio digital
                        <ArrowRight aria-hidden="true" size={16} />
                    </Link>
                </div>
                <div className="space-y-3">
                    {questions.map(({ question, answer }) => (
                        <details key={question} className="group rounded-xl border border-[#e2e5e9]">
                            <summary className="flex min-h-12 cursor-pointer list-none items-center justify-between gap-3 rounded-xl px-4 py-3 font-semibold focus-visible:outline-2 focus-visible:outline-[#d93d00] [&::-webkit-details-marker]:hidden">
                                {question}
                                <ChevronDown aria-hidden="true" className="size-5 shrink-0 transition-transform group-open:rotate-180" />
                            </summary>
                            <p className="px-4 pb-4 leading-relaxed text-gray-600">{answer}</p>
                        </details>
                    ))}
                </div>
            </section>

            <section aria-labelledby="criar-cardapio" className="bg-[#fff4ed] px-5 py-10 text-center sm:py-14">
                <h2 id="criar-cardapio" className="text-3xl font-extrabold tracking-tight sm:text-4xl">
                    Crie o cardápio do seu restaurante
                </h2>
                <Link href={signup} className={`mt-5 ${primaryLink}`}>
                    Criar meu cardápio
                    <ArrowRight aria-hidden="true" size={18} />
                </Link>
            </section>
        </div>
    );
}
