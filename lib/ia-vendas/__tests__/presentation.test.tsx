import { renderToStaticMarkup } from "react-dom/server";
import AnalysisReport from "@/components/restaurant-owner/ia-vendas/AnalysisReport";
import SalesMarkdown from "@/components/restaurant-owner/ia-vendas/SalesMarkdown";
import { ActionCard, ActionPreview, DataCard, PendingImageCard, imagePreviewProgress } from "@/components/restaurant-owner/ia-vendas/SalesWidgets";
import SalesAnalysisSuggestionCard from "@/components/restaurant-owner/ia-vendas/SalesAnalysisSuggestionCard";
import { SupportWhatsappBadge } from "@/components/common/SupportButton";
import { hasNestedReviewBatches, type Action } from "../types";
import { analysisPreview } from "../paywall";

jest.mock("@/components/restaurant-owner/ia-vendas/AnalysisReport.module.css", () => ({
  __esModule: true, default: new Proxy({}, { get: (_target, key) => String(key) }),
}));

jest.mock("next/navigation", () => ({
  useParams: () => ({}),
  usePathname: () => "/painel/ia-vendas",
  useRouter: () => ({ push: jest.fn() }),
}));

test("vacation review displays inclusive dates instead of JSON", () => {
  const proposal: Action = { ...action, operations: [{
    entity: "restaurants", kind: "update", id: "restaurant", label: "Loja",
    before: { vacation_period: null },
    values: { vacation_period: { startDate: "2099-12-24", endDate: "2099-12-26" } },
  }] };
  for (const compact of [true, false]) {
    const html = renderToStaticMarkup(<ActionCard action={proposal} refs={{}} disabled={false} onAction={jest.fn()} compact={compact} />);
    expect(html).toContain("Sem férias");
    expect(html).toContain("24/12/2099 a 26/12/2099");
    expect(html).not.toContain("startDate");
  }
});

const action: Action = {
  id: "proposal",
  restaurant_id: "restaurant",
  conversation_id: "analysis",
  title: "Ajustar as escolhas",
  reason: "Exigir a quantidade completa.",
  status: "pending",
  attempts: 0,
  created_at: "2026-10-02T22:22:56Z",
  operations: [{
    entity: "item_subcategories",
    kind: "update",
    id: "group",
    label: "Escolha os sabores",
    before: { min_select: 1 },
    values: { min_select: 5 },
  }],
};
test("image loading progress reaches 95% around nine seconds and waits at 99% until completion", () => {
  expect([0, 4500, 9000, 11500, 19000, 60000].map(imagePreviewProgress)).toEqual([0, 47, 95, 96, 99, 99]);
  const pending = renderToStaticMarkup(<PendingImageCard card={{ type: "image_pending", id: "photo", label: "Pizza" }} />);
  expect(pending).toContain('aria-valuenow="0"');
  expect(pending).toContain("Gerando imagem");
  expect(pending).toContain("animate-[shimmer_2s_infinite]");
  const failed = renderToStaticMarkup(<PendingImageCard card={{ type: "image_failed", id: "photo", label: "Pizza", error: "Peça uma nova prévia." }} />);
  expect(failed).toContain("Peça uma nova prévia.");
  expect(failed).not.toContain('role="progressbar"');
  const complete = renderToStaticMarkup(<ActionPreview action={{ ...action, operations: [], image: { generation_started_at: "2026-12-21T19:00:00Z", after: "https://example.com/photo.png" } }} />);
  expect(complete).not.toContain('role="progressbar"');
  expect(complete).not.toContain("animate-[shimmer_2s_infinite]");
});
test("loyalty previews show deadline changes and distinguish gradual and immediate closure", () => {
  const loyalty = (before: Record<string, unknown>, values: Record<string, unknown>) => ({ ...action, operations: [{ entity: "loyalty_programs", kind: "update" as const, id: "program", label: "Programa de fidelidade", before, values }] });
  const validity = renderToStaticMarkup(<ActionPreview action={loyalty({ completion_expiry_days: null, reward_expiry_days: 15 }, { completion_expiry_days: 30, reward_expiry_days: null })} />);
  expect(validity).toContain("Prazo para completar a meta");
  expect(validity).toContain("30 dias");
  expect(validity).toContain("15 dias");
  expect(validity).toContain("Sem prazo");
  const gradual = renderToStaticMarkup(<ActionPreview action={loyalty({ active: true, closing: false }, { active: true, closing: true })} />);
  expect(gradual).toContain("sem iniciar novos ciclos");
  const immediate = renderToStaticMarkup(<ActionPreview action={loyalty({ active: true, closing: false }, { active: false, closing: false })} />);
  expect(immediate).toContain("Desativar agora");
  expect(immediate).toContain("novos selos e resgates");
});
const potential = {
  available: true, cents: 2880, percent: 0.0058115, days: 28,
  formula: "Fórmula que repete a hipótese.",
  assumptions: "Se 10% dos pedidos acrescentarem uma bebida de R$ 6,00.",
  note: "É uma estimativa, não uma garantia.",
};
const props = {
  analyses: [], selected: { id: "run", result: { report: {
    headline: "Mais bebidas", summary: "Ofereça uma bebida no carrinho.",
    opportunities: [{
      id: "opportunity", title: "Ofereça uma bebida", explanation: "Há pedidos sem bebida.",
      impact: "medium", confidence: "medium", effort: "low", risk: "low",
      evidence: [{ detail: "Dado conferido" }], action_ids: [action.id],
    }],
    review_items: [{
      id: "review", title: "Confirme o frete", explanation: "Confira a taxa.",
      evidence: [], action_ids: [],
    }],
    potential_estimate: potential,
    benchmark_snapshot: { available: false, reason: "Ainda não há restaurantes suficientes.", method: "Método de comparação" },
    measurement_snapshot: { results: [{ before: { orders: 0 }, after: { orders: 0 } }], note: "Ainda não há vendas para comparar." },
    period: { start: "2026-09-04T12:00:00Z", end: "2026-10-02T12:00:00Z" },
  }}},
  actions: [action], refs: {}, disabled: false, loading: false, generating: false,
  status: "", onSelect: jest.fn(), onDiscuss: jest.fn(), onChat: jest.fn(), onHistory: jest.fn(),
  onAction: jest.fn(), onBatch: jest.fn(),
};

