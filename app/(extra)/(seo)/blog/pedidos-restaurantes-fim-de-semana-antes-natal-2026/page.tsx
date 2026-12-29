import Link from "next/link";
import { faChartLine } from "@fortawesome/free-solid-svg-icons";
import BlogArticle, { BlogCallout, BlogSection } from "@/components/common/blog/BlogArticle";
import { createBlogArticleMetadata, getBlogArticle } from "@/lib/seo/blogArticles";

const article = getBlogArticle("pedidos-restaurantes-fim-de-semana-antes-natal-2026")!;
export const metadata = createBlogArticleMetadata(article);

const weekends = [
    { dates: "4 a 6", orders: [671, 854, 828] },
    { dates: "11 a 13", orders: [788, 862, 840] },
    { dates: "18 a 20", orders: [823, 750, 811] },
];
const days = ["Sexta", "Sábado", "Domingo"];
const sections = [
    { id: "pedidos", label: "Pedidos por dia" },
    { id: "lojas", label: "Diferenças entre restaurantes" },
    { id: "natal", label: "Véspera e dia de Natal" },
    { id: "planejamento", label: "Estoque e equipe" },
    { id: "metodo", label: "Como fizemos a pesquisa" },
    { id: "perguntas-frequentes", label: "Perguntas frequentes" },
];
const faq = [
    { question: "Os restaurantes receberam mais pedidos no fim de semana antes do Natal?", answer: "Na amostra de 110 restaurantes, foram 2.384 pedidos de 18 a 20 de dezembro de 2026, 1,5% abaixo da média dos dois fins de semana anteriores." },
    { question: "Qual foi o dia de maior movimento de 18 a 20 de dezembro?", answer: "A sexta-feira, dia 18, teve 823 pedidos. O domingo registrou 811 e o sábado, 750." },
    { question: "Quando houve mais pedidos, na véspera ou no dia de Natal?", answer: "Nos 123 restaurantes da segunda amostra, foram 279 pedidos concluídos na véspera e 232 no dia de Natal. O horário considerado é o da criação do pedido." },
];

