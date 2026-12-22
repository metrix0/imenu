import OpenAI from "openai";
import { query } from "@/lib/database/sql";
import { metrics, window28 } from "./data";
import { AI_REVENUE_EFFECTS, ANALYSIS_PROJECTION_MIN_ORDERS, SalesError, type Data } from "./types";
import { cartAddOnCandidates, comboVisibilityItemIds, isSellableItem, presentationItemIds } from "./products";
import { CART_ADDON_ADOPTION } from "./config";
export function cosine(a: number[], b: number[]) {
  const aa = Math.sqrt(a.reduce((s, x) => s + x * x, 0)),
    bb = Math.sqrt(b.reduce((s, x) => s + x * x, 0));
  return aa && bb
    ? a.reduce((s, x, i) => s + x * (b[i] || 0), 0) / (aa * bb)
    : 0;
}
export function median(values: number[]) {
  const sorted = [...values].sort((a, b) => a - b);
  const i = Math.floor(sorted.length / 2);
  return sorted.length
    ? sorted.length % 2
      ? sorted[i]
      : (sorted[i - 1] + sorted[i]) / 2
    : 0;
}
export async function benchmark(restaurant: string, ai: OpenAI) {
  const w = window28();
  const rows = (
    await query(
      `WITH volumes AS (SELECT restaurant_id,count(*)::int orders,avg((table_id IS NOT NULL)::int)::float table_mix,avg((lower(coalesce(is_delivery,'')) IN ('entrega','delivery','true'))::int)::float delivery_mix FROM public.orders WHERE status='done' AND created_at>=$2 AND created_at<$3 GROUP BY restaurant_id), menus AS (SELECT i.restaurant_id,left(string_agg(coalesce(c.name,'')||' '||i.name,' ' ORDER BY i.id),8000) menu FROM public.items i LEFT JOIN public.categories c ON c.id=i.category_id GROUP BY i.restaurant_id) SELECT r.id,r.name,r.url_slug,lower(coalesce(r.address->>'city',r.address->>'cidade','')) city,lower(coalesce(r.address->>'state',r.address->>'estado','')) state,v.*,m.menu,md5(m.menu) signature,e.signature cached_signature,e.vector FROM public.restaurants r JOIN volumes v ON v.restaurant_id=r.id JOIN menus m ON m.restaurant_id=r.id LEFT JOIN public.ia_vendas_embeddings e ON e.restaurant_id=r.id WHERE v.orders>=20 ORDER BY (r.id=$1) DESC,v.orders DESC LIMIT 100`,
      [restaurant, w.start, w.end],
    )
  ).rows;
  const own = rows.find((r) => r.id === restaurant);
  if (!own)
    return {
      available: false,
      reason:
        "Volume insuficiente para comparação: mínimo de 20 pedidos concluídos.",
    };
  // Volume and service mix are required regardless of semantic similarity.
  // Restaurants that cannot pass those checks do not need an embedding.
  const eligible = rows.filter(r => r.id === restaurant ||
    (Math.min(own.orders, r.orders) / Math.max(own.orders, r.orders) >= 0.2 &&
      1 - (Math.abs(own.table_mix - r.table_mix) + Math.abs(own.delivery_mix - r.delivery_mix)) / 2 >= 0.65));
  if (eligible.length < 6)
    return {
      available: false,
      reason: "Não encontramos pelo menos cinco restaurantes parecidos o suficiente para uma comparação útil.",
    };
  const missing = eligible.filter(
    (r) => r.signature !== r.cached_signature || !r.vector,
  );
  if (missing.length) {
    const response = await ai.embeddings.create({
      model: "text-embedding-3-small",
      dimensions: 256,
      input: missing.map((r) => r.menu),
    });
    for (let i = 0; i < missing.length; i++) {
      missing[i].vector = response.data[i].embedding;
      await query(
        "INSERT INTO public.ia_vendas_embeddings (restaurant_id,signature,vector) VALUES ($1,$2,$3::jsonb) ON CONFLICT(restaurant_id) DO UPDATE SET signature=excluded.signature,vector=excluded.vector,updated_at=now()",
        [
          missing[i].id,
          missing[i].signature,
          JSON.stringify(missing[i].vector),
        ],
      );
    }
  }
  const peers = eligible
    .filter((r) => r.id !== restaurant)
    .map((r) => {
      const semantic = cosine(own.vector, r.vector),
        volume =
          Math.min(own.orders, r.orders) / Math.max(own.orders, r.orders),
        mix =
          1 -
          (Math.abs(own.table_mix - r.table_mix) +
            Math.abs(own.delivery_mix - r.delivery_mix)) /
            2,
        region =
          own.city && own.city === r.city
            ? 1
            : own.state && own.state === r.state
              ? 0.5
              : 0;
      return {
        ...r,
        semantic,
        volume,
        mix,
        score: 0.6 * semantic + 0.2 * volume + 0.15 * mix + 0.05 * region,
      };
    })
    .filter((r) => r.semantic >= 0.65 && r.volume >= 0.2 && r.mix >= 0.65)
    .sort((a, b) => b.score - a.score)
    .slice(0, 12);
  if (peers.length < 5)
    return {
      available: false,
      reason:
        "Não encontramos pelo menos cinco restaurantes parecidos o suficiente para uma comparação útil.",
    };
  const data: Data[] = [];
  for (const peer of peers) data.push(await metrics(peer.id, w.start, w.end));
  return {
    available: true,
    count: peers.length,
    method:
      "Comparação com restaurantes do iMenu que vendem produtos parecidos e têm volume e tipo de atendimento semelhantes ao seu. Quando possível, consideramos também a região. Os números mostram o valor típico desse grupo.",
    medians: Object.fromEntries(
      [
        "beverage_rate",
        "combo_rate",
        "units_per_order",
        "retention",
        "ticket_cents",
      ].map((k) => [k, median(data.map((r) => r[k]))]),
    ),
    public_menus: peers
      .filter((p) => p.url_slug)
      .slice(0, 3)
      .map((p) => ({
        name: p.name,
        url: `https://imenuapp.com.br/${encodeURIComponent(p.url_slug)}`,
      })),
  };
}
export function potential(sales: Data, input: Data, items?: Data[]) {
  const days = input.days === undefined ? 28 : Number(input.days);
  if (sales.orders < ANALYSIS_PROJECTION_MIN_ORDERS)
    return {
      available: false,
      reason:
        "Ainda não há pedidos suficientes para uma estimativa responsável.",
    };
  if (!Number.isInteger(days) || ![7, 28].includes(days))
    throw new SalesError("Use uma projeção de 7 ou 28 dias.");
  if (!Array.isArray(input.opportunities)) {
    const affected = Number(input.eligible_orders),
      adoption = Number(input.adoption_rate),
      lift = Number(input.extra_cents);
    if (
      ![affected, adoption, lift].every(Number.isFinite) ||
      affected < 0 ||
      affected > sales.orders ||
      adoption < 0 ||
      adoption > 0.25 ||
      lift < 0 ||
      lift > sales.ticket_cents
    )
      throw new SalesError(
        "Use hipóteses conservadoras: pedidos elegíveis observados, adesão até 25% e acréscimo até o ticket atual.",
      );
    const baselineCents = (sales.revenue_cents * days) / sales.days,
      cents = Math.round((affected * adoption * lift * days) / sales.days);
    return {
      available: true,
      floor_applied: false,
      cents,
      days,
      percent: baselineCents > 0 ? cents / baselineCents : 0,
      formula: `Consideramos ${affected} pedidos em que a mudança pode ajudar, ${adoption.toLocaleString("pt-BR", { style: "percent", maximumFractionDigits: 1 })} deles aderindo e ${(lift / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" })} extras por adesão, projetados para ${days} dias.`,
      assumptions: String(input.assumptions || "").slice(0, 2000),
      note: "Base do cálculo: pedidos concluídos e valores dos adicionais em pedidos elegíveis; pagamentos pendentes e cancelados ficam fora.",
    };
  }
  if (!input.opportunities.length || input.opportunities.length > 8)
    throw new SalesError("Inclua de uma a oito oportunidades na estimativa.");

  const profiles: Record<
      string,
      { low: number; high: number; basis: "orders" | "revenue" | "marketing" }
    > = {
      cart_addon: { ...CART_ADDON_ADOPTION, basis: "orders" },
      menu_clarity: { low: 0.02, high: 0.05, basis: "revenue" },
      proven_combo_visibility: {
        low: 0.03,
        high: 0.08,
        basis: "revenue",
      },
      marketing_cart: { low: 0.05, high: 0.1, basis: "marketing" },
      marketing_reactivation: { low: 0.02, high: 0.05, basis: "marketing" },
      marketing_habit: { low: 0.02, high: 0.05, basis: "marketing" },
      marketing_loyalty: { low: 0.02, high: 0.05, basis: "marketing" },
    },
    scale = days / Number(sales.days || 0),
    baselineCents = Number(sales.revenue_cents) * scale;

  if (!Number.isFinite(scale) || scale <= 0 || !Number.isFinite(baselineCents))
    throw new SalesError("Os dados do período não permitem estimar o potencial.");

  const groups = new Map<string, { min: number; max: number }>(),
    breakdown: Data[] = [];

  const observed = new Map<string, Data>((sales.products || []).map((p: Data) => [p.item_id, p]));
  const menu = items ? new Map(items.map((item) => [item.id, item])) : null;
  const owner = new Map<string, { index: number; high: number }>();
  const productSets = input.opportunities.map((opportunity: Data, index: number) => {
    if (opportunity.item_ids === undefined) return null;
    if (!profiles[opportunity.kind] || profiles[opportunity.kind].basis !== "revenue" ||
        !Array.isArray(opportunity.item_ids) || !opportunity.item_ids.length || opportunity.item_ids.length > 100)
      throw new SalesError("Informe os produtos observados para melhorias de apresentação ou combos.");
    const ids = [...new Set<string>(opportunity.item_ids)];
    for (const id of ids) {
      const product = observed.get(id), item = menu?.get(id);
      if (typeof id !== "string" || !product || !Number.isFinite(Number(product.gross_cents)) ||
          Number(product.gross_cents) < 0 || (menu && (!item || !isSellableItem(item))))
        throw new SalesError("Use somente produtos disponíveis com vendas observadas no período.");
      // A product gets one presentation lift, even across different labels/groups.
      // Combo visibility retains its existing profile instead of adding another clarity lift.
      const current = owner.get(id), high = profiles[opportunity.kind].high;
      if (!current || high > current.high) owner.set(id, { index, high });
    }
    return ids;
  });

  for (const [index, raw] of input.opportunities.entries()) {
    const opportunity = raw as Data,
      label = String(opportunity.label || `Oportunidade ${index + 1}`).slice(
        0,
        120,
      ),
      kind = String(opportunity.kind || ""),
      profile = profiles[kind],
      overlapGroup = String(
        opportunity.overlap_group || `opportunity-${index}`,
      ).slice(0, 80);

    if (!profile)
      throw new SalesError("Tipo de oportunidade inválido para estimativa.");

    let min = 0,
      max = 0,
      basis = "";

    if (profile.basis === "marketing") {
      const segment = kind.slice("marketing_".length);
      const loyalty = segment === "loyalty";
      const eligibleCustomers = Number(sales.marketing?.[loyalty ? (days === 7 ? "loyalty_paid_7d" : "loyalty_paid") : segment]);
      const ticket = Number(sales.ticket_cents);
      if (!Number.isInteger(eligibleCustomers) || eligibleCustomers < 0 ||
          !Number.isFinite(ticket) || ticket <= 0)
        throw new SalesError("Não há dados suficientes de clientes de Marketing para esta projeção.");
      // Loyalty uses the actual upcoming deadline cohort for each horizon.
      // Customers who can already redeem a free prize are excluded from paid revenue.
      min = eligibleCustomers * profile.low * ticket * (loyalty ? 1 : scale);
      max = eligibleCustomers * profile.high * ticket * (loyalty ? 1 : scale);
      basis = `${eligibleCustomers} ${loyalty ? "clientes com selos a vencer que ainda precisam comprar" : "clientes com potencial para esta automação"}, com hipótese de ${(profile.low * 100).toFixed(0)}%–${(profile.high * 100).toFixed(0)}% de retorno em compras e ticket médio de ${(ticket / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" })}.`;
    } else if (profile.basis === "orders") {
      const eligibleOrders = Number(opportunity.eligible_orders),
        extraCents = Number(opportunity.extra_cents);
      if (
        ![eligibleOrders, extraCents].every(Number.isFinite) ||
        eligibleOrders < 0 ||
        eligibleOrders > sales.orders ||
        extraCents < 0 ||
        extraCents > sales.ticket_cents
      )
        throw new SalesError(
          "Use somente pedidos elegíveis e valores observados no restaurante.",
        );
      min = eligibleOrders * profile.low * extraCents * scale;
      max = eligibleOrders * profile.high * extraCents * scale;
      basis = `${eligibleOrders} pedidos em que a mudança pode ajudar, com ${(profile.low * 100).toFixed(0)}%–${(profile.high * 100).toFixed(0)}% deles acrescentando ${(extraCents / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" })} por pedido.`;
    } else {
      const ids = productSets[index];
      const counted = ids?.filter((id: string) => owner.get(id)?.index === index);
      const eligibleRevenue = counted
        ? counted.reduce((sum: number, id: string) => sum + Number(observed.get(id)!.gross_cents), 0)
        : Number(opportunity.eligible_revenue_cents);
      if (
        !Number.isFinite(eligibleRevenue) ||
        eligibleRevenue < 0 ||
        eligibleRevenue > sales.revenue_cents
      )
        throw new SalesError(
          "Use somente a receita observada dos produtos afetados.",
        );
      min = eligibleRevenue * profile.low * scale;
      max = eligibleRevenue * profile.high * scale;
      basis = `${(eligibleRevenue / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" })} em vendas dos produtos envolvidos, supondo ${(profile.low * 100).toFixed(0)}%–${(profile.high * 100).toFixed(0)}% de melhora.`;
      if (ids?.length && !counted?.length)
        basis = "Os produtos desta mudança já foram considerados em outra melhoria; seu ganho não foi somado novamente.";
    }

    breakdown.push({
      label,
      kind,
      overlap_group: overlapGroup,
      min_cents: Math.round(min),
      max_cents: Math.round(max),
      basis,
    });

    const current = groups.get(overlapGroup);
    groups.set(
      overlapGroup,
      current
        ? { min: Math.max(current.min, min), max: Math.max(current.max, max) }
        : { min, max },
    );
  }

  const rawMin = [...groups.values()].reduce((sum, group) => sum + group.min, 0),
    rawMax = [...groups.values()].reduce((sum, group) => sum + group.max, 0),
    minCents = Math.round(rawMin),
    maxCents = Math.max(Math.round(rawMax), minCents),
    minPercent = baselineCents > 0 ? minCents / baselineCents : 0,
    maxPercent = baselineCents > 0 ? maxCents / baselineCents : 0;

  return {
    available: true,
    floor_applied: false,
    min_cents: minCents,
    max_cents: maxCents,
    min_percent: minPercent,
    max_percent: maxPercent,
    cents: minCents,
    percent: minPercent,
    days,
    breakdown,
    formula:
      "A faixa combina cenários conservador e de maior adesão para cada mudança. O mesmo grupo de pedidos não é somado duas vezes.",
    assumptions: String(input.assumptions || "").slice(0, 2000),
    note: "Base do cálculo: pedidos concluídos e vendas observadas dos produtos envolvidos; oportunidades sem dados suficientes não são somadas.",
  };
}

