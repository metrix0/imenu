import { actionValuesSchema, validate, validateMerged } from "../catalog";
import { FIELDS } from "../fields";

const uuid = "11111111-1111-4111-8111-111111111111";
const week = {
  "0": [{ open: "01:00", close: "03:00" }],
  "1": [],
  "2": [],
  "3": [],
  "4": [],
  "5": [],
  "6": [],
};
const samples: Record<string, unknown> = {
  dark_menu_enabled: true,
  menu_brand_color: "#2563eb",
  name: "Teste",
  description: "Descrição",
  logo_url: "https://example.com/logo.png",
  banner_url: "https://example.com/banner.png",
  url_slug: "teste",
  min_order_cents: 100,
  small_city_mode_enabled: true,
  delivery_disabled: false,
  auto_accept_orders: false,
  vitrine_enabled: true,
  preorder_only: true,
  preorder_min_days: 2,
  preorder_availability_json: week,
  address: { street: "Rua A", number: "10", neighborhood: "Centro", city: "Campinas", state: "SP", cep: "13000-000" },
  availability_json: week,
  vacation_period: { startDate: "2099-12-24", endDate: "2099-12-26" },
  availability_schedule: [{ days: [5], start: "19:00", end: "01:00" }],
  is_closed: "2026-10-04T18:00:00",
  pickup_enabled: true,
  allowed_payment_methods: ["pix"],
  prep_time_min_minutes: 10,
  prep_time_max_minutes: 20,
  prep_time_source: "manual",
  force_whatsapp_order_confirmation: true,
  allow_future_order_scheduling: true,
  delivery_fee_mode: "radius",
  delivery_fee_json: [{ radius_km: 5, time_minutes: 30, fee_cents: 500 }],
  delivery_neighborhood_fee_json: [
    { neighborhood: "Centro", time_minutes: 20, fee_cents: 400 },
  ],
  automatic_promotions: [
    {
      id: uuid,
      name: "Promo",
      active: true,
      show_on_menu: true,
      delivery: true,
      mesa: false,
      allow_coupon: false,
      rules: [{ type: "weekdays", days: [0] }],
      benefits: [{ type: "percent", value: 10 }],
    },
  ],
  pizza_settings: {
    enabled: true,
    pricing_rule: "highest",
    max_flavors: 2,
    category_ids: [uuid],
  },
  category_id: uuid,
  price_cents: 1000,
  image_path: "items/teste.png",
  is_available: true,
  position: 1,
  stock_enabled: true,
  stock_quantity: 5,
  item_id: uuid,
  min_select: 0,
  max_select: 2,
  allow_multiple_units: true,
  item_subcategory_id: uuid,
  type: "percent",
  value: 10,
  starts_at: "2026-10-04T18:00:00Z",
  ends_at: "2026-10-05T18:00:00Z",
  active: true,
  code: "TESTE",
  discount_type: "percent",
  discount_value: 0.1,
  max_discount_value: 10,
  min_order_value: 20,
  quantity: 10,
  unlimited_quantity: false,
  start_date: "2026-10-04",
  end_date: "2026-10-05",
  available_days: [0, 1],
  start_time: "01:00",
  end_time: "03:00",
  origins: ["delivery"],
  show_coupon: true,
  one_coupon_per_user: false,
  goal_count: 10,
  closing: false,
  completion_expiry_days: 30,
  reward_expiry_days: 15,
  min_order_value_cents: 1000,
  reward_item_id: uuid,
  reward_subitem_ids: [uuid],
  additional_rewards: [{ item_id: uuid, subitem_ids: [] }],
  ga4_id: "G-TEST",
  gtm_id: "GTM-TEST",
  meta_pixel_id: "123",
  is_enabled: true,
  message_templates: { welcome: "Olá" },
  enabled: true,
  automations: {
    dailyTotalLimit: 10,
    cart: { enabled: true, message: "Oi, {{nome}}", days: 1, cooldownDays: 7, offer: "" },
    reactivation: { enabled: false, message: "Volte!", days: 30, cooldownDays: 120, offer: "" },
    habit: { enabled: false, message: "Oi!", days: 1, cooldownDays: 7, offer: "" },
    loyalty: { enabled: false, message: "Oi, {{nome}}! {{fidelidade}}", days: 3, cooldownDays: 1, offer: "" },
  },
  is_active: true,
};

test("propose_action schema exposes every editable field with its real shape", () => {
  const schema = actionValuesSchema() as any;
  for (const [entity, definitions] of Object.entries(FIELDS))
    for (const field of Object.keys(definitions)) {
      expect(schema.properties[field]).toBeDefined();
      expect(samples).toHaveProperty(field);
      expect(() =>
        validate(entity, { [field]: samples[field] }),
      ).not.toThrow();
    }
});

