import { benchmark, conditionalMarketingEstimate, estimateAnalysisFromProposals, mergeAiRevenueEstimates, potential } from "../peers";
import { query } from "@/lib/database/sql";
import type OpenAI from "openai";

jest.mock("@/lib/database/sql", () => ({ query: jest.fn() }));

test("benchmark skips paid embeddings when fewer than five restaurants pass the observable filters", async () => {
  const own = { id: "own", orders: 100, table_mix: 0.9, delivery_mix: 0.1 };
  (query as jest.Mock).mockResolvedValueOnce({ rows: [
    own,
    ...Array.from({ length: 3 }, (_, i) => ({ ...own, id: "eligible-" + i })),
    ...Array.from({ length: 6 }, (_, i) => ({ ...own, id: "ineligible-" + i, table_mix: 0, delivery_mix: 1 })),
  ] });
  const create = jest.fn();
  const result = await benchmark("own", { embeddings: { create } } as unknown as OpenAI);
  expect(result.available).toBe(false);
  expect(create).not.toHaveBeenCalled();
});

describe("potential", () => {
  const sales = {
    orders: 100,
    revenue_cents: 1_000_000,
    ticket_cents: 10_000,
    days: 28,
  };

  test.each([[9, false], [10, true], [24, true]])(
    "requires at least ten completed orders (orders=%i)",
    (orders, available) => {
      const result = potential(
        { ...sales, orders, revenue_cents: orders * sales.ticket_cents },
        { opportunities: [{ kind: "cart_addon", eligible_orders: orders, extra_cents: 600 }] },
      );

      expect(result.available).toBe(available);
      if (available)
        expect(result).toMatchObject({ min_cents: orders * 60, max_cents: orders * 120, floor_applied: false });
      else
        expect(result.reason).toBe("Ainda não há pedidos suficientes para uma estimativa responsável.");
    },
  );

  test("combines common-sense ranges and does not sum the same overlap group twice", () => {
    const result = potential(sales, {
      days: 28,
      assumptions: "Cenários baseados nas vendas observadas.",
      opportunities: [
        {
          label: "Bebidas no carrinho",
          kind: "cart_addon",
          eligible_orders: 40,
          extra_cents: 600,
          overlap_group: "cart",
        },
        {
          label: "Kits mais claros",
          kind: "menu_clarity",
          eligible_revenue_cents: 100_000,
          overlap_group: "menu",
        },
        {
          label: "Combos mais visíveis",
          kind: "proven_combo_visibility",
          eligible_revenue_cents: 200_000,
          overlap_group: "menu",
        },
      ],
    });

    expect(result).toMatchObject({
      available: true,
      min_cents: 8_400,
      max_cents: 20_800,
      min_percent: 0.0084,
      max_percent: 0.0208,
    });
    expect(result.breakdown).toHaveLength(3);
    expect(result.breakdown?.[0]?.basis).toContain("10%–20%");
    expect(result.breakdown?.[1]?.basis).toContain("2%–5%");
    expect(result.breakdown?.[2]?.basis).toContain("3%–8%");
  });

  test("adds WhatsApp Marketing revenue from eligible customer counts", () => {
    const result = potential({
      ...sales,
      marketing: { cart: 40, reactivation: 30, habit: 20 },
    }, { days: 28, opportunities: [
      { kind: "marketing_cart", label: "Carrinhos", overlap_group: "marketing-cart" },
      { kind: "marketing_reactivation", label: "Reativação", overlap_group: "marketing-reactivation" },
      { kind: "marketing_habit", label: "Hábitos", overlap_group: "marketing-habit" },
    ] });
    expect(result).toMatchObject({ min_cents: 30000, max_cents: 65000 });
    expect(result.breakdown).toHaveLength(3);
  });

  test("does not accept fabricated Marketing eligibility", () => {
    expect(() => potential(sales, { opportunities: [
      { kind: "marketing_cart", eligible_orders: 100, overlap_group: "marketing" },
    ] })).toThrow("clientes de Marketing");
  });

  test("loyalty estimates only customers who still need a purchase, in the selected expiry horizon", () => {
    const marketing = { loyalty: 70, loyalty_paid: 30, loyalty_paid_7d: 12 };
    const opportunities = [{ kind: "marketing_loyalty", label: "Fidelidade", overlap_group: "marketing" }];
    expect(potential({ ...sales, marketing }, { days: 28, opportunities })).toMatchObject({ min_cents: 6000, max_cents: 15000 });
    expect(potential({ ...sales, marketing }, { days: 7, opportunities })).toMatchObject({ min_cents: 2400, max_cents: 6000 });
  });

  test("does not cap the combined upside at 15% of revenue", () => {
    const result = potential(sales, {
      days: 28,
      assumptions: "",
      opportunities: [
        {
          label: "Combos",
          kind: "proven_combo_visibility",
          eligible_revenue_cents: 1_000_000,
          overlap_group: "combos",
        },
        {
          label: "Kits",
          kind: "menu_clarity",
          eligible_revenue_cents: 1_000_000,
          overlap_group: "kits",
        },
        {
          label: "Adicionais",
          kind: "cart_addon",
          eligible_orders: 100,
          extra_cents: 10_000,
          overlap_group: "cart",
        },
      ],
    });

    expect(result.max_cents).toBe(330_000);
    expect(result.max_percent).toBe(0.33);
  });

  test("preserves the full calculated range below R$ 150", () => {
    const result = potential({ ...sales, orders: 12, revenue_cents: 85100, ticket_cents: 85100 / 12 }, {
      opportunities: [{ kind: "menu_clarity", eligible_revenue_cents: 76700 }, { kind: "proven_combo_visibility", eligible_revenue_cents: 8400 }],
    });
    expect(result).toMatchObject({ min_cents: 1786, max_cents: 4507, cents: 1786, floor_applied: false });
    expect(result).not.toHaveProperty("target_cents");
    expect(result.note).not.toContain("piso");
  });

  test("prorates a small calculated scenario to seven days", () => {
    const result = potential(sales, { days: 7, opportunities: [{ kind: "cart_addon", eligible_orders: 10, extra_cents: 600 }] });
    expect(result).toMatchObject({ min_cents: 150, max_cents: 300, floor_applied: false });
  });

  test("formats scenario assumptions in Brazilian Portuguese without changing the calculation", () => {
    const result = potential(sales, {
      days: 28, eligible_orders: 48, adoption_rate: 0.1,
      extra_cents: 600, assumptions: "",
    });
    expect(result.cents).toBe(2880);
    expect(result.formula).toContain("10%");
    expect(result.formula?.replace(/\s/g, " ")).toContain("R$ 6,00");
    expect(result.formula).not.toContain("10.0%");
  });

  test("derives eligible revenue from observed product IDs and counts repeated enhancements once", () => {
    const observed = { ...sales, products: [{ item_id: "p", gross_cents: 100_000 }] };
    const result = potential(observed, { opportunities: [
      { kind: "menu_clarity", item_ids: ["p", "p"], eligible_revenue_cents: 999999, overlap_group: "copy" },
      { kind: "menu_clarity", item_ids: ["p"], overlap_group: "photo" },
    ] });
    expect(result).toMatchObject({ min_cents: 2000, max_cents: 5000 });
    expect(result.breakdown?.[1]).toMatchObject({ min_cents: 0, max_cents: 0 });
  });

  test.each([false, true])("combos keep their existing range without an additional product clarity gain (reverse=%s)", (reverse) => {
    const opportunities = [
      { kind: "menu_clarity", item_ids: ["combo", "item"], overlap_group: "copy" },
      { kind: "proven_combo_visibility", item_ids: ["combo"], overlap_group: "combo" },
    ];
    const result = potential({ ...sales, products: [{ item_id: "combo", gross_cents: 200000 }, { item_id: "item", gross_cents: 100000 }] }, { opportunities: reverse ? opportunities.reverse() : opportunities });
    expect(result).toMatchObject({ min_cents: 8000, max_cents: 21000 });
  });

  test("rejects foreign, unavailable and out-of-stock products in presentation revenue", () => {
    const observed = { ...sales, products: [{ item_id: "p", gross_cents: 100000 }] };
    const input = { opportunities: [{ kind: "menu_clarity", item_ids: ["p"] }] };
    for (const items of [[], [{ id: "p", is_available: false }], [{ id: "p", stock_enabled: true, stock_quantity: 0 }]])
      expect(() => potential(observed, input, items)).toThrow("disponíveis");
    expect(() => potential(observed, { opportunities: [{ kind: "menu_clarity", item_ids: ["foreign"] }] })).toThrow("observadas");
    expect(() => potential(observed, input, [{ id: "p" }])).not.toThrow();
  });

  // Synthetic cohorts matching the approved manual totals. Cart parameters are
  // illustrative; the aggregate bases and joint 2%–5% calculation are pinned.
  test.each([
    ["Kim Nam", 871300, 414, 600, 272100, 50429, 115013],
    ["Tentações", 1044750, 215, 600, 0, 33795, 78038],
    ["Bistro", 689900, 213, 500, 0, 24448, 55795],
    ["Sandubão", 649350, 240, 600, 0, 27387, 61268],
  ])("reproduces the approved manual projection for %s", (_name, cohort, orders, extra, combo, min, max) => {
    const opportunities = [
      { kind: "cart_addon", eligible_orders: orders, extra_cents: extra, overlap_group: "cart" },
      { kind: "menu_clarity", item_ids: ["presentation-cohort"], overlap_group: "presentation" },
      ...(combo ? [{ kind: "proven_combo_visibility", item_ids: ["combo-cohort"], overlap_group: "combos" }] : []),
    ];
    const result = potential({ ...sales, orders: 500, revenue_cents: 3000000, products: [
      { item_id: "presentation-cohort", gross_cents: cohort },
      { item_id: "combo-cohort", gross_cents: combo },
    ] }, { opportunities });
    expect(result).toMatchObject({ min_cents: min, max_cents: max });
  });
});