// A completed recommendation can support a hypothetical scenario even when
// the model omitted its executable proposal. Recheck its exact tool arguments
// against catalog and sales evidence from the final report.
export function estimateAnalysisFromRecommendations(ctx: Data, report: Data, request: Data, days = 28): Data | null {
  if (!Array.isArray(request.opportunities) || !request.opportunities.length) return null;
  const evidenceIds = new Set<string>((report.opportunities || []).flatMap((entry: Data) =>
    (entry.evidence || []).flatMap((evidence: Data) => evidence.entity_ids || [])));
  const reviews = new Map<string, Data>((report.product_reviews || []).map((review: Data) => [review.item_id, review]));
  const candidates = cartAddOnCandidates(ctx);
  const cart = request.opportunities.flatMap((opportunity: Data) => {
    if (opportunity.kind !== "cart_addon" || !evidenceIds.has(opportunity.item_id)) return [];
    const candidate = candidates.find(item => item.item_id === opportunity.item_id);
    return candidate ? [{
      label: `${candidate.name} no carrinho`, kind: "cart_addon", overlap_group: "cart",
      item_id: candidate.item_id, eligible_orders: candidate.eligible_orders, extra_cents: candidate.extra_cents,
    }] : [];
  });
  const cartIds = new Set(cart.map((opportunity: Data) => opportunity.item_id));
  const presentation = request.opportunities.flatMap((opportunity: Data) => {
    if (!["menu_clarity", "proven_combo_visibility"].includes(opportunity.kind) || !Array.isArray(opportunity.item_ids)) return [];
    const itemIds = opportunity.item_ids.filter((id: string) => {
      if (cartIds.has(id) || !evidenceIds.has(id)) return false;
      const review = reviews.get(id);
      // A reviewed product must actually have a presentation improvement.
      return !review || ["name", "description", "position"].some(field => review[field]?.status === "improve") ||
        (review.image_status === "loaded" && review.image?.status === "improve");
    });
    return itemIds.length ? [{ ...opportunity, item_ids: itemIds, overlap_group: opportunity.overlap_group === "cart" ? "presentation" : opportunity.overlap_group }] : [];
  });
  const opportunities = [...cart, ...presentation];
  if (!opportunities.length || opportunities.length > 8) return null;
  const items: Data[] = ctx.entities?.items?.rows || ctx.items?.rows || [];
  const assumptions = [
    cart.length ? "Adesão de 10%–20% dos pedidos elegíveis já observados ao novo adicional." : "",
    presentation.some((opportunity: Data) => opportunity.kind === "menu_clarity")
      ? "Melhora hipotética de 2%–5% nas vendas dos produtos com melhorias de apresentação." : "",
    presentation.some((opportunity: Data) => opportunity.kind === "proven_combo_visibility")
      ? "Melhora hipotética de 3%–8% nas vendas dos combos com mais visibilidade." : "",
    "Os ganhos dependem das mudanças indicadas e usam pedidos e vendas reais.",
  ].filter(Boolean).join(" ");
  try {
    const estimate = potential(ctx.sales, {
      days, opportunities,
      assumptions,
    }, items);
    return estimate.available && Number(estimate.max_cents) > 0 ? estimate : null;
  } catch (error) {
    if (!(error instanceof SalesError)) throw error;
    return null;
  }
}

