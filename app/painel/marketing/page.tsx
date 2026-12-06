"use client";
import { PageSaveHeader } from "@/components/ui/SaveStatus";
import { useEffect, useMemo, useRef, useState } from "react";
import PageBadge from "@/components/ui/PageBadge";
import { useCreationStore, useRestaurantPlus } from "@/lib/stores/restaurant-owner/creationStore";
import { crmRequest } from "@/lib/api/crm";
import {
  AUTOMATION_KINDS,
  AUTOMATION_LABELS,
  readAutomationSettings,
  MAX_AUTOMATION_DAILY_LIMIT,
  type AutomationSettings,
  type AutomationKind,
} from "@/lib/services/crmRules";
import Card from "@/components/ui/Card";
import Input from "@/components/ui/Input";
import DataTable from "@/components/ui/DataTable";
import Pagination from "@/components/ui/Pagination";
import Badge from "@/components/ui/Badge";
import Dropdown from "@/components/ui/Dropdown";
import Switch from "@/components/ui/Switch";
import SaveStatus from "@/components/ui/SaveStatus";
import { PageLoader } from "@/components/ui/Loader";
import Button from "@/components/ui/Button";
import Image from "next/image";
import IaPlusSalesModal from "@/components/restaurant-owner/ia-vendas/IaPlusSalesModal";
import { usePlusExposure } from "@/lib/analytics/plusExposure";
import { IA_PLUS_FEATURE_MESSAGE, IA_PLUS_PRICE_LABEL } from "@/lib/addons/products";
import { useAutoSave } from "@/lib/utils/useAutoSave";
import WarningBox from "@/components/ui/WarningBox";
import { PanelIcon } from "@/components/ui/PanelIcon";

import { ArrowRight, CalendarClock, ShoppingCart, UserRoundCheck, TriangleAlert as LucideTriangleAlert, Bot as LucideBot, Plus as LucidePlus, Star as BadgeStarIcon } from "lucide-react";
import { TemplateEditor, VariablePicker, type TemplateEditorHandle, type TemplateVariable } from "@/components/ui/WhatsAppTemplateEditor";

const descriptions: Record<AutomationKind, (days: number) => string> = {
  cart: () => "Clientes com produtos no carrinho sem movimentação há pelo menos 30 minutos recebem uma mensagem no WhatsApp, com a imagem do item de maior preço quando disponível.",
  reactivation: (days) => `Clientes que não fazem pedidos há pelo menos ${days} dias recebem uma mensagem no WhatsApp.`,
  habit: () => "Clientes que fizeram pedidos no mesmo dia da semana e horário em pelo menos 3 semanas nos últimos 90 dias recebem uma mensagem 2 horas antes desse horário.",
};
const cardOrder: AutomationKind[] = ["habit", "reactivation", "cart"];

type HistoryRow = {
  id: string;
  kind: AutomationKind;
  customer_name: string;
  phone: string | null;
  offer: string | null;
  status: "sent" | "failed";
  occurred_at: string;
  demo: boolean;
};

const formattedHistoryDate = (value: string) =>
  new Date(value).toLocaleString("pt-BR", {
    timeZone: "America/Sao_Paulo",
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });

export default function MarketingPage() {
  const id = useCreationStore((s) => s.restaurantId);
  const plus = useRestaurantPlus(id);
  const [plusOpen, setPlusOpen] = useState(false);
  const [settings, setSettings] = useState<AutomationSettings | null>(null),
    [offers, setOffers] = useState<{ value: string; label: string }[]>([]),
    [connected, setConnected] = useState(false),
    [restaurantName, setRestaurantName] = useState(""),
    [dailyLimitDraft, setDailyLimitDraft] = useState("10"),
    [error, setError] = useState("");
  const { status: saveStatus, error: saveError, schedule: scheduleSave, reset: resetSave } = useAutoSave<AutomationSettings>(id, async (snapshot) => {
    if (!plus) throw new Error(IA_PLUS_FEATURE_MESSAGE);
    if (!id) throw new Error("Restaurante não encontrado.");
    if (AUTOMATION_KINDS.some((kind) => !snapshot[kind].message.trim()))
      throw new Error("Preencha as mensagens antes de salvar automaticamente.");
    await crmRequest("/api/automations", id, {
      method: "PUT",
      body: JSON.stringify(snapshot),
    });
  });
  const marketingExposureRef = usePlusExposure("marketing_page", settings !== null);
  const editorRefs = useRef<Record<AutomationKind, TemplateEditorHandle | null>>({ cart: null, reactivation: null, habit: null });
  const [openVariables, setOpenVariables] = useState<AutomationKind | null>(null);
  const [history, setHistory] = useState<HistoryRow[]>([]);
  const [historyPage, setHistoryPage] = useState(0);
  const [historyTotal, setHistoryTotal] = useState(0);
  const [historyLoading, setHistoryLoading] = useState(true);
  const [historyError, setHistoryError] = useState("");
  useEffect(() => {
    setHistoryPage(0);
  }, [id]);
  useEffect(() => {
    setHistory([]);
    setHistoryTotal(0);
    setHistoryError("");
    setHistoryLoading(Boolean(id));
    if (!id) return;
    const controller = new AbortController();
    void crmRequest(`/api/automations?history=1&page=${historyPage}`, id, { signal: controller.signal })
      .then((data: { history: HistoryRow[]; total: number }) => {
        if (!controller.signal.aborted) {
          setHistory(data.history);
          setHistoryTotal(data.total);
        }
      })
      .catch((e) => {
        if (!controller.signal.aborted)
          setHistoryError(e instanceof Error ? e.message : "Não foi possível carregar o histórico.");
      })
      .finally(() => {
        if (!controller.signal.aborted) setHistoryLoading(false);
      });
    return () => controller.abort();
  }, [id, historyPage]);
  const automationVariables = useMemo<TemplateVariable[]>(() => [
    { key: "NOME_DO_RESTAURANTE", label: "Nome do restaurante", token: "{{restaurante}}", value: restaurantName || "Restaurante" },
    { key: "NOME_DO_CLIENTE", label: "Nome do cliente", token: "{{nome}}", value: "Cliente" },
  ], [restaurantName]);
  useEffect(() => {
    setSettings(null);
    setRestaurantName("");
    setDailyLimitDraft("10");
    setOpenVariables(null);
    setError("");
    if (!id) return;
    const controller = new AbortController();
    const checkedAt = Date.now();
    void crmRequest("/api/automations", id, { signal: controller.signal })
      .then((data) => {
        if (controller.signal.aborted) return;
        setSettings(data.settings);
        if (typeof data.plus === "boolean") useCreationStore.getState().rememberPlus(id, data.plus, checkedAt);
        setOffers(data.offers);
        setConnected(data.connected);
        setRestaurantName(data.restaurantName);
        setDailyLimitDraft(String(data.settings.dailyTotalLimit));
        resetSave(data.plus ? "saved" : "idle");
      })
      .catch((e) => {
        if (!controller.signal.aborted) setError(e.message);
      });
    return () => controller.abort();
  }, [id, resetSave]);
  function update(
    kind: AutomationKind,
    patch: Partial<AutomationSettings[AutomationKind]>,
  ) {
    if (!settings || !plus) return;
    const next = { ...settings, [kind]: { ...settings[kind], ...patch } };
    setSettings(next);
    scheduleSave(next);
  }
  function updateDailyLimit(total: number) {
    if (!settings || !plus || total === settings.dailyTotalLimit) return;
    const next = { ...settings, dailyTotalLimit: total };
    setSettings(next);
    scheduleSave(next);
  }
  if (!settings && !error) {
    return (
      <PageLoader label="Carregando automações" />
    );
  }
  return (
    <div ref={marketingExposureRef} className="mx-auto max-w-6xl space-y-6 px-4 pb-20 pt-8 sm:px-6">
      <PageSaveHeader>
<div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-3xl panel-type-3xl font-bold panel-weight-medium text-gray-900 panel-text-primary">Automações de Marketing WhatsApp</h1>
          <p className="mt-2 text-sm panel-type-sm text-gray-500 panel-text-secondary">
            Recupere carrinhos, reative clientes e incentive novos pedidos automaticamente pelo WhatsApp.
          </p>
        </div>
        <SaveStatus status={saveStatus} className="self-start" />
      </div>
</PageSaveHeader>
      {error || saveError ? (
        <p role="alert" className="text-sm panel-type-sm text-red-600">
          {error || saveError}
        </p>
      ) : null}
      <div className="relative">
      <div
        inert={!plus}
        aria-hidden={!plus}
        className={`space-y-6 ${!plus ? "pointer-events-none select-none opacity-30 saturate-50" : ""}`}
      >
      {settings ? (
        <>
          {!connected ? (
            <WarningBox icon={LucideTriangleAlert} className="w-fit max-w-full">
              <span className="flex flex-wrap items-center gap-x-1.5 gap-y-1">
                <span>Conecte seu</span>
                <PageBadge href="/painel/robo-whatsapp" icon={LucideBot}>
                  Robô WhatsApp
                </PageBadge>
                <span>para realizar os envios. Você já pode configurar as mensagens.</span>
              </span>
            </WarningBox>
          ) : null}
          <div className="space-y-4">
            {historyError ? <p role="alert" className="text-sm panel-type-sm text-red-600">{historyError}</p> : null}
            <DataTable
              loading={historyLoading}
              rows={history}
              rowKey={(row) => row.id}
              emptyMessage={historyError ? "Não foi possível consultar os envios." : "Nenhum envio de automação registrado ainda."}
              columns={[
                {
                  key: "date",
                  label: "Data e hora",
                  render: (row) => <span className="whitespace-nowrap">{formattedHistoryDate(row.occurred_at)}</span>,
                },
                {
                  key: "customer",
                  label: "Cliente",
                  render: (row) => (
                    <div>
                      <p className="font-medium text-gray-900 panel-text-primary">{row.customer_name}</p>
                      {row.phone ? <p className="mt-1 text-gray-500 panel-text-secondary">+{row.phone}</p> : null}
                    </div>
                  ),
                },
                { key: "kind", label: "Automação", render: (row) => AUTOMATION_LABELS[row.kind] },
                {
                  key: "offer",
                  label: "Oferta",
                  render: (row) => !row.offer ? "Sem oferta" : row.offer.startsWith("coupon:") ? "Cupom" : "Promoção",
                },
                {
                  key: "status",
                  label: "Status",
                  render: (row) => (
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge variant={row.status === "sent" ? "success" : "danger"}>
                        {row.status === "sent" ? "Enviado" : "Falhou"}
                      </Badge>
                      {row.demo ? <Badge variant="neutral">Exemplo</Badge> : null}
                    </div>
                  ),
                },
              ]}
            />
            {historyTotal > 10 ? (
              <Pagination
                page={historyPage}
                pageCount={Math.ceil(historyTotal / 10)}
                onChange={setHistoryPage}
                disabled={historyLoading}
              />
            ) : null}
          </div>
          <div className="space-y-5">
            {cardOrder.map((kind) => {
              const rule = settings[kind];
              return (
                <Card key={kind} className="space-y-5">
                  <div className="flex items-start justify-between gap-5">
                    <div>
                      <h2 className="text-lg panel-type-lg font-semibold panel-weight-medium">
                        {AUTOMATION_LABELS[kind]}
                      </h2>
                      <p className="mt-1 max-w-2xl text-sm panel-type-sm text-gray-500 panel-text-secondary">
                        {descriptions[kind](rule.days)}
                      </p>
                    </div>
                    <Switch
                      aria-label={`Ativar ${AUTOMATION_LABELS[kind]}`}
                      checked={rule.enabled}
                      onClick={() => update(kind, { enabled: !rule.enabled })}
                    />
                  </div>
                  <div className="grid gap-5 lg:grid-cols-2">
                    <div className="min-w-0">
                      <p className="mb-2 text-sm panel-type-sm font-medium text-gray-700">Mensagem</p>
                      <TemplateEditor
                        ref={(editor) => { editorRefs.current[kind] = editor; }}
                        value={rule.message}
                        variables={automationVariables}
                        ariaLabel={`Mensagem: ${AUTOMATION_LABELS[kind]}`}
                        onChange={(message) => update(kind, { message: message.slice(0, 1500) })}
                      />
                      <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
                        <button
                          type="button"
                          onClick={() => setOpenVariables(openVariables === kind ? null : kind)}
                          className="cursor-pointer rounded-md panel-control-radius border panel-control-border border-brand/20 px-3 py-2 text-sm panel-type-sm font-medium text-brand panel-accent transition-colors hover:bg-brand/5 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
                        >
                          <PanelIcon icon={LucidePlus} className="mr-2" />
                          Adicionar variável
                        </button>
                        <button
                          type="button"
                          className="cursor-pointer text-xs panel-type-xs font-medium text-brand panel-accent underline underline-offset-2 hover:text-[#c43700] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
                          onClick={() => update(kind, { message: readAutomationSettings(null)[kind].message })}
                        >
                          Restaurar mensagem padrão
                        </button>
                      </div>
                      <VariablePicker
                        variables={automationVariables}
                        open={openVariables === kind}
                        onSelect={(variable) => {
                          editorRefs.current[kind]?.insertVariable(variable);
                          setOpenVariables(null);
                        }}
                      />
                    </div>
                    <div className="min-w-0">
                      <div className="mb-1.5 flex flex-wrap items-center gap-2">
                        <span className="text-xs panel-type-xs font-medium leading-[18px] text-[#1d1d1d]">
                          Promoção ou cupom (opcional)
                        </span>
                        {kind !== "cart" ? <Badge variant="brand" icon={BadgeStarIcon}>Recomendado</Badge> : null}
                      </div>
                      <Dropdown
                        aria-label="Promoção ou cupom (opcional)"
                        value={rule.offer}
                        onChange={(e) => update(kind, { offer: e.target.value })}
                        options={[
                          { value: "", label: "Sem oferta anexada" },
                          ...offers,
                          ...(rule.offer && !offers.some((x) => x.value === rule.offer)
                            ? [{ value: rule.offer, label: "Oferta indisponível — selecione outra" }]
                            : []),
                        ]}
                      />
                    </div>
                  </div>
                  <div className="flex flex-wrap gap-x-6 gap-y-2 border-t border-gray-100 panel-border-standard pt-4 text-xs panel-type-xs text-gray-500 panel-text-secondary">
                    <span>Intervalo por cliente: {rule.cooldownDays} dias</span>
                    {kind === "reactivation" ? <span>Dias sem fazer pedidos: {rule.days}</span> : null}
                  </div>
                </Card>
              );
            })}
          </div>
          <p className="text-xs panel-type-xs leading-relaxed text-gray-500 panel-text-secondary">
            Não enviamos ofertas para clientes que responderam SAIR. No máximo uma
            automação por cliente a cada 24 horas. Novos pedidos impedem a
            recuperação do carrinho. Responder SAIR cancela os próximos envios.
            As respostas usam menus e ações definidas.
          </p>
          <Card className="space-y-4">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-lg panel-type-lg font-semibold panel-weight-medium text-gray-900 panel-text-primary">Limite diário de mensagens</h2>
              <Badge variant="notRecommended">Não recomendado</Badge>
            </div>
            <p className="max-w-3xl text-sm panel-type-sm leading-relaxed text-gray-600 panel-text-secondary">
              As três automações compartilham este limite diário por restaurante.
              Aumentar o limite pode elevar o risco de restrições ou bloqueio do número pelo WhatsApp.
            </p>
            <div className="max-w-xs">
              <Input
                label="Máximo total de mensagens por dia"
                type="number"
                min={1}
                max={MAX_AUTOMATION_DAILY_LIMIT}
                step={1}
                value={dailyLimitDraft}
                onChange={(event) => {
                  const value = event.target.value;
                  if (!/^\d{0,4}$/.test(value)) return;
                  setDailyLimitDraft(value);
                  const total = Number(value);
                  if (value !== "" && total >= 1 && total <= MAX_AUTOMATION_DAILY_LIMIT) {
                    updateDailyLimit(total);
                  }
                }}
                onBlur={() => {
                  const total = Number(dailyLimitDraft);
                  if (!dailyLimitDraft || !Number.isInteger(total) || total < 1 || total > MAX_AUTOMATION_DAILY_LIMIT) {
                    setDailyLimitDraft(String(settings.dailyTotalLimit));
                  }
                }}
              />
            </div>
          </Card>
        </>
      ) : null}
      </div>
      {plus === false && settings ? (
        <div className="absolute inset-x-0 top-10 z-10 flex justify-center px-3 sm:top-20">
          <Card className="w-full max-w-2xl overflow-hidden border panel-control-border !border-[#f3d7c7] !p-0 text-left shadow-xl">
            <div className="border-b border-[#f3d7c7] bg-[linear-gradient(115deg,#fffaf6_0%,#fff1e8_54%,#ffdfca_100%)] p-5 sm:p-7">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="relative h-9 w-40 max-w-full">
                  <Image
                    src="/logos/PlusCombinationMarkLogo_Brand.png"
                    alt="iMenu Plus"
                    fill
                    sizes="160px"
                    className="object-contain object-left"
                  />
                </div>
                <span className="rounded-full bg-orange-50 px-3 py-1 text-xs panel-type-xs font-semibold panel-weight-medium text-brand panel-accent">
                  Marketing pelo WhatsApp
                </span>
              </div>
              <h2 className="mt-4 text-2xl panel-type-2xl font-bold panel-weight-medium leading-tight text-gray-900 panel-text-primary">
                Venda mais para quem já conhece seu restaurante
              </h2>
              <p className="mt-2 text-sm panel-type-sm leading-6 text-gray-600 panel-text-secondary">
                Transforme carrinhos abandonados e clientes inativos em oportunidades de venda. O iMenu envia as mensagens automaticamente pelo WhatsApp.
              </p>
              <div className="mt-5 flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-baseline gap-1.5"><strong className="text-3xl font-bold tracking-tight text-gray-900">{IA_PLUS_PRICE_LABEL}</strong><span className="text-xs text-gray-600">/mês</span></div>
                <Button type="button" className="w-full sm:w-auto" onClick={() => setPlusOpen(true)} rightIcon={<PanelIcon icon={ArrowRight} aria-hidden="true" />}>Quero iMenu Plus</Button>
              </div>
            </div>
            <div className="p-5 sm:p-6">
              <div className="grid gap-2.5">
                <div className="flex items-start gap-3 rounded-[10px] border border-[#e2e5e9] p-3">
                  <span className="flex size-10 shrink-0 items-center justify-center rounded-lg panel-radius-card bg-brand/10 text-[#c43700]">
                    <PanelIcon icon={ShoppingCart} iconSize={20} aria-hidden="true" />
                  </span>
                  <div>
                    <h3 className="text-sm panel-type-sm font-semibold panel-weight-medium text-gray-900 panel-text-primary">Recupere vendas perdidas</h3>
                    <p className="mt-1 text-sm panel-type-sm leading-5 text-gray-600 panel-text-secondary">
                      Incentive a conclusão de pedidos abandonados, com a imagem do produto quando disponível.
                    </p>
                  </div>
                </div>
                <div className="flex items-start gap-3 rounded-[10px] border border-[#e2e5e9] p-3">
                  <span className="flex size-10 shrink-0 items-center justify-center rounded-lg panel-radius-card bg-brand/10 text-[#c43700]">
                    <PanelIcon icon={UserRoundCheck} iconSize={20} aria-hidden="true" />
                  </span>
                  <div>
                    <h3 className="text-sm panel-type-sm font-semibold panel-weight-medium text-gray-900 panel-text-primary">Traga clientes de volta</h3>
                    <p className="mt-1 text-sm panel-type-sm leading-5 text-gray-600 panel-text-secondary">
                      Reative quem está há dias sem comprar, com cupons ou promoções opcionais.
                    </p>
                  </div>
                </div>
                <div className="flex items-start gap-3 rounded-[10px] border border-[#e2e5e9] p-3">
                  <span className="flex size-10 shrink-0 items-center justify-center rounded-lg panel-radius-card bg-brand/10 text-[#c43700]">
                    <PanelIcon icon={CalendarClock} iconSize={20} aria-hidden="true" />
                  </span>
                  <div>
                    <h3 className="text-sm panel-type-sm font-semibold panel-weight-medium text-gray-900 panel-text-primary">Incentive compras recorrentes</h3>
                    <p className="mt-1 text-sm panel-type-sm leading-5 text-gray-600 panel-text-secondary">
                      Aproveite os hábitos de compra para lembrar seus clientes no momento certo.
                    </p>
                  </div>
                </div>
              </div>
              <div className="mt-3 rounded-lg panel-radius-card bg-[#f7f8fa] px-4 py-3">
                <p className="text-sm panel-type-sm leading-5 text-gray-700">
                  <strong>Menos trabalho, mais oportunidades:</strong> personalize mensagens e ofertas e acompanhe os envios.
                </p>
              </div>
            </div>
          </Card>     </div>
      ) : null}
      </div>
      {id ? <IaPlusSalesModal open={plusOpen} onClose={() => setPlusOpen(false)} restaurantId={id} contextFeature="marketing" contextMessage="Recupere carrinhos e incentive novas compras automaticamente pelo WhatsApp com o iMenu Plus." onPaid={() => window.location.reload()} /> : null}
    </div>
  );
}
