import Link from "next/link";
import { ExternalLink } from "lucide-react";
import FreeMenuHero, { FreeMenuSignupLink } from "@/components/landing/FreeMenuHero";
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
        question: "Qual é o melhor cardápio digital grátis para restaurante?",
        answer:
            "Para quem quer começar sem mensalidade, o iMenu oferece cardápio digital gratuito, pedidos ilimitados e criação rápida. A melhor opção depende do nível de gestão, PDV e integrações que o restaurante precisa.",
    },
    {
        question: "Como criar um cardápio digital grátis?",
        answer:
            "Você pode criar uma conta no iMenu, cadastrar os produtos ou importar seu cardápio com IA e publicar um link para compartilhar com os clientes. Também há uma ferramenta gratuita para montar um rascunho de cardápio digital.",
    },
    {
        question: "Cardápio digital funciona por QR Code e WhatsApp?",
        answer:
            "Sim. O mesmo cardápio pode ser compartilhado por link no WhatsApp, Instagram e Google ou aberto por um QR Code impresso no restaurante.",
    },
    {
        question: "Cardápio digital e cardápio online são a mesma coisa?",
        answer:
            "Na prática, os termos costumam ser usados como sinônimos. Ambos descrevem um menu acessado pela internet, normalmente por link ou QR Code, com produtos, preços e informações atualizadas.",
    },
    {
        question: "Preciso pagar mensalidade para ter um cardápio digital?",
        answer:
            "Não necessariamente. Existem opções gratuitas, como o iMenu, e plataformas pagas que incluem módulos adicionais de PDV, estoque, financeiro, autoatendimento e gestão.",
    },
];

const comparisonRows = [
    {
        name: "iMenu",
        href: "/cardapio-digital-gratuito",
        logo: "/logos/LogoMark_Brand.png",
        offer: "Grátis sem limite de pedidos",
        price: "R$ 0 por mês, sem comissão por pedido.",
        features: "QR Code com pedidos na mesa e robô básico de WhatsApp. O atendimento com IA faz parte do iMenu Plus.",
        source: "/#planos",
    },
    {
        name: "Goomer",
        href: "/goomer",
        logo: "https://www.google.com/s2/favicons?sz=64&domain_url=https://goomer.com.br",
        offer: "30 pedidos grátis por mês",
        price: "No delivery, cada pedido extra custa R$ 1,39.",
        features: "Pedidos pelo WhatsApp. O QR Code para o salão é um adicional nos planos pagos de delivery.",
        source: "https://goomer.com.br/planos",
    },
    {
        name: "Consumer",
        href: "/consumer",
        logo: "https://www.google.com/s2/favicons?sz=64&domain_url=https://consumer.com.br",
        offer: "30 pedidos grátis por mês",
        price: "No cardápio online MenuDino, os planos pagos partem de R$ 59,90 por mês.",
        features: "Link para compartilhar no WhatsApp e QR Code para abrir o cardápio.",
        source: "https://consumer.com.br/criar-cardapio-online-gratis",
    },
    {
        name: "Anota Ai",
        href: "/anota-ai",
        logo: "https://www.google.com/s2/favicons?sz=64&domain_url=https://anota.ai",
        offer: "Teste grátis por 7 dias",
        price: "Na cobrança mensal, R$ 99,99 para até 150 pedidos. O preço sobe conforme o volume.",
        features: "Robô que atende e recebe pedidos no WhatsApp, com painel para acompanhar as vendas.",
        source: "https://anota.ai/home/funcionalidade/cardapio-digital-online/",
    },
    {
        name: "Saipos",
        href: "/saipos",
        logo: "https://www.google.com/s2/favicons?sz=64&domain_url=https://saipos.com",
        offer: "Sistema pago",
        price: "Planos a partir de R$ 240,79 por mês. Consulte o valor do módulo de QR Code.",
        features: "No salão, o QR Code permite consultar o cardápio na versão Standard e pedir na mesa na Premium.",
        source: "https://saipos.com/planos-e-precos",
    },
];

