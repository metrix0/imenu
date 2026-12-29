import Link from "next/link";
import { faChartLine } from "@fortawesome/free-solid-svg-icons";

import BlogArticle, { BlogCallout, BlogChecklist, BlogSection } from "@/components/common/blog/BlogArticle";
import { createBlogArticleMetadata, getBlogArticle } from "@/lib/seo/blogArticles";

const article = getBlogArticle("estudo-de-caso-sushi-265-pedidos")!;
export const metadata = createBlogArticleMetadata(article);

const sections = [
    { id: "contexto", label: "KOMO Sushi" },
    { id: "resultados", label: "Resultados em 28 dias" },
    { id: "aprendizados", label: "Como comparar sua loja" },
    { id: "metodologia", label: "Metodologia" },
    { id: "perguntas-frequentes", label: "Perguntas frequentes" },
];

const faq = [
    { question: "De onde vêm os números dos três restaurantes?", answer: "Sim. Os números vêm de pedidos reais registrados no iMenu." },
    { question: "Quantos pedidos foram registrados?", answer: "Foram 1.037 pedidos concluídos nas primeiras quatro semanas de cada loja no iMenu. O KOMO Sushi registrou 265, o MIZU registrou 127 e a Ideal Pizzaria, 645." },
    { question: "O valor registrado representa lucro?", answer: "Não. É o valor bruto dos pedidos concluídos registrados no iMenu, sem dedução de custos, impostos ou despesas. Não representa necessariamente todas as vendas do restaurante." },
    { question: "O resultado foi causado pelo iMenu Plus?", answer: "O estudo é descritivo, não um teste controlado. Não permite atribuir o resultado ao Plus nem prometer o mesmo desempenho para outros restaurantes." },
];

export default function CaseStudyPage() {
    return (
        <BlogArticle
            article={article}
            icon={faChartLine}
            guideLabel="Estudos de caso"
            takeaways={[
                "265 pedidos no KOMO Sushi, 127 no MIZU e 645 na Ideal Pizzaria",
                "Ticket médio de R$ 53,66 a R$ 90,99 entre as três lojas",
                "Como comparar as duas primeiras semanas com as duas seguintes",
            ]}
            sections={sections}
            faq={faq}
            relatedSlugs={["ticket-medio-restaurantes-2026", "como-aumentar-ticket-medio-restaurante", "imenu-plus"]}
            ctaTitle="Comece a acompanhar os pedidos do seu restaurante com o iMenu"
        >
            <BlogSection id="contexto" title="KOMO Sushi recebeu 265 pedidos em 28 dias">
                <p>
                    Em novembro de 2026, o KOMO Sushi passou de 124 pedidos concluídos nas duas primeiras
                    semanas para 141 nas duas seguintes. O volume cresceu 13,7%. Ao todo, foram R$ 21,98 mil
                    em vendas registradas no iMenu, com ticket médio de R$ 82,93.
                </p>
                <p>
                    Como esse volume se compara ao de outro restaurante japonês e ao de uma pizzaria?
                    Usamos os primeiros 28 dias de pedidos de cada loja no iMenu. As datas de início variam.
                </p>
            </BlogSection>

            <BlogSection id="resultados" title="Como foram as primeiras quatro semanas de cada restaurante?">
                <BlogChecklist items={[
                    <span key="komo"><strong>KOMO Sushi</strong> registrou 265 pedidos, com R$ 21,98 mil em vendas e ticket médio de R$ 82,93.</span>,
                    <span key="mizu"><strong>MIZU Sushi Bar &amp; Gastronomia Japonesa</strong> registrou 127 pedidos, com R$ 11,56 mil em vendas e ticket médio de R$ 90,99.</span>,
                    <span key="ideal"><strong>Ideal Pizzaria</strong> registrou 645 pedidos, com R$ 34,61 mil em vendas e ticket médio de R$ 53,66.</span>,
                ]} />
                <p>
                    O MIZU registrou o maior ticket, mas passou de 69 para 58 pedidos entre os dois
                    períodos de 14 dias em novembro. Na Ideal Pizzaria, o volume se manteve próximo
                    de 23 pedidos por dia, com 319 na primeira metade e 326 na segunda, entre outubro e novembro.
                </p>
                <BlogCallout title="O que os números permitem concluir?" variant="info">
                    Os dois restaurantes japoneses já tinham o <Link href="/blog/imenu-plus">iMenu Plus</Link>.
                    A pizzaria assinou depois dos 28 dias. As diferenças de volume e ticket entre lojas
                    com cardápios distintos não medem o efeito da assinatura.
                </BlogCallout>
            </BlogSection>

            <BlogSection id="aprendizados" title="Como comparar os primeiros 28 dias da sua loja">
                <p>
                    Divida o período em dois blocos de 14 dias para ter a mesma quantidade de cada dia da semana.
                    Compare pedidos concluídos, <Link href="/ferramentas/calculadora-ticket-medio">ticket médio</Link>{" "}
                    e margem. Se o volume cair, descubra primeiro em quais dias e horários faltaram pedidos.
                    Se o volume ficar estável, teste um complemento e confira quanto sobra por pedido.
                </p>
            </BlogSection>

            <BlogSection id="metodologia" title="Como os dados foram calculados">
                <p>Fonte: base de pedidos do iMenu, consultada em dezembro de 2026. Foram considerados os pedidos com status concluído, registrados durante os 28 dias corridos a partir da data do primeiro pedido concluído na plataforma, usando o horário de Brasília. Pedidos cancelados e não concluídos não entram na contagem.</p>
                <p>O valor bruto corresponde à soma dos totais dos pedidos, arredondada para apresentação em milhares de reais. O ticket médio corresponde a essa soma antes do arredondamento, dividida pelo número de pedidos concluídos.</p>
                <p>Os três casos são observacionais. Não há dados completos de vendas fora da plataforma, custos ou um grupo de controle. Por isso, os resultados não constituem uma estimativa do efeito do iMenu ou uma garantia de desempenho.</p>
            </BlogSection>
        </BlogArticle>
    );
}