const MARKETING_LABELS = {
  cart: "Recuperação de carrinhos", reactivation: "Reativação de clientes",
  habit: "Hábitos de compra", loyalty: "Lembretes de fidelidade",
};

export function proposedMarketingOpportunities(ctx: Data, actions: Data[], days: number): Data[] {
  const marketing = ctx.growth_settings?.marketing, sales = ctx.sales || {};
  if (marketing?.plus !== true || marketing.whatsapp_connected !== true ||
      !Number.isFinite(sales.ticket_cents) || sales.ticket_cents <= 0) return [];
  const operations = actions.flatMap(action => action.operations || []);
  return (Object.keys(MARKETING_LABELS) as (keyof typeof MARKETING_LABELS)[]).flatMap(kind => {
    const cohort = kind === "loyalty" ? (days === 7 ? "loyalty_paid_7d" : "loyalty_paid") : kind;
    if (marketing.settings?.[kind]?.enabled === true ||
        !Number.isInteger(sales.marketing?.[cohort]) || sales.marketing[cohort] <= 0 ||
        !operations.some(op => op.entity === "whatsapp_bot_settings" &&
          ["create", "update"].includes(op.kind) && op.values?.automations?.[kind]?.enabled === true)) return [];
    return [{ label: MARKETING_LABELS[kind], kind: `marketing_${kind}`, overlap_group: "marketing" }];
  });
}

