"use client";

import { useRef, useState } from "react";
import { Check, Clock, Crown, ExternalLink, Info, Search, X } from "lucide-react";
import { PanelIcon } from "@/components/ui/PanelIcon";
import Badge from "@/components/ui/Badge";
import DataTable from "@/components/ui/DataTable";
import Tooltip from "@/components/ui/Tooltip";
import { CollapsibleChevron, CollapsibleContent, useCollapsible } from "@/components/ui/CollapsibleSection";
import Input from "@/components/ui/Input";

type ResourceRow = readonly [title: string, imenu: string, competitor: string, description: string, catalog?: { only?: true; availability?: "plus" }];
type ResourceSection = { title: string; catalogTitle?: string; description?: string; imenu?: string; competitor?: string; rows: readonly ResourceRow[] };
type ComparisonRow = { key: string; title: string; description?: string; sourceTitle?: string; imenu?: string; competitor?: string; section: boolean; catalogAvailability?: "plus" };

const RESOURCE_SECTIONS: readonly ResourceSection[] = [
    {
        title: "Cardápio Digital Ilimitado",
        catalogTitle: "Cardápio Digital Grátis",
        description: "Monte seu cardápio online com categorias, itens e adicionais.",
        imenu: "check",
        competitor: "limited",
        rows: [
            ["Pedidos ilimitados", "checkOnly", "limited", "Receba quantos pedidos quiser, todos os dias."],
            ["Zero Taxas", "zeroFees", "taxed", "Venda sem comissão por pedido do iMenu. O Pix Online tem taxa de processamento de 0,99%."],
            ["Scanear cardápio com IA", "Grátis", "limited", "Importe fotos, PDFs ou links e transforme seu cardápio em um catálogo digital."],
            ["Fotos em Alta qualidade", "check", "limited", "Mostre cada produto com uma foto de alta qualidade."],
            ["Vídeos e múltiplas fotos por item no cardápio", "iMenu Plus", "limited", "Adicione até três mídias por item, incluindo um vídeo."],
            ["Horários de exibição por item do cardápio", "check", "limited", "Defina os dias e horários em que cada item aparece."],
            ["Controle de estoque", "check", "-", "Atualize o estoque automaticamente a cada pedido e evite vender produtos esgotados.", { only: true }],
            ["Cardápio com Tema Escuro", "iMenu Plus", "limited", "Personalize a aparência do cardápio com o tema escuro."],
            ["Cores do cardápio", "iMenu Plus", "-", "Use as cores de destaque da sua marca no cardápio."],
            ["Aplicativo para celular", "check", "limited", "Acesse o painel do restaurante pelo celular."],
            ["Impressão dos pedidos", "check", "limited", "Imprima pedidos e comandas para organizar o preparo."],
            ["Seu domínio customizado", "check", "limited", "Use um endereço com a marca do seu restaurante para abrir o cardápio."],
            ["SEO (automático, mais vendas)", "check", "limited", "Conte com páginas preparadas para os mecanismos de busca."],
            ["Identidade visual personalizada", "check", "limited", "Personalize a capa, o logo e as informações da sua loja."],
            ["Sem marca d'água", "check", "limited", "Remova a assinatura do iMenu no rodapé do cardápio.", { availability: "plus" }],
            ["Painel para Garçom e Motoboy", "check", "limited", "Organize o atendimento das mesas e acompanhe as entregas."],
            ["Download Cardápio em PDF", "iMenu Plus", "limited", "Baixe seu cardápio em PDF para imprimir ou compartilhar."],
        ],
    },
    {
        title: "Pedidos e Delivery",
        rows: [
            ["Robô WhatsApp", "check", "limited", "Automatize respostas comuns e encaminhe seus clientes para o cardápio."],
            ["Robô WhatsApp mais inteligênte com IA", "iMenu Plus", "limited", "Converse com clientes, responda dúvidas e finalize pedidos pelo WhatsApp com IA."],
            ["Alta conversão", "check", "limited", "Facilite a compra com um fluxo de pedidos pensado para o celular."],
            ["Pix Online com confirmação automática", "check", "-", "Receba o Pix diretamente pelo cardápio. Taxa de processamento de 0,99% por pedido.", { only: true }],
            ["Taxa de entrega por KM ou bairro", "check", "-", "Defina valores e prazos de entrega por distância ou por bairro.", { only: true }],
            ["Modo cidade com CEP único", "check", "-", "Receba pedidos sem exigir CEP, com taxa por bairro e ponto de referência.", { only: true }],
            ["Cliente acompanha pedido", "tracking", "limited", "O cliente consulta o andamento na página do pedido e pelo WhatsApp."],
            ["Agendamento de pedido", "check", "limited", "Permita que o cliente escolha um dia e horário futuro para o pedido."],
            ['Modo "Só trabalho com Encomendas"', "check", "limited", "Receba encomendas com antecedência, nos horários definidos pela loja."],
            ["Recomendação de Produtos no carrinho (Manual)", "check", "limited", "Escolha quais produtos recomendar junto ao pedido."],
            ["Notificações de pedidos", "notification", "limited", "Acompanhe notificações de novos pedidos no painel e pelo WhatsApp."],
            ["Aceite automático de pedidos", "check", "-", "Inicie o preparo automaticamente sem precisar aceitar cada pedido.", { only: true }],
            ["Atualizar cliente sobre status do pedido via WhatsApp Automaticamente", "plusLink", "limited", "Envie atualizações automáticas do pedido pelo WhatsApp com mensagens personalizáveis."],
            ["Recomendação de Produtos no carrinho (Automática)", "iMenu Plus", "limited", "Sugira automaticamente produtos que combinam com o pedido."],
        ],
    },
    {
        title: "Operação e CRM",
        rows: [
            ["CRM", "check", "limited", "Organize seus clientes e consulte o histórico de pedidos."],
            ["Inbox Omnichannel: Central de Conversas com IA", "iMenu Plus", "limited", "Centralize as conversas no WhatsApp e alterne entre o robô e o atendimento humano."],
            ["Rastreio de hábitos de consumo com IA", "iMenu Plus", "limited", "Identifique hábitos de compra para incentivar novos pedidos."],
            ["Gestor de pedidos (balcão)", "check", "limited", "Registre vendas presenciais e gerencie os pedidos em um só painel."],
            ["Impressão automática de pedidos", "check", "-", "Envie os pedidos automaticamente para a impressora da cozinha.", { only: true }],
            ["Comanda customizável", "check", "-", "Customize os campos, ordem, tamanho e mensagens na sua comanda!", { only: true }],
            ["Suporte humanizado", "support", "limited", "Fale com nossa equipe de suporte todos os dias."],
            ["Painel Financeiro", "check", "limited", "Acompanhe o faturamento e os indicadores de vendas do restaurante."],
            ["Rastreio de clientes", "check", "-", "Analytics sobre comportamento do cliente no seu cardápio digital.", { only: true }],
            ["Notas Fiscais Ilimitadas", "iMenu Plus", "limited", "Emita NFC-e automaticamente quando seu restaurante atende aos requisitos fiscais."],
            ["Fechamento de Caixa (entradas e retiradas)", "check", "limited", "Controle entradas, retiradas e o fechamento do caixa."],
            ["QR Code na mesa", "Grátis", "limited", "Permita que os clientes abram o cardápio e façam pedidos pela mesa."],
            ["QR Code de mesa personalizável", "check", "-", "Personalize o visual dos QR Codes das mesas e baixe os arquivos para impressão.", { only: true }],
            ["Painel do Garçom", "Grátis", "limited", "Sua equipe lança e acompanha os pedidos das mesas pelo painel."],
            ["Bugs Corrigidos em 1 dia útil", "check", "limited", "Reporte falhas à nossa equipe para agilizar a correção."],
            ["Modo Vitrine (cardápio sem pedidos)", "check", "limited", "Exiba seus produtos como catálogo digital, sem receber pedidos."],
            ["Dividir Pizza em vários sabores", "check", "limited", "Configure tamanhos, divisão de sabores e adicionais para as pizzas."],
            ["Solicitação de integrações e funcionalidades", "iMenu Plus", "limited", "Solicite integrações e novas funcionalidades pelo atendimento exclusivo."],
            ["API Aberta", "development", "-", "Integração de sistemas externos ao iMenu."],
        ],
    },
    {
        title: "Marketing e Analytics",
        rows: [
            ["Promoções Avançadas", "check", "limited", "Crie ofertas e promoções para incentivar novos pedidos."],
            ["Cupons de desconto", "check", "limited", "Ofereça cupons com regras de desconto personalizadas."],
            ["Fidelidade", "check", "limited", "Recompense os clientes que voltam a comprar no seu restaurante."],
            ["Google Analytics Integrado", "check", "limited", "Conecte o Google Analytics para acompanhar os acessos ao cardápio."],
            ["Google Tag Manager e Google Ads", "check", "-", "Conecte suas tags ao cardápio para acompanhar campanhas e conversões.", { only: true }],
            ["Pixel Meta (Facebook/Instagram) Integrado", "check", "limited", "Acompanhe eventos e conversões do cardápio com o Pixel e a API de Conversões da Meta."],
            ["Relatórios e Analytics", "analyticsDetails", "limited", "Analise cliques, visualizações, valor médio do carrinho e origem dos acessos."],
            ["Link para WhatsApp e redes", "check", "limited", "Adicione seus canais de contato e redes sociais ao cardápio."],
            ["Mensagens de Marketing Automáticas", "iMenu Plus", "limited", "Recupere carrinhos e reative clientes com mensagens automáticas no WhatsApp."],
            ["Planilha de pedidos", "iMenu Plus", "-", "Exporte seus pedidos para uma planilha personalizável."],
        ],
    },
    {
        title: "Inteligência Artificial",
        rows: [
            ["Assistente IA: para Melhorar o Cardápio", "assistantLimited", "limited", "Converse com a IA, melhore descrições e aplique sugestões no cardápio."],
            ["Análise avançada com IA", "iMenu Plus", "limited", "Analise seu cardápio e suas vendas e aplique recomendações de IA em 1 clique."],
            ["Geração de imagens com IA", "assistantLimited", "limited", "Crie imagens dos produtos com a IA do iMenu."],
            ["Edição em lote com IA", "assistantLimited", "-", "Altere preços, descrições e outros dados de vários produtos de uma só vez.", { only: true }],
        ],
    },
];

