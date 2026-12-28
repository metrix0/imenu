import { after } from "next/server";
import { notifyOrderReady } from "@/lib/push/server";
jest.mock("next/server", () => ({ ...jest.requireActual("next/server"), after: jest.fn() }));
jest.mock("@/lib/push/server", () => ({ notifyOrderReady: jest.fn() }));
import { POST } from "./route";
import { query, withTransaction } from "@/lib/database/sql";
import { createMercadoPagoPixCharge } from "@/lib/payments/mercadoPagoPix";
import { requireRestaurantOwner, RestaurantOwnerAuthError } from "@/lib/auth/restaurantOwner";
import { deliveryFiscalEnvironment } from "@/lib/nfce/service";
import { readFiscalRecipient } from "@/lib/nfce/sefaz";
import type { AutomaticPromotion } from "@/lib/promotions/automatic";
import type { ServiceFeeConfiguration } from "@/lib/menu/serviceFee";

jest.mock("@/lib/database/sql", () => ({
  query: jest.fn(),
  withTransaction: jest.fn(),
}));
jest.mock("@/lib/payments/mercadoPagoPix", () => ({ createMercadoPagoPixCharge: jest.fn() }));
jest.mock("@/lib/nfce/service", () => ({ deliveryFiscalEnvironment: jest.fn() }));
jest.mock("@/lib/auth/restaurantOwner", () => ({
  ...jest.requireActual("@/lib/auth/restaurantOwner"),
  requireRestaurantOwner: jest.fn(),
}));

const restaurantId = "30000000-0000-4000-8000-000000000001";
const itemId = "10000000-0000-4000-8000-000000000001";
const tableId = "40000000-0000-4000-8000-000000000001";
const orderId = "50000000-0000-4000-8000-000000000001";
const offer: AutomaticPromotion = {
  id: "20000000-0000-4000-8000-000000000001",
  name: "Especial",
  active: true,
  show_on_menu: true,
  delivery: true,
  mesa: true,
  allow_coupon: false,
  rules: [],
  benefits: [{ type: "fixed", cents: 500 }, { type: "delivery" }],
};
const body = {
  restaurantId,
  customer_name: "Cliente de teste",
  customer_phone: "11999990000",
  items: [
    {
      base_item_id: itemId,
      name: "Produto",
      qty: 1,
      unit_price_cents: 5000,
      total_cents: 5000,
      selectedSubitems: [],
    },
  ],
  delivery_fee_cents: 800,
  paymentMethod: "dinheiro",
  is_delivery: "entrega",
};
let offers: AutomaticPromotion[];
let stock: number;
let activeProductPromotion: { type: "percent" | "fixed"; value: number } | null;
let giftProductEnabled: boolean;
const giftId = "10000000-0000-4000-8000-000000000002";
let insert: any[] | null;
let writes: string[];
let transactions: string[];
let client: { query: jest.Mock };
let loyaltyBalance: boolean;
let allowedPaymentMethods: string[];
let serviceFeeSettings: Partial<ServiceFeeConfiguration> | null;