test("report leads with potential actions, then summary, opportunities, comparison and review", () => {
  const html = renderToStaticMarkup(<AnalysisReport {...props} />);
  const positions = [
    'aria-label="Potencial estimado"', 'aria-label="Resumo da IA"',
    'aria-label="Prioridades"', 'aria-label="Comparações"',
    "Pontos rápidos para revisão",
  ].map((label) => html.indexOf(label));
  expect(positions.every((position) => position >= 0)).toBe(true);
  expect(positions).toEqual([...positions].sort((a, b) => a - b));
  expect(html).toContain("Ainda não há restaurantes suficientes.");
  expect(html).not.toContain("Ainda não há vendas para comparar.");
  expect(html).not.toContain("Resultados das mudanças");
  expect(html).not.toContain("Ticket:");
  expect(html).not.toContain("oportunidades priorizadas");
  expect(html).toContain("O que seu restaurante pode ganhar em 4 semanas");
  expect(html).toContain('aria-label="Prioridades" class="opportunitiesCard"');
  expect(html).toContain("1 proposta pendente");
  expect(html).toContain('data-estimate-available="true"');
  expect(html).toContain('data-ui="badge" data-variant="success"');
  expect(html).toContain("Revisar e aplicar tudo");
  expect(html).toContain("Rejeitar todos");
  expect(html).toContain('data-ia-apply-ids="proposal"');
  expect(html).toContain('data-ia-apply-id="proposal"');
  expect(html).toContain("Conversar sobre a análise");
  expect(html).not.toContain("Potencial nas próximas 4 semanas");
  expect(html).toContain('aria-label="Pontos rápidos para revisão" class="review"');
  expect(html).not.toContain('<summary class="reviewSummary">');
  expect(html).toContain("Confirme o frete");
  expect(html).not.toContain("<p>Confirme o frete</p>");
});

test("few-order warning follows the selected report's order count", () => {
  function renderWithOrders(orders?: number) {
    const selected = { ...props.selected, result: { report: { ...props.selected.result.report, sales_snapshot: { orders } } } };
    return renderToStaticMarkup(<AnalysisReport {...props} selected={selected} readiness={{ completed_orders: 80, has_available_items: true, can_request: true }} />);
  }
  const warning = "Análise baseada em poucos pedidos";
  const html = renderWithOrders(9);
  expect(html).toContain(warning);
  expect(html).toContain('data-ui="badge" data-variant="danger"');
  expect(html).toContain('aria-label="Sobre análises com poucos pedidos"');
  expect(renderWithOrders(0)).toContain(warning);
  expect(renderWithOrders(10)).not.toContain(warning);
  expect(renderWithOrders()).not.toContain(warning);
});

test("completed report without opportunities keeps chat and does not offer unavailable bulk actions", () => {
  const selected = { ...props.selected, result: { report: { ...props.selected.result.report, opportunities: [], review_items: [], potential_estimate: { available: false, reason: "Sem dados suficientes." } } } };
  const html = renderToStaticMarkup(<AnalysisReport {...props} selected={selected} actions={[]} />);
  expect(html).toContain('data-estimate-available="false"');
  expect(html).toContain("Ainda sem estimativa");
  expect(html).toContain("Nenhuma proposta aguardando aprovação.");
  expect(html).toContain("Conversar sobre a análise");
  expect(html).not.toContain("Revisar e aplicar tudo");
  expect(html).not.toContain("Rejeitar todos");
});

test("free restaurant without analysis explains the analysis and iMenu Plus immediate access", () => {
  const html = renderToStaticMarkup(<AnalysisReport {...props} analyses={[]} selected={undefined} locked />);
  expect(html).toContain("Aumente o faturamento em 1 clique");
  expect(html).toContain("Sua análise ainda não foi liberada");
  expect(html.indexOf("Começar análise agora")).toBeLessThan(html.indexOf("Como funciona o acesso gratuito"));
  expect(html.indexOf("Começar análise agora")).toBeLessThan(html.indexOf("Aplica melhorias automaticamente"));
  expect(html).toContain("macbook.webp");
  expect(html).toContain("Dados reais");
  expect(html).toContain("Encontra o que vale priorizar");
  expect(html).toContain("Aplica melhorias automaticamente");
  expect(html).toContain("Você só revisa e aprova as melhorias sugeridas.");
  expect(html.indexOf("Aplica melhorias automaticamente")).toBeLessThan(html.indexOf("Dados reais"));
  expect(html).toContain("Como funciona o acesso gratuito");
  expect(html).not.toContain("Sem esperar pela seleção gratuita");
  expect(html).toContain("E MUITO MAIS NO PLUS");
  expect(html).toContain("Veja o potencial de faturamento com cálculos reais");
  expect(html).toContain("Mais de 4.000 restaurantes no banco de dados");
  expect(html).toContain("Inteligência Artificial e melhorias em 1 clique");
  expect(html).toContain("PlusCombinationMarkLogo_Brand.png");
  expect(html).toContain("Começar análise agora");
  expect(html).toContain("Sua análise ficará pronta em 1-5 minutos.");
  expect(html).toContain("49,99");
});

test("Plus without ten completed orders can request an analysis", () => {
  const html = renderToStaticMarkup(<AnalysisReport {...props} analyses={[]} selected={undefined} requestable readiness={{ has_available_items: true, completed_orders: 0, can_request: true }} onRequest={jest.fn()} />);
  expect(html).toContain("Requisitar mesmo assim");
  expect(html).toContain("Aumente o faturamento em 1 clique");
  expect(html).toContain("A análise leva alguns minutos.");
  expect(html).toContain('data-variant="secondary"');
  expect(html).toContain("0/10");
  expect(html).toContain("Pedidos concluídos nos últimos 28 dias");
  expect(html).toContain("Melhorias prontas para aprovar");
  expect(html).not.toContain("Preparando sua análise");
});