function ResourceAvailabilityLabel({ kind, label }: { kind: "free" | "limited" | "taxed"; label?: string }) {
    const free = kind === "free";

    return (
        <Badge variant={free ? "success" : "danger"} icon={free ? Check : X} className="max-w-full whitespace-normal text-center">
            {label ?? (free ? "Grátis" : kind === "taxed" ? "Pago ou taxado" : "Pago ou limitado")}
        </Badge>
    );
}

function ResourceImenuValue({ value }: { value?: string }) {
    if (!value) return null;

    if (value === "check" || value === "checkOnly" || value === "Grátis") {
        return <ResourceAvailabilityLabel kind="free" />;
    }
    if (value === "zeroFees") {
        return (
            <Tooltip text="Sem taxa por transação. O Pix Online tem taxa de 0,99% por pedido." showOnClick>
                <button type="button" aria-label="Detalhes da taxa do Pix Online" className="cursor-help">
                    <Badge variant="success" icon={Check}>
                        Grátis
                        <PanelIcon icon={Info} iconSize={13} className="shrink-0" aria-hidden="true" />
                    </Badge>
                </button>
            </Tooltip>
        );
    }
    if (value === "tracking") return <ResourceAvailabilityLabel kind="free" label="Grátis (Página e WhatsApp)" />;
    if (value === "notification") return <ResourceAvailabilityLabel kind="free" label="No seu e do cliente (WhatsApp/Painel)" />;
    if (value === "support") return <ResourceAvailabilityLabel kind="free" label="Todos os dias" />;
    if (value === "analyticsDetails") return <ResourceAvailabilityLabel kind="free" label="Cliques, visualizações do cardápio, valor médio do carrinho e origem dos acessos" />;
    if (value === "assistantLimited") return <ResourceAvailabilityLabel kind="free" label="Grátis, com limites" />;
    if (value === "plusLink" || value === "iMenu Plus") {
        return (
            <a href="#planos" className="inline-flex rounded-full focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand" aria-label="Conhecer o iMenu Plus">
                <Badge variant="brand" icon={Crown}>
                    iMenu Plus
                    <PanelIcon icon={ExternalLink} iconSize={12} aria-hidden="true" />
                </Badge>
            </a>
        );
    }
    if (value === "development") {
        return (
            <Tooltip text="Funcionalidade em desenvolvimento." color="bg-orange" showOnClick>
                <span role="img" aria-label="Em desenvolvimento" className="inline-flex cursor-help items-center justify-center">
                    <PanelIcon icon={Clock} className="text-orange" aria-hidden="true" />
                </span>
            </Tooltip>
        );
    }
    return value;
}

