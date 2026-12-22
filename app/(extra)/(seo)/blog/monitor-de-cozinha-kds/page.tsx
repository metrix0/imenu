import Link from "next/link";
import { faDesktop } from "@fortawesome/free-solid-svg-icons";
import BlogArticle, { BlogCallout, BlogSection, BlogSteps } from "@/components/common/blog/BlogArticle";
import { createBlogArticleMetadata, getBlogArticle } from "@/lib/seo/blogArticles";

const article = getBlogArticle("monitor-de-cozinha-kds")!;
export const metadata = createBlogArticleMetadata(article);

export default function MonitorDeCozinhaPage() {
    return (
        <BlogArticle
            article={article}
            icon={faDesktop}
            takeaways={[
                "Abra Pedidos Ativos no computador da cozinha e ajuste o zoom para a distância de leitura.",
                "Confira os detalhes de cada pedido antes de começar o preparo.",
                "Combine quem atualiza o status na cozinha e na expedição.",
            ]}
            sections={[
                { id: "montagem", label: "Como montar a tela" },
                { id: "preparo", label: "Da chapa à expedição" },
                { id: "perguntas-frequentes", label: "Perguntas frequentes" },
            ]}
            faq={[
                {
                    question: "Preciso pagar pelo monitor de cozinha do iMenu?",
                    answer: "Você pode usar Pedidos Ativos como monitor de cozinha no plano grátis. Basta abrir o painel no navegador do computador.",
                },
                {
                    question: "Dá para separar os pedidos da chapa e do bar?",
                    answer: "A tela mostra o pedido inteiro. Os filtros separam pedidos por status. Para dividir o trabalho, combine quem prepara cada grupo de itens e quem confere o pedido completo.",
                },
                {
                    question: "Preciso de uma impressora?",
                    answer: "A equipe pode acompanhar os pedidos pela tela. Se a expedição usa uma comanda de papel para conferir as embalagens, mantenha a impressora nessa etapa.",
                },
            ]}
            relatedSlugs={["como-imprimir-pedidos-delivery-pelo-celular", "como-vender-delivery-pelo-whatsapp", "aplicativo-para-garcom"]}
            ctaTitle="Organize os pedidos da cozinha com o iMenu"
        >
            <BlogSection id="montagem" title="Como montar a tela da cozinha">
                <p>
                    Um monitor de cozinha, também chamado de KDS, mostra à equipe o que precisa sair.
                    No iMenu, a tela de <strong>Pedidos Ativos</strong> recebe os pedidos em tempo real.
                    Posicione o monitor onde a equipe consiga ler o número do pedido sem sair da bancada
                    e deixe um mouse ao alcance de quem confere as comandas.
                </p>
                <BlogSteps items={[
                    {
                        title: "Abra o painel no navegador",
                        description: <>Entre em <Link href="/painel" className="font-semibold text-brand underline">Pedidos Ativos</Link> e ajuste o zoom até conseguir ler os itens do seu posto de trabalho.</>,
                    },
                    {
                        title: "Escolha o que fica à vista",
                        description: "Se o balcão aceita os pedidos, filtre por Preparando. Se a cozinha também recebe pedidos novos, mantenha Pendente visível para que nenhum fique esperando pelo aceite.",
                    },
                    {
                        title: "Confira o pedido completo",
                        description: "Clique no ícone de olho para abrir Ver detalhes do pedido. Confira quantidades, adicionais e observações antes de separar os ingredientes.",
                    },
                ]} />
            </BlogSection>
            <BlogSection id="preparo" title="Da chapa à expedição">
                <p>
                    Imagine que o pedido 42 tem dois hambúrgueres, batata, suco e sobremesa.
                    Um dos hambúrgueres vai sem cebola. Quem está na chapa abre os detalhes,
                    confere qual lanche leva a alteração e identifica a embalagem com o número 42.
                    Quem monta a sacola confere a bebida e a sobremesa pelo mesmo número.
                </p>
                <BlogCallout title="Confira os itens que ficaram fora do cartão" variant="tip">
                    O cartão mostra um resumo. Se aparecer “e mais 2 itens”, abra os detalhes.
                    Mesmo quando todos os produtos aparecem no cartão, confira as observações.
                </BlogCallout>
                <p>
                    Para retirada, marque <strong>Pronto</strong> quando o pedido inteiro estiver
                    disponível no balcão. Para entrega, deixe a expedição marcar <strong>Enviado</strong>
                    {" "}quando o entregador sair. Assim, a equipe consegue distinguir o que ainda
                    está na bancada do que já está a caminho.
                </p>
            </BlogSection>
        </BlogArticle>
    );
}
