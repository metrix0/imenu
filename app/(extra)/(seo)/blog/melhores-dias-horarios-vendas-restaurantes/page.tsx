import Link from "next/link";
import { faChartLine } from "@fortawesome/free-solid-svg-icons";
import BlogArticle, { BlogCallout, BlogChecklist, BlogSection, BlogSteps, BlogToolLink } from "@/components/common/blog/BlogArticle";
import { createBlogArticleMetadata, getBlogArticle } from "@/lib/seo/blogArticles";

const article = getBlogArticle("melhores-dias-horarios-vendas-restaurantes")!;
export const metadata = createBlogArticleMetadata(article);

const weekdays = [
    { day: "Segunda-feira", dates: 5, orders: 1750 },
    { day: "Terça-feira", dates: 4, orders: 1526 },
    { day: "Quarta-feira", dates: 4, orders: 1777 },
    { day: "Quinta-feira", dates: 4, orders: 1985 },
    { day: "Sexta-feira", dates: 4, orders: 2457 },
    { day: "Sábado", dates: 4, orders: 2742 },
    { day: "Domingo", dates: 5, orders: 3195 },
];
const hours = [
    { period: "00h–06h", orders: 170 },
    { period: "06h–10h", orders: 888 },
    { period: "10h–14h", orders: 2506 },
    { period: "14h–18h", orders: 2314 },
    { period: "18h–19h", orders: 1099 },
    { period: "19h–22h", orders: 6920 },
    { period: "22h–00h", orders: 1535 },
];
const format = (n: number) => n.toLocaleString("pt-BR", { maximumFractionDigits: 1 });

const sections = [
    { id: "dias", label: "Dias de maior movimento" },
    { id: "horarios", label: "Horários de pico" },
    { id: "planejamento", label: "Como planejar a operação" },
    { id: "metodologia", label: "Metodologia e limitações" },
    { id: "perguntas-frequentes", label: "Perguntas frequentes" },
];
const faq = [
    { question: "Qual foi o dia com mais pedidos por dia na pesquisa iMenu?", answer: "Sábado, com média de 685,5 pedidos por data, contra 350 na segunda-feira, em novembro de 2026. A amostra contém 15.432 pedidos concluídos de 460 restaurantes." },
    { question: "Qual foi o horário de maior movimento?", answer: "Das 20h às 21h foram registrados 2.511 pedidos, o maior volume em uma única faixa de uma hora. Entre 19h e 22h foram registrados 6.920 pedidos, ou 44,8% do total." },
    { question: "Devo abrir meu restaurante somente nos horários de pico?", answer: "Não. O levantamento descreve o volume agregado observado, não demanda por hora aberta nem lucro. Use seu próprio histórico, custos e capacidade para decidir." },
    { question: "Por que comparar a média por dia e não somente o total?", answer: "Porque um mês pode ter mais ocorrências de um dia da semana do que de outro. Dividir pela quantidade de datas comparáveis reduz esse efeito de calendário." },
];

