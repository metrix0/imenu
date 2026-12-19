"use client";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import Image from "next/image";
import { ArrowRight, CircleHelp, ClipboardList, History, MessageSquare, RefreshCw, Rocket, Sparkles, Target } from "lucide-react";
import Tooltip from "@/components/ui/Tooltip";
import { IA_PLUS_FEATURE_MESSAGE, IA_PLUS_PRICE_LABEL } from "@/lib/addons/products";
import Button from "@/components/ui/Button";
import Badge from "@/components/ui/Badge";
import ConfirmModal from "@/components/ui/ConfirmModal";
import Loader from "@/components/ui/Loader";
import Dropdown from "@/components/ui/Dropdown";
import SalesMarkdown from "./SalesMarkdown";
import { ActionCard, DataCard, SalesDisclosure } from "./SalesWidgets";
import { ANALYSIS_PROJECTION_MIN_ORDERS, ANALYSIS_REQUEST_COOLDOWN_DAYS, type Action, type AnalysisReadiness, type Data } from "@/lib/ia-vendas/types";
import styles from "./AnalysisReport.module.css";
import { PanelIcon } from "@/components/ui/PanelIcon";

const levels: Record<string, string> = { high: "alto", medium: "médio", low: "baixo" };
const confidenceLevels: Record<string, string> = { high: "alta", medium: "média", low: "baixa" };
// Historical before/after results are intentionally hidden for now; keep the implementation for future use.
const SHOW_MEASUREMENT_HISTORY = false;
const REQUEST_COOLDOWN_MS = ANALYSIS_REQUEST_COOLDOWN_DAYS * 86400000;
const analysisDate = (value: string) => new Date(value).toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo" });
function analysisLabel(analysis: Data) {
  const date = analysis.finished_at || analysis.created_at || analysis.result?.report?.generated_at;
  const count = analysis.result?.report?.sales_snapshot?.orders;
  const dateLabel = date && Number.isFinite(Date.parse(date)) ? analysisDate(date) : "Data não registrada";
  return typeof count === "number" ? `${dateLabel} · ${count.toLocaleString("pt-BR")} pedidos` : dateLabel;
}

