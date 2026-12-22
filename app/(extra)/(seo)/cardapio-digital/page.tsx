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
        logo: "/logos/LogoMark_Brand.png",
        features: "Robô de WhatsApp, gestão, analytics, QR Code na mesa, e mais! Inteligência artificial de ponta.",
        offer: "Grátis, sem limites, sem taxas",
        price: "totalmente gratuito para sempre",
    },
    {
        name: "Anota AI",
        href: "/anota-ai",
        logo: "https://www.google.com/s2/favicons?sz=64&domain_url=https://anota.ai",
        offer: "Teste grátis por 7 dias",
        price: "R$ 99,99/mês para até 150 pedidos.",
        features: "Robô para receber pedidos no WhatsApp e painel de vendas.",
    },
    {
        name: "OlaClick",
        href: "/olaclick",
        logo: "https://www.google.com/s2/favicons?sz=64&domain_url=https://olaclick.com",
        offer: "Teste grátis por 14 dias",
        price: "R$ 75,30/mês para até 75 pedidos.",
        features: "Cardápio digital, PDV, robô de WhatsApp e ferramentas de fidelização.",
    },
    {
        name: "Consumer",
        href: "/consumer",
        logo: "https://www.google.com/s2/favicons?sz=64&domain_url=https://consumer.com.br",
        offer: "30 pedidos grátis por mês",
        price: "Planos do MenuDino a partir de R$ 59,90/mês.",
        features: "Cardápio MenuDino com link para WhatsApp e QR Code para consulta.",
    },
    {
        name: "Saipos",
        href: "/saipos",
        logo: "https://www.google.com/s2/favicons?sz=64&domain_url=https://saipos.com",
        offer: "A partir de R$ 240,79/mês",
        price: "Valor do módulo de QR Code sob consulta.",
        features: "QR Code para consultar o cardápio (Standard) ou pedir na mesa (Premium).",
    },
    {
        name: "Goomer",
        href: "/goomer",
        logo: "https://www.google.com/s2/favicons?sz=64&domain_url=https://goomer.com.br",
        offer: "30 pedidos grátis por mês",
        price: "R$ 1,39 por pedido extra no delivery.",
        features: "Pedidos pelo WhatsApp. QR Code para o salão à parte nos planos pagos de delivery.",
    },
    {
        name: "Cardápio Web",
        href: "/cardapio-web",
        logo: "https://www.google.com/s2/favicons?sz=64&domain_url=https://cardapioweb.com",
        offer: "Delivery por R$ 209,99/mês",
        price: "Plano para mesas a R$ 169,99/mês.",
        features: "Cardápio, gestão de delivery e chatbot no WhatsApp nos planos compatíveis.",
    },
    {
        name: "Simpliza",
        href: "/simpliza",
        logo: "https://www.google.com/s2/favicons?sz=64&domain_url=https://simpliza.com.br",
        offer: "Até 150 vendas grátis por mês",
        price: "Planos pagos conforme o faturamento.",
        features: "Cardápio digital, PDV, comandas, delivery e fechamento de caixa.",
    },
    {
        name: "GrandChef",
        href: "/grandchef",
        logo: "https://www.google.com/s2/favicons?sz=64&domain_url=https://grandchef.com.br",
        offer: "Teste grátis por 15 dias",
        price: "Planos a partir de R$ 199,90/mês.",
        features: "PDV, QR Code para mesas, cardápio para delivery e integração com marketplaces.",
    },
    {
        name: "Delivery Direto",
        href: "/delivery-direto",
        logo: "https://www.google.com/s2/favicons?sz=64&domain_url=https://deliverydireto.com.br",
        offer: "Mensalidade sob consulta",
        price: "Pedidos ilimitados, sem comissão.",
        features: "Cardápio para delivery, vendas por WhatsApp, QR Code e pagamento online.",
    },
];

export const metadata = {
    title: "Top 5 Cardápios Digitais Gratuitos no Brasil | iMenu",
    description:
        "Compare os 5 destaques e outras opções de cardápio digital. Veja quais são grátis, os limites de pedidos e como montar um cardápio para WhatsApp e QR Code.",
    alternates: {
        canonical: "https://www.imenuapp.com.br/cardapio-digital",
    },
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
                heading={<>Top 5 Cardápios Digitais <span className="text-[#c43700]">Gratuitos</span> no Brasil</>}
                description="Compare os cinco destaques e mais cinco opções para delivery e salão. Veja quais são grátis e teste como seu cliente monta um pedido pelo celular."
                signupLabel="Criar meu cardápio grátis"
                comparisonHref="#comparacao"
            />
            <div className="mx-auto w-full max-w-6xl space-y-14 px-5 py-12 sm:px-8 md:space-y-20 md:py-16">
                <section id="comparacao" aria-labelledby="titulo-comparacao" className="scroll-mt-6">
                    <h2 id="titulo-comparacao" className="text-3xl font-extrabold tracking-tight sm:text-4xl">
                        Qual cardápio digital oferece pedidos grátis?
                    </h2>
                    <p className="mt-3 mb-6 text-gray-600">
                        O <strong className="text-gray-900">iMenu oferece pedidos ilimitados</strong> sem mensalidade.
                        Goomer e Consumer (MenuDino) incluem 30 pedidos online grátis por mês.
                        O Simpliza oferece até 150 vendas grátis por mês.
                        Depois do iMenu, a ordem considera a quantidade aproximada de clientes divulgada pelas plataformas.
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
                                {comparisonRows.map(item => (
                                    <tr key={item.name} className="block p-5 align-middle first:bg-orange-50/70 first:[&_strong]:text-[#b63500] md:table-row md:p-0">
                                        <th scope="row" className="block pb-2 md:table-cell md:px-5 md:py-4">
                                            <Link href={item.href} className="inline-flex items-center gap-3 align-middle font-semibold text-gray-900 hover:text-brand">
                                                <img src={item.logo} alt="" width={32} height={32} loading="lazy" className="size-8 rounded-lg object-contain" />
                                                {item.name}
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
                    <h3 className="mt-12 text-xl font-bold">Quanto custam 100 pedidos de delivery por mês?</h3>
                    <p className="mt-2 text-gray-600">
                        No iMenu, o custo do cardápio para 100 pedidos é <strong className="text-gray-900">R$ 0</strong>.
                        Na opção gratuita da Goomer, os primeiros 30 pedidos são grátis e os outros 70 custam
                        R$ 1,39 cada, um total de <strong className="text-gray-900">R$ 97,30</strong>.
                        No MenuDino, esse volume exige um plano pago.
                    </p>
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

                <section>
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
                </section>

                <section className="space-y-10">
                    <h2 className="text-2xl font-bold">
                        Por que o iMenu se destaca entre os cardápios digitais
                    </h2>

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
                            Converse com a Pizzaria La Grucia e simule um pedido.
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
