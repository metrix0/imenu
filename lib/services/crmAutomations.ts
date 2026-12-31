import { restaurantChatBlacklistSql } from "@/lib/services/whatsappBlacklist";
import { getMenuItemImageUrl } from "@/lib/menu/itemImages";
import { createHash } from "node:crypto";
import { query, withTransaction } from "@/lib/database/sql";
import { createSupabaseServerClient } from "@/lib/database/supabaseServerClient";
import {
  getIMenuPublicUrl,
  checkWahaPhoneExists,
  sendWahaText,
  sendWahaList,
  sendWahaImage,
  isWahaHttpErrorStatus,
  type WahaListRow,
} from "./wahaClient";
import {
  parseAutomaticPromotions,
  promotionAvailable,
  promotionDescription,
} from "@/lib/promotions/automatic";
import {
  AUTOMATION_KINDS,
  readAutomationSettings,
  automationDailyShares,
  loyaltyReminderText,
  LOYALTY_REMINDER_DAYS,
  habitDue,
  PURCHASE_HABIT_KINDS,
  type HabitPurchase,
  type PurchaseHabit,
  normalizeCustomerPhone,
  normalizeCrmCommand,
  isCrmOptOut,
  type AutomationKind,
  type AutomationRule,
} from "./crmRules";
import { PURCHASE_SQL, HABIT_PRODUCTS_SQL } from "./crm";
import { loyaltyCycleJoin, loyaltyCount } from "./loyaltyCycles";

