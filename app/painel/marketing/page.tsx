"use client";
import MarketingCampaign from "@/components/restaurant-owner/promocoes/MarketingCampaign";
import { PageSaveHeader } from "@/components/ui/SaveStatus";
import { useEffect, useMemo, useRef, useState } from "react";
import PageBadge from "@/components/ui/PageBadge";
import { useCreationStore, useRestaurantPlus } from "@/lib/stores/restaurant-owner/creationStore";
import { crmRequest } from "@/lib/api/crm";
import {
  AUTOMATION_KINDS,
  AUTOMATION_LABELS,
  readAutomationSettings,
  normalizeCustomerPhone,
  MAX_AUTOMATION_DAILY_LIMIT,
  type AutomationSettings,
  type AutomationKind,
} from "@/lib/services/crmRules";
import PlusFeaturePaywall from "@/components/restaurant-owner/ia-vendas/PlusFeaturePaywall";
import Input from "@/components/ui/Input";
import DataTable from "@/components/ui/DataTable";
import InitialsAvatar from "@/components/ui/InitialsAvatar";
import CustomerDetailsModal from "@/components/restaurant-owner/clientes/CustomerDetailsModal";
import { PanelModalSlot } from "@/components/restaurant-owner/PanelModalProvider";
import { formatPhone } from "@/lib/dev/dashboardFormat";
import Pagination from "@/components/ui/Pagination";
import Badge from "@/components/ui/Badge";
import Dropdown from "@/components/ui/Dropdown";
import ConfigurationCard from "@/components/ui/ConfigurationCard";
import SaveStatus from "@/components/ui/SaveStatus";
import { PageLoader } from "@/components/ui/Loader";
import IaPlusSalesModal from "@/components/restaurant-owner/ia-vendas/IaPlusSalesModal";
import { usePlusExposure } from "@/lib/analytics/plusExposure";
import { IA_PLUS_FEATURE_MESSAGE } from "@/lib/addons/products";
import { useAutoSave } from "@/lib/utils/useAutoSave";
import WarningBox from "@/components/ui/WarningBox";
import { PanelIcon } from "@/components/ui/PanelIcon";

import { TriangleAlert as LucideTriangleAlert, Bot as LucideBot, Plus as LucidePlus, Star as BadgeStarIcon } from "lucide-react";
import { TemplateEditor, VariablePicker, type TemplateEditorHandle, type TemplateVariable } from "@/components/ui/WhatsAppTemplateEditor";

const descriptions: Record<AutomationKind, (days: number) => string> = {
  loyalty: (days) => `Clientes com pelo menos metade dos pedidos da meta ou uma recompensa disponível recebem um lembrete até ${days} dias antes da validade expirar.`,
  cart: () => "Clientes com produtos no carrinho sem movimentação há pelo menos 30 minutos recebem uma mensagem no WhatsApp, com a imagem do item mais importante do seu carrinho abandonado.",
  reactivation: (days) => `Clientes que não fazem pedidos há pelo menos ${days} dias recebem uma mensagem no WhatsApp.`,
  habit: () => "Clientes com padrões de horário, produto ou dia da semana em pelo menos duas datas dos últimos 90 dias recebem uma mensagem 2 horas antes do horário previsto.",
};
const cardOrder: AutomationKind[] = ["habit", "reactivation", "cart", "loyalty"];

