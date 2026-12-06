import Link from "next/link";
import { faChartLine } from "@fortawesome/free-solid-svg-icons";

import BlogArticle, { BlogCallout, BlogChecklist, BlogSection } from "@/components/common/blog/BlogArticle";
import { createBlogArticleMetadata, getBlogArticle } from "@/lib/seo/blogArticles";

const article = getBlogArticle("estudo-de-caso-sushi-127-pedidos")!;
export const metadata = createBlogArticleMetadata(article);

const sections = [
    { id: "contexto", label: "O restaurante" },
    { id: "resultados", label: "Resultados em 28 dias" },
    { id: "aprendizados", label: "O que aprender com o caso" },
    { id: "metodologia", label: "Metodologia" },
    { id: "perguntas-frequentes", label: "Perguntas frequentes" },
];

const faq = [
    { question: "O estudo de caso é real?", answer: "Sim. Os números vêm de pedidos reais registrados no iMenu. O nome Sushi B é fictício para preservar a identidade do estabelecimento." },
    { question: "Quantos pedidos foram registrados?", answer: "127 pedidos concluídos durante as primeiras quatro semanas de pedidos registrados na plataforma." },
    { question: "O valor registrado representa lucro?", answer: "Não. É o valor bruto dos pedidos concluídos registrados no iMenu, sem dedução de custos, impostos ou despesas. Não representa necessariamente todas as vendas do restaurante." },
    { question: "O resultado foi causado pelo iMenu Plus?", answer: "O estudo é descritivo, não um teste controlado. Não permite atribuir o resultado ao Plus nem prometer o mesmo desempenho para outros restaurantes." },
];

export default function CaseStudyPage() {
    return (
        <BlogArticle
            article={article}
            icon={faChartLine}
            guideLabel="Estudo de caso real"
            takeaways={[
                "127 pedidos concluídos em 28 dias",
                "R$ 11,56 mil em vendas registradas na plataforma",
                "Ticket médio de R$ 90,99",
                "Aprendizados para acompanhar sua própria operação",
            ]}
            sections={sections}
            faq={faq}
            relatedSlugs={["estudo-de-caso-sushi-265-pedidos","estudo-de-caso-pizzaria-645-pedidos","imenu-plus"]}
            ctaTitle="Comece a acompanhar os pedidos do seu restaurante com o iMenu"
        >
            <BlogSection id="contexto" title="Conheça o Sushi B">
                <p>O Sushi B, nome fictício de um restaurante japonês, contratou o iMenu Plus antes do primeiro pedido concluído registrado no iMenu. Os dados mostram o volume das quatro primeiras semanas de pedidos na plataforma, não a abertura do restaurante nem o início de todas as suas vendas.</p>
                <p>Este estudo de caso apresenta dados reais com o nome do estabelecimento substituído por um nome fictício. Não se trata de uma entrevista ou de um depoimento do proprietário.</p>
            </BlogSection>

            <BlogSection id="resultados" title="Resultados nas primeiras quatro semanas">
                <p>Em 28 dias, novembro de 2026, o estabelecimento registrou os seguintes resultados no iMenu:</p>
                <BlogChecklist items={[
                    <span key="pedidos"><strong>127</strong> pedidos concluídos.</span>,
                    <span key="vendas"><strong>R$ 11,56 mil</strong> em valor bruto dos pedidos registrados.</span>,
                    <span key="ticket"><strong>R$ 90,99</strong> de ticket médio por pedido concluído.</span>,
                ]} />
                <p>Foram 69 pedidos concluídos na primeira quinzena e 58 na segunda. Embora o volume tenha diminuído no segundo intervalo, o total de quatro semanas ultrapassou R$ 11,5 mil. Esse contraste mostra por que acompanhar apenas o faturamento acumulado não basta para diagnosticar crescimento.</p>
                <BlogCallout title="Faturamento registrado não é lucro" variant="info">
                    Os valores não descontam custos de ingredientes, embalagens, taxas, impostos ou outras despesas. Também não incluem necessariamente as vendas feitas fora do iMenu.
                </BlogCallout>
            </BlogSection>

            <BlogSection id="aprendizados" title="O que outros restaurantes podem aprender">
                <p>Uma operação com ticket médio próximo de R$ 91 pode acompanhar a composição dos pedidos, o custo dos insumos e a frequência com que os clientes voltam. Uma redução no número de pedidos merece investigação antes de lançar descontos ou alterar preços.</p>
                <p>Identifique os dias e horários de menor demanda, avalie a margem dos pratos e acompanhe a recompra. Teste ações de reativação somente para clientes elegíveis e compare os resultados com períodos equivalentes.</p>
                <p>O <Link href="/blog/imenu-plus" className="font-semibold text-brand underline">iMenu Plus</Link> oferece ferramentas de marketing e inteligência artificial que podem apoiar esses testes. Não há comprovação neste estudo de quais ferramentas foram efetivamente utilizadas ou do impacto individual delas.</p>
            </BlogSection>

            <BlogSection id="metodologia" title="Como os dados foram calculados">
                <p>Fonte: base de pedidos do iMenu, consultada em dezembro de 2026. Foram considerados os pedidos com status concluído, registrados durante os 28 dias corridos a partir da data do primeiro pedido concluído na plataforma, usando o horário de Brasília. Pedidos cancelados e não concluídos não entram na contagem.</p>
                <p>O valor bruto corresponde à soma dos totais dos pedidos, arredondada para apresentação em milhares de reais. O ticket médio corresponde a essa soma antes do arredondamento, dividida pelo número de pedidos concluídos. O estabelecimento havia contratado o Plus antes do início do período.</p>
                <p>O caso é individual e observacional. Não há dados completos de vendas fora da plataforma, custos ou um grupo de controle; portanto, os resultados não constituem uma estimativa do efeito do iMenu ou uma garantia de desempenho.</p>
            </BlogSection>
        </BlogArticle>
    );
}
