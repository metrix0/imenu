import Image from "next/image";
import MenuCostCalculator from "@/components/landing/MenuCostCalculator";
import { IA_PLUS_PRICE_LABEL } from "@/lib/addons/products";
import Link from "next/link";
import FreeMenuHero, { FreeMenuSignupLink } from "@/components/landing/FreeMenuHero";
import { WhatsAppDemoSurface } from "@/components/landing/DemoSurface";
import RestaurantToolsCta from "@/components/common/restaurant-tools/RestaurantToolsCta";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import {
    faChartSimple,
    faChevronDown,
    faLink,
    faLockOpen,
    faWandMagicSparkles,
} from "@fortawesome/free-solid-svg-icons";

const faq = [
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
            "Você pode criar uma conta no iMenu, cadastrar os produtos ou importar seu cardápio com IA e publicar um link para compartilhar com os clientes. Também há uma ferramenta gratuita para montar um rascunho de cardápio digital.",
    },
    {
        question: "Preciso gerar outro QR Code quando mudar os preços?",
        answer:
            "Não. No iMenu, você pode alterar preços, fotos e produtos sem mudar o link do cardápio. Quem abrir o QR Code da mesa ou o link do WhatsApp verá o cardápio atualizado.",
    },
    {
        question: "Cardápio digital e cardápio online são a mesma coisa?",
        answer:
            "Na prática, os termos costumam ser usados como sinônimos. Ambos descrevem um menu acessado pela internet, normalmente por link ou QR Code, com produtos, preços e informações atualizadas.",
    },
    {
        question: "O cardápio digital do iMenu tem limite de pedidos?",
        answer:
            "Não. O iMenu permite receber pedidos de delivery, retirada e consumo no salão sem limite mensal. O restaurante não paga mensalidade pelo cardápio nem comissão ao iMenu por pedido.",
    },
];

const comparisonRows = [
    {
        name: "iMenu",
        href: "/cardapio-digital-gratuito",
        source: "/restaurante/dados/termos",
        logo: "/logos/LogoMark_Brand.png",
        features: "Link de pedidos, QR Code na mesa, importação de cardápio com IA e robô básico de WhatsApp.",
        offer: "Grátis com pedidos ilimitados",
        price: "Sem mensalidade ou comissão por pedido. Pix Online opcional com taxa de 0,99%.",
    },
    {
        name: "Simpliza",
        href: "/simpliza",
        source: "https://simpliza.com.br/",
        logo: "https://www.google.com/s2/favicons?sz=64&domain_url=https://simpliza.com.br",
        offer: "Até 150 vendas grátis por mês",
        price: "Planos pagos conforme o faturamento.",
        features: "Cardápio digital, PDV, comandas, delivery e fechamento de caixa.",
    },
    {
        name: "Goomer",
        href: "/goomer",
        source: "https://goomer.com.br/planos",
        logo: "https://www.google.com/s2/favicons?sz=64&domain_url=https://goomer.com.br",
        offer: "30 pedidos grátis por mês",
        price: "R$ 1,39 por pedido extra no delivery.",
        features: "Pedidos pelo WhatsApp. QR Code para o salão à parte nos planos pagos de delivery.",
    },
    {
        name: "MenuDino (Consumer)",
        href: "/consumer",
        source: "https://loja.consumer.com.br/home/comparemenudino",
        logo: "https://www.google.com/s2/favicons?sz=64&domain_url=https://consumer.com.br",
        offer: "30 pedidos grátis por mês",
        price: "Acima do limite, é preciso assinar um plano.",
        features: "Cardápio MenuDino com link para WhatsApp e QR Code para consulta.",
    },
    {
        name: "Anota AI",
        href: "/anota-ai",
        source: "https://lp.anota.ai/funcionalidade/",
        logo: "https://www.google.com/s2/favicons?sz=64&domain_url=https://anota.ai",
        offer: "Teste grátis por 7 dias",
        price: "Depois, R$ 99,99/mês para até 150 pedidos no plano mensal.",
        features: "Robô para receber pedidos no WhatsApp e painel de vendas.",
    },
];