test("an empty restaurant gets a menu CTA instead of a paid analysis request", () => {
  const html = renderToStaticMarkup(<AnalysisReport {...props} analyses={[]} selected={undefined} readiness={{ has_available_items: false, completed_orders: 0, can_request: false }} onOpenMenu={jest.fn()} />);
  expect(html).toContain("Cadastrar produtos");
  expect(html).toContain("0/10");
  expect(html).not.toContain("Requisitar mesmo assim");
  expect(html).not.toContain("Solicitar análise");
  expect(html).not.toContain("Preparando sua análise");
});

test("ten completed orders unlock the regular first analysis invitation", () => {
  const html = renderToStaticMarkup(<AnalysisReport {...props} analyses={[]} selected={undefined} requestable readiness={{ has_available_items: true, completed_orders: 10, can_request: true }} />);
  expect(html).toContain("Solicitar análise");
  expect(html).toContain('data-variant="primary"');
  expect(html).not.toContain("Requisitar mesmo assim");
  expect(html).not.toContain("orderProgress");
});

test("eligible Plus keeps the preparing state, including manual requests", () => {
  const html = renderToStaticMarkup(<AnalysisReport {...props} analyses={[]} selected={undefined} />);
  expect(html).toContain("Preparando sua análise");
  expect(html).not.toContain("Solicitar análise");
  const requested = renderToStaticMarkup(<AnalysisReport {...props} analyses={[]} selected={undefined} requestedAt="2026-11-28T12:00:00Z" />);
  expect(requested).toContain("Preparando sua análise");
  expect(requested).toContain("1-5 minutos");
});

test("completed report shows its original order count and allows a new request after seven days", () => {
  const finished = new Date(Date.now() - 8 * 86400000).toISOString();
  const selected = { ...props.selected, finished_at: finished, result: { report: { ...props.selected.result.report, sales_snapshot: { orders: 42 } } } };
  const html = renderToStaticMarkup(<AnalysisReport {...props} selected={selected} analyses={[selected]} latestFinishedAt={finished} requestable />);
  expect(html).toContain("42 pedidos");
  expect(html).not.toContain("Análise automática a cada mês.");
  expect(html).not.toContain("Análises automáticas a cada 28 dias.");
  expect(html).toContain('aria-label="Histórico de análises"');
  expect(html).toMatch(/<button[^>]*>[^]*?Solicitar nova análise<\/span><\/button>/);
  expect(html.indexOf("Solicitar nova análise")).toBeLessThan(html.indexOf('aria-label="Histórico de análises"'));
  expect(html).not.toContain("Disponível em");
});
test("refresh cooldown uses latest analysis even when viewing an older one", () => {
  const latest = new Date(Date.now() - 25 * 3600000).toISOString();
  const selected = { ...props.selected, finished_at: new Date(Date.now() - 30 * 86400000).toISOString() };
  const html = renderToStaticMarkup(<AnalysisReport {...props} selected={selected} latestFinishedAt={latest} requestable />);
  expect(html).toContain("Disponível em 6 dias (a cada 7 dias)");
  expect(html).not.toContain('title="Disponível em');
  expect(html).toMatch(/<button[^>]*disabled=""[^>]*>[^]*?Solicitar nova análise<\/span><\/button>/);
});
test("cooldown rounds twelve remaining hours up to one day", () => {
  const latest = new Date(Date.now() - 6.5 * 86400000).toISOString();
  const html = renderToStaticMarkup(<AnalysisReport {...props} latestFinishedAt={latest} requestable />);
  expect(html).toContain("Disponível em 1 dia (a cada 7 dias)");
  expect(html).not.toContain("Disponível em 0 dias");
});
test("analysis dropdown includes previous reports and their stored counts", () => {
  const older = { ...props.selected, id: "older", finished_at: "2026-11-20T12:00:00Z", result: { report: { ...props.selected.result.report, sales_snapshot: { orders: 103 } } } };
  const newer = { ...props.selected, id: "newer", finished_at: "2026-12-03T12:00:00Z", result: { report: { ...props.selected.result.report, sales_snapshot: { orders: 142 } } } };
  const html = renderToStaticMarkup(<AnalysisReport {...props} selected={newer} analyses={[newer, older]} />);
  expect(html).toContain('aria-label="Histórico de análises"');
  expect(html).toContain("03/12/2026 · 142 pedidos");
  expect(html).toContain("20/11/2026 · 103 pedidos");
});
test("pending request retains the old report and shows processing", () => {
  const html = renderToStaticMarkup(<AnalysisReport {...props} requestedAt={new Date().toISOString()} />);
  expect(html).toContain("Análise em andamento...");
  expect(html).toContain('aria-label="Potencial estimado"');
  expect(html).not.toContain("Disponível em");
});
test("single free report still has a dropdown and no manual request", () => {
  const html = renderToStaticMarkup(<AnalysisReport {...props} locked />);
  expect(html).not.toContain("Base não registrada");
  expect(html).not.toContain("Análises automáticas a cada 28 dias.");
  expect(html).toContain('aria-label="Histórico de análises"');
  expect(html).not.toContain("Análise automática a cada mês.");
  expect(html).not.toContain("Solicitar nova análise");
});

test("free analysis preview keeps the complete report", () => {
  const analysis = {
    id: "analysis",
    result: {
      report: {
        opportunities: [{ id: "one" }, { id: "two" }, { id: "three" }],
        review_items: [{ id: "review-one" }, { id: "review-two" }],
      },
    },
  };
  const visible = analysisPreview(analysis);
  expect(visible.result.report.opportunities).toHaveLength(3);
  expect(visible.result.report.review_items).toHaveLength(2);
});

