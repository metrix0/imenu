import Image from "next/image";
import MenuCostCalculator from "@/components/landing/MenuCostCalculator";
import { IA_PLUS_PRICE_LABEL } from "@/lib/addons/products";
import Link from "next/link";
import FreeMenuHero, { FreeMenuSignupLink } from "@/components/landing/FreeMenuHero";
import { WhatsAppDemoSurface } from "@/components/landing/DemoSurface";
import { BLOG_SITE_URL } from "@/lib/seo/blogArticles";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import { faChevronDown } from "@fortawesome/free-solid-svg-icons";

const faq = [
    {
        question: "Qual é o melhor cardápio digital grátis para delivery?",
        answer:
            "Até 30 pedidos por mês, iMenu, Goomer e MenuDino têm opções gratuitas. A partir do 31º, o iMenu continua sem mensalidade nem comissão por pedido. Na Goomer, você pode pagar pelo excedente. No MenuDino, é preciso mudar de plano.",
    },
    {
        question: "Qual é a diferença entre o iMenu grátis e o Plus?",
        answer:
            `O cardápio grátis inclui pedidos ilimitados, QR Code nas mesas e o robô básico de WhatsApp. O iMenu Plus custa ${IA_PLUS_PRICE_LABEL} por mês e inclui personalização de cores e o robô com IA que finaliza pedidos na conversa. Nos dois planos, o Pix Online é opcional e tem taxa de processamento de 0,99% sobre o valor pago por esse meio.`,
    },
    {
        question: "Como funciona o cardápio digital grátis para WhatsApp?",
        answer:
            "Você pode enviar o link do cardápio na conversa ou configurar o robô do iMenu para enviá-lo. O cliente abre o link, escolhe os produtos e finaliza o pedido no cardápio. A equipe recebe os itens e os adicionais no painel do restaurante.",
    },
    {
        question: "Como criar um cardápio digital grátis?",
        answer:
            "Crie uma conta no iMenu, importe uma foto ou um PDF do seu cardápio e confira os preços. Depois, publique o link e abra-o no celular para testar antes de enviar aos clientes.",
    },
    {
        question: "Preciso gerar outro QR Code quando mudar os preços?",
        answer:
            "Não. No iMenu, você pode alterar preços, fotos e produtos sem mudar o link do cardápio. Quem abrir o QR Code da mesa ou o link do WhatsApp verá o cardápio atualizado.",
    },
    {
        question: "O que é um cardápio digital?",
        answer:
            "É um menu online que o cliente abre por link ou QR Code para consultar fotos, preços e opções. Em um cardápio com pedidos, ele também escolhe os itens e envia o pedido ao restaurante.",
    },
    {
        question: "Todo cardápio por QR Code permite pedir da mesa?",
        answer:
            "Não. Alguns códigos só abrem a lista de pratos. Se quiser receber pedidos sem chamar o garçom, confira se o sistema identifica a mesa e envia os itens para a equipe. No iMenu, isso está incluído no plano grátis.",
    },
];

const comparisonRows = [
    {
        name: "iMenu",
        href: "/cardapio-digital-gratuito",
        // /restaurante/dados/termos
        logo: "/logos/LogoMark_Brand.png",
        features: "Link de pedidos, QR Code na mesa, importação de cardápio com IA e robô básico de WhatsApp.",
        offer: "Grátis com pedidos ilimitados",
        price: "Sem mensalidade ou comissão por pedido. Pix Online opcional com taxa de 0,99%.",
    },
    {
        name: "Saipos",
        href: "/saipos",
        // https://saipos.com/planos-e-precos
        logo: "https://www.google.com/s2/favicons?sz=64&domain_url=https://saipos.com",
        offer: "Sistema a partir de R$ 240,79/mês",
        price: "Demonstração grátis. Preço do módulo sob consulta.",
        features: "Cardápio por QR Code para consulta no Standard e pedidos na mesa no Premium.",
    },
    {
        name: "Goomer",
        href: "/goomer",
        // https://goomer.com.br/planos
        logo: "https://www.google.com/s2/favicons?sz=64&domain_url=https://goomer.com.br",
        offer: "30 pedidos grátis por mês",
        price: "R$ 1,39 por pedido extra ou R$ 99,90/mês no Básico ilimitado.",
        features: "Link de pedidos para WhatsApp. O QR Code para o salão é contratado à parte.",
    },
    {
        name: "MenuDino (Consumer)",
        href: "/consumer",
        // https://loja.consumer.com.br/home/comparemenudino
        logo: "https://www.google.com/s2/favicons?sz=64&domain_url=https://consumer.com.br",
        offer: "30 pedidos grátis por mês",
        price: "Depois, R$ 249,90/mês no Profissional.",
        features: "Cardápio integrado ao PDV Consumer, com link próprio e robô básico de WhatsApp.",
    },
    {
        name: "Anota AI",
        href: "/anota-ai",
        // https://lp.anota.ai/funcionalidade/
        logo: "https://www.google.com/s2/favicons?sz=64&domain_url=https://anota.ai",
        offer: "Teste grátis por 7 dias",
        price: "R$ 99,99/mês até 150 pedidos, R$ 199,99 até 250 e R$ 299,99 acima disso.",
        features: "Robô para receber pedidos no WhatsApp e painel de vendas.",
    },
];

