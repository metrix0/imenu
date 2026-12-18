import Link from "next/link";
import { faComments } from "@fortawesome/free-solid-svg-icons";
import BlogArticle, { BlogCallout, BlogChecklist, BlogSection, BlogSteps } from "@/components/common/blog/BlogArticle";
import { createBlogArticleMetadata, getBlogArticle } from "@/lib/seo/blogArticles";

const article = getBlogArticle("centralizar-atendimento-whatsapp-restaurante")!;
export const metadata = createBlogArticleMetadata(article);

const sections = [
    { id: "caixa-de-entrada", label: "Por que centralizar as conversas" },
    { id: "organizar", label: "Como organizar o atendimento" },
    { id: "imenu", label: "Como usar a inbox do iMenu" },
    { id: "robo-humano", label: "Robô e atendimento humano" },
    { id: "pedidos", label: "Histórico, clientes e pedidos" },
    { id: "rotina", label: "Rotina de atendimento" },
    { id: "perguntas-frequentes", label: "Perguntas frequentes" },
];

const faq = [
    { question: "O que é uma inbox de WhatsApp para restaurantes?", answer: "É uma caixa de entrada que reúne as conversas de clientes em um painel, permitindo consultar mensagens e responder sem depender apenas do aplicativo do celular." },
    { question: "Como centralizar o atendimento pelo WhatsApp no iMenu?", answer: "Com o iMenu Plus, conecte o WhatsApp da loja e abra a aba Conversas. Selecione uma conversa para consultar mensagens, assumir o atendimento e responder." },
    { question: "Posso alternar entre o robô e atendimento humano?", answer: "Sim. Na aba Conversas, assuma a conversa quando precisar responder pessoalmente e devolva o atendimento ao robô quando terminar." },
    { question: "Como impedir que o robô responda a um número?", answer: "Na aba Conversas, use Números bloqueados ou o botão de bloqueio da conversa. O número deixa de receber respostas do robô, marketing e avisos automáticos; o atendimento manual continua disponível. Desbloqueie-o para voltar a permitir o atendimento automático." },
    { question: "O histórico de conversas fica disponível para sempre?", answer: "Não. No iMenu, o histórico de mensagens fica disponível por 60 dias e os anexos por 3 dias." },
    { question: "O iMenu já centraliza mensagens do Instagram e Messenger?", answer: "Ainda não. O WhatsApp é o canal disponível na aba Conversas; Instagram e Messenger estão previstos, mas ainda não estão disponíveis." },
    { question: "Preciso do iMenu Plus para usar a aba Conversas?", answer: "Sim. A inbox Conversas é exclusiva do iMenu Plus. O CRM de clientes e o robô tradicional do WhatsApp são recursos separados, disponíveis gratuitamente." },
];

