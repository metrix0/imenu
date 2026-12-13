import Link from "next/link";
import { faChartLine } from "@fortawesome/free-solid-svg-icons";

import BlogArticle, { BlogCallout, BlogSection, BlogSteps } from "@/components/common/blog/BlogArticle";
import { createBlogArticleMetadata, getBlogArticle } from "@/lib/seo/blogArticles";

const article = getBlogArticle("ticket-medio-delivery-vs-retirada")!;
export const metadata = createBlogArticleMetadata(article);

const sections = [
    { id: "ticket-por-canal", label: "Ticket por canal" },
    { id: "comparacao-por-loja", label: "Comparação por restaurante" },
    { id: "usar-no-restaurante", label: "Como usar os dados" },
    { id: "metodologia", label: "Metodologia" },
    { id: "perguntas-frequentes", label: "Perguntas frequentes" },
];

const results = [
    ["Pedidos concluídos", "3.651", "1.551"],
    ["Subtotal médio", "R$ 41,78", "R$ 41,57"],
    ["Taxa de entrega média", "R$ 4,01", "R$ 0,00"],
    ["Total médio por pedido", "R$ 45,70", "R$ 41,47"],
];

const faq = [
    {
        question: "Qual foi o ticket médio de delivery e retirada no levantamento?",
        answer: "Em novembro de 2026, o total médio por pedido concluído foi de R$ 45,70 na entrega e R$ 41,47 na retirada. A amostra do iMenu inclui 5.202 pedidos de 37 restaurantes.",
    },
    {
        question: "O ticket do delivery continua maior sem a taxa de entrega?",
        answer: "Na média por pedido da amostra, os subtotais registrados foram próximos: R$ 41,78 na entrega e R$ 41,57 na retirada. O subtotal é a métrica usada para comparar as vendas sem a taxa de entrega.",
    },
    {
        question: "Como comparar o ticket de entrega e retirada no meu restaurante?",
        answer: "Separe os pedidos concluídos por canal e compare os mesmos dias da semana. Calcule o subtotal médio e o total médio em cada canal e analise frete, descontos e custos de operação à parte.",
    },
];