const otherPlans = [
    {
        name: "OlaClick",
        href: "/olaclick",
        // https://olaclick.com/precos/
        offer: "Teste grátis por 14 dias",
        price: "R$ 75,30/mês para até 75 pedidos.",
    },
    {
        name: "GrandChef",
        href: "/grandchef",
        // https://www.grandchef.com.br/
        offer: "Teste grátis por 15 dias",
        price: "Planos a partir de R$ 199,90/mês.",
    },
    {
        name: "Cardápio Web",
        href: "/cardapio-web",
        // https://ajuda.cardapioweb.com/boas-vindas/planos-funcionalidades-e-modulos-adicionais
        offer: "Delivery por R$ 209,99/mês",
        price: "Plano para mesas a R$ 169,99/mês.",
    },
];

const title = "5 Melhores Cardápios Digitais Grátis | iMenu";
const description = "Qual cardápio digital grátis aceita pedidos ilimitados? Compare 5 opções para WhatsApp e QR Code e simule quanto você pagaria por mês.";
const url = `${BLOG_SITE_URL}/cardapio-digital`;
const image = {
    url: `${BLOG_SITE_URL}/images/CellphonePoster.jpg`,
    width: 1280,
    height: 720,
    alt: "Cardápio digital de pizzaria no celular com preços e adicionais",
};
const updatedAt = "2026-12-29";

export const metadata = {
    title,
    description,
    alternates: { canonical: url },
    openGraph: { title, description, url, siteName: "iMenu", type: "article", locale: "pt_BR", modifiedTime: updatedAt, images: [image] },
    twitter: { card: "summary_large_image", title, description, images: [image] },
};