test("locked analysis keeps the full report in flow and offers an upgrade near its end", () => {
  const html = renderToStaticMarkup(<AnalysisReport {...props} locked />);
  expect(html).toContain('class="report reportLocked"');
  expect(html).toContain("paper paperLocked");
  expect(html).not.toContain('class="previewContent"><section aria-label="Prioridades"');
  expect(html).toContain("PlusCombinationMarkLogo_Brand.png");
  expect(html).toContain(encodeURIComponent("/logos/PlusCombinationMarkLogo_Brand.png"));
  expect(html).toContain('class="structuredContent"');
  expect(html).toContain('class="paywallCard"');
  expect(html).toContain('class="paywallHero"');
  expect(html).toContain('class="paywallBody"');
  expect(html).toContain('aria-label="Comparações"');
  expect(html).not.toContain('hidden="" aria-label="Comparações"');
  expect(html.indexOf('aria-label="Comparações"')).toBeLessThan(html.indexOf("Transforme sua análise em faturamento"));
  expect(html).toContain("paywall structuredPaywall");
  expect(html.indexOf("Desbloquear com iMenu Plus")).toBeLessThan(html.indexOf('aria-label="Prioridades"'));
  expect(html).not.toContain("Revisar e aplicar tudo");
  expect(html).not.toContain("Rejeitar todos");
  expect(html).not.toContain("Conversar sobre a análise");
  expect(html).toContain("Transforme sua análise em faturamento");
  expect(html).toContain("Desbloquear análise");
  expect(html).toContain("Aplique melhorias em 1 clique");
  expect(html).toContain("1 proposta pronta para revisar");
  expect(html).toContain('<span class="whitespace-nowrap">3 vezes</span> mais');
  expect(html).toContain("Converse com a IA sobre suas vendas");
  expect(html).toContain("Cartão ou Pix · cancele quando quiser");
});

test("short locked legacy analysis also ends with the upgrade offer", () => {
  const selected = { id: "legacy", result: { reply: "Relatório curto de vendas." } };
  const html = renderToStaticMarkup(<AnalysisReport {...props} selected={selected} actions={[]} locked />);
  expect(html).toContain('class="previewContent"');
  expect(html.indexOf("Relatório curto de vendas.")).toBeLessThan(html.indexOf("Transforme sua análise em faturamento"));
  expect(html).toContain("Desbloquear análise");
  expect(html).not.toContain("proposta pronta para revisar");
});

test("locked assistant proposals show the iMenu Plus lock only on apply actions", () => {
  const html = renderToStaticMarkup(
    <ActionCard
      action={action}
      refs={{}}
      disabled={false}
      onAction={jest.fn()}
      locked
      lockedLabel="Aplicar com iMenu Plus"
      onUpgrade={jest.fn()}
      compact
    />,
  );
  expect(html).toContain("Essa é uma função do plano iMenu Plus");
  expect(html).toContain("lucide-lock");
  const applyButton = html.match(/<button\b[^>]*data-ia-apply-id="proposal"[^>]*>[\s\S]*?<\/button>/)?.[0];
  expect(applyButton).toBeDefined();
  expect(applyButton).toMatch(/Aplicar com iMenu Plus<span data-ui="icon-slot"[^>]*><svg[^>]*class="[^"]*lucide-lock[^"]*"/);
  expect(html).toContain(">Aplicar com iMenu Plus<");
  expect(html).toContain('data-ia-apply-id="proposal"');
  expect(html).toContain(">Descartar<");
});
test("the first free application is offered without a paywall or padlock", () => {
  const html = renderToStaticMarkup(<ActionCard action={action} refs={{}} disabled={false} onAction={jest.fn()} freeApply />);
  expect(html).toContain(">Aplicar<");
  expect(html).toContain("Primeira aplicação grátis");
  expect(html).not.toContain("lucide-lock");
  expect(html).not.toContain("Essa é uma função do plano");
});

test("locked Vendas IA keeps the action history button unlocked", () => {
  const html = renderToStaticMarkup(<AnalysisReport {...props} locked />);
  const history = html.indexOf('aria-label="Histórico de ações"');
  expect(history).toBeGreaterThan(-1);
  expect(html.slice(Math.max(0, history - 300), history)).not.toContain(
    "data-ia-plus-action",
  );
});

test("analysis proposals preview changes, keep Apply visible and retain a collapsed full diff", () => {
  const html = renderToStaticMarkup(<ActionCard action={action} refs={{}} disabled={false} onAction={jest.fn()} compact />);
  expect(html).toMatch(/<button[^>]*aria-expanded="false"[^>]*>Ver alterações/);
  expect(html).toMatch(/aria-hidden="true" inert=""/);
  expect(html).not.toContain("O que vai mudar");
  expect(html).toContain("Seleção mínima");
  expect(html).toContain("Antes:");
  expect(html).toContain("Depois:");
  expect(html.indexOf(">Aplicar<")).toBeGreaterThan(html.indexOf(action.reason));
  const normal = renderToStaticMarkup(<ActionCard action={action} refs={{}} disabled={false} onAction={jest.fn()} />);
  expect(normal).not.toContain("Ver alterações");
  expect(normal).toContain(action.title);
  expect(normal).toContain(action.reason);
});