describe("automatic analysis projection", () => {
  const sales = {
    orders: 100, revenue_cents: 1_000_000, ticket_cents: 10_000, days: 28,
    beverage_orders: 20,
    products: [
      { item_id: "promoted", gross_cents: 800_000, orders: 80 },
      { item_id: "demoted", gross_cents: 200_000, orders: 20 },
      { item_id: "drink", gross_cents: 30_000, orders: 20 },
    ],
    marketing: { cart: 40, reactivation: 0, habit: 0 },
  };
  const ctx = {
    sales,
    entities: {
      items: { rows: [
        { id: "promoted", name: "Pizza", category_id: "pizzas" },
        { id: "demoted", name: "Bordas", category_id: "borders" },
        { id: "drink", name: "Refrigerante", category_id: "drinks", price_cents: 1500 },
      ] },
      categories: { rows: [{ id: "drinks", name: "Bebidas" }] },
      upsell: { rows: [{ item_id: "drink" }] },
    },
  };
  test("reports a genuine lack of measurable proposals without inventing a minimum", () => {
    const priceOnly = { operations: [{ entity: "items", kind: "update", id: "promoted", values: { price_cents: 9999 }, before: { price_cents: 10000 } }] };
    const existingSuggestion = { operations: [{ entity: "upsell", kind: "create", values: { item_id: "drink" } }] };
    expect(estimateAnalysisFromProposals(ctx, [priceOnly, existingSuggestion])).toMatchObject({
      available: false, reason: expect.stringContaining("base de vendas suficiente"),
    });
    expect(estimateAnalysisFromProposals({ ...ctx, sales: { ...sales, orders: 9 } }, [priceOnly])).toMatchObject({
      available: false, reason: expect.stringContaining("pedidos suficientes"),
    });
  });

  test("a category-only change projects promoted products without crediting demoted ones", () => {
    const result = estimateAnalysisFromProposals(ctx, [{
      operations: [
        { entity: "categories", kind: "update", id: "pizzas", before: { position: 2 }, values: { position: 1 } },
        { entity: "categories", kind: "update", id: "borders", before: { position: 1 }, values: { position: 2 } },
      ],
    }]);
    expect(result).toMatchObject({ min_cents: 16_000, max_cents: 40_000, available: true });
    expect(result.breakdown).toHaveLength(1);
  });

  test("a verified combo visibility change uses its existing range without duplicating clarity", () => {
    const restaurant = {
      ...ctx,
      entities: { ...ctx.entities, items: { rows: ctx.entities.items.rows.map(item =>
        item.id === "promoted" ? { ...item, name: "Combo de 20 marmitas" } : item) } },
    };
    const actions = [{ operations: [
      { entity: "categories", kind: "update", id: "pizzas", before: { position: 3 }, values: { position: 0 } },
      { entity: "items", kind: "update", id: "promoted", before: { name: "Combo" }, values: { name: "Combo de 20 marmitas" } },
      { entity: "items", kind: "update", id: "demoted", before: { name: "Bordas" }, values: { name: "Bordas recheadas" } },
    ] }];
    expect(estimateAnalysisFromProposals(restaurant, actions)).toMatchObject({
      min_cents: 28_000, max_cents: 74_000,
      breakdown: [
        expect.objectContaining({ kind: "proven_combo_visibility", min_cents: 24_000, max_cents: 64_000 }),
        expect.objectContaining({ kind: "menu_clarity", min_cents: 4_000, max_cents: 10_000 }),
      ],
    });
    expect(estimateAnalysisFromProposals(restaurant, [{ operations: actions[0].operations.slice(1, 2) }])).toMatchObject({
      min_cents: 16_000, max_cents: 40_000,
      breakdown: [expect.objectContaining({ kind: "menu_clarity" })],
    });
  });

  test("model estimates can include an unsold complementary product beside a calculated improvement", () => {
    const restaurant = {
      ...ctx,
      entities: { ...ctx.entities, items: { rows: [...ctx.entities.items.rows,
        { id: "brotinho", name: "Brotinho", category_id: "pizzas", price_cents: 1590 }] } },
    };
    const known = { id: "known", title: "Destacar pizza", operations: [
      { entity: "items", kind: "update", id: "promoted", before: { position: 3 }, values: { position: 0 } },
    ] };
    const trial = { id: "trial", title: "Sugerir brotinho", operations: [
      { entity: "upsell", kind: "create", values: { item_id: "brotinho" } },
    ] };
    const base = estimateAnalysisFromProposals(restaurant, [known, trial]);
    const estimate = { action_id: "trial", effect: "cart", basis_metric: "orders", basis_value: 100,
      min_cents: 7950, max_cents: 15900, assumptions: "100 pedidos concluídos; hipótese de adesão de 5%–10% a R$ 15,90." };
    expect(mergeAiRevenueEstimates(restaurant, base, [known, trial], [estimate], 28)).toMatchObject({
      available: true, min_cents: 23_950, max_cents: 55_900,
      breakdown: [
        expect.objectContaining({ kind: "menu_clarity" }),
        expect.objectContaining({ kind: "ai_estimate", action_id: "trial", label: "Sugerir brotinho" }),
      ],
    });
    expect(mergeAiRevenueEstimates(restaurant, { available: false }, [trial], [estimate], 28)).toMatchObject({
      available: true, min_cents: 7950, max_cents: 15900,
    });
    expect(mergeAiRevenueEstimates(restaurant, base, [known, trial], [
      { ...estimate, action_id: "known" }, // Already calculated.
      { ...estimate, action_id: "foreign" },
      { ...estimate, basis_value: 110 },
      { ...estimate, max_cents: 40_000 }, // Exceeds 25% of this product's real eligible order value.
    ], 28)).toBeNull();
  });

  test("model estimates compete with calculated gains on the same commercial effect", () => {
    const restaurant = { ...ctx, sales: { ...sales, identified_customers: 80 },
      growth_settings: { marketing: { plus: false, whatsapp_connected: false } } };
    const conditional = conditionalMarketingEstimate(restaurant, { available: false }, 28)!;
    const loyalty = { id: "loyalty", title: "Ativar fidelidade", operations: [
      { entity: "loyalty_programs", kind: "create", values: { active: true } },
    ] };
    const other = { id: "other", title: "Incentivar recompra", operations: [
      { entity: "coupons", kind: "create", values: { code: "VOLTE" } },
    ] };
    const estimate = { action_id: "loyalty", effect: "customer", basis_metric: "identified_customers", basis_value: 80,
      min_cents: 25_000, max_cents: 45_000, assumptions: "Hipótese de retorno dos clientes identificados." };
    const merged = mergeAiRevenueEstimates(restaurant, conditional.projection, [loyalty, other], [
      estimate, { ...estimate, action_id: "other", min_cents: 22_000, max_cents: 42_000 }, estimate,
    ], 28);
    expect(merged).toMatchObject({ min_cents: 25_000, max_cents: 45_000 });
    expect(merged?.breakdown.filter((entry: any) => entry.kind === "ai_estimate")).toHaveLength(1);
    expect(mergeAiRevenueEstimates(restaurant, conditional.projection, [loyalty], [{ ...estimate, min_cents: 10_000, max_cents: 20_000 }], 28)).toBeNull();
  });

  test("automatic ordering activation cannot fabricate an unmeasured revenue projection", () => {
    const action = { id: "ordering", title: "Ativar ordenação automática", operations: [
      { entity: "menu_order_settings", kind: "update", values: { enabled: true } },
    ] };
    const estimate = { action_id: "ordering", effect: "conversion", basis_metric: "orders", basis_value: 100,
      min_cents: 1000, max_cents: 2000, assumptions: "Hipótese sem teste concluído." };
    expect(mergeAiRevenueEstimates(ctx, { available: false }, [action], [estimate], 28)).toBeNull();
  });

  test("ranks proven complementary items by eligible revenue and combines independent gains", () => {
    const restaurant = {
      ...ctx,
      sales: { ...sales, revenue_cents: 456000, ticket_cents: 4560, cart_cohorts: { beverage: 30, side: 90 }, products: [
        { item_id: "promoted", gross_cents: 76800, orders: 20 },
        { item_id: "juice", gross_cents: 3600, orders: 9 },
        { item_id: "fries", gross_cents: 5400, orders: 3 },
      ] },
      entities: { ...ctx.entities, upsell: { rows: [] }, items: { rows: [
        { id: "promoted", name: "Sanduíche", category_id: "pizzas", price_cents: 2400 },
        { id: "juice", name: "Guaravita", category_id: "drinks", price_cents: 400 },
        { id: "fries", name: "Batata frita", category_id: "sides", price_cents: 1800 },
      ] } },
    };
    const result = estimateAnalysisFromProposals(restaurant, [{
      operations: [
        { entity: "items", kind: "update", id: "promoted", before: { position: 4 }, values: { position: 0 } },
        ...["juice", "fries"].map(item_id => ({ entity: "upsell", kind: "create", values: { item_id } })),
      ],
    }]);
    expect(result).toMatchObject({ min_cents: 17736, max_cents: 36240, floor_applied: false });
    expect(result.breakdown).toHaveLength(2);
    expect(result.breakdown[0].label).toContain("Batata frita");
  });

  test("the final calculation excludes unverified items, pricing, unseen photos and empty gains", () => {
    const reviewContext = { ...ctx, product_review: { targets: [{ item_id: "promoted" }] } };
    const improve = { status: "improve" };
    const reviews = [
      { item_id: "promoted", pricing: improve, image: improve, image_status: "missing" },
      { item_id: "demoted", position: improve },
    ];
    expect(estimateAnalysisFromProposals(reviewContext, [], 28, reviews)).toMatchObject({
      available: true, min_cents: 0, max_cents: 0, floor_applied: false,
    });
    const loaded = [{ ...reviews[0], image_status: "loaded" }];
    expect(estimateAnalysisFromProposals(reviewContext, [], 28, loaded)).toMatchObject({
      min_cents: 16_000, max_cents: 40_000,
    });
    expect(estimateAnalysisFromProposals({ ...reviewContext, sales: { ...sales, orders: 9 } }, [], 28, loaded))
      .toMatchObject({ available: false, reason: expect.stringContaining("pedidos suficientes") });
  });

  test("marketing projections require a new activation, Plus, connection and observed eligibility", () => {
    const action = { operations: [{
      entity: "whatsapp_bot_settings", kind: "update", values: { automations: { cart: { enabled: true } } },
    }] };
    const eligible = { ...ctx, growth_settings: { marketing: { plus: true, whatsapp_connected: true, settings: { cart: { enabled: false } } } } };
    expect(estimateAnalysisFromProposals(eligible, [action])).toMatchObject({ available: true, min_cents: 20_000, max_cents: 40_000 });
    expect(estimateAnalysisFromProposals(ctx, [action])).toMatchObject({ available: false });
    expect(estimateAnalysisFromProposals({
      ...eligible, growth_settings: { marketing: { ...eligible.growth_settings.marketing, settings: { cart: { enabled: true } } } },
    }, [action])).toMatchObject({ available: false });
  });

  test("blocked Marketing adds a conditional, non-overlapping projection to existing improvements", () => {
    const blocked = {
      ...ctx,
      sales: { ...sales, marketing: { cart: 9, reactivation: 276, habit: 3 } },
      growth_settings: { marketing: { plus: false, whatsapp_connected: false } },
    };
    const base = potential(sales, { opportunities: [{ kind: "menu_clarity", eligible_revenue_cents: 500_000 }] });
    const result = conditionalMarketingEstimate(blocked, base, 28)!;
    expect(result.projection).toMatchObject({
      available: true, min_cents: 65_200, max_cents: 163_000,
      conditional_marketing: { min_cents: 55_200, max_cents: 138_000, requirements: "conectar o WhatsApp e ativar o iMenu Plus" },
    });
    expect(result.projection.breakdown).toHaveLength(4);
    expect(result.projection.breakdown.map((entry: any) => entry.label)).toContain("Reativação de clientes");
    expect(result.projection.breakdown.map((entry: any) => entry.label).join(" ")).not.toContain("(condicional)");
    expect(result.opportunity).toMatchObject({ action_ids: [], impact: "high" });
    expect(result.opportunity.explanation).toContain("276 clientes");
    expect(result.opportunity.title).toContain("Conecte o WhatsApp e ative o iMenu Plus");
  });

  test.each([
    [true, false, "conectar o WhatsApp"],
    [false, true, "ativar o iMenu Plus"],
  ])("mentions only missing Marketing prerequisites (Plus=%s, WhatsApp=%s)", (plus, whatsapp_connected, requirements) => {
    const blocked = { ...ctx, growth_settings: { marketing: { plus, whatsapp_connected } } };
    const result = conditionalMarketingEstimate(blocked, { available: false }, 28)!;
    expect(result.projection).toMatchObject({
      available: true, min_cents: 20_000, max_cents: 40_000,
      conditional_marketing: { requirements },
    });
  });

  test("conditional Marketing requires unmet prerequisites, sufficient sales and an observed audience", () => {
    const blocked = { ...ctx, growth_settings: { marketing: { plus: false, whatsapp_connected: false } } };
    const base = { available: false };
    expect(conditionalMarketingEstimate({ ...blocked, growth_settings: { marketing: { plus: true, whatsapp_connected: true } } }, base, 28)).toBeNull();
    expect(conditionalMarketingEstimate({ ...blocked, sales: { ...sales, orders: 9 } }, base, 28)).toBeNull();
    expect(conditionalMarketingEstimate({ ...blocked, sales: { ...sales, marketing: { cart: 0, reactivation: 0, habit: 0 } } }, base, 28)).toBeNull();
    expect(conditionalMarketingEstimate(blocked, { available: true, breakdown: [{ kind: "marketing_cart" }] }, 28)).toBeNull();
  });
});