const otherPlans = [
    {
        name: "OlaClick",
        href: "/olaclick",
        source: "https://olaclick.com/precos/",
        offer: "Teste grátis por 14 dias",
        price: "R$ 75,30/mês para até 75 pedidos.",
    },
    {
        name: "GrandChef",
        href: "/grandchef",
        source: "https://www.grandchef.com.br/",
        offer: "Teste grátis por 15 dias",
        price: "Planos a partir de R$ 199,90/mês.",
    },
    {
        name: "Cardápio Web",
        href: "/cardapio-web",
        source: "https://ajuda.cardapioweb.com/boas-vindas/planos-funcionalidades-e-modulos-adicionais",
        offer: "Delivery por R$ 209,99/mês",
        price: "Plano para mesas a R$ 169,99/mês.",
    },
    {
        name: "Saipos",
        href: "/saipos",
        source: "https://saipos.com/planos-e-precos",
        offer: "A partir de R$ 240,79/mês",
        price: "Valor do módulo de QR Code sob consulta.",
    },
];

const title = "5 Melhores Cardápios Digitais Grátis | iMenu";
const description = "Compare preços e limites de 4 cardápios digitais grátis e um teste de 7 dias. Simule o custo mensal e crie seu cardápio para WhatsApp e QR Code.";
const url = "https://www.imenuapp.com.br/cardapio-digital";
const image = "https://www.imenuapp.com.br/images/Top-5-Cardapios-Digitais.png";

export const metadata = {
    title,
    description,
    alternates: { canonical: url },
    openGraph: { title, description, url, siteName: "iMenu", type: "article", images: [image] },
    twitter: { card: "summary_large_image", title, description, images: [image] },
};