beforeEach(() => {
  jest.mocked(deliveryFiscalEnvironment).mockReset().mockResolvedValue(null);
  (after as jest.Mock).mockReset();
  (notifyOrderReady as jest.Mock).mockReset();
  (requireRestaurantOwner as jest.Mock).mockReset().mockResolvedValue({});
  offers = [offer];
  stock = 10;
  activeProductPromotion = null;
  giftProductEnabled = false;
  loyaltyBalance = false;
  allowedPaymentMethods = ["pix", "dinheiro", "trazer-maquininha"];
  serviceFeeSettings = null;
  insert = null;
  writes = [];
  transactions = [];
  jest.spyOn(console, "error").mockImplementation(() => undefined);
  (query as jest.Mock).mockResolvedValue({ rows: [], rowCount: 1 });
  (createMercadoPagoPixCharge as jest.Mock).mockResolvedValue({
    id: "payment-test",
    qrCodeBase64: null,
    qrCodeText: "test",
  });
  client = {
    query: jest.fn(async (sql: string, values: any[]) => {
      if (/INSERT|UPDATE/.test(sql) && !sql.includes("FOR UPDATE"))
        writes.push(sql);
      if (sql.includes("SELECT url_slug, automatic_promotions"))
        return { rows: [{ url_slug: "teste", automatic_promotions: offers, allowed_payment_methods: allowedPaymentMethods, service_fee_settings: serviceFeeSettings }] };
      if (sql.includes("LEFT JOIN promotions"))
        return {
          rows: [
            { id: itemId, name: "Produto", price_cents: 5000, is_available: true, promotion: activeProductPromotion },
            ...(giftProductEnabled ? [{ id: giftId, name: "Brinde", price_cents: 1200, is_available: true }] : []),
          ],
        };
      if (sql.includes("FROM promotions p"))
        return { rows: activeProductPromotion ? [{ item_id: itemId, ...activeProductPromotion }] : [] };
      if (sql.includes("FROM public.restaurant_tables AS table_entry"))
        return { rows: [{ id: tableId, name: "Mesa 1" }] };
      if (/FROM items\s+WHERE id/.test(sql))
        return {
          rows: [
            {
              id: values?.[0] === giftId ? giftId : itemId,
              restaurant_id: restaurantId,
              name: values?.[0] === giftId ? "Brinde" : "Produto",
              is_available: true,
              stock_enabled: true,
              stock_quantity: stock,
            },
          ],
        };
      if (sql.includes("FROM loyalty_balances") && loyaltyBalance)
        return { rows: [{ customer_phone: body.customer_phone }] };
      if (sql.includes("UPDATE loyalty_balances") && loyaltyBalance)
        return { rows: [{ current_count: 0 }] };
      if (sql.includes("INSERT INTO orders")) {
        insert = values;
        return { rows: [{ id: orderId }] };
      }
      if (sql.includes("INSERT INTO order_items"))
        return { rows: [{ id: "order-item-test" }] };
      if (/SELECT\s+id,\s+restaurant_id,\s+customer_phone/.test(sql))
        return {
          rows: [
            {
              id: orderId,
              restaurant_id: restaurantId,
              status: "pending_online_payment",
              payment_ref: null,
              loyalty_points_used: 0,
            },
          ],
        };
      if (sql.includes("SELECT item_id, quantity"))
        return { rows: [{ item_id: itemId, quantity: 1 }] };
      return { rows: [], rowCount: 1 };
    }),
  };
  (withTransaction as jest.Mock).mockImplementation(async (fn) => {
    try {
      const result = await fn(client);
      transactions.push("commit");
      return result;
    } catch (error) {
      transactions.push("rollback");
      throw error;
    }
  });
});
afterEach(() => jest.restoreAllMocks());

const send = (patch: Record<string, any> = {}, headers: Record<string, string> = {}) =>
  POST(
    new Request("https://preview.imenuapp.com.br/api/orders", {
      method: "POST",
      body: JSON.stringify({ ...body, ...patch }),
      headers: { "Content-Type": "application/json", ...headers },
    }),
  );
const saved = () => insert as unknown as any[];

describe("service fee", () => {
  beforeEach(() => {
    serviceFeeSettings = { channels: ["entrega", "mesa", "retirada"], percentages: [10, 20] };
  });

  it("charges Pix on the discounted delivery order and saves the selected fee separately", async () => {
    const response = await send({
      paymentMethod: "pix",
      service_fee_percentage: 10,
      expected_service_fee_cents: 450,
      expected_promotion: { id: offer.id, total_cents: 4500 },
    });
    expect(response.status).toBe(200);
    expect(saved()[4]).toBe(4950);
    expect(saved().slice(20)).toEqual([10, 450]);
    expect(createMercadoPagoPixCharge).toHaveBeenCalledWith(expect.objectContaining({ amount: 49.5 }));
  });

  it("preserves the delivery charge outside the service fee base", async () => {
    offers = [];
    const response = await send({ service_fee_percentage: 20, expected_service_fee_cents: 1000 });
    expect(response.status).toBe(200);
    expect(saved()[4]).toBe(6800);
    expect(saved().slice(20)).toEqual([20, 1000]);
  });

  test.each(["mesa", "retirada"])("applies the opted-in fee to %s without delivery", async is_delivery => {
    const response = await send({
      is_delivery, ...(is_delivery === "mesa" ? { table_token: tableId, table_id: tableId, paymentMethod: null } : {}),
      service_fee_percentage: 10, expected_service_fee_cents: 450,
    });
    expect(response.status).toBe(200);
    expect(saved()[3]).toBe(0);
    expect(saved()[4]).toBe(4950);
    expect(saved().slice(20)).toEqual([10, 450]);
  });

  it("leaves the total alone when no fee is selected", async () => {
    expect((await send()).status).toBe(200);
    expect(saved()[4]).toBe(4500);
    expect(saved().slice(20)).toEqual([null, null]);
  });

  test.each(["mesa", "entrega", "retirada"] as const)("requires a rate only on the configured %s menu", async is_delivery => {
    serviceFeeSettings = { enabled: true, required: true, channels: [is_delivery], percentages: [10, 20] };
    const destination = {
      is_delivery, ...(is_delivery === "mesa" ? { table_token: tableId, table_id: tableId, paymentMethod: null } : {}),
    };
    const missing = await send(destination);
    expect(missing.status).toBe(409);
    expect(await missing.json()).toMatchObject({ error: "Selecione uma taxa de serviço para confirmar o pedido." });
    expect(insert).toBeNull();
    expect(createMercadoPagoPixCharge).not.toHaveBeenCalled();

    expect((await send({ ...destination, service_fee_percentage: 10, expected_service_fee_cents: 450 })).status).toBe(200);
    expect(saved()[4]).toBe(4950);
    expect(saved().slice(20)).toEqual([10, 450]);

    const otherDestination = is_delivery === "retirada" ? "entrega" : "retirada";
    expect((await send({ is_delivery: otherDestination })).status).toBe(200);
    expect(saved().slice(20)).toEqual([null, null]);
  });

  test.each([[20, "entrega", 1], [15, "entrega", 675], [10, "retirada", 450]])(
    "rejects an unconfirmed fee for %s%%, %s, quoted as %s cents",
    async (percentage, destination, cents) => {
      serviceFeeSettings = { channels: ["entrega"], percentages: [10, 20] };
      const response = await send({ is_delivery: destination, service_fee_percentage: percentage, expected_service_fee_cents: cents });
      expect(response.status).toBe(409);
      expect(insert).toBeNull();
      expect(createMercadoPagoPixCharge).not.toHaveBeenCalled();
    },
  );
});