export default function PedidosAntesDoNatalPage() {
    return (
        <BlogArticle article={article} icon={faChartLine} guideLabel="Pesquisa iMenu"
            takeaways={["Queda de 1,5% no fim de semana anterior em 110 restaurantes", "Queda de 64,4% na véspera e no Natal em 123 restaurantes", "81,7% dos pedidos da véspera foram feitos antes das 17h"]}
            sections={sections} faq={faq}
            relatedSlugs={["melhores-dias-horarios-vendas-restaurantes", "ticket-medio-restaurantes-2026", "sistema-de-encomendas-online"]}
            ctaTitle="Acompanhe os pedidos do seu restaurante">
            <BlogSection id="pedidos" title="A sexta-feira ganhou movimento e o sábado perdeu">
                <p>Os 110 restaurantes da pesquisa receberam <strong>2.384 pedidos de 18 a 20 de dezembro</strong>. Nos dois fins de semana anteriores, a média foi de 2.421,5. A queda de 1,5% no total esconde uma mudança importante para quem monta a escala da equipe.</p>
                <p>Nos dois primeiros fins de semana, o sábado foi o dia mais movimentado. No último antes do Natal, a sexta assumiu a liderança. Foram 823 pedidos, 93,5 acima da média das sextas anteriores. Já o sábado teve 108 pedidos a menos que a média dos dois sábados anteriores.</p>
                <div className="overflow-x-auto rounded-2xl border border-gray-200 bg-white">
                    <table className="w-full text-right text-sm tabular-nums">
                        <caption className="px-4 py-3 text-left font-semibold text-gray-950">Pedidos concluídos em dezembro de 2026</caption>
                        <thead className="border-y border-gray-200 bg-gray-50 text-gray-900">
                            <tr><th scope="col" className="p-2 text-left">Dias</th>{days.map(day => <th key={day} scope="col" className="p-2">{day}</th>)}<th scope="col" className="p-2">Total</th></tr>
                        </thead>
                        <tbody className="divide-y divide-gray-200">
                            {weekends.map(({ dates, orders }) => (
                                <tr key={dates}>
                                    <th scope="row" className="whitespace-nowrap p-2 text-left font-medium">{dates}</th>
                                    {orders.map((count, i) => <td key={days[i]} className="p-2">{count}</td>)}
                                    <td className="p-2 font-semibold">{orders.reduce((a, b) => a + b).toLocaleString("pt-BR")}</td>
                                </tr>
                            ))}
                        </tbody>
                    </table>
                </div>
                <figure className="space-y-4 rounded-2xl border border-gray-200 bg-white p-4 text-sm">
                    <figcaption className="font-semibold text-gray-950">Média dos dois primeiros fins de semana e pedidos de 18 a 20 de dezembro</figcaption>
                    {days.map((day, i) => {
                        const mean = (weekends[0].orders[i] + weekends[1].orders[i]) / 2;
                        const last = weekends[2].orders[i];
                        const change = (last / mean - 1).toLocaleString("pt-BR", { style: "percent", signDisplay: "always", maximumFractionDigits: 1 });
                        return (
                            <div key={day} className="space-y-1">
                                <div className="flex justify-between font-semibold"><span>{day}</span><span>{change}</span></div>
                                {[mean, last].map((value, j) => (
                                    <div key={j} className="flex items-center gap-2 tabular-nums">
                                        <span className="w-16 text-xs">{j ? "18 a 20" : "Média"}</span>
                                        <div className="flex-1"><div className={`h-3 rounded-full ${j ? "bg-[#f14400]" : "bg-gray-400"}`} style={{ width: `${value / 10}%` }} /></div>
                                        <span className="w-12 text-right">{value.toLocaleString("pt-BR")}</span>
                                    </div>
                                ))}
                            </div>
                        );
                    })}
                </figure>
            </BlogSection>
            <BlogSection id="lojas" title="O que mudou em cada restaurante?">
                <p>Comparamos cada loja com a própria média. Das 110, <strong>46 receberam mais pedidos, 59 receberam menos e 5 empataram</strong>. A diferença mediana foi de um pedido a menos por restaurante.</p>
                <BlogCallout title="Dez lojas mudam a leitura do resultado">
                    <p>Dez restaurantes ficaram sem pedidos concluídos no último fim de semana. Se retirarmos essas lojas dos três períodos, a queda de 1,5% vira uma alta de 1,4%. Mantivemos as dez na pesquisa porque escolhemos as lojas pela atividade anterior. Os dados não mostram se elas abriram nesses dias.</p>
                </BlogCallout>
            </BlogSection>
            <BlogSection id="natal" title="O que mudou na véspera e no dia de Natal de 2026?">
                <p>
                    Em uma segunda amostra, de 123 restaurantes, foram <strong>511 pedidos concluídos em 24 e 25 de dezembro</strong>.
                    A média das três quintas e sextas anteriores foi de 1.437 pedidos. A queda foi de 64,4%.
                    As duas pesquisas usam grupos e períodos diferentes, com datas em comum.
                </p>
                <p>
                    <strong>Véspera, quinta-feira.</strong> Foram 279 pedidos, queda de 55,1%. O ticket mediano passou
                    de R$ 33 para R$ 27. Antes das 17h, os clientes já tinham feito 228 pedidos (81,7%),
                    contra 43,5% nas quintas anteriores. Esse é o horário do pedido, que pode ser agendado para mais tarde.
                </p>
                <p>
                    <strong>Natal, sexta-feira.</strong> Foram 232 pedidos, queda de 71,6%. O valor mediano
                    ficou em R$ 34,88, próximo dos R$ 35 das sextas anteriores.
                </p>
                <p>
                    Apenas 50 das 123 lojas registraram pedidos concluídos nesses dois dias.
                    Considerando só essas 50, a queda foi de 36% em relação à média de 799 pedidos.
                    Os dados não mostram se as outras 73 abriram.
                </p>
            </BlogSection>
            <BlogSection id="planejamento" title="Como planejar estoque e equipe para as festas">
                <p>Antes de reforçar todos os turnos, compare as últimas sextas, os sábados e os domingos da sua loja separadamente. Confira se a loja abriu nos mesmos horários e se houve alguma promoção. Depois veja <Link href="/blog/melhores-dias-horarios-vendas-restaurantes">em quais horários os pedidos se concentraram</Link>.</p>
                <p>Se a sexta ganhou movimento no jantar, por exemplo, confira quais pratos saíram mais nessa faixa. Use as quantidades para ajustar o pré-preparo e reserve os ingredientes das encomendas já confirmadas para a ceia.</p>
            </BlogSection>
            <BlogSection id="metodo" title="Como fizemos a pesquisa">
                <p>Em 22 de dezembro de 2026, consultamos os pedidos do iMenu criados nos dias 4 a 6, 11 a 13 e 18 a 20 de dezembro, no horário de Brasília. Selecionamos restaurantes com pelo menos três pedidos válidos em cada um dos dois primeiros fins de semana. Comparamos o terceiro com a média dos dois primeiros, sempre de sexta a domingo.</p>
                <p>Contamos 7.227 pedidos concluídos com total positivo, subtotal e frete não negativos. Excluímos testes e contas internas identificáveis pelo nome, endereço do cardápio ou e-mail. Alguns testes podem ter permanecido na base.</p>
                <p>
                    <strong>Véspera e Natal.</strong> Em 26 de dezembro, comparamos os dias 24 e 25 com as médias
                    dos dias 3 e 4, 10 e 11, 17 e 18, por dia da semana. Incluímos lojas com pelo menos seis
                    pedidos concluídos em pelo menos duas das três semanas anteriores, mesmo sem vendas no Natal.
                    Foram 4.822 pedidos concluídos com valores válidos, pelo horário de Brasília, excluídos
                    cancelamentos, testes e contas internas identificáveis. Ainda havia 63 pedidos pendentes
                    em 24 e 25. As medianas de referência consideram todos os pedidos do mesmo dia da semana.
                </p>
                <p>Medimos pedidos registrados no iMenu, sem acesso às vendas dos demais canais. Horários de abertura e promoções podem variar. Com períodos de referência tão curtos, não podemos atribuir a mudança ao Natal nem generalizar o resultado para os restaurantes brasileiros.</p>
            </BlogSection>
        </BlogArticle>
    );
}