export default function Page() {
    const structuredData = {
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
    };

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
                description="Compare quatro planos grátis e um teste de 7 dias. No iMenu, importe seu cardápio com IA e receba pedidos ilimitados por link ou QR Code, sem mensalidade nem comissão por pedido."
                signupLabel="Criar meu cardápio grátis"
                comparisonHref="#comparacao"
            />
            <div className="mx-auto w-full max-w-6xl space-y-14 px-5 py-12 sm:px-8 md:space-y-20 md:py-16">
                <section id="comparacao" aria-labelledby="titulo-comparacao" className="scroll-mt-6">
                    <h2 id="titulo-comparacao" className="text-3xl font-extrabold tracking-tight sm:text-4xl">
                        Qual cardápio digital escolher para o seu restaurante?
                    </h2>
                    <p className="mt-3 mb-6 text-gray-600">
                        Neste comparativo do iMenu, priorizamos quantos pedidos você pode receber por mês sem pagar.
                        Em caso de empate, vem primeiro a opção que permite pagar só pelo excedente.
                        Para quem quer automatizar o WhatsApp, incluímos também o teste de 7 dias da Anota AI.
                        Conferimos os planos em 29/12/2026.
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
                                        <th scope="row" className="block pb-2 md:table-cell md:px-5 md:py-4">
                                            <Link href={item.href} className="inline-flex items-center gap-3 align-middle font-semibold text-gray-900 hover:text-brand">
                                                <img src={item.logo} alt="" width={32} height={32} loading="lazy" className="size-8 rounded-lg object-contain" />
                                                <span>{index + 1}. {item.name}</span>
                                            </Link>
                                        </th>
                                        <td className="block text-gray-700 md:table-cell md:w-[40%] md:px-5 md:py-4">{item.features}</td>
                                        <td className="block pt-2 text-gray-600 md:table-cell md:w-[39%] md:px-5 md:py-4">
                                            <strong className="block text-gray-900">{item.offer}</strong>
                                            {item.price}{" "}
                                            <a href={item.source} className="font-medium text-[#b63500] underline" aria-label={`Ver condições de ${item.name}`}>
                                                Ver condições
                                            </a>
                                        </td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>
                    <MenuCostCalculator />
                    <h3 className="mt-10 text-xl font-bold">Outras opções pagas para delivery e salão</h3>
                    <ul className="mt-3 space-y-3 text-gray-700">
                        {otherPlans.map(item => (
                            <li key={item.name}>
                                <Link href={item.href} className="font-semibold text-gray-900 underline">{item.name}</Link>
                                {" — "}{item.offer}. {item.price}{" "}
                                <a href={item.source} className="text-[#b63500] underline" aria-label={`Ver condições de ${item.name}`}>
                                    Ver condições
                                </a>
                            </li>
                        ))}
                    </ul>
                </section>

                <section>
                    <h2 className="mb-4 text-2xl font-bold">
                        O que é um cardápio digital?
                    </h2>
                    <p className="text-gray-600">
                        Um <strong>cardápio digital</strong> ou <strong>cardápio online</strong>
                        {" "}permite que o restaurante mostre produtos, preços, fotos e adicionais
                        por um link ou QR Code. Além de substituir o menu impresso, ele pode
                        receber pedidos e ser compartilhado no WhatsApp, Instagram e Google.
                    </p>
                </section>

                <section className="grid items-center gap-8 md:grid-cols-[1fr_16rem] lg:gap-16">
                    <div>
                        <h2 className="mb-4 text-2xl font-bold">
                            Como montar um cardápio online grátis para WhatsApp
                        </h2>
                        <ol className="list-decimal space-y-3 pl-5 text-gray-600 marker:font-semibold">
                            <li>
                                <strong className="text-gray-900">Cadastre os produtos.</strong> Crie sua conta no iMenu e
                                importe uma foto ou um PDF do cardápio. Se preferir, digite os itens e preços.
                            </li>
                            <li>
                                <strong className="text-gray-900">Publique e teste no celular.</strong> Abra o link do cardápio
                                e confira se o cliente consegue escolher o tamanho, incluir adicionais e ver o total com a taxa de entrega.
                            </li>
                            <li>
                                <strong className="text-gray-900">Compartilhe o link pelo WhatsApp.</strong> Inclua o link
                                na mensagem de boas-vindas. Quando você atualizar os preços, seus clientes verão os novos
                                valores sem precisar pedir outro cardápio. Experimente o{" "}
                                <a href="#testar-robo" className="text-brand underline">robô de WhatsApp</a>.
                            </li>
                        </ol>
                        <p className="mt-5 text-gray-600">
                            Para organizar os itens antes de publicar, use o{" "}
                            <Link
                                href="/ferramentas/gerador-cardapio-digital"
                                className="text-brand underline"
                            >
                                gerador gratuito de cardápio digital
                            </Link>
                            . Para imprimir um código que abre o mesmo link, use o{" "}
                            <Link
                                href="/ferramentas/gerador-qr-code-cardapio"
                                className="text-brand underline"
                            >
                                gerador de QR Code
                            </Link>
                            .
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

                <section className="space-y-10">
                    <h2 className="text-2xl font-bold">
                        Por que o iMenu se destaca entre os cardápios digitais
                    </h2>

                    <p className="text-gray-700">
                        De 1 a 28 de dezembro de 2026, <strong>40 restaurantes sem iMenu Plus</strong> registraram
                        pelo menos 100 pedidos concluídos cada, somando <strong>10.454 pedidos</strong>.
                        O levantamento interno do iMenu inclui lojas com pedidos de valor positivo em pelo menos sete dias distintos.
                    </p>
                    <div className="grid grid-cols-1 gap-x-14 gap-y-10 md:grid-cols-2">
                        <div className="flex gap-4">
                            <FontAwesomeIcon
                                icon={faWandMagicSparkles}
                                className="mt-1 text-brand"
                            />
                            <div>
                                <h3 className="mb-2 text-lg font-semibold">
                                    Leitura automática de cardápio com IA
                                </h3>
                                <p className="leading-relaxed text-gray-600">
                                    Para <Link href="/blog/criar-cardapio-com-ia" className="text-brand underline">criar seu cardápio com IA</Link>,
                                    envie uma foto, um PDF ou um link público compatível. Revise os produtos,
                                    as categorias e os preços antes de salvar.
                                </p>
                            </div>
                        </div>

                        <div className="flex gap-4">
                            <FontAwesomeIcon
                                icon={faLockOpen}
                                className="mt-1 text-brand"
                            />
                            <div>
                                <h3 className="mb-2 text-lg font-semibold">
                                    Pedidos ilimitados
                                </h3>
                                <p className="leading-relaxed text-gray-600">
                                    Receba pedidos de delivery, retirada e salão sem mensalidade
                                    ou comissão por pedido, mesmo nos meses de maior movimento.
                                </p>
                            </div>
                        </div>

                        <div className="flex gap-4">
                            <FontAwesomeIcon
                                icon={faLink}
                                className="mt-1 text-brand"
                            />
                            <div>
                                <h3 className="mb-2 text-lg font-semibold">
                                    Um link para todos os canais
                                </h3>
                                <p className="leading-relaxed text-gray-600">
                                    Compartilhe o mesmo link no WhatsApp, no Instagram e no Google.
                                    No salão, use o <Link href="/blog/cardapio-digital-qr-code-restaurante" className="text-brand underline">QR Code nas mesas</Link> para receber pedidos.
                                </p>
                            </div>
                        </div>

                        <div className="flex gap-4">
                            <FontAwesomeIcon
                                icon={faChartSimple}
                                className="mt-1 text-brand"
                            />
                            <div>
                                <h3 className="mb-2 text-lg font-semibold">
                                    Pedidos no painel do restaurante
                                </h3>
                                <p className="leading-relaxed text-gray-600">
                                    Veja os produtos, as quantidades e os adicionais de cada
                                    pedido no painel, sem precisar copiar os itens da conversa do WhatsApp.
                                </p>
                            </div>
                        </div>
                    </div>
                </section>

                <section>
                    <h2 className="mb-4 text-2xl font-bold">
                        Qual é o melhor cardápio digital gratuito?
                    </h2>
                    <p className="text-gray-600">
                        A escolha depende de como seu restaurante recebe pedidos. Para delivery, compare
                        o limite mensal com o volume do seu mês mais movimentado. No salão, confira se
                        o QR Code permite pedir da mesa ou apenas consultar os pratos. O iMenu permite
                        fazer pedidos nos dois canais gratuitamente, sem limite mensal.
                    </p>
                    <p className="mt-4 text-gray-600">
                        Se ainda está estruturando seu menu, veja também{" "}
                        <Link
                            href="/blog/como-montar-cardapio-delivery"
                            className="text-brand underline"
                        >
                            como montar um cardápio para delivery
                        </Link>
                        .
                    </p>

                    <FreeMenuSignupLink className="mt-6">Criar meu cardápio grátis</FreeMenuSignupLink>
                </section>

                <section id="testar-robo" aria-labelledby="titulo-robo-whatsapp" className="grid scroll-mt-5 items-center gap-6 rounded-2xl bg-[#f7f8fa] p-4 sm:p-8 md:grid-cols-2 md:gap-10">
                    <div>
                        <h2 id="titulo-robo-whatsapp" className="text-3xl font-extrabold tracking-tight sm:text-4xl">
                            Teste o robô de WhatsApp com IA
                        </h2>
                        <p className="mt-3 max-w-md leading-relaxed text-gray-600">
                            Simule um pedido na Pizzaria La Grucia. No plano grátis, o robô básico envia o link do
                            cardápio. Para conversar sobre os pratos e fechar o pedido no WhatsApp, o restaurante
                            precisa do iMenu Plus ({IA_PLUS_PRICE_LABEL}/mês).
                        </p>
                        <Link href="/blog/robo-whatsapp-para-restaurante" className="mt-4 inline-block font-semibold text-brand underline">
                            Saiba como funciona o robô de WhatsApp para restaurantes
                        </Link>
                    </div>
                    <div className="min-w-0">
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
                <RestaurantToolsCta title="Leve essas ideias para a operação" />
            </div>
        </>
    );
}