test("schedule proposals use weekday names and show only the actual change", () => {
  const scheduleAction: Action = {
    ...action,
    id: "schedule",
    title: "Adicionar horário",
    operations: [{
      entity: "restaurants",
      kind: "update",
      id: "restaurant",
      label: "Configuração da loja",
      before: {
        availability_json: {
          "0": [{ open: "04:30", close: "15:45" }],
          "1": [{ open: "06:00", close: "16:15" }],
          "2": [],
          "3": [],
          "4": [],
          "5": [],
          "6": [],
        },
      },
      values: {
        availability_json: {
          "0": [
            { open: "01:00", close: "03:00" },
            { open: "04:30", close: "15:45" },
          ],
          "1": [{ open: "06:00", close: "16:15" }],
          "2": [],
          "3": [],
          "4": [],
          "5": [],
          "6": [],
        },
      },
    }],
  };

  const compact = renderToStaticMarkup(
    <ActionCard action={scheduleAction} refs={{}} disabled={false} onAction={jest.fn()} compact />,
  );
  expect(compact).toContain("Domingo");
  expect(compact).toContain("Adicionar 01:00–03:00.");
  expect(compact).not.toContain("0: Abre");
  expect(compact).not.toContain("Antes:");

  const full = renderToStaticMarkup(
    <ActionCard action={scheduleAction} refs={{}} disabled={false} onAction={jest.fn()} />,
  );
  expect(full).toContain("Editar Horários");
  expect(full).toContain("Domingo");
  expect(full).toContain("Adicionar 01:00–03:00.");
  expect(full).not.toContain("Editar Configuração da loja");
  expect(full).not.toContain("0: Abre");
});

test("structured mutation previews use restaurant language instead of raw JSON keys", () => {
  const cases: Array<{ action: Action; contains: string[]; excludes: string[] }> = [
    {
      action: {
        ...action,
        id: "radius",
        operations: [{
          entity: "restaurants",
          kind: "update",
          id: "restaurant",
          label: "Configuração da loja",
          before: { delivery_fee_json: [{ radius_km: 5, fee_cents: 400, time_minutes: 30 }] },
          values: { delivery_fee_json: [{ radius_km: 5, fee_cents: 500, time_minutes: 35 }] },
        }],
      },
      contains: ["Editar Taxas por raio", "Até 5 km", "R$ 4,00", "R$ 5,00", "30 min", "35 min"],
      excludes: ["radius_km", "fee_cents", "time_minutes"],
    },
    {
      action: {
        ...action,
        id: "neighborhood",
        operations: [{
          entity: "restaurants",
          kind: "update",
          id: "restaurant",
          label: "Configuração da loja",
          before: { delivery_neighborhood_fee_json: [{ neighborhood: "Centro", city: "Rio Claro", state: "SP", fee_cents: 300, time_minutes: 20 }] },
          values: { delivery_neighborhood_fee_json: [{ neighborhood: "Centro", city: "Rio Claro", state: "SP", fee_cents: 400, time_minutes: 25 }] },
        }],
      },
      contains: ["Editar Taxas por bairro", "Centro · Rio Claro · SP", "R$ 3,00", "R$ 4,00"],
      excludes: ["neighborhood:", "fee_cents", "time_minutes"],
    },
    {
      action: {
        ...action,
        id: "pizza",
        operations: [{
          entity: "restaurants",
          kind: "update",
          id: "restaurant",
          label: "Configuração da loja",
          before: { pizza_settings: { enabled: true, max_flavors: 2, pricing_rule: "highest", same_category_only: false, category_ids: ["category"] } },
          values: { pizza_settings: { enabled: true, max_flavors: 4, pricing_rule: "average", same_category_only: true, category_ids: ["category"] } },
        }],
      },
      contains: ["Editar Configuração de pizza", "Máximo de sabores", "2 → 4", "Regra de preço", "Maior valor → Média", "Somente mesma categoria", "Não → Sim"],
      excludes: ["max_flavors", "pricing_rule", "same_category_only"],
    },
  ];

  for (const entry of cases) {
    const html = renderToStaticMarkup(
      <ActionCard action={entry.action} refs={{ category: "Pizzas" }} disabled={false} onAction={jest.fn()} />,
    );
    entry.contains.forEach((value) => expect(html).toContain(value));
    entry.excludes.forEach((value) => expect(html).not.toContain(value));
  }
});

test("list and message-template fields use readable names in mutation previews", () => {
  const couponAction: Action = {
    ...action,
    id: "coupon",
    operations: [{
      entity: "coupons",
      kind: "update",
      id: "coupon",
      label: "BEMVINDO",
      before: { available_days: [0, 1], origins: ["delivery"] },
      values: { available_days: [0, 1, 2], origins: ["delivery", "retirada"] },
    }],
  };
  const coupon = renderToStaticMarkup(
    <ActionCard action={couponAction} refs={{}} disabled={false} onAction={jest.fn()} />,
  );
  expect(coupon).toContain("Domingo, Segunda-feira");
  expect(coupon).toContain("Domingo, Segunda-feira, Terça-feira");
  expect(coupon).toContain("Entrega");
  expect(coupon).toContain("Retirada");
  expect(coupon).not.toContain(">0<");

  const templatesAction: Action = {
    ...action,
    id: "templates",
    operations: [{
      entity: "whatsapp_bot_settings",
      kind: "update",
      id: "restaurant",
      label: "WhatsApp",
      before: { message_templates: { welcome: "Olá", payment: "Pague aqui" } },
      values: { message_templates: { welcome: "Bem-vindo", payment: "Pague aqui" } },
    }],
  };
  const templates = renderToStaticMarkup(
    <ActionCard action={templatesAction} refs={{}} disabled={false} onAction={jest.fn()} />,
  );
  expect(templates).toContain("Editar Mensagens do WhatsApp");
  expect(templates).toContain("Atualizar Boas-vindas.");
  expect(templates).toContain("Boas-vindas: Olá");
  expect(templates).toContain("Boas-vindas: Bem-vindo");
  expect(templates).not.toContain("welcome:");
});