describe("fiscal CPF for web delivery", () => {
  const previousEnv = process.env.NFCE_ENV, previousKey = process.env.NFCE_KEY;
  beforeEach(() => {
    process.env.NFCE_ENV = "homologacao";
    process.env.NFCE_KEY = "a".repeat(64);
    jest.mocked(deliveryFiscalEnvironment).mockResolvedValue(2);
  });
  afterEach(() => {
    if (previousEnv === undefined) delete process.env.NFCE_ENV;
    else process.env.NFCE_ENV = previousEnv;
    if (previousKey === undefined) delete process.env.NFCE_KEY;
    else process.env.NFCE_KEY = previousKey;
  });

  test.each([undefined, "111.111.111-11", "529.982.247-24"])("rejects missing or invalid CPF %s before writing the order", async recipient_cpf => {
    const response = await send({ recipient_cpf });
    expect(response.status).toBe(409);
    expect(await response.json()).toMatchObject({ fiscal_cpf_required: true });
    expect(insert).toBeNull();
  });

  it("stores the CPF encrypted with the order in its transaction", async () => {
    const response = await send({ recipient_cpf: "529.982.247-25", customer_address_details: { rua: "Rua A", numero: "10", cidade: "Limeira", estado: "SP" } });
    expect(response.status).toBe(200);
    const detailSave = client.query.mock.calls.find(([sql]) => sql.includes("recipient_cpf_encrypted"));
    expect(detailSave?.[1].slice(0, 2)).toEqual([restaurantId, orderId]);
    const encrypted = detailSave?.[1][2];
    expect(encrypted).not.toContain("52998224725");
    expect(readFiscalRecipient(restaurantId, orderId, 2, encrypted)).toEqual({ cpf: "52998224725", city: "Limeira", state: "SP" });
    expect(() => readFiscalRecipient(restaurantId, "other-order", 2, encrypted)).toThrow();
    expect(() => readFiscalRecipient(restaurantId, orderId, 1, encrypted)).toThrow();
    expect(transactions[0]).toBe("commit");
    expect(JSON.stringify(await response.json())).not.toContain("52998224725");
  });

  test.each([false, true])("an order that does not require CPF ignores a submitted value (pickup=%s)", async pickup => {
    if (!pickup) jest.mocked(deliveryFiscalEnvironment).mockResolvedValue(null);
    const response = await send({ recipient_cpf: "529.982.247-25", ...(pickup ? { is_delivery: "retirada" } : {}) });
    expect(response.status).toBe(200);
    expect(writes.some(sql => sql.includes("recipient_cpf_encrypted"))).toBe(false);
  });
});

