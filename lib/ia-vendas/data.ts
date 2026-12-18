import { isMenuExampleImage } from "@/lib/menu/itemImages";
import type { PoolClient } from "pg";
import { query, withTransaction } from "@/lib/database/sql";
import { createSupabaseServerClient } from "@/lib/database/supabaseServerClient";
import { FIELDS } from "./fields";
import { LIMITS } from "./config";
import { fields, isUuid, key, scope } from "./catalog";
import { SalesError, type Data } from "./types";
import { BEVERAGE_PATTERN, SIDE_PATTERN, COMBO_PATTERN, cartAddOnCandidates, productReviewTargets } from "./products";
import { hasIMenuPlusAccess } from "@/lib/addons/access";
import { readAutomationSettings } from "@/lib/services/crmRules";
import { loyaltyPendingExists } from "@/lib/services/loyaltyCycles";
export function imageUrl(path: string | null, bucket = "menu-images") {
  if (!path) return null;
  if (isMenuExampleImage(path) || /^https:\/\//.test(path)) return path;
  if (path.includes("://")) return null;
  return createSupabaseServerClient().storage.from(bucket).getPublicUrl(path)
    .data.publicUrl;
}
export async function readData(
  restaurant: string,
  entity: string,
  offset = 0,
  complete = false,
  client?: PoolClient,
  options?: { ids?: string[]; fields?: string[]; limit?: number },
) {
  const available = fields(entity);
  const loyalty = entity === "loyalty_programs";
  const selectedFields = options?.fields;
  if (selectedFields !== undefined && (
    !Array.isArray(selectedFields) || !selectedFields.length ||
    selectedFields.some((field) => typeof field !== "string" ||
      (field !== key(entity) && !(loyalty && field === "has_pending") && !Object.hasOwn(available, field)))
  )) throw new SalesError("Campos inválidos.");
  const ids = options?.ids;
  if (ids !== undefined && (
    !Array.isArray(ids) || !ids.length || ids.length > 50 ||
    ids.some((id) => typeof id !== "string" || !isUuid(id))
  )) throw new SalesError("Identificadores inválidos.");
  const limit = options?.limit ?? 50;
  if (!Number.isInteger(limit) || limit < 1 || limit > 50)
    throw new SalesError("Limite de registros inválido.");
  const cols = [...new Set([key(entity), ...(selectedFields ?? Object.keys(available))])].filter(field => field !== "has_pending"),
    order =
      {
        categories: "t.position,t.id",
        items:
          "(SELECT c.position FROM public.categories c WHERE c.id=t.category_id),t.position,t.id",
        item_subcategories: "t.item_id,t.position,t.id",
        subitems: "t.item_subcategory_id,t.position,t.id",
        upsell: "t.position,t.id",
      }[entity] || `t.${key(entity)}`;
  if (!Number.isInteger(offset) || offset < 0 || offset > 10000)
    throw new SalesError("Página inválida.");
  const execute = client
    ? (sql: string, params: any[]) => client.query(sql, params)
    : query;
  const filter = ids ? ` AND t.${key(entity)}=ANY($${complete ? 2 : 3}::uuid[])` : "";
  const rows = (
    await execute(
      `SELECT ${cols.map((k) => `t.${k}`).join(",")}${loyalty ? `, ${loyaltyPendingExists("t.restaurant_id")} AS has_pending` : ""} FROM public.${entity} t WHERE ${scope(entity)}${filter} ORDER BY ${order} ${complete ? "" : `LIMIT ${limit + 1} OFFSET $2`}`,
      complete ? [restaurant, ...(ids ? [ids] : [])] : [restaurant, offset, ...(ids ? [ids] : [])],
    )
  ).rows;
  return {
    rows: rows
      .slice(0, complete ? rows.length : limit)
      .map((r) =>
        entity === "items" && "image_path" in r ? { ...r, image_url: imageUrl(r.image_path) } : r,
      ),
    has_more: !complete && rows.length > limit,
    next_offset: offset + limit,
  };
}
export async function marketingCohorts(restaurant: string, client: PoolClient): Promise<Data> {
  const result = await client.query(
    `WITH customer_orders AS (
      SELECT c.phone,o.created_at
      FROM public.customers c
      JOIN public.orders o ON o.restaurant_id=c.restaurant_id
        AND public.crm_phone(o.customer_phone)=c.phone
        AND o.status NOT IN ('canceled','pending_online_payment')
      WHERE c.restaurant_id=$1 AND c.opted_out_at IS NULL
    ), last_orders AS (
      SELECT phone,max(created_at) last_purchase FROM customer_orders GROUP BY phone
    ), habit_customers AS (
      SELECT phone FROM customer_orders
      WHERE created_at>=now()-interval '90 days'
      GROUP BY phone,
        extract(isodow FROM created_at AT TIME ZONE 'America/Sao_Paulo'),
        extract(hour FROM created_at AT TIME ZONE 'America/Sao_Paulo')
      HAVING count(DISTINCT (created_at AT TIME ZONE 'America/Sao_Paulo')::date)>=3
    )
    SELECT
      (SELECT count(DISTINCT s.phone)::int FROM public.checkout_sessions s
        LEFT JOIN public.customers c ON c.restaurant_id=s.restaurant_id AND c.phone=s.phone
        WHERE s.restaurant_id=$1 AND s.phone IS NOT NULL
          AND s.completed_at IS NULL AND s.created_at>=now()-interval '28 days'
          AND s.updated_at<now()-interval '30 minutes'
          AND jsonb_array_length(s.items)>0 AND c.opted_out_at IS NULL
          AND NOT EXISTS (
            SELECT 1 FROM public.orders o WHERE o.restaurant_id=$1
              AND public.crm_phone(o.customer_phone)=s.phone
              AND o.created_at>=s.created_at AND o.status<>'canceled'
          )) AS cart,
      (SELECT count(*)::int FROM last_orders
        WHERE last_purchase<now()-interval '30 days') AS reactivation,
      (SELECT count(DISTINCT h.phone)::int FROM habit_customers h
        JOIN last_orders l ON l.phone=h.phone
        WHERE l.last_purchase>now()-interval '30 days') AS habit`,
    [restaurant],
  );
  const row = result.rows[0] || {};
  return {
    cart: Number(row.cart || 0),
    reactivation: Number(row.reactivation || 0),
    habit: Number(row.habit || 0),
  };
}

export const window28 = () => ({
  start: new Date(Date.now() - 28 * 86400000).toISOString(),
  end: new Date().toISOString(),
});
export async function metrics(
  restaurant: string,
  start: string,
  end: string,
  client?: PoolClient,
  complete = false,
): Promise<Data> {
  const days = (Date.parse(end) - Date.parse(start)) / 86400000;
  if (!Number.isFinite(days) || days <= 0 || days > 366)
    throw new SalesError("Use um período de até 366 dias.");
  const execute = client
    ? (sql: string, params: any[]) => client.query(sql, params)
    : query;
  const result = await execute(
    `WITH selected AS (
    SELECT id,greatest(total_cents-delivery_cents,0) revenue,customer_phone,is_delivery,table_id FROM public.orders WHERE restaurant_id=$1 AND status='done' AND created_at >= $2 AND created_at < $3
  ), lines AS (
    SELECT oi.*, (coalesce(c.name,'')||' '||oi.name ~* '${BEVERAGE_PATTERN}') beverage,
      (coalesce(c.name,'')||' '||oi.name ~* '${SIDE_PATTERN}') side,
      (coalesce(c.name,'')||' '||oi.name ~* '${COMBO_PATTERN}') combo
    FROM public.order_items oi JOIN selected s ON s.id=oi.order_id LEFT JOIN public.items i ON i.id=oi.item_id LEFT JOIN public.categories c ON c.id=i.category_id
  ), baskets AS (
    SELECT order_id,bool_or(beverage) has_beverage,bool_or(side) has_side FROM lines GROUP BY order_id
  ), customers AS (SELECT count(*) n FROM selected WHERE nullif(customer_phone,'') IS NOT NULL GROUP BY customer_phone)
  SELECT (SELECT count(*)::int FROM selected) orders,
    (SELECT coalesce(sum(revenue),0)::float FROM selected) revenue_cents,
    (SELECT coalesce(sum(quantity),0)::int FROM lines) units,
    (SELECT count(DISTINCT order_id)::int FROM lines WHERE beverage) beverage_orders,
    (SELECT count(DISTINCT order_id)::int FROM lines WHERE combo) combo_orders,
    (SELECT jsonb_build_object('beverage',count(*) FILTER(WHERE NOT has_beverage),'side',count(*) FILTER(WHERE NOT has_side)) FROM baskets) cart_cohorts,
    (SELECT count(*)::int FROM customers) identified_customers,
    (SELECT count(*)::int FROM customers WHERE n>=2) repeat_customers,
    (SELECT count(*)::int FROM selected WHERE table_id IS NOT NULL) table_orders,
    (SELECT count(*)::int FROM selected WHERE table_id IS NULL AND lower(coalesce(is_delivery,'')) IN ('entrega','delivery','true')) delivery_orders,
    (SELECT coalesce(jsonb_agg(p),'[]'::jsonb) FROM (SELECT item_id,max(name) name,sum(quantity)::int units,count(DISTINCT order_id)::int orders,sum(total_cents)::float gross_cents,count(DISTINCT order_id) FILTER(WHERE order_id IN (SELECT order_id FROM lines WHERE beverage))::int with_beverage FROM lines GROUP BY item_id ORDER BY sum(total_cents) DESC ${complete ? "" : "LIMIT 100"}) p) products`,
    [restaurant, start, end],
  );
  const r = result.rows[0];
  return {
    ...r,
    start,
    end,
    days,
    ticket_cents: r.orders ? r.revenue_cents / r.orders : 0,
    units_per_order: r.orders ? r.units / r.orders : 0,
    beverage_rate: r.orders ? r.beverage_orders / r.orders : 0,
    combo_rate: r.orders ? r.combo_orders / r.orders : 0,
    retention: r.identified_customers
      ? r.repeat_customers / r.identified_customers
      : 0,
    method:
      "Pedidos concluídos; receita líquida de entrega após descontos. Produtos: receita bruta. Bebidas, acompanhamentos e combos classificados por nomes; conferir ambiguidades. Públicos do carrinho: pedidos com produtos e sem a classe do adicional. Retenção entre clientes identificados no período.",
  };
}
export const VISIBLE_PROPOSAL_RUN = `NOT EXISTS (
  SELECT 1 FROM public.ia_vendas_runs r
  WHERE r.restaurant_id=ia_vendas_actions.restaurant_id AND r.id=ia_vendas_actions.run_id
    AND (r.result->>'detached_at' IS NOT NULL
      OR (r.kind='analysis' AND (r.status<>'completed' OR r.result->'report'->>'status' IS DISTINCT FROM 'complete')))
)`;

export async function context(restaurant: string, deep = false, includeAnalysis = true, conversation?: string) {
  if (deep) return analysisContext(restaurant);
  const w = window28();
  const [r, items, categories, sales, memory, actions, last, upsellSettings, marketingSettings, marketingAccess, whatsapp] =
    await Promise.all([
      readData(restaurant, "restaurants"),
      readData(restaurant, "items", 0, false, undefined, { limit: 15 }),
      readData(restaurant, "categories", 0, false, undefined, { limit: 30 }),
      metrics(restaurant, w.start, w.end),
      query(
        "SELECT instructions FROM public.ia_vendas_memory WHERE restaurant_id=$1",
        [restaurant],
      ),
      query(
        `SELECT id,conversation_id,title,status,applied_at,undone_at FROM public.ia_vendas_actions
         WHERE restaurant_id=$1 AND ($2::boolean OR EXISTS(SELECT 1 FROM public.ia_vendas_conversations c WHERE c.id=ia_vendas_actions.conversation_id AND c.restaurant_id=$1 AND c.kind='chat'))
           AND ${VISIBLE_PROPOSAL_RUN}
         ORDER BY CASE WHEN conversation_id=$3 AND status='pending' THEN 0 ELSE 1 END, created_at DESC, id DESC LIMIT 25`,
        [restaurant, includeAnalysis, conversation ?? null],
      ),
      query(
        "SELECT result,finished_at FROM public.ia_vendas_runs WHERE restaurant_id=$1 AND $2::boolean AND kind='analysis' AND result->>'detached_at' IS NULL AND status='completed' AND result->'report'->>'status'='complete' ORDER BY finished_at DESC LIMIT 1",
        [restaurant, includeAnalysis],
      ),
      readData(restaurant, "automatic_upsell"),
      readData(restaurant, "whatsapp_bot_settings"),
      hasIMenuPlusAccess(restaurant),
      query("SELECT EXISTS(SELECT 1 FROM public.whatsapp_connections WHERE restaurant_id=$1 AND status='WORKING' AND desired_state='connected') AS connected", [restaurant]),
    ]);
  return {
    restaurant: r.rows[0],
    items,
    categories,
    sales,
    instructions: memory.rows[0]?.instructions || "",
    actions: actions.rows,
    last_analysis: last.rows[0] || null,
    growth_settings: {
      upsell_automatico: { configured: !!upsellSettings.rows.length, enabled: upsellSettings.rows[0]?.enabled === true, plus: marketingAccess },
      marketing: { configured: !!marketingSettings.rows.length, settings: readAutomationSettings(marketingSettings.rows[0]?.automations), plus: marketingAccess, whatsapp_connected: whatsapp.rows[0]?.connected === true },
    },
  };
}
export async function measure(restaurant: string) {
  const actions = (
    await query(
      "SELECT id,title,applied_at FROM public.ia_vendas_actions WHERE restaurant_id=$1 AND NOT EXISTS(SELECT 1 FROM public.ia_vendas_runs r WHERE r.restaurant_id=$1 AND r.id=ia_vendas_actions.run_id AND r.result->>'detached_at' IS NOT NULL) AND status='applied' AND applied_at<now()-interval '1 day' ORDER BY applied_at DESC LIMIT 8",
      [restaurant],
    )
  ).rows;
  const results = [];
  for (const a of actions) {
    const t = Date.parse(a.applied_at),
      duration = Math.min(Date.now() - t, 28 * 86400000);
    const [before, after] = await Promise.all([
      metrics(
        restaurant,
        new Date(t - duration).toISOString(),
        new Date(t).toISOString(),
      ),
      metrics(
        restaurant,
        new Date(t).toISOString(),
        new Date(t + duration).toISOString(),
      ),
    ]);
    delete before.products;
    delete after.products;
    results.push({ id: a.id, title: a.title, before, after });
  }
  return {
    results,
    note: "Comparamos períodos de mesma duração antes e depois. Outras mudanças, visitas e épocas do ano também podem afetar as vendas.",
  };
}

function shortText(value: unknown, max = 180) {
  const text = typeof value === "string" ? value.trim() : "";
  return text.length > max ? text.slice(0, max - 1) + "…" : text || null;
}

export function analysisModelContext(ctx: Data): Data {
  const targets = productReviewTargets(ctx);
  if (targets.length) ctx.product_review = { targets };
  const entities = ctx.entities || {};
  const rows = (entity: string): Data[] => entities[entity]?.rows || [];
  const products: Data[] = ctx.sales?.products || [];
  const sold = new Map(products.map((p) => [p.item_id, p]));
  const items = [...rows("items")].sort(
    (a, b) =>
      Number(sold.get(b.id)?.gross_cents || 0) -
        Number(sold.get(a.id)?.gross_cents || 0) ||
      Number(sold.get(b.id)?.units || 0) - Number(sold.get(a.id)?.units || 0),
  );
  const focusItems = [
    ...items.filter((item) => sold.has(item.id)),
    ...items.filter((item) => !sold.has(item.id)),
  ].slice(0, 30);
  const names = new Map<string, Data[]>();
  for (const item of items) {
    const normalized = String(item.name || "")
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .trim()
      .toLowerCase()
      .replace(/\s+/g, " ");
    if (!normalized) continue;
    names.set(normalized, [...(names.get(normalized) || []), item]);
  }
  const duplicates = [...names.values()]
    .filter((group) => group.length > 1)
    .slice(0, 12)
    .map((group) => group.map((item) => ({ id: item.id, name: item.name })));
  const trimRows = (entity: string, limit: number, map?: (row: Data) => Data) => {
    const source = rows(entity);
    return {
      rows: source.slice(0, limit).map((row) => (map ? map(row) : row)),
      total: source.length,
      truncated: source.length > limit,
    };
  };
  const compactReport = (entry: Data) => ({
    id: entry.id,
    finished_at: entry.finished_at,
    headline: entry.report?.headline,
    summary: entry.report?.summary,
    opportunities: (entry.report?.opportunities || []).slice(0, 5).map((o: Data) => ({
      title: o.title,
      explanation: o.explanation,
      action_ids: o.action_ids,
    })),
  });
  const imageReview = ctx.image_review || {};
  const targetIds = new Set(targets.map(target => target.item_id));
  const focusIds = new Set(focusItems.map(item => item.id));
  const restaurant = { ...ctx.restaurant };
  const fees = restaurant.delivery_neighborhood_fee_json;
  if (Array.isArray(fees) && fees.length > 10) {
    delete restaurant.delivery_neighborhood_fee_json;
    restaurant.delivery_neighborhood_count = fees.length;
  }
  const compact: Data = {
    restaurant,
    growth_settings: ctx.growth_settings,
    coverage: ctx.coverage,
    // Each product's sales appear once, alongside its catalog data when available.
    sales: { ...ctx.sales, products: undefined,
      other_products: products.slice(0, 30).filter(p => !focusIds.has(p.item_id) && !targetIds.has(p.item_id)),
      cart_addon_candidates: cartAddOnCandidates(ctx).slice(0, 10) },
    catalog: {
      product_review: targets,
      entity_counts: Object.fromEntries(
        Object.keys(entities).map((entity) => [entity, rows(entity).length]),
      ),
      categories: trimRows("categories", 30),
      other_items: {
        total: items.length - targetIds.size,
        rows: focusItems.filter(item => !targetIds.has(item.id)).map((item) => ({
          id: item.id,
          category_id: item.category_id,
          name: item.name,
          description: shortText(item.description),
          price_cents: item.price_cents,
          image: !!item.image_path,
          is_available: item.is_available,
          position: item.position,
          sales: sold.get(item.id) || null,
        })),
        truncated: items.length > new Set([...focusIds, ...targetIds]).size,
      },
      missing_images: items
        .filter((item) => !focusIds.has(item.id) && !targetIds.has(item.id) && !item.image_path)
        .slice(0, 20)
        .map((item) => ({ id: item.id, name: item.name, sales: sold.get(item.id) || null })),
      missing_descriptions: items
        .filter((item) => !focusIds.has(item.id) && !targetIds.has(item.id) && !shortText(item.description))
        .slice(0, 20)
        .map((item) => ({ id: item.id, name: item.name, sales: sold.get(item.id) || null })),
      duplicate_names: duplicates,
      selection_rules: trimRows("item_subcategories", 30, (row) => ({
        id: row.id,
        item_id: row.item_id,
        name: row.name,
        position: row.position,
        min_select: row.min_select,
        max_select: row.max_select,
        allow_multiple_units: row.allow_multiple_units,
      })),
      subitems: trimRows("subitems", 30, (row) => ({
        id: row.id,
        item_subcategory_id: row.item_subcategory_id,
        name: row.name,
        price_cents: row.price_cents,
        is_available: row.is_available,
        position: row.position,
      })),
      upsells: trimRows("upsell", 20),
      promotions: trimRows("promotions", 20),
      coupons: trimRows("coupons", 12),
      loyalty_programs: trimRows("loyalty_programs", 8),
      menu: trimRows("menu", 8),
      restaurant_tables: { total: rows("restaurant_tables").length },
      tracking_integrations: trimRows("tracking_integrations", 6),
    },
    instructions: ctx.instructions,
    actions: (ctx.actions || []).slice(0, 15).map((action: Data) => ({
      id: action.id,
      title: action.title,
      reason: shortText(action.reason),
      status: action.status,
      applied_at: action.applied_at,
      undone_at: action.undone_at,
    })),
    prior_analyses: (ctx.prior_analyses || []).slice(0, 1).map(compactReport),
    peers: ctx.peers,
    traffic: ctx.traffic,
    measurement: ctx.measurement,
    image_review: {
      loaded: imageReview.loaded || 0,
      unavailable: imageReview.unavailable || 0,
      missing: imageReview.missing || 0,
      not_reviewed: imageReview.not_reviewed || 0,
      photos: (imageReview.photos || [])
        .filter((photo: Data) => photo.status === "unavailable")
        .slice(0, 8),
    },
  };
  // The snapshot is replayed in every request. Drop optional samples before
  // sacrificing reviewed items, never mutate the underlying sales or catalog.
  const catalog = compact.catalog;
  for (const key of ["subitems", "selection_rules", "other_items", "promotions", "coupons", "categories"]) {
    if (JSON.stringify(compact).length <= LIMITS.analysisSnapshotChars) return compact;
    const sample = catalog[key];
    if (sample.rows.length) catalog[key] = { total: sample.total, rows: [], truncated: true };
  }
  if (JSON.stringify(compact).length > LIMITS.analysisSnapshotChars) {
    // Exceptional settings, histories or recipes can each exceed the prompt
    // budget. Keep all review IDs, flag omissions and require exact reads.
    return {
      truncated: true,
      instructions: shortText(ctx.instructions, 1500),
      restaurant: { name: shortText(restaurant.name), url_slug: restaurant.url_slug },
      coverage: ctx.coverage,
      sales: { ...compact.sales, other_products: undefined },
      growth_settings: {
        upsell_automatico: ctx.growth_settings?.upsell_automatico,
        marketing: { ...ctx.growth_settings?.marketing, settings: undefined },
      },
      catalog: {
        product_review: targets.map(target => ({
          ...target, name: shortText(target.name), category_name: shortText(target.category_name),
          description: shortText(target.description, 600), selections: undefined,
          sales: target.sales && { ...target.sales, name: undefined },
        })),
        entity_counts: catalog.entity_counts,
      },
      image_review: { ...compact.image_review, photos: undefined },
    };
  }
  return compact;
}

/** One consistent, tenant-scoped snapshot; no model-driven pagination or row caps. */
async function analysisContext(restaurant: string): Promise<Data> {
  return withTransaction(async (c) => {
    await c.query("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY");
    const entities: Data = {},
      coverage: Data = {};
    for (const entity of Object.keys(FIELDS)) {
      const data = await readData(restaurant, entity, 0, true, c);
      entities[entity] = data;
      coverage[entity] = {
        loaded: data.rows.length,
        total: data.rows.length,
        complete: true,
      };
    }
    const w = window28();
    const sales = await metrics(restaurant, w.start, w.end, c, true);
    const memory = await c.query(
      "SELECT instructions FROM public.ia_vendas_memory WHERE restaurant_id=$1",
      [restaurant],
    );
    const actions = await c.query(
      "SELECT id,title,reason,status,operations,applied_at,undone_at FROM public.ia_vendas_actions WHERE restaurant_id=$1 AND NOT EXISTS(SELECT 1 FROM public.ia_vendas_runs r WHERE r.restaurant_id=$1 AND r.id=ia_vendas_actions.run_id AND r.result->>'detached_at' IS NOT NULL) AND NOT EXISTS(SELECT 1 FROM public.ia_vendas_runs r WHERE r.restaurant_id=$1 AND r.id=ia_vendas_actions.run_id AND r.kind='analysis' AND (r.status<>'completed' OR r.result->'report'->>'status' IS DISTINCT FROM 'complete')) ORDER BY created_at DESC",
      [restaurant],
    );
    const prior = await c.query(
      "SELECT id,result->'report' report,finished_at FROM public.ia_vendas_runs WHERE restaurant_id=$1 AND kind='analysis' AND status='completed' AND result->>'detached_at' IS NULL AND result->'report'->>'status'='complete' ORDER BY created_at DESC LIMIT 3",
      [restaurant],
    );
    const marketingAccess = await hasIMenuPlusAccess(restaurant, c);
    const whatsapp = await c.query("SELECT EXISTS(SELECT 1 FROM public.whatsapp_connections WHERE restaurant_id=$1 AND status='WORKING' AND desired_state='connected') AS connected", [restaurant]);
    const marketing = await marketingCohorts(restaurant, c);
    const upsell = entities.automatic_upsell.rows[0];
    const bot = entities.whatsapp_bot_settings.rows[0];
    return {
      restaurant: entities.restaurants.rows[0],
      growth_settings: {
        upsell_automatico: { configured: !!upsell, enabled: upsell?.enabled === true, plus: marketingAccess },
        marketing: { configured: !!bot, settings: readAutomationSettings(bot?.automations), plus: marketingAccess, whatsapp_connected: whatsapp.rows[0]?.connected === true },
      },
      items: entities.items,
      categories: entities.categories,
      entities,
      coverage,
      sales: { ...sales, marketing },
      instructions: memory.rows[0]?.instructions || "",
      actions: actions.rows,
      prior_analyses: prior.rows,
      last_analysis: null,
    };
  });
}
