"use client";
import { CARD_AT_DELIVERY_LABELS, normalizeAllowedPaymentMethods } from "@/lib/payments/deliveryMethods";
import Image from "next/image";
import { useEffect, useState, type ReactNode } from "react";
import { ArrowUpRight, Lock, TrendingUp, TriangleAlert } from "lucide-react";
import { CollapsibleChevron, CollapsibleContent, useCollapsible } from "@/components/ui/CollapsibleSection";
import styles from "./AnalysisReport.module.css";
import Button from "@/components/ui/Button";
import WarningBox from "@/components/ui/WarningBox";
import Badge from "@/components/ui/Badge";
import Tooltip from "@/components/ui/Tooltip";
import { IA_PLUS_FEATURE_MESSAGE, IA_PLUS_MENU_ORDERING } from "@/lib/addons/products";
import { same, operationReviewStatus, supportsIndividualReview, type Action, type Data, type Operation } from "@/lib/ia-vendas/types";
import { recommendMenuBrandColor } from "@/lib/menu/brandColor";
import { categoryScheduleDetails } from "@/lib/menu/categorySchedule";
import { formatVacationDate, parseVacationPeriod } from "@/lib/menu/storeHoursOverride";
import { descriptionDiff } from "@/lib/ia-vendas/descriptionDiff";
import { PanelIcon } from "@/components/ui/PanelIcon";
export function SalesDisclosure({ label, children }: { label: string; children: ReactNode }) {
  const disclosure = useCollapsible();

  return (
    <div className={styles.disclosure}>
      <button {...disclosure.triggerProps} className={styles.disclosureTrigger}>
        {label}
        <span className="flex h-[13px] w-[13px] shrink-0 items-center justify-center">
          <CollapsibleChevron expanded={disclosure.expanded} size="sm" />
        </span>
      </button>
      <CollapsibleContent id={disclosure.contentId} expanded={disclosure.expanded}>
        {children}
      </CollapsibleContent>
    </div>
  );
}

export function imagePreviewProgress(elapsedMs: number) {
  const elapsed = Number.isFinite(elapsedMs) ? Math.max(0, elapsedMs) : 0;
  return Math.min(99, Math.floor(elapsed <= 9000 ? elapsed * 95 / 9000 : 95 + (elapsed - 9000) / 2500));
}

function ImagePreviewComparison({ title, before, after, pending = false, startedAt, failed = false }: {
  title: string;
  before?: string | null;
  after?: string | null;
  pending?: boolean;
  startedAt?: string;
  failed?: boolean;
}) {
  const [progress, setProgress] = useState(0);
  useEffect(() => {
    if (!pending || !startedAt) return;
    const update = () => setProgress(imagePreviewProgress(Date.now() - Date.parse(startedAt)));
    update();
    const timer = window.setInterval(update, 100);
    return () => window.clearInterval(timer);
  }, [pending, startedAt]);
  return (
    <div className="grid grid-cols-2 gap-3 min-[1920px]:gap-5">
      {([["Antes", before], ["Depois", after]] as const).map(([label, url]) => {
        const generated = label === "Depois";
        const loading = generated && pending;
        const percent = startedAt ? progress : 0;
        return (
          <figure key={label}>
            <div className="relative aspect-square overflow-hidden rounded-lg panel-radius-card bg-gray-100 panel-bg-soft">
              {url ? (
                <Image src={url} alt={`${label}: ${title}`} fill unoptimized className="object-contain" />
              ) : loading ? (
                <div className="absolute inset-0 overflow-hidden bg-[var(--im-menu-raised,#e5e7eb)]">
                  <div className="absolute inset-0 -translate-x-full animate-[shimmer_2s_infinite] ease-linear bg-gradient-to-r from-transparent via-[var(--im-menu-shimmer,rgba(255,255,255,0.6))] to-transparent motion-reduce:animate-none" />
                </div>
              ) : (
                <span className="flex h-full items-center justify-center text-xs panel-type-xs text-gray-500 panel-text-secondary">
                  {generated && failed ? "Imagem indisponível" : "Sem imagem"}
                </span>
              )}
              {loading && (
                <span role="progressbar" aria-label={`Geração da imagem: ${title}`} aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent}
                  className="absolute bottom-2 right-2 rounded bg-white/90 px-1.5 py-0.5 text-[11px] font-medium tabular-nums text-gray-700">
                  {percent}%
                </span>
              )}
            </div>
            <figcaption className="mt-1 text-center text-xs panel-type-xs text-gray-500 panel-text-secondary min-[1920px]:mt-2 min-[1920px]:text-sm">
              {label}
            </figcaption>
          </figure>
        );
      })}
    </div>
  );
}

export function PendingImageCard({ card }: { card: Data }) {
  const failed = card.type === "image_failed";
  const title = `Atualizar imagem: ${card.label}`;
  return (
    <article className="my-4 rounded-[12px] border panel-control-border border-[var(--panel-border)] bg-[var(--panel-background)] p-3 min-[1920px]:px-6 min-[1920px]:py-5">
      <div className="mb-2 flex flex-wrap items-start justify-between gap-2 min-[1920px]:mb-3 min-[1920px]:gap-4">
        <h3 className="font-semibold panel-weight-medium text-gray-900 panel-text-primary min-[1920px]:text-lg">{title}</h3>
        <Badge variant="neutral">{failed ? "Não concluído" : "Gerando imagem…"}</Badge>
      </div>
      <ImagePreviewComparison title={title} before={card.before} pending={!failed} startedAt={card.started_at} failed={failed} />
      {failed && <p role="status" className="mt-3 text-xs panel-type-xs text-red-700">{card.error}</p>}
    </article>
  );
}

const labels: Record<string, string> = {
  name: "Nome",
  description: "Descrição",
  price_cents: "Preço",
  image_path: "Imagem",
  logo_url: "Logo",
  banner_url: "Banner",
  category_id: "Categoria",
  item_id: "Produto",
  item_subcategory_id: "Grupo de complementos",
  position: "Posição",
  is_available: "Disponível",
  stock_enabled: "Controle de estoque",
  stock_quantity: "Estoque",
  type: "Tipo",
  value: "Desconto",
  active: "Ativo",
  is_active: "Ativo",
  starts_at: "Início",
  ends_at: "Término",
  code: "Código",
  discount_type: "Tipo de desconto",
  discount_value: "Desconto",
  max_discount_value: "Desconto máximo",
  min_order_value: "Pedido mínimo",
  quantity: "Quantidade",
  unlimited_quantity: "Quantidade ilimitada",
  start_date: "Data inicial",
  end_date: "Data final",
  available_days: "Dias disponíveis",
  start_time: "Hora inicial",
  end_time: "Hora final",
  origins: "Canais",
  show_coupon: "Mostrar cupom",
  one_coupon_per_user: "Uma utilização por cliente",
  goal_count: "Meta de pedidos",
  completion_expiry_days: "Prazo para completar a meta",
  reward_expiry_days: "Prazo para resgatar a recompensa",
  closing: "Encerramento gradual",
  min_order_value_cents: "Pedido mínimo",
  reward_item_id: "Recompensa",
  reward_subitem_ids: "Complementos da recompensa",
  additional_rewards: "Itens extras da recompensa",
  subitem_ids: "Complementos incluídos",
  min_select: "Seleção mínima",
  max_select: "Seleção máxima",
  allow_multiple_units: "Permitir várias unidades",
  url_slug: "Link público",
  min_order_cents: "Pedido mínimo",
  availability_json: "Horários",
  vacation_period: "Férias da loja",
  availability_schedule: "Horários de exibição do item",
  is_closed: "Fechamento manual até",
  small_city_mode_enabled: "CEP opcional na entrega",
  delivery_disabled: "Entregas",
  auto_accept_orders: "Aceite automático",
  vitrine_enabled: "Modo Vitrine",
  preorder_only: "Somente encomendas",
  preorder_min_days: "Antecedência mínima",
  preorder_availability_json: "Horários para encomendas",
  address: "Endereço da loja",
  pickup_enabled: "Retirada",
  allowed_payment_methods: "Formas de pagamento",
  dark_menu_enabled: "Tema do cardápio",
  menu_brand_color: "Cor de destaque",
  prep_time_min_minutes: "Preparo mínimo",
  prep_time_max_minutes: "Preparo máximo",
  prep_time_source: "Origem do prazo",
  force_whatsapp_order_confirmation: "Confirmação por WhatsApp",
  allow_future_order_scheduling: "Agendamento",
  delivery_fee_mode: "Cálculo da entrega",
  delivery_fee_json: "Taxas por raio",
  delivery_neighborhood_fee_json: "Taxas por bairro",
  automatic_promotions: "Promoções automáticas",
  pizza_settings: "Configuração de pizza",
  message_templates: "Mensagens do WhatsApp",
  is_enabled: "Ativado",
  ga4_id: "Google Analytics",
  gtm_id: "Google Tag Manager",
  meta_pixel_id: "Meta Pixel",
  radius_km: "Raio (km)",
  fee_cents: "Taxa",
  time_minutes: "Prazo (min)",
  enabled: "Ativado",
  pricing_rule: "Regra de preço",
  max_flavors: "Máximo de sabores",
  category_ids: "Categorias",
  same_category_only: "Mesma categoria",
  open: "Abre",
  close: "Fecha",
  rules: "Regras",
  benefits: "Benefícios",
  show_on_menu: "Mostrar no cardápio",
  delivery: "Entrega",
  mesa: "Mesa",
  allow_coupon: "Permite cupom",
  days: "Dias",
  cents: "Valor",
  neighborhood: "Bairro",
  city: "Cidade",
  state: "Estado",
  aliases: "Nomes alternativos",
  comparison: "Comparação",
  automations: "Automações",
  dailyTotalLimit: "Limite diário",
  cart: "Carrinho abandonado",
  reactivation: "Reativação",
  habit: "Hábito de compra",
  loyalty: "Fidelidade",
  message: "Mensagem",
  cooldownDays: "Intervalo entre envios (dias)",
  offer: "Oferta",
};
const entities: Record<string, string> = {
  restaurants: "Configuração da loja",
  categories: "Categoria",
  items: "Produto",
  item_subcategories: "Grupo de complementos",
  subitems: "Complemento",
  upsell: "Upsell",
  menu_order_settings: IA_PLUS_MENU_ORDERING.title,
  promotions: "Promoção",
  coupons: "Cupom",
  loyalty_programs: "Fidelidade",
  restaurant_tables: "Mesa",
  tracking_integrations: "Rastreamento",
  whatsapp_bot_settings: "WhatsApp",
  menu: "Cardápio",
};
const values: Record<string, string> = {
  percent: "Percentual",
  fixed: "Valor fixo",
  delivery: "Entrega",
  retirada: "Retirada",
  autoatendimento: "Mesa",
  pix: "Pix",
  dinheiro: "Dinheiro",
  "pix-entrega": "Pix (Na entrega)",
  ...CARD_AT_DELIVERY_LABELS,
  radius: "Por raio",
  neighborhood: "Por bairro",
  highest: "Maior valor",
  average: "Média",
  manual: "Manual",
  product: "Produto",
  weekdays: "Dias da semana",
  minimum: "Pedido mínimo",
  gte: "Maior ou igual",
  gt: "Maior que",
};
const templateLabels: Record<string, string> = {
  welcome: "Boas-vindas",
  menu_link: "Link do cardápio",
  delivery: "Entrega",
  payment: "Pagamento",
  order_status_found: "Status do pedido",
  handoff: "Atendimento humano",
  order_tracking: "Acompanhamento do pedido",
  status_notification: "Atualização de status",
};
export const money = (cents: number) =>
  new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" }).format(
    cents / 100,
  );
