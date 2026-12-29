import { IA_PLUS_PRICE_LABEL, IA_PLUS_WHATSAPP_ORDERING } from "@/lib/addons/products";
import Link from "next/link";
import { faRobot } from "@fortawesome/free-solid-svg-icons";
import { WhatsAppDemoSurface } from "@/components/landing/DemoSurface";

import BlogArticle, {
    BlogCallout,
    BlogChecklist,
    BlogSection,
    BlogSteps,
    BlogSubheading,
} from "@/components/common/blog/BlogArticle";
import {
    createBlogArticleMetadata,
    getBlogArticle,
} from "@/lib/seo/blogArticles";

const article = getBlogArticle("robo-whatsapp-para-restaurante")!;

export const metadata = createBlogArticleMetadata(article);

const sections = [
    { id: "testar-robo", label: "Testar o robô" },
    { id: "o-que-e", label: "Grátis ou com IA?" },
    { id: "o-que-automatizar", label: "O que automatizar" },
    { id: "fluxo", label: "Exemplo de pedido" },
    { id: "humano", label: "Bot + atendente" },
    { id: "ia-plus", label: "Robô com IA no iMenu Plus" },
    { id: "configurar", label: "Como configurar" },
    { id: "erros", label: "Erros comuns" },
    { id: "metricas", label: "O que medir" },
    { id: "perguntas-frequentes", label: "Perguntas frequentes" },
];

const faq = [
    {
        question: "O que um robô de WhatsApp para restaurante faz?",
        answer:
            "Ele automatiza dúvidas repetitivas e direciona o cliente para ações como abrir o cardápio, consultar pedido, verificar entrega, conferir pagamentos ou pedir atendimento humano.",
    },
    {
        question: "Chatbot de WhatsApp substitui o atendente?",
        answer:
            "Não precisa substituir. O melhor uso é automatizar perguntas previsíveis e transferir exceções, reclamações e casos específicos para uma pessoa.",
    },
    {
        question: "Quanto custa um chatbot de WhatsApp para restaurante?",
        answer:
            `O robô básico do iMenu é grátis. Ele envia o link do cardápio e informa status, entrega e formas de pagamento. Para receber pedidos completos na conversa, o Robô WhatsApp com IA faz parte do iMenu Plus, que custa ${IA_PLUS_PRICE_LABEL} por mês.`,
    },
    {
        question: "Como testar um robô de WhatsApp antes de conectar meu número?",
        answer:
            "Experimente a demonstração nesta página com um cardápio de exemplo. Para simular com o seu próprio cardápio, abra Robô WhatsApp no painel e clique em Testar meu robô. Na simulação do painel, você pode ligar ou desligar a IA. Os testes não enviam mensagens pelo WhatsApp nem criam pedidos reais.",
    },
    {
        question: "O robô de WhatsApp entende áudios e imagens?",
        answer: "Com o Robô WhatsApp com IA do iMenu Plus ativo, ele pode interpretar áudios e imagens compatíveis enviados pelos clientes e responder por texto. A leitura depende da mídia estar disponível. A confirmação de pagamento continua dependendo dos dados verificados no sistema.",
    },
    {
        question: "O robô pode informar onde está o pedido?",
        answer:
            "Sim, quando o sistema de pedidos e o WhatsApp estão integrados. No iMenu, o atendimento automático pode consultar um pedido recente vinculado ao mesmo número e responder o status atual.",
    },
];