export default function MelhoresDiasHorariosPage() {
    return (
        <BlogArticle article={article} icon={faChartLine} guideLabel="Pesquisa com dados reais"
            takeaways={["Sábado: 685,5 pedidos por data, em média", "Segunda: 350 pedidos por data, em média", "44,8% dos pedidos registrados entre 19h e 22h", "15.432 pedidos de 460 restaurantes em novembro de 2026"]}
            sections={sections} faq={faq}
            relatedSlugs={["ticket-medio-restaurantes-2026", "promocoes-para-delivery", "analise-de-vendas-com-ia"]}
            ctaTitle="Organize os pedidos e acompanhe os horários de movimento">
            <BlogSection id="dias" title="Qual dia da semana vende mais?">
                <p>Na amostra de novembro de 2026, sábado liderou o número médio de pedidos por data, com <strong>685,5 pedidos</strong>, aproximadamente 96% acima de segunda-feira (350). Domingo veio em seguida, com média de 639 pedidos, e sexta-feira registrou 614,3.</p>
                <p>Embora domingo tenha tido o maior total mensal (3.195 pedidos), novembro contou com cinco domingos e quatro sábados. Para comparar os dias de forma mais justa, dividimos os pedidos pelo número de ocorrências de cada dia no mês.</p>
                <div className="overflow-x-auto rounded-2xl border border-gray-200 bg-white">
                    <table className="w-full text-left text-sm">
                        <caption className="px-4 py-3 text-left font-semibold text-gray-950">Pedidos concluídos por dia da semana — novembro de 2026</caption>
                        <thead className="border-y border-gray-200 bg-gray-50 text-gray-900"><tr><th scope="col" className="p-3">Dia</th><th scope="col" className="p-3">Datas</th><th scope="col" className="p-3">Pedidos</th><th scope="col" className="p-3">Média por data</th></tr></thead>
                        <tbody className="divide-y divide-gray-200">{weekdays.map(({day,dates,orders}) => <tr key={day}><th scope="row" className="p-3 font-medium">{day}</th><td className="p-3 tabular-nums">{dates}</td><td className="p-3 tabular-nums">{format(orders)}</td><td className="p-3 tabular-nums font-semibold">{format(orders/dates)}</td></tr>)}</tbody>
                    </table>
                </div>
                <p>Sexta, sábado e domingo somaram 8.394 pedidos, ou 54,4% dos pedidos do mês. O resultado ajuda a levantar hipóteses sobre estoque, escala e atendimento, mas não determina a melhor escala para todos os tipos de restaurante.</p>
            </BlogSection>
            <BlogSection id="horarios" title="Qual horário concentra mais pedidos?">
                <p>Entre 19h e 22h, foram registrados 6.920 pedidos, equivalentes a <strong>44,8% do total</strong>. O pico de uma hora ocorreu das 20h às 21h, com 2.511 pedidos, seguido de 19h às 20h, com 2.288, e 21h às 22h, com 2.121.</p>
                <div className="overflow-x-auto rounded-2xl border border-gray-200 bg-white">
                    <table className="w-full text-left text-sm">
                        <caption className="px-4 py-3 text-left font-semibold text-gray-950">Volume por faixa de horário (Brasília)</caption>
                        <thead className="border-y border-gray-200 bg-gray-50 text-gray-900"><tr><th scope="col" className="p-3">Faixa</th><th scope="col" className="p-3">Pedidos</th><th scope="col" className="p-3">Participação</th></tr></thead>
                        <tbody className="divide-y divide-gray-200">{hours.map(({period,orders}) => <tr key={period}><th scope="row" className="p-3 font-medium">{period}</th><td className="p-3 tabular-nums">{format(orders)}</td><td className="p-3 tabular-nums">{format(orders/15432*100)}%</td></tr>)}</tbody>
                    </table>
                </div>
                <p>As faixas têm durações diferentes e mostram participação no volume mensal, não intensidade média por hora. O horário usado é o da criação do pedido, não necessariamente o momento de entrega, retirada ou consumo, especialmente em pedidos agendados.</p>
                <BlogCallout title="Mais pedidos não significa mais lucro" variant="info">Não conhecemos o número de horas abertas, a capacidade, os custos nem as vendas fora do iMenu. O pico observado pode refletir horários de funcionamento e perfis de negócios, além da demanda.</BlogCallout>
            </BlogSection>
            <BlogSection id="planejamento" title="Como usar os horários de movimento no seu restaurante">
                <BlogSteps items={[
                    {title:"Planeje a preparação antes do pico",description:"Use o próprio histórico para ajustar mise en place, embalagens, disponibilidade de itens e escala antes dos horários de maior volume."},
                    {title:"Trate horários fracos como hipóteses",description:"Teste uma ação de divulgação ou oferta em um dia de menor movimento e compare com o mesmo dia da semana em períodos próximos."},
                    {title:"Acompanhe qualidade e margem",description:"Meça tempo de preparo, cancelamentos, volume e margem por pedido para avaliar se mudanças realmente melhoraram o resultado."},
                ]} />
                <p>Consulte o estudo sobre <Link href="/blog/ticket-medio-restaurantes-2026" className="font-semibold text-brand underline">ticket médio dos restaurantes</Link> para combinar valor e volume, e o guia de <Link href="/blog/promocoes-para-delivery" className="font-semibold text-brand underline">promoções para delivery</Link> para testar ações sem comprometer a margem.</p>
            </BlogSection>
            <BlogSection id="metodologia" title="Metodologia e como citar a pesquisa">
                <p>Fonte: base de pedidos do iMenu, consultada em 6 de dezembro de 2026. A amostra inclui 15.432 pedidos de 460 restaurantes, criados entre 1º e 30 de novembro de 2026 (horário de Brasília), com status concluído e total superior a zero. Foram excluídos cadastros, contas e pedidos identificáveis como testes pelos nomes e padrões de e-mail disponíveis. Testes não identificáveis podem permanecer.</p>
<p>Os dados abrangem os pedidos registrados na plataforma, sem seleção por segmento, região ou modalidade. Não incluem necessariamente todas as vendas dos estabelecimentos e não constituem uma amostra representativa de todos os restaurantes brasileiros.</p>
                <p>O dia e a hora foram extraídos da data de criação dos pedidos no horário de Brasília. A média por dia da semana é o total de pedidos dividido pelo número de datas daquele dia no mês, incluindo datas sem pedidos. Feriados e diferenças de horário de funcionamento não foram isolados; os resultados descrevem novembro, não uma previsão causal de demanda. As faixas horárias têm limite inicial inclusivo e final exclusivo.</p>
                <p><strong>Referência sugerida:</strong> Equipe iMenu. Quais são os melhores dias e horários de vendas dos restaurantes? Pesquisa iMenu, novembro de 2026. Publicada em 6 de dezembro de 2026.</p>
            </BlogSection>
        </BlogArticle>
    );
}