function ResourceCompetitorValue({ value }: { value?: string }) {
    if (value === "limited") return <ResourceAvailabilityLabel kind="limited" />;
    if (value === "taxed") return <ResourceAvailabilityLabel kind="taxed" />;
    return value ?? null;
}

export function LandingResourceComparisonList() {
    return (
        <div className="space-y-5 border-t border-[var(--panel-border)] px-4 py-5">
            {RESOURCE_SECTIONS.map((section) => (
                <section key={section.title}>
                    <h4 className="text-sm font-semibold text-[color:var(--panel-text)]">{section.title}</h4>
                    {(section.imenu || section.competitor) && (
                        <div className="mt-2 grid grid-cols-2 gap-3 rounded-lg bg-[var(--panel-background)] p-3">
                            <div className="min-w-0">
                                <p className="mb-1 text-xs text-[color:var(--panel-muted)]">iMenu</p>
                                <ResourceImenuValue value={section.imenu} />
                            </div>
                            <div className="min-w-0">
                                <p className="mb-1 text-xs text-[color:var(--panel-muted)]">Concorrentes</p>
                                <ResourceCompetitorValue value={section.competitor} />
                            </div>
                        </div>
                    )}
                    <ul className="mt-2 divide-y divide-[var(--panel-border)]">
                        {section.rows.filter(row => !row[4]?.only).map(([feature, imenu, competitor]) => (
                            <li key={feature} className="py-3">
                                <p className="text-sm font-medium leading-5 text-[color:var(--panel-text)]">{feature}</p>
                                <div className="mt-2 grid grid-cols-2 gap-3">
                                    <div className="min-w-0">
                                        <p className="mb-1 text-xs text-[color:var(--panel-muted)]">iMenu</p>
                                        <ResourceImenuValue value={imenu} />
                                    </div>
                                    <div className="min-w-0">
                                        <p className="mb-1 text-xs text-[color:var(--panel-muted)]">Concorrentes</p>
                                        <ResourceCompetitorValue value={competitor} />
                                    </div>
                                </div>
                            </li>
                        ))}
                    </ul>
                </section>
            ))}
        </div>
    );
}