type HistoryRow = {
  id: string;
  kind: AutomationKind | "campaign";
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
  const editorRefs = useRef<Record<AutomationKind, TemplateEditorHandle | null>>({ cart: null, reactivation: null, habit: null, loyalty: null });
  const [openVariables, setOpenVariables] = useState<AutomationKind | null>(null);
  const [history, setHistory] = useState<HistoryRow[]>([]);
  const [historyPage, setHistoryPage] = useState(0);
  const [historyTotal, setHistoryTotal] = useState(0);
  const [historyLoading, setHistoryLoading] = useState(true);
  const [historyError, setHistoryError] = useState("");
  const [profile, setProfile] = useState<{ restaurantId: string; phone: string; name: string } | null>(null);
  const [profileOpen, setProfileOpen] = useState(false);
  useEffect(() => { setProfileOpen(false); setProfile(null); }, [id, plus]);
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
      {id && plus === false && settings && (
        <MarketingCampaign key={id} id={id} connected={connected} offers={[]} dailyLimit={settings.dailyTotalLimit} cancelOnly />
      )}
      <PlusFeaturePaywall feature="marketing" locked={!plus} showOffer={plus === false && Boolean(settings)}
        onUpgrade={() => setPlusOpen(true)} contentClassName="space-y-6">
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
          {id && plus === true && <MarketingCampaign key={id} id={id} connected={connected} offers={offers} dailyLimit={settings.dailyTotalLimit} />}
          <div className="space-y-4">
            {historyError ? <p role="alert" className="text-sm panel-type-sm text-red-600">{historyError}</p> : null}
            <div className="[&_[data-ui=table]::-webkit-scrollbar]:h-[6px] [&_table]:table-fixed [&_table]:min-w-[780px]">
            <DataTable
              loading={historyLoading}
              rows={history}
              rowKey={(row) => row.id}
              emptyMessage={historyError ? "Não foi possível consultar os envios." : "Nenhum envio de automação registrado ainda."}
              columns={[
                {
                  key: "customer",
                  label: "Cliente",
                  className: "w-[36%]",
                  render: (row) => {
                    const phone = normalizeCustomerPhone(row.phone);
                    const name = row.customer_name || "Sem nome";
                    const cell = (
                      <>
                        <InitialsAvatar name={name} colorKey={phone || row.id} />
                        <div className="min-w-0 flex-1">
                          <p className="truncate font-medium text-gray-900 panel-text-primary" title={name}>{name}</p>
                          <p className="mt-1 truncate text-gray-500 panel-text-secondary" title={row.phone ? formatPhone(row.phone) : undefined}>
                            {row.phone ? formatPhone(row.phone) : "Telefone não identificado"}
                          </p>
                        </div>
                      </>
                    );
                    return !row.demo && phone && id && plus === true ? (
                      <button type="button" aria-label={`Abrir perfil de ${name}`}
                        className="flex w-full min-w-0 cursor-pointer items-center gap-3 text-left focus-visible:outline-2 focus-visible:outline-brand"
                        onClick={() => { setProfile({ restaurantId: id, phone, name }); setProfileOpen(true); }}>
                        {cell}
                      </button>
                    ) : <div className="flex min-w-0 items-center gap-3">{cell}</div>;
                  },
                },
                { key: "kind", label: "Automação", className: "w-[20%]", render: (row) => row.kind === "campaign" ? "Campanha" : AUTOMATION_LABELS[row.kind] },
                {
                  key: "offer",
                  label: "Oferta",
                  className: "w-[13%]",
                  render: (row) => !row.offer ? "Sem oferta" : row.offer.startsWith("coupon:") ? "Cupom" : "Promoção",
                },
                {
                  key: "date",
                  label: "Data e hora",
                  className: "w-[17%]",
                  render: (row) => <span className="whitespace-nowrap">{formattedHistoryDate(row.occurred_at)}</span>,
                },
                {
                  key: "status",
                  label: "Status",
                  className: "w-[14%]",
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
            </div>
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
              const variables: TemplateVariable[] = kind === "loyalty" ? [...automationVariables, {
                key: "FIDELIDADE", label: "Validade da fidelidade", token: "{{fidelidade}}",
                value: "Sua recompensa expira em 3 dias!",
                examples: ["Faltam 2 pedidos para sua recompensa. Seus selos expiram em 3 dias!", "Sua recompensa expira em 3 dias!"],
              }] : automationVariables;
              return (
                <ConfigurationCard
                  key={kind}
                  contentClassName="space-y-5"
                  collapse={{ defaultOpen: false }}
                  title={AUTOMATION_LABELS[kind]}
                  description={descriptions[kind](rule.days)}
                  ariaLabel={`Ativar ${AUTOMATION_LABELS[kind]}`}
                  checked={rule.enabled}
                  onChange={(enabled) => update(kind, { enabled })}
                >
                  <div className="grid gap-5 lg:grid-cols-2">
                    <div className="min-w-0">
                      <p className="mb-2 text-sm panel-type-sm font-medium text-gray-700">Mensagem</p>
                      <TemplateEditor
                        ref={(editor) => { editorRefs.current[kind] = editor; }}
                        value={rule.message}
                        variables={variables}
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
                        variables={variables}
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
                        {kind !== "cart" && kind !== "loyalty" ? <Badge variant="recommended">Recomendado<PanelIcon icon={BadgeStarIcon} className="shrink-0" aria-hidden="true" /></Badge> : null}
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
                  {kind !== "loyalty" && (
                    <div className="flex flex-wrap gap-x-6 gap-y-2 text-xs panel-type-xs text-gray-500 panel-text-secondary">
                      <span>Intervalo por cliente: {rule.cooldownDays} dias</span>
                      {kind === "reactivation" ? <span>Dias sem fazer pedidos: {rule.days}</span> : null}
                    </div>
                  )}
                </ConfigurationCard>
              );
            })}
          </div>
          <p className="text-xs panel-type-xs leading-relaxed text-gray-500 panel-text-secondary">
            Não enviamos ofertas para clientes que responderam SAIR. No máximo uma
            automação por cliente a cada 24 horas. Novos pedidos impedem a
            recuperação do carrinho. Responder SAIR cancela os próximos envios.
            As respostas usam menus e ações definidas.
          </p>
          <ConfigurationCard
            className="space-y-4"
            title="Limite diário de mensagens"
            titleBadge={<Badge variant="notRecommended">Não recomendado</Badge>}
            description="Campanhas e automações compartilham este limite diário por restaurante. Aumentar o limite pode elevar o risco de restrições ou bloqueio do número pelo WhatsApp."
          >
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
          </ConfigurationCard>
        </>
      ) : null}
      </PlusFeaturePaywall>
      {id && plus === true && profile?.restaurantId === id && (
        <PanelModalSlot kind="customer" open={profileOpen}>
          <CustomerDetailsModal key={`${id}:${profile.phone}`} restaurantId={id}
            selected={profile} open={profileOpen} onClose={() => setProfileOpen(false)} />
        </PanelModalSlot>
      )}
      {id ? <IaPlusSalesModal open={plusOpen} onClose={() => setPlusOpen(false)} restaurantId={id} contextFeature="marketing" contextMessage="Recupere carrinhos e incentive novas compras automaticamente pelo WhatsApp com o iMenu Plus." onPaid={() => window.location.reload()} /> : null}
    </div>
  );
}
