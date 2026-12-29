import Link from "next/link";
import { faChartLine } from "@fortawesome/free-solid-svg-icons";
import BlogArticle, { BlogCallout, BlogChecklist, BlogSection, BlogSteps, BlogToolLink } from "@/components/common/blog/BlogArticle";
import { createBlogArticleMetadata, getBlogArticle } from "@/lib/seo/blogArticles";

const article = getBlogArticle("ticket-medio-restaurantes-2026")!;
export const metadata = createBlogArticleMetadata(article);

const results = [
    ["Pedidos concluídos", "3.651", "1.551"],
    ["Subtotal médio", "R$ 41,78", "R$ 41,57"],
    ["Taxa de entrega média", "R$ 4,01", "R$ 0,00"],
    ["Total médio por pedido", "R$ 45,70", "R$ 41,47"],
];

const sections = [
    { id: "resultados", label: "Resultados da pesquisa" },
    { id: "distribuicao", label: "Distribuição dos valores" },
    { id: "ticket-por-canal", label: "Delivery ou retirada?" },
    { id: "comparacao", label: "Como comparar seu restaurante" },
    { id: "acoes", label: "Como melhorar o ticket médio" },
    { id: "metodologia", label: "Metodologia e limitações" },
    { id: "perguntas-frequentes", label: "Perguntas frequentes" },
];
const faq = [
    { question: "O ticket médio do delivery foi maior que o da retirada?", answer: "Sim. Em 37 restaurantes, o total médio foi de R$ 45,70 na entrega e R$ 41,47 na retirada. Sem o frete, os subtotais médios ficaram a apenas R$ 0,21 de distância." },
    { question: "Qual foi o ticket médio dos restaurantes na pesquisa iMenu de 2026?", answer: "Em novembro de 2026, o valor médio por pedido concluído foi de R$ 41,80 na amostra de 15.432 pedidos de 460 restaurantes do iMenu. A mediana foi de R$ 31,16." },
    { question: "O ticket médio de R$ 41,80 representa todo o Brasil?", answer: "Não. É a média por pedido da amostra observada no iMenu. O resultado depende do perfil dos restaurantes, dos canais registrados e do período analisado." },
    { question: "Qual a diferença entre média e mediana do ticket?", answer: "A média é a soma dos valores dividida pelo número de pedidos. A mediana é o valor central da distribuição: aproximadamente metade dos pedidos fica de cada lado dela." },
    { question: "Um ticket médio mais alto significa mais lucro?", answer: "Não necessariamente. Custos, descontos, frete, taxas e mudanças no volume de pedidos também afetam a margem e o lucro." },
];