function comparisonRows(section: ResourceSection, includeHeading: boolean, catalog = false): ComparisonRow[] {
    const title = catalog ? section.catalogTitle ?? section.title : section.title;
    return [
        ...(includeHeading ? [{ key: title, title, description: section.description, imenu: section.imenu, competitor: section.competitor, section: true }] : []),
        ...section.rows.filter(row => catalog || !row[4]?.only).map(([title, imenu, competitor, description, options]) => ({
            key: section.title + ":" + title, title, imenu, competitor, description, catalogAvailability: options?.availability, section: false,
        })),
    ];
}

function ResourceImenuLogo() {
    return <img src="/logos/CombinationMarkLogo_Black.png" alt="iMenu" className="w-18 opacity-70 min-[1400px]:w-20 2xl:w-24" />;
}

function ResourceDataTable({ rows }: { rows: ComparisonRow[] }) {
    return (
        <DataTable
            rows={rows}
            rowKey={(row) => row.key}
            rowVariant={(row) => row.section ? "section" : "default"}
            columns={[
                {
                    key: "feature",
                    label: "Recursos",
                    rowHeader: true,
                    className: "w-[30%]",
                    render: (row) => <span data-resource-section={row.section || undefined} className={row.section ? "font-semibold" : "block pl-4 font-normal"}>{row.title}</span>,
                },
                {
                    key: "imenu",
                    label: "iMenu",
                    header: <ResourceImenuLogo />,
                    className: "w-[33%] text-center",
                    render: (row) => <ResourceImenuValue value={row.imenu} />,
                },
                {
                    key: "competitor",
                    label: "Concorrentes",
                    className: "w-[37%] text-center",
                    render: (row) => <ResourceCompetitorValue value={row.competitor} />,
                },
            ]}
        />
    );
}

export function LandingResourceComparisonTable() {
    return <ResourceDataTable rows={RESOURCE_SECTIONS.flatMap(section => comparisonRows(section, true))} />;
}

function normalizeSearch(value: string) {
    return value.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase()
        .replace(/[^\p{L}\p{N}]+/gu, " ").trim();
}

const FREE_FEATURES_TITLE = "Grátis para sempre";
const catalogResources = new Map(RESOURCE_SECTIONS.flatMap(section => comparisonRows(section, Boolean(section.imenu || section.competitor), true)).map(row => [row.title, row]));

function catalogRow(sourceTitle: string, title = sourceTitle, description?: string): ComparisonRow {
    const resource = catalogResources.get(sourceTitle);
    if (!resource) throw new Error(`Unknown landing resource: ${sourceTitle}`);
    return { ...resource, title, sourceTitle, description: description ?? resource.description };
}

