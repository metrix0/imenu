import Link from "next/link";
import { faListOl } from "@fortawesome/free-solid-svg-icons";

import BlogArticle, { BlogCallout, BlogSection, BlogSteps } from "@/components/common/blog/BlogArticle";
import { IA_PLUS_MENU_ORDERING } from "@/lib/addons/products";
import { createBlogArticleMetadata, getBlogArticle } from "@/lib/seo/blogArticles";

const article = getBlogArticle("como-organizar-cardapio-digital-com-ia")!;
export const metadata = createBlogArticleMetadata(article);

const sections = [
    { id: "como-funciona", label: "Como funciona a organização automática" },
    { id: "ativar", label: "Como ativar a otimização" },
    { id: "categorias-fixas", label: "Como fixar categorias" },
    { id: "resultados", label: "Como acompanhar o resultado" },
    { id: "ordem-manual", label: "Como voltar à ordem manual" },
    { id: "perguntas-frequentes", label: "Perguntas frequentes" },
];

const faq = [
    { question: "Preciso do iMenu Plus para organizar o cardápio com IA?", answer: "Sim. A otimização automática é exclusiva do iMenu Plus. A organização manual de categorias e produtos continua gratuita." },
    { question: "Posso deixar uma categoria sempre na mesma posição?", answer: "Sim. Em Cardápio → Configurações, abra a otimização automática e marque as categorias em Fixar categorias. Essas categorias preservam suas posições, mas a IA ainda pode reorganizar os produtos dentro delas." },
    { question: "Por que a ordem do cardápio pode mudar?", answer: "A otimização usa o histórico de vendas, o horário e, quando disponível, o histórico de compras do visitante no mesmo restaurante. O sistema também mantém parte das visitas com a ordem manual para comparar resultados." },
    { question: "A otimização garante aumento de faturamento?", answer: "Não. O sistema compara o faturamento por visitante entre a organização automática e a manual. Um aumento só é mostrado no painel quando há evidência suficiente de melhora. O resultado passado não garante vendas futuras." },
    { question: "Como voltar à organização manual?", answer: "Abra Cardápio → Configurações e desligue a otimização automática. A ordem manual cadastrada no painel volta a ser usada." },
];

export default function OrganizarCardapioComIaPage() {
    return (
        <BlogArticle article={article} icon={faListOl}
            takeaways={["Como a IA reorganiza categorias e produtos no cardápio delivery", "Onde ativar o recurso e como fixar categorias", "Como interpretar a comparação de faturamento por visitante"]}
            sections={sections} faq={faq}
            relatedSlugs={["como-montar-cardapio-delivery", "imenu-plus", "analise-de-vendas-com-ia"]}
            ctaTitle="Organize seu cardápio digital com o iMenu">
            <BlogSection id="como-funciona" title="Como funciona a organização automática do cardápio">
                <p>
                    Os pratos com maior procura no almoço nem sempre são os mesmos do jantar. Em vez de
                    rearranjar todos os produtos a cada turno, você pode usar a <strong>{IA_PLUS_MENU_ORDERING.title}</strong>,
                    um dos recursos do iMenu Plus.
                </p>
                <p>{IA_PLUS_MENU_ORDERING.description} A otimização atua na apresentação do cardápio de delivery e retirada,
                    sem mudar os preços, as descrições ou os horários de disponibilidade dos itens.</p>
                <p>O sistema usa pedidos concluídos recentes, dando mais peso às vendas em horários parecidos com o da visita.
                    Também pode priorizar produtos que aquele visitante já pediu no mesmo restaurante, quando há histórico disponível.
                    Com pouco histórico, os ajustes são mais conservadores.</p>
                <BlogCallout title="A ordem pode variar entre visitas" variant="info">
                    Parte dos visitantes vê a organização manual. O iMenu compara essa referência com as versões automáticas para avaliar qual apresentação funciona melhor.
                    Por isso, dois clientes podem ver categorias e produtos em ordens diferentes.
                </BlogCallout>
            </BlogSection>
            <BlogSection id="ativar" title="Como ativar a otimização automática no iMenu">
                <BlogSteps items={[
                    { title: "Abra o Cardápio", description: "No painel do restaurante, entre em Cardápio e abra a aba Configurações (ícone de engrenagem no celular)." },
                    { title: "Ative a otimização", description: `Localize ${IA_PLUS_MENU_ORDERING.title} e ligue o botão. É necessário ter iMenu Plus ativo.` },
                    { title: "Confira as categorias", description: "Abra os detalhes do recurso e marque as categorias que devem permanecer na posição atual. As mudanças são salvas automaticamente." },
                    { title: "Confira o link público", description: "Abra o cardápio de delivery no celular. Lembre-se de que a apresentação pode variar por visitante e horário, inclusive mantendo a ordem manual." },
                ]} />
                <p>Antes de ativar, vale organizar as categorias e os produtos de forma clara. Veja
                    o <Link href="/blog/como-montar-cardapio-delivery">guia de como montar um cardápio de delivery</Link>.</p>
            </BlogSection>
            <BlogSection id="categorias-fixas" title="Como manter categorias do cardápio em uma posição fixa">
                <p>Em <strong>Fixar categorias</strong>, marque apenas as categorias cuja posição você quer preservar.
                    Por exemplo, uma pizzaria pode manter a categoria de pizzas no início, mesmo se bebidas tiverem mais saída em determinado horário.</p>
                <p>As demais categorias podem trocar de posição conforme a otimização. Fixar uma categoria não fixa seus produtos:
                    a IA ainda pode ordenar os itens dentro dela. Se quiser mudar a posição manual de referência, reorganize a categoria na aba Cardápio.</p>
            </BlogSection>
            <BlogSection id="resultados" title="O que significa faturamento por visitante?">
                <p>O iMenu compara o valor de pedidos concluídos atribuído a cada visitante, incluindo quem não comprou e descontando o frete.
                    Isso ajuda a observar se a apresentação automática se sai melhor que a manual, considerando também visitas sem pedidos.</p>
                <p>Quando há evidência suficiente de um aumento positivo, a seção de otimização pode mostrar uma porcentagem em
                    <strong> faturamento por visitante</strong>. A ausência desse indicador não significa que a otimização esteja desativada nem que tenha dado prejuízo.</p>
                <p>Leia o percentual como um resultado observado, não uma promessa de venda, de lucro ou de crescimento futuro.</p>
            </BlogSection>
            <BlogSection id="ordem-manual" title="Como voltar à organização manual">
                <p>Se preferir controlar a sequência de todos os itens, volte a Cardápio → Configurações e desligue
                    a otimização automática. O cardápio passa a respeitar a ordem manual cadastrada, sem que você precise recriar suas categorias.</p>
                <p>Quer conhecer os outros recursos de IA? Consulte o <Link href="/blog/imenu-plus">guia do iMenu Plus</Link>.</p>
            </BlogSection>
        </BlogArticle>
    );
}
