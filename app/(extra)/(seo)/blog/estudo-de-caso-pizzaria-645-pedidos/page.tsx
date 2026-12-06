import Link from "next/link";
import { faChartLine } from "@fortawesome/free-solid-svg-icons";

import BlogArticle, { BlogCallout, BlogChecklist, BlogSection } from "@/components/common/blog/BlogArticle";
import { createBlogArticleMetadata, getBlogArticle } from "@/lib/seo/blogArticles";

const article = getBlogArticle("estudo-de-caso-pizzaria-645-pedidos")!;
export const metadata = createBlogArticleMetadata(article);

const sections = [
    { id: "contexto", label: "O restaurante" },
    { id: "resultados", label: "Resultados em 28 dias" },
    { id: "aprendizados", label: "O que aprender com o caso" },
    { id: "metodologia", label: "Metodologia" },
    { id: "perguntas-frequentes", label: "Perguntas frequentes" },
];

const faq = [
    { question: "O estudo de caso é real?", answer: "Sim. Os números vêm de pedidos reais registrados no iMenu. O nome Pizzaria A é fictício para preservar a identidade do estabelecimento." },
    { question: "Quantos pedidos foram registrados?", answer: "645 pedidos concluídos durante as primeiras quatro semanas de pedidos registrados na plataforma." },
    { question: "O valor registrado representa lucro?", answer: "Não. É o valor bruto dos pedidos concluídos registrados no iMenu, sem dedução de custos, impostos ou despesas. Não representa necessariamente todas as vendas do restaurante." },
    { question: "O resultado foi causado pelo iMenu?", answer: "O estudo é descritivo, não um teste controlado. Não permite atribuir o resultado ao iMenu nem prometer o mesmo desempenho para outros restaurantes." },
];

export default function CaseStudyPage() {
    return (
        <BlogArticle
            article={article}
            icon={faChartLine}
            guideLabel="Estudo de caso real"
            takeaways={[
                "645 pedidos concluídos em 28 dias",
                "R$ 34,61 mil em vendas registradas na plataforma",
                "Ticket médio de R$ 53,66",
                "Aprendizados para acompanhar sua própria operação",
            ]}
            sections={sections}
            faq={faq}
            relatedSlugs={["estudo-de-caso-sushi-265-pedidos","estudo-de-caso-sushi-127-pedidos","como-aumentar-ticket-medio-restaurante"]}
            ctaTitle="Comece a acompanhar os pedidos do seu restaurante com o iMenu"
        >
            <BlogSection id="contexto" title="Conheça o Pizzaria A">
                <p>A Pizzaria A, nome fictício de uma operação de pizzas, registrou seus primeiros pedidos concluídos no iMenu no fim de outubro de 2026. Durante as quatro semanas analisadas, ainda não havia contratado o Plus: a assinatura registrada ocorreu posteriormente.</p>
                <p>Este estudo de caso apresenta dados reais com o nome do estabelecimento substituído por um nome fictício. Não se trata de uma entrevista ou de um depoimento do proprietário.</p>
            </BlogSection>

            <BlogSection id="resultados" title="Resultados nas primeiras quatro semanas">
                <p>Em 28 dias, entre outubro e novembro de 2026, o estabelecimento registrou os seguintes resultados no iMenu:</p>
                <BlogChecklist items={[
                    <span key="pedidos"><strong>645</strong> pedidos concluídos.</span>,
                    <span key="vendas"><strong>R$ 34,61 mil</strong> em valor bruto dos pedidos registrados.</span>,
                    <span key="ticket"><strong>R$ 53,66</strong> de ticket médio por pedido concluído.</span>,
                ]} />
                <p>O restaurante registrou 319 pedidos nas duas primeiras semanas e 326 nas duas seguintes. São aproximadamente 23 pedidos por dia, em média, com volume semelhante nas duas metades do período. Isso não significa que todos os dias tiveram a mesma demanda.</p>
                <BlogCallout title="Faturamento registrado não é lucro" variant="info">
                    Os valores não descontam custos de ingredientes, embalagens, taxas, impostos ou outras despesas. Também não incluem necessariamente as vendas feitas fora do iMenu.
                </BlogCallout>
            </BlogSection>

            <BlogSection id="aprendizados" title="O que outros restaurantes podem aprender">
                <p>Para uma pizzaria, acompanhar o volume por dia da semana pode orientar a preparação de massas, a compra de ingredientes e a escala de atendimento. Organizar sabores, tamanhos e adicionais no cardápio facilita a escolha do cliente e permite avaliar quais combinações são mais pedidas.</p>
                <p>Acompanhe o número de pedidos por horário, o ticket médio e os custos de produção. Antes de divulgar promoções de pizza e bebida, calcule a margem de cada combinação e observe se a cozinha consegue atender a demanda adicional.</p>
                <p>O cardápio digital e o gestor de pedidos do iMenu permitem registrar pedidos e acompanhar indicadores. Para avaliar oportunidades de venda, veja também o <Link href="/blog/como-aumentar-ticket-medio-restaurante" className="font-semibold text-brand underline">guia de ticket médio</Link>.</p>
            </BlogSection>

            <BlogSection id="metodologia" title="Como os dados foram calculados">
                <p>Fonte: base de pedidos do iMenu, consultada em dezembro de 2026. Foram considerados os pedidos com status concluído, registrados durante os 28 dias corridos a partir da data do primeiro pedido concluído na plataforma, usando o horário de Brasília. Pedidos cancelados e não concluídos não entram na contagem.</p>
                <p>O valor bruto corresponde à soma dos totais dos pedidos, arredondada para apresentação em milhares de reais. O ticket médio corresponde a essa soma antes do arredondamento, dividida pelo número de pedidos concluídos. A contratação do Plus ocorreu após o período analisado.</p>
                <p>O caso é individual e observacional. Não há dados completos de vendas fora da plataforma, custos ou um grupo de controle; portanto, os resultados não constituem uma estimativa do efeito do iMenu ou uma garantia de desempenho.</p>
            </BlogSection>
        </BlogArticle>
    );
}