function display(
  k: string,
  v: any,
  refs: Record<string, string>,
  op?: Data,
): string {
  if (k === "delivery_disabled") return v ? "Desativadas" : "Ativadas";
  if (k === "address" && v) return [v.street, v.number, v.complement, v.neighborhood, v.city, v.state, v.cep].filter(Boolean).join(", ");

  if (k === "vacation_period") {
    const period = parseVacationPeriod(v);
    return period ? `${formatVacationDate(period.startDate)} a ${formatVacationDate(period.endDate)}` : "Sem férias";
  }
  if (k === "availability_schedule") return categoryScheduleDetails(v) ?? "Sem agendamento no item";
  if (k === "dark_menu_enabled") return v === true ? "Escuro" : "Claro";
  if (k === "completion_expiry_days" || k === "reward_expiry_days") return v == null ? "Sem prazo" : `${v} ${v === 1 ? "dia" : "dias"}`;
  if (k === "menu_brand_color") {
    if (v == null) return "Laranja (padrão)";
    const recommended = v === op?.values?.menu_brand_color ? recommendMenuBrandColor(v) : null;
    return recommended ? `${v} (melhor contraste: ${recommended})` : String(v);
  }
  if (v == null || v === "") return "Não definido";
  if (typeof v === "boolean") return v ? "Sim" : "Não";
  if (typeof v === "number") {
    if (k === "preorder_min_days") return v === 1 ? "1 dia" : v + " dias";
    if (k === "prep_time_min_minutes" || k === "prep_time_max_minutes") return v + " min";
    if (k === "position") return `${v + 1}°`;
    if (
      k.includes("cents") ||
      k === "cents" ||
      (k === "value" &&
        op?.entity === "promotions" &&
        op?.values?.type === "fixed")
    )
      return money(v);
    if (k === "discount_value" && op?.values?.discount_type === "percent")
      return `${v * 100}%`;
    if (["max_discount_value", "min_order_value", "discount_value"].includes(k))
      return money(v * 100);
    if (k === "value" && op?.values?.type === "percent") return `${v}%`;
    return String(v);
  }
  if (Array.isArray(v)) {
    if (k === "available_days")
      return v.map((day) => weekdayNames[Number(day)] || String(day)).join(", ");
    if (k === "allowed_payment_methods")
      return normalizeAllowedPaymentMethods(v).map((value) => values[value] || value).join(", ");
    if (k === "origins")
      return v.map((value) => values[String(value)] || String(value)).join(", ");
    if (k === "additional_rewards")
      return v.length ? v.map((reward) => {
        const name = refs[reward.item_id] || "Produto não identificado";
        const complements = display("subitem_ids", reward.subitem_ids, refs);
        return complements ? `${name} (${complements})` : name;
      }).join("\n") : "Sem itens extras";
    if (["reward_subitem_ids", "subitem_ids", "category_ids"].includes(k))
      return v.map((value) => refs[String(value)] || (k === "category_ids" ? "Categoria não identificada" : "Complemento não identificado")).join(", ");
    return v.map((x) => display("", x, refs)).join("\n");
  }
  if (typeof v === "object") {
    if (k === "message_templates")
      return Object.entries(v)
        .map(
          ([key, value]) =>
            `${templateLabels[key] || key}: ${String(value ?? "Não definido")}`,
        )
        .join("\n\n");
    return Object.entries(v)
      .map(
        ([key, value]) => `${labels[key] || key}: ${display(key, value, refs)}`,
      )
      .join("\n");
  }
  if (["start_date", "end_date"].includes(k) && /^\d{4}-\d{2}-\d{2}$/.test(String(v))) {
    const [year, month, day] = String(v).split("-");
    return `${day}/${month}/${year}`;
  }
  if (k === "is_closed") {
    const match = String(v).match(/^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})/);
    if (match) return `${match[3]}/${match[2]}/${match[1]} ${match[4]}:${match[5]}`;
  }
  if (["starts_at", "ends_at"].includes(k)) {
    const date = new Date(String(v));
    if (!Number.isNaN(date.getTime()))
      return new Intl.DateTimeFormat("pt-BR", {
        day: "2-digit",
        month: "2-digit",
        year: "numeric",
        hour: "2-digit",
        minute: "2-digit",
        timeZone: "America/Sao_Paulo",
      }).format(date);
  }
  if (["start_time", "end_time"].includes(k))
    return String(v).slice(0, 5);
  if (k === "item_id") {
    const label = op?.label;
    const ownItem = op?.values?.item_id ?? op?.before?.item_id;
    return refs[String(v)] || (["promotions", "upsell"].includes(op?.entity) && ownItem === v && label && label !== op?.entity && !/^[0-9a-f]{8}-[0-9a-f-]{27}$/i.test(label) ? label : "Produto não identificado");
  }
  if (k === "offer" && /^(coupon|promotion):/.test(v)) {
    const [kind, id] = String(v).split(":");
    return refs[id] || (kind === "coupon" ? "Cupom selecionado" : "Promoção selecionada");
  }
  if (k.endsWith("_id") && /^[0-9a-f]{8}-[0-9a-f-]{27}$/i.test(String(v)))
    return refs[v] || "Registro não identificado";
  return refs[v] || values[v] || String(v);
}

function subject(op: Operation, refs: Record<string, string>) {
  const merged = { ...(op.before || {}), ...op.values };
  const relatedItem =
    ["upsell", "promotions"].includes(op.entity) && merged.item_id
      ? refs[merged.item_id]
      : null;
  return String(
    relatedItem ||
      refs[op.id] ||
      merged.name ||
      merged.code ||
      (op.label !== op.entity ? op.label : "") ||
      entities[op.entity] ||
      op.label,
  );
}

function strong(text: string): ReactNode {
  return <strong className="font-semibold panel-weight-medium text-gray-900 panel-text-primary">{text}</strong>;
}

const weekdayNames = [
  "Domingo",
  "Segunda-feira",
  "Terça-feira",
  "Quarta-feira",
  "Quinta-feira",
  "Sexta-feira",
  "Sábado",
];

function scheduleSlots(value: unknown, day: number) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return [];
  const slots = (value as Record<string, unknown>)[String(day)];
  return Array.isArray(slots)
    ? slots
        .filter(
          (slot): slot is { open: string; close: string } =>
            !!slot &&
            typeof slot === "object" &&
            typeof (slot as Data).open === "string" &&
            typeof (slot as Data).close === "string",
        )
        .map((slot) => `${slot.open}–${slot.close}`)
    : [];
}

function feeLabel(cents: unknown) {
  return money(typeof cents === "number" ? cents : 0);
}