export const metadata = {
    title: "Top 5 Cardápios Digitais Gratuitos no Brasil | iMenu",
    description:
        "Compare 5 opções de cardápio digital para restaurantes em 2026, incluindo alternativas grátis e pagas. Veja recursos, custos e qual faz mais sentido para sua operação.",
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
                description="Três opções têm plano grátis, uma oferece 7 dias de teste e outra é paga. Compare os limites de pedidos e os recursos para WhatsApp e QR Code."
                signupLabel="Criar meu cardápio grátis"
                comparisonHref="#comparacao"
            />
            <div className="mx-auto w-full max-w-6xl space-y-14 px-5 py-12 sm:px-8 md:space-y-20 md:py-16">
                <section id="comparacao" aria-labelledby="titulo-comparacao" className="scroll-mt-6">
                    <h2 id="titulo-comparacao" className="text-3xl font-extrabold tracking-tight sm:text-4xl">
                        Qual cardápio digital é grátis para o seu restaurante?
                    </h2>
                    <p className="mt-3 mb-6 text-gray-600">
                        Se você recebe 100 pedidos por mês, os 100 cabem no plano grátis do iMenu.
                        Na Goomer, os 70 pedidos acima do limite gratuito de delivery custam R$ 97,30 ao todo.
                        No MenuDino, esse volume exige um plano pago.
                    </p>
                    <div className="overflow-hidden rounded-2xl border border-gray-200 bg-white">
                        <table aria-labelledby="titulo-comparacao" className="block w-full text-left text-sm leading-relaxed md:table">
                            <thead className="sr-only bg-gray-50 text-gray-900 md:not-sr-only">
                                <tr>
                                    <th scope="col" className="px-5 py-4 font-semibold">Plataforma</th>
                                    <th scope="col" className="px-5 py-4 font-semibold">Preço e limite de pedidos</th>
                                    <th scope="col" className="px-5 py-4 font-semibold">WhatsApp e QR Code</th>
                                </tr>
                            </thead>
                            <tbody className="block divide-y divide-gray-200 md:table-row-group">
                                {comparisonRows.map(item => (
                                    <tr key={item.name} className="block p-5 align-top md:table-row">
                                        <th scope="row" className="flex items-center justify-between gap-2 pb-3 md:table-cell md:p-5">
                                            <Link href={item.href} className="inline-flex items-center gap-3 font-semibold text-gray-900 hover:text-brand">
                                                <img src={item.logo} alt="" width={32} height={32} loading="lazy" className="size-8 rounded-lg object-contain" />
                                                {item.name}
                                            </Link>
                                            <a href={item.source} target="_blank" rel="noopener"
                                                aria-label={`Ver planos de ${item.name} em outra aba`}
                                                className="flex w-fit items-center gap-1 whitespace-nowrap font-medium text-[#b63500] hover:underline md:mt-1 md:ml-11">
                                                Ver planos <ExternalLink size={14} aria-hidden="true" />
                                            </a>
                                        </th>
                                        <td className="block text-gray-600 md:table-cell md:w-[38%] md:p-5">
                                            <strong className="block text-gray-900">{item.offer}</strong>
                                            {item.price}
                                        </td>
                                        <td className="block pt-2 text-gray-600 md:table-cell md:w-[37%] md:p-5">{item.features}</td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>
                    <p className="mt-3 text-sm text-gray-600">
                        Comparamos os preços e limites publicados pelas plataformas em 22 de dezembro de 2026.
                        Confira as condições atuais nos links de cada plano.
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
                        Como escolher um cardápio digital para restaurante
                    </h2>
                    <ul className="space-y-3 text-gray-600 list-disc list-inside">
                        <li>Teste o pedido completo no celular do cliente.</li>
                        <li>Compare mensalidade, taxas e custos de implantação.</li>
                        <li>Veja se você realmente precisa de PDV, estoque e financeiro no mesmo sistema.</li>
                        <li>Confira se o cardápio funciona bem por link, WhatsApp e QR Code.</li>
                        <li>Priorize uma solução que sua equipe consiga atualizar sem depender de suporte.</li>
                    </ul>
                    <p className="mt-5 text-gray-600">
                        Para montar o conteúdo do menu antes de publicar, use nosso{" "}
                        <Link
                            href="/ferramentas/gerador-cardapio-digital"
                            className="text-brand underline"
                        >
                            gerador gratuito de cardápio digital
                        </Link>
                        . Para o salão, você também pode criar um código na{" "}
                        <Link
                            href="/ferramentas/gerador-qr-code-cardapio"
                            className="text-brand underline"
                        >
                            ferramenta gratuita de QR Code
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
                                    Gratuito para começar
                                </h3>
                                <p className="leading-relaxed text-gray-600">
                                    Sem mensalidade para o cardápio digital e com pedidos
                                    ilimitados, o restaurante pode começar sem adicionar um
                                    novo custo fixo à operação.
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
                                    Experiência focada em pedidos
                                </h3>
                                <p className="leading-relaxed text-gray-600">
                                    O fluxo é pensado para facilitar a escolha do cliente e
                                    reduzir etapas desnecessárias até a conclusão do pedido.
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
                        Para restaurantes que querem publicar um cardápio online e receber
                        pedidos sem assumir uma mensalidade, o iMenu é uma opção direta:
                        cardápio digital gratuito, pedidos ilimitados e configuração rápida.
                        Quem precisa de uma suíte completa de PDV, estoque, financeiro ou
                        autoatendimento pode preferir uma plataforma mais ampla.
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
