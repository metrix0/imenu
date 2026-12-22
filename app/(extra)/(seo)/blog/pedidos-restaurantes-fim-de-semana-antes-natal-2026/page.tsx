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
    { id: "planejamento", label: "Estoque e equipe" },
    { id: "metodo", label: "Como fizemos a pesquisa" },
    { id: "perguntas-frequentes", label: "Perguntas frequentes" },
];
const faq = [
    { question: "Os restaurantes receberam mais pedidos no fim de semana antes do Natal?", answer: "Na amostra de 110 restaurantes, foram 2.384 pedidos de 18 a 20 de dezembro de 2026, 1,5% abaixo da média dos dois fins de semana anteriores." },
    { question: "Qual foi o dia de maior movimento de 18 a 20 de dezembro?", answer: "A sexta-feira, dia 18, teve 823 pedidos. O domingo registrou 811 e o sábado, 750." },
    { question: "A pesquisa inclui as vendas da ceia de Natal?", answer: "O levantamento termina em 20 de dezembro. Uma encomenda para a ceia só entra na amostra se o cliente a fez em uma das datas analisadas e a loja já a marcou como concluída até a consulta." },
];

export default function PedidosAntesDoNatalPage() {
    return (
        <BlogArticle article={article} icon={faChartLine} guideLabel="Pesquisa iMenu"
            takeaways={["7.227 pedidos concluídos em 110 restaurantes", "Sexta-feira com 12,8% mais pedidos", "Sábado com 12,6% menos pedidos", "Queda de 1,5% no fim de semana de 18 a 20 de dezembro"]}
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
            <BlogSection id="planejamento" title="Como planejar estoque e equipe para as festas">
                <p>Antes de reforçar todos os turnos, compare as últimas sextas, os sábados e os domingos da sua loja separadamente. Confira se a loja abriu nos mesmos horários e se houve alguma promoção. Depois veja <Link href="/blog/melhores-dias-horarios-vendas-restaurantes">em quais horários os pedidos se concentraram</Link>.</p>
                <p>Se a sexta ganhou movimento no jantar, por exemplo, confira quais pratos saíram mais nessa faixa. Use as quantidades para ajustar o pré-preparo e reserve os ingredientes das encomendas já confirmadas para a ceia.</p>
            </BlogSection>
            <BlogSection id="metodo" title="Como fizemos a pesquisa">
                <p>Em 22 de dezembro de 2026, consultamos os pedidos do iMenu criados nos dias 4 a 6, 11 a 13 e 18 a 20 de dezembro, no horário de Brasília. Selecionamos restaurantes com pelo menos três pedidos válidos em cada um dos dois primeiros fins de semana. Comparamos o terceiro com a média dos dois primeiros, sempre de sexta a domingo.</p>
                <p>Contamos 7.227 pedidos concluídos com total positivo, subtotal e frete não negativos. Excluímos testes e contas internas identificáveis pelo nome, endereço do cardápio ou e-mail. Alguns testes podem ter permanecido na base.</p>
                <p>Medimos pedidos registrados no iMenu, sem acesso às vendas dos demais canais. Horários de abertura e promoções podem variar. Com duas semanas de referência, não podemos atribuir a mudança ao Natal nem generalizar o resultado para os restaurantes brasileiros.</p>
            </BlogSection>
        </BlogArticle>
    );
}