/** Estimate the opportunity blocked by Marketing prerequisites without creating an executable proposal. */
export function conditionalMarketingEstimate(ctx: Data, base: Data, days: number) {
  const marketing = ctx.growth_settings?.marketing, sales = ctx.sales || {};
  if (typeof marketing?.plus !== "boolean" || typeof marketing.whatsapp_connected !== "boolean" ||
      (marketing.plus && marketing.whatsapp_connected) ||
      !Number.isFinite(sales.orders) || sales.orders < ANALYSIS_PROJECTION_MIN_ORDERS ||
      !Number.isFinite(sales.revenue_cents) || sales.revenue_cents <= 0 ||
      !Number.isFinite(sales.days) || sales.days <= 0 ||
      !Number.isFinite(sales.ticket_cents) || sales.ticket_cents <= 0 ||
      base.breakdown?.some((entry: Data) => entry.kind?.startsWith("marketing_"))) return null;

  const audienceLabels = {
    cart: "clientes com carrinho abandonado", reactivation: "clientes inativos",
    habit: "clientes com hábitos de compra identificados", loyalty: "clientes com selos a vencer que ainda precisam comprar",
  };
  const audiences = (Object.keys(MARKETING_LABELS) as (keyof typeof MARKETING_LABELS)[]).flatMap(kind => {
    const cohort = kind === "loyalty" ? (days === 7 ? "loyalty_paid_7d" : "loyalty_paid") : kind;
    const count = sales.marketing?.[cohort];
    return Number.isInteger(count) && count > 0 ? [{ kind, count }] : [];
  });
  if (!audiences.length) return null;

  const requirements = [
    !marketing.whatsapp_connected ? "conectar o WhatsApp" : "",
    !marketing.plus ? "ativar o iMenu Plus" : "",
  ].filter(Boolean).join(" e ");
  const conditional: Data = potential(sales, {
    days,
    opportunities: audiences.map(({ kind }) => ({
      label: MARKETING_LABELS[kind], kind: `marketing_${kind}`, overlap_group: "marketing",
    })),
    assumptions: `O ganho com Marketing depende de ${requirements}, habilitar ou retomar as automações e respeitar os descadastros. Como os públicos podem se sobrepor, considera-se apenas o maior ganho desse grupo.`,
  });
  if (!conditional.available || conditional.max_cents <= 0) return null;

  const baseMin = base.available ? Number(base.min_cents ?? base.cents) : 0,
    baseMax = base.available ? Number(base.max_cents ?? base.cents) : 0;
  if (![baseMin, baseMax].every(Number.isFinite) || baseMin < 0 || baseMax < baseMin) return null;
  const minCents = baseMin + conditional.min_cents, maxCents = baseMax + conditional.max_cents;
  const baseline = sales.revenue_cents * days / sales.days;
  const strongest = conditional.breakdown.reduce((best: Data, entry: Data) => entry.max_cents > best.max_cents ? entry : best);
  const audience = audiences.find(({ kind }) => strongest.kind === `marketing_${kind}`)!;
  const audienceDescription = audience.count === 1 ? "um cliente elegível" : `${audience.count} ${audienceLabels[audience.kind]}`;
  const impact = conditional.min_cents >= baseMin ? "high" : "medium";
  const title = !marketing.whatsapp_connected
    ? `Conecte o WhatsApp${!marketing.plus ? " e ative o iMenu Plus" : ""}`
    : "Ative o iMenu Plus para usar o Marketing WhatsApp";

  return {
    projection: {
      ...(base.available ? base : conditional),
      available: true, days, cents: minCents, min_cents: minCents, max_cents: maxCents,
      percent: minCents / baseline, min_percent: minCents / baseline, max_percent: maxCents / baseline,
      breakdown: [...(base.available ? base.breakdown || [] : []), ...conditional.breakdown],
      assumptions: [base.available ? base.assumptions || base.formula : "", conditional.assumptions].filter(Boolean).join(" "),
      conditional_marketing: { min_cents: conditional.min_cents, max_cents: conditional.max_cents, requirements },
    },
    opportunity: {
      title, impact, confidence: "medium", effort: "medium", risk: "low", action_ids: [],
      explanation: `Há ${audienceDescription} com potencial de retorno pelo Marketing. Após ${requirements}, habilite ou retome as automações para alcançar esse público.`,
      evidence: [{ source: "marketing", detail: audiences.map(({ kind, count }) => `${count} ${count === 1 ? "cliente elegível" : "clientes elegíveis"} para ${MARKETING_LABELS[kind].toLowerCase()}`).join(". ") + ".", entity_ids: [] }],
    },
  };
}

