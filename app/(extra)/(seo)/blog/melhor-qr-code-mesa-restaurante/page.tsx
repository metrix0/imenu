import Link from "next/link";
import { faQrcode } from "@fortawesome/free-solid-svg-icons";

import BlogArticle, {
    BlogCallout,
    BlogChecklist,
    BlogSection,
    BlogSubheading,
} from "@/components/common/blog/BlogArticle";
import {
    createBlogArticleMetadata,
    getBlogArticle,
} from "@/lib/seo/blogArticles";

const article = getBlogArticle("melhor-qr-code-mesa-restaurante")!;

export const metadata = createBlogArticleMetadata(article);

const sections = [
    { id: "ranking", label: "Ranking" },
    { id: "comparativo", label: "Comparativo rápido" },
    { id: "imenu", label: "1. iMenu" },
    { id: "goomer", label: "2. Goomer" },
    { id: "anota-ai", label: "3. Anota AI" },
    { id: "saipos", label: "4. Saipos" },
    { id: "como-escolher", label: "Como escolher" },
    { id: "perguntas-frequentes", label: "Perguntas frequentes" },
];

const faq = [
    {
        question: "Qual é o melhor QR Code para restaurante?",
        answer:
            "O iMenu oferece pedidos por mesa sem mensalidade. Para escolher, confira se o plano que você pretende usar identifica a mesa, envia o pedido à cozinha e inclui a impressão de que sua equipe precisa.",
    },
    {
        question: "Qual é o QR Code para restaurante mais barato entre iMenu, Goomer, Anota AI e Saipos?",
        answer:
            "Entre as quatro opções comparadas, o iMenu QR Code Mesa é gratuito. O Goomer parte de R$ 99,90 por mês no plano mensal de QR Code, o Anota AI anuncia R$ 99,99 por mês para até 150 pedidos e a Saipos parte de R$ 240,79 por mês.",
    },
    {
        question: "Qual sistema permite ao cliente pedir direto pelo QR Code da mesa?",
        answer:
            "iMenu, Goomer, Anota AI e Saipos oferecem fluxos em que o cliente acessa o cardápio pelo celular e pode enviar pedidos vinculados à mesa, conforme o plano e a configuração escolhidos.",
    },
    {
        question: "Precisa instalar aplicativo para pedir pelo QR Code?",
        answer:
            "Não nas soluções comparadas. O cliente acessa o cardápio pelo navegador do celular após escanear o QR Code.",
    },
    {
        question: "Quanto custa o QR Code Mesa do iMenu?",
        answer:
            "O iMenu QR Code Mesa é gratuito, sem mensalidade e sem assinatura.",
    },
    {
        question: "QR Code por mesa é melhor do que um QR Code universal?",
        answer:
            "O QR individual reduz etapas porque a mesa já vem identificada. O QR universal é útil para começar rápido ou manter um único código de apoio, desde que o cliente selecione a mesa corretamente.",
    },
];

const sourceClass = "font-semibold text-brand underline underline-offset-2";