const catalogSections: { title: string; rows: ComparisonRow[]; comparison?: true }[] = [
    {
        title: FREE_FEATURES_TITLE,
        comparison: true,
        rows: [
            catalogRow("Cardápio Digital Grátis"),
            catalogRow("Pedidos ilimitados"),
            catalogRow("Zero Taxas"),
            catalogRow("Scanear cardápio com IA"),
        ],
    },
    {
        title: "Cardápio digital",
        rows: [
            catalogRow("Identidade visual personalizada", "Identidade visual personalizada", "Logo, capa, informações e muito mais!"),
            catalogRow("SEO (automático, mais vendas)", "SEO automático", "Seu cardápio aparece no Google automaticamente, em alta relevância!"),
            catalogRow("Fotos em Alta qualidade", "Fotos em alta qualidade", "Imagens de alta qualidade que não ficam borradas."),
            catalogRow("Controle de estoque"),
            catalogRow("Horários de exibição por item do cardápio", "Disponibilidade avançada", "Defina horários para loja, categoria e produtos."),
            catalogRow("Dividir Pizza em vários sabores", "Modo Pizza", "Configure tamanhos, sabores, adicionais e muito mais!"),
            catalogRow("Modo Vitrine (cardápio sem pedidos)", "Modo vitrine", "Exiba seu cardápio sem receber pedidos."),
            catalogRow("Seu domínio customizado", "Domínio próprio", "Use um endereço personalizado para seu cardápio."),
            catalogRow("Vídeos e múltiplas fotos por item no cardápio", "Vídeos e múltiplas fotos", "Adicione até três mídias por produto, incluindo um vídeo."),
            catalogRow("Cores do cardápio", "Cores personalizadas", "Adapte o cardápio à sua marca."),
            catalogRow("Cardápio com Tema Escuro", "Tema escuro", "Personalize a aparência do cardápio."),
            catalogRow("Sem marca d'água", "Remoção da marca d'água", "Exiba seu cardápio sem a marca d'água do iMenu."),
            catalogRow("Download Cardápio em PDF", "Cardápio em PDF", "Baixe, imprima e compartilhe seu cardápio."),
        ],
    },
    {
        title: "Pedidos e delivery",
        rows: [
            catalogRow("Alta conversão", "Checkout otimizado", "Compra rápida, prática e segura."),
            catalogRow("Pix Online com confirmação automática", "Pix Online automático", "Receba o Pix com confirmação de pagamento automática. Taxa de processamento de 0,99% por pedido."),
            catalogRow("Taxa de entrega por KM ou bairro"),
            catalogRow("Notificações de pedidos", "Notificações de pedidos", "Acompanhe novos pedidos no painel e WhatsApp."),
            catalogRow("Cliente acompanha pedido", "Acompanhamento de pedidos", "Clientes acompanham cada etapa do pedido, pelo site ou WhatsApp."),
            catalogRow("Agendamento de pedido", "Pedidos agendados", "Receba pedidos para datas e horários futuros."),
            catalogRow('Modo "Só trabalho com Encomendas"', "Modo encomendas", "Trabalhe com pedidos antecipados."),
            catalogRow("Painel para Garçom e Motoboy", "Painel do motoboy", "Organize as entregas e notifique os clientes."),
            catalogRow("Aceite automático de pedidos"),
            catalogRow("Modo cidade com CEP único", "Modo cidade com CEP único", "Solução para cidades com CEP único ou pequenas."),
        ],
    },
    {
        title: "WhatsApp e atendimento",
        rows: [
            catalogRow("Robô WhatsApp", "Robô WhatsApp Grátis", "Envia o cardápio, acompanha o pedido do cliente e mais!"),
            catalogRow("Robô WhatsApp mais inteligênte com IA", "Robô WhatsApp com IA", "Finaliza o pedido automaticamente pelo WhatsApp, além de conversar e tirar dúvidas dos clientes."),
            catalogRow("Inbox Omnichannel: Central de Conversas com IA", "Inbox Omnichannel", "Atenda o WhatsApp através do painel e gerencie as conversas."),
            catalogRow("Atualizar cliente sobre status do pedido via WhatsApp Automaticamente", "Atualizações automáticas de pedidos", "Envia notificações desde o aceite até a entrega."),
        ],
    },
    {
        title: "Inteligência artificial",
        rows: [
            catalogRow("Assistente IA: para Melhorar o Cardápio", "Assistente IA", "Converse com a IA, melhore descrições e configure seu cardápio com alterações em 1 clique."),
            catalogRow("Análise avançada com IA", "Vendas IA", "Analisa suas vendas, compara com mais de 4 mil restaurantes e sugere melhorias aplicáveis em 1 clique."),
            catalogRow("Geração de imagens com IA", "Geração de fotos com IA", "Crie fotos profissionais dos seus produtos e melhore as imagens que você já tem."),
            catalogRow("Edição em lote com IA"),
        ],
    },
    {
        title: "Mesas, balcão e caixa",
        rows: [
            catalogRow("QR Code na mesa", "QR Code nas mesas", "Receba pedidos na mesa! Personalize o visual dos QR codes."),
            catalogRow("Painel do Garçom", "Painel do garçom", "Painel completo para o garçom atender clientes."),
            catalogRow("Gestor de pedidos (balcão)", "Gestor de pedidos e balcão", "Registre pedidos no balcão e acompanhe todos os pedidos em tempo real."),
            catalogRow("Impressão automática de pedidos", "Impressão de pedidos completa", "Pedidos impressos automaticamente. Múltiplas vias e/ou impressoras suportadas. Painel completo para todo tipo de impressora."),
            catalogRow("Comanda customizável"),
            catalogRow("Fechamento de Caixa (entradas e retiradas)", "Fechamento de caixa", "Controle entradas, retiradas e fechamento."),
            catalogRow("Painel Financeiro", "Painel financeiro", "Painel completo com dados avançados para insights sobre o restaurante."),
            catalogRow("Rastreio de clientes"),
            catalogRow("Aplicativo para celular", "Aplicativo para celular", "Gerencie seu restaurante pelo celular."),
            catalogRow("Notas Fiscais Ilimitadas", "Notas fiscais ilimitadas", "Emissão de NFC-e ilimitada e automática."),
        ],
    },
    {
        title: "Marketing e fidelização",
        rows: [
            catalogRow("Promoções Avançadas", "Promoções avançadas", "Crie ofertas com regras, exiba no menu!"),
            catalogRow("Cupons de desconto", "Cupons de desconto", "Crie cupons e use o link que aplica o cupom automaticamente."),
            catalogRow("Fidelidade", "Programa de fidelidade", "Recompense clientes recorrentes."),
            catalogRow("CRM", "Cadastro de clientes (CRM)", "Consulta detalhada sobre clientes com histórico, hábitos e mais!"),
            catalogRow("Recomendação de Produtos no carrinho (Manual)", "Recomendação de produtos (upsell)", "Sugira adicionais no carrinho."),
            catalogRow("Recomendação de Produtos no carrinho (Automática)", "Recomendações automáticas de produtos (upsell)", "Produtos que mais vendem com o pedido sugeridos automaticamente com IA."),
            catalogRow("Rastreio de hábitos de consumo com IA", "Hábitos de consumo com IA", "Analisa o comportamento de compra dos clientes e envia mensagens de marketing com promoções opcionais."),
            catalogRow("Mensagens de Marketing Automáticas", "Marketing automático pelo WhatsApp", "Recupere carrinhos e reative clientes automaticamente."),
        ],
    },
    {
        title: "Relatórios, integrações e suporte",
        rows: [
            catalogRow("Relatórios e Analytics", "Relatórios de desempenho", "Analise acessos, cliques, valor médio do carrinho e origem dos acessos."),
            catalogRow("Google Analytics Integrado", "Google Analytics", "Conexão automática. Acompanhe o tráfego do cardápio."),
            catalogRow("Google Tag Manager e Google Ads"),
            catalogRow("Pixel Meta (Facebook/Instagram) Integrado", "Pixel da Meta", "Monitore eventos e conversões de campanhas do Facebook e Instagram com o Pixel e a API de Conversões da Meta automaticamente."),
            catalogRow("Suporte humanizado", "Suporte humanizado", "Fale com nossa equipe todos os dias, com solução de problemas imediata."),
            catalogRow("Planilha de pedidos", "Exportação de pedidos", "Gere planilhas em Excel personalizáveis."),
            catalogRow("Solicitação de integrações e funcionalidades", "Atendimento prioritário", "Requisite novas funções, integrações e recursos para o iMenu com implementação em até 3 dias úteis."),
        ],
    },
];