const enablePreorders = () => {
  (query as jest.Mock).mockImplementation(async (sql: string) =>
    sql.includes("SELECT preorder_only, preorder_availability_json")
      ? { rows: [{ preorder_only: true, delivery_disabled: false, delivery_fee_mode: "neighborhood" }] }
      : { rows: [], rowCount: 1 },
  );
};

it("rejects a delivery checkout without registered distance ranges", async () => {
  (query as jest.Mock).mockImplementation(async (sql: string) =>
    sql.includes("SELECT preorder_only, preorder_availability_json")
      ? { rows: [{ delivery_disabled: false, delivery_fee_mode: "radius", delivery_fee_json: [] }] }
      : { rows: [], rowCount: 1 },
  );
  const response = await send();
  expect(response.status).toBe(409);
  expect((await response.json()).error).toBe("O restaurante não tem faixas de entrega cadastradas.");
  expect(insert).toBeNull();
  expect(writes).toEqual([]);
});

it("rejects immediate and scheduled customer orders on vacation dates", async () => {
  jest.useFakeTimers().setSystemTime(new Date("2026-11-20T13:00:00-03:00"));
  try {
    (query as jest.Mock).mockImplementation(async (sql: string) =>
      sql.includes("SELECT preorder_only, preorder_availability_json")
        ? { rows: [{
            delivery_fee_mode: "radius", delivery_fee_json: [{ time_minutes: 30 }],
            vacation_period: { startDate: "2026-11-20", endDate: "2026-11-25" },
          }] }
        : { rows: [], rowCount: 1 },
    );
    expect((await send()).status).toBe(409);
    const scheduled = await send({ scheduled_for: "2026-11-25T13:00:00-03:00" });
    expect(scheduled.status).toBe(409);
    expect((await scheduled.json()).error).toMatch(/férias/);
    expect(insert).toBeNull();
  } finally {
    jest.useRealTimers();
  }
});

it("rejects a same-day slot before the maximum delivery time while the store is open", async () => {
  jest.useFakeTimers().setSystemTime(new Date("2026-11-20T13:00:00-03:00"));
  try {
    (query as jest.Mock).mockImplementation(async (sql: string) =>
      sql.includes("SELECT preorder_only, preorder_availability_json")
        ? { rows: [{
            availability_json: { 5: [{ open: "12:00", close: "18:00" }] },
            delivery_fee_mode: "radius",
            delivery_fee_json: [{ time_minutes: 30 }, { time_minutes: 60 }],
          }] }
        : { rows: [], rowCount: 1 },
    );
    const response = await send({
      scheduled_for: "2026-11-20T13:45:00-03:00",
      delivery_time_minutes: 30,
    });
    expect(response.status).toBe(400);
    expect((await response.json()).error).toMatch(/prazo máximo de entrega/);
    expect(transactions).toEqual([]);
    expect(writes).toEqual([]);
  } finally {
    jest.useRealTimers();
  }
});

it("requires a schedule for customer checkout in preorder-only mode", async () => {
  enablePreorders();
  const response = await send();
  expect(response.status).toBe(400);
  expect((await response.json()).error).toMatch(/agendar/);
  expect(requireRestaurantOwner).not.toHaveBeenCalled();
  expect(insert).toBeNull();
});

it("allows an unscheduled manual order for the authenticated restaurant owner", async () => {
  enablePreorders();
  const response = await send({ panel_order: true }, { Authorization: "Bearer owner-token" });
  expect(response.status).toBe(200);
  expect(requireRestaurantOwner).toHaveBeenCalledWith(expect.any(Request), restaurantId);
  expect(insert).not.toBeNull();
  expect(saved()[11]).toBe("entrega");
});

it.each([undefined, null, "invalido"])(
  "rejects a manual order with an invalid destination (%s)",
  async (is_delivery) => {
    const response = await send(
      { panel_order: true, is_delivery },
      { Authorization: "Bearer owner-token" },
    );
    expect(response.status).toBe(400);
    expect((await response.json()).error).toMatch(/destino válido/);
    expect(insert).toBeNull();
    expect(writes).toEqual([]);
  },
);

it("authenticates Balcão orders even if the panel flag is omitted", async () => {
  (requireRestaurantOwner as jest.Mock).mockRejectedValueOnce(
    new RestaurantOwnerAuthError("Não autenticado.", 401),
  );
  const response = await send({ is_delivery: "balcao", paymentMethod: "pix" });
  expect(response.status).toBe(401);
  expect(requireRestaurantOwner).toHaveBeenCalledWith(expect.any(Request), restaurantId);
  expect(insert).toBeNull();
  expect(writes).toEqual([]);
  expect(createMercadoPagoPixCharge).not.toHaveBeenCalled();
});

