import * as geocoding from "@/lib/api/geocodingBase";
import { propose, proposeSplit, execute, apply, reviewOperation } from "../actions";
import { supportsIndividualReview } from "../types";
import { query, withTransaction } from "@/lib/database/sql";
import { metrics } from "../data";
import { IaPlusRequired } from "../access";
jest.mock("@/lib/database/sql", () => ({
  query: jest.fn(),
  withTransaction: jest.fn(),
}));
jest.mock("../data", () => ({
  metrics: jest.fn(),
  window28: () => ({ start: "2026-01-01", end: "2026-01-29" }),
}));
const restaurant = "11111111-1111-4111-8111-111111111111",
  id = "22222222-2222-4222-8222-222222222222";
let calls: { sql: string; params: any[] }[], current: any, action: any, plus: boolean, used: boolean;
const c = {
  query: jest.fn(async (sql: string, params: any[] = []) => {
    calls.push({ sql, params });
    if (sql.includes("restaurant_addons")) return { rows: plus ? [{ status: "active" }] : [] };
    if (sql.includes("SELECT EXISTS")) return { rows: [{ used }] };
    if (sql.startsWith("SELECT kind")) return { rows: [{ kind: "chat" }] };
    if (sql.includes("SELECT t.*"))
      return {
        rows: current ? [structuredClone(current)] : [],
        rowCount: current ? 1 : 0,
      };
    if (sql.includes("SELECT * FROM public.ia_vendas_actions") && sql.includes("id=ANY"))
      return { rows: [] };
    if (sql.includes("SELECT * FROM public.ia_vendas_actions"))
      return { rows: [{ ...structuredClone(action), id: params[1] }] };
    if (sql.includes("count(*) n")) return { rows: [{ n: 0 }] };
    if (sql.includes("INSERT INTO public.ia_vendas_actions"))
      return {
        rows: [{ id: params[6], title: params[3], operations: JSON.parse(params[5]), status: "pending" }],
      };
    if (sql.includes("UPDATE public.restaurants"))
      return { rows: [{ ...current, ...Object.fromEntries(
        Array.from(sql.matchAll(/"([a-z_]+)"=\$(\d+)/g), ([, field, index]) => {
          const value = params[Number(index) - 1];
          return [field, ["address", "preorder_availability_json"].includes(field) && value != null ? JSON.parse(value) : value];
        }),
      ) }] };
    if (sql.includes("UPDATE public.items"))
      return { rows: [{ ...current, price_cents: params[2] }] };
    if (sql.includes("UPDATE public.ia_vendas_actions")) {
      if (params[2] === "applied") used = true;
      return {
        rows: [
          { ...action, status: params[2], operations: JSON.parse(params[3]) },
        ],
      };
    }
    return { rows: [], rowCount: 0 };
  }),
};
beforeEach(() => {
  calls = [];
  plus = true;
  used = false;
  current = {
    id,
    restaurant_id: restaurant,
    name: "Temaki",
    price_cents: 1000,
    description: "untouched",
  };
  action = {
    id,
    restaurant_id: restaurant,
    conversation_id: restaurant,
    status: "applying",
    operations: [
      {
        entity: "items",
        kind: "update",
        id,
        label: "Temaki",
        values: { price_cents: 999 },
        before: { price_cents: 1000 },
      },
    ],
  };
  (withTransaction as jest.Mock).mockImplementation(async (fn) => fn(c));
  (metrics as jest.Mock).mockResolvedValue({ orders: 10, products: [] });
});
test("failed application leaves the free application available", async () => {
  plus = false;
  current.price_cents = 1200;
  await expect(execute(restaurant, id, false)).rejects.toThrow("registro mudou");
  expect(used).toBe(false);
  current.price_cents = 1000;
  await expect(execute(restaurant, id, false)).resolves.toMatchObject({ status: "applied" });
  expect(used).toBe(true);
});
test("concurrent free applications recheck the allowance after the transaction lock", async () => {
  plus = false;
  let queue = Promise.resolve();
  (withTransaction as jest.Mock).mockImplementation((fn) => {
    const next = queue.then(() => fn(c));
    queue = next.catch(() => undefined);
    return next;
  });
  const results = await Promise.allSettled([
    execute(restaurant, id, false),
    execute(restaurant, "33333333-3333-4333-8333-333333333333", false),
  ]);
  expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
  expect((results.find((r) => r.status === "rejected") as PromiseRejectedResult).reason).toBeInstanceOf(IaPlusRequired);
  expect(calls.filter((r) => r.sql.includes("UPDATE public.items"))).toHaveLength(1);
  const lock = calls.findIndex((r) => r.sql.includes("pg_advisory_xact_lock"));
  const allowance = calls.findIndex((r) => r.sql.includes("SELECT EXISTS"));
  expect(allowance).toBeGreaterThan(lock);
});
test("an applied proposal remains idempotent even after the free allowance was used", async () => {
  plus = false;
  used = true;
  action.status = "applied";
  await expect(execute(restaurant, id, false)).resolves.toMatchObject({ status: "applied" });
  expect(calls.some((r) => r.sql.includes("UPDATE public.items"))).toBe(false);
});
test("already enabled optional CEP avoids a proposal and a legacy approval costs nothing", async () => {
  plus = false;
  current = { id: restaurant, small_city_mode_enabled: true, delivery_fee_mode: "neighborhood" };
  const op = { entity: "restaurants", kind: "update", id: restaurant, values: { small_city_mode_enabled: true } };
  await expect(propose(restaurant, id, id, { title: "CEP opcional", reason: "Pedido", operations: [op] }))
    .rejects.toThrow("já está em vigor");
  action.operations = [{ ...op, before: op.values }];
  await expect(execute(restaurant, id, false)).rejects.toThrow("já está em vigor");
  expect(calls.some(call => /^(INSERT|UPDATE)/.test(call.sql))).toBe(false);
  expect(used).toBe(false);
});

