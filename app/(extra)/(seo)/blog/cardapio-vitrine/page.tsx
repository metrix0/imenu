import Link from "next/link";
import { faEye } from "@fortawesome/free-solid-svg-icons";

import BlogArticle, {
    BlogCallout,
    BlogChecklist,
    BlogSection,
    BlogSteps,
    BlogSubheading,
} from "@/components/common/blog/BlogArticle";
import { createBlogArticleMetadata, getBlogArticle } from "@/lib/seo/blogArticles";

const article = getBlogArticle("cardapio-vitrine")!;
export const metadata = createBlogArticleMetadata(article);

const sections = [
    { id: "o-que-e", label: "O que é o Cardápio Vitrine" },
    { id: "quando-usar", label: "Quando vale a pena usar" },
    { id: "links-diferentes", label: "Vitrine, delivery e mesas" },
    { id: "como-ativar", label: "Como ativar no iMenu" },
    { id: "como-compartilhar", label: "Como compartilhar o link" },
    { id: "mesmo-cardapio", label: "Atualização sem retrabalho" },
    { id: "perguntas-frequentes", label: "Perguntas frequentes" },
];

const faq = [
    {
        question: "O cliente consegue fazer um pedido pelo Cardápio Vitrine?",
        answer: "Não. A Vitrine permite consultar produtos, fotos, descrições, preços e complementos, mas não oferece carrinho nem finalização de pedidos. Para receber pedidos online, compartilhe o link do delivery ou o acesso de uma mesa configurada para pedidos.",
    },
    {
        question: "Preciso pagar para criar um Cardápio Vitrine?",
        answer: "Não. O Modo Vitrine é gratuito para todos os restaurantes, sem necessidade de assinatura.",
    },
    {
        question: "Ativar a Vitrine desativa meu delivery ou os pedidos das mesas?",
        answer: "Não. A Vitrine tem um endereço próprio e não muda o funcionamento dos outros cardápios. O delivery e as mesas continuam seguindo suas configurações e requisitos de acesso.",
    },
    {
        question: "O cliente precisa entrar em uma conta para consultar?",
        answer: "Não. Qualquer pessoa com o link pode abrir o Cardápio Vitrine, enquanto o restaurante mantiver o modo ativado.",
    },
    {
        question: "Posso cadastrar produtos ou preços exclusivos para a Vitrine?",
        answer: "A Vitrine usa o mesmo catálogo do restaurante. O que é separado é o link e a experiência de consulta. Ela não cria outra lista de produtos ou uma tabela de preços independente.",
    },
    {
        question: "O que acontece se eu desativar o Modo Vitrine?",
        answer: "O endereço da Vitrine deixa de disponibilizar o cardápio. Desativar a Vitrine não desativa o cardápio de delivery.",
    },
];

