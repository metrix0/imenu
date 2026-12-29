import Link from "next/link";
import { faPercent } from "@fortawesome/free-solid-svg-icons";

import BlogArticle, { BlogCallout, BlogSection, BlogToolLink } from "@/components/common/blog/BlogArticle";
import { IfoodOrderCommission } from "@/components/common/restaurant-tools/CalculatorTools";
import { MenuDemoSurface, WhatsAppDemoSurface } from "@/components/landing/DemoSurface";
import { IA_PLUS_PRICE_LABEL } from "@/lib/addons/products";
import { PUBLIC_DEMO_RESTAURANT } from "@/lib/services/whatsappPublicDemo";
import { FreeMenuSignupLink } from "@/components/landing/FreeMenuHero";
import { createBlogArticleMetadata, getBlogArticle } from "@/lib/seo/blogArticles";

const article = getBlogArticle("comissao-ifood")!;
export const metadata = createBlogArticleMetadata(article);

const sections = [
    { id: "calculadora", label: "Simular comissão" },
    { id: "percentuais", label: "Planos e taxas" },
    { id: "como-calcular", label: "Cálculo por pedido" },
    { id: "conta-mensal", label: "Custo mensal" },
    { id: "como-conferir", label: "Conferir o repasse" },
    { id: "comparar", label: "Pedidos diretos" },
    { id: "demonstracao", label: "Testar o iMenu" },
    { id: "perguntas-frequentes", label: "Perguntas frequentes" },
];

const faq = [
    {
        question: "Quantos por cento o iFood cobra do restaurante?",
        answer: "Nos planos de delivery divulgados pelo iFood, a comissão é de 12% no Básico e 23% no Entrega. Se o cliente pagar pelo iFood, a taxa de pagamento de 3,2% leva o total variável a 15,2% ou 26,2%, respectivamente. Confira as condições da sua loja.",
    },
    {
        question: "O iFood cobra mensalidade se eu vender R$ 1.800 no mês?",
        answer: "Pela tabela pública, a mensalidade só se aplica quando o faturamento mensal supera R$ 1.800. Acima desse valor, são R$ 110 no Básico ou R$ 150 no Entrega, salvo isenções ou condições diferentes no contrato.",
    },
    {
        question: "A comissão incide sobre o frete?",
        answer: "Quando a taxa de entrega faz parte do valor bruto que a loja recebe do cliente, ela entra na base da comissão. Confira no detalhamento do repasse quais valores pertencem à loja e quais são devidos ao iFood.",
    },
    {
        question: "Quanto cobrar no iFood para receber R$ 40 por pedido?",
        answer: "Para um pedido pago no app, divida R$ 40 por 0,848 no Básico ou por 0,738 no Entrega. Arredondando para cima, os preços são R$ 47,17 e R$ 54,21. A conta considera só comissão e pagamento, antes da mensalidade e dos custos do restaurante.",
    },
    {
        question: "Posso receber pedidos pelo WhatsApp e continuar no iFood?",
        answer: "Sim. Mantenha a loja no iFood e compartilhe o link do seu cardápio com quem procura seu restaurante pelo WhatsApp. Compare o custo de entrega, pagamento e divulgação de cada canal.",
    },
];

