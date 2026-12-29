import Link from "next/link";
import { faLink } from "@fortawesome/free-solid-svg-icons";

import BlogArticle, {
    BlogCallout,
    BlogChecklist,
    BlogSection,
    BlogSteps,
    BlogSubheading,
} from "@/components/common/blog/BlogArticle";
import { createBlogArticleMetadata, getBlogArticle } from "@/lib/seo/blogArticles";

const article = getBlogArticle("integracao-ifood-imenu")!;
export const metadata = createBlogArticleMetadata(article);

const sections = [
    { id: "o-que-e", label: "Como funciona" },
    { id: "requisitos", label: "Requisitos" },
    { id: "configuracao", label: "Disponibilidade e teste" },
    { id: "pedidos", label: "Pedidos e impressão" },
    { id: "limites", label: "Limites da integração" },
    { id: "conferencia", label: "Checklist operacional" },
    { id: "perguntas-frequentes", label: "Perguntas frequentes" },
];

const faq = [
    {
        question: "Onde vejo se a integração com o iFood já está disponível?",
        answer: "Abra Integrações e procure iFood em Delivery e Parceiros. Se o cartão mostrar uma previsão de disponibilidade, a conexão ainda não está liberada por ali. Continue acompanhando os pedidos no iFood.",
    },
    {
        question: "O iMenu recebe pedidos do iFood automaticamente?",
        answer: "Sim, quando a integração está operacional e autorizada. É necessário homologar a aplicação, autorizar a loja e configurar o recebimento de eventos do iFood. Uma previsão de disponibilidade no painel ainda não confirma a conexão.",
    },
    {
        question: "O iMenu imprime pedidos recebidos pelo iFood?",
        answer: "Os pedidos importados entram no fluxo de impressão do iMenu. Para a impressão automática ocorrer, o iMenu Impressora precisa estar configurado e com essa opção habilitada.",
    },
    {
        question: "Posso aceitar e atualizar pedidos do iFood pelo iMenu?",
        answer: "Sim, para as etapas contempladas e com as permissões autorizadas. O iMenu aguarda os eventos de confirmação do iFood para sincronizar os status.",
    },
    {
        question: "A integração envia os produtos e preços do meu cardápio ao iFood?",
        answer: "Não. A integração recebe pedidos e sincroniza etapas operacionais. Ela não publica produtos, preços ou estoque no iFood nem realiza cancelamentos ou reembolsos por lá.",
    },
    {
        question: "Preciso de uma aplicação homologada no iFood?",
        answer: "Sim. O ID da loja isolado não basta: a aplicação precisa estar homologada, ter credenciais autorizadas e possuir permissão de acesso aos pedidos e eventos da loja.",
    },
];

