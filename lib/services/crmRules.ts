export type AutomationKind = "cart" | "reactivation" | "habit" | "loyalty";

export function normalizeCrmCommand(body: string): string {
  return body.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase()
    .replace(/[^a-z0-9_\s]/g, " ").replace(/\s+/g, " ").trim();
}

export function isCrmOptOut(body: string): boolean {
  return ["sair", "parar", "cancelar ofertas", "stop"].includes(normalizeCrmCommand(body));
}

export const LOYALTY_REMINDER_DAYS = 3;
export type AutomationRule = {
  enabled: boolean;
  message: string;
  days: number;
  cooldownDays: number;
  offer: string;
};
export type AutomationSettings = Record<AutomationKind, AutomationRule> & { dailyTotalLimit: number };
export const DEFAULT_AUTOMATION_DAILY_LIMIT = 15;
export const MAX_AUTOMATION_DAILY_LIMIT = 1000;
export const AUTOMATION_PRIORITY: Record<AutomationKind, number> = {
  habit: 8,
  reactivation: 4,
  cart: 6,
  loyalty: 6,
};
export const AUTOMATION_LABELS: Record<AutomationKind, string> = {
  cart: "Recuperação de carrinho",
  reactivation: "Reativação de clientes",
  habit: "Hábitos de compra",
  loyalty: "Lembrete de fidelidade",
};
export const DEFAULT_AUTOMATIONS: AutomationSettings = {
  dailyTotalLimit: DEFAULT_AUTOMATION_DAILY_LIMIT,
  loyalty: {
    enabled: false,
    message: "Oi, {{nome}}! {{fidelidade}} Que tal pedir hoje na {{restaurante}}? 😊",
    days: LOYALTY_REMINDER_DAYS,
    cooldownDays: 1,
    offer: "",
  },
  cart: {
    enabled: false,
    message:
      "Oi, {{nome}}! Seus favoritos ficaram no carrinho da {{restaurante}}. Que tal finalizar seu pedido? 😋",
    days: 1,
    cooldownDays: 7,
    offer: "",
  },
  reactivation: {
    enabled: false,
    message:
      "Oi, {{nome}}! Estamos com saudade de você na {{restaurante}}. Que tal pedir algo gostoso hoje? 🍔",
    days: 30,
    cooldownDays: 120,
    offer: "",
  },
  habit: {
    enabled: false,
    message:
      "Oi, {{nome}}! Sua hora favorita de pedir na {{restaurante}} está chegando. Já escolheu o que vai querer hoje? 😋",
    days: 1,
    cooldownDays: 7,
    offer: "",
  },
};
export const AUTOMATION_KINDS: AutomationKind[] = ["cart", "reactivation", "habit", "loyalty"];

