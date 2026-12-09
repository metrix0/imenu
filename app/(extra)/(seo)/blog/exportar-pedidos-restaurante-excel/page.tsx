import Link from "next/link";
import { faFileExcel } from "@fortawesome/free-solid-svg-icons";

import BlogArticle, { BlogCallout, BlogSection, BlogSteps } from "@/components/common/blog/BlogArticle";
import { createBlogArticleMetadata, getBlogArticle } from "@/lib/seo/blogArticles";

const article = getBlogArticle("exportar-pedidos-restaurante-excel")!;
export const metadata = createBlogArticleMetadata(article);

const sections = [
    { id: "baixar-excel", label: "Como baixar a planilha no iMenu" },
    { id: "escolher-dados", label: "Quais dados incluir na exportação" },
    { id: "conferir-vendas", label: "Como conferir as vendas no Excel" },
    { id: "perguntas-frequentes", label: "Perguntas frequentes" },
];

const faq = [
    {
        question: "Como exportar os pedidos do meu restaurante em Excel?",
        answer: "Com o iMenu Plus ativo, abra Analytics, clique em Baixar planilha, escolha o período e a situação dos pedidos e confirme em Baixar Excel.",
    },
    {
        question: "A planilha inclui os itens de cada pedido?",
        answer: "Sim, quando a opção Itens dos pedidos estiver marcada. Você recebe um resumo na aba Pedidos e o detalhamento em uma aba Itens.",
    },
    {
        question: "Posso baixar a planilha sem nome e telefone do cliente?",
        answer: "Sim. Deixe Nome e telefone dos clientes desmarcado. Você ainda pode conferir data, situação, pagamento e total dos pedidos.",
    },
];

export default function ExportarPedidosRestauranteExcelPage() {
    return (
        <BlogArticle
            article={article}
            icon={faFileExcel}
            takeaways={[
                "Como baixar os pedidos em Excel (.xlsx) no iMenu",
                "Como filtrar por período e situação e escolher as colunas opcionais",
                "Como agrupar os pedidos por meio de pagamento e conferir os totais",
            ]}
            sections={sections}
            faq={faq}
            relatedSlugs={["como-fazer-fechamento-de-caixa-restaurante", "ticket-medio-restaurantes-2026", "melhores-dias-horarios-vendas-restaurantes"]}
            ctaTitle="Organize os pedidos do seu restaurante com o iMenu"
        >
            <BlogSection id="baixar-excel" title="Como exportar os pedidos do restaurante para o Excel">
                <p>
                    No iMenu Plus, use <strong>Analytics → Baixar planilha</strong> para gerar um arquivo Excel (.xlsx)
                    com os pedidos da sua loja. Escolha as datas e a situação dos pedidos conforme o objetivo da conferência.
                </p>
                <BlogSteps items={[
                    { title: "Abra Analytics no painel", description: "Clique em Baixar planilha ao lado dos controles da página." },
                    { title: "Escolha período e situação", description: "Defina as datas e a situação dos pedidos que quer analisar." },
                    { title: "Selecione os dados opcionais", description: "Marque Itens dos pedidos para detalhar o que foi vendido. Inclua nome e telefone só quando precisar desses dados." },
                    { title: "Baixe o arquivo", description: "Clique em Baixar Excel e abra o arquivo .xlsx." },
                ]} />
            </BlogSection>
            <BlogSection id="escolher-dados" title="O que vem na planilha de pedidos">
                <p>
                    A aba <strong>Pedidos</strong> reúne número, data e hora, situação, modalidade, pagamento,
                    taxa de entrega e total. Se incluir os itens, o arquivo traz um resumo dos produtos por pedido
                    e uma aba <strong>Itens</strong> com quantidades e valores. Use essa aba para contar unidades vendidas
                    e a aba Pedidos para somar o valor dos pedidos.
                </p>
                <BlogCallout title="Compartilhe apenas os dados necessários" variant="tip">
                    Em uma conferência de vendas por período ou de produtos mais vendidos, deixe nome e telefone
                    dos clientes desmarcados.
                </BlogCallout>
            </BlogSection>
            <BlogSection id="conferir-vendas" title="Como conferir as vendas por meio de pagamento">
                <p>
                    No Excel, crie uma tabela dinâmica com a coluna <strong>Pagamento</strong> nas linhas e a soma
                    da coluna <strong>Total (R$)</strong> nos valores. Antes de somar, confira se a situação dos pedidos
                    corresponde ao que você deseja medir.
                </p>
                <p>
                    Em um exemplo fictício, três pedidos concluídos de R$ 45 em Pix, R$ 60 no cartão e R$ 30 em
                    dinheiro somam R$ 135 em pedidos. Confira o Pix no extrato, o cartão no relatório da maquininha
                    e o dinheiro no caixa. Para conciliar o saldo recebido, compare também as datas de liquidação
                    e os descontos de taxas quando aplicáveis.
                </p>
                <p>
                    Para conferir troco, entradas, retiradas e saldo do dia, siga o
                    {" "}<Link href="/blog/como-fazer-fechamento-de-caixa-restaurante">guia de fechamento de caixa para restaurantes</Link>.
                </p>
            </BlogSection>
        </BlogArticle>
    );
}