export default function CardapioVitrinePage() {
    return (
        <BlogArticle
            article={article}
            icon={faEye}
            takeaways={[
                "Um link de consulta sem carrinho",
                "Um QR Code para imprimir e colocar no balcão",
                "Frases prontas para explicar onde pedir",
            ]}
            sections={sections}
            faq={faq}
            relatedSlugs={["cardapio-digital-qr-code-restaurante", "aplicativo-para-garcom", "como-montar-cardapio-delivery"]}
            signup={{ label: "Criar minha vitrine grátis", shortcut: { id: "como-ativar", label: "Ver como ativar" } }}
            ctaTitle="Mostre seu cardápio no balcão e nas mesas"
        >
            <BlogSection id="o-que-e" title="O que é um cardápio digital só para consulta?">
                <p>
                    O <strong>Cardápio Vitrine</strong> mostra produtos, fotos, preços e complementos
                    sem abrir um carrinho. Em uma cafeteria, por exemplo, a pessoa pode comparar
                    os tamanhos de café no celular e pedir no balcão.
                </p>
                <p>
                    Se quiser que o cliente envie o pedido do celular para o painel do restaurante,
                    use o <Link href="/blog/cardapio-digital-qr-code-restaurante" className="font-semibold text-brand underline">QR Code para pedidos na mesa</Link>.
                    Se a equipe anota o pedido, ela pode usar o <Link href="/blog/aplicativo-para-garcom" className="font-semibold text-brand underline">Painel Garçom</Link>.
                </p>
                <BlogCallout title="Um endereço próprio, com os produtos que você já cadastrou" variant="tip">
                    A Vitrine fica em <strong>/vitrine/nome-do-seu-restaurante</strong>.
                    O link de delivery continua funcionando no endereço habitual.
                    Você escolhe qual compartilhar em cada situação.
                </BlogCallout>
                <p>
                    Qualquer pessoa pode abrir o link, sem entrar em uma conta.
                    Basta manter a Vitrine ativada.
                </p>
            </BlogSection>

            <BlogSection id="quando-usar" title="Quando um cardápio só para consulta faz sentido">
                <p>
                    A escolha começa pelo seu atendimento: quem deve receber o pedido
                    depois que o cliente decide? Se a resposta é sua equipe, a Vitrine
                    pode ser o caminho mais adequado para apresentar o menu.
                </p>
                <BlogSteps items={[
                    {
                        title: "Atendimento no salão",
                        description: "O cliente consulta o cardápio enquanto espera. O garçom recebe o pedido, esclarece dúvidas e pode sugerir uma combinação de acordo com a preferência da pessoa.",
                    },
                    {
                        title: "Escolha antes de chegar ao balcão",
                        description: "Em uma açaíteria, lanchonete ou cafeteria, o link permite conhecer tamanhos, sabores e complementos. A escolha é apresentada à equipe no momento do atendimento.",
                    },
                    {
                        title: "Apresentação dos produtos",
                        description: "Envie a Vitrine a quem quer conhecer o que o restaurante oferece antes de visitar ou conversar com você. O link serve como catálogo, sem iniciar um pedido online.",
                    },
                ]} />
                <BlogSubheading>Quando o objetivo é vender online, use o link de pedidos</BlogSubheading>
                <p>
                    Para uma divulgação de delivery em que você quer que o cliente
                    escolha, monte o carrinho e finalize, compartilhe o cardápio de
                    delivery. Se o objetivo é o próprio cliente enviar um pedido da
                    mesa, use o acesso daquela mesa. A Vitrine atende ao momento de
                    consulta; a escolha do link deve acompanhar o próximo passo esperado.
                </p>
            </BlogSection>

            <BlogSection id="links-diferentes" title="Vitrine, delivery e mesas: qual link compartilhar?">
                <p>
                    Os três acessos podem coexistir no mesmo restaurante. Ativar a
                    Vitrine não transforma seu delivery em catálogo e não desliga os
                    pedidos das mesas.
                </p>
                <div className="overflow-x-auto rounded-2xl border border-gray-200">
                    <table className="w-full min-w-[560px] text-left text-sm leading-6">
                        <caption className="sr-only">Diferenças entre os acessos ao cardápio do iMenu</caption>
                        <thead className="bg-gray-50 text-gray-900">
                            <tr>
                                <th scope="col" className="p-4 font-semibold">Acesso</th>
                                <th scope="col" className="p-4 font-semibold">O que o cliente faz</th>
                                <th scope="col" className="p-4 font-semibold">Quando compartilhar</th>
                            </tr>
                        </thead>
                        <tbody className="divide-y divide-gray-200 bg-white">
                            {[
                                ["Vitrine", "Consulta produtos e preços, sem fazer pedidos.", "Quando o pedido será recebido pela sua equipe."],
                                ["Delivery", "Monta o carrinho e finaliza o pedido conforme as opções da loja.", "Quando você quer receber pedidos pelo cardápio."],
                                ["Mesa", "Envia um pedido vinculado à mesa configurada.", "Quando você oferece pedidos pelo celular no salão."],
                            ].map(([access, experience, use]) => (
                                <tr key={access}>
                                    <th scope="row" className="p-4 font-semibold text-gray-900">{access}</th>
                                    <td className="p-4">{experience}</td>
                                    <td className="p-4">{use}</td>
                                </tr>
                            ))}
                        </tbody>
                    </table>
                </div>
                <p>
                    A Vitrine pode fazer parte do atendimento presencial mesmo que
                    o restaurante também receba pedidos de delivery. Você não precisa
                    escolher um único formato para toda a operação.
                </p>
            </BlogSection>

            <BlogSection id="como-ativar" title="Como ativar o Modo Vitrine no iMenu">
                <p>
                    O <strong>Modo Vitrine é gratuito</strong> para todos os restaurantes.
                    Não é necessário contratar uma assinatura.
                </p>
                <BlogSteps items={[
                    {
                        title: "Abra as configurações do cardápio",
                        description: <>No painel, entre em <Link href="/painel/cardapio#configuracoes" className="font-semibold text-brand underline">Cardápio → Configurações</Link> e localize Modo Vitrine.</>,
                    },
                    {
                        title: "Ative a Vitrine e confira um produto",
                        description: "Toque em Abrir cardápio. Confira a foto, o preço e os complementos. Se aparecer um carrinho, verifique se você abriu o link do delivery por engano.",
                    },
                    {
                        title: "Compartilhe o link ou baixe o QR Code",
                        description: "Use Copiar link para enviar o cardápio pelo WhatsApp. Para imprimir, abra QR Code e escolha Baixar Imagem. Teste a leitura com outro celular.",
                    },
                ]} />
                <BlogCallout title="Antes de imprimir">
                    Confira se o endereço contém <strong>/vitrine/</strong>. Ao atualizar o preço de um produto,
                    você pode manter o mesmo QR Code enquanto o endereço do cardápio continuar igual.
                </BlogCallout>
            </BlogSection>

            <BlogSection id="como-compartilhar" title="Compartilhe com uma orientação que combine com o link">
                <p>
                    Em vez de anunciar “faça seu pedido aqui”, apresente a Vitrine como
                    um convite para conhecer o cardápio. Uma frase curta deixa claro
                    como o cliente deve seguir depois de escolher.
                </p>
                <BlogChecklist items={[
                    <span key="mesa"><strong>Na mesa:</strong> “Confira nosso cardápio no celular. Para pedir, chame nossa equipe.”</span>,
                    <span key="balcao"><strong>No balcão:</strong> “Veja os produtos e os preços. Faça seu pedido no balcão.”</span>,
                    <span key="whatsapp"><strong>No WhatsApp:</strong> “Aqui está nosso cardápio para você conhecer as opções antes de vir.”</span>,
                    <span key="redes"><strong>Nas redes sociais:</strong> “Conheça nosso cardápio e escolha o que provar na sua próxima visita.”</span>,
                ]} />
                <BlogSubheading>Como personalizar o QR Code da Vitrine</BlogSubheading>
                <p>
                    Copie o endereço da Vitrine e cole no{" "}
                    <Link href="/ferramentas/gerador-qr-code-cardapio" className="font-semibold text-brand underline">
                        gerador de QR Code para cardápio
                    </Link>. Você pode baixar o código para usar em um material de mesa
                    ou balcão. O que define a experiência é o endereço: um QR Code com
                    o link da Vitrine abre a consulta; um acesso de mesa configurado
                    para pedidos abre aquele fluxo.
                </p>
            </BlogSection>

            <BlogSection id="mesmo-cardapio" title="Um catálogo para atualizar, mais de uma forma de apresentar">
                <p>
                    Uma foto melhor, uma descrição mais clara ou um preço atualizado
                    devem chegar a quem consulta seu cardápio. A Vitrine usa os mesmos
                    produtos cadastrados no restaurante, então você não precisa manter
                    uma cópia do menu nem repetir as alterações em outro cadastro.
                </p>
                <BlogCallout title="Separado no acesso, compartilhado no conteúdo">
                    A Vitrine tem um link próprio e uma experiência sem pedidos.
                    Ela não cria produtos exclusivos nem preços diferentes dos demais
                    cardápios. As atualizações do catálogo também aparecem na Vitrine.
                </BlogCallout>
                <p>
                    Quando quiser retirar essa versão do ar, desative o Modo Vitrine
                    em Cardápio → Configurações. O endereço deixa de disponibilizar a consulta,
                    e seu cardápio de delivery continua seguindo as configurações
                    habituais.
                </p>
                <p>
                    Comece pelo lugar em que seu atendimento mais precisa de uma
                    consulta simples: uma mesa, o balcão ou uma conversa antes da visita.
                    Ative o modo, copie o link e apresente o cardápio com uma orientação
                    clara sobre como pedir à sua equipe.
                </p>
            </BlogSection>
        </BlogArticle>
    );
}