function deliveryRow(value: unknown) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const row = value as Data;
  if (!Number.isFinite(Number(row.radius_km))) return null;
  return {
    key: String(row.radius_km),
    label: `Até ${Number(row.radius_km).toLocaleString("pt-BR")} km`,
    value: `${feeLabel(row.fee_cents)} · ${Number(row.time_minutes) || 0} min`,
  };
}

function neighborhoodRow(value: unknown) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const row = value as Data;
  if (!row.neighborhood) return null;
  const location = [row.neighborhood, row.city, row.state].filter(Boolean).join(" · ");
  return {
    key: [row.neighborhood, row.city, row.state].filter(Boolean).join("|"),
    label: location,
    value: `${feeLabel(row.fee_cents)} · ${Number(row.time_minutes) || 0} min`,
  };
}

function listChangeSummary(
  previous: unknown,
  next: unknown,
  parser: (value: unknown) => { key: string; label: string; value: string } | null,
): ReactNode {
  const before = new Map(
    (Array.isArray(previous) ? previous : [])
      .map(parser)
      .filter((row): row is { key: string; label: string; value: string } => !!row)
      .map((row) => [row.key, row]),
  );
  const after = new Map(
    (Array.isArray(next) ? next : [])
      .map(parser)
      .filter((row): row is { key: string; label: string; value: string } => !!row)
      .map((row) => [row.key, row]),
  );
  const keys = [...new Set([...before.keys(), ...after.keys()])];
  const changes = keys.flatMap((key) => {
    const oldRow = before.get(key),
      newRow = after.get(key);
    if (oldRow?.value === newRow?.value) return [];
    if (!oldRow && newRow)
      return [{ key, label: newRow.label, text: `Adicionar ${newRow.value}.` }];
    if (oldRow && !newRow)
      return [{ key, label: oldRow.label, text: "Remover." }];
    return [{
      key,
      label: newRow?.label || oldRow?.label || key,
      text: `${oldRow?.value || "Não definido"} → ${newRow?.value || "Não definido"}.`,
    }];
  });
  if (!changes.length) return <>Nenhuma alteração.</>;
  return (
    <span className="space-y-1">
      {changes.map(({ key, label, text }) => (
        <span key={key} className="block">
          {strong(label)}: {text}
        </span>
      ))}
    </span>
  );
}

function promotionRule(rule: Data, refs: Record<string, string>) {
  if (rule.type === "weekdays")
    return `dias: ${(Array.isArray(rule.days) ? rule.days : [])
      .map((day: unknown) =>
        (weekdayNames[Number(day)] || String(day)).replace("-feira", ""),
      )
      .join(", ")}`;
  if (rule.type === "minimum")
    return `${rule.comparison === "gt" ? "acima de" : "a partir de"} ${money(Number(rule.cents) || 0)}`;
  if (rule.type === "product")
    return `${Number(rule.quantity) || 0}× ${refs[String(rule.item_id)] || "produto"}`;
  if (rule.type === "category")
    return `${Number(rule.quantity) || 0}× da categoria ${refs[String(rule.category_id)] || "categoria"}`;
  return "regra";
}

function promotionBenefit(benefit: Data, refs: Record<string, string>) {
  if (benefit.type === "delivery") return "entrega grátis";
  if (benefit.type === "percent") return `${Number(benefit.value) || 0}% de desconto`;
  if (benefit.type === "fixed") return `${money(Number(benefit.cents) || 0)} de desconto`;
  if (benefit.type === "product")
    return `${Number(benefit.quantity) || 0}× ${refs[String(benefit.item_id)] || "produto"} grátis`;
  return "benefício";
}

function promotionText(value: Data, refs: Record<string, string>) {
  const channels = [
    value.delivery ? "Delivery" : "",
    value.mesa ? "Mesa" : "",
  ].filter(Boolean);
  const rules = (Array.isArray(value.rules) ? value.rules : [])
    .map((rule) => promotionRule(rule as Data, refs))
    .join("; ");
  const benefits = (Array.isArray(value.benefits) ? value.benefits : [])
    .map((benefit) => promotionBenefit(benefit as Data, refs))
    .join("; ");
  return [
    value.active ? "Ativa" : "Inativa",
    channels.length ? channels.join(" e ") : "Sem canal",
    value.show_on_menu ? "visível no cardápio" : "oculta no cardápio",
    value.allow_coupon ? "aceita cupom" : "não aceita cupom",
    rules ? `Regras: ${rules}` : "Sem regras",
    benefits ? `Benefícios: ${benefits}` : "Sem benefícios",
  ].join(" · ");
}

function promotionsChangeSummary(
  previous: unknown,
  next: unknown,
  refs: Record<string, string>,
): ReactNode {
  const rows = (value: unknown) =>
    new Map(
      (Array.isArray(value) ? value : [])
        .filter((row): row is Data => !!row && typeof row === "object" && !Array.isArray(row))
        .map((row) => [String(row.id || row.name), row]),
    );
  const before = rows(previous),
    after = rows(next),
    keys = [...new Set([...before.keys(), ...after.keys()])];
  const changes = keys.flatMap((key) => {
    const oldRow = before.get(key),
      newRow = after.get(key);
    if (oldRow && newRow && JSON.stringify(oldRow) === JSON.stringify(newRow))
      return [];
    const label = String(newRow?.name || oldRow?.name || "Promoção");
    if (!oldRow && newRow)
      return [{ key, label, text: `Adicionar: ${promotionText(newRow, refs)}.` }];
    if (oldRow && !newRow)
      return [{ key, label, text: "Remover promoção." }];
    return [{
      key,
      label,
      text: `${promotionText(oldRow || {}, refs)} → ${promotionText(newRow || {}, refs)}.`,
    }];
  });
  if (!changes.length) return <>Nenhuma alteração.</>;
  return (
    <span className="space-y-1">
      {changes.map(({ key, label, text }) => (
        <span key={key} className="block">
          {strong(label)}: {text}
        </span>
      ))}
    </span>
  );
}

function pizzaChangeSummary(
  previous: unknown,
  next: unknown,
  refs: Record<string, string>,
): ReactNode {
  const before = previous && typeof previous === "object" && !Array.isArray(previous) ? previous as Data : {};
  const after = next && typeof next === "object" && !Array.isArray(next) ? next as Data : {};
  const fields = [
    ["enabled", "Pizza com vários sabores"],
    ["max_flavors", "Máximo de sabores"],
    ["pricing_rule", "Regra de preço"],
    ["same_category_only", "Somente mesma categoria"],
    ["category_ids", "Categorias"],
  ] as const;
  const changes = fields.flatMap(([field, label]) => {
    if (JSON.stringify(before[field]) === JSON.stringify(after[field])) return [];
    return [{
      field,
      label,
      before: display(field, before[field], refs),
      after: display(field, after[field], refs),
    }];
  });
  if (!changes.length) return <>Nenhuma alteração.</>;
  return (
    <span className="space-y-1">
      {changes.map(({ field, label, before: oldValue, after: newValue }) => (
        <span key={field} className="block">
          {strong(label)}: {oldValue} → {newValue}.
        </span>
      ))}
    </span>
  );
}

function messageTemplatesChangeSummary(previous: unknown, next: unknown): ReactNode {
  const before = previous && typeof previous === "object" && !Array.isArray(previous) ? previous as Data : {};
  const after = next && typeof next === "object" && !Array.isArray(next) ? next as Data : {};
  const keys = [...new Set([...Object.keys(before), ...Object.keys(after)])];
  const changes = keys.filter((key) => before[key] !== after[key]);
  if (!changes.length) return <>Nenhuma alteração.</>;
  return (
    <>
      Atualizar {changes.map((key) => templateLabels[key] || key).join(", ")}.
    </>
  );
}

function scheduleChangeSummary(previous: unknown, next: unknown): ReactNode {
  const changes = weekdayNames.flatMap((day, index) => {
    const before = scheduleSlots(previous, index);
    const after = scheduleSlots(next, index);
    if (JSON.stringify(before) === JSON.stringify(after)) return [];

    const added = after.filter((slot) => !before.includes(slot));
    const removed = before.filter((slot) => !after.includes(slot));
    let text: string;
    if (added.length && !removed.length)
      text = `Adicionar ${added.join(", ")}.`;
    else if (removed.length && !added.length)
      text = `Remover ${removed.join(", ")}.`;
    else if (!after.length)
      text = "Sem atendimento.";
    else
      text = `${before.length ? before.join(", ") : "Sem atendimento"} → ${after.join(", ")}.`;

    return [{ day, text }];
  });

  if (!changes.length) return <>Nenhuma alteração de horário.</>;
  return (
    <span className="space-y-1">
      {changes.map(({ day, text }) => (
        <span key={day} className="block">
          {strong(day)}: {text}
        </span>
      ))}
    </span>
  );
}

function changedEntries(op: Operation) {
  return Object.entries(op.values).filter(([key, value]) =>
    op.kind !== "update" || !same(op.before?.[key], value));
}

function scheduleText(slots: string[]) {
  return slots.map(slot => slot.replace(/\b(\d{2}):(\d{2})/g, (_, hour, minute) =>
    Number(hour) + "h" + (minute === "00" ? "" : minute)).replace("–", " às ")).join(", ") || "Sem atendimento";
}