test("mixed requests persist only changed fields and undo preserves independent edits", async () => {
  current = { id: restaurant, small_city_mode_enabled: true, delivery_fee_mode: "neighborhood", vitrine_enabled: false };
  const proposal = await propose(restaurant, id, id, {
    title: "Configurar loja", reason: "Pedido", operations: [
      { entity: "restaurants", kind: "update", id: restaurant, values: { small_city_mode_enabled: true, vitrine_enabled: true } },
    ],
  });
  expect(proposal.operations[0].values).toEqual({ vitrine_enabled: true });
  expect(proposal.operations[0].before).toEqual({ vitrine_enabled: false });
  action.operations = proposal.operations;
  current.small_city_mode_enabled = false;
  action = await execute(restaurant, id, false);
  current.vitrine_enabled = true;
  await execute(restaurant, id, true);
  const writes = calls.filter(call => call.sql.startsWith("UPDATE public.restaurants"));
  expect(writes).toHaveLength(2);
  for (const write of writes) expect(write.sql).not.toMatch(/small_city_mode_enabled|delivery_fee_mode/);
});

test("unchanged addresses ignore server coordinates and CEP formatting without geocoding", async () => {
  const address = { street: "Rua A", number: "10", city: "Campinas", state: "SP", neighborhood: "Centro", cep: "13010-000" };
  current = { id: restaurant, address: { ...address, cep: "13010000", latitude: -22, longitude: -47, complement: "" } };
  (query as jest.Mock).mockResolvedValueOnce({ rows: [current] });
  await expect(propose(restaurant, id, id, { title: "Endereço", reason: "Pedido", operations: [
    { entity: "restaurants", kind: "update", id: restaurant, values: { address } },
  ] })).rejects.toThrow("já está em vigor");
});

test("proposing never writes business tables", async () => {
  const p = await propose(restaurant, id, id, {
    title: "Preço",
    reason: "Arredondamento",
    operations: [
      { entity: "items", kind: "update", id, values: { price_cents: 999 } },
    ],
  });
  expect(p.status).toBe("pending");
  expect(p.operations[0].before).toEqual({ price_cents: 1000 });
  expect(
    calls.some((x) =>
      /^(UPDATE|INSERT INTO|DELETE FROM) public.items/.test(x.sql),
    ),
  ).toBe(false);
});
test("foreign or nonexistent item cannot be proposed", async () => {
  current = null;
  await expect(
    propose(restaurant, id, id, {
      title: "Preço",
      reason: "test",
      operations: [
        { entity: "items", kind: "update", id, values: { price_cents: 999 } },
      ],
    }),
  ).rejects.toThrow("Registro não encontrado");
  expect(calls.find((x) => x.sql.includes("SELECT t.*"))?.params[0]).toBe(
    restaurant,
  );
});
test("changed fields conflict before any mutation", async () => {
  current.price_cents = 1200;
  await expect(execute(restaurant, id, false)).rejects.toThrow(
    "registro mudou",
  );
  expect(calls.some((x) => x.sql.includes("UPDATE public.items"))).toBe(false);
});
test("apply records before/after and captures a baseline", async () => {
  const result = await execute(restaurant, id, false);
  expect(result.status).toBe("applied");
  expect(result.operations[0].before).toEqual({ price_cents: 1000 });
  expect(result.operations[0].after).toEqual({ price_cents: 999 });
  expect(metrics).toHaveBeenCalled();
});
test("undo preserves independently changed fields", async () => {
  action.status = "applied";
  action.operations[0].after = { price_cents: 999 };
  current.price_cents = 999;
  current.description = "owner edit";
  const result = await execute(restaurant, id, true);
  expect(result.status).toBe("undone");
  const write = calls.find((x) => x.sql.includes("UPDATE public.items"))!;
  expect(write.sql).not.toContain("description");
  expect(write.params).toEqual([restaurant, id, 1000]);
});
test("undo rejects a newer price change", async () => {
  action.status = "applied";
  action.operations[0].after = { price_cents: 999 };
  current.price_cents = 1300;
  await expect(execute(restaurant, id, true)).rejects.toThrow("registro mudou");
});
test("automatic database retry stops after the single retry", async () => {
  let attempts = 0;
  (query as jest.Mock).mockImplementation(async (sql: string) => {
    if (sql.includes("SET status='applying'"))
      return { rows: [{ ...action, attempts: ++attempts }] };
    if (sql.startsWith("SELECT"))
      return { rows: [{ ...action, status: "failed" }] };
    return { rows: [] };
  });
  (withTransaction as jest.Mock).mockRejectedValue(
    Object.assign(new Error("serialization"), { code: "40001" }),
  );
  await expect(apply(restaurant, id)).rejects.toThrow("serialization");
  expect(attempts).toBe(2);
});