export default function ComissaoIfoodPage() {
    return (
        <BlogArticle
            article={article}
            icon={faPercent}
            guideLabel="Taxas do iFood"
            heroMedia={
                <div id="calculadora" className="min-w-0 scroll-mt-6 max-[370px]:-mx-3">
                    <IfoodOrderCommission>
                        <div data-seo-signup="calculadora">
                            <FreeMenuSignupLink className="w-full md:max-lg:px-2 md:max-lg:text-sm">Criar cardápio grátis</FreeMenuSignupLink>
                        </div>
                    </IfoodOrderCommission>
                </div>
            }
            action={
                <a href="#demonstracao" className="font-semibold text-[#b63500] underline underline-offset-4">
                    Testar o cardápio e o WhatsApp
                </a>
            }
            ctaTitle="Receba pedidos sem comissão"
            ctaAction={
                <div data-seo-signup="final" className="mt-7">
                    <FreeMenuSignupLink className="max-sm:w-full max-sm:px-2 max-sm:text-sm">
                        Criar cardápio grátis
                    </FreeMenuSignupLink>
                </div>
            }
            sections={sections}
            faq={faq}
            relatedSlugs={[
                "integracao-ifood-imenu",
                "ifood-vale-a-pena-restaurante",
                "como-vender-delivery-pelo-whatsapp",
            ]}
        >
            <BlogSection id="percentuais" title="Quanto o iFood cobra do restaurante?">
                <p>
                    No <strong>Plano Básico</strong>, a loja faz a entrega. No <strong>Plano Entrega</strong>,
                    o iFood oferece a logística com entregadores parceiros. Para comparar os dois, inclua
                    também o que você gasta com entregas próprias.
                </p>
                <div id="planos-e-taxas" className="overflow-hidden rounded-2xl border border-gray-200 bg-white">
                    <table className="w-full text-left text-sm tabular-nums [&_td]:p-3 [&_th]:p-3 max-sm:[&_td]:px-2 max-sm:[&_th]:px-2">
                        <caption className="sr-only">Taxas de delivery do iFood para restaurantes</caption>
                        <thead className="bg-gray-50 text-gray-950">
                            <tr>
                                <th scope="col">Cobrança</th>
                                <th scope="col">Básico</th>
                                <th scope="col">Entrega</th>
                            </tr>
                        </thead>
                        <tbody className="divide-y divide-gray-200">
                            {[
                                ["Comissão por pedido", "12%", "23%"],
                                ["Pagamento via iFood", "3,2%", "3,2%"],
                                ["Total se pago no app", "15,2%", "26,2%"],
                                ["Mensalidade", "R$ 110", "R$ 150"],
                            ].map(([label, basic, delivery]) => (
                                <tr key={label}>
                                    <th scope="row" className="font-semibold text-gray-900">{label}</th>
                                    <td>{basic}</td>
                                    <td>{delivery}</td>
                                </tr>
                            ))}
                        </tbody>
                    </table>
                </div>
                <p>
                    A mensalidade só entra quando as vendas no iFood <strong>passam de R$ 1.800 no mês</strong>.
                    A página de planos anuncia o primeiro mês grátis. Confira se a oferta vale para sua loja.
                </p>
                <p className="text-sm leading-6">
                    Consulte os{" "}
                    <a href="https://parceiros.ifood.com.br/restaurante/como-funciona/planos" className="font-semibold text-[#b63500] underline">
                        planos oficiais do iFood
                    </a>{" "}
                    (valores verificados em 29/12/2026). As taxas do seu contrato podem variar.
                </p>
            </BlogSection>

            <BlogSection id="como-calcular" title="Como calcular a comissão do iFood por pedido">
                <p>
                    Multiplique o valor do pedido pela comissão do plano. Em uma venda de <strong>R$ 50</strong>,
                    a comissão é de R$ 6 no Básico (50 × 0,12) ou R$ 11,50 no Entrega (50 × 0,23).
                </p>
                <p id="comissao-nao-e-custo-total">
                    Se o cliente pagar pelo iFood, desconte também R$ 1,60 (50 × 0,032).
                    Restam <strong>R$ 42,40 no Básico</strong> ou <strong>R$ 36,90 no Entrega</strong>,
                    antes de mensalidade, ingredientes, tributos, embalagem e entrega própria.
                </p>
                <p id="quanto-sobra">
                    <strong>Quanto sobra para o restaurante?</strong> Se ingredientes e embalagem custarem
                    R$ 20, sobram R$ 22,40 no Básico e R$ 16,90 no Entrega. Para comparar os planos,
                    desconte ainda o frete pago pela loja, descontos financiados por ela, tributos
                    e a parcela da mensalidade por pedido. O repasse do app ainda precisa cobrir esses custos.
                </p>
                <BlogCallout title="E se o cliente pagar na entrega?" variant="tip">
                    Se a loja receber na própria maquininha, substitua a taxa de pagamento do app
                    pela tarifa da maquininha. A comissão do pedido continua valendo.
                </BlogCallout>
            </BlogSection>

            <BlogSection id="conta-mensal" title="Quanto custa vender no iFood por mês?">
                <p id="exemplo-30-mil">
                    Some a comissão sobre as vendas, a taxa sobre o valor pago pelo app e a mensalidade,
                    quando devida. Em um mês sem isenção, com <strong>R$ 30 mil em vendas</strong> e
                    pagamento integral pelo iFood, a conta fica assim.
                </p>
                <div className="grid gap-4 sm:grid-cols-2">
                    {[
                        ["Básico", "R$ 4.670", "R$ 3.600", "R$ 110", "15,57%"],
                        ["Entrega", "R$ 8.010", "R$ 6.900", "R$ 150", "26,70%"],
                    ].map(([plan, total, commission, monthly, rate]) => (
                        <div key={plan} className="rounded-2xl border border-gray-200 bg-white p-5">
                            <h3 className="text-base font-bold text-gray-950">Plano {plan}</h3>
                            <p className="mt-2 text-2xl font-bold text-gray-950">{total}</p>
                            <p className="text-sm font-semibold text-[#b63500]">{rate} das vendas</p>
                            <p className="mt-3 text-sm leading-6">
                                {commission} de comissão + R$ 960 de pagamento + {monthly} de mensalidade.
                            </p>
                        </div>
                    ))}
                </div>
                <p>
                    Se apenas 60% das vendas forem pagas no app, a taxa de 3,2% incide sobre R$ 18 mil.
                    Ela cai para R$ 576 e o custo do Básico fica em R$ 4.286.
                </p>
                <BlogToolLink
                    href="/ferramentas/calculadora-taxas-ifood"
                    title="Calcular o custo mensal com as taxas da minha loja"
                    description="Ajuste faturamento, comissão e meios de pagamento para estimar o valor líquido e o preço por pedido."
                />
            </BlogSection>

            <BlogSection id="como-conferir" title="Onde conferir a comissão no Portal do Parceiro?">
                <p>
                    Abra <strong>Financeiro</strong>, selecione o repasse e consulte <strong>Taxas e comissões</strong>.
                    Divida a comissão pela base de vendas do mesmo período e multiplique por 100.
                    Se o valor divergir do contrato, confira cancelamentos, descontos da loja e cobranças de logística no{" "}
                    <a href="https://blog-parceiros.ifood.com.br/wp-content/uploads/2023/05/faq-financeiro.pdf#page=15" className="font-semibold text-[#b63500] underline">
                        guia financeiro do iFood
                    </a>.
                </p>
            </BlogSection>

            <BlogSection id="comparar" title="Quanto custa receber o mesmo pedido pelo WhatsApp?">
                <p>
                    Para quem já procura seu restaurante no WhatsApp ou no Instagram, compartilhe um{" "}
                    <Link href="/cardapio-digital-gratuito" className="font-semibold text-[#b63500] underline">
                        cardápio digital grátis
                    </Link>. No iMenu, os pedidos diretos são ilimitados, sem mensalidade no plano grátis e sem comissão.
                </p>
                <p>
                    Em um pedido de R$ 50, a comissão do iMenu é <strong>R$ 0</strong>. Se você usar o Pix Online
                    opcional (0,99%), o processamento custa cerca de R$ 0,50. Desconte também o frete que a loja
                    assumir e o custo de atrair o cliente antes de comparar as margens.
                </p>
            </BlogSection>

            <BlogSection id="demonstracao" title="Teste o iMenu como cliente">
                <div className="grid items-end gap-8 leading-normal max-[370px]:-mx-3 md:grid-cols-2 md:gap-5">
                    <div className="mx-auto w-full min-w-0 max-w-[23.5rem]">
                        <h3 className="text-lg font-bold text-gray-950">Cardápio digital grátis</h3>
                        <p className="mb-4 mt-1 text-sm leading-6">
                            Escolha uma pizza e veja os preços e sabores no cardápio que o cliente abre pelo link.
                        </p>
                        <MenuDemoSurface src={`/${PUBLIC_DEMO_RESTAURANT.slug}?origem=exemplo`} />
                    </div>
                    <div className="mx-auto w-full min-w-0 max-w-[23.5rem]">
                        <h3 className="text-lg font-bold text-gray-950">WhatsApp com IA · iMenu Plus</h3>
                        <p className="mb-4 mt-1 text-sm leading-6">
                            O robô grátis envia o link. No Plus ({IA_PLUS_PRICE_LABEL}/mês), a IA fecha o pedido na conversa.
                        </p>
                        <WhatsAppDemoSurface />
                    </div>
                </div>
                <div data-seo-signup="comparacao" className="text-center leading-normal">
                    <FreeMenuSignupLink className="max-sm:text-sm">Criar meu cardápio grátis</FreeMenuSignupLink>
                </div>
            </BlogSection>
        </BlogArticle>
    );
}
