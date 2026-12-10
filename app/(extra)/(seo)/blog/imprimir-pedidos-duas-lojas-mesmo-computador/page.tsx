import Link from "next/link";
import { faPrint } from "@fortawesome/free-solid-svg-icons";

import BlogArticle, { BlogCallout, BlogSection, BlogSteps } from "@/components/common/blog/BlogArticle";
import { createBlogArticleMetadata, getBlogArticle } from "@/lib/seo/blogArticles";

const article = getBlogArticle("imprimir-pedidos-duas-lojas-mesmo-computador")!;
export const metadata = createBlogArticleMetadata(article);

const sections = [
    { id: "duas-lojas", label: "Como funciona com duas lojas" },
    { id: "configurar", label: "Como configurar no Windows" },
    { id: "escolher-impressora", label: "Uma ou duas impressoras?" },
    { id: "perguntas-frequentes", label: "Perguntas frequentes" },
];

const faq = [
    {
        question: "É possível imprimir pedidos de duas lojas na mesma impressora?",
        answer: "Sim. No iMenu Impressora para Windows, adicione as duas contas e selecione a mesma impressora na configuração de cada uma. Você também pode selecionar uma impressora diferente para cada loja.",
    },
    {
        question: "Preciso deixar a loja selecionada para ela receber pedidos?",
        answer: "As lojas conectadas continuam recebendo pedidos enquanto o iMenu Impressora estiver aberto. Use o seletor de contas para ver os pedidos e ajustar as configurações de uma loja por vez.",
    },
    {
        question: "Como adicionar outra loja ao iMenu Impressora?",
        answer: "Clique no nome da loja no canto inferior esquerdo do aplicativo, selecione Adicionar conta e entre com a segunda conta. Use o mesmo menu para alternar entre as lojas.",
    },
];

export default function ImprimirPedidosDuasLojasPage() {
    return (
        <BlogArticle
            article={article}
            icon={faPrint}
            takeaways={[
                "Como manter duas lojas conectadas no mesmo computador",
                "Como usar a mesma impressora ou uma impressora por loja",
                "O que conferir na comanda antes do primeiro turno",
            ]}
            sections={sections}
            faq={faq}
            relatedSlugs={["como-imprimir-pedidos-delivery-pelo-celular", "integracao-ifood-imenu", "aplicativo-para-garcom"]}
            ctaTitle="Organize os pedidos das suas lojas com o iMenu"
        >
            <BlogSection id="duas-lojas" title="Como funciona a impressão de pedidos de duas lojas">
                <p>
                    Você pode imprimir pedidos de duas lojas no mesmo computador Windows com o iMenu Impressora.
                    As contas ficam conectadas ao aplicativo, e cada loja tem sua própria configuração de impressão.
                    Isso ajuda quando duas operações compartilham uma cozinha ou quando o mesmo caixa atende dois balcões.
                </p>
            </BlogSection>
            <BlogSection id="configurar" title="Como configurar duas lojas no iMenu Impressora para Windows">
                <BlogSteps items={[
                    { title: "Instale o iMenu Impressora", description: "No painel do iMenu, abra Impressora e use Baixar iMenu Impressora. Abra o aplicativo no Windows e entre com a primeira conta." },
                    { title: "Adicione a segunda loja", description: "Clique no nome da loja no canto inferior esquerdo, escolha Adicionar conta e entre com a outra conta." },
                    { title: "Escolha a impressora de cada conta", description: "Use o seletor de lojas para abrir as configurações de cada uma e selecione a impressora que deve receber suas comandas." },
                    { title: "Confira antes do turno", description: "Use Testar impressão em cada conta, confirme onde o papel saiu e verifique a identificação da loja na primeira comanda de cada operação." },
                ]} />
                <BlogCallout title="Para imprimir automaticamente" variant="tip">
                    Mantenha o aplicativo aberto, as contas conectadas e a opção Imprimir automaticamente ligada nas lojas que devem imprimir novos pedidos.
                </BlogCallout>
            </BlogSection>
            <BlogSection id="escolher-impressora" title="Quando usar a mesma impressora ou separar por loja">
                <p>
                    Se as duas lojas usam a mesma bancada de preparo, configure a mesma impressora para as duas
                    contas e combine com a equipe como conferir de qual loja veio cada pedido. Se as operações
                    tiverem balcões ou cozinhas diferentes, selecione uma impressora para cada conta e faça um teste
                    em cada ponto antes de abrir.
                </p>
                <p>
                    Se a equipe só tem um celular, veja{" "}
                    <Link href="/blog/como-imprimir-pedidos-delivery-pelo-celular">como imprimir comandas de delivery pelo celular</Link>.
                </p>
            </BlogSection>
        </BlogArticle>
    );
}