test("automatic upsell can be proposed as a reversible singleton update", async () => {
  current = { restaurant_id: restaurant, enabled: false };
  const proposal = await propose(restaurant, id, id, {
    title: "Habilitar Upsell Automático", reason: "Recomendações automáticas",
    operations: [{ entity: "automatic_upsell", kind: "update", id: restaurant, values: { enabled: true } }],
  });
  expect(proposal.operations[0].before).toEqual({ enabled: false });
  expect(calls.some(({sql}) => sql.includes("UPDATE public.automatic_upsell"))).toBe(false);
  action.operations = proposal.operations;
  await execute(restaurant, id, false);
  expect(calls.some(({sql,params}) => sql.includes("UPDATE public.automatic_upsell") && params[0] === restaurant && params[1] === restaurant)).toBe(true);
});

test("automatic upsell cannot be enabled by AI without iMenu Plus", async () => {
  plus = false;
  current = { restaurant_id: restaurant, enabled: false };
  action.operations = [{
    entity: "automatic_upsell", kind: "update", id: restaurant,
    label: "Upsell Automático", values: { enabled: true },
    before: { enabled: false },
  }];
  await expect(execute(restaurant, id, false)).rejects.toThrow("iMenu Plus");
  expect(calls.some(({ sql }) => sql.includes("UPDATE public.automatic_upsell"))).toBe(false);
});

test("AI can propose and apply menu ordering without replacing pins", async () => {
  current = { restaurant_id: restaurant, enabled: false, pinned: [id], revision: id };
  const draft = {
    title: "Ativar Otimização de cardápio automática com IA", reason: "Melhorar a descoberta de produtos",
    operations: [{ entity: "menu_order_settings", kind: "update", id: restaurant, values: { enabled: true } }],
  };
  const proposal = await propose(restaurant, id, id, draft);
  expect(proposal.operations[0].before).toEqual({ enabled: false });
  expect(calls.some(({sql}) => sql.includes("UPDATE imenu_private.menu_order_settings"))).toBe(false);
  action.operations = proposal.operations;
  await execute(restaurant, id, false);
  const change = calls.find(({sql}) => sql.includes("UPDATE imenu_private.menu_order_settings"));
  expect(change?.params).toEqual([restaurant, restaurant, true]);
  expect(change?.sql).toContain("revision=CASE");
  expect(change?.sql).not.toContain("pinned=");
});

test("AI cannot apply automatic ordering after Plus expires", async () => {
  plus = false;
  current = { restaurant_id: restaurant, enabled: false };
  action.operations = [{
    entity: "menu_order_settings", kind: "update", id: restaurant,
    values: { enabled: true }, before: { enabled: false },
  }];
  await expect(execute(restaurant, id, false)).rejects.toThrow("iMenu Plus");
  expect(calls.some(({sql}) => sql.includes("UPDATE imenu_private.menu_order_settings"))).toBe(false);
});

test("marketing cannot be enabled by AI without iMenu Plus", async () => {
  plus = false;
  const { DEFAULT_AUTOMATIONS } = await import("@/lib/services/crmRules");
  const settings = { ...DEFAULT_AUTOMATIONS, cart: { ...DEFAULT_AUTOMATIONS.cart, enabled: true } };
  current = { restaurant_id: restaurant, automations: DEFAULT_AUTOMATIONS };
  action.operations = [{
    entity: "whatsapp_bot_settings", kind: "update", id: restaurant,
    label: "Marketing", values: { automations: settings },
    before: { automations: DEFAULT_AUTOMATIONS },
  }];
  await expect(execute(restaurant, id, false)).rejects.toThrow("iMenu Plus");
  expect(calls.some(({ sql }) => sql.includes("UPDATE public.whatsapp_bot_settings"))).toBe(false);
});

test('numeric discount snapshots normalize PostgreSQL decimal strings', async () => {
  current = { id, restaurant_id: restaurant, type: 'percent', value: '10.00', active: true };
  const proposal = await propose(restaurant, id, id, {title:'Desconto', reason:'Revisão', operations:[{entity:'promotions',kind:'update',id,values:{value:15}}]});
  expect(proposal.operations[0].before).toEqual({value:10});
});

test('undo restores numeric discounts returned as strings by PostgreSQL', async () => {
  current = { id, restaurant_id: restaurant, type: 'percent', value: '15.00', active: true };
  action.status = 'applied';
  action.operations = [{entity:'promotions',kind:'update',id,label:'Desconto',values:{value:15},before:{value:10},after:{value:15}}];
  const result = await execute(restaurant,id,true);
  expect(result.status).toBe('undone');
  expect(calls.find(x=>x.sql.includes('UPDATE public.promotions'))?.params).toEqual([restaurant,id,10]);
});