// Largest-remainder distribution. Shares are soft reservations: unused
// capacity can be spent by any enabled automation after the first pass.
export function automationDailyShares(settings: AutomationSettings): Record<AutomationKind, number> {
  const shares: Record<AutomationKind, number> = { cart: 0, reactivation: 0, habit: 0, loyalty: 0 };
  const order: AutomationKind[] = ["habit", "reactivation", "cart", "loyalty"];
  const active = order.filter((kind) => settings[kind].enabled);
  const weightSum = active.reduce((sum, kind) => sum + AUTOMATION_PRIORITY[kind], 0);
  if (!weightSum) return shares;

  const remainders = active.map((kind) => {
    const exact = (settings.dailyTotalLimit * AUTOMATION_PRIORITY[kind]) / weightSum;
    shares[kind] = Math.floor(exact);
    return { kind, fraction: exact - shares[kind] };
  });
  remainders.sort((a, b) => b.fraction - a.fraction || order.indexOf(a.kind) - order.indexOf(b.kind));
  let remaining = settings.dailyTotalLimit - active.reduce((sum, kind) => sum + shares[kind], 0);
  for (let i = 0; remaining > 0; i++, remaining--) {
    shares[remainders[i % remainders.length].kind]++;
  }
  return shares;
}
export function normalizeCustomerPhone(value: unknown): string | null {
  const phone = String(value ?? "").replace(/\D/g, "");
  if (/^55\d{10,11}$/.test(phone)) return phone;
  return /^\d{10,11}$/.test(phone) ? `55${phone}` : null;
}
export function readAutomationSettings(value: unknown): AutomationSettings {
  const source =
    value && typeof value === "object" ? (value as Record<string, any>) : {};
  return {
    dailyTotalLimit: Math.max(
      1,
      Math.min(MAX_AUTOMATION_DAILY_LIMIT, Math.floor(Number(source.dailyTotalLimit) || DEFAULT_AUTOMATION_DAILY_LIMIT)),
    ),
    ...Object.fromEntries(
    AUTOMATION_KINDS.map((kind) => {
      const base = DEFAULT_AUTOMATIONS[kind],
        rule = source[kind] || {};
      return [
        kind,
        {
          ...base,
          enabled: rule.enabled === true,
          message:
            typeof rule.message === "string" && rule.message.trim()
              ? rule.message.trim().slice(0, 1500)
              : base.message,
          days: kind === "reactivation" || kind === "loyalty"
            ? base.days
            : Math.max(1, Math.min(365, Math.floor(Number(rule.days) || base.days))),
          cooldownDays: Math.max(
            base.cooldownDays,
            Math.min(
              365,
              Math.floor(Number(rule.cooldownDays) || base.cooldownDays),
            ),
          ),
          offer: typeof rule.offer === "string" ? rule.offer.slice(0, 100) : "",
        },
      ];
    }),
    ),
  } as AutomationSettings;
}
export function loyaltyReminderText(count: number, goal: number, expiresAt: string | Date, now = Date.now()): string {
  const remaining = new Date(expiresAt).getTime() - now;
  const missing = Math.max(0, goal - count);
  const hours = Math.max(1, Math.ceil(remaining / 3600000));
  const days = Math.ceil(remaining / 86400000);
  const time = remaining <= 86400000
    ? `${hours} ${hours === 1 ? "hora" : "horas"}`
    : `${days} dias`;
  return missing === 0
    ? `Sua recompensa expira em ${time}!`
    : `${missing === 1 ? "Falta 1 pedido" : `Faltam ${missing} pedidos`} para sua recompensa. Seus selos expiram em ${time}!`;
}
export const CUSTOMER_SEGMENTS = [
  "Destaque",
  "Frequente",
  "Novo",
  "Em risco",
  "Inativo",
] as const;
export type CustomerSegment = (typeof CUSTOMER_SEGMENTS)[number];
export function customerSegment(
  count: number,
  spending: number,
  lastPurchase: string | null,
  now = Date.now(),
): CustomerSegment {
  const age = lastPurchase
    ? (now - new Date(lastPurchase).getTime()) / 86400000
    : Infinity;
  if (age >= 60) return "Inativo";
  if (age >= 30) return "Em risco";
  if (count >= 10 || spending >= 100000) return "Destaque";
  if (count >= 3) return "Frequente";
  return "Novo";
}
// The order is the requested marketing priority. Profiles expose all matches;
// automation uses only the first due match and the existing customer cooldown.
export const PURCHASE_HABIT_KINDS = ["time", "product", "weekday12", "weekday4"] as const;
export type PurchaseHabitKind = typeof PURCHASE_HABIT_KINDS[number];
export type HabitProduct = { id: string; name: string };
export type HabitPurchase = { created_at: string; products?: HabitProduct[] };
export type PurchaseHabit = {
  kind: PurchaseHabitKind;
  weekday: string | null;
  hour: number;
  count: number;
  product?: string;
};
const habitFormatter = new Intl.DateTimeFormat("en-CA", {
  timeZone: "America/Sao_Paulo",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  weekday: "short",
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
  hourCycle: "h23",
});
const habitLocalTime = (date: Date) =>
  habitFormatter.formatToParts(date).reduce(
    (parts, part) => ({ ...parts, [part.type]: part.value }),
    {} as Record<string, string>,
  );