it("rejects an authenticated Balcão request without the panel flag", async () => {
  const response = await send(
    { is_delivery: "balcao", paymentMethod: "pix-entrega" },
    { Authorization: "Bearer owner-token" },
  );
  expect(response.status).toBe(400);
  expect((await response.json()).error).toMatch(/pelo painel/);
  expect(requireRestaurantOwner).toHaveBeenCalledWith(expect.any(Request), restaurantId);
  expect(insert).toBeNull();
  expect(createMercadoPagoPixCharge).not.toHaveBeenCalled();
});

it.each(["pix", "invalid-method"])(
  "rejects %s at Balcão before creating a charge or order",
  async (paymentMethod) => {
    const response = await send(
      { panel_order: true, is_delivery: "balcao", paymentMethod },
      { Authorization: "Bearer owner-token" },
    );
    expect(response.status).toBe(400);
    expect((await response.json()).error).toMatch(/cartão ou Pix/);
    expect(insert).toBeNull();
    expect(writes).toEqual([]);
    expect(createMercadoPagoPixCharge).not.toHaveBeenCalled();
  },
);

it.each(["pix-entrega", "dinheiro", "trazer-maquininha", "credito-entrega", "debito-entrega"])(
  "allows a Balcão order with the valid offline payment %s",
  async (paymentMethod) => {
    const response = await send(
      { panel_order: true, is_delivery: "balcao", paymentMethod },
      { Authorization: "Bearer owner-token" },
    );
    expect(response.status).toBe(200);
    expect(requireRestaurantOwner).toHaveBeenCalledWith(expect.any(Request), restaurantId);
    expect(saved()[1]).toBe("pending_physical_payment");
    expect(saved()[10]).toBe(paymentMethod);
    expect(saved()[11]).toBe("balcao");
    expect(createMercadoPagoPixCharge).not.toHaveBeenCalled();
  },
);

it.each(["credito-entrega", "debito-entrega"])(
  "accepts %s as a physical payment for a restaurant using the legacy card setting",
  async (paymentMethod) => {
    const response = await send({ paymentMethod });
    expect(response.status).toBe(200);
    expect(saved()[1]).toBe("pending_physical_payment");
    expect(saved()[10]).toBe(paymentMethod);
    expect(createMercadoPagoPixCharge).not.toHaveBeenCalled();
  },
);

it.each([
  ["credito-entrega", "debito-entrega"],
  ["debito-entrega", "credito-entrega"],
  ["credito-entrega", "trazer-maquininha"],
  ["dinheiro", "debito-entrega"],
])("rejects %s's unconfigured checkout payment %s without inserting an order", async (enabled, paymentMethod) => {
  allowedPaymentMethods = [enabled];
  const response = await send({ paymentMethod });
  expect(response.status).toBe(409);
  expect(insert).toBeNull();
  expect(writes).toEqual([]);
  expect(createMercadoPagoPixCharge).not.toHaveBeenCalled();
});

it("rejects a manual-order flag without owner authentication", async () => {
  enablePreorders();
  (requireRestaurantOwner as jest.Mock).mockRejectedValueOnce(
    new RestaurantOwnerAuthError("Não autenticado.", 401),
  );
  const response = await send({ panel_order: true });
  expect(response.status).toBe(401);
  expect(insert).toBeNull();
});

it("rejects a manual order for another restaurant", async () => {
  enablePreorders();
  (requireRestaurantOwner as jest.Mock).mockRejectedValueOnce(
    new RestaurantOwnerAuthError("Acesso negado.", 403),
  );
  const response = await send({ panel_order: true }, { Authorization: "Bearer non-owner-token" });
  expect(response.status).toBe(403);
  expect(insert).toBeNull();
});

it("reprices panel orders with current individual product promotions", async () => {
  offers = [];
  activeProductPromotion = { type: "percent", value: 20 };
  const response = await send({
    panel_order: true,
    expected_promotion: { id: null, total_cents: 4800 },
  });
  expect(response.status).toBe(200);
  expect(saved()[2]).toBe(4000);
  expect(saved()[4]).toBe(4800);
});