test("Marketing apply and undo preserve independent order notification settings", async () => {
  const { DEFAULT_AUTOMATIONS } = await import("@/lib/services/crmRules");
  current = { restaurant_id: restaurant, automations: { ...structuredClone(DEFAULT_AUTOMATIONS), order_notifications_enabled: true } };
  const originalImpl = c.query.getMockImplementation()!;
  c.query.mockImplementation(async (sql: string, params: any[] = []) => {
    if (sql.includes("UPDATE public.whatsapp_bot_settings")) {
      calls.push({ sql, params });
      const incoming = JSON.parse(params[2]);
      current.automations = sql.includes("||") ? { ...current.automations, ...incoming } : incoming;
      return { rows: [structuredClone(current)], rowCount: 1 };
    }
    return originalImpl(sql, params);
  });
  try {
    const settings = { ...structuredClone(DEFAULT_AUTOMATIONS), cart: { ...DEFAULT_AUTOMATIONS.cart, message: "Nova mensagem" } };
    const proposal = await propose(restaurant, id, id, { title: "Editar Marketing", reason: "Revisão", operations: [
      { entity: "whatsapp_bot_settings", kind: "update", id: restaurant, values: { automations: settings } },
    ] });
    action.operations = proposal.operations;
    action = await execute(restaurant, id, false);
    expect(current.automations.order_notifications_enabled).toBe(true);
    current.automations.order_notifications_enabled = false;
    await execute(restaurant, id, true);
    expect(current.automations.order_notifications_enabled).toBe(false);
    expect(current.automations.cart.message).toBe(DEFAULT_AUTOMATIONS.cart.message);
  } finally { c.query.mockImplementation(originalImpl); }
});

test("vacation proposals check for changes and undo with SQL NULL without rewriting weekly hours", async () => {
  const period = { startDate: "2099-12-24", endDate: "2099-12-26" };
  current = { id: restaurant, vacation_period: null };
  action = await propose(restaurant, id, id, {
    title: "Programar férias", reason: "Recesso",
    operations: [{ entity: "restaurants", kind: "update", id: restaurant, values: { vacation_period: period } }],
  });
  expect(action.status).toBe("pending");
  expect(calls.some(x => x.sql.includes("UPDATE public.restaurants"))).toBe(false);
  action.status = "applying";
  current.vacation_period = period;
  await expect(execute(restaurant, id, false)).rejects.toThrow("registro mudou");
  current.vacation_period = null;
  const originalQuery = c.query.getMockImplementation()!;
  await c.query.withImplementation(async (sql, params = []) => {
    if (!sql.includes('SET "vacation_period"=')) return originalQuery(sql, params);
    expect(sql).not.toContain("availability_json");
    expect(sql).toContain("t.id=$1");
    expect(params.slice(0, 2)).toEqual([restaurant, restaurant]);
    current.vacation_period = params[2] === null ? null : JSON.parse(params[2]);
    return { rows: [structuredClone(current)] };
  }, async () => {
    action = await execute(restaurant, id, false);
    expect(current.vacation_period).toEqual(period);
    await execute(restaurant, id, true);
    expect(current.vacation_period).toBeNull();
    expect(c.query.mock.calls.some(([sql, params]) => sql.includes('SET "vacation_period"=') && params?.[2] === null)).toBe(true);
  });
});

test("item display schedules apply and undo through the existing proposal", async () => {
  const schedule = [{ days: [5], start: "18:00", end: "01:00" }];
  current.availability_schedule = null;
  action.operations[0] = {
    ...action.operations[0],
    values: { availability_schedule: schedule },
    before: { availability_schedule: null },
  };
  const originalQuery = c.query.getMockImplementation()!;
  await c.query.withImplementation(async (sql, params = []) => {
    if (!sql.includes('SET "availability_schedule"=')) return originalQuery(sql, params);
    calls.push({ sql, params });
    current.availability_schedule = params[2] === null ? null : JSON.parse(params[2]);
    return { rows: [structuredClone(current)] };
  }, async () => {
    action = await execute(restaurant, id, false);
    expect(action.status).toBe("applied");
    expect(current.availability_schedule).toEqual(schedule);
    await expect(execute(restaurant, id, true)).resolves.toMatchObject({ status: "undone" });
    expect(current.availability_schedule).toBeNull();
  });
});

test("extra loyalty rewards must belong to the restaurant and their complements to the selected item", async () => {
  const primary = "33333333-3333-4333-8333-333333333333";
  const extra = "44444444-4444-4444-8444-444444444444";
  const complement = "55555555-5555-4555-8555-555555555555";
  const originalQuery = c.query.getMockImplementation()!;
  let extraOwned = false;
  let complementMatches = false;
  const draft = {
    title: "Recompensa de fidelidade",
    reason: "Incluir um item na recompensa",
    operations: [{
      entity: "loyalty_programs",
      kind: "update",
      id,
      values: { additional_rewards: [{ item_id: extra, subitem_ids: [complement] }] },
    }],
  };

  await c.query.withImplementation(async (sql, params = []) => {
    if (sql.includes("SELECT t.* FROM public.loyalty_programs")) {
      return { rows: [{ restaurant_id: restaurant, id, active: true, goal_count: 5, reward_item_id: primary }] };
    }
    if (sql.includes("SELECT t.* FROM public.items")) {
      return { rows: params[0] === restaurant && (params[1] === primary || (params[1] === extra && extraOwned))
        ? [{ id: params[1], restaurant_id: restaurant }] : [] };
    }
    if (sql.startsWith("SELECT s.id FROM public.subitems")) {
      expect(params).toEqual([extra, [complement]]);
      return { rows: complementMatches ? [{ id: complement }] : [] };
    }
    return originalQuery(sql, params);
  }, async () => {
    await expect(propose(restaurant, id, id, draft)).rejects.toThrow("referência não pertence");
    extraOwned = true;
    await expect(propose(restaurant, id, id, draft)).rejects.toThrow("complementos devem pertencer");
    complementMatches = true;
    await expect(propose(restaurant, id, id, draft)).resolves.toMatchObject({
      status: "pending",
      operations: [{ values: draft.operations[0].values }],
    });
  });
});

