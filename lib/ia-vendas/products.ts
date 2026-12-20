import { CART_ADDON_ADOPTION, LIMITS } from "./config";
import { SalesError, type Data } from "./types";

export const PRODUCT_DIMENSIONS = [
  "name", "description", "image", "position", "pricing",
] as const;

export function isSellableItem(item: Data) {
  return item.is_available !== false && item.category_is_paused !== true &&
    (!item.stock_enabled || Number(item.stock_quantity) > 0);
}

// Keep order classification and suggestion selection on the same vocabulary.
export const BEVERAGE_PATTERN = "bebida|refrigerante|suco|cerveja|água|agua|coca|guaran[aá]|drink|chopp|chope|caipirinha|coquetel|heineken|brahma|energ[eé]tico";
export const SIDE_PATTERN = "fritas|batata|por[cç][aã]o|por[cç][oõ]es|petisco|acompanhamento|entrada";
export const COMBO_PATTERN = "combo|combinado|kit |barca|promo.*chopp";

export function cartAddOnCandidates(ctx: Data): Data[] {
  const sales = ctx.sales || {};
  const items: Data[] = ctx.entities?.items?.rows || ctx.items?.rows || [];
  const categories = new Map<string, string>((ctx.entities?.categories?.rows || ctx.categories?.rows || [])
    .map((category: Data) => [category.id, category.name]));
  const sold = new Map<string, Data>((sales.products || []).map((product: Data) => [product.item_id, product]));
  const existing = new Set((ctx.entities?.upsell?.rows || []).map((row: Data) => row.item_id));
  const candidates: Data[] = [];
  for (const item of items) {
    if (!isSellableItem(item) || existing.has(item.id)) continue;
    const categoryAndName = `${categories.get(item.category_id) || ""} ${item.name}`;
    const beverage = new RegExp(BEVERAGE_PATTERN, "i").test(categoryAndName);
    const side = new RegExp(SIDE_PATTERN, "i").test(categoryAndName);
    if (beverage === side || new RegExp(COMBO_PATTERN, "i").test(categoryAndName)) continue;
    const observedOrders = Number(sold.get(item.id)?.orders);
    const price = Number(item.price_cents);
    const cohort = beverage ? "beverage" : "side";
    const eligibleOrders = Number(sales.cart_cohorts?.[cohort] ??
      (beverage ? Number(sales.orders) - Number(sales.beverage_orders) : NaN));
    if (!Number.isInteger(observedOrders) || observedOrders <= 0 ||
        !Number.isInteger(eligibleOrders) || eligibleOrders <= 0 ||
        eligibleOrders + observedOrders > sales.orders ||
        !Number.isFinite(price) || price <= 0 || !Number.isFinite(sales.ticket_cents) || price > sales.ticket_cents) continue;
    candidates.push({
      item_id: item.id, name: item.name, cohort, observed_orders: observedOrders,
      eligible_orders: eligibleOrders, extra_cents: price,
      potential_min_cents: Math.round(eligibleOrders * price * CART_ADDON_ADOPTION.low),
      potential_max_cents: Math.round(eligibleOrders * price * CART_ADDON_ADOPTION.high),
    });
  }
  return candidates.sort((a, b) => b.eligible_orders * b.extra_cents - a.eligible_orders * a.extra_cents ||
    b.observed_orders - a.observed_orders);
}

