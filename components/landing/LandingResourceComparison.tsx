"use client";

import { useId, useRef, useState, type HTMLAttributes, type ReactNode } from "react";
import { Check, Clock, Crown, ExternalLink, Info, Search, X } from "lucide-react";
import { PanelIcon } from "@/components/ui/PanelIcon";
import Badge from "@/components/ui/Badge";
import DataTable from "@/components/ui/DataTable";
import Tooltip from "@/components/ui/Tooltip";
import { CollapsibleChevron } from "@/components/ui/CollapsibleSection";
import Input from "@/components/ui/Input";

type ResourceRow = readonly [string, string, string];
type ResourceSection = { title: string; categoryTitle?: string; imenu?: string; competitor?: string; rows: readonly ResourceRow[] };
type ComparisonRow = { key: string; title: string; category: string; imenu?: string; competitor?: string; section: boolean };

const RESOURCE_SECTIONS: readonly ResourceSection[] = [
    {
        title: "Cardápio Digital Ilimitado",
        categoryTitle: "Cardápio Digital",
        imenu: "check",
        competitor: "limited",
        rows: [
            ["Pedidos ilimitados", "checkOnly", "limited"],
            ["Zero Taxas", "zeroFees", "taxed"],
            ["Scanear cardápio com IA", "Grátis", "limited"],
            ["Fotos em Alta qualidade", "check", "limited"],
            ["Vídeos e múltiplas fotos por item no cardápio", "iMenu Plus", "limited"],
            ["Horários de exibição por item do cardápio", "check", "limited"],
            ["Cardápio com Tema Escuro", "iMenu Plus", "limited"],
            ["Cores do cardápio", "iMenu Plus", "-"],
            ["Aplicativo para celular", "check", "limited"],
            ["Impressão dos pedidos", "check", "limited"],
            ["Seu domínio customizado", "check", "limited"],
            ["SEO (automático, mais vendas)", "check", "limited"],
            ["Identidade visual personalizada", "check", "limited"],
            ["Sem marca d'água", "check", "limited"],
            ["Painel para Garçom e Motoboy", "check", "limited"],
            ["Download Cardápio em PDF", "iMenu Plus", "limited"],
        ],
    },
    {
        title: "Pedidos e Delivery",
        rows: [
            ["Robô WhatsApp", "check", "limited"],
            ["Robô WhatsApp mais inteligênte com IA", "iMenu Plus", "limited"],
            ["Alta conversão", "check", "limited"],
            ["Cliente acompanha pedido", "tracking", "limited"],
            ["Agendamento de pedido", "check", "limited"],
            ['Modo "Só trabalho com Encomendas"', "check", "limited"],
            ["Recomendação de Produtos no carrinho (Manual)", "check", "limited"],
            ["Notificações de pedidos", "notification", "limited"],
            ["Atualizar cliente sobre status do pedido via WhatsApp Automaticamente", "plusLink", "limited"],
            ["Recomendação de Produtos no carrinho (Automática)", "iMenu Plus", "limited"],
        ],
    },
    {
        title: "Operação e CRM",
        rows: [
            ["CRM", "check", "limited"],
            ["Inbox Omnichannel: Central de Conversas com IA", "iMenu Plus", "limited"],
            ["Rastreio de hábitos de consumo com IA", "iMenu Plus", "limited"],
            ["Gestor de pedidos (balcão)", "check", "limited"],
            ["Suporte humanizado", "support", "limited"],
            ["Painel Financeiro", "check", "limited"],
            ["Notas Fiscais Ilimitadas", "iMenu Plus", "limited"],
            ["Fechamento de Caixa (entradas e retiradas)", "check", "limited"],
            ["QR Code na mesa", "Grátis", "limited"],
            ["Painel do Garçom", "Grátis", "limited"],
            ["Bugs Corrigidos em 1 dia útil", "check", "limited"],
            ["Modo Vitrine (cardápio sem pedidos)", "check", "limited"],
            ["Dividir Pizza em vários sabores", "check", "limited"],
            ["Solicitação de integrações e funcionalidades", "iMenu Plus", "limited"],
            ["API Aberta", "development", "-"],
        ],
    },
    {
        title: "Marketing e Analytics",
        rows: [
            ["Promoções Avançadas", "check", "limited"],
            ["Cupons de desconto", "check", "limited"],
            ["Fidelidade", "check", "limited"],
            ["Google Analytics Integrado", "check", "limited"],
            ["Pixel Meta (Facebook/Instagram) Integrado", "check", "limited"],
            ["Relatórios e Analytics", "analyticsDetails", "limited"],
            ["Link para WhatsApp e redes", "check", "limited"],
            ["Mensagens de Marketing Automáticas", "iMenu Plus", "limited"],
            ["Planilha de pedidos", "iMenu Plus", "-"],
        ],
    },
    {
        title: "Inteligência Artificial",
        rows: [
            ["Assistente IA: para Melhorar o Cardápio", "assistantLimited", "limited"],
            ["Análise avançada com IA", "iMenu Plus", "limited"],
            ["Geração de imagens com IA", "assistantLimited", "limited"],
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
                        {section.rows.map(([feature, imenu, competitor]) => (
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

function comparisonRows(section: ResourceSection, includeHeading: boolean): ComparisonRow[] {
    return [
        ...(includeHeading ? [{ key: section.title, title: section.title, category: section.title, imenu: section.imenu, competitor: section.competitor, section: true }] : []),
        ...section.rows.map(([title, imenu, competitor]) => ({ key: section.title + ":" + title, title, category: section.title, imenu, competitor, section: false })),
    ];
}

function ResourceDataTable({ rows, rowAttributes, sectionContent }: {
    rows: ComparisonRow[];
    rowAttributes?: (row: ComparisonRow) => Pick<HTMLAttributes<HTMLTableRowElement>, "id" | "hidden">;
    sectionContent?: (row: ComparisonRow) => ReactNode;
}) {
    return (
        <DataTable
            rows={rows}
            rowKey={(row) => row.key}
            rowVariant={(row) => row.section ? "section" : "default"}
            rowAttributes={rowAttributes}
            sectionContent={sectionContent}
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
                    header: <img src="/logos/CombinationMarkLogo_Black.png" alt="iMenu" className="w-18 opacity-70 min-[1400px]:w-20 2xl:w-24" />,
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

function matchingSections(query: string) {
    const terms = normalizeSearch(query).split(/\s+/).filter(Boolean);
    return RESOURCE_SECTIONS.map(section => ({
        title: section.title,
        categoryTitle: section.categoryTitle ?? section.title,
        // Preserve the availability of the first category as its own comparison row.
        rows: comparisonRows(section, Boolean(section.imenu || section.competitor)).map(row =>
            row.section ? { ...row, key: row.key + ":overview", section: false } : row
        ).filter(row => {
            const text = normalizeSearch((section.categoryTitle ?? section.title) + " " + row.title);
            return terms.every(term => term.length > 2 ? text.includes(term) : text.split(" ").some(word => word.startsWith(term)));
        }),
    })).filter(section => section.rows.length > 0);
}

export function LandingSearchableResourceComparison() {
    const id = useId();
    const searchInput = useRef<HTMLInputElement>(null);
    const [query, setQuery] = useState("");
    const [expanded, setExpanded] = useState<string[]>([]);
    const sections = matchingSections(query);
    const searching = Boolean(normalizeSearch(query));
    const matchingCount = sections.reduce((count, section) => count + section.rows.length, 0);
    const rows: ComparisonRow[] = sections.flatMap(section => [
        { key: section.title + ":category", title: section.categoryTitle, category: section.title, section: true },
        ...section.rows,
    ]);
    const rowsByCategory = new Map(sections.map(section => [section.title, section.rows]));
    const rowId = (row: ComparisonRow) => `${id}-${encodeURIComponent(row.key)}`;

    function search(value: string) {
        setQuery(value);
        setExpanded(normalizeSearch(value) ? matchingSections(value).map(section => section.title) : []);
    }

    function toggleCategory(title: string) {
        setExpanded(previous => previous.includes(title) ? previous.filter(value => value !== title) : [...previous, title]);
    }

    return (
        <>
            <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <h3 className="text-xl font-bold tracking-tight sm:text-2xl">Compare todos os recursos</h3>
                <div className="w-full sm:max-w-xs">
                    <Input ref={searchInput} type="search" aria-label="Buscar recurso" placeholder="Buscar recurso..." spellCheck={false}
                        icon={<PanelIcon icon={Search} iconSize={18} aria-hidden="true" />}
                        className="!min-h-11 !py-2 !text-base"
                        value={query} onChange={event => search(event.target.value)}
                        onClear={() => { search(""); searchInput.current?.focus(); }} />
                </div>
            </div>
            {searching && matchingCount > 0 && <p role="status" className="mb-3 text-sm text-[color:var(--panel-muted)]">
                {matchingCount} {matchingCount === 1 ? "recurso encontrado" : "recursos encontrados"}
            </p>}
            {matchingCount === 0 ? (
                <p role="status" className="rounded-[10px] border border-[var(--panel-border)] p-5 text-center text-sm text-[color:var(--panel-muted)]">Nenhum recurso encontrado.</p>
            ) : (
                <div className="landing-resource-table min-w-0">
                    <ResourceDataTable rows={rows}
                        rowAttributes={row => ({ id: rowId(row), hidden: !row.section && !expanded.includes(row.category) })}
                        sectionContent={row => {
                            const categoryRows = rowsByCategory.get(row.category) ?? [];
                            const open = expanded.includes(row.category);
                            return <button type="button" data-resource-section="" aria-expanded={open}
                                aria-controls={categoryRows.map(rowId).join(" ")}
                                onClick={() => toggleCategory(row.category)}
                                className="flex min-h-11 w-full min-w-0 cursor-pointer items-center justify-between gap-3 px-4 py-3 text-left max-sm:px-1.5 focus-visible:rounded focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand">
                                <span className="flex min-w-0 flex-wrap items-baseline gap-x-2 gap-y-1">
                                    <span className="font-semibold">{row.title}</span>
                                    <span className="text-xs font-normal text-[color:var(--panel-muted)]">{" "}{categoryRows.length} {categoryRows.length === 1 ? "recurso" : "recursos"}</span>
                                </span>
                                <CollapsibleChevron expanded={open} size="md" className="text-[color:var(--panel-muted)]" />
                            </button>;
                        }} />
                </div>
            )}
        </>
    );
}