it("charges every unit at the fixed product promotional price in manual orders", async () => {
  offers = [];
  activeProductPromotion = { type: "fixed", value: 750 };
  const response = await send({
    panel_order: true,
    delivery_fee_cents: 500,
    expected_promotion: { id: null, total_cents: 4460 },
    items: [{ ...body.items[0], qty: 4, unit_price_cents: 1740, total_cents: 6960 }],
  });
  expect(response.status).toBe(200);
  expect(saved()[2]).toBe(3960);
  expect(saved()[4]).toBe(4460);
  const itemWrite = client.query.mock.calls.find(([sql]) => String(sql).includes("INSERT INTO order_items"));
  expect(itemWrite?.[1][3]).toBe(990);
  expect(itemWrite?.[1][6]).toBe(3960);
});

it("creates a panel order with a real free-product promotion line", async () => {
  giftProductEnabled = true;
  offers = [{ ...offer, benefits: [{ type: "product", item_id: giftId, quantity: 1 }] }];
  const response = await send({
    panel_order: true,
    expected_promotion: { id: offer.id, total_cents: 5800 },
    items: [...body.items, {
      base_item_id: giftId,
      name: "Brinde",
      qty: 1,
      unit_price_cents: 1200,
      total_cents: 0,
      selectedSubitems: [],
      automatic_promotion_id: offer.id,
    }],
  });
  expect(response.status).toBe(200);
  expect(saved()[4]).toBe(5800);
  expect(writes.filter(sql => sql.includes("INSERT INTO order_items"))).toHaveLength(2);
});

it("rejects a gift promotion when the panel omits its free product", async () => {
  giftProductEnabled = true;
  offers = [{ ...offer, benefits: [{ type: "product", item_id: giftId, quantity: 1 }] }];
  const response = await send({
    panel_order: true,
    paymentMethod: "pix",
    expected_promotion: { id: offer.id, total_cents: 5800 },
  });
  expect(response.status).toBe(409);
  expect((await response.json()).error).toMatch(/item grátis/);
  expect(insert).toBeNull();
  expect(writes).toEqual([]);
  expect(transactions).toEqual(["rollback"]);
  expect(createMercadoPagoPixCharge).not.toHaveBeenCalled();
});

it("preserves orders with no automatic promotion", async () => {
  offers = [];
  const response = await send();
  expect(response.status).toBe(200);
  expect(saved().slice(1, 5)).toEqual([
    "pending_physical_payment",
    5000,
    800,
    5800,
  ]);
  expect(saved()[15]).toBeNull();
  expect(saved()[18]).toBeNull();
  expect(transactions).toEqual(["commit"]);
  expect(createMercadoPagoPixCharge).not.toHaveBeenCalled();
});

it("stores the total discount in the printer-compatible field and preserves the breakdown", async () => {
  const response = await send({
    expected_promotion: { id: offer.id, total_cents: 4500 },
  });
  expect(response.status).toBe(200);
  expect(saved()[2]).toBe(5000);
  expect(saved()[3]).toBe(800);
  expect(saved()[4]).toBe(4500);
  expect(saved()[15]).toBe(1300);
  expect(JSON.parse(saved()[18])).toMatchObject({
    name: "Especial",
    discount_cents: 1300,
  });
  expect(saved()[2] + saved()[3] - saved()[15]).toBe(saved()[4]);
  expect(writes.some((sql) => sql.includes("stock_quantity"))).toBe(true);
});

it("uses the public origin for PIX webhooks behind the VPS proxy", async () => {
  const previous = process.env.NEXT_PUBLIC_BASE_URL;
  process.env.NEXT_PUBLIC_BASE_URL = "https://www.imenuapp.com.br";
  try {
    expect((await send({ paymentMethod: "pix" })).status).toBe(200);
    expect(createMercadoPagoPixCharge).toHaveBeenCalledWith(
      expect.objectContaining({
        notificationUrl: "https://www.imenuapp.com.br/api/webhooks/mercadopago",
      }),
    );
  } finally {
    if (previous === undefined) delete process.env.NEXT_PUBLIC_BASE_URL;
    else process.env.NEXT_PUBLIC_BASE_URL = previous;
  }
});

it("charges PIX using the final server total", async () => {
  const response = await send({ paymentMethod: "pix" });
  expect(response.status).toBe(200);
  expect(saved()[1]).toBe("pending_online_payment");
  expect(createMercadoPagoPixCharge).toHaveBeenCalledWith(
    expect.objectContaining({ amount: 45, externalReference: orderId }),
  );
});