export default function CentralizarAtendimentoWhatsAppRestaurantePage() {
    return (
        <BlogArticle article={article} icon={faComments}
            takeaways={[
                "Como uma caixa de entrada ajuda a organizar as conversas de clientes",
                "Como conectar o WhatsApp e responder pela aba Conversas do iMenu",
                "Quando assumir uma conversa do robô e quando devolver o atendimento",
                "Como aproveitar o contexto de pedidos e clientes sem confundir inbox com CRM",
            ]}
            sections={sections} faq={faq}
            relatedSlugs={["robo-whatsapp-para-restaurante", "crm-para-restaurantes", "imenu-plus"]}
            ctaTitle="Organize seu atendimento e seus pedidos em um só lugar"
        >
            <BlogSection id="caixa-de-entrada" title="Por que centralizar as conversas do restaurante?">
                <p>Durante o horário de pico, uma pessoa pergunta a taxa de entrega, outra quer acompanhar um pedido e uma terceira envia uma foto para esclarecer um problema. Se a equipe precisa procurar cada mensagem no celular e depois abrir o painel de pedidos, a chance de perder o contexto aumenta.</p>
                <p>Uma <strong>inbox de WhatsApp para restaurantes</strong> reúne conversas em uma caixa de entrada. A ideia é facilitar a passagem entre mensagens, informações do cliente e a operação da loja, sem depender de anotações paralelas para descobrir o que aconteceu.</p>
                <BlogCallout title="Inbox não é lista de transmissão" variant="info">A caixa de entrada serve para atender conversas. Campanhas de marketing, recuperação de carrinho e reativação têm finalidades e controles diferentes.</BlogCallout>
            </BlogSection>
            <BlogSection id="organizar" title="Como organizar o atendimento pelo WhatsApp">
                <BlogSteps items={[
                    { title: "Defina um canal de atendimento", description: "Divulgue o número da loja junto do link do cardápio e mantenha os horários e informações de entrega atualizados." },
                    { title: "Separe dúvidas de pedidos", description: "Identifique se o cliente quer comprar, acompanhar um pedido existente ou resolver um problema." },
                    { title: "Consulte o contexto antes de responder", description: "Leia as mensagens anteriores e confira o pedido correspondente quando houver um." },
                    { title: "Reserve atendimento humano para exceções", description: "Assuma dúvidas específicas, reclamações e situações que exigem decisão da equipe." },
                ]} />
                <p>Uma resposta curta e correta costuma ser mais útil que pedir novamente informações que o cliente já forneceu. Não confirme pagamento, prazo ou alteração de pedido sem verificar os dados disponíveis.</p>
            </BlogSection>
            <BlogSection id="imenu" title="Como usar a caixa de entrada de WhatsApp do iMenu">
                <p>O iMenu Plus oferece a aba <Link href="/painel/conversas" className="font-semibold text-brand underline">Conversas</Link>, uma inbox integrada ao painel do restaurante. Com ela, você pode buscar conversas, identificar mensagens não lidas, consultar o histórico e enviar mensagens ou anexos.</p>
                <BlogSteps items={[
                    { title: "Conecte o WhatsApp da loja", description: "Abra Conversas no painel e siga a opção de conexão se o número estiver desconectado." },
                    { title: "Selecione um cliente", description: "Abra uma conversa da lista ou pesquise pelo nome ou telefone disponível." },
                    { title: "Assuma o atendimento", description: "Se o robô estiver atendendo, use o botão para assumir a conversa antes de enviar sua resposta." },
                    { title: "Responda e encerre a intervenção", description: "Envie texto ou anexo conforme necessário e retorne o atendimento ao robô quando for adequado." },
                ]} />
                <p>O WhatsApp é o canal disponível atualmente. Instagram e Messenger aparecem como canais futuros; ainda não é possível receber ou responder mensagens dessas redes pela inbox do iMenu.</p>
            </BlogSection>
            <BlogSection id="robo-humano" title="Como combinar robô de WhatsApp e atendimento humano">
                <p>Automatizar perguntas recorrentes não significa deixar a equipe de fora. O robô pode ajudar com cardápio e informações de funcionamento. Com o <Link href="/blog/imenu-plus" className="font-semibold text-brand underline">iMenu Plus</Link> e a opção de IA ativada, também pode auxiliar na montagem de pedidos pelo WhatsApp.</p>
                <p>Quando um cliente precisa de uma decisão específica, o atendente pode assumir a conversa na inbox. O modo humano interrompe o robô naquela conversa até que o atendimento seja devolvido a ele. Isso permite resolver a situação sem desativar o robô para todos os outros clientes.</p>
                <BlogChecklist items={[
                    <span key="duvidas"><strong>Robô:</strong> dúvidas recorrentes, cardápio e orientação sobre pedidos.</span>,
                    <span key="humano"><strong>Equipe:</strong> reclamações, exceções, mudanças específicas e conferências que exigem decisão.</span>,
                    <span key="retorno"><strong>Retorno:</strong> após resolver a situação, devolva a conversa ao robô se não precisar continuar manualmente.</span>,
                ]} />
                <p>Para contatos que devem ser atendidos apenas manualmente, use <strong>Números bloqueados</strong> ou o botão de bloqueio dentro da conversa. O número fica excluído das respostas do robô, das campanhas de marketing e dos avisos automáticos de pedidos. Você ainda pode enviar e receber mensagens manualmente. Para devolver o atendimento ao robô, desbloqueie o número primeiro.</p>
                <p>Veja também o <Link href="/blog/robo-whatsapp-para-restaurante" className="font-semibold text-brand underline">guia de robô de WhatsApp para restaurantes</Link> para entender a diferença entre atendimento automático e manual.</p>
            </BlogSection>
            <BlogSection id="pedidos" title="Histórico de mensagens, clientes e pedidos no mesmo painel">
                <p>Quando um pedido tem uma conversa de WhatsApp correspondente, o painel pode oferecer um atalho para abri-la. Assim, o restaurante consegue consultar o contexto sem procurar manualmente o número no celular. As informações do perfil de compras, quando disponíveis, complementam o atendimento.</p>
                <p>A inbox e o <Link href="/blog/crm-para-restaurantes" className="font-semibold text-brand underline">CRM para restaurantes</Link> têm funções diferentes. A primeira organiza conversas; o CRM reúne informações do histórico de compras. O CRM do iMenu é gratuito, enquanto Conversas exige o Plus.</p>
                <BlogCallout title="Prazo do histórico" variant="info">No iMenu, as mensagens ficam disponíveis por 60 dias e os anexos por 3 dias. Não dependa da inbox como arquivo permanente. Proteja os dados pessoais e mantenha somente as informações necessárias para a operação.</BlogCallout>
            </BlogSection>
            <BlogSection id="rotina" title="Uma rotina simples para não deixar clientes sem resposta">
                <p>Antes de abrir a loja, confira se o WhatsApp está conectado e se o cardápio está atualizado. Durante o turno, acompanhe as mensagens não lidas e dê prioridade a problemas de pedidos em andamento. Ao final, revise conversas que ainda dependem da equipe e devolva ao robô aquelas já resolvidas.</p>
                <p>Se quiser avaliar a operação, acompanhe o tempo de resposta e a quantidade de conversas que precisam de intervenção humana. Use esses sinais para melhorar o cardápio e as orientações do atendimento, sem confundir volume de mensagens com vendas concluídas.</p>
                <p>Para começar, abra a aba <Link href="/painel/conversas" className="font-semibold text-brand underline">Conversas no iMenu</Link> e confira como o atendimento se encaixa na sua rotina de pedidos.</p>
            </BlogSection>
        </BlogArticle>
    );
}