test("image batches use generation and publication language and keep generated previews grouped", () => {
  const generated = (id: string, label: string): Action => ({
    ...action,
    id,
    title: `Atualizar imagem: ${label}`,
    status: "pending",
    image: { before: "https://example.com/before.webp", after: "https://example.com/after.webp" },
    operations: [{
      entity: "items",
      kind: "update",
      id: `item-${id}`,
      label,
      before: { image_path: "before.webp" },
      values: { image_path: "after.webp" },
    }],
  });
  const first = generated("image-1", "Cheddar Burger GRANDE"),
    second = generated("image-2", "Kids Burger"),
    batch: Action = {
      ...action,
      id: "image-batch",
      title: "Gerar prévias de imagens",
      status: "pending",
      operations: [],
      image_jobs: [
        { label: "Cheddar Burger GRANDE", target: "item", prompt: "Foto nova" },
        { label: "Kids Burger", target: "item", prompt: "Foto nova" },
      ],
      generated_actions: [],
    };

  const beforeGeneration = renderToStaticMarkup(
    <ActionCard action={batch} refs={{}} disabled={false} onAction={jest.fn()} compact />,
  );
  expect(beforeGeneration).toContain("Aguardando geração");
  expect(beforeGeneration).toContain("2 imagens para gerar");
  expect(beforeGeneration).toContain("Gerar imagens (2)");
  expect(beforeGeneration).toContain("As imagens serão geradas para revisão antes de serem publicadas.");
  expect(beforeGeneration).not.toContain(">Aplicar<");

  const afterGeneration = renderToStaticMarkup(
    <ActionCard
      action={{ ...batch, status: "applied", generated_actions: [first.id, second.id] }}
      generatedActions={[first, second]}
      refs={{}}
      disabled={false}
      onAction={jest.fn()}
      compact
    />,
  );
  expect(afterGeneration).toContain("Prévias geradas");
  expect(afterGeneration).toContain("2 imagens geradas");
  expect(afterGeneration).toContain("Revisar imagens");
  expect(afterGeneration).toContain("Cheddar Burger GRANDE");
  expect(afterGeneration).toContain("Kids Burger");
  expect(afterGeneration.match(/Publicar imagem/g)).toHaveLength(2);
  expect(afterGeneration).toContain("Publicar todas");
  expect(afterGeneration).toContain("(2)");
  expect(afterGeneration).toContain("Revise cada prévia ou publique todas de uma vez.");
  expect(afterGeneration).not.toContain(">Aplicar<");
  expect(afterGeneration).not.toContain("Gerar não publica");

  const chatAfterGeneration = renderToStaticMarkup(
    <ActionCard action={{ ...batch, status: "applied", generated_actions: [first.id, second.id] }}
      generatedActions={[first, second]} refs={{}} disabled={false} onAction={jest.fn()} />,
  );
  expect(chatAfterGeneration).toContain("Revisar imagens");
  expect(chatAfterGeneration.match(/Publicar imagem/g)).toHaveLength(2);
  expect(chatAfterGeneration).toContain("Publicar todas");

  const partiallyPublished = renderToStaticMarkup(
    <ActionCard
      action={{ ...batch, status: "applied", generated_actions: [first.id, second.id] }}
      generatedActions={[{ ...first, status: "applied" }, second]}
      refs={{}}
      disabled={false}
      onAction={jest.fn()}
      compact
    />,
  );
  expect(partiallyPublished).toContain("Publicar restantes");
  expect(partiallyPublished).toContain("(1)");
  expect(partiallyPublished).not.toContain("Publicar todas (2)");
});

test("generated image previews show one review surface instead of duplicating the diff", () => {
  const imageAction: Action = {
    ...action,
    id: "image-preview",
    title: "Atualizar imagem: Cheddar Burger GRANDE",
    status: "pending",
    image: { before: "https://example.com/before.webp", after: "https://example.com/after.webp" },
    operations: [{
      entity: "items",
      kind: "update",
      id: "item",
      label: "Cheddar Burger GRANDE",
      before: { image_path: "before.webp" },
      values: { image_path: "after.webp" },
    }],
  };
  const html = renderToStaticMarkup(
    <ActionCard action={imageAction} refs={{}} disabled={false} onAction={jest.fn()} compact />,
  );
  expect(html).toContain("Aguardando publicação");
  expect(html).toContain("Prévia pronta para revisar");
  expect(html).toContain("Cheddar Burger GRANDE");
  expect(html).toContain("Publicar imagem");
  expect(html).not.toContain("Ver alterações");
});

test("potential uses Brazilian numbers and omits empty calculation disclosures", () => {
  const html = renderToStaticMarkup(<DataCard card={{ ...potential, type: "potential" }} />);
  expect(html).toContain("+0,6%");
  expect(html).toContain("28,80");
  expect(html).toContain("próximas 4 semanas");
  expect(html).not.toContain(potential.assumptions);
  expect(html).not.toContain(potential.formula);
  expect(html).not.toContain(potential.note);
  expect(html).not.toContain("Como estimamos");

  const range = renderToStaticMarkup(<DataCard presentation="report" card={{
    ...potential,
    type: "potential",
    min_cents: 3120,
    max_cents: 6240,
    min_percent: 0.006,
    max_percent: 0.012,
  }} />);
  expect(range).toContain(">a</span><span>R$");
  expect(range).toContain("+0,6% a 1,2%");
  expect(range).not.toContain("–");
  expect(range).not.toContain("Como estimamos");
});

test("Marketing is included in one total with only the calculation topics in the disclosure", () => {
  const card = {
    ...potential, type: "potential", min_cents: 37_815, max_cents: 94_538,
    conditional_marketing: { min_cents: 23_002, max_cents: 57_506, requirements: "conectar o WhatsApp e ativar o iMenu Plus" },
    assumptions: "O ganho com Marketing depende de conectar o WhatsApp e ativar o iMenu Plus.",
    breakdown: [{ label: "Reativação de clientes (condicional)", basis: "276 clientes elegíveis." }],
  };
  const report = renderToStaticMarkup(<DataCard presentation="report" card={card} />);
  const chat = renderToStaticMarkup(<DataCard card={card} />);
  for (const html of [report, chat]) {
    expect(html).toContain("378,15");
    expect(html).toContain("945,38");
    expect(html).not.toContain("230,02");
    expect(html).not.toContain("575,06");
    expect(html).toContain("Reativação de clientes:");
    expect(html).toContain("276 clientes elegíveis.");
    expect(html).not.toContain("(condicional)");
    expect(html).toContain("Como estimamos");
    expect(html).not.toContain(card.assumptions);
    expect(html).not.toContain(card.note);
    expect(html).not.toContain(card.formula);
  }
});

