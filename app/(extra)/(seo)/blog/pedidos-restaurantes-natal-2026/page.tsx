import Link from "next/link";
import { faChartLine } from "@fortawesome/free-solid-svg-icons";
import BlogArticle, { BlogCallout, BlogSection } from "@/components/common/blog/BlogArticle";
import { createBlogArticleMetadata, getBlogArticle } from "@/lib/seo/blogArticles";

const article = getBlogArticle("pedidos-restaurantes-natal-2026")!;
export const metadata = createBlogArticleMetadata(article);

const comparisons = [
    { label: "Quinta-feira", holidayDate: "24/12", referenceOrders: [518, 769, 577], orders: 279, referenceTicket: 33, ticket: 27 },
    { label: "Sexta-feira", holidayDate: "25/12", referenceOrders: [688, 833, 926], orders: 232, referenceTicket: 35, ticket: 34.88 },
];

const referenceMean = (orders: number[]) => orders.reduce((sum, n) => sum + n, 0) / orders.length;
const formatOrders = (n: number) => n.toLocaleString("pt-BR", { maximumFractionDigits: 1 });
const formatChange = (n: number, baseline: number) => (n / baseline - 1).toLocaleString("pt-BR", {
    style: "percent", signDisplay: "always", maximumFractionDigits: 1,
});
const formatTicket = (n: number) => n.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });

const sections = [
    { id: "pedidos", label: "Pedidos na véspera e no Natal" },
    { id: "horarios", label: "Horário dos pedidos" },
    { id: "lojas", label: "Diferenças entre restaurantes" },
    { id: "ticket", label: "Ticket dos pedidos" },
    { id: "planejamento", label: "Como planejar estoque e equipe" },
    { id: "metodo", label: "Como fizemos a pesquisa" },
    { id: "perguntas-frequentes", label: "Perguntas frequentes" },
];

const faq = [
    { question: "Os restaurantes receberam menos pedidos no Natal de 2026?", answer: "Na amostra iMenu, foram 511 pedidos concluídos em 24 e 25 de dezembro, 64,4% abaixo da média de 1.437 pedidos das três quintas e sextas anteriores." },
    { question: "Qual dia teve mais pedidos: a véspera ou o dia de Natal?", answer: "Na amostra de 123 restaurantes, a véspera (quinta, 24/12) teve 279 pedidos concluídos, contra 232 no Natal (sexta, 25/12)." },
    { question: "Qual foi o horário de maior concentração de pedidos na véspera?", answer: "Antes das 17h, foram registrados 81,7% dos pedidos concluídos da véspera, contra 43,5% nas quintas de referência. O horário corresponde à criação do pedido, não à entrega." },
    { question: "Essa pesquisa representa todos os restaurantes do Brasil?", answer: "Não. A análise usa uma amostra fixa de restaurantes com pedidos no iMenu em dezembro de 2026. Não inclui as vendas de outros canais nem comprova o efeito isolado do Natal." },
];