/** Complete a skipped estimate from measurable changes in the frozen snapshot. */
export function estimateAnalysisFromProposals(ctx: Data, actions: Data[], days = 28, reviews?: Data[]): Data {
  const sales = ctx.sales || {};
  if (Number.isFinite(sales.orders) && sales.orders < ANALYSIS_PROJECTION_MIN_ORDERS)
    return potential(sales, { days });
  if (!Number.isFinite(sales.orders) || !Number.isFinite(sales.revenue_cents) ||
      sales.revenue_cents <= 0 || !Number.isFinite(sales.days) || sales.days <= 0)
    return { available: false, reason: "Os dados de vendas não permitem estimar o potencial." };

  const items: Data[] = ctx.entities?.items?.rows || ctx.items?.rows || [];
  const menu = new Map(items.filter(isSellableItem).map(item => [item.id, item]));
  const sold = new Map<string, Data>((sales.products || []).map((product: Data) => [product.item_id, product]));
  const operations = actions.flatMap(action => action.operations || []);
  const opportunities: Data[] = [];
  const assumptions: string[] = [];

  // At most one cart adoption per observed order. Use the proposed candidate
  // with the greatest eligible additional revenue.
  const proposedAddons = new Set(operations.filter(op => op.entity === "upsell" &&
    ["create", "update"].includes(op.kind)).map(op => op.values?.item_id));
  const addon = cartAddOnCandidates(ctx).find(item => proposedAddons.has(item.item_id));
  if (addon) {
    opportunities.push({
      label: `${addon.name} no carrinho`, kind: "cart_addon", overlap_group: "cart",
      eligible_orders: addon.eligible_orders, extra_cents: addon.extra_cents,
    });
    assumptions.push("Adesão de 10%–20% dos pedidos elegíveis à nova sugestão no carrinho.");
  }

  // Deduplicate the products improved directly or through a category.
  const observedProducts = (ids: Set<string>) => [...ids]
    .filter(id => {
      const cents = Number(sold.get(id)?.gross_cents);
      return id !== addon?.item_id && menu.has(id) && Number.isFinite(cents) && cents > 0 && cents <= sales.revenue_cents;
    })
    .sort((a, b) => Number(sold.get(b)?.gross_cents) - Number(sold.get(a)?.gross_cents));
  let products = observedProducts(presentationItemIds(ctx, actions));
  // The final structured reviews arrive after tool use. Only count confirmed
  // presentation improvements on reviewed products with real sales.
  if (!products.length && reviews) {
    const reviewed = new Set<string>((ctx.product_review?.targets || []).map((target: Data) => target.item_id));
    const improvements = reviews.filter(review => reviewed.has(review.item_id) && (
      ["name", "description", "position"].some(field => review[field]?.status === "improve") ||
      (review.image_status === "loaded" && review.image?.status === "improve")
    ));
    products = observedProducts(new Set(improvements.map(review => review.item_id)));
  }
  const itemIds: string[] = [];
  let gross = 0;
  for (const id of products) {
    const cents = Number(sold.get(id)?.gross_cents);
    // The existing calculator cannot use a gross cohort exceeding observed
    // net sales; leave such sales out instead of fabricating a revenue base.
    if (Number.isFinite(cents) && gross + cents <= sales.revenue_cents && itemIds.length < 100) {
      itemIds.push(id);
      gross += cents;
    }
  }
  const visibleCombos = comboVisibilityItemIds(ctx, actions);
  const comboIds = itemIds.filter(id => visibleCombos.has(id));
  const clarityIds = itemIds.filter(id => !visibleCombos.has(id));
  if (comboIds.length) {
    opportunities.push({
      label: "Visibilidade de combos com vendas", kind: "proven_combo_visibility", item_ids: comboIds, overlap_group: "combo_visibility",
    });
    assumptions.push("Melhora hipotética de 3%–8% nas vendas dos combos destacados.");
  }
  if (clarityIds.length) {
    opportunities.push({
      label: "Clareza e visibilidade do cardápio", kind: "menu_clarity", item_ids: clarityIds, overlap_group: "presentation",
    });
    assumptions.push(reviews
      ? "Se as melhorias de apresentação indicadas na avaliação dos produtos forem feitas, consideramos um aumento hipotético de 2%–5% nas vendas desses produtos."
      : "Melhora hipotética de 2%–5% nas vendas observadas dos produtos afetados.");
  }

  const marketing = proposedMarketingOpportunities(ctx, actions, days);
  if (marketing.length) {
    opportunities.push(...marketing);
    assumptions.push("Estimativa de retorno das automações propostas com base no público elegível e no ticket observado.");
  }
  if (!opportunities.length && reviews) {
    // An empty set of measurable improvements contributes zero.
    return {
      available: true, days, floor_applied: false,
      cents: 0, min_cents: 0, max_cents: 0, percent: 0, min_percent: 0, max_percent: 0,
      breakdown: [],
      note: "Nenhuma melhoria identificada teve vendas elegíveis para quantificar um ganho. O cálculo considera apenas ganhos mensuráveis.",
    };
  }
  if (!opportunities.length)
    return { available: false, reason: "As melhorias identificadas não têm uma base de vendas suficiente para estimar um ganho responsável." };

  return potential(sales, {
    days,
    opportunities,
    assumptions: assumptions.join(" ") + " O adicional é estimado apenas nos pedidos já observados. A apresentação considera outros produtos com vendas reais; nenhuma venda incremental recebe outro adicional hipotético. Públicos de Marketing podem se sobrepor e são tratados de forma conservadora.",
  }, items);
}