function reviewRows(op: Operation) {
  return changedEntries(op).flatMap(([field, value]) => {
    const before = op.before?.[field];
    const label = labels[field] || field;
    if (field !== "availability_json" && field !== "preorder_availability_json")
      return [{ field, label, before, value }];
    return weekdayNames.flatMap((day, index) => {
      const previous = scheduleSlots(before, index);
      const next = scheduleSlots(value, index);
      if (same(previous, next)) return [];
      return [{
        field, label: field === "availability_json" ? day : "Encomendas · " + day,
        before: scheduleText(previous), value: scheduleText(next),
      }];
    });
  });
}

function approvalLabel(action: Action) {
  if (action.operations.length !== 1) return "Salvar alterações";
  const op = action.operations[0];
  if (op.kind === "create") return "Adicionar";
  if (op.kind === "delete") return "Excluir";
  const fields = changedEntries(op).map(([field]) => field);
  const values = op.values;
  if (fields.includes("small_city_mode_enabled") && fields.every(key => ["small_city_mode_enabled", "delivery_fee_mode"].includes(key)))
    return values.small_city_mode_enabled ? "Ativar CEP opcional" : "Exigir CEP";
  if (fields.includes("preorder_only") && fields.every(key => ["preorder_only", "allow_future_order_scheduling", "preorder_availability_json"].includes(key)))
    return values.preorder_only ? "Ativar encomendas" : "Desativar modo";
  if (fields.length !== 1) return "Salvar alterações";
  switch (fields[0]) {
    case "min_order_cents": return "Alterar mínimo";
    case "price_cents": return "Alterar preço";
    case "pickup_enabled": return values.pickup_enabled ? "Ativar retirada" : "Desativar retirada";
    case "stock_quantity": return "Alterar estoque";
    case "is_available": return values.is_available ? "Disponibilizar" : "Pausar item";
    case "name": return "Renomear";
    case "preorder_min_days": return "Alterar prazo";
    case "delivery_disabled": return values.delivery_disabled ? "Desativar entregas" : "Ativar entregas";
    case "auto_accept_orders": return values.auto_accept_orders ? "Ativar aceite" : "Desativar aceite";
    case "address": return "Alterar endereço";
    case "vitrine_enabled": return values.vitrine_enabled ? "Ativar vitrine" : "Desativar vitrine";
    case "availability_json":
    case "preorder_availability_json": return "Alterar horários";
    case "delivery_fee_json":
    case "delivery_neighborhood_fee_json": return "Alterar taxas";
    default: return "Aplicar";
  }
}

function operationCopy(
  op: Operation,
  refs: Record<string, string>,
): { heading: string; summary: ReactNode; hideDetails: boolean } {
  const name = subject(op, refs);
  const headingEntity =
    op.entity === "items" ? "Item" : entities[op.entity] || op.label;
  const heading = `${op.kind === "create" ? "Adicionar" : op.kind === "delete" ? "Excluir" : "Editar"} ${headingEntity}`;

  if (op.entity === "upsell") {
    if (op.kind === "delete")
      return {
        heading,
        summary: <>Remover {strong(name)} das sugestões do carrinho.</>,
        hideDetails: true,
      };
    const position = op.values.position ?? op.before?.position;
    return {
      heading,
      summary: (
        <>
          Sugerir {strong(name)} como complemento no carrinho
          {Number.isFinite(Number(position)) ? (
            <span className="text-gray-500 panel-text-secondary">
              {" "}
              (Posição: {Number(position) + 1}°)
            </span>
          ) : null}
          .
        </>
      ),
      hideDetails: true,
    };
  }

  if (op.kind === "delete")
    return {
      heading,
      summary: <>Excluir {strong(name)}.</>,
      hideDetails: true,
    };

  if (op.kind === "create")
    return {
      heading,
      summary: (
        <>
          Criar {(entities[op.entity] || "registro").toLowerCase()}{" "}
          {strong(name)}.
        </>
      ),
      hideDetails: false,
    };

  if (op.entity === "loyalty_programs" && Object.hasOwn(op.values, "closing")) {
    return {
      heading: "Editar fidelidade",
      summary: op.values.closing ? "Desativar aos poucos: clientes com ciclos válidos poderão concluí-los, sem iniciar novos ciclos."
        : op.values.active ? "Reativar o programa de fidelidade."
        : "Desativar agora: os ciclos restantes deixarão de estar disponíveis para novos selos e resgates.",
      hideDetails: false,
    };
  }
  const entries = changedEntries(op);
  const recordName = op.entity === "restaurants" ? null : strong(name);
  if (!entries.length) return { heading, summary: "Nenhuma alteração.", hideDetails: true };
  if (entries.length !== 1)
    return {
      heading,
      summary: recordName,
      hideDetails: false,
    };

  const [field, next] = entries[0];
  const previous = op.before?.[field];

  if (field === "vacation_period")
    return {
      heading: "Editar férias da loja",
      summary: next
        ? "A loja não recebe novos pedidos para essas datas. Depois do último dia, os horários cadastrados voltam a valer."
        : "Cancelar as férias e voltar aos horários cadastrados.",
      hideDetails: false,
    };
  if (field === "availability_json")
    return {
      heading: "Editar Horários",
      summary: scheduleChangeSummary(previous, next),
      hideDetails: true,
    };
  if (field === "delivery_fee_json")
    return {
      heading: "Editar Taxas por raio",
      summary: listChangeSummary(previous, next, deliveryRow),
      hideDetails: true,
    };
  if (field === "delivery_neighborhood_fee_json")
    return {
      heading: "Editar Taxas por bairro",
      summary: listChangeSummary(previous, next, neighborhoodRow),
      hideDetails: true,
    };
  if (field === "automatic_promotions")
    return {
      heading: "Editar Promoções automáticas",
      summary: promotionsChangeSummary(previous, next, refs),
      hideDetails: true,
    };
  if (field === "pizza_settings")
    return {
      heading: "Editar Configuração de pizza",
      summary: pizzaChangeSummary(previous, next, refs),
      hideDetails: true,
    };
  if (field === "message_templates")
    return {
      heading: "Editar Mensagens do WhatsApp",
      summary: messageTemplatesChangeSummary(previous, next),
      hideDetails: false,
    };

  if (field === "name") {
    if (op.entity === "items" && typeof previous === "string" && previous)
      return { heading, summary: strong(previous), hideDetails: false };
    return {
      heading,
      summary: (
        <>
          Renomear {strong(name)} para {strong(String(next))}.
        </>
      ),
      hideDetails: true,
    };
  }
  if (field === "price_cents")
    return {
      heading,
      summary: (
        <>
          Alterar o preço de {strong(name)} de{" "}
          {display(field, previous, refs, op)} para{" "}
          {display(field, next, refs, op)}.
        </>
      ),
      hideDetails: true,
    };
  if (field === "position")
    return {
      heading,
      summary: (
        <>
          Mover {strong(name)} da posição {display(field, previous, refs, op)} para{" "}
          {display(field, next, refs, op)}.
        </>
      ),
      hideDetails: true,
    };
  if (field === "category_id") {
    const category = refs[String(next)] || display(field, next, refs, op);
    return {
      heading,
      summary: (
        <>
          Mover {strong(name)} para a categoria {strong(category)}.
        </>
      ),
      hideDetails: true,
    };
  }
  if (field === "is_available")
    return {
      heading,
      summary: (
        <>
          Marcar {strong(name)} como {next ? "disponível" : "indisponível"}.
        </>
      ),
      hideDetails: true,
    };

  return {
    heading: `Editar ${labels[field] || headingEntity}`,
    summary: recordName,
    hideDetails: false,
  };
}

function DescriptionDiff({ before, after }: { before: unknown; after: unknown }) {
  const original = typeof before === "string" ? before : "";
  const proposed = typeof after === "string" ? after : "";
  if (!original && !proposed) return <>Não definido</>;
  const parts = descriptionDiff(original, proposed);
  return <span className={styles.descriptionDiff} data-description-diff>
    {parts.map((part, index) => {
      if (part.kind === "equal") return part.text;
      const content = part.text.trim();
      if (!content) return part.text;
      const leading = part.text.slice(0, part.text.length - part.text.trimStart().length);
      const trailing = part.text.slice(part.text.trimEnd().length);
      const separate = part.kind === "added" && parts[index - 1]?.kind === "removed" &&
        !/\s$/.test(parts[index - 1].text) && !leading;
      return <span key={index}>
        {separate ? " " : null}{leading}
        {part.kind === "removed"
          ? <del className={styles.descriptionRemoved}>{content}</del>
          : <ins className={styles.descriptionAdded}>{content}</ins>}
        {trailing}
      </span>;
    })}
  </span>;
}