test("loyalty validity and closure are scoped, reviewed, and only change the program configuration", async () => {
  const reward = "33333333-3333-4333-8333-333333333333";
  const originalQuery = c.query.getMockImplementation()!;
  const draft = (values: Record<string, unknown>) => ({
    title: "Fidelidade", reason: "Configuração solicitada", operations: [{ entity: "loyalty_programs", kind: "update", id, values }],
  });
  let pending = true;
  current = { id, restaurant_id: restaurant, active: true, closing: false, goal_count: 5, reward_item_id: reward, completion_expiry_days: 30, reward_expiry_days: 15 };

  await c.query.withImplementation(async (sql, params = []) => {
    if (sql.includes("SELECT t.* FROM public.loyalty_programs"))
      return { rows: params[0] === restaurant && params[1] === id ? [structuredClone(current)] : [] };
    if (sql.includes("SELECT t.* FROM public.items"))
      return { rows: params[0] === restaurant && params[1] === reward ? [{ id: reward, restaurant_id: restaurant }] : [] };
    if (sql.includes("AS pending")) return { rows: [{ pending }] };
    if (sql.startsWith("UPDATE public.loyalty_programs")) {
      calls.push({ sql, params });
      expect(params.slice(0, 2)).toEqual([restaurant, id]);
      for (const match of sql.matchAll(/"([a-z_]+)"=\$(\d+)/g)) current[match[1]] = params[Number(match[2]) - 1];
      return { rows: [structuredClone(current)] };
    }
    return originalQuery(sql, params);
  }, async () => {
    await expect(propose("55555555-5555-4555-8555-555555555555", id, id, draft({ reward_expiry_days: 7 }))).rejects.toThrow("Registro não encontrado");
    const expiry = await propose(restaurant, id, id, draft({ reward_expiry_days: null }));
    expect(expiry.operations[0].before).toEqual({ reward_expiry_days: 15 });
    expect(calls.some(call => call.sql.startsWith("UPDATE public.loyalty_programs"))).toBe(false);
    action = { ...action, ...expiry, status: "applying" };
    action = await execute(restaurant, id, false);
    expect(current).toMatchObject({ completion_expiry_days: 30, reward_expiry_days: null, active: true, closing: false });
    await execute(restaurant, id, true);
    expect(current.reward_expiry_days).toBe(15);

    await expect(propose(restaurant, id, id, draft({ active: false }))).rejects.toThrow("Escolha explicitamente");
    const gradual = await propose(restaurant, id, id, draft({ active: true, closing: true }));
    expect(gradual.operations[0].before).toEqual({ active: true, closing: false });
    action = { ...action, ...gradual, status: "applying" };
    pending = false;
    await expect(execute(restaurant, id, false)).rejects.toThrow("ciclos válidos");
    expect(current.closing).toBe(false);
    pending = true;
    action = await execute(restaurant, id, false);
    expect(current).toMatchObject({ active: true, closing: true });
    await execute(restaurant, id, true);
    expect(current).toMatchObject({ active: true, closing: false });

    const immediate = await propose(restaurant, id, id, draft({ active: false, closing: false }));
    action = { ...action, ...immediate, status: "applying" };
    action = await execute(restaurant, id, false);
    expect(current).toMatchObject({ active: false, closing: false });
    const reactivate = await propose(restaurant, id, id, draft({ active: true, closing: false }));
    action = { ...action, ...reactivate, status: "applying" };
    action = await execute(restaurant, id, false);
    expect(current).toMatchObject({ active: true, closing: false });
    expect(calls.some(call => /^(?:UPDATE|INSERT INTO|DELETE FROM) (?:public\.)?loyalty_(?:cycles|balances)/.test(call.sql))).toBe(false);
  });
});


test("individual review persists one applied row and bulk apply skips ignored and applied rows", async () => {
  const { reviewOperation } = await import("../actions");
  const other = "33333333-3333-4333-8333-333333333333";
  action.status = "pending";
  action.operations = [
    { ...action.operations[0], id },
    { ...action.operations[0], id: other, label: "Outro" },
    { ...action.operations[0], id: "44444444-4444-4444-8444-444444444444", label: "Terceiro" },
  ];
  action = await reviewOperation(restaurant, id, "apply", 0);
  expect(action.status).toBe("pending");
  expect(action.operations[0].review_status).toBe("applied");
  expect(action.operations[1].review_status).toBeUndefined();
  expect(calls.filter(x => x.sql.includes("UPDATE public.items")).map(x => x.params[1])).toEqual([id]);
  action = await reviewOperation(restaurant, id, "reject", 1);
  expect(action.operations[1].review_status).toBe("rejected");
  action.status = "applying";
  action = await execute(restaurant, id, false);
  expect(action.status).toBe("applied");
  expect(action.operations.map((op: any) => op.review_status)).toEqual(["applied", "rejected", "applied"]);
  expect(calls.filter(x => x.sql.includes("UPDATE public.items")).map(x => x.params[1])).toEqual([id, "44444444-4444-4444-8444-444444444444"]);
  current.price_cents = 999;
  action = await execute(restaurant, id, true);
  expect(action.status).toBe("undone");
  expect(action.operations.map((op: any) => op.review_status)).toEqual(["undone", "rejected", "undone"]);
});
test("individual rejection of all remaining rows preserves applied rows", async () => {
  const { reviewOperation } = await import("../actions");
  action.status = "pending";
  action.operations = [
    { ...action.operations[0], review_status: "applied", after: { price_cents: 999 } },
    { ...action.operations[0], id: "33333333-3333-4333-8333-333333333333" },
  ];
  action = await reviewOperation(restaurant, id, "reject");
  expect(action.status).toBe("applied");
  expect(action.operations.map((op: any) => op.review_status)).toEqual(["applied", "rejected"]);
  expect(calls.filter(x => x.sql.includes("UPDATE public.items"))).toHaveLength(0);
});
test("individual reviews enforce access and reject invalid or image indices", async () => {
  const { reviewOperation } = await import("../actions");
  action.status = "pending";
  action.operations.push({ ...action.operations[0], id: "33333333-3333-4333-8333-333333333333" });
  plus = false; used = true;
  await expect(reviewOperation(restaurant, id, "apply", 0)).rejects.toBeInstanceOf(IaPlusRequired);
  await expect(reviewOperation(restaurant, id, "reject", 2)).rejects.toThrow("Alteração inválida");
  action.image = { before: "a", after: "b" };
  await expect(reviewOperation(restaurant, id, "reject", 0)).rejects.toThrow("Alteração inválida");
  expect(calls.filter(x => x.sql.includes("UPDATE public.items"))).toHaveLength(0);
});