function matchingSections(query: string) {
    const terms = normalizeSearch(query).split(/\s+/).filter(Boolean);
    return catalogSections.map(section => ({
        ...section,
        rows: section.rows.filter(row => {
            const text = normalizeSearch([section.title, row.title, row.sourceTitle, row.description].join(" "));
            return terms.every(term => term.length > 2 ? text.includes(term) : text.split(" ").some(word => word.startsWith(term)));
        }),
    })).filter(section => section.rows.length > 0);
}

function ResourceAccess({ row }: { row: ComparisonRow }) {
    const value = row.catalogAvailability === "plus" ? "iMenu Plus" : row.imenu;
    if (!value) return null;
    if (value === "development") {
        return <Badge variant="neutral" className="max-w-full whitespace-normal text-center">Em desenvolvimento</Badge>;
    }
    if (value === "iMenu Plus" || value === "plusLink" || value === "assistantLimited") {
        return <ResourceImenuValue value={value} />;
    }
    return <ResourceAvailabilityLabel kind="free" />;
}

const catalogColumns = "grid grid-cols-[minmax(0,1fr)_7rem] gap-x-2 sm:grid-cols-[minmax(0,1fr)_minmax(8rem,22%)] sm:gap-x-0";
const comparisonColumns = "grid grid-cols-[37%_30%_33%] sm:grid-cols-[42%_26%_32%]";
const availabilityCell = "flex min-w-0 items-center justify-center text-center sm:border-l sm:border-[var(--panel-border)] sm:px-2 sm:py-2";
const categoryTrigger = "flex min-h-11 w-full min-w-0 cursor-pointer items-center justify-between gap-3 bg-[var(--panel-background)] px-4 py-2.5 text-left transition-colors hover:bg-[var(--panel-soft)] focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand";