// The same frozen targets feed the prompt, report coverage and Batch checkpoints.
export function productReviewTargets(ctx: Data): Data[] {
  const items: Data[] = ctx.entities?.items?.rows || ctx.items?.rows || [];
  const categories: Data[] = ctx.entities?.categories?.rows || ctx.categories?.rows || [];
  const sales = new Map<string, Data>(
    (ctx.sales?.products || []).map((p: Data) => [p.item_id, p]),
  );
  const photos = new Map<string, Data>(
    (ctx.image_review?.photos || []).map((p: Data) => [p.item_id, p]),
  );
  const categoryById = new Map(categories.map((c) => [c.id, c]));
  const available = items.filter((i) => isSellableItem(i) && String(i.name || "").trim());
  const sorted = [...available].sort((a, b) =>
    Number(sales.get(b.id)?.gross_cents || 0) - Number(sales.get(a.id)?.gross_cents || 0) ||
    Number(sales.get(b.id)?.units || 0) - Number(sales.get(a.id)?.units || 0) ||
    Number(categoryById.get(a.category_id)?.position || 0) - Number(categoryById.get(b.category_id)?.position || 0) ||
    Number(a.position || 0) - Number(b.position || 0) || String(a.id).localeCompare(String(b.id)),
  );
  return sorted.slice(0, LIMITS.analysisProductReviews).map((item, index) => {
    const sold = sales.get(item.id), category = categoryById.get(item.category_id);
    const peers = available.filter((i) => i.category_id === item.category_id).sort((a, b) =>
      Number(a.position || 0) - Number(b.position || 0) || String(a.id).localeCompare(String(b.id)),
    );
    const price = Number(item.price_cents);
    const candidate = Number.isSafeInteger(price) && price >= 100 && price % 100 === 0 ? price - 1 : null;
    return {
      item_id: item.id,
      rank: index + 1,
      name: item.name,
      // Keep the complete recipe for these few products, not the truncated catalogue text.
      description: item.description || null,
      price_cents: item.price_cents,
      category_id: item.category_id,
      category_name: category?.name || null,
      category_position: category?.position ?? null,
      position: item.position,
      visible_position: peers.findIndex((i) => i.id === item.id) + 1,
      sales: sold || null,
      image_status: photos.get(item.id)?.status || (item.image_path ? "not_reviewed" : "missing"),
      selections: (ctx.entities?.item_subcategories?.rows || [])
        .filter((g: Data) => g.item_id === item.id)
        .map((g: Data) => ({ id: g.id, name: g.name, min_select: g.min_select, max_select: g.max_select })),
      pricing_99: {
        already_99: Number.isSafeInteger(price) && price % 100 === 99,
        candidate_cents: candidate,
        // A one-cent reduction at the observed volume; this is not a sales-lift forecast.
        baseline_delta_cents: candidate === null ? null : -Number(sold?.units || 0),
      },
    };
  });
}

export function presentationItemIds(ctx: Data, actions: Data[], positionOnly = false): Set<string> {
  const affected = new Set<string>();
  const items: Data[] = ctx.entities?.items?.rows || [];
  for (const action of actions) {
    for (const op of action.operations || []) {
      if (op.kind !== "update") continue;
      const movedUp = Number.isFinite(op.before?.position) && Number.isFinite(op.values?.position) &&
        op.values.position < op.before.position;
      const changed = (field: string) => Object.hasOwn(op.values || {}, field) && op.values[field] !== op.before?.[field];
      if (op.entity === "items" && (movedUp || (!positionOnly && ["name", "description", "image_path"].some(changed)))) affected.add(op.id);
      if (op.entity === "categories" && (movedUp || (!positionOnly && changed("name"))))
        items.filter((i) => i.category_id === op.id).forEach((i) => affected.add(i.id));
    }
    for (const job of positionOnly ? [] : action.image_jobs || [])
      if (job.target === "item" && ctx.image_review?.photos?.some((p: Data) =>
        p.item_id === job.item_id && p.status === "loaded",
      )) affected.add(job.item_id);
  }
  return affected;
}

export function comboVisibilityItemIds(ctx: Data, actions: Data[]): Set<string> {
  const moved = presentationItemIds(ctx, actions, true);
  const categories = new Map((ctx.entities?.categories?.rows || []).map((category: Data) => [category.id, category.name]));
  const pattern = new RegExp(COMBO_PATTERN, "i");
  return new Set<string>((ctx.entities?.items?.rows || []).filter((item: Data) =>
    moved.has(item.id) && pattern.test(`${categories.get(item.category_id) || ""} ${item.name}`),
  ).map((item: Data) => item.id));
}

export function validateProductEstimate(ctx: Data, input: Data, actions: Data[]) {
  const affected = presentationItemIds(ctx, actions);
  const visibleCombos = comboVisibilityItemIds(ctx, actions);
  for (const opportunity of input.opportunities || []) {
    if (!["menu_clarity", "proven_combo_visibility"].includes(opportunity.kind)) continue;
    if (!Array.isArray(opportunity.item_ids) || !opportunity.item_ids.length)
      throw new SalesError("Informe quais produtos entram na melhoria de apresentação ou dos combos.");
    if (opportunity.item_ids.some((id: string) => !affected.has(id)))
      throw new SalesError("Estime somente produtos com propostas de nome, descrição, foto ou posição. Preços ,99 não têm ganho separado.");
    if (opportunity.kind === "proven_combo_visibility" && opportunity.item_ids.some((id: string) => !visibleCombos.has(id)))
      throw new SalesError("Use a projeção de combos somente para combos com proposta de ganhar visibilidade pela posição.");
  }
}