test("growth automation proposals use complete settings with validated limits", () => {
  const props = (actionValuesSchema() as any).properties.automations;
  expect(props.required).toEqual(["dailyTotalLimit", "cart", "reactivation", "habit", "loyalty"]);
  expect(() => validate("whatsapp_bot_settings", { automations: samples.automations })).not.toThrow();
  expect(() => validate("whatsapp_bot_settings", {
    automations: { ...(samples.automations as any), cart: { enabled: true } },
  })).toThrow();
  expect(() => validate("whatsapp_bot_settings", {
    automations: { ...(samples.automations as any), dailyTotalLimit: 2000 },
  })).toThrow("automations.dailyTotalLimit");
  expect(() => validate("whatsapp_bot_settings", {
    automations: { ...(samples.automations as any), dailyTotalLimit: 10 },
  })).not.toThrow();
  expect(() => validate("whatsapp_bot_settings", {
    automations: { ...(samples.automations as any), dailyTotalLimit: 10, ai_enabled: true, order_notifications_enabled: true },
  })).toThrow("Campos não permitidos em automations: ai_enabled, order_notifications_enabled");
  expect(() => validate("automatic_upsell", { enabled: true })).not.toThrow();
  expect(() => validate("automatic_upsell", { recommendations: { items: [] } })).toThrow();
});

test("loyalty validity accepts independent nullable deadlines and rejects invalid days", () => {
  expect(validate("loyalty_programs", { completion_expiry_days: 1, reward_expiry_days: null })).toEqual({ completion_expiry_days: 1, reward_expiry_days: null });
  expect(validate("loyalty_programs", { reward_expiry_days: 3650 })).toEqual({ reward_expiry_days: 3650 });
  for (const days of [0, 3651, -1, 1.5])
    expect(() => validate("loyalty_programs", { completion_expiry_days: days })).toThrow();
  expect(() => validate("loyalty_programs", { active: false, closing: true })).toThrow("programa ativo");
  expect(() => validate("loyalty_programs", { active: true, closing: true }, true)).toThrow("programa ativo");
});

test("vacations follow Brasília dates, allow cancellation and preserve an ongoing start", () => {
  jest.useFakeTimers().setSystemTime(new Date("2026-12-25T02:59:59Z"));
  try {
    const period = { startDate: "2026-12-24", endDate: "2026-12-26" };
    const check = (vacation_period: unknown) => validate("restaurants", { vacation_period });
    expect(check(period)).toEqual({ vacation_period: period });
    expect(check(null)).toEqual({ vacation_period: null });
    for (const endDate of ["2026-12-23", "2026-12-32", "2027-02-29"])
      expect(() => check({ ...period, endDate })).toThrow("férias");
    expect(() => check({ ...period, extra: true })).toThrow("férias");
    jest.advanceTimersByTime(1000);
    expect(() => check(period)).toThrow("férias");
    expect(() => validate("restaurants", { vacation_period: period }, false, period)).not.toThrow();
  } finally { jest.useRealTimers(); }
});

test("operating-hours proposals require the full seven-day schedule and HH:MM slots", () => {
  const schema = actionValuesSchema() as any;
  const availability = schema.properties.availability_json.anyOf[0];

  expect(availability.required).toEqual(["0", "1", "2", "3", "4", "5", "6"]);
  expect(availability.properties["0"].items.required).toEqual(["open", "close"]);
  expect(validate("restaurants", { availability_json: week })).toEqual({
    availability_json: week,
  });
});

test("structured proposal fields reject malformed shapes instead of crashing later", () => {
  expect(() =>
    validate("loyalty_programs", { reward_subitem_ids: { bad: uuid } }),
  ).toThrow("Complementos da recompensa inválidos.");
  expect(() =>
    validate("restaurants", {
      availability_json: { "0": [{ open: "03:00", close: "01:00" }] },
    }),
  ).toThrow("Horário inválido.");
});

test("item display hours use the catalog schedule rules and can be cleared", () => {
  expect(validate("items", { availability_schedule: samples.availability_schedule }))
    .toEqual({ availability_schedule: samples.availability_schedule });
  expect(validate("items", { availability_schedule: null })).toEqual({ availability_schedule: null });
  expect(() => validate("items", { availability_schedule: [{ days: [7], start: null, end: null }] }))
    .toThrow("Selecione dias válidos");
  expect(() => validate("items", { availability_schedule: [{ days: [5], start: "10:00", end: null }] }))
    .toThrow("Informe o início e o fim");
});

test("loyalty rewards reject invalid extras and a duplicate of the primary item", () => {
  const reward = { item_id: uuid, subitem_ids: [] };
  expect(validate("loyalty_programs", { additional_rewards: [reward] }))
    .toEqual({ additional_rewards: [reward] });
  expect(() => validate("loyalty_programs", { additional_rewards: [{ ...reward, subitem_ids: [uuid, uuid] }] }))
    .toThrow("Itens extras da recompensa inválidos");
  expect(() => validateMerged("loyalty_programs", {
    active: true, goal_count: 10, reward_item_id: uuid, additional_rewards: [reward],
  })).toThrow("Selecione itens de recompensa diferentes");
});

test("menu appearance normalizes valid accents without treating invalid colors as reset", () => {
  expect(validate("restaurants", { menu_brand_color: "#AABBCC" })).toEqual({ menu_brand_color: "#aabbcc" });
  expect(validate("restaurants", { menu_brand_color: "#F14400" })).toEqual({ menu_brand_color: null });
  expect(validate("restaurants", { dark_menu_enabled: false })).toEqual({ dark_menu_enabled: false });
  expect(() => validate("restaurants", { menu_brand_color: "azul" })).toThrow("#RRGGBB");
});