test("one conflicted operation rolls back without blocking another row", async () => {
  const { reviewOperation } = await import("../actions");
  action.status = "pending";
  action.operations.push({ ...action.operations[0], id: "33333333-3333-4333-8333-333333333333" });
  current.price_cents = 1200;
  await expect(reviewOperation(restaurant, id, "apply", 0)).rejects.toThrow("registro mudou");
  expect(calls.some(x => x.sql === "ROLLBACK TO SAVEPOINT ia_operation_review")).toBe(true);
  const saved = calls.find(x => x.sql.includes("UPDATE public.ia_vendas_actions"))!;
  expect(saved.params[2]).toBe("pending");
  action.operations = JSON.parse(saved.params[3]);
  expect(action.operations[0].review_attempts).toBe(1);
  expect(action.operations[1].review_attempts).toBeUndefined();
  current.price_cents = 1000;
  const result = await reviewOperation(restaurant, id, "apply", 1);
  expect(result.operations[1].review_status).toBe("applied");
  expect(result.operations[0].review_status).toBeUndefined();
});

test("menu appearance is scoped, reviewed before mutation and reversible", async () => {
  current = { id: restaurant, name: "Loja", dark_menu_enabled: false, menu_brand_color: null };
  const draft = {
    title: "Visual do cardápio",
    reason: "Pedido do dono",
    operations: [{
      entity: "restaurants", kind: "update", id: restaurant,
      values: { dark_menu_enabled: true, menu_brand_color: "#2563eb" },
    }],
  };
  plus = false;
  await expect(propose(restaurant, id, id, draft)).rejects.toMatchObject({ status: 402 });
  plus = true;
  const proposal = await propose(restaurant, id, id, draft);
  expect(proposal.operations[0].before).toEqual({ dark_menu_enabled: false, menu_brand_color: null });
  expect(calls.some(({ sql }) => sql.startsWith("UPDATE public.restaurants"))).toBe(false);
  expect(calls.find(({ sql }) => sql.includes("SELECT t.*"))?.params).toEqual([restaurant, restaurant]);

  action.operations = proposal.operations;
  plus = false;
  await expect(execute(restaurant, id, false)).rejects.toMatchObject({ status: 402 });
  plus = true;
  const applied = await execute(restaurant, id, false);
  expect(applied.operations[0].after).toEqual(draft.operations[0].values);
  current = { ...current, ...applied.operations[0].after };
  action = applied;
  await expect(execute(restaurant, id, true)).resolves.toMatchObject({ status: "undone" });
  expect(calls.filter(({ sql }) => sql.startsWith("UPDATE public.restaurants")).map(({ params }) => params))
    .toEqual([[restaurant, restaurant, true, "#2563eb"], [restaurant, restaurant, false, null]]);
});

const linkedDraft = () => ({
  title: "Criar combo completo", reason: "Produto e escolhas juntos",
  operations: [
    { entity: "items", kind: "create", create_ref: "combo", values: { category_id: id, name: "Combo", price_cents: 2000 } },
    { entity: "item_subcategories", kind: "create", create_ref: "bebida", parent_ref: "combo", values: { name: "Bebida", min_select: 0, max_select: 1 } },
    { entity: "subitems", kind: "create", parent_ref: "bebida", values: { name: "Suco", price_cents: 0 } },
  ],
});

const splitId = (index: number) => `33333333-3333-4333-8333-${String(index).padStart(12, "0")}`;
const descriptionEdits = (count: number) => Array.from({ length: count }, (_, index) => ({
  entity: "items", kind: "update", id: `44444444-4444-4444-8444-${String(index).padStart(12, "0")}`,
  values: { description: `Descrição ${index}` },
}));