export function ActionPreview({
  action,
  refs = {},
  showAllDetails = false,
  flat = false,
  review,
  from = 0,
  to = action.operations.length,
}: {
  action: Action;
  refs?: Record<string, string>;
  showAllDetails?: boolean;
  flat?: boolean;
  review?: (op: Operation, index: number) => ReactNode;
  from?: number;
  to?: number;
}) {
  const individual = supportsIndividualReview(action);
  const GroupHeading = flat ? "h4" : "div";
  const visibleOperations = action.operations.filter((op) => {
      const fields = Object.keys(op.values);
      return !(
        action.image &&
        fields.length === 1 &&
        ["image_path", "logo_url", "banner_url"].includes(fields[0])
      );
    }),
    operationGroups = Array.from(
      visibleOperations
        .reduce((groups, op) => {
          const key = `${op.kind}:${op.entity}`,
            current = groups.get(key);
          if (current) current.push(op);
          else groups.set(key, [op]);
          return groups;
        }, new Map<string, Operation[]>())
        .values(),
    ),
    groupedEntities: Record<string, string> = {
      categories: "Categorias",
      items: "Itens",
      item_subcategories: "Grupos de complementos",
      subitems: "Complementos",
      promotions: "Promoções",
      coupons: "Cupons",
      restaurant_tables: "Mesas",
    };

  const groupHeading = (op: Operation, count: number) => {
    if (op.entity === "upsell" && op.kind === "create")
      return `${showAllDetails ? "Adicionar ofertas no carrinho" : "Adicionar Upsell"} (${count})`;
    const entity = groupedEntities[op.entity];
    if (!entity) return `${operationCopy(op, refs).heading} (${count})`;
    const verb =
      op.kind === "create" ? "Adicionar" : op.kind === "delete" ? "Excluir" : "Editar";
    return `${verb} ${entity} (${count})`;
  };

  const details = (op: Operation) => {
    const copy = operationCopy(op, refs);
    if (op.kind === "delete" || copy.hideDetails) return null;
    return (
      <dl className={individual ? "mt-1 space-y-0.5 text-xs panel-type-xs" : "text-[13px] leading-5 [&:not(:first-child)]:mt-2"}>
        {reviewRows(op)
          .filter(({ field }) => !action.image || !["image_path", "logo_url", "banner_url"].includes(field))
          .map(({ field: k, label, value: v, before }) => (
            <div key={k + label} className="flex min-w-0 flex-wrap items-baseline justify-between gap-x-3 gap-y-[3px] [&:not(:first-child)]:border-t border-gray-100 [&:not(:first-child)]:mt-2 [&:not(:first-child)]:pt-2">
              <dt className={individual && k === "description" && changedEntries(op).length === 1 ? "sr-only" : "text-gray-900 panel-text-primary"}>
                {label}
              </dt>
              {op.kind === "create" ? (
                <dd className="min-w-0 whitespace-pre-wrap break-words text-gray-900 panel-text-primary">
                  {display(k, v, refs, op)}
                </dd>
              ) : k === "description" ? (
                <dd className="min-w-0 whitespace-pre-wrap break-words text-gray-700">
                  <DescriptionDiff before={before} after={v} />
                </dd>
              ) : (
                <dd className="flex min-w-0 max-w-full flex-wrap items-baseline gap-x-[9px] whitespace-pre-wrap [overflow-wrap:anywhere]">
                  <span className="sr-only">Antes: </span>
                  <span className="text-gray-500 panel-text-secondary">
                    {display(k, before, refs, op)}
                  </span>
                  <span aria-hidden="true" className="text-gray-500">→</span>
                  <span className="sr-only">Depois: </span>
                  <span className="font-semibold text-gray-900 panel-text-primary">
                    {display(k, v, refs, op)}
                  </span>
                </dd>
              )}
            </div>
          ))}
      </dl>
    );
  };

  if (individual) {
    const groups = operationGroups.map(group => group.filter(op => {
      const index = action.operations.indexOf(op);
      return index >= from && index < to;
    })).filter(group => group.length);
    return <div className={styles.batchRows}>
      {groups.map((group, groupIndex) => <section key={groupIndex} className={styles.batchGroup}>
        {operationGroups.length > 1 && <h4 className={styles.batchGroupLabel}>{groupHeading(group[0], group.length)}</h4>}
        {group.map(op => {
          const index = action.operations.indexOf(op), state = operationReviewStatus(action, op);
          const copy = operationCopy(op, refs);
          return <div key={index} className={styles.batchRow} data-operation-index={index}>
            <div className={styles.batchRowHeader}>
              <p className="min-w-0 text-sm panel-type-sm font-medium text-gray-900 panel-text-primary">{copy.summary ?? copy.heading}</p>
              {review ? review(op, index) : state !== "pending" && <span className={styles.batchRowStatus}>{state === "applied" ? "Aplicado" : state === "rejected" ? "Ignorado" : "Desfeito"}</span>}
            </div>
            {details(op)}
            {op.review_error && state === "pending" && <p className="mt-1 text-xs panel-type-xs text-red-700" role="status">{op.review_error}</p>}
            {op.kind === "delete" && <p className="mt-1 text-xs panel-type-xs text-gray-500 panel-text-secondary">O histórico será preservado; registros em uso não podem ser excluídos.</p>}
          </div>;
        })}
      </section>)}
    </div>;
  }

  return (
    <div className={flat ? styles.flatOperations : "space-y-2"}>
      {action.image && (
        <ImagePreviewComparison title={action.title} before={action.image.before} after={action.image.after} />
      )}
      {action.image_jobs?.map((job, i) => (
        <div key={i} className="rounded-lg panel-radius-card bg-gray-50 panel-bg-canvas p-3 text-sm panel-type-sm">
          <strong>
            {job.label}{job.target === "item" ? "" : job.target === "logo" ? " · Logo" : " · Banner"}
          </strong>
          <p className="mt-1 whitespace-pre-wrap text-gray-600 panel-text-secondary">{job.prompt}</p>
        </div>
      ))}
      {operationGroups.map((operations, groupIndex) => {
        const first = operations[0],
          grouped = operations.length > 1;

        if (grouped)
          return (
            <div
              key={`${first.kind}:${first.entity}:${groupIndex}`}
              className={flat ? styles.operationGroup : "overflow-hidden rounded-lg panel-radius-card border panel-control-border border-gray-100 panel-border-standard bg-white"}
            >
              <GroupHeading className={flat ? "" : "bg-gray-50 panel-bg-canvas px-3 py-2 text-sm panel-type-sm font-medium"}>
                {groupHeading(first, operations.length)}
              </GroupHeading>
              <div className={flat ? styles.operationRows : "divide-y divide-gray-100"}>
                {operations.map((op, i) => {
                  const copy = operationCopy(op, refs);
                  return (
                    <div key={i} className="px-3 py-3">
                      <p className="text-sm panel-type-sm text-gray-700">{copy.summary}</p>
                      {details(op)}
                    </div>
                  );
                })}
              </div>
              {first.kind === "delete" && (
                <p className="border-t border-gray-100 panel-border-standard px-3 py-2 text-xs panel-type-xs text-gray-500 panel-text-secondary">
                  O histórico será preservado; registros em uso não podem ser
                  excluídos.
                </p>
              )}
            </div>
          );

        const op = first,
          copy = operationCopy(op, refs);
        if (copy.summary === null) return (
          <div key={groupIndex} className={flat ? styles.operationGroup : "rounded-lg panel-radius-card border panel-control-border border-gray-100 panel-border-standard bg-white p-3"}>
            {details(op)}
          </div>
        );
        return (
          <div
            key={`${op.kind}:${op.entity}:${groupIndex}`}
            className={flat ? styles.operationGroup : "overflow-hidden rounded-lg panel-radius-card border panel-control-border border-gray-100 panel-border-standard bg-white"}
          >
            <GroupHeading className={flat ? "" : "bg-gray-50 panel-bg-canvas px-3 py-2 text-sm panel-type-sm font-medium"}>
              {showAllDetails
                ? copy.heading.replace("Upsell", "oferta no carrinho")
                : copy.heading}
            </GroupHeading>
            <div className={flat ? styles.operationRows : "px-3 pt-3"}>
              <p className="text-sm panel-type-sm text-gray-700">{copy.summary}</p>
              {details(op)}
            </div>
            {op.kind === "delete" ? (
              <p className="px-3 pb-3 pt-1 text-xs panel-type-xs text-gray-500 panel-text-secondary">
                O histórico será preservado; registros em uso não podem ser
                excluídos.
              </p>
            ) : (
              <div className="h-3" aria-hidden="true" />
            )}
          </div>
        );
      })}
    </div>
  );
}
function ActionPeek({ action, refs }: { action: Action; refs: Record<string, string> }) {
  const operations = action.operations.filter((op) => !action.image || !Object.keys(op.values).every((key) => ["image_path", "logo_url", "banner_url"].includes(key))),
    imageLabel = action.operations[0]?.label || action.title.replace(/^Atualizar imagem:\s*/, "");
  const usesSummary = (op: Operation) => {
    const fields = changedEntries(op).map(([field]) => field);
    return (fields.length === 1 && ["availability_json", "delivery_fee_json", "delivery_neighborhood_fee_json", "automatic_promotions", "pizza_settings"].includes(fields[0])) ||
      (op.entity === "loyalty_programs" && Object.hasOwn(op.values, "closing"));
  };
  const previewValue = (field: string, value: unknown, op: Operation) => {
    const text = display(field, value, refs, op);
    return text.length > 180 ? `${text.slice(0, 177)}…` : text;
  };
  return <div className={styles.previewList}>
    {action.image && <div>
      <p className={styles.previewSubject}>{imageLabel}</p>
      <div className="mt-2"><ActionPreview action={{ ...action, operations: [] }} refs={refs} /></div>
    </div>}
    {action.image_jobs?.slice(0, 2).map((job, index) => <div key={index}>
      <p className={styles.previewSubject}>{job.label}</p><p className={styles.previewSentence}>Gerar uma nova prévia para você revisar.</p>
    </div>)}
    {operations.slice(0, 2).map((op, index) => <div key={index}>
      {op.entity !== "restaurants" && <p className={styles.previewSubject}>{subject(op, refs)}</p>}
      {op.kind === "update" && usesSummary(op) ? (
        <p className={styles.previewSentence}>{operationCopy(op, refs).summary}</p>
      ) : op.kind === "update" ? <dl className={styles.previewFields}>{reviewRows(op).slice(0, 2).map(({ field, label, before, value }) => <div key={field + label}>
        <dt>{label}</dt>
        {field === "description" ? <dd className="min-w-0 whitespace-pre-wrap break-words"><DescriptionDiff before={op.before?.[field]} after={value} /></dd> :
          <dd className={styles.changeValues}>
            <span className="sr-only">Antes: </span><span className={styles.before}>{previewValue(field, before, op)}</span>
            <span aria-hidden="true">→</span><span className="sr-only">Depois: </span><span className={styles.after}>{previewValue(field, value, op)}</span>
          </dd>}
      </div>)}</dl> : <p className={styles.previewSentence}>{op.entity === "upsell" && op.kind === "create"
        ? `Sugestão no carrinho${op.values.position != null ? ` · posição ${Number(op.values.position) + 1}°` : ""}.`
        : operationCopy(op, refs).summary}</p>}
    </div>)}
  </div>;
}