export default function PedidosNatalPage() {
    return (
        <BlogArticle article={article} icon={faChartLine} guideLabel="Pesquisa iMenu"
            takeaways={["4.822 pedidos concluídos em 123 restaurantes", "Véspera com 55,1% menos pedidos e Natal com 71,6% menos", "81,7% dos pedidos da véspera criados antes das 17h"]}
            sections={sections} faq={faq}
            relatedSlugs={["pedidos-restaurantes-fim-de-semana-antes-natal-2026", "melhores-dias-horarios-vendas-restaurantes", "sistema-de-encomendas-online"]}
            ctaTitle="Acompanhe os pedidos do seu restaurante">
            <BlogSection id="pedidos" title="Véspera e dia de Natal tiveram menos pedidos concluídos">
                <p>Os 123 restaurantes analisados registraram <strong>511 pedidos concluídos em 24 e 25 de dezembro de 2026</strong>,
                    64,4% abaixo da média de 1.437 pedidos das três quintas e sextas de referência. Na véspera,
                    o volume caiu 55,1% frente às quintas anteriores; no dia de Natal, caiu 71,6% frente às sextas anteriores.</p>
                <div className="overflow-x-auto rounded-2xl border border-gray-200 bg-white">
                    <table className="w-full text-right text-sm tabular-nums">
                        <caption className="px-4 py-3 text-left font-semibold text-gray-950">Pedidos concluídos: Natal e dias de referência de dezembro de 2026</caption>
                        <thead className="border-y border-gray-200 bg-gray-50 text-gray-900">
                            <tr><th scope="col" className="p-2 text-left">Dia</th><th scope="col" className="p-2">Média de referência</th><th scope="col" className="p-2">Natal</th><th scope="col" className="p-2">Variação</th></tr>
                        </thead>
                        <tbody className="divide-y divide-gray-200">
                            {comparisons.map(day => (
                                <tr key={day.holidayDate}>
                                    <th scope="row" className="p-2 text-left font-medium">{day.label} ({day.holidayDate})</th>
                                    <td className="p-2">{formatOrders(referenceMean(day.referenceOrders))}</td>
                                    <td className="p-2">{formatOrders(day.orders)}</td>
                                    <td className="p-2 font-semibold">{formatChange(day.orders, referenceMean(day.referenceOrders))}</td>
                                </tr>
                            ))}
                            <tr>
                                <th scope="row" className="p-2 text-left font-semibold">Total (24 e 25/12)</th>
                                <td className="p-2 font-semibold">1.437</td><td className="p-2 font-semibold">511</td><td className="p-2 font-semibold">−64,4%</td>
                            </tr>
                        </tbody>
                    </table>
                </div>
                <figure className="space-y-4 rounded-2xl border border-gray-200 bg-white p-4 text-sm">
                    <figcaption className="font-semibold text-gray-950">Média dos três dias de referência e pedidos no Natal</figcaption>
                    {comparisons.map(day => {
                        const mean = referenceMean(day.referenceOrders);
                        return (
                            <div key={day.holidayDate} className="space-y-1">
                                <div className="flex justify-between font-semibold"><span>{day.label}</span><span>{formatChange(day.orders, mean)}</span></div>
                                {[mean, day.orders].map((value, i) => (
                                    <div key={i} className="flex items-center gap-2 tabular-nums">
                                        <span className="w-16 text-xs">{i ? day.holidayDate : "Média"}</span>
                                        <div className="flex-1"><div className={`h-3 rounded-full ${i ? "bg-[#f14400]" : "bg-gray-400"}`} style={{ width: `${value / 10}%` }} /></div>
                                        <span className="w-12 text-right">{formatOrders(value)}</span>
                                    </div>
                                ))}
                            </div>
                        );
                    })}
                </figure>
                <p>No <Link href="/blog/pedidos-restaurantes-fim-de-semana-antes-natal-2026">fim de semana anterior ao Natal</Link>, outra pesquisa
                    iMenu havia encontrado uma variação menor no total de sexta a domingo. As amostras e os períodos são diferentes;
                    não se trata da mesma comparação.</p>
            </BlogSection>
            <BlogSection id="horarios" title="Na véspera, os pedidos se concentraram mais cedo">
                <p>Dos 279 pedidos concluídos na véspera de Natal, <strong>228 foram criados antes das 17h (81,7%)</strong>.
                    Nas três quintas de referência, essa proporção foi de 43,5% (810 de 1.864 pedidos).</p>
                <p>Isso não significa necessariamente que as entregas ocorreram antes das 17h: o horário analisado é o da criação
                    do pedido, inclusive quando ele foi agendado para outro horário.</p>
            </BlogSection>
            <BlogSection id="lojas" title="E quando consideramos apenas as lojas com pedidos no Natal?">
                <p>Das 123 lojas selecionadas pela atividade anterior, 50 registraram pelo menos um pedido concluído em 24 ou 25 de dezembro.
                    As outras 73 não registraram nenhum concluído nos dois dias. Não sabemos se essas lojas estavam abertas.</p>
                <BlogCallout title="A queda também aparece entre as 50 lojas com pedidos">
                    <p>Ao comparar apenas essas 50 lojas nos quatro períodos, os 511 pedidos do Natal ficaram 36,0% abaixo da média
                        de 799 pedidos das três semanas de referência. A amostra principal mantém as 73 lojas sem pedidos concluídos no Natal.</p>
                </BlogCallout>
                <p>Na consulta de 26 de dezembro, ainda havia 63 pedidos válidos de 24 e 25 que não estavam concluídos nem cancelados.
                    Se todos fossem concluídos, o total seria de 574, ainda 60,1% abaixo da referência. Esse é um cenário hipotético,
                    não uma previsão de conclusão desses pedidos.</p>
            </BlogSection>
            <BlogSection id="ticket" title="O valor mediano dos pedidos mudou?">
                <p>Na véspera, o pedido mediano ficou em R$ 27,00, contra R$ 33,00 nas quintas anteriores. No Natal, o valor ficou próximo
                    ao das sextas de referência. Usamos a mediana do valor total dos pedidos, que mostra o ponto central da distribuição.</p>
                <div className="overflow-x-auto rounded-2xl border border-gray-200 bg-white">
                    <table className="w-full text-right text-sm tabular-nums">
                        <caption className="px-4 py-3 text-left font-semibold text-gray-950">Ticket mediano dos pedidos concluídos</caption>
                        <thead className="border-y border-gray-200 bg-gray-50 text-gray-900">
                            <tr><th scope="col" className="p-2 text-left">Dia</th><th scope="col" className="p-2">Referência</th><th scope="col" className="p-2">Natal</th></tr>
                        </thead>
                        <tbody className="divide-y divide-gray-200">
                            {comparisons.map(day => (
                                <tr key={day.holidayDate}>
                                    <th scope="row" className="p-2 text-left font-medium">{day.label} ({day.holidayDate})</th>
                                    <td className="p-2">{formatTicket(day.referenceTicket)}</td>
                                    <td className="p-2">{formatTicket(day.ticket)}</td>
                                </tr>
                            ))}
                        </tbody>
                    </table>
                </div>
                <p>As medianas de referência foram calculadas sobre os pedidos das três datas de cada dia da semana, não pela média das medianas diárias.
                    Veja como interpretar essa métrica na <Link href="/blog/ticket-medio-restaurantes-2026">pesquisa sobre ticket médio dos restaurantes</Link>.</p>
            </BlogSection>
            <BlogSection id="planejamento" title="Como planejar estoque e equipe para o próximo Natal">
                <p>Compare o movimento da sua própria loja por dia e turno, usando as mesmas quintas e sextas como referência.
                    Separe as encomendas confirmadas da demanda espontânea e confira se o horário de funcionamento foi o mesmo.</p>
                <p>Se o maior volume da sua véspera estiver concentrado antes das 17h, planeje os ingredientes, o pré-preparo e a escala
                    para esse período. Confira também o <Link href="/blog/melhores-dias-horarios-vendas-restaurantes">estudo iMenu de dias e horários de vendas</Link>.
                    Use os dados da sua operação antes de alterar a escala ou o horário de atendimento.</p>
            </BlogSection>
            <BlogSection id="metodo" title="Como fizemos a pesquisa">
                <p>Em 26 de dezembro de 2026, consultamos os pedidos do iMenu criados nos dias 3 e 4, 10 e 11, 17 e 18, e 24 e 25 de dezembro,
                    considerando o horário de Brasília. Selecionamos uma coorte fixa de 123 restaurantes com pelo menos seis pedidos concluídos
                    em pelo menos duas das três semanas de referência.</p>
                <p>Ao todo, analisamos 4.822 pedidos concluídos com valores válidos. Excluímos cancelamentos, testes e contas internas identificáveis.
                    Comparamos 24/12 com a média das três quintas anteriores e 25/12 com a média das três sextas anteriores.
                    Mantivemos na coorte as lojas sem pedidos concluídos no Natal.</p>
                <p>O estudo é descritivo e cobre apenas pedidos registrados no iMenu. Não conhecemos integralmente os horários de abertura,
                    promoções ou vendas em outros canais. A amostra não representa todos os restaurantes brasileiros e não permite atribuir
                    a variação exclusivamente ao Natal.</p>
            </BlogSection>
        </BlogArticle>
    );
}
