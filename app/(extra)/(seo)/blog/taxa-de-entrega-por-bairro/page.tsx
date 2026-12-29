import Link from "next/link";
import { faTruck } from "@fortawesome/free-solid-svg-icons";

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

const article = getBlogArticle("taxa-de-entrega-por-bairro")!;

export const metadata = createBlogArticleMetadata(article);

const sections = [
    { id: "o-que-e", label: "O que é" },
    { id: "como-calcular", label: "Cálculo e tabela" },
    { id: "bairro-ou-km", label: "Bairro ou KM" },
    { id: "como-configurar", label: "Como configurar" },
    { id: "endereco", label: "Como o endereço é identificado" },
    { id: "frete-gratis", label: "Frete grátis com regra" },
    { id: "erros", label: "Erros comuns" },
    { id: "perguntas-frequentes", label: "Perguntas frequentes" },
];

const faq = [
    {
        question: "Como calcular taxa de entrega por bairro?",
        answer:
            "Divida o custo total das entregas no bairro pelo número de entregas no mesmo período. Se 20 entregas custaram R$ 140, a média foi de R$ 7. Ao cobrar R$ 5, o restaurante cobre a diferença de R$ 2 por entrega.",
    },
    {
        question: "É melhor cobrar entrega por bairro ou por quilômetro?",
        answer:
            "Depende da operação. Por bairro funciona bem quando o restaurante atende regiões conhecidas e quer valores previsíveis. Por quilômetro tende a ser mais flexível quando os endereços variam muito.",
    },
    {
        question: "O iMenu permite definir uma taxa diferente para cada bairro?",
        answer:
            "Sim. No modo Entrega por Bairro, cada regra pode ter bairro, cidade, UF, tempo estimado e taxa de entrega próprios.",
    },
    {
        question: "O que acontece se o bairro do cliente não estiver cadastrado?",
        answer:
            "No modo por bairro, o endereço precisa corresponder a uma regra válida. Se não houver correspondência, o checkout não deve inventar uma taxa; o cliente pode ser orientado a conferir o nome do bairro.",
    },
    {
        question: "Posso voltar a cobrar por quilômetro depois?",
        answer:
            "Sim. O restaurante pode alternar entre Entrega por KM e Entrega por Bairro nas configurações de Tempo e Taxa.",
    },
];