type HabitSample = {
  date: string;
  weekday: string;
  seconds: number;
  timestamp: number;
  products: HabitProduct[];
};
function samplePurchases(purchases: HabitPurchase[]): HabitSample[] {
  return purchases.flatMap((purchase) => {
    const timestamp = new Date(purchase.created_at).getTime();
    if (!Number.isFinite(timestamp)) return [];
    const local = habitLocalTime(new Date(timestamp));
    return [{
      date: local.year + "-" + local.month + "-" + local.day,
      weekday: local.weekday,
      seconds: Number(local.hour) * 3600 + Number(local.minute) * 60 + Number(local.second),
      timestamp,
      products: purchase.products ?? [],
    }];
  });
}
type HabitMatch = { habit: PurchaseHabit; latest: number; spread: number };
function betterMatch(a: HabitMatch, b: HabitMatch | null): boolean {
  return !b || a.habit.count > b.habit.count ||
    (a.habit.count === b.habit.count && (a.latest > b.latest ||
      (a.latest === b.latest && a.spread < b.spread)));
}
function timeMatch(samples: HabitSample[], kind: "time" | "weekday12" | "weekday4", hours: number): PurchaseHabit | null {
  const groups = new Map<string, HabitSample[]>();
  for (const sample of samples) {
    const key = kind === "time" ? "" : sample.weekday;
    const group = groups.get(key) ?? [];
    group.push(sample);
    groups.set(key, group);
  }
  let best: HabitMatch | null = null;
  for (const [weekday, group] of groups) {
    const sorted = [...group].sort((a, b) => a.seconds - b.seconds || a.timestamp - b.timestamp);
    for (let start = 0; start < sorted.length; start++) {
      const dates = new Set<string>();
      let latest = sorted[start];
      for (let end = start; end < sorted.length && sorted[end].seconds - sorted[start].seconds <= hours * 3600; end++) {
        const sample = sorted[end];
        dates.add(sample.date);
        if (sample.timestamp > latest.timestamp) latest = sample;
        if (dates.size < 2) continue;
        const match: HabitMatch = {
          habit: { kind, weekday: weekday || null, hour: Math.min(23, Math.round((sorted[start].seconds + sample.seconds) / 7200)), count: dates.size },
          latest: latest.timestamp,
          spread: sample.seconds - sorted[start].seconds,
        };
        if (betterMatch(match, best)) best = match;
      }
    }
  }
  return best?.habit ?? null;
}
function productMatch(samples: HabitSample[]): PurchaseHabit | null {
  const groups = new Map<string, { dates: Set<string>; latest: HabitSample; name: string }>();
  for (const sample of samples) {
    for (const product of sample.products) {
      if (!product.id || !product.name) continue;
      const group = groups.get(product.id) ?? { dates: new Set<string>(), latest: sample, name: product.name };
      group.dates.add(sample.date);
      if (sample.timestamp > group.latest.timestamp) {
        group.latest = sample;
        group.name = product.name;
      }
      groups.set(product.id, group);
    }
  }
  let best: HabitMatch | null = null;
  for (const group of groups.values()) {
    if (group.dates.size < 2) continue;
    const match: HabitMatch = {
      habit: { kind: "product", weekday: null, hour: Math.floor(group.latest.seconds / 3600), count: group.dates.size, product: group.name },
      latest: group.latest.timestamp,
      spread: 0,
    };
    if (betterMatch(match, best)) best = match;
  }
  return best?.habit ?? null;
}
export function purchaseHabits(purchases: HabitPurchase[]): PurchaseHabit[] {
  const samples = samplePurchases(purchases);
  return [
    timeMatch(samples, "time", 4),
    productMatch(samples),
    timeMatch(samples, "weekday12", 12),
    timeMatch(samples, "weekday4", 4),
  ].filter((habit): habit is PurchaseHabit => habit !== null);
}
const habitWeekdays: Record<string, string> = {
  Sun: "Domingo", Mon: "Segunda", Tue: "Terça",
  Wed: "Quarta", Thu: "Quinta", Fri: "Sexta", Sat: "Sábado",
};
export function purchaseHabitLabel(habit: PurchaseHabit): string {
  const hour = String(habit.hour).padStart(2, "0") + "h";
  const weekday = habit.weekday ? habitWeekdays[habit.weekday] || habit.weekday : "";
  switch (habit.kind) {
    case "time": return "Pede às " + hour;
    case "product": return "Pede " + (habit.product || "").trim();
    case "weekday12":
    case "weekday4": return "Pede " + weekday + " às " + hour;
  }
}
// The two weekday rules may describe the same visible habit.
export function visiblePurchaseHabits(habits: PurchaseHabit[]): PurchaseHabit[] {
  const seen = new Set<string>();
  return habits.filter((habit) => {
    const label = purchaseHabitLabel(habit);
    if (seen.has(label)) return false;
    seen.add(label);
    return true;
  });
}
export function habitDue(purchases: HabitPurchase[], now = new Date()): { identity: string; habit: PurchaseHabit } | null {
  const upcoming = habitLocalTime(new Date(now.getTime() + 2 * 3600000));
  const matching = purchaseHabits(purchases).find(
    (habit) => (!habit.weekday || habit.weekday === upcoming.weekday) && habit.hour === Number(upcoming.hour),
  );
  return matching
    ? { identity: upcoming.year + "-" + upcoming.month + "-" + upcoming.day + ":" + upcoming.hour, habit: matching }
    : null;
}

// Historical checkout orders kept a formatted address instead of separate fields.
export function legacyCheckoutAddress(
  value: unknown,
): Record<string, string> | null {
  const match = String(value || "").match(
    /^(.+),\s*([^,]+?)\s*-\s*(.*?)\s*-\s*(\d{5}-?\d{3})(?:\s*\((.*)\))?$/,
  );
  return match
    ? {
        rua: match[1].trim(),
        numero: match[2].trim(),
        bairro: match[3].trim(),
        cep: match[4].replace(/\D/g, ""),
        complemento: (match[5] || "").trim(),
        cidade: "",
        estado: "",
      }
    : null;
}

export function formatCheckoutAddress(checkout: { rua: string; numero: string; bairro: string; cep: string; complemento: string; referencia: string }): string | null {
    if (!checkout.rua.trim() && !checkout.numero.trim() && !checkout.bairro.trim() && !checkout.cep.trim()) return null;
    return `${checkout.rua}, ${checkout.numero} - ${checkout.bairro}${checkout.cep ? ` - ${checkout.cep}` : ""}${checkout.complemento ? ` (${checkout.complemento})` : ""}${checkout.referencia ? ` - Referência: ${checkout.referencia}` : ""}`;
}