test("oversized independent edits produce 20, 20 and 5 pending operations in one transaction", async () => {
  const operations = descriptionEdits(45);
  const draft = { title: "Melhorar descrições", reason: "Clareza", operations };
  await expect(propose(restaurant, id, id, draft)).rejects.toThrow("Proposta inválida");
  const proposals = await proposeSplit(restaurant, id, id, draft, splitId);
  expect(proposals.map(p => p.operations.length)).toEqual([20, 20, 5]);
  expect(proposals.map(p => p.title)).toEqual(["Melhorar descrições (1/3)", "Melhorar descrições (2/3)", "Melhorar descrições (3/3)"]);
  expect(proposals.flatMap(p => p.operations.map(o => o.id))).toEqual(operations.map(o => o.id));
  expect(proposals.every(p => p.status === "pending")).toBe(true);
  expect(withTransaction).toHaveBeenCalledTimes(1);
  expect(calls.filter(x => x.sql.startsWith("INSERT INTO public.ia_vendas_actions"))).toHaveLength(3);
  expect(calls.some(x => /^(UPDATE|INSERT INTO|DELETE FROM) public.items/.test(x.sql))).toBe(false);
});

test("split requests skip empty batches and preserve the actual remaining changes", async () => {
  const operations = descriptionEdits(21);
  for (const op of operations.slice(0, 20)) op.values.description = current.description;
  const result = await proposeSplit(restaurant, id, id, { title: "Descrições", reason: "Pedido", operations }, splitId);
  expect(result).toHaveLength(1);
  expect(result[0].operations.map(op => op.id)).toEqual([operations[20].id]);
  expect(result[0].title).toBe("Descrições");
});

test("linked product, group and option stay in the same proposal when they cross a split boundary", async () => {
  const draft = { ...linkedDraft(), operations: [...descriptionEdits(19), ...linkedDraft().operations] };
  const proposals = await proposeSplit(restaurant, id, id, draft, splitId);
  expect(proposals.map(p => p.operations.length)).toEqual([19, 3]);
  const [product, group, option] = proposals[1].operations;
  expect(group.values.item_id).toBe(product.id);
  expect(option.values.item_subcategory_id).toBe(group.id);
  expect(supportsIndividualReview(proposals[1])).toBe(false);
});

test("a linked creation exceeding the per-proposal limit is rejected without any proposal inserts", async () => {
  const draft = linkedDraft();
  draft.operations.push(...Array.from({ length: 18 }, (_, index) => ({
    entity: "subitems", kind: "create", parent_ref: "bebida", values: { name: `Opção ${index}`, price_cents: 0 },
  })));
  await expect(proposeSplit(restaurant, id, id, draft, splitId)).rejects.toThrow("máximo de 20 operações");
  expect(calls.some(x => x.sql.includes("INSERT INTO public.ia_vendas_actions"))).toBe(false);
});

test("a validation failure in a later batch leaves no earlier proposal saved", async () => {
  const operations = descriptionEdits(45);
  operations[44].values = { description: "x".repeat(100_000) };
  await expect(proposeSplit(restaurant, id, id, { title: "Descrições", reason: "Clareza", operations }, splitId)).rejects.toThrow();
  expect(calls.some(x => x.sql.includes("INSERT INTO public.ia_vendas_actions"))).toBe(false);
});

test("split proposals respect the existing action allowance before inserting any batch", async () => {
  const originalQuery = c.query.getMockImplementation()!;
  await c.query.withImplementation(async (sql, params = []) => {
    if (sql.includes("count(*) n")) return { rows: [{ n: 14 }] };
    return originalQuery(sql, params);
  }, async () => {
    await expect(proposeSplit(restaurant, id, id, { title: "Descrições", reason: "Clareza", operations: descriptionEdits(45) }, splitId)).rejects.toThrow("Revise as propostas");
    expect(calls.some(x => x.sql.includes("INSERT INTO public.ia_vendas_actions"))).toBe(false);
  });
});

test("replaying a split proposal returns the original cards in order without duplicates", async () => {
  const originalQuery = c.query.getMockImplementation()!;
  const saved: any[] = [];
  await c.query.withImplementation(async (sql, params = []) => {
    if (sql.includes("SELECT * FROM public.ia_vendas_actions") && sql.includes("id=ANY")) return { rows: [...saved].reverse() };
    const result = await originalQuery(sql, params);
    if (sql.includes("INSERT INTO public.ia_vendas_actions")) saved.push(result.rows[0]);
    return result;
  }, async () => {
    const draft = { title: "Descrições", reason: "Clareza", operations: descriptionEdits(45) };
    const first = await proposeSplit(restaurant, id, id, draft, splitId);
    const replay = await proposeSplit(restaurant, id, id, draft, splitId);
    expect(replay).toEqual(first);
    expect(saved).toHaveLength(3);
  });
});