function FreeFeatureComparison({ rows, open, onOpenChange }: {
    rows: ComparisonRow[];
    open: boolean;
    onOpenChange: (open: boolean) => void;
}) {
    const disclosure = useCollapsible({ open, onOpenChange });
    const header = useRef<HTMLDivElement>(null);
    const comparisonCell = "flex min-w-0 items-center justify-center border-l border-[var(--panel-border)] px-0.5 py-2 text-center sm:px-3";
    return (
        <section data-resource-category="comparison" aria-label="Comparação de recursos gratuitos">
            <CollapsibleContent id={`${disclosure.contentId}-collapsed`} expanded={!open} className="!duration-300 motion-reduce:!transition-none">
                <h4>
                    <button {...disclosure.triggerProps} className={categoryTrigger}
                        onClick={event => {
                            disclosure.setExpanded(true);
                            if (event.detail === 0) requestAnimationFrame(() => header.current?.focus({ preventScroll: true }));
                        }}>
                        <span className="text-sm font-semibold sm:text-base">Comparação com concorrentes</span>
                        <CollapsibleChevron expanded={false} size="md" className="text-[color:var(--panel-muted)]" />
                    </button>
                </h4>
            </CollapsibleContent>
            <CollapsibleContent id={disclosure.contentId} expanded={open} className="!duration-300 motion-reduce:!transition-none">
                <div ref={header} tabIndex={-1} className={comparisonColumns + " min-h-11 bg-[var(--panel-soft)] text-left text-xs font-medium text-[color:var(--panel-muted)] focus:outline-none"}>
                    <span className="flex min-w-0 items-center px-2 py-2 sm:px-4">Recursos</span>
                    <span className={comparisonCell}><ResourceImenuLogo /></span>
                    <span className={comparisonCell}>Concorrentes</span>
                </div>
                <ul className="border-t border-[var(--panel-border)]">
                    {rows.map(row => (
                        <li key={row.key} data-resource-item="" className={comparisonColumns + " even:bg-[var(--panel-background)]"}>
                            <strong className="flex min-w-0 items-center break-words px-2 py-2 text-[13px] font-semibold leading-5 sm:px-4 sm:text-sm">{row.title}</strong>
                            <div data-resource-access="" className={comparisonCell}><ResourceImenuValue value={row.imenu} /></div>
                            <div data-resource-competitor="" className={comparisonCell}><ResourceCompetitorValue value={row.competitor} /></div>
                        </li>
                    ))}
                </ul>
            </CollapsibleContent>
        </section>
    );
}