export default function IntegracaoIfoodImenuPage() {
    return (
        <BlogArticle
            article={article}
            icon={faLink}
            takeaways={[
                "O caminho para conferir a disponibilidade",
                "Um teste para validar o primeiro pedido importado",
                "Uma lista do que continua sob controle do iFood",
            ]}
            sections={sections}
            faq={faq}
            relatedSlugs={[
                "ifood-vale-a-pena-restaurante",
                "como-montar-cardapio-delivery",
                "como-fazer-fechamento-de-caixa-restaurante",
            ]}
            signup={{ label: "Criar conta grátis", shortcut: { id: "configuracao", label: "Conferir disponibilidade" } }}
            ctaTitle="Organize seus pedidos diretos no iMenu"
        >
            <BlogSection id="o-que-e" title="O que é a integração iFood com iMenu?">
                <p>
                    O restaurante que vende por canais diferentes precisa
                    acompanhar cada novo pedido sem perder informações de preparo.
                    A <strong>integração iFood com iMenu</strong> traz pedidos
                    recebidos no iFood para os painéis de pedidos do iMenu, com
                    itens, quantidades, observações, valores e identificação da origem.
                </p>
                <p>
                    Quando a conexão está operacional, a equipe pode aceitar
                    pedidos e avançar as etapas de preparo pelo iMenu.
                    Os pedidos também entram no fluxo de impressão do sistema.
                    Isso ajuda a concentrar a operação, mas <strong>não substitui
                    a gestão comercial, o pagamento nem a logística do iFood</strong>.
                </p>
                <BlogCallout title="Conectar exige autorização do iFood" variant="info">
                    O recebimento dos pedidos depende de uma aplicação homologada,
                    da autorização da loja e da configuração dos eventos.
                    Não basta informar o ID da loja para a conexão funcionar.
                </BlogCallout>
            </BlogSection>

            <BlogSection id="requisitos" title="Requisitos para conectar o iFood ao iMenu">
                <p>
                    Antes de ativar a integração, confirme se as permissões já
                    foram liberadas pelo parceiro. Isso evita configurar um
                    painel que ainda não pode receber novos pedidos.
                </p>
                <BlogChecklist items={[
                    <span key="app"><strong>Aplicação homologada:</strong> a integração utiliza uma aplicação aprovada no Portal de Parceiros do iFood.</span>,
                    <span key="acesso"><strong>Loja autorizada:</strong> o restaurante precisa ter acesso concedido à aplicação, inclusive para os pedidos e eventos necessários.</span>,
                    <span key="eventos"><strong>Webhook aprovado:</strong> os eventos de novos pedidos e mudanças de estado precisam chegar à integração do iMenu.</span>,
                    <span key="impressao"><strong>Impressora opcional:</strong> para imprimir automaticamente, configure o iMenu Impressora e ative a função correspondente.</span>,
                ]} />
                <p>
                    Se não souber se sua loja já está autorizada, confirme com o suporte do iMenu.
                </p>
            </BlogSection>

            <BlogSection id="configuracao" title="Como verificar a disponibilidade e testar a integração com o iFood">
                <p>
                    No painel, abra <Link href="/painel/integracoes" className="font-semibold text-brand underline">Integrações</Link>{" "}
                    e procure <strong>iFood</strong> em Delivery e Parceiros. Se aparecer uma previsão
                    de disponibilidade, a conexão ainda não está liberada por esse cartão.
                    Continue recebendo os pedidos pelo iFood.
                </p>
                <BlogSteps items={[
                    {
                        title: "Confira a autorização da loja",
                        description: "Quando a conexão estiver disponível, siga as orientações do painel. Se tiver mais de uma unidade, confira qual loja está autorizada.",
                    },
                    {
                        title: "Compare o primeiro pedido nos dois sistemas",
                        description: "Confira origem, itens, quantidades, adicionais e observações. Oriente a equipe a preparar o pedido uma única vez, mesmo que ele apareça nas duas telas.",
                    },
                    {
                        title: "Confira a comanda antes de automatizar",
                        description: "Compare a impressão com o pedido recebido. Se a outra plataforma também imprime, verifique se a cozinha recebeu duas vias da mesma venda.",
                    },
                ]} />
                <BlogCallout title="O pedido aparece só no iFood?" variant="tip">
                    Acompanhe o pedido pelo canal de origem. Anote o número, o horário e a unidade para
                    o suporte verificar a conexão. Evite lançar o pedido de novo enquanto aguarda a confirmação.
                </BlogCallout>
            </BlogSection>

            <BlogSection id="pedidos" title="Recebimento, atualização e impressão de pedidos do iFood">
                <p>
                    Quando um novo pedido é recebido, o iMenu preserva os
                    detalhes importados e a identificação de que a origem
                    é o iFood. Isso evita confundi-lo com uma venda criada
                    pelo link próprio do restaurante.
                </p>
                <BlogSubheading>Aceite e preparo no painel</BlogSubheading>
                <p>
                    Conforme as permissões e a modalidade do pedido, a equipe
                    pode aceitar e atualizar etapas como início do preparo
                    e pronto para retirada. Os status só avançam após os
                    eventos correspondentes do iFood: enviar a solicitação
                    não é o mesmo que receber sua confirmação.
                    As etapas de entrega seguem as condições do parceiro.
                </p>
                <BlogSubheading>Como funciona a impressão automática</BlogSubheading>
                <p>
                    Os pedidos importados entram no fluxo de impressão
                    do iMenu. Para imprimir a comanda automaticamente,
                    mantenha o{" "}
                    <Link href="/painel/impressora" className="font-semibold text-brand underline">
                        iMenu Impressora
                    </Link>{" "}configurado e aberto no computador responsável,
                    com a impressão automática ativada. Conectar o iFood não
                    instala nem configura a impressora sozinho.
                </p>
            </BlogSection>

            <BlogSection id="limites" title="O que a integração iFood não sincroniza">
                <p>
                    A integração atual é voltada a <strong>pedidos e estados
                    operacionais</strong>. Algumas funções continuam sendo
                    administradas diretamente no iFood.
                </p>
                <BlogChecklist items={[
                    <span key="catalogo"><strong>Produtos e preços:</strong> alterações no cardápio do iMenu não são publicadas automaticamente no iFood.</span>,
                    <span key="estoque"><strong>Estoque:</strong> a integração não sincroniza quantidades de estoque entre os dois sistemas.</span>,
                    <span key="cancelamento"><strong>Cancelamento e reembolso:</strong> devem seguir o fluxo do iFood; o iMenu não envia esses comandos por essa integração.</span>,
                    <span key="logistica"><strong>Entregas:</strong> receber um pedido não significa solicitar um entregador nem transferir a logística para o iMenu.</span>,
                    <span key="whatsapp"><strong>WhatsApp:</strong> notificações automáticas de status do iMenu não são disparadas para os pedidos importados do iFood.</span>,
                ]} />
                <p>
                    Mantenha separadas as formas de pagamento e os repasses
                    de cada canal. Um pedido do iFood não deve ser
                    contabilizado como pagamento Pix Online processado
                    diretamente pelo iMenu.
                </p>
            </BlogSection>

            <BlogSection id="conferencia" title="Checklist antes de usar a integração no horário de pico">
                <p>
                    Antes de depender da integração durante o movimento,
                    verifique se a loja, o painel e a impressora estão
                    preparados para operar juntos.
                </p>
                <BlogSteps items={[
                    { title: "Confirme as permissões", description: "Verifique a homologação da aplicação, o acesso à loja e a configuração do webhook com o responsável pela integração." },
                    { title: "Confira a chegada de um pedido", description: "Valide a origem iFood, os itens, as observações e os valores apresentados no painel." },
                    { title: "Teste os estados", description: "Confirme a aceitação e o início do preparo, observando os eventos retornados pelo iFood." },
                    { title: "Confira a impressora", description: "Se usa impressão automática, valide o funcionamento da fila e a saída da comanda." },
                    { title: "Mantenha um plano alternativo", description: "Se a conexão não funcionar, acompanhe os pedidos diretamente no iFood enquanto a integração é verificada." },
                ]} />
                <p>
                    Se você também recebe pedidos por link próprio,
                    veja{" "}
                    <Link href="/blog/ifood-vale-a-pena-restaurante#canal-proprio" className="font-semibold text-brand underline">
                        como combinar seu canal próprio e o iFood
                    </Link>.
                    Os dois canais podem coexistir, mantendo claras as
                    responsabilidades de pagamento e entrega de cada um.
                </p>
            </BlogSection>
        </BlogArticle>
    );
}