export default function AnalysisReport({
  analyses, selected, actions, refs, disabled, loading, generating, locked = false, onUpgrade,
  activeOpportunityId, onSelect, onDiscuss, onChat, onHistory, onAction, onBatch,
  requestable = false, requestedAt, latestFinishedAt, onRequest, readiness, onOpenMenu,
}: {
  locked?: boolean; onUpgrade?: (ids?: string[]) => void;
  requestable?: boolean; requestedAt?: string | null; latestFinishedAt?: string | null; onRequest?: () => void;
  readiness?: AnalysisReadiness | null; onOpenMenu?: () => void;
  analyses: Data[]; selected?: Data; actions: Action[]; refs: Record<string, string>;
  disabled: boolean; loading: boolean; generating: boolean;
  activeOpportunityId?: string;
  onSelect: (id: string) => void; onDiscuss: (item: Data) => void; onChat: () => void;
  onHistory: () => void; onAction: (command: string, ids: string[], operationIndex?: number) => void; onBatch: (ids: string[]) => void;
}) {
  const report = selected?.result?.report, legacy = selected && !report;
  const analysisOrders = report?.sales_snapshot?.orders;
  const fewAnalysisOrders = typeof analysisOrders === "number" && analysisOrders < ANALYSIS_PROJECTION_MIN_ORDERS;
  const [now, setNow] = useState(() => Date.now());
  const [requestConfirmationOpen, setRequestConfirmationOpen] = useState(false);
  const lastFinished = Math.max(0, ...[latestFinishedAt, ...analyses.map(a => a.finished_at || a.created_at), selected?.finished_at || selected?.created_at].map(value => value ? Date.parse(value) || 0 : 0));
  const cooldownUntil = lastFinished ? lastFinished + REQUEST_COOLDOWN_MS : 0;
  const coolingDown = now < cooldownUntil;
  const remainingDays = Math.max(0, Math.ceil((cooldownUntil - now) / 86400000));
  const pendingAnalysis = generating || !!requestedAt;
  const needsMoreOrders = !!readiness && readiness.completed_orders < ANALYSIS_PROJECTION_MIN_ORDERS;
  const needsMenu = readiness?.can_request === false;
  useEffect(() => {
    if (!coolingDown) return;
    const nextChange = cooldownUntil - (remainingDays - 1) * 86400000;
    const timer = window.setTimeout(() => setNow(Date.now()), Math.max(1, nextChange - Date.now()));
    return () => window.clearTimeout(timer);
  }, [coolingDown, cooldownUntil, remainingDays]);
  const paperRef = useRef<HTMLDivElement>(null);
  const reportContentRef = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    const paper = paperRef.current;
    const content = reportContentRef.current;
    if (!locked || !selected || loading || !paper || !content) return;

    // Measure only the natural report content, never its enclosing paper
    // or offer, to avoid a height feedback loop.
    const update = () => {
      const overlap = Math.min(144, Math.floor(content.getBoundingClientRect().height / 4));
      paper.style.setProperty("--locked-overlap", `${overlap}px`);
    };

    update();
    const observer = new ResizeObserver(update);
    observer.observe(content);
    return () => {
      observer.disconnect();
      paper.style.removeProperty("--locked-overlap");
    };
  }, [locked, selected, loading]);

  if (loading) {
    return <div className={styles.loading} role="status" aria-label="Carregando"><Loader /></div>;
  }
  const opportunities: Data[] = report?.opportunities || [], reviewItems: Data[] = report?.review_items || [];
  const actionById = new Map(actions.map((action) => [action.id, action]));
  const withGenerated = (ids: string[] = []) => [...new Set(ids.flatMap((id) => [id, ...(actionById.get(id)?.generated_actions || [])]))];
  const ids: string[] = report ? [...opportunities, ...reviewItems].flatMap((o) => o.action_ids || [])
    : actions.filter((a) => a.run_id === selected?.id).map((a) => a.id);
  const pending = withGenerated(ids).filter((id) => actionById.get(id)?.status === "pending");
  const rejectable = withGenerated(ids).filter(id => ["pending", "failed", "conflict"].includes(actionById.get(id)?.status || ""));
  const gate = (content: React.ReactNode) => locked ? <div data-ia-plus-action><Tooltip text={IA_PLUS_FEATURE_MESSAGE} parentClassName="!block">{content}</Tooltip></div> : content;

  const analysisSteps = (
    <div className={styles.analysisSteps} aria-label="Como funciona a análise">
      <article>
        <span><PanelIcon icon={Rocket} iconSize={18} aria-hidden="true" /></span>
        <div>
          <strong>Aplica melhorias automaticamente</strong>
          <p>Você só revisa e aprova as melhorias sugeridas.</p>
        </div>
      </article>
      <article>
        <span><PanelIcon icon={ClipboardList} iconSize={18} aria-hidden="true" /></span>
        <div>
          <strong>Dados reais</strong>
          <p>Usa dados de milhares de restaurantes no iMenu para indicar as melhores modificações.</p>
        </div>
      </article>
      <article>
        <span><PanelIcon icon={Target} iconSize={18} aria-hidden="true" /></span>
        <div>
          <strong>Encontra o que vale priorizar</strong>
          <p>Prioriza as melhores oportunidades, mostra as evidências e estima o impacto nas próximas 4 semanas.</p>
        </div>
      </article>
    </div>
  );

  if (!selected) {
    return (
      <div className={styles.report}>
        <header className="panel-page-heading mb-8">
          <h1 className="text-3xl panel-type-3xl font-bold panel-weight-medium text-gray-900 panel-text-primary 2xl:text-4xl">Análise de vendas</h1>
          <p className="mt-1 text-gray-500 panel-text-secondary 2xl:mt-2 2xl:text-lg">Encontre oportunidades para vender e aplique automaticamente com IA.</p>
        </header>

        {locked ? (
          <section className={styles.conversionState} aria-label="Conheça o Vendas IA">
            <div className={styles.upgradeState}>
              <div className={styles.upgradeMain}>
                <h2>Aumente o faturamento em 1 clique</h2>
                <p>A IA analisa seu restaurante e compara com milhares de outros, identifica oportunidades de aumentar as vendas e prepara melhorias que são aplicadas em 1 clique.</p>
                <ul className={styles.upgradeBenefits}>
                  <li>Veja o potencial de faturamento com cálculos reais</li>
                  <li>Mais de 4.000 restaurantes no banco de dados</li>
                  <li>Inteligência Artificial e melhorias em 1 clique</li>
                </ul>
              </div>
              <div className="grid min-w-0 gap-2">
                <span className={`${styles.upgradeEyebrow} text-center`}>E MUITO MAIS NO PLUS</span>
                <div className={styles.upgradeAction}>
                  <div className={styles.upgradeLogo}>
                    <Image
                      src="/logos/PlusCombinationMarkLogo_Brand.png"
                      alt="iMenu Plus"
                      fill
                      sizes="150px"
                      className="object-contain object-left"
                    />
                  </div>
                  <p><strong>{IA_PLUS_PRICE_LABEL}</strong><span>/mês</span></p>
                  <Button type="button" onClick={() => onUpgrade?.()} rightIcon={<PanelIcon icon={ArrowRight} aria-hidden="true" />}>Começar análise agora</Button>
                  <small>Cartão ou Pix · cancele quando quiser</small>
                  <p className={styles.upgradeTiming}>Sua análise ficará pronta em 1-5 minutos.</p>
                </div>
              </div>
            </div>

            <div className={styles.conversionPreview}>
              <div className={styles.previewVisual}>
                <Image
                  src="/images/macbook.webp"
                  alt="Prévia do painel de análise de vendas do iMenu"
                  width={600}
                  height={424}
                  className="h-auto w-full object-contain"
                />
              </div>
              <div className={styles.previewDetails}>
                <h3>De dados reais a melhorias prontas para aplicar</h3>
                {analysisSteps}
              </div>
            </div>

            <div className={styles.freeReleaseNote}>
              <strong>Sua análise ainda não foi liberada</strong>
              <p><span className="font-medium">Como funciona o acesso gratuito:</span> liberamos análises gratuitas para alguns restaurantes por vez. Quando o seu for selecionado, a análise aparecerá aqui automaticamente. Com o iMenu Plus, você pode solicitar uma análise diretamente pelo painel.</p>
            </div>
          </section>
        ) : !pendingAnalysis && (requestable || needsMenu) ? (
          <section className={styles.conversionState} aria-label="Conheça o Vendas IA">
            <div className={styles.upgradeState}>
              <div className={styles.upgradeMain}>
                <h2>Aumente o faturamento em 1 clique</h2>
                <p>A IA compara seu negócio com milhares de restaurantes.</p>
                <ul className={styles.upgradeBenefits}>
                  <li>Sugestões de preços e cardápio</li>
                  <li>Oportunidades de maior impacto</li>
                  <li>Melhorias prontas para aprovar</li>
                </ul>
              </div>
              <div className={styles.requestAction}>
                {needsMoreOrders && readiness && (
                  <div className={styles.orderProgress}>
                    <div className={styles.orderProgressHeading}>
                      <span>Pedidos concluídos nos últimos 28 dias</span>
                      <strong>{readiness.completed_orders}/{ANALYSIS_PROJECTION_MIN_ORDERS}</strong>
                    </div>
                    <progress aria-label="Pedidos concluídos nos últimos 28 dias" value={readiness.completed_orders} max={ANALYSIS_PROJECTION_MIN_ORDERS} />
                    <p>Com {ANALYSIS_PROJECTION_MIN_ORDERS} pedidos, a IA pode estimar seu potencial de faturamento.</p>
                  </div>
                )}
                {needsMenu ? (
                  <>
                    <p>Cadastre um produto disponível no cardápio para começar sua análise.</p>
                    <Button type="button" onClick={onOpenMenu} rightIcon={<PanelIcon icon={ArrowRight} aria-hidden="true" />}>Cadastrar produtos</Button>
                  </>
                ) : (
                  <>
                    {needsMoreOrders && <p>{readiness?.has_available_items
                      ? "Mesmo com poucos pedidos, a IA pode identificar melhorias no seu cardápio."
                      : "A IA pode avaliar os pedidos que você já recebeu."}</p>}
                    <Button type="button" variant={needsMoreOrders ? "secondary" : "primary"} disabled={disabled} onClick={onRequest} rightIcon={<PanelIcon icon={ArrowRight} aria-hidden="true" />}>
                      {needsMoreOrders ? "Requisitar mesmo assim" : "Solicitar análise"}
                    </Button>
                    <p className={styles.requestTiming}>A análise leva alguns minutos.</p>
                  </>
                )}
              </div>
            </div>
          </section>
        ) : (
          <section className={styles.noAnalysisState} role="status" aria-live="polite" aria-busy={pendingAnalysis}>
            <div className={styles.preparingIcon}><Loader /></div>
            <h2>Preparando sua análise</h2>
            <p>A IA está analisando os dados disponíveis e as oportunidades de venda. Sua análise ficará pronta em 1-5 minutos e aparecerá aqui.</p>
          </section>
        )}
      </div>
    );
  }

  const renderActions = (entry: Data) => {
    const entryIds = [...new Set<string>(entry.action_ids || [])],
      nestedGenerated = new Set(
        entryIds.flatMap((id) => actionById.get(id)?.generated_actions || []),
      );
    return entryIds
      .filter((id) => !nestedGenerated.has(id))
      .map((id) => {
        const action = actionById.get(id);
        if (!action) return null;
        const generatedActions = (action.generated_actions || [])
          .map((generatedId) => actionById.get(generatedId))
          .filter((generated): generated is Action => !!generated);
        return (
          <div key={id} data-ia-plus-action={locked ? "" : undefined}>
            <ActionCard
              action={action}
              generatedActions={generatedActions}
              refs={refs}
              disabled={disabled}
              onAction={onAction}
              locked={locked}
              compact
            />
          </div>
        );
      });
  };
  const renderEvidence = (entry: Data, assessment = false) => entry.evidence?.length || assessment ? (
    <SalesDisclosure label="Ver evidências">
      <div className={styles.evidence}>
        {assessment && <dl className={styles.assessment}>
          <div><dt>Impacto esperado</dt><dd>{levels[entry.impact]}</dd></div>
          <div><dt>Confiança</dt><dd>{confidenceLevels[entry.confidence]}</dd></div>
          <div><dt>Esforço</dt><dd>{levels[entry.effort]}</dd></div>
          <div><dt>Risco</dt><dd>{levels[entry.risk]}</dd></div>
        </dl>}
        {!!entry.evidence?.length && <ul>{entry.evidence.map((e: Data, i: number) => <li key={i}>{e.detail}</li>)}</ul>}
      </div>
    </SalesDisclosure>
  ) : null;
  const discuss = (entry: Data) => gate(<button type="button" className={styles.discuss} disabled={!locked && disabled}
    aria-pressed={activeOpportunityId === entry.id} onClick={() => onDiscuss(entry)}>
    <PanelIcon icon={MessageSquare} iconSize={14} aria-hidden="true" />Conversar sobre isso
  </button>);

  const upgradeBanner = locked && (
    <section className={styles.reportUpgrade} aria-label="Desbloquear com iMenu Plus">
      <div className={styles.paywallImage}><Image src="/logos/PlusCombinationMarkLogo_Brand.png" alt="iMenu Plus" fill sizes="126px" className="object-contain object-left" /></div>
      <h3>Transforme seu potencial em vendas</h3>
      <p>{pending.length > 0 ? `${pending.length} ${pending.length === 1 ? "proposta pronta" : "propostas prontas"} para revisar e aplicar em poucos cliques.` : "Converse com a IA e aproveite as oportunidades identificadas na sua análise."}</p>
      <Button type="button" onClick={() => onUpgrade?.()} rightIcon={<PanelIcon icon={ArrowRight} aria-hidden="true" />}>Desbloquear com iMenu Plus</Button>
    </section>
  );

  const lockedOffer = locked ? (
    <div className={styles.paywallCard}>
      <div className={styles.paywallHero}>
        <h3>Transforme sua análise em faturamento</h3>
        <p>Descubra o que vale mudar para vender mais e transforme os dados do seu restaurante em ações.</p>
        {pending.length > 0 && <p className={styles.paywallPending}><PanelIcon icon={ClipboardList} iconSize={16} aria-hidden="true" />{pending.length} {pending.length === 1 ? "proposta pronta para revisar" : "propostas prontas para revisar"}</p>}
        <ul className={styles.paywallBenefits}>
          <li><span><PanelIcon icon={Target} iconSize={18} aria-hidden="true" /></span>Desbloqueie a análise completa</li>
          <li><span><PanelIcon icon={MessageSquare} iconSize={18} aria-hidden="true" /></span>Converse com a IA sobre suas vendas</li>
          <li><span><PanelIcon icon={Sparkles} iconSize={18} aria-hidden="true" /></span>Aplique melhorias em 1 clique</li>
        </ul>
      </div>
      <div className={styles.paywallBody}>
        <div className={styles.paywallImage}><Image src="/logos/PlusCombinationMarkLogo_Brand.png" alt="iMenu Plus" fill sizes="126px" className="object-contain object-left" /></div>
        <p className={styles.paywallProof}>Restaurantes iMenu Plus vendem, em média, <strong><span className="whitespace-nowrap">3 vezes</span> mais</strong>.</p>
        <div className={styles.paywallAction}>
          <div className={styles.paywallPrice}><strong>{IA_PLUS_PRICE_LABEL}</strong><span>/mês</span></div>
          <Button type="button" onClick={() => onUpgrade?.()} rightIcon={<PanelIcon icon={ArrowRight} aria-hidden="true" />}>Desbloquear análise</Button>
          <small>Cartão ou Pix · cancele quando quiser</small>
        </div>
      </div>
    </div>
  ) : null;

  return (
    <div className={`${styles.report} ${locked ? styles.reportLocked : ""}`} onClickCapture={locked ? event => {
      const button = (event.target as HTMLElement).closest<HTMLButtonElement>("[data-ia-plus-action] button");
      if (!button) return;
      event.preventDefault();
      event.stopPropagation();
      const rawIds = button.dataset.iaApplyIds || button.dataset.iaApplyId || "";
      const applyIds = rawIds.split(",").filter(Boolean);
      onUpgrade?.(applyIds.length ? applyIds : undefined);
    } : undefined}>
      <header className="panel-page-heading flex flex-col xl:flex-row justify-between items-start xl:items-center gap-3 mb-5 sm:gap-4 sm:mb-8">
        <div className="min-w-0 flex-1">
          <h1 className="text-3xl panel-type-3xl font-bold panel-weight-medium text-gray-900 panel-text-primary 2xl:text-4xl">Análise de vendas</h1>
          <p className="text-gray-500 panel-text-secondary mt-1 2xl:text-lg 2xl:mt-2">Encontre oportunidades para vender e aplique automaticamente com IA.</p>
        </div>
        <div className="flex w-full min-w-0 flex-col items-stretch gap-2 sm:flex-row sm:items-center xl:w-auto xl:shrink-0">
          {!locked && <Tooltip text={!pendingAnalysis && coolingDown ? `Disponível em ${remainingDays} ${remainingDays === 1 ? "dia" : "dias"} (a cada 7 dias)` : needsMenu ? "Cadastre produtos ou conclua pedidos para solicitar uma análise." : ""} showOnClick parentClassName="shrink-0">
            <Button variant="secondary" size="field" type="button" className="whitespace-nowrap" disabled={disabled || !requestable || coolingDown || pendingAnalysis}
              leftIcon={<PanelIcon icon={RefreshCw} aria-hidden="true" />} onClick={() => setRequestConfirmationOpen(true)}>
              {pendingAnalysis ? "Análise em andamento..." : "Solicitar nova análise"}
            </Button>
          </Tooltip>}
          <div className="flex min-w-0 flex-1 items-center gap-2 sm:flex-none">
            <div className="min-w-0 flex-1 sm:w-[230px]">
            <Dropdown aria-label="Histórico de análises" value={selected.id} disabled={disabled}
              onChange={(e) => onSelect(e.target.value)} options={(analyses.length ? analyses : [selected]).map(a => ({
                value: a.id, label: analysisLabel(a),
              }))} />
            </div>
            <Button variant="secondary" size="field" className="shrink-0" aria-label="Histórico de ações" title="Histórico de ações" onClick={onHistory} iconOnly leftIcon={<PanelIcon icon={History} />}></Button>
          </div>
        </div>
      </header>

      <ConfirmModal
        open={requestConfirmationOpen && !locked}
        onClose={() => setRequestConfirmationOpen(false)}
        onConfirm={() => {
          if (disabled || locked || !requestable || coolingDown || pendingAnalysis) return;
          setRequestConfirmationOpen(false);
          onRequest?.();
        }}
        title="Solicitar nova análise?"
        icon={RefreshCw}
        description={needsMoreOrders
          ? `Com menos de ${ANALYSIS_PROJECTION_MIN_ORDERS} pedidos concluídos nos últimos 28 dias, a IA vai analisar os dados disponíveis do seu restaurante. Sua análise ficará pronta em 1-5 minutos.`
          : "O Vendas IA vai analisar os dados disponíveis agora. Sua análise ficará pronta em 1-5 minutos."}
        confirmLabel={needsMoreOrders ? "Requisitar mesmo assim" : "Solicitar análise"}
        confirmDisabled={disabled || locked || !requestable || coolingDown || pendingAnalysis}
        variant="primary"
      />

      {report?.status === "partial" && !generating && <div role="status" className={styles.notice}>
        <PanelIcon icon={CircleHelp} iconSize={18} aria-hidden="true" /><p>Esta análise não foi concluída. As propostas preparadas estão disponíveis para revisão.</p>
      </div>}

      <div ref={paperRef} className={`${styles.paper} ${locked && report && !legacy ? styles.paperLocked : ""}`}>
        {!legacy && <>
          <div ref={reportContentRef} className={styles.structuredContent}>
          <section aria-label="Potencial estimado" className={styles.hero}>
            <div className={styles.overviewGrid}>
              <div className={styles.estimate} data-estimate-available={report?.potential_estimate?.available === true}>
                <div className={styles.estimateHeading}>
                  <h2>O que seu restaurante pode ganhar em 4 semanas</h2>
                  {fewAnalysisOrders && <Badge variant="danger" className="max-w-full" infoText="Com mais pedidos, a IA consegue identificar padrões de vendas e gerar recomendações mais precisas para o seu restaurante." infoLabel="Sobre análises com poucos pedidos" infoPortal>
                    Análise baseada em poucos pedidos
                  </Badge>}
                </div>
                {report ? <DataCard card={{ ...report.potential_estimate, hide_period_label: true, type: "potential" }} presentation="report" /> : <div className={styles.potential}>
                  <p className={styles.gain}>A descobrir</p>
                  <p className={styles.comparisonNote}>Uma estimativa baseada nas oportunidades e nos pedidos do seu restaurante.</p>
                </div>}
              </div>
              {upgradeBanner}
              <section aria-label="Resumo da IA" className={styles.summary}>
                <h3 className={styles.eyebrow}><PanelIcon icon={Sparkles} aria-hidden="true" />Resumo da IA</h3>
                <div className={styles.summaryCopy}>{report ? <SalesMarkdown content={report.summary} /> : <p>A análise prioriza melhorias nas vendas e traz mudanças prontas para você revisar.</p>}</div>
              </section>
              {!locked && <div className={styles.heroActions}>
                <div className={styles.actionOverview}>
                  <h3>{pending.length ? `${pending.length} ${pending.length === 1 ? "proposta pendente" : "propostas pendentes"}` : "Propostas da análise"}</h3>
                  <p>{pending.length ? "Você revisa cada mudança antes de confirmar." : "Nenhuma proposta aguardando aprovação."}</p>
                </div>
                {pending.length > 0 && <Button disabled={disabled} data-ia-apply-ids={pending.join(",")} onClick={() => onBatch(pending)}>Revisar e aplicar tudo</Button>}
                <Button variant="secondary" disabled={disabled} onClick={onChat} leftIcon={<PanelIcon icon={MessageSquare} aria-hidden="true" />}>Conversar sobre a análise</Button>
                {rejectable.length > 0 && <Button variant="secondary" disabled={disabled} onClick={() => onAction("reject", rejectable)}>Rejeitar todos</Button>}
              </div>}
            </div>
          </section>

          <section aria-label="Prioridades" className={styles.opportunitiesCard}>
            <div className={styles.sectionHeader}><h2>Prioridades</h2>{!!opportunities.length && <span className={styles.count}>{report?.opportunity_count ?? opportunities.length}</span>}</div>
            {!opportunities.length && <div className={styles.empty}>
              <PanelIcon icon={Target} iconSize={28} aria-hidden="true" />
              <h3>{report ? "Nenhuma oportunidade priorizada" : "Sua análise estará disponível aqui"}</h3>
              <p>{report ? (report.status === "partial" ? "A priorização ainda não foi concluída. Veja as propostas preservadas nos pontos para revisão." : "Não encontramos mudanças de alto impacto sustentadas pelos dados atuais.") : "As oportunidades aparecerão aqui quando seu relatório estiver disponível."}</p>
            </div>}
            {opportunities.map((entry, index) => <article key={entry.id} aria-label={entry.title}
              className={`${styles.opportunity} ${activeOpportunityId === entry.id ? styles.opportunityActive : ""}`}>
              <div className={styles.opportunityContent}>
                <div className={styles.opportunityHeading}><span className={styles.number} aria-hidden="true">{String(index + 1).padStart(2, "0")}</span><h3>{entry.title}</h3></div>
                <p className={styles.explanation}>{entry.explanation}</p>
                <div className={styles.opportunityTools}>{renderEvidence(entry, true)}{discuss(entry)}</div>
              </div>
              <div className={styles.proposalList}>{renderActions(entry)}</div>
            </article>)}
          </section>

          <div className={styles.secondary}>
            <section aria-label={SHOW_MEASUREMENT_HISTORY ? "Comparações e resultados" : "Comparações"} className={styles.comparison}>
              <DataCard card={{ ...report?.benchmark_snapshot, reason: report?.benchmark_snapshot?.reason || "Ainda não há dados suficientes para uma comparação útil.", current: report?.sales_snapshot, type: "benchmark" }} presentation="report" />
              {SHOW_MEASUREMENT_HISTORY && <div className="mt-6">
                {report?.measurement_snapshot?.results?.some((r: Data) => r.before.orders || r.after.orders) ? <DataCard card={{ ...report.measurement_snapshot, type: "measurement" }} expanded /> : <>
                  <h3><PanelIcon icon={ClipboardList} iconSize={16} />Resultados das mudanças</h3>
                  <p className={styles.comparisonNote}>{report?.measurement_snapshot?.reason || report?.measurement_snapshot?.note || "Ainda não há vendas suficientes após as mudanças para comparar os resultados."}</p>
                </>}
              </div>}
            </section>
            {!!reviewItems.length && <section aria-label="Pontos rápidos para revisão" className={styles.review}>
              <div className={styles.reviewSummary}>
                <h2>Pontos rápidos para revisão <span className={styles.count}>{reviewItems.length}</span></h2>
              </div>
              <div className={styles.reviewEntries}>{reviewItems.map((entry) => <article key={entry.id} className={styles.reviewEntry}>
                <div><h3>{entry.title}</h3><p className={styles.explanation}>{entry.explanation}</p><div className={styles.opportunityTools}>{renderEvidence(entry)}{discuss(entry)}</div></div>
                <div className={styles.proposalList}>{renderActions(entry)}</div>
              </article>)}</div>
            </section>}
          </div>
          </div>
          {locked && report && <div className={`${styles.paywall} ${styles.structuredPaywall}`}>{lockedOffer}</div>}
        </>}
        {legacy && upgradeBanner}
        {legacy && <div className={locked ? styles.preview : undefined}><div ref={reportContentRef} className={locked ? styles.previewContent : undefined}><section className={styles.legacy}>
          <p className={styles.eyebrow}>Relatório anterior ao formato estruturado.</p>
          <SalesMarkdown content={String(selected.result.reply || "").replace(/\[\[(?:action:[^\]]+|card:[^\]]+)\]\]/g, "")} />
          {actions.filter((action) => action.run_id === selected.id).map((action) => <ActionCard key={action.id} action={action} generatedActions={(action.generated_actions || []).map((id) => actionById.get(id)).filter((generated): generated is Action => !!generated)} refs={refs} disabled={disabled} onAction={onAction} />)}
        </section></div>{locked && <div className={styles.paywall}>{lockedOffer}</div>}</div>}
      </div>
    </div>
  );
}