function ResourceCategory({ title, rows, open, onOpenChange }: {
    title: string;
    rows: ComparisonRow[];
    open: boolean;
    onOpenChange: (open: boolean) => void;
}) {
    const disclosure = useCollapsible({ open, onOpenChange });
    const previewVisibility = ["flex", "hidden sm:flex", "hidden lg:flex"];
    const countVisibility = ["inline sm:hidden", "hidden sm:inline lg:hidden", "hidden lg:inline"];
    return (
        <section data-resource-category="resources">
            <h4>
                <button {...disclosure.triggerProps} className={categoryTrigger}>
                    <span className="flex min-w-0 flex-1 flex-wrap items-center gap-x-3 gap-y-1.5">
                        <span className="text-sm font-semibold sm:text-base">{title}</span>
                        <span className="flex min-w-0 flex-wrap items-center gap-1.5 max-sm:basis-full sm:flex-1">
                            {rows.slice(0, 3).map((row, index) => (
                                <span key={row.key} data-resource-preview="" className={previewVisibility[index] + " min-w-0 max-w-full"}>
                                    <Badge variant="neutral" className="max-w-full whitespace-normal text-left">{row.title}</Badge>
                                </span>
                            ))}
                            {[1, 2, 3].map((shown, index) => rows.length > shown && (
                                <span key={shown} data-resource-more="" className={countVisibility[index] + " whitespace-nowrap text-xs text-[color:var(--panel-muted)]"}>
                                    e +{rows.length - shown} {rows.length - shown === 1 ? "recurso" : "recursos"}
                                </span>
                            ))}
                        </span>
                    </span>
                    <CollapsibleChevron expanded={open} size="md" className="text-[color:var(--panel-muted)]" />
                </button>
            </h4>
            <CollapsibleContent id={disclosure.contentId} expanded={open} className="!duration-300 motion-reduce:!transition-none">
                <ul className="border-t border-[var(--panel-border)]">
                    {rows.map(row => (
                        <li key={row.key} data-resource-item="" className={catalogColumns + " gap-y-1 px-4 py-2 even:bg-[var(--panel-background)] sm:gap-y-0 sm:p-0"}>
                            <div className="contents sm:block sm:min-w-0 sm:px-4 sm:py-2 lg:grid lg:grid-cols-[minmax(0,35fr)_minmax(0,65fr)] lg:items-center lg:gap-x-4">
                                <strong className="min-w-0 break-words text-sm font-semibold leading-5 sm:block max-sm:col-start-1 max-sm:row-start-1">{row.title}</strong>
                                <p className="min-w-0 text-sm leading-5 text-[color:var(--panel-muted)] max-sm:col-span-2 max-sm:row-start-2 sm:mt-0.5 lg:mt-0">
                                    {row.description}
                                </p>
                            </div>
                            <div data-resource-access="" className={availabilityCell + " max-sm:col-start-2 max-sm:row-start-1"}>
                                <ResourceAccess row={row} />
                            </div>
                        </li>
                    ))}
                </ul>
            </CollapsibleContent>
        </section>
    );
}

export function LandingSearchableResourceComparison() {
    const searchInput = useRef<HTMLInputElement>(null);
    const [query, setQuery] = useState("");
    const [expanded, setExpanded] = useState<string[]>([FREE_FEATURES_TITLE]);
    const sections = matchingSections(query);
    const searching = Boolean(normalizeSearch(query));
    const matchingCount = sections.reduce((count, section) => count + section.rows.length, 0);

    function search(value: string) {
        setQuery(value);
        setExpanded(normalizeSearch(value) ? matchingSections(value).map(section => section.title) : [FREE_FEATURES_TITLE]);
    }

    function toggleCategory(title: string, open: boolean) {
        setExpanded(previous => {
            if (open) {
                if (title === FREE_FEATURES_TITLE) return [FREE_FEATURES_TITLE];
                return [...previous.filter(value => value !== FREE_FEATURES_TITLE && value !== title), title];
            }
            const remaining = previous.filter(value => value !== title);
            return !searching && remaining.length === 0 ? [FREE_FEATURES_TITLE] : remaining;
        });
    }

    return (
        <>
            <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <h3 className="text-xl font-bold tracking-tight sm:text-2xl">Todos os recursos do iMenu</h3>
                <div className="w-full sm:w-[48%] sm:max-w-md">
                    <Input ref={searchInput} type="search" aria-label="Buscar recurso" placeholder="Buscar recurso..." spellCheck={false}
                        icon={<PanelIcon icon={Search} iconSize={18} aria-hidden="true" />}
                        className="!min-h-11 !py-2 !text-base"
                        value={query} onChange={event => search(event.target.value)}
                        onClear={() => { search(""); searchInput.current?.focus(); }} />
                </div>
            </div>
            {searching && matchingCount > 0 && <p role="status" className="sr-only">
                {matchingCount} {matchingCount === 1 ? "recurso encontrado" : "recursos encontrados"}
            </p>}
            {matchingCount === 0 ? (
                <p role="status" className="rounded-[10px] border border-[var(--panel-border)] p-5 text-center text-sm text-[color:var(--panel-muted)]">Nenhum recurso encontrado.</p>
            ) : (
                <div className="min-w-0 overflow-hidden rounded-[10px] border border-[var(--panel-border)] divide-y divide-[var(--panel-border)] [overflow-anchor:none]">
                    {sections.map(section => section.comparison ? (
                        <FreeFeatureComparison key={section.title} rows={section.rows}
                            open={expanded.includes(section.title)} onOpenChange={open => toggleCategory(section.title, open)} />
                    ) : (
                        <ResourceCategory key={section.title} title={section.title} rows={section.rows}
                            open={expanded.includes(section.title)} onOpenChange={open => toggleCategory(section.title, open)} />
                    ))}
                </div>
            )}
        </>
    );
}
