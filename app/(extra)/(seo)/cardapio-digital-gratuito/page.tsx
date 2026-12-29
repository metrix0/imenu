import Link from "next/link";
import FreeMenuHero, { FreeMenuSignupLink } from "@/components/landing/FreeMenuHero";
import {
    ArrowRight, ChevronDown, ClipboardCheck, FileUp, Link2, QrCode, ShoppingBag,
} from "lucide-react";
import { WhatsAppDemoSurface } from "@/components/landing/DemoSurface";
import { IA_PLUS_PRICE_LABEL } from "@/lib/addons/products";
import { BLOG_SITE_URL } from "@/lib/seo/blogArticles";

const title = "Cardápio Digital Grátis e Sem Limites | iMenu";
const description = "Crie seu cardápio digital grátis para WhatsApp e QR Code. Receba pedidos ilimitados sem mensalidade nem comissão por pedido. Importe uma foto ou PDF com IA.";
const url = `${BLOG_SITE_URL}/cardapio-digital-gratuito`;
const image = {
    url: `${BLOG_SITE_URL}/images/CellphonePoster.jpg`,
    width: 1280,
    height: 720,
    alt: "Cardápio de pizzaria no celular com fotos, preços e adicionais",
};

export const metadata = {
    title,
    description,
    alternates: { canonical: url },
    openGraph: { title, description, url, siteName: "iMenu", type: "website", locale: "pt_BR", images: [image] },
    twitter: { card: "summary_large_image", title, description, images: [image] },
};

const benefits = [
    {
        icon: ShoppingBag,
        title: "Pedidos ilimitados",
        text: "Receba os itens, as quantidades e os adicionais no painel da loja, sem copiar mensagens do WhatsApp.",
    },
    {
        icon: Link2,
        title: "Link para WhatsApp",
        text: "O robô básico envia o link para o cliente. Você também pode usar o mesmo link na bio do Instagram.",
    },
    {
        icon: QrCode,
        title: "QR Code para o salão",
        text: "O cliente lê o código, escolhe os pratos e faz o pedido pelo celular. A equipe vê o número da mesa.",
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
        text: "Confira preços e tamanhos. Se vende lanches, por exemplo, inclua os adicionais e o preço de cada um.",
    },
    {
        icon: Link2,
        title: "Publique e compartilhe",
        text: "Abra o link no celular e monte um pedido para conferir o total. Depois, compartilhe o link no WhatsApp.",
    },
];

const questions = [
    {
        question: "O que significa “sem limites”?",
        answer: "Não há limite mensal de pedidos no plano grátis. Você pode receber pedidos de delivery, retirada e salão sem pagar mensalidade nem comissão por pedido.",
    },
    {
        question: "Quanto pago por um pedido de R$ 100?",
        answer: "O iMenu não cobra comissão pelo pedido. Se o cliente pagar os R$ 100 pelo Pix Online opcional, a taxa de processamento será de R$ 0,99 e você receberá R$ 99,01.",
    },
    {
        question: "Preciso enviar outro link quando mudo o preço de um prato?",
        answer: "Não. Atualize o preço no painel. O mesmo link e os QR Codes das mesas passam a exibir o novo valor quando o cliente abre o cardápio.",
    },
    {
        question: "Posso importar o cardápio que já tenho?",
        answer: "Sim. Envie uma foto, um PDF ou um link público compatível. A IA identifica os produtos e você revisa o resultado antes de publicar.",
    },
    {
        question: "O que muda se eu assinar o iMenu Plus?",
        answer: `Por ${IA_PLUS_PRICE_LABEL} por mês, você pode personalizar as cores do cardápio, remover a marca do iMenu e usar o robô com IA para concluir pedidos na conversa. No plano grátis, o robô básico envia o link.`,
    },
];

export default function Page() {
    return (
        <div className="bg-white text-[#1d1d1d]">
            <FreeMenuHero
                heading={<>Cardápio digital <span className="text-[#c43700]">grátis e sem limites</span></>}
                description="Receba pedidos ilimitados por link no WhatsApp ou QR Code, sem mensalidade nem comissão por pedido."
                signupLabel="Criar meu cardápio grátis"
            />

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
                <p className="mt-5 text-sm leading-relaxed text-gray-600">
                    O Pix Online é opcional e tem taxa de 0,99% sobre o valor recebido por esse meio.
                </p>
            </section>

            <section aria-labelledby="publicar-cardapio" className="bg-[#f7f8fa]">
                <div className="mx-auto max-w-6xl px-5 py-12 sm:px-8 sm:py-16">
                    <h2 id="publicar-cardapio" className="text-3xl font-extrabold tracking-tight sm:text-4xl">
                        Como criar um cardápio digital grátis para WhatsApp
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
                    <p className="mt-7 text-gray-700">
                        Ainda não tem um cardápio?{" "}
                        <Link href="/ferramentas/gerador-cardapio-digital" className="font-semibold text-[#b63500] underline">
                            Monte um rascunho grátis
                        </Link>.
                    </p>
                </div>
            </section>

            <div className="mx-auto max-w-6xl px-5 pt-12 sm:px-8 sm:pt-16">
                <section aria-labelledby="robo-whatsapp" className="grid items-center gap-6 rounded-2xl bg-[#f7f8fa] p-4 max-[370px]:-mx-3 sm:p-8 md:grid-cols-2 md:gap-10">
                    <div>
                        <h2 id="robo-whatsapp" className="text-balance text-3xl font-extrabold tracking-tight sm:text-4xl">
                            Teste o robô de WhatsApp com IA
                        </h2>
                        <p className="mt-3 max-w-md leading-relaxed text-gray-600">
                            No plano grátis, o robô envia o link do cardápio. No iMenu Plus ({IA_PLUS_PRICE_LABEL}/mês),
                            ele também fecha o pedido na conversa. Teste a versão Plus pedindo uma pizza de dois sabores.
                        </p>
                    </div>
                    <div className="min-w-0 max-[370px]:-mx-3">
                        <WhatsAppDemoSurface />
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
                    Publique seu cardápio e receba pedidos
                </h2>
                <FreeMenuSignupLink className="mt-5">Criar meu cardápio grátis</FreeMenuSignupLink>
            </section>
        </div>
    );
}