export default function Page() {
    const structuredData = [{
        "@context": "https://schema.org",
        "@type": "Article",
        headline: "5 Melhores Cardápios Digitais Grátis",
        description,
        mainEntityOfPage: url,
        image: image.url,
        inLanguage: "pt-BR",
        dateModified: updatedAt,
        author: { "@type": "Organization", name: "Equipe iMenu", url: BLOG_SITE_URL },
        publisher: { "@type": "Organization", name: "iMenu", url: BLOG_SITE_URL },
        mainEntity: {
            "@type": "ItemList",
            itemListElement: comparisonRows.map((item, index) => ({
                "@type": "ListItem",
                position: index + 1,
                name: item.name,
                url: BLOG_SITE_URL + item.href,
            })),
        },
    }, {
        "@context": "https://schema.org",
        "@type": "FAQPage",
        mainEntity: faq.map((item) => ({
            "@type": "Question",
            name: item.question,
            acceptedAnswer: {
                "@type": "Answer",
                text: item.answer,
            },
        })),
    }];

    return (
        <>
            <script
                type="application/ld+json"
                dangerouslySetInnerHTML={{
                    __html: JSON.stringify(structuredData).replace(/</g, "\\u003c"),
                }}
            />

            <FreeMenuHero
                heading={<>5 Melhores Cardápios Digitais <span className="text-[#c43700]">Grátis</span></>}
                description="O iMenu aceita pedidos ilimitados sem mensalidade nem comissão. Compare 3 planos grátis, o teste da Anota AI e a demonstração da Saipos."
                signupLabel="Criar meu cardápio grátis"
                comparisonHref="#comparacao"
            />
            <div className="mx-auto w-full max-w-6xl space-y-14 px-5 py-12 sm:px-8 md:space-y-20 md:py-16">
                <section id="comparacao" aria-labelledby="titulo-comparacao" className="scroll-mt-6">
                    <h2 id="titulo-comparacao" className="text-balance text-3xl font-extrabold tracking-tight sm:text-4xl">
                        Qual cardápio digital é grátis depois de 30 pedidos?
                    </h2>
                    <p className="mt-3 mb-6 text-gray-600">
                        No iMenu, o 31º pedido continua grátis. Na Goomer, custa R$ 1,39. No MenuDino, você precisa assinar um plano.{" "}
                        <a href="#simulador" className="font-semibold text-[#b63500] underline">Simule seu custo mensal</a>.
                    </p>
                    <div className="overflow-hidden rounded-2xl border border-gray-200 bg-white">
                        <table aria-labelledby="titulo-comparacao" className="block w-full text-left text-sm leading-5 md:table">
                            <thead className="sr-only bg-gray-50 text-gray-900 md:not-sr-only">
                                <tr>
                                    <th scope="col" className="px-5 py-4 font-semibold">Plataforma</th>
                                    <th scope="col" className="px-5 py-4 font-semibold">O que inclui</th>
                                    <th scope="col" className="px-5 py-4 font-semibold">Preço e limite de pedidos</th>
                                </tr>
                            </thead>
                            <tbody className="block divide-y divide-gray-200 md:table-row-group">
                                {comparisonRows.map((item, index) => (
                                    <tr key={item.name} className="block p-5 align-middle first:bg-orange-50/70 first:[&_strong]:text-[#b63500] md:table-row md:p-0">
                                        <th scope="row" className="block pb-2 md:table-cell md:min-w-[184px] md:px-5 md:py-4">
                                            <Link href={item.href} className="inline-flex items-center gap-3 align-middle font-semibold text-gray-900 hover:text-brand">
                                                <img src={item.logo} alt="" width={32} height={32} loading="lazy" className="size-8 rounded-lg object-contain" />
                                                <span>{index + 1}. {item.name}</span>
                                            </Link>
                                        </th>
                                        <td className="block text-gray-700 md:table-cell md:w-[40%] md:px-5 md:py-4">{item.features}</td>
                                        <td className="block pt-2 text-gray-600 md:table-cell md:w-[39%] md:px-5 md:py-4">
                                            <strong className="block text-gray-900">{item.offer}</strong>
                                            {item.price}
                                        </td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>
                    <p className="mt-3 text-sm text-gray-600">
                        Preços dos planos mensais verificados pela equipe iMenu em <time dateTime={updatedAt}>29/12/2026</time>.
                    </p>
                    <MenuCostCalculator />
                    <p className="mt-6 text-gray-700">
                        De 1 a 28 de dezembro de 2026, <strong>40 restaurantes sem iMenu Plus</strong> concluíram
                        pelo menos 100 pedidos cada. Juntos, somaram <strong>10.454 pedidos</strong>.
                        A análise inclui lojas com vendas em pelo menos sete dias distintos.
                    </p>
                    <FreeMenuSignupLink className="mt-5">Criar meu cardápio grátis</FreeMenuSignupLink>
                    <h3 className="mt-10 text-xl font-bold">Outras opções pagas para delivery e salão</h3>
                    <ul className="mt-3 space-y-3 text-gray-700">
                        {otherPlans.map(item => (
                            <li key={item.name}>
                                <Link href={item.href} className="font-semibold text-gray-900 underline">{item.name}</Link>
                                {" — "}{item.offer}. {item.price}
                            </li>
                        ))}
                    </ul>
                </section>

                <section className="grid items-center gap-8 md:grid-cols-[1fr_16rem] lg:gap-16">
                    <div>
                        <h2 className="mb-4 text-2xl font-bold">
                            Como montar um cardápio online grátis para WhatsApp
                        </h2>
                        <ol className="list-decimal space-y-3 pl-5 text-gray-600 marker:font-semibold">
                            <li>
                                <strong className="text-gray-900">Cadastre os produtos.</strong> No iMenu, você pode{" "}
                                <Link href="/blog/criar-cardapio-com-ia" className="text-[#b63500] underline">importar o cardápio com IA</Link>
                                {" "}a partir de uma foto ou PDF. Revise os preços e adicionais.
                            </li>
                            <li>
                                <strong className="text-gray-900">Publique e teste no celular.</strong> Abra o link do cardápio
                                e confira se o cliente consegue escolher o tamanho, incluir adicionais e ver o total com a taxa de entrega.
                            </li>
                            <li>
                                <strong className="text-gray-900">Compartilhe o link pelo WhatsApp.</strong> Cole o link
                                na mensagem de boas-vindas ou deixe o envio por conta do{" "}
                                <a href="#testar-robo" className="text-[#b63500] underline">robô de WhatsApp</a>.
                            </li>
                        </ol>
                        <p className="mt-5 text-gray-600">
                            Veja <Link href="/blog/como-montar-cardapio-delivery" className="text-[#b63500] underline">como organizar seu menu de delivery</Link>
                            {" "}ou monte um rascunho no{" "}
                            <Link
                                href="/ferramentas/gerador-cardapio-digital"
                                className="text-[#b63500] underline"
                            >
                                gerador gratuito de cardápio digital
                            </Link>
                            . Para o balcão, use o{" "}
                            <Link
                                href="/ferramentas/gerador-qr-code-cardapio"
                                className="text-[#b63500] underline"
                            >
                                gerador de QR Code
                            </Link> e, para identificar os pedidos do salão, configure o{" "}
                            <Link href="/blog/cardapio-digital-qr-code-restaurante" className="text-[#b63500] underline">QR Code por mesa</Link>.
                        </p>
                        <p className="mt-4 text-gray-600">
                            Na Pizzaria La Grucia, por exemplo, o cliente pode dividir a pizza em dois sabores
                            e conferir quanto custa trocar o tamanho. Veja também{" "}
                            <Link href="/restaurantes" className="text-[#b63500] underline">cardápios de restaurantes por cidade</Link>.
                        </p>
                    </div>
                    <Image
                        src="/images/menu-examples/margherita-imenu.webp"
                        width={390}
                        height={790}
                        alt="Pizza Margherita no iMenu com escolha de sabores e preços dos tamanhos broto e grande"
                        className="mx-auto w-full max-w-64 rounded-2xl border border-gray-200"
                    />
                </section>

                <section id="testar-robo" aria-labelledby="titulo-robo-whatsapp" className="grid scroll-mt-5 items-center gap-6 rounded-2xl bg-[#f7f8fa] p-4 max-[370px]:-mx-3 sm:p-8 md:grid-cols-2 md:gap-10">
                    <div>
                        <h2 id="titulo-robo-whatsapp" className="text-balance text-3xl font-extrabold tracking-tight sm:text-4xl">
                            Teste o robô de WhatsApp com IA
                        </h2>
                        <p className="mt-3 max-w-md leading-relaxed text-gray-600">
                            No plano grátis, o robô envia o link do cardápio. Com o iMenu Plus ({IA_PLUS_PRICE_LABEL}/mês),
                            ele conversa e fecha o pedido. Experimente pedir uma pizza de dois sabores na demonstração.
                        </p>
                        <Link href="/blog/robo-whatsapp-para-restaurante" className="mt-4 inline-block font-semibold text-[#b63500] underline">
                            Saiba como funciona o robô de WhatsApp para restaurantes
                        </Link>
                    </div>
                    <div className="min-w-0 max-[370px]:-mx-3">
                        <WhatsAppDemoSurface />
                    </div>
                </section>

                <section>
                    <h2 className="mb-5 text-2xl font-bold">
                        Perguntas frequentes sobre cardápio digital
                    </h2>
                    <div className="divide-y divide-gray-200 rounded-2xl border border-gray-200 bg-white px-5">
                        {faq.map((item) => (
                            <details key={item.question} className="group py-5">
                                <summary className="flex cursor-pointer list-none items-center justify-between gap-4 font-semibold text-gray-900">
                                    {item.question}
                                    <FontAwesomeIcon
                                        aria-hidden="true"
                                        icon={faChevronDown}
                                        className="h-4 w-4 shrink-0 text-brand transition-transform group-open:rotate-180"
                                    />
                                </summary>
                                <p className="mt-3 pr-8 text-sm leading-6 text-gray-600">
                                    {item.answer}
                                </p>
                            </details>
                        ))}
                    </div>
                </section>
                <section className="text-center">
                    <h2 className="text-2xl font-bold">Publique seu cardápio com link e QR Code</h2>
                    <FreeMenuSignupLink className="mt-5">Criar meu cardápio grátis</FreeMenuSignupLink>
                </section>
            </div>
        </>
    );
}