export default function TaxaEntregaPorBairroPage() {
    return (
        <BlogArticle
            article={article}
            icon={faTruck}
            takeaways={[
                "O custo médio de uma entrega por região",
                "Uma tabela de exemplo com taxas e prazos",
                "Um roteiro para testar a cobrança no cardápio",
            ]}
            sections={sections}
            faq={faq}
            relatedSlugs={[
                "promocoes-para-delivery",
                "como-montar-cardapio-delivery",
                "como-vender-delivery-pelo-whatsapp",
            ]}
            signup={{ label: "Criar delivery grátis", shortcut: { id: "como-calcular", label: "Ver cálculo e tabela" } }}
            ctaTitle="Defina a taxa e o prazo de cada bairro"
        >
            <BlogSection
                id="o-que-e"
                title="O que é taxa de entrega por bairro?"
            >
                <p>
                    <strong>Taxa de entrega por bairro</strong> é um modelo em que
                    o restaurante define antecipadamente quanto cobra para atender
                    cada região. Em vez de usar uma única taxa para toda a cidade ou
                    calcular apenas a distância, cada bairro pode ter um valor e um
                    prazo próprios.
                </p>
                <p>
                    Um exemplo simples seria cobrar R$ 4 no Centro, R$ 7 em um bairro
                    intermediário e R$ 10 em uma região mais distante. Quando o
                    cliente informa o endereço, o sistema identifica o bairro e usa
                    a regra correspondente.
                </p>
                <BlogCallout
                    title="Distância não explica todo o custo"
                    variant="info"
                >
                    Dois bairros podem estar a uma distância parecida e ainda exigir
                    tempos de entrega muito diferentes por causa de trânsito, acesso,
                    retorno do entregador ou rota disponível.
                </BlogCallout>
            </BlogSection>

            <BlogSection
                id="como-calcular"
                title="Como calcular taxa de entrega por bairro sem perder margem"
            >
                <p>
                    <strong>Custo médio por entrega = custo total das entregas no bairro ÷ número de entregas.</strong>{" "}
                    Use o mesmo período para os dois valores. Se a corrida já inclui combustível e retorno,
                    conte o valor da corrida uma vez.
                </p>
                <BlogCallout title="Quanto custa cobrar R$ 5 por uma entrega de R$ 7?">
                    Em 20 entregas por R$ 140, cobrar R$ 5 de cada cliente recupera R$ 100. Os R$ 40 restantes
                    saem da margem dos pedidos. Antes de oferecer frete grátis, confira se a margem cobre
                    os R$ 7 inteiros por entrega na <Link href="/ferramentas/calculadora-margem-delivery" className="font-semibold text-brand underline">calculadora de margem do delivery</Link>.
                </BlogCallout>
                <BlogSteps
                    items={[
                        {
                            title: "Liste os bairros que realmente recebem pedidos",
                            description:
                                "Comece pelas regiões recorrentes. Não é necessário mapear a cidade inteira antes de colocar a regra em uso.",
                        },
                        {
                            title: "Observe distância e tempo real",
                            description:
                                "Compare quilômetros, trânsito, acesso, tempo de ida e retorno. O tempo total costuma revelar custos que a distância sozinha esconde.",
                        },
                        {
                            title: "Some o custo operacional da entrega",
                            description:
                                "Considere o valor pago ao entregador, combustível quando aplicável e qualquer custo diretamente ligado à corrida.",
                        },
                        {
                            title: "Agrupe regiões parecidas",
                            description:
                                "Bairros com custo semelhante podem receber a mesma taxa. Uma tabela simples é mais fácil de manter do que dezenas de diferenças sem necessidade.",
                        },
                        {
                            title: "Revise com pedidos reais",
                            description:
                                "Depois de algumas semanas, compare prazo prometido, custo e margem. Ajuste apenas as regiões em que a realidade divergiu da tabela.",
                        },
                    ]}
                />
                <div className="overflow-x-auto rounded-2xl border border-gray-200 bg-white">
                    <table className="w-full text-left text-sm">
                        <caption className="px-3 py-3 text-left font-semibold text-gray-950 sm:px-4">
                            Exemplo de tabela de taxas de entrega por bairro
                        </caption>
                        <thead className="border-y border-gray-200 bg-gray-50 text-gray-900">
                            <tr>
                                <th scope="col" className="p-3 sm:p-4">Bairro</th>
                                <th scope="col" className="p-3 sm:p-4">Prazo</th>
                                <th scope="col" className="p-3 sm:p-4">Taxa</th>
                            </tr>
                        </thead>
                        <tbody className="divide-y divide-gray-200 text-gray-600">
                            {[
                                ["Centro", "30 min", "R$ 4"],
                                ["Jardim Paulista", "40 min", "R$ 7"],
                                ["Vila Nova", "50 min", "R$ 10"],
                            ].map(([bairro, prazo, taxa]) => (
                                <tr key={bairro}>
                                    <th scope="row" className="p-3 font-medium text-gray-900 sm:p-4">{bairro}</th>
                                    <td className="whitespace-nowrap p-3 sm:p-4">{prazo}</td>
                                    <td className="whitespace-nowrap p-3 sm:p-4">{taxa}</td>
                                </tr>
                            ))}
                        </tbody>
                    </table>
                </div>
                <p>Para montar sua tabela, preencha uma linha por bairro com os custos e tempos da sua operação.</p>
            </BlogSection>

            <BlogSection
                id="bairro-ou-km"
                title="Taxa por bairro ou taxa por quilômetro: qual escolher?"
            >
                <div className="grid gap-4 md:grid-cols-2">
                    <div className="rounded-2xl border border-gray-200 bg-white p-5">
                        <h3 className="font-bold text-gray-950">Entrega por Bairro</h3>
                        <p className="mt-2 text-sm leading-6 text-gray-600">
                            Faz sentido quando o restaurante atende regiões conhecidas,
                            quer uma tabela previsível e já sabe que bairros parecidos em
                            quilômetros podem ter custos diferentes na prática.
                        </p>
                    </div>
                    <div className="rounded-2xl border border-gray-200 bg-white p-5">
                        <h3 className="font-bold text-gray-950">Entrega por KM</h3>
                        <p className="mt-2 text-sm leading-6 text-gray-600">
                            É útil quando os endereços variam muito e a distância é uma
                            boa aproximação do custo da entrega. A regra muda conforme a
                            faixa de quilômetros configurada.
                        </p>
                    </div>
                </div>
                <p>
                    Não existe um modelo universalmente melhor. O importante é que a
                    cobrança represente a operação real e seja fácil de explicar para
                    quem administra o delivery.
                </p>
            </BlogSection>

            <BlogSection
                id="como-configurar"
                title="Como configurar taxa de entrega por bairro no iMenu"
            >
                <p>
                    No iMenu, a escolha fica em <Link href="/painel/tempo-e-taxa" className="font-semibold text-brand underline">Tempo e Taxa</Link>. O
                    restaurante pode usar <strong>Entrega por KM</strong> ou
                    <strong> Entrega por Bairro</strong>. Ao selecionar o modo por
                    bairro, cada regra recebe as informações necessárias para o
                    checkout calcular o valor correto.
                </p>
                <BlogChecklist
                    items={[
                        "Informe o nome do bairro atendido",
                        "Use cidade e UF para evitar conflito entre bairros com o mesmo nome",
                        "Defina o tempo estimado daquela região",
                        "Defina a taxa de entrega em reais",
                        "Cadastre pelo menos um bairro válido para ativar o modo",
                        "Faça um pedido de teste com endereço de uma região cadastrada",
                    ]}
                />
                <p>
                    O cardápio público também passa a usar as taxas dos bairros para
                    representar a faixa de entrega quando esse é o modo ativo. Assim,
                    o valor apresentado ao cliente acompanha a configuração realmente
                    usada no checkout.
                </p>
            </BlogSection>

            <BlogSection
                id="endereco"
                title="Como o iMenu identifica o bairro do endereço"
            >
                <p>
                    O checkout usa o bairro informado no endereço e procura uma regra
                    correspondente. Para reduzir erros simples de digitação, o iMenu
                    normaliza diferenças de maiúsculas e minúsculas, acentos e algumas
                    abreviações comuns, como <strong>Jd</strong> para Jardim,
                    <strong> Vl</strong> para Vila e <strong>Pq</strong> para Parque.
                </p>
                <p>
                    Quando cidade e UF estão cadastradas na regra, elas também entram
                    na validação. Isso evita aplicar a taxa de um bairro homônimo que
                    pertence a outro município ou estado.
                </p>
                <BlogCallout
                    title="Bairro não encontrado não deve virar taxa aleatória"
                    variant="warning"
                >
                    Se o endereço não corresponder a uma região configurada, o mais
                    seguro é corrigir o bairro antes de finalizar. No modo por bairro,
                    o iMenu pode orientar o cliente a verificar se o nome foi escrito
                    corretamente.
                </BlogCallout>
            </BlogSection>

            <BlogSection
                id="frete-gratis"
                title="Combine taxa por bairro com promoções de entrega grátis"
            >
                <p>
                    Ter uma tabela correta não impede o restaurante de usar frete como
                    ferramenta comercial. A diferença é que a promoção passa a ser uma
                    decisão consciente, em vez de esconder o custo real da operação.
                </p>
                <p>
                    Um restaurante pode manter R$ 5, R$ 7 e R$ 10 para três regiões
                    diferentes e, ao mesmo tempo, criar uma campanha como
                    <strong> entrega grátis aos domingos em pedidos a partir de R$ 60</strong>.
                    Quando a condição é cumprida, a promoção remove a entrega; fora
                    dela, a tabela normal continua valendo.
                </p>
                <BlogCallout title="Use frete grátis com objetivo" variant="tip">
                    Se a meta é aumentar ticket médio, vincule o benefício a um valor
                    mínimo que faça sentido para a sua margem em vez de liberar entrega
                    grátis para qualquer pedido.
                </BlogCallout>
            </BlogSection>

            <BlogSection
                id="erros"
                title="Erros comuns ao montar a tabela de entrega por bairro"
            >
                <BlogSubheading>Cobrar o mesmo valor em regiões muito diferentes</BlogSubheading>
                <p>
                    A simplicidade é boa, mas uma taxa única pode fazer bairros baratos
                    subsidiarem bairros caros. Separe regiões quando a diferença de
                    custo for material.
                </p>
                <BlogSubheading>Copiar o concorrente sem conhecer o próprio custo</BlogSubheading>
                <p>
                    O concorrente pode ter outro ponto de saída, outro acordo com
                    entregadores e outro ticket médio. Use o mercado como referência,
                    não como planilha de custos.
                </p>
                <BlogSubheading>Prometer o mesmo prazo para todos os bairros</BlogSubheading>
                <p>
                    Taxa e tempo devem conversar. Se uma região exige deslocamento
                    maior, o prazo estimado também precisa refletir isso.
                </p>
                <BlogSubheading>Não testar o endereço antes de divulgar</BlogSubheading>
                <p>
                    Faça pedidos de teste para bairros cadastrados e não cadastrados.
                    O cliente deve receber a taxa esperada e uma mensagem clara quando
                    o endereço não estiver coberto pela configuração.
                </p>
            </BlogSection>
        </BlogArticle>
    );
}
