import Link from "next/link";
import { faChartLine } from "@fortawesome/free-solid-svg-icons";

import BlogArticle, { BlogCallout, BlogChecklist, BlogSection } from "@/components/common/blog/BlogArticle";
import { createBlogArticleMetadata, getBlogArticle } from "@/lib/seo/blogArticles";

const article = getBlogArticle("estudo-de-caso-sushi-265-pedidos")!;
export const metadata = createBlogArticleMetadata(article);

const sections = [
    { id: "contexto", label: "O restaurante" },
    { id: "resultados", label: "Resultados em 28 dias" },
    { id: "aprendizados", label: "O que aprender com o caso" },
    { id: "metodologia", label: "Metodologia" },
    { id: "perguntas-frequentes", label: "Perguntas frequentes" },
];

const faq = [
    { question: "O estudo de caso é real?", answer: "Sim. Os números vêm de pedidos reais registrados no iMenu. O nome Sushi A é fictício para preservar a identidade do estabelecimento." },
    { question: "Quantos pedidos foram registrados?", answer: "265 pedidos concluídos durante as primeiras quatro semanas de pedidos registrados na plataforma." },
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
                "265 pedidos concluídos em 28 dias",
                "R$ 21,98 mil em vendas registradas na plataforma",
                "Ticket médio de R$ 82,93",
                "Aprendizados para acompanhar sua própria operação",
            ]}
            sections={sections}
            faq={faq}
            relatedSlugs={["estudo-de-caso-sushi-127-pedidos","estudo-de-caso-pizzaria-645-pedidos","imenu-plus"]}
            ctaTitle="Comece a acompanhar os pedidos do seu restaurante com o iMenu"
        >
            <BlogSection id="contexto" title="Conheça o Sushi A">
                <p>O Sushi A, nome fictício de um restaurante de culinária japonesa, contratou o iMenu Plus antes de registrar seu primeiro pedido concluído na plataforma. Isso permite observar o início de sua operação no iMenu, mas não comparar suas vendas totais antes e depois da contratação.</p>
                <p>Este estudo de caso apresenta dados reais com o nome do estabelecimento substituído por um nome fictício. Não se trata de uma entrevista ou de um depoimento do proprietário.</p>
            </BlogSection>

            <BlogSection id="resultados" title="Resultados nas primeiras quatro semanas">
                <p>Em 28 dias, novembro de 2026, o estabelecimento registrou os seguintes resultados no iMenu:</p>
                <BlogChecklist items={[
                    <span key="pedidos"><strong>265</strong> pedidos concluídos.</span>,
                    <span key="vendas"><strong>R$ 21,98 mil</strong> em valor bruto dos pedidos registrados.</span>,
                    <span key="ticket"><strong>R$ 82,93</strong> de ticket médio por pedido concluído.</span>,
                ]} />
                <p>Nas primeiras duas semanas, foram registrados 124 pedidos concluídos. Nas duas semanas seguintes, foram 141, uma alta de aproximadamente 14%. A evolução indica maior volume registrado na plataforma naquele segundo período, sem demonstrar que o plano foi a causa.</p>
                <BlogCallout title="Faturamento registrado não é lucro" variant="info">
                    Os valores não descontam custos de ingredientes, embalagens, taxas, impostos ou outras despesas. Também não incluem necessariamente as vendas feitas fora do iMenu.
                </BlogCallout>
            </BlogSection>

            <BlogSection id="aprendizados" title="O que outros restaurantes podem aprender">
                <p>Para uma operação de sushi, separar os pedidos por semana ajuda a dimensionar a capacidade da cozinha, prever a demanda por ingredientes e identificar horários em que pode ser necessário reforçar a equipe. O ticket médio também ajuda a avaliar se combos e complementos fazem sentido para o público.</p>
                <p>Compare semanalmente quantidade de pedidos, ticket médio e margem. Se houver oportunidade de aumentar o valor da compra, teste um complemento ou combinado que faça sentido com os itens principais, sem sacrificar a margem.</p>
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