export type Offer = {
  value: string;
  label: string;
  text: string;
  link: string;
};
export async function automationOffers(
  restaurantId: string,
  at = new Date(),
): Promise<Offer[]> {
  const [restaurant, coupons, promotions, products, categories] =
    await Promise.all([
      query(
        "SELECT url_slug,automatic_promotions FROM restaurants WHERE id=$1",
        [restaurantId],
      ),
      query(
        `SELECT * FROM coupons WHERE restaurant_id=$1 AND active=true AND (start_date IS NULL OR start_date <= ($2::timestamptz AT TIME ZONE 'America/Sao_Paulo')::date) AND (end_date IS NULL OR end_date >= ($2::timestamptz AT TIME ZONE 'America/Sao_Paulo')::date) AND (unlimited_quantity OR coalesce(usage_count,0)<quantity)`,
        [restaurantId, at.toISOString()],
      ),
      query(
        `SELECT p.*,i.name FROM promotions p JOIN items i ON i.id=p.item_id AND i.restaurant_id=p.restaurant_id WHERE p.restaurant_id=$1 AND p.active=true AND (p.starts_at IS NULL OR p.starts_at<=$2) AND (p.ends_at IS NULL OR p.ends_at>=$2) AND i.is_available=true`,
        [restaurantId, at.toISOString()],
      ),
      query("SELECT id,name FROM items WHERE restaurant_id=$1", [restaurantId]),
      query("SELECT id,name FROM categories WHERE restaurant_id=$1", [
        restaurantId,
      ]),
    ]);
  const row = restaurant.rows[0];
  if (!row) return [];
  const menu = `${getIMenuPublicUrl()}/${encodeURIComponent(row.url_slug)}`;
  const money = (c: number) =>
    new Intl.NumberFormat("pt-BR", {
      style: "currency",
      currency: "BRL",
    }).format(c / 100);
  const local = new Intl.DateTimeFormat("en-GB", {
    timeZone: "America/Sao_Paulo",
    weekday: "short",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(at);
  const hour =
    local.find((x) => x.type === "hour")!.value +
    ":" +
    local.find((x) => x.type === "minute")!.value;
  const day = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].indexOf(
    local.find((x) => x.type === "weekday")!.value,
  );
  return [
    ...coupons.rows
      .filter(
        (c) =>
          (!c.available_days?.length ||
            c.available_days.map(Number).includes(day)) &&
          (!c.start_time || hour >= String(c.start_time).slice(0, 5)) &&
          (!c.end_time || hour <= String(c.end_time).slice(0, 5)),
      )
      .map((c) => ({
        value: `coupon:${c.id}`,
        label: `Cupom: ${c.code}`,
        text: [
          `Cupom ${c.code}: ${c.discount_type === "percent" ? `${Number(c.discount_value) * 100}% de desconto` : c.discount_type === "delivery" ? "desconto na entrega" : `${money(Number(c.discount_value) * 100)} de desconto`}.`,
          c.min_order_value
            ? `Pedido mínimo: ${money(Number(c.min_order_value) * 100)}.`
            : "",
          c.max_discount_value
            ? `Desconto máximo: ${money(Number(c.max_discount_value) * 100)}.`
            : "",
          c.end_date
            ? `Válido até ${new Date(c.end_date).toLocaleDateString("pt-BR", { timeZone: "UTC" })}.`
            : "",
          "Sujeito às condições do cupom no checkout.",
        ]
          .filter(Boolean)
          .join("\n"),
        link: `${menu}?c=${encodeURIComponent(c.code)}`,
      })),
    ...promotions.rows.map((p) => ({
      value: `promotion:${p.id}`,
      label: `Promoção: ${p.name}`,
      text: `${p.name}: ${p.type === "percent" ? `${p.value}% de desconto` : `${money(Number(p.value))} de desconto`}.${p.ends_at ? ` Válida até ${new Date(p.ends_at).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo" })}.` : ""}`,
      link: `${menu}?p=${encodeURIComponent(p.item_id)}`,
    })),
    ...parseAutomaticPromotions(row.automatic_promotions)
      .filter((p) => promotionAvailable(p, "delivery", at))
      .map((p) => {
        const d = promotionDescription(p, products.rows, categories.rows);
        return {
          value: `automatic:${p.id}`,
          label: `Promoção: ${p.name}`,
          text: `${p.name}\n${d.benefits}\nCondições: ${d.conditions}.`,
          link: menu,
        };
      }),
  ];
}
export async function getCrmReply(
  restaurantId: string,
  phoneValue: string | null,
  body: string,
  chatId: string | null = null,
): Promise<{ text?: string; rows: WahaListRow[] } | null> {
  const phone = normalizeCustomerPhone(phoneValue);
  if (!phone && !chatId) return null;
  if (isCrmOptOut(body)) {
    const optedOut = await query(
      `INSERT INTO customers (restaurant_id,phone,opted_out_at)
       SELECT $1, p.phone, now() FROM (
         SELECT $2::text AS phone WHERE $2::text IS NOT NULL
         UNION (
           SELECT public.crm_phone(candidate.phone)
           FROM whatsapp_conversations c
           CROSS JOIN LATERAL unnest(ARRAY[c.inbox_phone, c.handoff_phone])
             WITH ORDINALITY AS candidate(phone, priority)
           WHERE c.restaurant_id=$1 AND c.chat_id=$3
             AND $2::text IS NULL AND $3::text LIKE '%@lid'
             AND trim(candidate.phone) ~ '^[+]?[0-9(). -]+$'
             AND public.crm_phone(candidate.phone) ~ '^55[1-9][0-9]([2-9][0-9]{7}|9[0-9]{8})$'
           ORDER BY candidate.priority LIMIT 1
         )
         UNION SELECT customer_phone FROM whatsapp_outbound_messages
         WHERE restaurant_id=$1 AND chat_id=$3 AND customer_phone IS NOT NULL
           AND automation_type IN ('cart','reactivation','habit','loyalty','campaign')
       ) p
       ON CONFLICT (restaurant_id,phone) DO UPDATE SET opted_out_at=now(),updated_at=now()`,
      [restaurantId, phone, chatId],
    );
    if (!phone && !optedOut.rowCount) return null;
    return {
      text: "Tudo certo! Você não receberá mais ofertas automáticas. O cardápio continua disponível quando quiser.",
      rows: [{ title: "Ver cardápio", rowId: "menu_link" }],
    };
  }
  if (!phone) return null;
  const last = await query(
    "SELECT context,automation_type FROM whatsapp_outbound_messages WHERE restaurant_id=$1 AND (customer_phone=$2 OR chat_id=$3) AND automation_type IN ('cart','reactivation','habit','loyalty','campaign') AND status='sent' AND created_at>now()-interval '7 days' ORDER BY created_at DESC LIMIT 1",
    [restaurantId, phone, chatId],
  );
  if (!last.rows[0]) return null;
  const normalized = normalizeCrmCommand(body);
  const offer = String(last.rows[0].context?.offer || "");
  if (
    normalized === "crm_offer" ||
    normalized === "crm offer" ||
    normalized === "quero a promocao" ||
    normalized === "receber promocao"
  ) {
    const current = (await automationOffers(restaurantId)).find(
      (x) => x.value === offer,
    );
    const restaurant = await query(
      "SELECT url_slug FROM restaurants WHERE id=$1",
      [restaurantId],
    );
    const link = `${getIMenuPublicUrl()}/${encodeURIComponent(restaurant.rows[0]?.url_slug || "")}`;
    return {
      text: current
        ? `${current.text}\n\n${current.link}`
        : `Essa oferta não está disponível agora. Confira o cardápio atualizado:\n${link}`,
      rows: [{ title: "Ver cardápio", rowId: "menu_link" }],
    };
  }
  if (
    [
      "menu_link",
      "cardapio",
      "ver cardapio",
      "ver o cardapio",
      "fazer pedido",
    ].includes(normalized)
  )
    return null;
  if (last.rows[0].automation_type === "campaign") return null;
  // Operational flows (tracking, delivery, human handoff) keep their existing menu behavior.
  if (
    [
      "order_status",
      "delivery",
      "payment",
      "handoff",
      "1",
      "2",
      "3",
      "4",
      "5",
    ].includes(normalized) ||
    normalized.includes("codigo imenu")
  )
    return null;
  return {
    rows: [
      {
        title: offer ? "Quero a promoção" : "Ver cardápio",
        rowId: offer ? "crm_offer" : "menu_link",
      },
    ],
  };
}

type Candidate = {
  phone: string;
  name: string | null;
  identity: string;
  session_id?: string;
  image_path?: string | null;
  last_purchase?: string;
  purchases?: HabitPurchase[];
  habit?: PurchaseHabit;
  loyalty_count?: number;
  loyalty_goal?: number;
  loyalty_expires_at?: string;
};
// Match the effective cycle shown in the public loyalty balance.
const LOYALTY_IDENTITY = `cycle.id::text || ':' || CASE WHEN (${loyaltyCount}) >= p.goal_count THEN 'reward' ELSE 'progress' END || ':' || EXTRACT(EPOCH FROM cycle.expires_at)::text`;
const LOYALTY_AUDIENCE = `FROM loyalty_balances b
  JOIN loyalty_programs p ON p.restaurant_id=b.restaurant_id
  ${loyaltyCycleJoin}
  LEFT JOIN customers c ON c.restaurant_id=b.restaurant_id AND c.phone=public.crm_phone(b.customer_phone)
  WHERE b.restaurant_id=$1 AND p.active=true AND p.reward_item_id IS NOT NULL AND p.goal_count>0
    AND public.crm_phone(b.customer_phone) ~ '^55[0-9]{10,11}$'
    AND c.opted_out_at IS NULL AND cycle.expires_at>now()
    AND cycle.expires_at<=now()+interval '${LOYALTY_REMINDER_DAYS} days'
    AND (${loyaltyCount})>0 AND (${loyaltyCount})*2>=p.goal_count
    AND NOT EXISTS(SELECT 1 FROM whatsapp_outbound_messages h
      WHERE h.restaurant_id=b.restaurant_id AND h.automation_type='loyalty'
        AND h.context->>'loyalty_identity'=(${LOYALTY_IDENTITY}))`;
async function candidates(
  id: string,
  kind: AutomationKind,
  rule: AutomationRule,
): Promise<Candidate[]> {
  if (kind === "loyalty") {
    return (await query<Candidate>(`
      SELECT * FROM (
        SELECT DISTINCT ON (public.crm_phone(b.customer_phone)) public.crm_phone(b.customer_phone) phone,
          c.name, (${LOYALTY_IDENTITY}) identity, (${loyaltyCount}) loyalty_count,
          p.goal_count loyalty_goal, cycle.expires_at loyalty_expires_at
        ${LOYALTY_AUDIENCE}
        AND NOT EXISTS(SELECT 1 FROM whatsapp_outbound_messages h WHERE h.restaurant_id=b.restaurant_id
          AND h.customer_phone=public.crm_phone(b.customer_phone)
          AND h.automation_type IN ('cart','reactivation','habit','loyalty','campaign') AND h.status IN ('sent','sending','failed')
          AND h.created_at>now()-interval '24 hours')
        ORDER BY public.crm_phone(b.customer_phone), cycle.expires_at, cycle.id
      ) due ORDER BY loyalty_expires_at, phone LIMIT 100`, [id])).rows;
  }
  const eligible = `AND NOT EXISTS(SELECT 1 FROM whatsapp_outbound_messages h WHERE h.restaurant_id=$1 AND h.customer_phone=c.phone AND h.automation_type=$3 AND h.created_at>now()-($2::int*interval '1 day'))`;
  if (kind === "cart")
    return (
      await query<Candidate>(
        `
        SELECT DISTINCT ON(s.phone) s.phone,coalesce(c.name,'Cliente') name,s.id::text identity,s.id session_id,
          i.image_path
        FROM checkout_sessions s LEFT JOIN customers c ON c.restaurant_id=s.restaurant_id AND c.phone=s.phone
        LEFT JOIN LATERAL (SELECT it.image_path FROM jsonb_array_elements(s.items) x JOIN items it ON it.id=(x->>'item_id')::uuid AND it.restaurant_id=s.restaurant_id ORDER BY (x->>'unit_price_cents')::numeric DESC LIMIT 1) i ON true
        WHERE s.restaurant_id=$1 AND s.phone IS NOT NULL AND s.completed_at IS NULL
          AND s.updated_at<now()-interval '30 minutes' AND s.updated_at>=now()-interval '2 hours' AND s.expires_at>now() AND jsonb_array_length(s.items)>0
          AND c.opted_out_at IS NULL
          AND NOT EXISTS(SELECT 1 FROM whatsapp_outbound_messages h WHERE h.restaurant_id=$1 AND h.customer_phone=s.phone AND h.automation_type='cart' AND h.created_at>now()-($2::int*interval '1 day'))
          AND NOT EXISTS(SELECT 1 FROM orders o WHERE o.restaurant_id=$1 AND public.crm_phone(o.customer_phone)=s.phone AND o.created_at>=s.created_at AND o.status<>'canceled')
          AND NOT EXISTS(SELECT 1 FROM checkout_sessions newer WHERE newer.restaurant_id=$1 AND newer.phone=s.phone AND newer.updated_at>s.updated_at AND newer.completed_at IS NULL)
        ORDER BY s.phone,s.updated_at DESC LIMIT 100`,
        [id, rule.cooldownDays],
      )
    ).rows;
  const rows = (
    await query<Candidate>(
      `
        SELECT c.phone,c.name,max(o.created_at)::text last_purchase,
         max(o.created_at)::text identity
         ${kind === "habit" ? `, jsonb_agg(jsonb_build_object('created_at',o.created_at::text,'products',${HABIT_PRODUCTS_SQL}) ORDER BY o.created_at DESC) FILTER(WHERE o.created_at>now()-interval '90 days') purchases` : ""}
        FROM customers c JOIN orders o ON o.restaurant_id=c.restaurant_id AND public.crm_phone(o.customer_phone)=c.phone AND o.${PURCHASE_SQL}
        WHERE c.restaurant_id=$1 AND c.opted_out_at IS NULL ${eligible}
        GROUP BY c.phone,c.name ${kind === "reactivation" ? "HAVING max(o.created_at)<now()-($4::int*interval '1 day')" : "HAVING max(o.created_at)>now()-interval '30 days'"}
        ORDER BY max(o.created_at) LIMIT 500`,
      [
        id,
        rule.cooldownDays,
        kind,
        ...(kind === "reactivation" ? [rule.days] : []),
      ],
    )
  ).rows;
  if (kind !== "habit")
    return rows.map((r) => ({
      ...r,
      identity: `${r.identity}:${Math.floor(Date.now() / (rule.cooldownDays * 86400000))}`,
    }));
  return rows.flatMap((r) => {
    const due = habitDue(r.purchases || []);
    return due ? [{ ...r, identity: due.identity, habit: due.habit }] : [];
  }).sort((a, b) => PURCHASE_HABIT_KINDS.indexOf(a.habit.kind) - PURCHASE_HABIT_KINDS.indexOf(b.habit.kind));
}
async function claim(
  id: string,
  kind: AutomationKind,
  rule: AutomationRule,
  c: Candidate,
  offer: string,
  sharedLimit: number,
  kindLimit: number,
  message: string,
  chat: string,
): Promise<string | null> {
  return withTransaction(async (client) => {
    await client.query("SELECT pg_advisory_xact_lock(hashtextextended($1,0))", [
      `crm:${id}`,
    ]);
    const key = `crm:${kind}:${id}:${createHash("sha256")
      .update(c.phone + ":" + c.identity)
      .digest("hex")
      .slice(0, 32)}`;
    const result = await client.query(
      `
         INSERT INTO whatsapp_outbound_messages(dedupe_key,restaurant_id,chat_id,message_type,status,automation_type,customer_phone,checkout_session_id,context)
         SELECT $1,$2,$3,'text','sending',$4,$5,$6,jsonb_build_object('offer',$7::text,'message',$12::text) || CASE WHEN $4='loyalty' THEN jsonb_build_object('loyalty_identity',$13::text) ELSE '{}'::jsonb END
         WHERE (SELECT count(*) FROM whatsapp_outbound_messages WHERE restaurant_id=$2 AND automation_type IN ('cart','reactivation','habit','loyalty','campaign') AND status IN ('sent','sending','failed') AND created_at>=date_trunc('day',now() AT TIME ZONE 'America/Sao_Paulo') AT TIME ZONE 'America/Sao_Paulo')<$8
          AND (SELECT count(*) FROM whatsapp_outbound_messages WHERE restaurant_id=$2 AND automation_type=$4 AND status IN ('sent','sending','failed') AND created_at>=date_trunc('day',now() AT TIME ZONE 'America/Sao_Paulo') AT TIME ZONE 'America/Sao_Paulo')<$11
         AND NOT EXISTS(SELECT 1 FROM whatsapp_outbound_messages WHERE restaurant_id=$2 AND customer_phone=$5 AND automation_type=$4 AND status IN ('sent','sending','failed') AND created_at>now()-($9::int*interval '1 day'))
         AND NOT EXISTS(SELECT 1 FROM whatsapp_outbound_messages WHERE restaurant_id=$2 AND (customer_phone=$5 OR chat_id=$3) AND automation_type IN ('cart','habit','reactivation','loyalty','campaign') AND status IN ('sent','sending','failed') AND created_at>now()-interval '24 hours')
         AND EXISTS(SELECT 1 FROM restaurants WHERE id=$2 AND paused_at IS NULL)
         AND NOT ${restaurantChatBlacklistSql("$2", "$3::text", "$5::text")}
         AND EXISTS(SELECT 1 FROM restaurant_addons plus WHERE plus.restaurant_id=$2 AND plus.product_key='ia_plus' AND (plus.status='active' OR (plus.status IN ('canceled','past_due') AND plus.current_period_ends_at>now())))
         AND NOT EXISTS(SELECT 1 FROM whatsapp_conversations WHERE restaurant_id=$2 AND chat_id IN ($3, $5 || '@c.us') AND (mode='storm' OR (mode='human' AND (human_until IS NULL OR human_until>now()))))
         AND NOT EXISTS(SELECT 1 FROM customers WHERE restaurant_id=$2 AND opted_out_at IS NOT NULL AND (phone=$5 OR phone IN (SELECT customer_phone FROM whatsapp_outbound_messages WHERE restaurant_id=$2 AND chat_id=$3 AND customer_phone IS NOT NULL AND automation_type IN ('cart','reactivation','habit','loyalty','campaign'))))
         AND ($4<>'cart' OR EXISTS(SELECT 1 FROM checkout_sessions s WHERE s.id=$6 AND s.restaurant_id=$2 AND s.phone=$5 AND s.completed_at IS NULL AND s.updated_at<now()-interval '30 minutes' AND s.updated_at>=now()-interval '2 hours' AND s.expires_at>now() AND jsonb_array_length(s.items)>0
           AND NOT EXISTS(SELECT 1 FROM orders o WHERE o.restaurant_id=$2 AND public.crm_phone(o.customer_phone)=$5 AND o.created_at>=s.created_at AND o.status<>'canceled')
           AND NOT EXISTS(SELECT 1 FROM checkout_sessions newer WHERE newer.restaurant_id=$2 AND newer.phone=$5 AND newer.updated_at>s.updated_at AND newer.completed_at IS NULL)))
         AND ($4 NOT IN ('reactivation','habit') OR EXISTS(SELECT 1 FROM customers c WHERE c.restaurant_id=$2 AND c.phone=$5 AND c.opted_out_at IS NULL))
         AND ($4<>'reactivation' OR NOT EXISTS(SELECT 1 FROM orders o WHERE o.restaurant_id=$2 AND public.crm_phone(o.customer_phone)=$5 AND o.status NOT IN ('canceled','pending_online_payment') AND o.created_at>now()-($10::int*interval '1 day')))
         AND ($4<>'habit' OR NOT EXISTS(SELECT 1 FROM orders o WHERE o.restaurant_id=$2 AND public.crm_phone(o.customer_phone)=$5 AND o.status<>'canceled' AND o.created_at>now()-interval '24 hours'))
         AND ($4<>'loyalty' OR (
           EXISTS(SELECT 1 FROM whatsapp_bot_settings s WHERE s.restaurant_id=$2 AND s.automations->'loyalty'->>'enabled'='true')
           AND EXISTS(SELECT 1 ${LOYALTY_AUDIENCE.replace("b.restaurant_id=$1", "b.restaurant_id=$2")}
             AND public.crm_phone(b.customer_phone)=$5 AND (${LOYALTY_IDENTITY})=$13
             AND (${loyaltyCount})=$14::int AND p.goal_count=$15::int)
         ))
         ON CONFLICT DO NOTHING RETURNING dedupe_key`,
      [
        key,
        id,
        chat,
        kind,
        c.phone,
        c.session_id || null,
        offer,
        sharedLimit,
        rule.cooldownDays,
        rule.days,
        kindLimit,
        message,
        kind === "loyalty" ? c.identity : null,
        c.loyalty_count ?? null,
        c.loyalty_goal ?? null,
      ],
    );
    return result.rows[0]?.dedupe_key || null;
  });
}
export async function processCustomerAutomations() {
  const restaurants = await query(
    `SELECT s.restaurant_id,s.automations,r.name,r.url_slug,w.session_name FROM whatsapp_bot_settings s JOIN restaurants r ON r.id=s.restaurant_id JOIN whatsapp_connections w ON w.restaurant_id=s.restaurant_id WHERE r.paused_at IS NULL AND EXISTS(SELECT 1 FROM restaurant_addons plus WHERE plus.restaurant_id=s.restaurant_id AND plus.product_key='ia_plus' AND (plus.status='active' OR (plus.status IN ('canceled','past_due') AND plus.current_period_ends_at>now()))) AND w.status='WORKING' AND w.desired_state='connected' AND (s.automations->'cart'->>'enabled'='true' OR s.automations->'habit'->>'enabled'='true' OR s.automations->'reactivation'->>'enabled'='true' OR s.automations->'loyalty'->>'enabled'='true') ORDER BY s.restaurant_id`,
  );
  let sent = 0, failed = 0;
  const started = Date.now();
  const priorityOrder: AutomationKind[] = ["habit", "reactivation", "cart", "loyalty"];
  for (const r of restaurants.rows) {
    const settings = readAutomationSettings(r.automations);
    const shares = automationDailyShares(settings);
    const totals = await query<{ automation_type: AutomationKind | "campaign"; n: number }>(
      `SELECT automation_type,count(*)::int n FROM whatsapp_outbound_messages
       WHERE restaurant_id=$1 AND automation_type IN ('cart','reactivation','habit','loyalty','campaign')
         AND status IN ('sent','sending','failed')
         AND created_at>=date_trunc('day',now() AT TIME ZONE 'America/Sao_Paulo') AT TIME ZONE 'America/Sao_Paulo'
       GROUP BY automation_type`,
      [r.restaurant_id],
    );
    const used: Record<AutomationKind, number> = { cart: 0, reactivation: 0, habit: 0, loyalty: 0 };
    for (const row of totals.rows) {
      if (row.automation_type !== "campaign" && AUTOMATION_KINDS.includes(row.automation_type)) used[row.automation_type] = Number(row.n);
    }
    let totalUsed = totals.rows.reduce((total, row) => total + Number(row.n), 0);
    if (totalUsed >= settings.dailyTotalLimit) continue;

    // Process the proportional shares first; then let enabled modes use any
    // capacity left by modes without eligible customers.
    const pool = new Map<AutomationKind, Candidate[]>();
    const cursor: Record<AutomationKind, number> = { cart: 0, reactivation: 0, habit: 0, loyalty: 0 };
    for (const distributed of [true, false]) {
      for (const kind of priorityOrder) {
        const rule = settings[kind];
        if (!rule.enabled) continue;
        const kindLimit = distributed ? shares[kind] : settings.dailyTotalLimit;
        if (used[kind] >= kindLimit || totalUsed >= settings.dailyTotalLimit) continue;
        if (!pool.has(kind)) {
          const offers = rule.offer ? await automationOffers(r.restaurant_id) : [];
          pool.set(
            kind,
            rule.offer && !offers.some((offer) => offer.value === rule.offer)
              ? []
              : await candidates(r.restaurant_id, kind, rule),
          );
        }
        const eligible = pool.get(kind)!;
        while (
          used[kind] < kindLimit &&
          totalUsed < settings.dailyTotalLimit &&
          cursor[kind] < eligible.length
        ) {
          if (Date.now() - started > 45000) return { sent, failed };
          const c = eligible[cursor[kind]++];
          if (kind === "loyalty" && (!c.loyalty_expires_at || new Date(c.loyalty_expires_at).getTime() <= Date.now())) continue;
          // The shared AND kind limits are checked again in the same
          // advisory-locked transaction to prevent concurrent over-sending.
          const text =
            rule.message
              .replaceAll("{{nome}}", c.name || "Cliente")
              .replaceAll("{{restaurante}}", r.name)
              .replaceAll("{{fidelidade}}", kind === "loyalty" && c.loyalty_expires_at
                ? loyaltyReminderText(c.loyalty_count!, c.loyalty_goal!, c.loyalty_expires_at) : "{{fidelidade}}") +
            (c.habit?.kind === "product" && c.habit.product ? "\n\nQue tal pedir " + c.habit.product + " novamente?" : "") +
            "\n\nPara não receber mais ofertas, responda SAIR.";
          // Resolve the stored Brazilian number through WAHA, which may return a
          // LID mapped to a phone number with a different ninth-digit format.
          let chat = `${c.phone}@c.us`;
          let recipientError: Error | undefined;
          try {
            const contact = await checkWahaPhoneExists(r.session_name, c.phone);
            if (!contact.numberExists) throw new Error("Número não existe no WhatsApp.");
            if (!contact.chatId) throw new Error("WAHA não retornou o identificador do contato.");
            chat = contact.chatId;
          } catch (error) {
            recipientError = error instanceof Error ? error : new Error("Falha ao consultar contato no WhatsApp.");
          }
          const key = await claim(
            r.restaurant_id,
            kind,
            rule,
            c,
            rule.offer,
            settings.dailyTotalLimit,
            kindLimit,
            text,
            chat,
          );
          if (!key) continue;
          used[kind]++;
          totalUsed++;
          let delivered = false;
          try {
            if (recipientError) throw recipientError;
            if (kind === "cart" && c.image_path) {
              const imageUrl = getMenuItemImageUrl(createSupabaseServerClient(), c.image_path);
              if (imageUrl) {
                await sendWahaImage(r.session_name, chat, new URL(imageUrl, getIMenuPublicUrl()).href, "");
              }
            }
            const action = {
              title: rule.offer ? "Quero a promoção" : "Ver cardápio",
              rowId: rule.offer ? "crm_offer" : "menu_link",
            };
            try {
              await sendWahaList(r.session_name, chat, [action], {
                button: action.title,
                title: r.name?.trim() ? `Atendimento ${r.name.trim()}` : undefined,
                description: text,
              });
            } catch (error) {
              // Fall back only on explicit rejection, not an ambiguous timeout.
              if (![400, 404, 405, 413, 415, 422, 501].some(status => isWahaHttpErrorStatus(error, status))) throw error;
              const reply = rule.offer ? "Quero a promoção" : "Ver o cardápio";
              await sendWahaText(r.session_name, chat, `${text}\n\nResponda "${reply}" para continuar.`);
            }
            delivered = true;
            await query(
              "UPDATE whatsapp_outbound_messages SET status='sent',sent_at=now(),updated_at=now() WHERE dedupe_key=$1",
              [key],
            );
            sent++;
          } catch (error) {
            failed++;
            await query(
              "UPDATE whatsapp_outbound_messages SET status=$2,last_error=$3,updated_at=now() WHERE dedupe_key=$1",
              [
                key,
                delivered ? "sent" : "failed",
                error instanceof Error ? error.message.slice(0, 300) : "Falha no envio",
              ],
            );
          }
          // Failed claims also consume capacity; cap 20 attempts per invocation.
          if (sent + failed >= 20) return { sent, failed };
        }
      }
    }
  }
  return { sent, failed };
}