test("linked product, group and option are resolved, approved and undone in dependency order", async () => {
  const originalQuery = c.query.getMockImplementation()!;
  const rows = new Map<string, any>([[`categories:${id}`, { id, restaurant_id: restaurant }]]);
  const writes: string[] = [];
  await c.query.withImplementation(async (sql, params = []) => {
    const read = sql.match(/^SELECT t\.\* FROM public\.(\w+) t WHERE/);
    if (read) {
      const record = rows.get(`${read[1]}:${params[1]}`);
      return { rows: record ? [structuredClone(record)] : [], rowCount: record ? 1 : 0 };
    }
    const insert = sql.match(/^INSERT INTO public\.(items|item_subcategories|subitems) \(([^)]+)\)/);
    if (insert) {
      const record = Object.fromEntries(insert[2].split(",").map((field, index) => [field.replace(/"/g, ""), params[index]]));
      rows.set(`${insert[1]}:${record.id}`, record);
      writes.push("create:" + insert[1]);
      return { rows: [record] };
    }
    const del = sql.match(/^DELETE FROM public\.(items|item_subcategories|subitems) /);
    if (del) {
      rows.delete(`${del[1]}:${params[1]}`);
      writes.push("delete:" + del[1]);
      return { rows: [], rowCount: 1 };
    }
    return originalQuery(sql, params);
  }, async () => {
    const proposal = await propose(restaurant, id, id, linkedDraft());
    expect(writes).toEqual([]);
    expect(proposal.operations[1].values.item_id).toBe(proposal.operations[0].id);
    expect(proposal.operations[2].values.item_subcategory_id).toBe(proposal.operations[1].id);
    expect(proposal.operations[1].values.min_select).toBe(0);
    expect(supportsIndividualReview(proposal)).toBe(false);
    action = { ...action, ...proposal, status: "pending" };
    await expect(reviewOperation(restaurant, id, "apply", 1)).rejects.toThrow("Alteração inválida");
    action.status = "applying";
    action = await execute(restaurant, id, false);
    expect(action.status).toBe("applied");
    expect(writes).toEqual(["create:items", "create:item_subcategories", "create:subitems"]);
    action = await execute(restaurant, id, true);
    expect(action.status).toBe("undone");
    expect(writes.slice(3)).toEqual(["delete:subitems", "delete:item_subcategories", "delete:items"]);
    expect(rows.size).toBe(1);
  });
});

test.each(["missing", "wrong_type", "duplicate", "conflicting_id"])("rejects unsafe linked creation: %s", async mode => {
  const draft = linkedDraft();
  if (mode === "missing") draft.operations[1].parent_ref = "unknown";
  if (mode === "wrong_type") draft.operations[2].parent_ref = "combo";
  if (mode === "duplicate") draft.operations[1].create_ref = "combo";
  if (mode === "conflicting_id") Object.assign(draft.operations[1].values, { item_id: id });
  await expect(propose(restaurant, id, id, draft)).rejects.toThrow(/Referência de criação/);
  expect(calls.some(x => x.sql.includes("INSERT INTO public.ia_vendas_actions"))).toBe(false);
});

test("store settings are coupled at review, applied together and restored including the previous map point", async () => {
  const point = { latitude: -22.91, longitude: -47.06 };
  (query as jest.Mock).mockResolvedValueOnce({ rows: [{ address: { street: "Antiga" } }] });
  const geocode = jest.spyOn(geocoding, "fetchCoordinates").mockResolvedValue(point);
  const address = { street: "Rua A", number: "15", neighborhood: "Centro", city: "Campinas", state: "SP", cep: "13010-000" };
  const settings = {
    small_city_mode_enabled: true, delivery_disabled: true, auto_accept_orders: true,
    vitrine_enabled: true, preorder_only: true, preorder_min_days: 2, address,
  };
  const original = {
    small_city_mode_enabled: false, delivery_fee_mode: "radius", delivery_disabled: false,
    auto_accept_orders: false, vitrine_enabled: false, preorder_only: false, preorder_min_days: 0,
    allow_future_order_scheduling: false, preorder_availability_json: null,
    address: { street: "Antiga" }, latitude: "-22.92", longitude: "-47.07",
  };
  current = { id: restaurant, ...original, availability_json: { "1": [{ open: "09:00", close: "17:00" }] } };
  const draft = (values: object) => ({
    title: "Configurar loja", reason: "Pedido da loja",
    operations: [{ entity: "restaurants", kind: "update", id: restaurant, values }],
  });
  try {
    await expect(propose(restaurant, id, id, draft({ address: { ...address, latitude: 0 } }))).rejects.toThrow("endereço");
    await expect(propose(restaurant, id, id, draft({ preorder_min_days: 60 }))).rejects.toThrow("59");
    await expect(propose(restaurant, id, id, draft({ small_city_mode_enabled: true, delivery_fee_mode: "radius" }))).rejects.toThrow("bairro");
    const proposal = await propose(restaurant, id, id, draft(settings));
    expect(geocode).toHaveBeenCalledTimes(1);
    expect(proposal.operations[0].before).toEqual(original);
    expect(proposal.operations[0].values).toEqual({
      ...settings, delivery_fee_mode: "neighborhood", allow_future_order_scheduling: true,
      preorder_availability_json: current.availability_json,
    });
    expect(calls.find(call => call.sql.includes("INSERT INTO public.ia_vendas_actions"))?.params[4]).toContain("Pix Online");
    expect(calls.some(call => call.sql.startsWith("UPDATE public.restaurants"))).toBe(false);
    action.operations = proposal.operations;
    action = await execute(restaurant, id, false);
    expect(action.operations[0].after).toEqual({ ...proposal.operations[0].values, ...point, address: { ...address, ...point } });
    current = { ...current, ...action.operations[0].after };
    await expect(execute(restaurant, id, true)).resolves.toMatchObject({ status: "undone" });
    expect(calls.filter(call => call.sql.startsWith("UPDATE public.restaurants")).at(-1)?.params)
      .toEqual([restaurant, restaurant, ...Object.values(proposal.operations[0].before!).map(value =>
        value && typeof value === "object" ? JSON.stringify(value) : value)]);
  } finally {
    geocode.mockRestore();
  }
});