const states: Record<string, string> = {
  pending: "Aguardando aprovação",
  applying: "Aplicando…",
  applied: "Aplicado",
  undone: "Desfeito",
  rejected: "Descartado",
  conflict: "Requer revisão",
  failed: "Não concluído",
};

function actionState(action: Action) {
  if (action.image_jobs?.length) {
    if (action.status === "pending") return "Aguardando geração";
    if (action.status === "applying") return "Gerando…";
    if (action.status === "applied") return "Prévias geradas";
    if (action.status === "undone") return "Prévias descartadas";
  }
  if (action.image) {
    if (action.status === "pending") return "Aguardando publicação";
    if (action.status === "applying") return "Publicando…";
    if (action.status === "applied") return "Publicado";
    if (action.status === "undone") return "Publicação desfeita";
  }
  return states[action.status] || action.status;
}
export function ActionCard({
  action,
  refs,
  disabled,
  onAction,
  compact = false,
  generatedActions = [],
  locked = false,
  freeApply = false,
  lockedLabel,
  onUpgrade,
}: {
  action: Action;
  refs: Record<string, string>;
  disabled: boolean;
  onAction: (command: string, ids: string[], operationIndex?: number) => void;
  compact?: boolean;
  generatedActions?: Action[];
  locked?: boolean;
  freeApply?: boolean;
  lockedLabel?: string;
  onUpgrade?: (ids: string[]) => void;
}) {
  const retry =
      action.attempts < 2 &&
      (action.status === "failed" ||
        (action.status === "applying" &&
          !!action.claimed_at &&
          Date.parse(action.claimed_at) < Date.now() - 360000)),
    imageBatch = !!action.image_jobs?.length,
    imagePreview = !!action.image,
    generatedCount = generatedActions.length,
    pendingImageJobs = imageBatch
      ? action.image_jobs!.slice(generatedCount)
      : [],
    hasDiscardablePreviews = generatedActions.some((generated) =>
      ["pending", "failed", "conflict"].includes(generated.status),
    ),
    publishableGeneratedActions = generatedActions.filter(
      (generated) =>
        generated.status === "pending" ||
        (generated.attempts < 2 &&
          (generated.status === "failed" ||
            (generated.status === "applying" &&
              !!generated.claimed_at &&
              Date.parse(generated.claimed_at) < Date.now() - 360000))),
    ),
    publishedGeneratedCount = generatedActions.filter(
      (generated) => generated.status === "applied",
    ).length,
    countLabel = imageBatch
      ? action.status === "applied"
        ? `${generatedCount || action.generated_actions?.length || action.image_jobs!.length} ${(generatedCount || action.generated_actions?.length || action.image_jobs!.length) === 1 ? "imagem gerada" : "imagens geradas"}`
        : generatedCount
          ? `${generatedCount} de ${action.image_jobs!.length} imagens geradas`
          : `${action.image_jobs!.length} ${action.image_jobs!.length === 1 ? "imagem para gerar" : "imagens para gerar"}`
      : imagePreview
        ? action.status === "applied"
          ? "Imagem publicada"
          : "Prévia pronta para revisar"
        : `${action.operations.length} ${action.operations.length === 1 ? "alteração proposta" : "alterações propostas"}`,
    gateApply = (content: ReactNode) =>
      locked ? (
        <Tooltip text={IA_PLUS_FEATURE_MESSAGE} parentClassName="!inline-block">
          {content}
        </Tooltip>
      ) : (
        content
      );
  const store = action.operations.find(op => op.entity === "restaurants");
  const enableAutoAccept = store?.values.auto_accept_orders === true && !store.before?.auto_accept_orders;
  const switchToNeighborhood = store?.values.small_city_mode_enabled === true &&
    store.values.delivery_fee_mode === "neighborhood" && store.before?.delivery_fee_mode === "radius";
  // Older proposals include the mandatory warning in the stored reason.
  const explanation = enableAutoAccept
    ? action.reason.replace("Pedidos podem ser aceitos mesmo sem capacidade de atendimento. A loja é responsável pelos reembolsos de Pix Online após o aceite.", "").trim()
    : action.reason;
  const onlyCepChange = switchToNeighborhood && action.operations.length === 1 &&
    changedEntries(store).every(([field]) => field === "small_city_mode_enabled" || field === "delivery_fee_mode");
  const reason = onlyCepChange ? "" : explanation;
  const notice = <>
    {switchToNeighborhood && <p className="mt-2.5 text-[13px] leading-[19px] text-gray-700 panel-text-secondary">
      <strong>Com essa mudança,</strong> a taxa passa a depender do bairro. Confira os bairros e as taxas antes de aplicar.
    </p>}
    {enableAutoAccept && <WarningBox icon={TriangleAlert} className="mt-2.5 leading-[19px] !items-start [&>span]:!flex [&>span]:!items-start [&>span]:shrink-0">
      Mesmo sem capacidade de atendimento, a loja aceitará pedidos. <strong>A loja será responsável pelos reembolsos de Pix Online após o aceite.</strong>
    </WarningBox>}
  </>;
  if (supportsIndividualReview(action)) {
    const pendingCount = action.operations.filter(op => operationReviewStatus(action, op) === "pending").length;
    const appliedCount = action.operations.filter(op => operationReviewStatus(action, op) === "applied").length;
    const canReview = ["pending", "failed", "conflict"].includes(action.status) && pendingCount > 0;
    const canApplyAll = pendingCount > 0 && (action.status === "pending" || retry);
    const approve = (index?: number) => {
      if (locked && onUpgrade) onUpgrade([action.id]);
      else onAction("apply", [action.id], index);
    };
    const bulkApply = (header = false) => canApplyAll ? gateApply(<Button
      type="button" variant="primary"
      className={header ? styles.batchTopApply : undefined}
      disabled={!locked && disabled}
      data-ia-apply-id={action.id} onClick={() => approve()} rightIcon={locked && <PanelIcon icon={Lock} iconSize={13} aria-hidden="true" />}>
      Aplicar todos
    </Button>) : null;
    const reviewRow = (op: Operation, index: number) => {
      const state = operationReviewStatus(action, op);
      if (state !== "pending") return <span className={`${styles.batchRowStatus} ${state === "applied" ? styles.applied : ""}`}>{state === "applied" ? "Aplicado" : state === "rejected" ? "Ignorado" : "Desfeito"}</span>;
      if (!canReview) return null;
      return <div className={styles.batchRowActions}>
        {(op.review_attempts ?? 0) < 2 && gateApply(<Button
          type="button" className={styles.batchRowButton} disabled={!locked && disabled}
          data-ia-apply-id={action.id} aria-label={`Aplicar: ${op.label}`}
          onClick={() => approve(index)} rightIcon={locked && <PanelIcon icon={Lock} iconSize={11} aria-hidden="true" />}>Aplicar</Button>)}
        <Button type="button" variant="secondary" className={styles.batchRowButton} disabled={disabled} aria-label={`Ignorar: ${op.label}`} onClick={() => onAction("reject", [action.id], index)}>Ignorar</Button>
      </div>;
    };
    return <article className={`${styles.batchReview} ${compact ? "min-w-0" : "my-4 min-w-0"}`} aria-label={action.title}>
      <div className={`${styles.action} ${styles.batchProposal}`}>
      <header>
        <div className={styles.batchHeader}>
          <h3 className="text-sm panel-type-sm font-medium text-gray-900 panel-text-primary">{action.title}</h3>
          {action.operations.length > 4 && bulkApply(true)}
        </div>
        <p className={styles.actionCount}>{pendingCount > 0 && action.status === "pending" ? `${pendingCount} ${pendingCount === 1 ? "alteração pendente" : "alterações pendentes"}` : actionState(action)}</p>
      </header>
      {reason && <p className="mt-2 mb-3 text-sm panel-type-sm font-normal leading-5 text-gray-700">{reason}</p>}
      {notice}
      <ActionPreview action={action} refs={refs} flat review={reviewRow} to={compact ? 2 : action.operations.length} />
      {compact && action.operations.length > 2 && <SalesDisclosure label={`Ver outras ${action.operations.length - 2} alterações`}>
        <ActionPreview action={action} refs={refs} flat review={reviewRow} from={2} />
      </SalesDisclosure>}
      {action.error && <p role="status" className="mt-2 text-xs panel-type-xs text-red-700">{action.error}</p>}
      </div>
      {(canApplyAll || canReview || appliedCount > 0) && <footer className="mt-3 flex flex-wrap items-center gap-2">
        {bulkApply()}
        {canReview && <Button type="button" variant="secondary" disabled={disabled} onClick={() => onAction("reject", [action.id])}>Rejeitar todos</Button>}
        {appliedCount > 0 && <Button type="button" variant="secondary" disabled={disabled || action.status === "applying"} onClick={() => onAction("undo", [action.id])}>Desfazer aplicadas</Button>}
        {freeApply && pendingCount > 0 && <span className="text-xs panel-type-xs text-gray-500 panel-text-secondary">Primeira aplicação grátis</span>}
      </footer>}
    </article>;
  }
  const actionButtons = (
      <div className={compact ? styles.actionButtons : `mt-3 flex flex-wrap gap-2${imagePreview ? " min-[1920px]:mt-5 min-[1920px]:gap-3" : ""}`}>
        {(action.status === "pending" || retry) && (
          <>
            {gateApply(
              <Button
                disabled={!locked && disabled}
                data-ia-apply-id={action.id}
                onClick={() =>
                  locked ? onUpgrade?.([action.id]) : onAction("apply", [action.id])
                }
               rightIcon={locked && <PanelIcon icon={Lock} iconSize={14} aria-hidden="true" />}>
                {retry
                  ? imageBatch
                    ? "Tentar gerar novamente"
                    : imagePreview
                      ? "Tentar publicar novamente"
                      : "Tentar novamente"
                  : imageBatch
                    ? `Gerar imagens (${action.image_jobs!.length})`
                    : imagePreview
                      ? "Publicar imagem"
                      : locked && lockedLabel ? lockedLabel : approvalLabel(action)}

              </Button>,
            )}
            {freeApply && !imageBatch && <span className={`self-center text-xs panel-type-xs text-gray-500 panel-text-secondary${imagePreview ? " min-[1920px]:text-sm" : ""}`}>Primeira aplicação grátis</span>}
            {gateApply(
              <Button
                variant="secondary"
                disabled={disabled}
                onClick={() => onAction("reject", [action.id])}
              >
                Descartar
              </Button>,
            )}
          </>
        )}
        {action.status === "applied" &&
          imageBatch &&
          publishableGeneratedActions.length > 0 &&
          gateApply(
            <Button
              disabled={!locked && disabled}
              data-ia-apply-ids={publishableGeneratedActions
                .map((generated) => generated.id)
                .join(",")}
              onClick={() =>
                locked
                  ? onUpgrade?.(
                      publishableGeneratedActions.map(
                        (generated) => generated.id,
                      ),
                    )
                  : onAction(
                      "apply",
                      publishableGeneratedActions.map(
                        (generated) => generated.id,
                      ),
                    )
              }
             rightIcon={locked && <PanelIcon icon={Lock} iconSize={14} aria-hidden="true" />}>
              {publishedGeneratedCount > 0
                ? "Publicar restantes"
                : "Publicar todas"}{" "}
              ({publishableGeneratedActions.length})

            </Button>,
          )}
        {action.status === "applied" && (!imageBatch || hasDiscardablePreviews) &&
          gateApply(
            <Button
              variant="secondary"
              disabled={disabled}
              onClick={() => onAction("undo", [action.id])}
            >
              {imageBatch ? "Descartar prévias pendentes" : "Desfazer"}
            </Button>,
          )}
        {action.status === "conflict" && (
          <p className="text-xs panel-type-xs text-gray-500 panel-text-secondary">
            Peça no chat uma proposta atualizada para este registro.
          </p>
        )}
      </div>
  );
  const generatedPreviewCards = imageBatch && generatedCount > 0 ? (
    <div className="mt-4 grid gap-3 border-t border-[var(--panel-border)] pt-4">
      <p className="text-xs panel-type-xs font-medium text-[var(--panel-muted)]">Revisar imagens</p>
      {generatedActions.map((generated) => (
        <ActionCard key={generated.id} action={generated} refs={refs} disabled={disabled}
          onAction={onAction} locked={locked} freeApply={freeApply} onUpgrade={onUpgrade} compact />
      ))}
    </div>
  ) : null;
  if (compact) return (
    <article className={styles.action} aria-label={action.title}>
      <div className={styles.actionHeader}>
        <p className={styles.actionCount}>{countLabel}</p>
        <span className={`${styles.actionState} ${action.status === "applied" ? styles.applied : ["conflict", "failed"].includes(action.status) ? styles.needsReview : ""}`}>{actionState(action)}</span>
      </div>
      {(!imageBatch || !generatedCount) && <ActionPeek action={action} refs={refs} />}
      {imageBatch && generatedCount > 0 && pendingImageJobs.length > 0 && (
        <ActionPeek action={{ ...action, image_jobs: pendingImageJobs, operations: [] }} refs={refs} />
      )}
      {!imagePreview && (
        <SalesDisclosure label={imageBatch ? "Ver detalhes" : action.operations.length > 2 ? `Ver todas as ${action.operations.length} alterações` : "Ver alterações"}>
          <div className={styles.fullPreview}>
            <h4 className="text-sm panel-type-sm font-medium">{action.title}</h4>
            {reason && <p>{reason}</p>}
            <ActionPreview action={action} refs={refs} showAllDetails flat />
          </div>
        </SalesDisclosure>
      )}
      {generatedPreviewCards}
      {action.error && <p role="status" className="mt-3 text-xs panel-type-xs text-red-700">{action.error}</p>}
      {notice}
      {actionButtons}
      {action.image_jobs && <p className="mt-2 text-xs panel-type-xs text-[var(--panel-muted)]">{generatedCount ? publishableGeneratedActions.length ? "Revise cada prévia ou publique todas de uma vez." : "Todas as imagens foram revisadas." : "As imagens serão geradas para revisão antes de serem publicadas."}</p>}
    </article>
  );
  return (
    <article className={`my-4 rounded-[12px] border panel-control-border border-[var(--panel-border)] bg-[var(--panel-background)] p-3${imagePreview ? " min-[1920px]:px-6 min-[1920px]:py-5" : ""}`}>
      <div className={`mb-2 flex flex-wrap items-start justify-between gap-2${imagePreview ? " min-[1920px]:mb-3 min-[1920px]:gap-4" : ""}`}>
        <h3 className={`font-semibold panel-weight-medium text-gray-900 panel-text-primary${imagePreview ? " min-[1920px]:text-lg" : ""}`}>{action.title}</h3>
        <Badge variant={action.status === "applied" ? "success" : "neutral"}>{actionState(action)}</Badge>
      </div>
      {reason && <p className={`mb-2 text-sm panel-type-sm text-gray-600 panel-text-secondary${imagePreview ? " min-[1920px]:mb-4 min-[1920px]:text-base" : ""}`}>{reason}</p>}
      <ActionPreview action={action} refs={refs} />
      {generatedPreviewCards}
      {action.error && (
        <p role="status" className="mt-3 text-xs panel-type-xs text-red-700">
          {action.error}
        </p>
      )}
      {notice}
      {actionButtons}
      {action.image_jobs && (
        <p className="mt-2 text-xs panel-type-xs text-gray-500 panel-text-secondary">
          Gerar não publica. Imagens já publicadas devem ser desfeitas no cartão
          correspondente.
        </p>
      )}
    </article>
  );
}
export function DataCard({ card, expanded = false, presentation = "chat" }: { card: Data; expanded?: boolean; presentation?: "chat" | "report" }) {
  if (card.type === "item")
    return (
      <div className="my-3 flex items-center gap-3 rounded-lg panel-radius-card border panel-control-border border-gray-200 panel-border-standard bg-white p-3">
        {card.image_url && (
          <Image
            src={card.image_url}
            alt={card.name}
            width={64}
            height={64}
            unoptimized
            className="h-16 w-16 rounded-lg panel-radius-card object-cover"
          />
        )}
        <div>
          <strong className="text-sm panel-type-sm">{card.name}</strong>
          <p className="text-xs panel-type-xs text-gray-500 panel-text-secondary">{card.description}</p>
          <p className="mt-1 text-sm panel-type-sm">{money(card.price_cents)}</p>
        </div>
      </div>
    );
  if (card.type === "potential") {
    const minCents = Number(card.min_cents ?? card.cents),
      maxCents = Number(card.max_cents ?? card.cents),
      minPercent = Number(card.min_percent ?? card.percent),
      maxPercent = Number(card.max_percent ?? card.percent),
      hasRange =
        Number.isFinite(minCents) &&
        Number.isFinite(maxCents) &&
        maxCents > minCents;
    const breakdownLabel = (item: Data) => String(item.label ?? "").replace(/ \(condicional\)$/i, "");
    const breakdown: Data[] = Array.isArray(card.breakdown) ? card.breakdown : [];
    if (presentation === "report") return (
      <div className={styles.potential}>
        {card.available ? <>
          <p className={`${styles.gain} ${hasRange ? styles.range : ""}`}><span>+{money(minCents)}</span>{hasRange && <span className={styles.rangeEnd}><span className={styles.rangeSeparator}>a</span><span>{money(maxCents)}</span></span>}</p>
          {Number.isFinite(minPercent) && Number.isFinite(maxPercent) && <p className={styles.growth}>
            <Badge variant="success" icon={TrendingUp}>+{minPercent.toLocaleString("pt-BR", { style: "percent", minimumFractionDigits: 1, maximumFractionDigits: 1 })}{maxPercent > minPercent ? ` a ${maxPercent.toLocaleString("pt-BR", { style: "percent", minimumFractionDigits: 1, maximumFractionDigits: 1 })}` : ""}</Badge><span>de receita estimada</span>
          </p>}
          {card.floor_applied && <p className={styles.comparisonNote}>Piso de estimativa aplicado.</p>}
          {!!breakdown.length && <SalesDisclosure label="Como estimamos">
            <div className={styles.calculation}>
              <ul>{breakdown.map((item, index) => <li key={index}><strong>{breakdownLabel(item)}:</strong> {item.basis}</li>)}</ul>
            </div>
          </SalesDisclosure>}
        </> : <><p className={styles.gain}>Ainda sem estimativa</p><p className={styles.comparisonNote}>{card.reason || "Faltam dados para estimar o ganho com segurança."}</p></>}
      </div>
    );
    return (
      <div className="my-4 rounded-[10px] border panel-control-border border-gray-200 panel-border-standard bg-white p-4">
        {card.available ? (
          <>
            {!card.hide_period_label && <p className="text-sm panel-type-sm text-gray-600 panel-text-secondary">
              {Number(card.days) === 7
                ? "Potencial na próxima semana"
                : "Potencial nas próximas 4 semanas"}
            </p>}
            <p className="my-2 text-3xl panel-type-3xl font-semibold panel-weight-medium text-[#D93D00]">
              +{money(minCents)}
              {hasRange ? ` a ${money(maxCents)}` : ""}
            </p>
            {Number.isFinite(minPercent) && Number.isFinite(maxPercent) && (
              <p className="text-sm panel-type-sm font-medium text-[#D93D00]">
                +{minPercent.toLocaleString("pt-BR", { style: "percent", minimumFractionDigits: 1, maximumFractionDigits: 1 })}
                {maxPercent > minPercent
                  ? ` – +${maxPercent.toLocaleString("pt-BR", { style: "percent", minimumFractionDigits: 1, maximumFractionDigits: 1 })}`
                  : ""}{" "}
                de receita estimada
              </p>
            )}
            {card.floor_applied && <p className="text-sm panel-type-sm text-gray-600 panel-text-secondary">Piso de estimativa aplicado.</p>}
            {!!breakdown.length && <details className="mt-2 text-xs panel-type-xs text-gray-600 panel-text-secondary">
              <summary className="cursor-pointer">Como estimamos</summary>
              <ul className="mt-2 space-y-1">
                {breakdown.map((item, i) => (
                  <li key={i}>
                    <strong>{breakdownLabel(item)}:</strong> {item.basis}
                  </li>
                ))}
              </ul>
            </details>}
          </>
        ) : (
          <p className="text-sm panel-type-sm">{card.reason}</p>
        )}
      </div>
    );
  }
  if (card.type === "benchmark" && presentation === "report") {
    const formatMetric = (key: string, value: number) =>
      key === "ticket_cents"
        ? money(value)
        : key === "units_per_order"
          ? value.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })
          : value.toLocaleString("pt-BR", { style: "percent", minimumFractionDigits: 1, maximumFractionDigits: 1 });
    return <>
      <h3><PanelIcon icon={TrendingUp} iconSize={17} aria-hidden="true" />Restaurantes parecidos no iMenu</h3>
      <p className={styles.comparisonNote}>{card.available ? card.method : card.reason || card.method}</p>
      {card.available && <>
        <dl className={styles.comparisonMetrics}>{Object.entries(card.medians || {}).map(([key, value]) => {
          const benchmarkValue = Number(value),
            currentValue = Number(card.current?.[key]),
            hasCurrent = Number.isFinite(currentValue),
            comparisonVariant = !hasCurrent || currentValue === benchmarkValue
              ? "neutral"
              : currentValue > benchmarkValue
                ? "success"
                : "danger";
          return <div key={key}>
            <dt>{{ beverage_rate: "Pedidos com bebida", combo_rate: "Pedidos com combo", units_per_order: "Itens por pedido", retention: "Recompra", ticket_cents: "Ticket médio" }[key] || key}</dt>
            <dd><span>{formatMetric(key, benchmarkValue)}</span>{hasCurrent && <Badge variant={comparisonVariant}>Você: {formatMetric(key, currentValue)}</Badge>}</dd>
          </div>;
        })}</dl>
        {!!card.public_menus?.length && <div className={styles.menuLinks}><span>Cardápios para referência</span><div className={styles.menuBadges}>{card.public_menus.map((menu: Data) => <a className={styles.menuBadge} key={menu.url} href={menu.url} target="_blank" rel="noreferrer">
          {menu.logo_url ? <Image src={menu.logo_url} alt="" width={24} height={24} unoptimized className={styles.menuBadgeLogo} /> : <span className={styles.menuBadgeFallback} aria-hidden="true">{String(menu.name || "?").trim().slice(0, 1).toUpperCase()}</span>}
          <span>{menu.name}</span><PanelIcon icon={ArrowUpRight} iconSize={13} aria-hidden="true" />
        </a>)}</div></div>}
      </>}
    </>;
  }
  if (card.type === "benchmark")
    return (
      <details open={expanded} className="my-3 rounded-lg panel-radius-card border panel-control-border border-gray-200 panel-border-standard bg-white p-3 text-sm panel-type-sm">
        <summary className="cursor-pointer font-medium">
          Restaurantes semelhantes{" "}
          {card.available ? `· ${card.count} na comparação` : ""}
        </summary>
        <p className="mt-2 text-xs panel-type-xs text-gray-500 panel-text-secondary">
          {card.available ? card.method : card.reason || card.method}
        </p>
        {card.available && (
          <>
            <dl className="my-3 grid grid-cols-2 gap-2 text-xs panel-type-xs">
              {Object.entries(card.medians).map(([k, v]) => (
                <div key={k}>
                  <dt className="text-gray-500 panel-text-secondary">
                    {
                      {
                        beverage_rate: "Pedidos com bebida",
                        combo_rate: "Pedidos com combo",
                        units_per_order: "Itens por pedido",
                        retention: "Recompra",
                        ticket_cents: "Ticket médio",
                      }[k]
                    }
                  </dt>
                  <dd>
                    {k === "ticket_cents"
                      ? money(Number(v))
                      : k === "units_per_order"
                        ? Number(v).toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })
                        : Number(v).toLocaleString("pt-BR", { style: "percent", minimumFractionDigits: 1, maximumFractionDigits: 1 })}
                  </dd>
                </div>
              ))}
            </dl>
            <p className="text-xs panel-type-xs text-gray-500 panel-text-secondary">
              Cardápios públicos para referência
            </p>
            <div className="mt-2 flex flex-wrap gap-2">
              {card.public_menus.map((p: Data) => (
                <a
                  key={p.url}
                  href={p.url}
                  target="_blank"
                  rel="noreferrer"
                  className="rounded-lg panel-radius-card border panel-control-border border-gray-200 panel-border-standard px-3 py-2 text-xs panel-type-xs text-[#D93D00] underline"
                >
                  {p.name}
                </a>
              ))}
            </div>
          </>
        )}
      </details>
    );
  if (card.type === "measurement" && card.results?.length)
    return (
      <details open={expanded} className="my-3 rounded-lg panel-radius-card border panel-control-border border-gray-200 panel-border-standard p-3 text-sm panel-type-sm">
        <summary className="cursor-pointer font-medium">
          Resultados das mudanças
        </summary>
        <p className="my-2 text-xs panel-type-xs text-gray-500 panel-text-secondary">{card.note}</p>
        {card.results.filter((r: Data) => r.before.orders || r.after.orders).map((r: Data) => (
          <div key={r.id} className="border-t border-gray-100 panel-border-standard py-2">
            <strong className="text-xs panel-type-xs">{r.title}</strong>
            <p className="text-xs panel-type-xs">
              Ticket: {money(r.before.ticket_cents)} →{" "}
              {money(r.after.ticket_cents)} · Pedidos: {r.before.orders} →{" "}
              {r.after.orders}
            </p>
            <p className="text-xs panel-type-xs text-gray-500 panel-text-secondary">
              {Number(r.after.days).toLocaleString("pt-BR", { maximumFractionDigits: 1 })} dias em cada período.
            </p>
          </div>
        ))}
      </details>
    );
  return null;
}