it("accepts an applied everyday delivery promotion with a zero fee and preserves the charged total", async () => {
  offers = [
    {
      ...offer,
      rules: [{ type: "weekdays", days: [0, 1, 2, 3, 4, 5, 6] }],
      benefits: [{ type: "delivery" }],
    },
  ];
  const response = await send({
    delivery_fee_cents: 0,
    paymentMethod: "pix",
    expected_promotion: { id: offer.id, total_cents: 5000 },
  });
  expect(response.status).toBe(200);
  expect(saved()[2]).toBe(5000);
  expect(saved()[3]).toBe(0);
  expect(saved()[4]).toBe(5000);
  expect(saved()[15]).toBeNull();
  expect(JSON.parse(saved()[18])).toMatchObject({
    id: offer.id,
    discount_cents: 0,
  });
  expect(createMercadoPagoPixCharge).toHaveBeenCalledWith(
    expect.objectContaining({ amount: 50 }),
  );
});

it("does not create a PIX charge for a fully free order", async () => {
  offers = [
    {
      ...offer,
      benefits: [{ type: "percent", value: 100 }, { type: "delivery" }],
    },
  ];
  expect((await send({ paymentMethod: "pix" })).status).toBe(200);
  expect(saved()[4]).toBe(0);
  expect(saved()[1]).toBe("pending_physical_payment");
  expect(createMercadoPagoPixCharge).not.toHaveBeenCalled();
});

it("handles Mesa independently without delivery, coupon or PIX", async () => {
  const response = await send({
    is_delivery: "mesa",
    table_token: tableId,
    table_id: tableId,
    paymentMethod: null,
    coupon_discount_cents: 1000,
  });
  expect(response.status).toBe(200);
  expect(saved()[3]).toBe(0);
  expect(saved()[4]).toBe(4500);
  expect(saved()[15]).toBe(500);
  expect(saved()[16]).toBe(tableId);
  expect(saved()[17]).toBe("Mesa 1");
  expect(createMercadoPagoPixCharge).not.toHaveBeenCalled();
});

it("keeps only the winning discount and does not consume the replaced coupon", async () => {
  expect(
    (
      await send({
        coupon_id: tableId,
        coupon_code: "TESTE",
        coupon_discount_cents: 200,
        coupon_type: "fixed",
      })
    ).status,
  ).toBe(200);
  expect(saved()[13]).toBeNull();
  expect(saved()[14]).toBeNull();
  expect(saved()[15]).toBe(1300);
});

it("combines coupon and promotion when explicitly enabled", async () => {
  offers = [{ ...offer, allow_coupon: true }];
  expect(
    (
      await send({
        coupon_id: tableId,
        coupon_code: "TESTE",
        coupon_discount_cents: 200,
        coupon_type: "fixed",
      })
    ).status,
  ).toBe(200);
  expect(saved()[13]).toBe(tableId);
  expect(saved()[15]).toBe(1500);
  expect(saved()[4]).toBe(4300);
  expect(JSON.parse(saved()[18]).discount_cents).toBe(1300);
});

it("rejects a stale promotion before order, stock, coupon or payment writes", async () => {
  offers = [];
  expect(
    (
      await send({
        paymentMethod: "pix",
        expected_promotion: { id: offer.id, total_cents: 4500 },
      })
    ).status,
  ).toBe(409);
  expect(insert).toBeNull();
  expect(writes).toEqual([]);
  expect(transactions).toEqual(["rollback"]);
  expect(createMercadoPagoPixCharge).not.toHaveBeenCalled();
});

it("rejects insufficient stock as a conflict", async () => {
  stock = 0;
  expect((await send()).status).toBe(409);
  expect(insert).toBeNull();
  expect(transactions).toEqual(["rollback"]);
});

it("retains unpaid PIX compensation and restores stock on provider failure", async () => {
  (createMercadoPagoPixCharge as jest.Mock).mockRejectedValue(
    new Error("provider failed"),
  );
  expect((await send({ paymentMethod: "pix" })).status).toBe(500);
  expect(transactions).toEqual(["commit", "commit"]);
  expect(writes.some((sql) => sql.includes("stock_quantity + $1"))).toBe(true);
  expect(
    writes.some((sql) => sql.includes("'canceled'::public.order_status")),
  ).toBe(true);
});

it("schedules offline pushes only after successful creation", async () => {
  (after as jest.Mock).mockImplementation(() => {
    expect(transactions).toEqual(["commit"]);
  });
  expect((await send()).status).toBe(200);
  expect(after).toHaveBeenCalledTimes(1);
  expect(notifyOrderReady).not.toHaveBeenCalled();
  await (after as jest.Mock).mock.calls[0][0]();
  expect(notifyOrderReady).toHaveBeenCalledWith(orderId);
});