export default function TicketMedioDeliveryRetiradaPage() {
    return (
        <BlogArticle
            article={article}
            icon={faChartLine}
            guideLabel="Pesquisa com dados reais"
            takeaways={[
                "5.202 pedidos concluídos de 37 restaurantes em novembro de 2026",
                "R$ 45,70 de total médio na entrega e R$ 41,47 na retirada",
                "Subtotal médio de R$ 41,78 na entrega e R$ 41,57 na retirada",
            ]}
            sections={sections}
            faq={faq}
            relatedSlugs={["ticket-medio-restaurantes-2026", "taxa-de-entrega-por-bairro", "melhores-dias-horarios-vendas-restaurantes"]}
            ctaTitle="Acompanhe os pedidos de entrega e retirada com o iMenu"
        >
            <BlogSection id="ticket-por-canal" title="Qual foi o ticket médio de delivery e retirada?">
                <p>Em novembro de 2026, o total registrado por pedido concluído foi, em média, <strong>R$ 45,70 na entrega</strong> e <strong>R$ 41,47 na retirada</strong>. A diferença no total foi de R$ 4,23. Ao comparar o subtotal registrado, a diferença média caiu para R$ 0,21.</p>
                <div className="overflow-x-auto rounded-2xl border border-gray-200 bg-white">
                    <table className="w-full text-left text-sm">
                        <caption className="px-3 py-3 text-left font-semibold text-gray-950 sm:px-4">Pedidos de entrega e retirada em novembro de 2026</caption>
                        <thead className="border-y border-gray-200 bg-gray-50 text-gray-900">
                            <tr>
                                <th scope="col" className="p-3 sm:p-4">Indicador</th>
                                <th scope="col" className="p-3 sm:p-4">Entrega</th>
                                <th scope="col" className="p-3 sm:p-4">Retirada</th>
                            </tr>
                        </thead>
                        <tbody className="divide-y divide-gray-200">
                            {results.map(([label, delivery, pickup]) => (
                                <tr key={label}>
                                    <th scope="row" className="p-3 font-medium sm:p-4">{label}</th>
                                    <td className="whitespace-nowrap p-3 tabular-nums sm:p-4">{delivery}</td>
                                    <td className="whitespace-nowrap p-3 tabular-nums sm:p-4">{pickup}</td>
                                </tr>
                            ))}
                        </tbody>
                    </table>
                </div>
                <p>A taxa média registrada nas entregas foi de R$ 4,01, incluindo os 33,7% de pedidos com taxa zero. Descontos e outros ajustes também podem afetar a relação entre subtotal e total.</p>
            </BlogSection>
            <BlogSection id="comparacao-por-loja" title="O que muda ao comparar dentro do mesmo restaurante?">
                <p>Ao comparar entrega e retirada na mesma loja e dia da semana, 25 dos 37 restaurantes tiveram subtotal médio maior na entrega. Nos outros 12, foi maior na retirada. A diferença mediana entre lojas foi de <strong>R$ 3,16 a mais na entrega</strong>.</p>
                <figure className="rounded-2xl border border-gray-200 bg-white p-4 sm:p-5">
                    <figcaption className="font-semibold text-gray-950">Em qual canal o subtotal médio foi maior?</figcaption>
                    <div aria-hidden="true" className="mt-4 flex h-3 overflow-hidden rounded-full bg-gray-200">
                        <div className="bg-brand" style={{ width: `${25 / 37 * 100}%` }} />
                    </div>
                    <div className="mt-3 flex flex-wrap justify-between gap-x-4 gap-y-1 text-sm">
                        <span><strong className="text-brand">25 lojas</strong> · Entrega</span>
                        <span><strong>12 lojas</strong> · Retirada</span>
                    </div>
                </figure>
                <p>A média da primeira tabela dá mais peso às lojas com mais pedidos. Nesta comparação, cada restaurante contribui com uma diferença, calculada a partir dos dias da semana em que vendeu pelos dois canais.</p>
            </BlogSection>
            <BlogSection id="usar-no-restaurante" title="Como comparar os canais no seu restaurante">
                <BlogSteps items={[
                    { title: "Separe os pedidos concluídos", description: "Compare entrega e retirada no mesmo período e nos mesmos dias da semana." },
                    { title: "Calcule subtotal e total separadamente", description: "Divida a soma de cada campo pela quantidade de pedidos do canal. Olhe também a taxa de entrega e os descontos." },
                    { title: "Inclua os custos antes de decidir", description: "Compare volume, embalagem e custo da entrega para avaliar a margem de cada canal." },
                ]} />
                <p>Compare com o <Link href="/blog/ticket-medio-restaurantes-2026" className="font-semibold text-brand underline">levantamento geral de ticket médio</Link> e veja <Link href="/blog/taxa-de-entrega-por-bairro" className="font-semibold text-brand underline">como organizar taxas de entrega por bairro</Link>.</p>
            </BlogSection>
            <BlogSection id="metodologia" title="Metodologia, limitações e como citar">
                <p>Fonte: base de pedidos do iMenu, consultada em 13 de dezembro de 2026. Foram considerados pedidos criados entre 1º e 30 de novembro de 2026, no horário de Brasília, com status concluído. Foram excluídos pedidos de mesa, canais sem classificação de entrega ou retirada, valores inválidos e lojas de teste identificáveis pelo nome ou endereço do cardápio.</p>
                <p>Entraram lojas com pelo menos dez pedidos elegíveis em cada canal. A comparação manteve os 202 pares de restaurante e dia da semana em que havia pedidos nos dois canais. Para cada loja, calculamos a diferença de subtotal médio em cada dia elegível e tiramos a média dessas diferenças com pesos iguais. A mediana de R$ 3,16 resume as diferenças das 37 lojas.</p>
                <BlogCallout title="Como interpretar a amostra" variant="info">
                    Cardápio, preços, horário e perfil dos pedidos podem variar entre canais. O estudo descreve pedidos registrados no iMenu e não mede lucro, causalidade ou resultados de todo o mercado brasileiro. Testes não identificáveis podem permanecer.
                </BlogCallout>
                <p><strong>Referência sugerida:</strong> Equipe iMenu. Delivery ou retirada: qual tem o maior ticket médio? Pesquisa iMenu, novembro de 2026. Publicada em 13 de dezembro de 2026.</p>
            </BlogSection>
        </BlogArticle>
    );
}