test("proposal states preserve undo and prevent applying discarded or conflicting actions", () => {
  const render = (status: Action["status"]) => renderToStaticMarkup(<ActionCard action={{ ...action, status }} refs={{}} disabled={false} onAction={jest.fn()} compact />);
  expect(render("applied")).toContain(">Desfazer<");
  expect(render("applied")).not.toContain(">Aplicar<");
  expect(render("rejected")).not.toContain(">Aplicar<");
  expect(render("conflict")).not.toContain(">Aplicar<");
  expect(render("conflict")).toContain("proposta atualizada");
});

test("report handles unavailable estimates and never invents a gain", () => {
  const html = renderToStaticMarkup(<DataCard presentation="report" card={{ type: "potential", available: false, reason: "Sem dados suficientes." }} />);
  expect(html).toContain("Ainda sem estimativa");
  expect(html).toContain("Sem dados suficientes.");
  expect(html).not.toContain("R$");
});


test("whole-menu suggestion card points to Vendas IA", () => {
  const html = renderToStaticMarkup(<SalesAnalysisSuggestionCard />);
  expect(html).toContain("Análise completa do seu cardápio");
  expect(html).toContain("Vendas IA");
  expect(html).toContain('aria-label="Abrir aba Vendas IA"');
});

test("panel tab shortcuts render inline inside assistant text", () => {
  const html = renderToStaticMarkup(
    <SalesMarkdown
      content="Acesse [[tab:horarios]] para configurar o funcionamento."
      panelTabs={["horarios"]}
    />,
  );

  expect(html).toContain("Acesse ");
  expect(html).toContain(">Horários<");
  expect(html).toContain(" para configurar o funcionamento.");
  expect(html).not.toContain("[[tab:horarios]]");
  expect(html.indexOf("Acesse ")).toBeLessThan(html.indexOf("Horários"));
  expect(html.indexOf("Horários")).toBeLessThan(
    html.indexOf(" para configurar o funcionamento."),
  );
});

test("valid inline panel tab markers render even when the saved card is missing", () => {
  const html = renderToStaticMarkup(
    <SalesMarkdown content="Você pode adicionar o período manualmente em [[tab:horarios]], incluindo **01:00–03:00 hoje**." />,
  );

  expect(html).toContain("manualmente em ");
  expect(html).toContain(">Horários<");
  expect(html).toContain("lucide-clock");
  expect(html).toContain('href="/painel/disponibilidade"');
  expect(html).toContain(", incluindo ");
  expect(html).not.toContain("[[tab:horarios]]");
});


test("support WhatsApp badge shows the support number and opens WhatsApp", () => {
  const html = renderToStaticMarkup(<SupportWhatsappBadge />);
  expect(html).toContain("+55 19 99723-5394");
  expect(html).toContain("https://wa.me/5519997235394");
  expect(html).toContain("Abrir WhatsApp do suporte");
});



test.each([false, true])("description proposals use inline word diffs (compact=%s)", compact => {
  const descriptionAction: Action = {
    ...action,
    operations: [{
      entity: "items", kind: "update", id: "item", label: "Combo",
      before: { description: "Leve 5 unidades grandes pagando 4. Escolha os 5 sabores que deseja e monte seu combo." },
      values: { description: "Leve 5 hambúrgueres grandes pagando 4. Escolha os 5 sabores e monte seu combo." },
    }],
  };
  const html = renderToStaticMarkup(<ActionCard action={descriptionAction} refs={{}} disabled={false} onAction={jest.fn()} compact={compact} />);
  expect(html).toContain('data-description-diff');
  expect(html).toContain('class="descriptionRemoved"');
  expect(html).toContain('class="descriptionAdded"');
  expect(html).toMatch(/<\/del> <\/span><span><ins/);
  expect(html).toMatch(/<del[^>]*>unidades<\/del>/);
  expect(html).toMatch(/<ins[^>]*>hambúrgueres<\/ins>/);
  expect(html).toMatch(/<del[^>]*>que deseja<\/del>/);
  expect(html).not.toContain("Antes:");
  expect(html).not.toContain("Depois:");
  expect(html).not.toContain("→");
  expect(html).toContain(">Aplicar<");
});


test.each([false, true])("multi-operation proposals offer individual review and one bulk button for short batches (compact=%s)", compact => {
  const batch: Action = {
    ...action, title: "Melhorar descrições",
    operations: [
      { entity: "items", kind: "update", id: "one", label: "Item A", before: {description: "Antigo A"}, values: {description: "Novo A"} },
      { entity: "items", kind: "update", id: "two", label: "Item B", before: {description: "Antigo B"}, values: {description: "Novo B"} },
    ],
  };
  const html = renderToStaticMarkup(<ActionCard action={batch} refs={{}} disabled={false} onAction={jest.fn()} compact={compact} />);
  expect(html.match(/>Aplicar todos</g)).toHaveLength(1);
  expect(html).toContain(">Rejeitar todos</button>");
  expect(html).toMatch(/<\/div><footer[^>]*>.*>Aplicar todos<.*>Rejeitar todos<\/button><\/footer><\/article>/);
  expect(html).not.toContain("batchTopApply");
  expect(html).toContain("mt-1 space-y-0.5 text-xs panel-type-xs");
  expect(html).toContain('aria-label="Aplicar: Item A"');
  expect(html).toContain('aria-label="Ignorar: Item B"');
  expect(html).toContain("batchReview");
  expect(html).toMatch(/<button[^>]*data-variant="primary"[^>]*batchRowButton[^>]*aria-label="Aplicar: Item A"/);
  expect(html).toMatch(/<button[^>]*data-variant="secondary"[^>]*batchRowButton[^>]*aria-label="Ignorar: Item B"/);
  expect(html).not.toContain("Editar Itens (2)");
  const reviewed = { ...batch, operations: [{ ...batch.operations[0], review_status: "applied" as const }, batch.operations[1]] };
  const partial = renderToStaticMarkup(<ActionCard action={reviewed} refs={{}} disabled={false} onAction={jest.fn()} compact={compact} />);
  expect(partial).not.toContain('aria-label="Aplicar: Item A"');
  expect(partial).toContain('aria-label="Aplicar: Item B"');
  expect(partial).toContain("Desfazer aplicadas");
});