export default function TicketMedioPesquisaPage() {
    return (
        <BlogArticle article={article} icon={faChartLine} guideLabel="Pesquisa com dados reais"
            takeaways={["R$ 41,80 de ticket médio por pedido", "R$ 31,16 de mediana", "50% dos pedidos entre R$ 20 e R$ 54, aproximadamente", "15.432 pedidos de 460 restaurantes em novembro de 2026"]}
            sections={sections} faq={faq}
            relatedSlugs={["como-aumentar-ticket-medio-restaurante", "melhores-dias-horarios-vendas-restaurantes", "como-criar-combo-no-delivery"]}
            ctaTitle="Acompanhe o ticket médio dos pedidos do seu restaurante">
            <BlogSection id="resultados" title="Qual é o ticket médio dos restaurantes na pesquisa de 2026?">
                <p>Em novembro de 2026, os pedidos concluídos registrados na amostra do iMenu tiveram valor médio de <strong>R$ 41,80</strong>. O levantamento reúne 15.432 pedidos de 460 restaurantes. A mediana, de R$ 31,16, mostra que um pedido típico pode ter valor menor do que a média sugere.</p>
                <BlogChecklist items={[
                    <span key="media"><strong>R$ 41,80</strong> de valor médio total por pedido.</span>,
                    <span key="mediana"><strong>R$ 31,16</strong> de mediana do valor total.</span>,
                    <span key="subtotal"><strong>R$ 39,84</strong> de subtotal médio registrado.</span>,
                    <span key="amostra"><strong>460</strong> restaurantes com pedidos elegíveis.</span>,
                ]} />
                <p>A diferença entre o subtotal registrado e o total não deve ser interpretada automaticamente como valor do frete: descontos e outros componentes do pedido podem influenciar os valores. Para comparar seu negócio, mantenha a mesma definição de ticket.</p>
            </BlogSection>
            <BlogSection id="distribuicao" title="Quanto os clientes gastam por pedido?">
                <p>Os quartis ajudam a entender a dispersão dos valores, além da média. Na amostra, aproximadamente metade dos pedidos está entre R$ 20 e R$ 54.</p>
                <div className="overflow-x-auto rounded-2xl border border-gray-200 bg-white">
                    <table className="w-full text-left text-sm">
                        <caption className="px-4 py-3 text-left font-semibold text-gray-950">Distribuição do valor total por pedido — novembro de 2026</caption>
                        <thead className="border-y border-gray-200 bg-gray-50 text-gray-900"><tr><th scope="col" className="p-4">Indicador</th><th scope="col" className="p-4">Valor</th></tr></thead>
                        <tbody className="divide-y divide-gray-200">
                            {[["1º quartil (25%)","R$ 20,00"],["Mediana (50%)","R$ 31,16"],["Média","R$ 41,80"],["3º quartil (75%)","R$ 54,00"]].map(([label,value]) => <tr key={label}><th scope="row" className="p-4 font-medium">{label}</th><td className="p-4 tabular-nums">{value}</td></tr>)}
                        </tbody>
                    </table>
                </div>
                <p>O primeiro quartil indica que cerca de 25% dos pedidos custam até R$ 20; o terceiro, que cerca de 75% custam até R$ 54. Empates nos valores podem alterar ligeiramente essas proporções. A diferença entre média e mediana sinaliza a importância de observar também a distribuição, sem tratar a média como preço ideal de um prato.</p>
                <BlogCallout title="O ticket é por pedido, não por pessoa" variant="info">Uma pizza compartilhada, uma encomenda e um almoço individual podem entrar na mesma distribuição. O valor de um pedido não informa quantas pessoas consumiram nem a margem do restaurante.</BlogCallout>
            </BlogSection>
            <BlogSection id="ticket-por-canal" title="Qual foi o ticket médio de delivery e retirada?">
                <p>Em um levantamento separado de 5.202 pedidos de 37 restaurantes com os dois canais, o total registrado por pedido concluído foi, em média, <strong>R$ 45,70 na entrega</strong> e <strong>R$ 41,47 na retirada</strong>. A diferença no total foi de R$ 4,23. Ao comparar o subtotal registrado, a diferença média caiu para R$ 0,21.</p>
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
                <p>
                    Lojas com mais pedidos pesam mais na média geral. Ao comparar os mesmos dias da semana
                    dentro de cada restaurante, 25 lojas tiveram subtotal médio maior no delivery e 12 na
                    retirada. A diferença mediana foi de R$ 3,16 a favor do delivery.
                </p>
                <p>
                    Para comparar sua loja, calcule o subtotal médio de cada canal nos mesmos dias e
                    confira separadamente os descontos, a embalagem e a <Link href="/blog/taxa-de-entrega-por-bairro">taxa de entrega por bairro</Link>.
                </p>
            </BlogSection>
            <BlogSection id="comparacao" title="Como calcular e comparar o ticket médio do seu restaurante">
                <p>Divida a soma do valor total dos pedidos concluídos pela quantidade desses pedidos. Por exemplo, R$ 8.000 em 200 pedidos equivalem a R$ 40 de ticket médio. Para medir evolução, compare períodos equivalentes e separe salão, retirada e delivery sempre que possível.</p>
                <BlogToolLink href="/ferramentas/calculadora-ticket-medio" title="Calcule o ticket médio do seu restaurante" description="Compare períodos usando os seus próprios dados de pedidos e faturamento." />
                <p>Um ticket abaixo de R$ 41,80 não significa necessariamente que o restaurante esteja vendendo mal. Um negócio de almoço individual pode ter estratégia muito diferente de uma pizzaria. Observe também quantidade de pedidos, custo variável e margem por pedido.</p>
            </BlogSection>
            <BlogSection id="acoes" title="Como transformar esses dados em decisões de venda">
                <BlogSteps items={[
                    {title:"Separe por canal e ocasião",description:"Compare pedidos do almoço com outros almoços e pedidos de delivery com o mesmo canal."},
                    {title:"Identifique oportunidades de complemento",description:"Teste bebidas, acompanhamentos e adicionais compatíveis com o prato, sem reduzir a margem."},
                    {title:"Meça antes e depois",description:"Acompanhe valor médio, quantidade de pedidos e margem de contribuição em períodos equivalentes."},
                ]} />
                <p>Veja também <Link href="/blog/como-aumentar-ticket-medio-restaurante" className="font-semibold text-brand underline">como aumentar o ticket médio sem destruir a margem</Link> e como planejar os <Link href="/blog/melhores-dias-horarios-vendas-restaurantes" className="font-semibold text-brand underline">dias e horários de maior movimento</Link>.</p>
            </BlogSection>
            <BlogSection id="metodologia" title="Metodologia e como citar a pesquisa">
                <p>Fonte: base de pedidos do iMenu, consultada em 6 de dezembro de 2026. A amostra inclui 15.432 pedidos de 460 restaurantes, criados entre 1º e 30 de novembro de 2026 (horário de Brasília), com status concluído e total superior a zero. Foram excluídos cadastros, contas e pedidos identificáveis como testes pelos nomes e padrões de e-mail disponíveis. Testes não identificáveis podem permanecer.</p>
<p>Os dados abrangem os pedidos registrados na plataforma, sem seleção por segmento, região ou modalidade. Não incluem necessariamente todas as vendas dos estabelecimentos e não constituem uma amostra representativa de todos os restaurantes brasileiros.</p>
                <p>A média é ponderada por pedido, não por restaurante: estabelecimentos com maior volume têm maior peso. A mediana e os quartis foram calculados sobre os valores totais registrados por pedido, com interpolação de percentis e arredondamento monetário para exibição. O subtotal médio usa o campo de subtotal registrado. O valor total não equivale a lucro, receita líquida ou preço médio de um item.</p>
                <p>
                    <strong>Delivery e retirada.</strong> Na consulta de 13 de dezembro, selecionamos lojas com pelo
                    menos dez pedidos concluídos em cada canal em novembro. Excluímos mesas, pedidos sem modalidade
                    identificada, valores inválidos e lojas de teste identificáveis. Para comparar as lojas, usamos
                    os 202 pares de restaurante e dia da semana com vendas nos dois canais e demos o mesmo peso
                    a cada dia elegível dentro de cada loja. Calculamos a mediana das diferenças das 37 lojas.
                </p>
                <p><strong>Referência sugerida:</strong> Equipe iMenu. Qual é o ticket médio dos restaurantes em 2026? Dados de 15 mil pedidos. Pesquisa iMenu, novembro de 2026. Publicada em 6 de dezembro de 2026.</p>
            </BlogSection>
        </BlogArticle>
    );
}