it("failed orders do not schedule pushes", async () => {
  stock = 0;
  await send();
  expect(after).not.toHaveBeenCalled();
});

it("push failures cannot fail an already-created order", async () => {
  (notifyOrderReady as jest.Mock).mockRejectedValueOnce(new Error("push unavailable"));
  expect((await send()).status).toBe(200);
  await expect((after as jest.Mock).mock.calls[0][0]()).resolves.toBeUndefined();
});

it("online PIX waits for payment confirmation before sending a push", async () => {
  expect((await send({ paymentMethod: "pix" })).status).toBe(200);
  expect(after).not.toHaveBeenCalled();
  expect(notifyOrderReady).not.toHaveBeenCalled();
});

it("returns confirmed Pixel purchase data only after creating the order", async () => {
  (query as jest.Mock).mockImplementation(async (sql: string) => ({
    rows: sql.includes("FROM public.tracking_integrations") ? [{
      restaurant_id: restaurantId, meta_pixel_id: "123456", meta_capi_token: null,
    }] : [],
    rowCount: 1,
  }));
  const result = await send({ meta_tracking: true });
  expect(result.status).toBe(200);
  expect(transactions).toEqual(["commit"]);
  expect((await result.json()).meta_purchase).toMatchObject({
    order_id: orderId, content_ids: [itemId], value: 45, currency: "BRL",
  });

  stock = 0;
  const failure = await send({ meta_tracking: true });
  expect(failure.status).toBe(409);
  expect((await failure.json()).meta_purchase).toBeUndefined();
});

it("saves the online Pix attribution before requesting payment and defers the event", async () => {
  const db = query as jest.Mock;
  db.mockImplementation(async (sql: string) => ({
    rows: sql.includes("FROM public.tracking_integrations") ? [{
      restaurant_id: restaurantId, meta_pixel_id: "123456", meta_capi_token: "test-token",
    }] : [],
    rowCount: 1,
  }));
  (createMercadoPagoPixCharge as jest.Mock).mockImplementationOnce(async () => {
    expect(db).toHaveBeenCalledWith(expect.stringContaining("INSERT INTO meta_private.pix_purchase"), [
      orderId, "123456", expect.any(String), expect.any(String),
    ]);
    return { id: "payment-test", qrCodeText: "test" };
  });
  const result = await send({ meta_tracking: true, paymentMethod: "pix" });
  expect(result.status).toBe(200);
  expect((await result.json()).payment_type).toBe("pix");
  expect(after).not.toHaveBeenCalled();
});

function enableLoyaltyBundle() {
  loyaltyBalance = true;
  giftProductEnabled = true;
  offers = [];
  (query as jest.Mock).mockImplementation(async (sql: string) =>
    sql.includes("FROM loyalty_programs")
      ? { rows: [{ goal_count: 10, reward_item_id: itemId, reward_subitem_ids: [],
        additional_rewards: [{ item_id: giftId, subitem_ids: [] }] }] }
      : { rows: [], rowCount: 1 },
  );
}

const rewardLine = (id: string) => ({
  base_item_id: id, name: "Prêmio", qty: 1, unit_price_cents: 0,
  total_cents: 0, selectedSubitems: [], is_reward: true,
});

it("redeems all configured reward items and deducts the stamp goal once", async () => {
  enableLoyaltyBundle();
  const response = await send({ items: [...body.items, rewardLine(itemId), rewardLine(giftId)] });
  expect(response.status).toBe(200);
  expect(saved()[12]).toBe(10);
  const deductions = client.query.mock.calls.filter(([sql]) => sql.includes("UPDATE loyalty_balances"));
  expect(deductions).toHaveLength(1);
  expect(deductions[0][1][0]).toBe(10);
  const rewardInserts = client.query.mock.calls.filter(([sql, values]) => sql.includes("INSERT INTO order_items") && values[3] === 0);
  expect(rewardInserts.map(([, values]) => values[1])).toEqual([itemId, giftId]);
});

it.each([[itemId], [itemId, itemId]])("rejects an incomplete or duplicated loyalty bundle (%j)", async (...ids) => {
  enableLoyaltyBundle();
  const response = await send({ items: [...body.items, ...ids.map(rewardLine)] });
  expect(response.status).toBe(400);
  expect((await response.json()).error).toMatch(/recompensa completa/i);
  expect(insert).toBeNull();
});