test("promotion item references prefer actual names, then saved labels, never raw IDs", () => {
  const id = "dec02602-0000-4000-8000-000000000102";
  const promotion: Action = {...action, operations: [{entity:"promotions", kind:"create", id:"promotion", label:"Açaí de 700 ml", before:null, values:{item_id:id,type:"fixed",value:300,active:true}}]};
  const render = (a: Action, refs: Record<string,string>) => renderToStaticMarkup(<ActionCard action={a} refs={refs} disabled={false} onAction={jest.fn()} />);
  const fallback = render(promotion, {});
  expect(fallback).toContain("Açaí de 700 ml");
  expect(fallback).not.toContain(id);
  expect(render(promotion, {[id]:"Produto cadastrado"})).toContain("Produto cadastrado");
  const unknown = render({...promotion,operations:[{...promotion.operations[0],label:"promotions"}]}, {});
  expect(unknown).toContain("Produto não identificado");
  expect(unknown).not.toContain(id);
});
test("product image jobs omit redundant product suffix", () => {
  const html = renderToStaticMarkup(<ActionCard action={{...action, operations:[], image_jobs:[{target:"item",label:"Açaí de 700 ml",prompt:"Foto nova"}]}} refs={{}} disabled={false} onAction={jest.fn()} />);
  expect(html).toContain("Açaí de 700 ml");
  expect(html).not.toContain("· Produto");
});
test("only multiple independently reviewable batches suppress message-wide controls", () => {
  const batch = {...action, operations:[action.operations[0], {...action.operations[0],id:"second"}]};
  expect(hasNestedReviewBatches([batch,{...batch,id:"other"}])).toBe(true);
  expect(hasNestedReviewBatches([batch,action])).toBe(false);
  expect(hasNestedReviewBatches([action,action,undefined])).toBe(false);
});

test.each([false, true])("header bulk approval appears only above four operations (compact=%s)", compact => {
  const render = (length: number) => renderToStaticMarkup(<ActionCard action={{...action, operations: Array.from({length}, (_,i) => ({...action.operations[0],id:String(i)}))}} refs={{}} disabled={false} onAction={jest.fn()} compact={compact} />);
  expect(render(4)).not.toContain("batchTopApply");
  expect(render(4).match(/>Aplicar todos</g)).toHaveLength(1);
  const long = render(5);
  expect(long.match(/>Aplicar todos</g)).toHaveLength(2);
  expect(long).toMatch(/<h3[^>]*>Ajustar as escolhas<\/h3><button[^>]*data-variant="primary"[^>]*batchTopApply/);
});

test("store setting previews show changes without repeating the store name or edit heading", () => {
  for (const values of [{ vitrine_enabled: true }, { small_city_mode_enabled: true, delivery_fee_mode: "neighborhood" }]) {
    const proposal: Action = { ...action, operations: [{
      entity: "restaurants", kind: "update", id: "restaurant", label: "Café Central",
      before: { small_city_mode_enabled: false, delivery_fee_mode: "radius", vitrine_enabled: false }, values,
    }] };
    for (const compact of [false, true]) {
      const html = renderToStaticMarkup(<ActionCard action={proposal} refs={{ restaurant: "Café Central" }} disabled={false} onAction={jest.fn()} compact={compact} />);
      expect(html).not.toMatch(/Café Central|Editar Configuração da loja|Editar Modo Vitrine/);
      expect(html).toContain(values.vitrine_enabled ? "Modo Vitrine" : "Por bairro");
      expect(html).toContain("Sim");
    }
  }
});

test.each([false, true])("review cards show only changed settings and readable hours (compact=%s)", compact => {
  const render = (before: Record<string, unknown>, values: Record<string, unknown>) =>
    renderToStaticMarkup(<ActionCard action={{ ...action, operations: [{
      entity: "restaurants", kind: "update", id: "restaurant", label: "Loja", before, values,
    }] }} refs={{}} disabled={false} onAction={jest.fn()} compact={compact} />);
  const preorder = render(
    { preorder_only: true, preorder_min_days: 1 },
    { preorder_only: true, preorder_min_days: 2 },
  );
  expect(preorder).not.toContain("Somente encomendas");
  expect(preorder).toContain("Alterar prazo");
  expect(preorder).toContain("2 dias");
  const hours = (open: string) => ({ "1": [{ open, close: "18:00" }] });
  const schedule = render(
    { availability_json: hours("10:00"), prep_time_min_minutes: 30 },
    { availability_json: hours("09:00"), prep_time_min_minutes: 20 },
  );
  expect(schedule).toContain("Segunda-feira");
  expect(schedule).toContain("9h às 18h");
  expect(schedule).toContain("20 min");
  const cep = render(
    { delivery_fee_mode: "radius", small_city_mode_enabled: false },
    { delivery_fee_mode: "neighborhood", small_city_mode_enabled: true },
  );
  expect(cep).toContain("Ativar CEP opcional");
  expect(cep).toContain("Confira os bairros");
  const warning = render({ auto_accept_orders: false }, { auto_accept_orders: true });
  expect(warning).toContain('data-ui="warning"');
  expect(warning).toContain("reembolsos de Pix Online");
  expect(render({ auto_accept_orders: true }, { auto_accept_orders: false })).not.toContain('data-ui="warning"');
});