export default function MelhorQrCodeMesaRestaurantePage() {
    return (
        <BlogArticle
            article={article}
            icon={faQrcode}
            takeaways={[
                "Preços mensais de quatro sistemas",
                "A diferença entre consulta e pedido na mesa",
                "Um teste para fazer antes de contratar",
            ]}
            sections={sections}
            faq={faq}
            relatedSlugs={[
                "cardapio-digital-qr-code-restaurante",
                "robo-whatsapp-para-restaurante",
                "controle-estoque-cardapio-digital",
            ]}
            signup={{ label: "Criar cardápio grátis", shortcut: { id: "comparativo", label: "Comparar preços" } }}
            ctaTitle="Teste o QR Code Mesa do iMenu grátis"
        >
            <BlogSection
                id="ranking"
                title="4 sistemas de QR Code para pedidos na mesa"
            >
                <p>
                    Para este comparativo, consideramos sistemas que vão além de simplesmente
                    abrir um PDF. O foco é <strong>QR Code para restaurante com pedido pela mesa</strong>:
                    o cliente escaneia, vê o cardápio no celular e consegue enviar o pedido
                    associado à mesa.
                </p>
                <p>
                    O iMenu publica este comparativo. Priorizamos o custo mensal para começar a receber
                    pedidos por mesa. Confira também a impressão e os limites de pedidos, que variam
                    de acordo com o plano. Os links das empresas estão em cada análise.
                </p>

                <div className="grid gap-4 md:grid-cols-2">
                    {[
                        {
                            position: "1",
                            name: "iMenu QR Code Mesa",
                            bestFor: "Melhor custo-benefício",
                            description:
                                "QR Code individual ou universal e Painel Garçom gratuitos. O iMenu Plus é opcional.",
                        },
                        {
                            position: "2",
                            name: "Goomer",
                            bestFor: "Cardápio para consulta ou pedidos",
                            description:
                                "QR Code a R$ 99,90/mês no plano mensal básico. Plano anual: 12x de R$ 59,94.",
                        },
                        {
                            position: "3",
                            name: "Anota AI",
                            bestFor: "Planos por volume ou por ano",
                            description:
                                "Plano mensal de R$ 99,99 até 150 pedidos. O anual custa 12x de R$ 99,99 sem limite de pedidos.",
                        },
                        {
                            position: "4",
                            name: "Saipos",
                            bestFor: "Gestão completa para quem já precisa de um PDV",
                            description:
                                "O QR Code não tem adicional, mas exige o sistema Saipos, cujos planos começam em R$ 240,79/mês.",
                        },
                    ].map((item) => (
                        <div
                            key={item.name}
                            className={`rounded-2xl border p-5 ${
                                item.position === "1"
                                    ? "border-brand/30 bg-orange-50/60 shadow-sm"
                                    : "border-gray-200 bg-white"
                            }`}
                        >
                            <div className="flex items-start gap-4">
                                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-brand font-bold text-white">
                                    {item.position}
                                </span>
                                <div>
                                    <h3 className="font-bold text-gray-950">{item.name}</h3>
                                    <p className="mt-1 text-sm font-semibold text-brand">{item.bestFor}</p>
                                </div>
                            </div>
                            <p className="mt-4 text-sm leading-6 text-gray-600">{item.description}</p>
                        </div>
                    ))}
                </div>

                <BlogCallout title="Se a cozinha precisa de uma via impressa" variant="tip">
                    Na Goomer, por exemplo, o plano Básico recebe pedidos. O plano com impressão
                    é o Automatizar, a R$ 184,90 por mês. Compare esse custo com o da solução
                    que você já usa para imprimir.
                </BlogCallout>
            </BlogSection>

            <BlogSection id="comparativo" title="Comparativo rápido: iMenu, Goomer, Anota AI e Saipos">
                <div className="overflow-hidden rounded-2xl border border-gray-200 bg-white">
                    <table className="w-full table-fixed text-left text-xs sm:text-sm max-sm:[&_td]:px-2 max-sm:[&_th]:px-2 [overflow-wrap:anywhere]">
                        <colgroup>
                            <col className="w-[27%]" />
                            <col className="w-[39%]" />
                            <col className="w-[34%]" />
                        </colgroup>
                        <thead className="bg-gray-50 text-gray-900">
                            <tr>
                                <th className="px-3 py-3 font-bold sm:px-5 sm:py-4">Sistema</th>
                                <th className="px-3 py-3 font-bold sm:px-5 sm:py-4">Preço</th>
                                <th className="px-3 py-3 font-bold sm:px-5 sm:py-4">Na mesa</th>
                            </tr>
                        </thead>
                        <tbody className="divide-y divide-gray-200 text-gray-600">
                            <tr className="bg-orange-50/70">
                                <td className="px-3 py-3 font-bold text-gray-950 sm:px-5 sm:py-4">
                                    iMenu
                                    <span
                                        className="ml-1.5 text-brand"
                                        aria-label="Melhor custo-benefício"
                                        title="Melhor custo-benefício"
                                    >
                                        ★
                                    </span>
                                </td>
                                <td className="px-3 py-3 font-bold text-brand sm:px-5 sm:py-4">Grátis</td>
                                <td className="px-3 py-3 font-bold text-brand sm:px-5 sm:py-4">QR por mesa ou universal</td>
                            </tr>
                            <tr>
                                <td className="px-3 py-3 font-semibold text-gray-950 sm:px-5 sm:py-4">Goomer</td>
                                <td className="px-3 py-3 sm:px-5 sm:py-4">
                                    <strong>R$ 99,90/mês</strong><br />
                                    <span className="text-[11px] text-gray-500 sm:text-xs">ou 12x de R$ 59,94 no anual</span>
                                </td>
                                <td className="px-3 py-3 font-semibold text-gray-950 sm:px-5 sm:py-4">Impressão no Automatizar</td>
                            </tr>
                            <tr>
                                <td className="px-3 py-3 font-semibold text-gray-950 sm:px-5 sm:py-4">Anota AI</td>
                                <td className="px-3 py-3 sm:px-5 sm:py-4">
                                    <strong>R$ 99,99/mês</strong><br />
                                    <span className="text-[11px] text-gray-500 sm:text-xs">até 150 pedidos no mensal</span>
                                </td>
                                <td className="px-3 py-3 font-semibold text-gray-950 sm:px-5 sm:py-4">Pedido pelo celular</td>
                            </tr>
                            <tr>
                                <td className="px-3 py-3 font-semibold text-gray-950 sm:px-5 sm:py-4">Saipos</td>
                                <td className="px-3 py-3 sm:px-5 sm:py-4">
                                    <strong>R$ 240,79/mês</strong><br />
                                    <span className="text-[11px] text-gray-500 sm:text-xs">a partir de</span>
                                </td>
                                <td className="px-3 py-3 font-semibold text-gray-950 sm:px-5 sm:py-4">Pedido no Premium</td>
                            </tr>
                        </tbody>
                    </table>
                </div>
                <p className="text-sm leading-6 text-gray-500">
                    Valores consultados nas páginas públicas das próprias empresas em dezembro de 2026. Promoções, planos anuais e condições comerciais podem mudar.
                </p>
            </BlogSection>

            <BlogSection id="imenu" title="1. iMenu QR Code Mesa: melhor custo-benefício para começar">
                <p>
                    O <strong>iMenu QR Code Mesa é gratuito</strong>, sem mensalidade ou assinatura. Não é necessário
                    contratar um PDV completo só para colocar pedidos por QR Code nas mesas.
                </p>
                <p>
                    O restaurante pode gerar um QR Code individual para cada mesa ou usar um QR
                    universal, em que o cliente escolhe a mesa ao entrar. Depois do scan, o pedido
                    é feito no mesmo cardápio e chega identificado no painel e na impressão.
                </p>
                <BlogChecklist
                    items={[
                        "QR Code individual por mesa",
                        "QR Code universal como alternativa",
                        "Vários clientes podem pedir ao mesmo tempo na mesma mesa",
                        "Mesa identificada no painel e na impressão",
                        "Sem endereço ou pedido mínimo para pedidos de mesa",
                    ]}
                />
                <BlogCallout title="Quando usar só a consulta?" variant="tip">
                    Se a equipe prefere anotar os pedidos, use o{" "}
                    <Link href="/blog/cardapio-vitrine" className="font-semibold text-brand underline">Modo Vitrine</Link>{" "}
                    para mostrar o cardápio sem carrinho. O Painel Garçom permite que a equipe lance os itens pelo celular.
                </BlogCallout>
                <p>
                    Quer entender o fluxo completo antes de escolher? Veja o guia de{" "}
                    <Link
                        href="/blog/cardapio-digital-qr-code-restaurante"
                        className="font-semibold text-brand underline"
                    >
                        cardápio digital com QR Code para restaurante
                    </Link>
                    .
                </p>
            </BlogSection>

            <BlogSection id="goomer" title="2. Goomer: pedidos e impressão em planos diferentes">
                <p>
                    A Goomer oferece uma solução sólida de QR Code para restaurante. O plano
                    Básico de QR Code custa <strong>R$ 99,90 por mês</strong> no mensal ou
                    <strong> 12x de R$ 59,94</strong> no plano anual. Ele permite foto de
                    produtos, opcionais, identidade visual e cardápio com visualização ou pedido.
                </p>
                <p>
                    Para recursos operacionais mais completos, o preço sobe. O plano Automatizar
                    de QR Code custa <strong>R$ 184,90/mês</strong> no mensal ou 12x de
                    R$ 138,68 no anual e adiciona, entre outros recursos, gestor de pedidos,
                    impressão e gestor de cozinha. O plano Integrar chega a R$ 299,90/mês no
                    preço mensal publicado.
                </p>
                <p>
                    Fonte consultada:{" "}
                    <a
                        href="https://goomer.com.br/planos"
                        target="_blank"
                        rel="noreferrer"
                        className={sourceClass}
                    >
                        Planos e preços da Goomer
                    </a>
                    .
                </p>
            </BlogSection>

            <BlogSection id="anota-ai" title="3. Anota AI: quanto custa com 150 ou 200 pedidos?">
                <p>
                    A Anota AI oferece pedidos pelo QR Code da mesa. Seu plano mensal custa
                    <strong> R$ 99,99 até 150 pedidos</strong>, R$ 199,99 de 151 a 250 pedidos
                    e R$ 299,99 acima de 250. O anual custa 12 parcelas de R$ 99,99, sem limite de pedidos.
                </p>
                <p>
                    Se a loja registra 200 pedidos no mês, entra na faixa de R$ 199,99 no mensal.
                    Antes de comparar com a parcela do anual, confira quais canais entram na contagem
                    e se os recursos de salão estão incluídos na proposta.
                </p>
                <p>
                    Consulte os <a href="https://anota.ai/" target="_blank" rel="noreferrer" className={sourceClass}>planos da Anota AI</a>{" "}
                    e o <a href="https://anota.ai/ajuda/cardapio-via-qrcode/" target="_blank" rel="noreferrer" className={sourceClass}>guia de pedidos por QR Code</a>.
                </p>
            </BlogSection>

            <BlogSection id="saipos" title="4. Saipos: QR Code incluso, mas dentro de um sistema completo de gestão">
                <p>
                    A Saipos informa que o Cardápio Digital QR Code não tem custo adicional para
                    clientes do sistema. O ponto importante é o custo de entrada do próprio
                    sistema de gestão: os planos da Saipos começam em
                    <strong> R$ 240,79 por mês</strong>.
                </p>
                <p>
                    A diferença está no modelo escolhido. O Standard permite consultar os pratos
                    e o garçom lança a venda. Para o cliente fazer o pedido sozinho, solicite
                    o modelo Premium na implantação ou ao suporte.
                </p>
                <p>
                    Fontes consultadas:{" "}
                    <a
                        href="https://saipos.com/planos-e-precos"
                        target="_blank"
                        rel="noreferrer"
                        className={sourceClass}
                    >
                        Planos e preços da Saipos
                    </a>{" "}
                    e{" "}
                    <a
                        href="https://saipos.com/cardapio-digital"
                        target="_blank"
                        rel="noreferrer"
                        className={sourceClass}
                    >
                        Cardápio Digital Saipos
                    </a>
                    .
                </p>
            </BlogSection>

            <BlogSection id="como-escolher" title="Como escolher o melhor QR Code para o seu restaurante">
                <BlogSubheading>1. Compare o custo total para ter pedidos pela mesa</BlogSubheading>
                <p>
                    Não olhe apenas para a frase “QR Code incluso”. Veja quanto você precisa
                    pagar por mês para efetivamente ter o recurso funcionando. Um módulo sem
                    adicional dentro de um sistema de R$ 240 por mês continua custando mais para
                    quem não precisa do restante do pacote.
                </p>

                <BlogSubheading>2. Veja se o QR apenas mostra o menu ou também recebe pedido</BlogSubheading>
                <p>
                    Se o objetivo é reduzir espera no salão, apenas abrir um PDF não resolve o
                    principal gargalo. Procure um fluxo que permita selecionar itens, adicionais
                    e enviar o pedido já associado à mesa.
                </p>

                <BlogSubheading>3. Confira fidelidade, plano anual e condições promocionais</BlogSubheading>
                <p>
                    Um preço promocional pode exigir 12 meses de compromisso ou mudar depois do
                    período inicial. Compare o custo mensal normal, o custo anual e a liberdade
                    para cancelar antes de decidir.
                </p>

                <BlogSubheading>4. Teste o pedido em um horário real de operação</BlogSubheading>
                <p>
                    Faça o caminho completo: scan, abertura do cardápio, adicionais, envio,
                    identificação da mesa e chegada à cozinha. O melhor sistema é o que continua
                    simples quando o salão está cheio.
                </p>

                <BlogChecklist
                    items={[
                        "Preço mensal real para ter QR Code com pedidos",
                        "Fidelidade ou compromisso mínimo",
                        "Permite pedido, não apenas visualização",
                        "Identifica a mesa de forma clara",
                        "Aceita vários clientes na mesma mesa",
                        "Pedido chega ao painel ou cozinha sem redigitação",
                    ]}
                />
            </BlogSection>
        </BlogArticle>
    );
}