/** Add model scenarios for linked pending proposals that have no dedicated calculation. */
export function mergeAiRevenueEstimates(ctx: Data, base: Data, actions: Data[], estimates: Data[], days: number): Data | null {
  const sales = ctx.sales || {};
  if (!Array.isArray(estimates) || !estimates.length || ![7, 28].includes(days) ||
      !Number.isInteger(sales.orders) || sales.orders < ANALYSIS_PROJECTION_MIN_ORDERS ||
      !Number.isFinite(sales.days) || sales.days <= 0 ||
      !Number.isFinite(sales.revenue_cents) || sales.revenue_cents <= 0 ||
      !Number.isFinite(sales.ticket_cents) || sales.ticket_cents <= 0) return null;

  const scale = days / sales.days;
  const baseline = sales.revenue_cents * scale;
  const baseMin = base.available ? Number(base.min_cents ?? base.cents) : 0;
  const baseMax = base.available ? Number(base.max_cents ?? base.cents) : 0;
  if (![baseMin, baseMax].every(Number.isFinite) || baseMin < 0 || baseMax < baseMin) return null;
  // A positive legacy estimate without a breakdown cannot be classified for overlap.
  if (baseMax > 0 && !base.breakdown?.length) return null;

  const observed: Data = {
    orders: sales.orders,
    identified_customers: sales.identified_customers,
    repeat_customers: sales.repeat_customers,
    revenue_cents: sales.revenue_cents,
    orders_without_beverage: sales.cart_cohorts?.beverage,
    orders_without_side: sales.cart_cohorts?.side,
    menu_views: ctx.traffic?.available === true ? ctx.traffic.menuViews : undefined,
    cart_additions: ctx.traffic?.available === true ? ctx.traffic.addedToCart : undefined,
    payment_starts: ctx.traffic?.available === true ? ctx.traffic.paymentStarted : undefined,
  };
  const pending = new Map(actions.map(action => [action.id, action]));
  const items: Data[] = ctx.entities?.items?.rows || ctx.items?.rows || [];
  const menu = new Map(items.filter(isSellableItem).map(item => [item.id, item]));
  const selected = new Map<string, Data>();
  for (const estimate of estimates) {
    const action = pending.get(estimate.action_id);
    const operations: Data[] = action?.operations || [];
    if (!action || selected.has(estimate.action_id) || !operations.length ||
        !AI_REVENUE_EFFECTS.includes(estimate.effect) || !Object.hasOwn(observed, estimate.basis_metric) ||
        !Number.isSafeInteger(estimate.basis_value) || estimate.basis_value <= 0 || observed[estimate.basis_metric] !== estimate.basis_value ||
        !Number.isSafeInteger(estimate.min_cents) || !Number.isSafeInteger(estimate.max_cents) ||
        estimate.min_cents < 0 || estimate.max_cents <= 0 || estimate.max_cents < estimate.min_cents ||
        typeof estimate.assumptions !== "string" || !estimate.assumptions.trim()) continue;

    // Preserve the explicit exclusion of penny-pricing gains and unavailable automation audiences.
    const pennyPricing = operations.every(op => op.entity === "items" && op.kind === "update" &&
      Object.keys(op.values || {}).length === 1 && Number(op.before?.price_cents) - Number(op.values?.price_cents) === 1);
    if (pennyPricing || operations.some(op => op.entity === "menu_order_settings" ||
        (op.entity === "whatsapp_bot_settings" && Object.hasOwn(op.values || {}, "automations")))) continue;
    const dedicated = estimateAnalysisFromProposals(ctx, [action], days);
    if (dedicated.available && Number(dedicated.max_cents ?? dedicated.cents) > 0) continue;

    const cartOperations = operations.filter(op => op.entity === "upsell" || op.entity === "automatic_upsell");
    const loyalty = operations.some(op => op.entity === "loyalty_programs");
    if (cartOperations.length && loyalty) continue; // Independent changes must be proposed separately.
    let effect = estimate.effect;
    if (cartOperations.length) effect = "cart";
    if (loyalty) effect = "customer";
    let monetaryBasis = estimate.basis_metric === "revenue_cents" ? estimate.basis_value : estimate.basis_value * sales.ticket_cents;
    const suggestedIds = cartOperations.flatMap(op => op.values?.item_id ? [op.values.item_id] : []);
    if (suggestedIds.length) {
      if (!["orders", "orders_without_beverage", "orders_without_side"].includes(estimate.basis_metric) || estimate.basis_value > sales.orders) continue;
      const prices = suggestedIds.map(id => Number(menu.get(id)?.price_cents));
      if (prices.some(price => !Number.isFinite(price) || price <= 0 || price > sales.ticket_cents)) continue;
      monetaryBasis = estimate.basis_value * Math.max(...prices);
    }
    // Apply the existing conservative adoption ceiling to the real commercial exposure.
    const ceiling = Math.round(Math.min(monetaryBasis, sales.revenue_cents) * scale * 0.25);
    if (estimate.max_cents > ceiling) continue;
    selected.set(estimate.action_id, {
      kind: "ai_estimate", overlap_group: effect, action_id: estimate.action_id,
      label: String(action.title || "Melhoria proposta").slice(0, 120),
      basis: estimate.assumptions.trim().slice(0, 300), basis_metric: estimate.basis_metric, basis_value: estimate.basis_value,
      min_cents: estimate.min_cents, max_cents: estimate.max_cents,
    });
  }
  if (!selected.size) return null;

  // The established profiles can already share a group. Count each calculated group
  // once before comparing it with model estimates for the same commercial effect.
  const calculated = new Map<string, { min: number; max: number; effects: Set<string> }>();
  for (const entry of base.available ? base.breakdown || [] : []) {
    const effect = entry.kind === "cart_addon" ? "cart" : String(entry.kind).startsWith("marketing_") ? "customer" : "conversion";
    const key = String(entry.overlap_group || effect);
    const group = calculated.get(key) || { min: 0, max: 0, effects: new Set<string>() };
    group.min = Math.max(group.min, Number(entry.min_cents) || 0);
    group.max = Math.max(group.max, Number(entry.max_cents) || 0);
    group.effects.add(effect);
    calculated.set(key, group);
  }
  let minCents = baseMin, maxCents = baseMax;
  const breakdown = [...(base.available ? base.breakdown || [] : [])];
  for (const effect of AI_REVENUE_EFFECTS) {
    const alternatives = [...selected.values()].filter(entry => entry.overlap_group === effect);
    if (!alternatives.length) continue;
    const overlapping = [...calculated.values()].filter(group => group.effects.has(effect));
    if (overlapping.some(group => group.effects.size > 1)) continue;
    const currentMin = Math.min(baseMin, overlapping.reduce((sum, group) => sum + group.min, 0));
    const currentMax = Math.min(baseMax, overlapping.reduce((sum, group) => sum + group.max, 0));
    const nextMin = Math.max(currentMin, ...alternatives.map(entry => entry.min_cents));
    const nextMax = Math.max(currentMax, ...alternatives.map(entry => entry.max_cents));
    minCents += nextMin - currentMin;
    maxCents += nextMax - currentMax;
    breakdown.push(...alternatives.filter(entry =>
      (entry.min_cents === nextMin && nextMin > currentMin) || (entry.max_cents === nextMax && nextMax > currentMax)));
  }
  if (minCents === baseMin && maxCents === baseMax) return null;
  maxCents = Math.max(minCents, maxCents);
  return {
    ...(base.available ? base : {}), available: true, days, floor_applied: false,
    cents: minCents, min_cents: minCents, max_cents: maxCents, percent: minCents / baseline,
    min_percent: minCents / baseline, max_percent: maxCents / baseline, breakdown,
    formula: "A faixa combina cenários de ganho com as propostas e os dados observados, sem somar novamente oportunidades que podem gerar a mesma venda.",
    assumptions: [base.available ? base.assumptions : "", "As melhorias sem fórmula específica usam hipóteses conservadoras estimadas a partir dos dados do restaurante."].filter(Boolean).join(" "),
    note: base.available ? base.note || "Estimativa hipotética baseada em oportunidades observadas." : "Estimativa hipotética baseada em oportunidades observadas.",
  };
}