export default function RoboWhatsappParaRestaurantePage() {
    return (
        <BlogArticle
            article={article}
            icon={faRobot}
            guideLabel="Robô para delivery"
            heroMedia={
                <section id="testar-robo" aria-labelledby="titulo-teste" className="min-w-0 scroll-mt-24 max-[370px]:-mx-3">
                    <h2 id="titulo-teste" className="mb-3 text-center text-lg font-bold text-gray-950">
                        Teste a IA sem cadastro
                    </h2>
                    <WhatsAppDemoSurface />
                </section>
            }
            sections={sections}
            faq={faq}
            relatedSlugs={[
                "como-vender-delivery-pelo-whatsapp",
                "automacao-marketing-whatsapp-restaurantes",
                "pedido-whatsapp-celular-confirmacao",
            ]}
            signup={{ label: "Criar meu cardápio grátis", shortcut: { id: "fluxo", label: "Ver pedido de exemplo" } }}
            ctaTitle="Comece com o cardápio e o robô grátis"
        >
            <BlogSection id="o-que-e" title="Qual é a diferença entre o robô grátis e o chatbot com IA?">
                <p>
                    Imagine que um cliente escreve <strong>“Quero uma pizza grande de calabresa para retirar”</strong>.
                    O que muda é onde ele termina a compra.
                </p>
                <p>
                    <strong>No plano grátis</strong>, o robô envia o link do{" "}
                    <Link href="/cardapio-digital-gratuito" className="font-semibold text-brand underline">
                        cardápio digital
                    </Link>. O cliente escolhe a pizza, marca a retirada e confirma o pedido no cardápio.
                </p>
                <p>
                    <strong>Com o iMenu Plus ({IA_PLUS_PRICE_LABEL}/mês)</strong>, a IA consulta as opções
                    disponíveis, pergunta o que falta e mostra o total no WhatsApp. O pedido só entra no
                    painel depois que o cliente confirma.
                </p>
                <BlogCallout title="Como testar com seu próprio cardápio" variant="tip">
                    No painel, abra{" "}
                    <Link href="/painel/robo-whatsapp" className="font-semibold text-brand underline">Robô WhatsApp</Link>
                    {" "}e escolha <strong>Testar meu robô</strong>. Envie o mesmo pedido com a IA ligada e desligada
                    para comparar as respostas antes de conectar seu número.
                </BlogCallout>
            </BlogSection>

            <BlogSection id="o-que-automatizar" title="O que o atendente virtual do restaurante pode responder?">
                <div className="grid gap-4 md:grid-cols-2">
                    {[
                        ["Cardápio e pedido", "Enviar o link correto do cardápio digital para o cliente consultar preços, adicionais e finalizar o pedido."],
                        ["Status do pedido", "Consultar o pedido recente do número e informar se está aguardando, em preparo, em rota, concluído ou cancelado."],
                        ["Entrega e retirada", "Mostrar taxas, faixas de distância, previsão, pedido mínimo e disponibilidade de retirada quando configurados."],
                        ["Formas de pagamento", "Responder quais meios de pagamento estão habilitados no restaurante e direcionar para a finalização do pedido."],
                        ["Atendimento humano", "Dar uma saída clara para reclamações, dúvidas específicas e qualquer situação que o fluxo automático não resolva."],
                        ["Repetição do menu", "Depois de cada resposta, oferecer novamente as ações principais para o cliente não ficar preso na conversa."],
                    ].map(([title, description]) => (
                        <div key={title} className="rounded-2xl border border-gray-200 bg-white p-5">
                            <h3 className="font-bold text-gray-950">{title}</h3>
                            <p className="mt-2 text-sm leading-6 text-gray-600">{description}</p>
                        </div>
                    ))}
                </div>
            </BlogSection>

            <BlogSection id="fluxo" title="Como receber um pedido pelo WhatsApp com IA">
                <p>
                    Na <a href="#testar-robo" className="font-semibold text-brand underline">demonstração</a>,
                    experimente uma mudança de última hora. Confira se o resumo final reflete a última escolha do cliente.
                </p>
                <BlogSteps
                    items={[
                        {
                            title: "“Quero uma pizza de calabresa. Quais tamanhos vocês têm?”",
                            description: "Confira se os tamanhos e preços oferecidos batem com o cardápio.",
                        },
                        {
                            title: "“Vou querer a grande. Quanto fica para entregar?”",
                            description: "Informe o bairro se o robô pedir e confira se a taxa aparece no total.",
                        },
                        {
                            title: "“Na verdade, vou retirar. Pode me mostrar o resumo?”",
                            description: "Verifique se o pedido agora é para retirada, sem frete e com apenas uma pizza. Confira o valor antes de confirmar.",
                        },
                    ]}
                />
            </BlogSection>

            <BlogSection id="humano" title="Quando passar a conversa para um atendente?">
                <p>
                    Se o cliente quer mudar um pedido já confirmado ou relata uma cobrança errada, a equipe
                    precisa conferir o caso. Quando um atendente assume a conversa no iMenu, o robô pausa
                    as respostas naquele chat. Veja como <Link href="/blog/como-vender-delivery-pelo-whatsapp#caixa-de-entrada" className="font-semibold text-brand underline">assumir uma conversa e devolver o atendimento ao robô</Link>.
                </p>
                <BlogChecklist
                    items={[
                        "Tenha uma opção explícita de “Falar com atendente”",
                        "Pare as respostas automáticas enquanto a equipe está atendendo",
                        "Use o bot para dúvidas repetitivas, não para discutir reclamações",
                        "Não esconda o acesso ao humano atrás de vários menus",
                        "Quando a automação não entender, mostre novamente as opções disponíveis",
                        "Mantenha cardápio, entrega e pagamentos atualizados para o bot responder certo",
                    ]}
                />
            </BlogSection>

            <BlogSection id="ia-plus" title="Como ativar o robô com IA no iMenu Plus">
                <p>
                    Conecte o número do restaurante, abra{" "}
                    <Link href="/painel/robo-whatsapp" className="font-semibold text-brand underline">Robô WhatsApp</Link>
                    {" "}e ative <strong>{IA_PLUS_WHATSAPP_ORDERING.title}</strong> com o iMenu Plus ativo.
                    As opções do menu e o atendimento humano continuam disponíveis.
                </p>
                <p>
                    A IA consulta os preços e as descrições do cardápio. Para responder se uma pizza leva
                    cebola, por exemplo, ela precisa encontrar essa informação nos ingredientes cadastrados.
                    Também pode interpretar áudios e imagens compatíveis e responder por texto.
                </p>
                <BlogCallout title="Recebeu um comprovante por foto?" variant="warning">
                    Confira se o pagamento foi confirmado no sistema antes de liberar o pedido.
                </BlogCallout>
            </BlogSection>

            <BlogSection id="configurar" title="Como configurar um robô de atendimento no WhatsApp">
                <BlogSteps
                    items={[
                        {
                            title: "Organize o cardápio digital",
                            description: "Antes de automatizar o WhatsApp, corrija preços, disponibilidade, adicionais e link público do restaurante.",
                        },
                        {
                            title: "Defina entrega e retirada",
                            description: "Configure taxas, regiões ou faixas, tempo estimado, pedido mínimo e retirada para o bot ter o que responder.",
                        },
                        {
                            title: "Revise as formas de pagamento",
                            description: "Deixe habilitados apenas os meios realmente aceitos para evitar resposta automática incorreta.",
                        },
                        {
                            title: "Simule uma conversa",
                            description: "No painel, abra Robô WhatsApp e clique em Testar meu robô. Use o botão Robô WhatsApp com IA para comparar as respostas com e sem IA na simulação.",
                        },
                        {
                            title: "Conecte e confira o número",
                            description: "Conecte o WhatsApp e confirme no painel que a sessão está conectada. Antes de divulgar o número, confira as respostas em uma conversa real pelo WhatsApp.",
                        },
                        {
                            title: "Só então divulgue",
                            description: "Depois do teste completo, use o número em Instagram, Google, embalagem e outros canais de aquisição.",
                        },
                    ]}
                />
                <p>
                    Se você ainda recebe pedidos inteiros pelo chat, vale combinar a
                    automação com um cardápio que coleta as escolhas do cliente. Veja também
                    nosso guia de {" "}
                    <Link href="/blog/como-vender-delivery-pelo-whatsapp" className="font-semibold text-brand underline">
                        como vender delivery pelo WhatsApp
                    </Link>.
                </p>
            </BlogSection>

            <BlogSection id="erros" title="Erros comuns ao automatizar atendimento de restaurante">
                <BlogSubheading>Responder tudo com inteligência artificial</BlogSubheading>
                <p>
                    Nem toda automação precisa interpretar texto livre. Se preço, taxa,
                    pagamento e status já existem no sistema, respostas determinísticas são
                    mais fáceis de testar e menos propensas a inventar informação.
                </p>
                <BlogSubheading>Automatizar informação desatualizada</BlogSubheading>
                <p>
                    Um bot rápido com dados errados continua sendo um atendimento ruim.
                    Quando preço, disponibilidade ou taxa mudarem, atualize a fonte usada
                    pelo robô.
                </p>
                <BlogSubheading>Esconder o atendente</BlogSubheading>
                <p>
                    Automação deve reduzir trabalho repetitivo, não impedir contato. Casos
                    como alteração de pedido, cobrança, atraso fora do normal ou problema na
                    entrega precisam de uma rota humana óbvia.
                </p>
                <BlogSubheading>Mandar textos enormes</BlogSubheading>
                <p>
                    WhatsApp é uma interface de leitura rápida. Responda a pergunta primeiro
                    e dê o próximo passo. Para detalhes do cardápio, prefira enviar o link em
                    vez de despejar dezenas de produtos na conversa.
                </p>
            </BlogSection>

            <BlogSection id="metricas" title="Como saber se o robô de WhatsApp está ajudando">
                <p>
                    Compare dois turnos parecidos. Conte uma vez cada conversa em que o cliente tentou
                    comprar e confira quantas viraram pedidos confirmados. Se 12 de 40 conversas geraram
                    pedidos, a conversão foi de 30%. Anote onde as demais pararam, por exemplo, no frete,
                    na escolha do tamanho ou na confirmação.
                </p>
                <div className="overflow-x-auto rounded-2xl border border-gray-200 bg-white max-sm:[&_td]:p-3 max-sm:[&_th]:p-3">
                    <table className="w-full text-left text-sm">
                        <thead className="bg-gray-50 text-gray-900">
                            <tr>
                                <th className="px-5 py-4 font-bold">Métrica</th>
                                <th className="px-5 py-4 font-bold">O que observar</th>
                            </tr>
                        </thead>
                        <tbody className="divide-y divide-gray-200 text-gray-600">
                            <tr><td className="px-5 py-4 font-semibold text-gray-900">Pedidos iniciados pelo WhatsApp</td><td className="px-5 py-4">Se o canal continua gerando intenção de compra.</td></tr>
                            <tr><td className="px-5 py-4 font-semibold text-gray-900">Cliques no cardápio</td><td className="px-5 py-4">Se a automação leva o cliente para a etapa de escolha.</td></tr>
                            <tr><td className="px-5 py-4 font-semibold text-gray-900">Pedidos de atendente</td><td className="px-5 py-4">Quais dúvidas ainda não estão sendo resolvidas pelo fluxo.</td></tr>
                            <tr><td className="px-5 py-4 font-semibold text-gray-900">Erros repetidos</td><td className="px-5 py-4">Informações que precisam ser corrigidas no cardápio ou configuração.</td></tr>
                            <tr><td className="px-5 py-4 font-semibold text-gray-900">Tempo até o pedido</td><td className="px-5 py-4">Se o cliente consegue sair da dúvida e chegar ao checkout mais rápido.</td></tr>
                        </tbody>
                    </table>
                </div>
            </BlogSection>
        </BlogArticle>
    );
}
