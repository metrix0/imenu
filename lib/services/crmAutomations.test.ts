jest.mock("@/lib/database/sql", () => ({
  query: jest.fn(),
  withTransaction: jest.fn(),
}));
jest.mock("@/lib/services/wahaClient", () => ({
  getIMenuPublicUrl: () => "https://test.invalid",
  checkWahaPhoneExists: jest.fn(),
  sendWahaText: jest.fn(),
  sendWahaList: jest.fn(),
  sendWahaImage: jest.fn(),
  isWahaHttpErrorStatus: (error: { status?: number }, status: number) => error?.status === status,
}));
jest.mock("@/lib/database/supabaseServerClient", () => ({
  createSupabaseServerClient: () => ({
    storage: {
      from: () => ({
        getPublicUrl: () => ({
          data: { publicUrl: "https://test.invalid/image.png" },
        }),
      }),
    },
  }),
}));
import { NextRequest } from "next/server";
import { POST as saveCart } from "@/app/api/checkout/session/route";
import { query, withTransaction } from "@/lib/database/sql";
import { checkWahaPhoneExists, sendWahaText, sendWahaList } from "./wahaClient";
import { processCustomerAutomations, getCrmReply } from "./crmAutomations";
const id = "30000000-0000-4000-8000-000000000001";
beforeEach(() => {
  jest.resetAllMocks();
  (checkWahaPhoneExists as jest.Mock).mockImplementation(async (_session, phone) => ({ numberExists: true, chatId: `${phone}@c.us` }));
});
test("a rejected database claim sends nothing", async () => {
  (query as jest.Mock).mockImplementation(async (sql: string) => ({
    rows: sql.includes("s.automations,r.name")
      ? [
          {
            restaurant_id: id,
            name: "Test",
            automations: { cart: { enabled: true } },
            session_name: "test",
          },
        ]
      : sql.includes("count(*)::int n")
        ? [{ n: 0 }]
        : [
            {
              phone: "5519999991234",
              identity: "session",
              session_id: "40000000-0000-4000-8000-000000000001",
            },
          ],
  }));
  const client = {
    query: jest.fn().mockResolvedValue({ rows: [], rowCount: 0 }),
  };
  (withTransaction as jest.Mock).mockImplementation((fn) => fn(client));
  await processCustomerAutomations();
  expect(sendWahaText).not.toHaveBeenCalled();
  expect(sendWahaList).not.toHaveBeenCalled();
  expect(client.query.mock.calls[0][0]).toContain("pg_advisory_xact_lock");
  expect(client.query.mock.calls[1][0]).toContain("automation_type IN ('cart','reactivation','habit','loyalty','campaign')");
  expect(client.query.mock.calls[1][0]).toContain("<$8");
  expect(client.query.mock.calls[1][0]).toContain("<$11");
  const totalsSql = (query as jest.Mock).mock.calls.find(([sql]) => String(sql).includes("GROUP BY automation_type"))?.[0];
  expect(totalsSql).not.toContain("AT TIME ZONE 'America/Sao_Paulo')\n");
  expect(client.query.mock.calls[1][0]).toContain("plus.product_key='ia_plus'");
  expect(client.query.mock.calls[1][0]).toContain("plus.current_period_ends_at>now()");
  expect((query as jest.Mock).mock.calls[0][0]).toContain("plus.product_key='ia_plus'");
  const cartSql = (query as jest.Mock).mock.calls.find(([sql]) => String(sql).includes("FROM checkout_sessions s"))?.[0];
  expect(cartSql).toContain("c.opted_out_at IS NULL");
  expect(cartSql).toContain("s.updated_at>=now()-interval '2 hours'");
  expect(client.query.mock.calls[1][0]).toContain("s.updated_at>=now()-interval '2 hours'");
  expect(cartSql).not.toContain("marketing_consent");
  expect(client.query.mock.calls[1][0]).toContain("opted_out_at IS NOT NULL");
  expect(client.query.mock.calls[1][0]).not.toContain("marketing_consent");
});
test("a cart saved through the proxied checkout can reach the recovery sender", async () => {
  const itemId = "10000000-0000-4000-8000-000000000001";
  const phone = "5519999991234";
  let saved: { phone: string; identity: string; session_id: string } | undefined;
  (query as jest.Mock).mockImplementation(async (sql: string, args: string[] = []) => {
    if (sql.startsWith("SELECT 1 FROM restaurants")) return { rowCount: 1, rows: [{}] };
    if (sql.startsWith("SELECT id FROM items")) return { rows: [{ id: itemId }] };
    if (sql.includes("INSERT INTO checkout_sessions")) {
      expect(args.slice(1, 3)).toEqual([id, phone]);
      expect(JSON.parse(args[3])).toEqual([{ item_id: itemId, quantity: 1, unit_price_cents: 2500 }]);
      saved = { phone: args[2], identity: args[0], session_id: args[0] };
      return { rowCount: 1, rows: [] };
    }
    if (sql.includes("s.automations,r.name")) return { rows: [{
      restaurant_id: id, name: "Test", automations: { cart: { enabled: true } }, session_name: "test",
    }] };
    // Simulate the database returning the saved cart after its inactivity window.
    if (sql.includes("FROM checkout_sessions s")) {
      expect(sql).toContain("s.updated_at<now()-interval '30 minutes'");
      expect(sql).toContain("s.completed_at IS NULL");
      expect(sql).toContain("s.expires_at>now()");
      return { rows: saved ? [saved] : [] };
    }
    return { rowCount: 0, rows: [] };
  });
  const client = { query: jest.fn(async (sql: string, args?: unknown[]) => ({
    rows: sql.includes("INSERT INTO whatsapp_outbound_messages") ? [{ dedupe_key: args?.[0] }] : [],
  })) };
  (withTransaction as jest.Mock).mockImplementation(fn => fn(client));

  const response = await saveCart(new NextRequest("http://0.0.0.0:3000/api/checkout/session", {
    method: "POST",
    headers: { host: "www.imenuapp.com.br", origin: "https://www.imenuapp.com.br", "x-forwarded-proto": "https", "content-type": "application/json" },
    body: JSON.stringify({ restaurantId: id, phone: "19999991234", items: [{ base_item_id: itemId, qty: 1, unit_price_cents: 2500 }] }),
  }));
  expect(response.status).toBe(200);
  expect(saved).toBeDefined();
  expect(response.cookies.get("imenu_cart_" + id)?.value).toBe(saved!.session_id);
  expect(await processCustomerAutomations()).toEqual({ sent: 1, failed: 0 });
  expect(client.query.mock.calls[1][1]?.slice(1, 6)).toEqual([id, phone + "@c.us", "cart", phone, saved!.session_id]);
  expect(sendWahaText).not.toHaveBeenCalled();
  expect(sendWahaList).toHaveBeenCalledTimes(1);
  expect(sendWahaList).toHaveBeenCalledWith("test", phone + "@c.us", [{ title: "Ver cardápio", rowId: "menu_link" }], {
    button: "Ver cardápio", title: "Atendimento Test",
    description: expect.stringContaining("Para não receber mais ofertas, responda SAIR."),
  });
  expect(query).toHaveBeenCalledWith(expect.stringContaining("SET status='sent'"), [expect.any(String)]);
});
test("a full restaurant daily budget avoids candidate scanning", async () => {
  (query as jest.Mock).mockImplementation(async (sql: string) => ({
    rows: sql.includes("s.automations,r.name")
      ? [
          {
            restaurant_id: id,
            name: "Test",
            automations: { reactivation: { enabled: true } },
            session_name: "test",
          },
        ]
      : sql.includes("GROUP BY automation_type")
        ? [{ automation_type: "reactivation", n: 10 }]
        : [],
  }));
  expect(await processCustomerAutomations()).toEqual({ sent: 0, failed: 0 });
  expect(withTransaction).not.toHaveBeenCalled();
  expect(sendWahaText).not.toHaveBeenCalled();
});
test("unused shares flow to a busy enabled mode without exceeding the shared 10", async () => {
  const customers = Array.from({ length: 12 }, (_, index) => ({
    phone: `551999999${String(1000 + index)}`,
    name: "Cliente",
    identity: `habit-${index}`,
    purchases: [
      "2026-10-02T23:00:00Z",
      "2026-10-09T23:00:00Z",
      "2026-10-16T23:00:00Z",
    ].map(created_at => ({ created_at })),
  }));
  // Habit candidates depend on the clock; fake only their due calculation
  // through a stable Friday evening test clock.
  jest.useFakeTimers().setSystemTime(new Date("2026-10-23T21:00:00Z"));
  try {
    (query as jest.Mock).mockImplementation(async (sql: string) => ({
      rows: sql.includes("s.automations,r.name")
        ? [{
            restaurant_id: id,
            name: "Test",
            automations: {
              dailyTotalLimit: 10,
              habit: { enabled: true },
              reactivation: { enabled: true },
            },
            session_name: "test",
          }]
        : sql.includes("GROUP BY automation_type")
          ? []
          : sql.includes("FROM customers c JOIN orders")
            ? sql.includes("max(o.created_at)<")
              ? []
              : customers
            : [],
    }));
    const client = {
      query: jest.fn(async (sql: string, args?: unknown[]) => ({
        rows: sql.includes("INSERT INTO whatsapp_outbound_messages")
          ? [{ dedupe_key: String(args?.[0]) }]
          : [],
      })),
    };
    (withTransaction as jest.Mock).mockImplementation((fn) => fn(client));
    const result = await processCustomerAutomations();
    expect(result).toEqual({ sent: 10, failed: 0 });
    expect(sendWahaText).not.toHaveBeenCalled();
    expect(sendWahaList).toHaveBeenCalledTimes(10);
    expect(client.query.mock.calls.filter((call) => String(call[0]).includes("INSERT INTO whatsapp_outbound_messages"))).toHaveLength(10);
    expect(client.query.mock.calls[1][0]).toContain("'message',$12::text");
    expect(client.query.mock.calls[1][1]?.[11]).toContain("Para não receber mais ofertas, responda SAIR.");
    const audienceSql = (query as jest.Mock).mock.calls.find(([sql]) => String(sql).includes("FROM customers c JOIN orders"))?.[0];
    expect(audienceSql).toContain("c.opted_out_at IS NULL");
    expect(audienceSql).not.toContain("marketing_consent");
  } finally {
    jest.useRealTimers();
  }
});
test("loyalty uses one dynamic template and rechecks the exact unexpired cycle during claim", async () => {
  const expiry = new Date(Date.now() + 2 * 86400000).toISOString();
  const candidates = [
    { phone: "5519999991234", name: "Ana", identity: "progress", loyalty_count: 8, loyalty_goal: 10, loyalty_expires_at: expiry },
    { phone: "5519999991235", name: "Bia", identity: "reward", loyalty_count: 10, loyalty_goal: 10, loyalty_expires_at: expiry },
  ];
  (query as jest.Mock).mockImplementation(async (sql: string) => ({
    rows: sql.includes("s.automations,r.name") ? [{ restaurant_id: id, name: "Test", session_name: "test", automations: { loyalty: { enabled: true } } }]
      : sql.includes("FROM loyalty_balances b") ? candidates : [],
  }));
  const client = { query: jest.fn(async (sql: string, args?: unknown[]) => ({
    rows: sql.includes("INSERT INTO whatsapp_outbound_messages") ? [{ dedupe_key: args?.[0] }] : [],
  })) };
  (withTransaction as jest.Mock).mockImplementation(fn => fn(client));
  expect(await processCustomerAutomations()).toEqual({ sent: 2, failed: 0 });
  expect(sendWahaText).not.toHaveBeenCalled();
  expect(sendWahaList).toHaveBeenCalledWith("test", "5519999991234@c.us", expect.any(Array), expect.objectContaining({ description: expect.stringContaining("Faltam 2 pedidos") }));
  expect(sendWahaList).toHaveBeenCalledWith("test", "5519999991235@c.us", expect.any(Array), expect.objectContaining({ description: expect.stringContaining("Sua recompensa expira") }));
  const audience = (query as jest.Mock).mock.calls.find(([sql]) => sql.includes("FROM loyalty_balances b"))[0];
  expect(audience).toContain("cycle.expires_at>now()");
  expect(audience).toContain("interval '3 days'");
  expect(audience).toContain("*2>=p.goal_count");
  const claims = client.query.mock.calls.filter(([sql]) => sql.includes("INSERT INTO whatsapp_outbound_messages"));
  expect(claims[0][0]).toContain("loyalty_identity");
  expect(claims[0][0]).toContain("p.goal_count=$15::int");
  expect(claims[0][1]?.slice(12)).toEqual(["progress", 8, 10]);
  expect(claims[1][1]?.slice(12)).toEqual(["reward", 10, 10]);
});
test.each(["SAIR", " Sair! ", "Parar.", "CANCELAR   OFERTAS!", "Stop 🛑"])("%s persists opt-out without requiring campaign context", async (body) => {
  (query as jest.Mock).mockResolvedValue({ rows: [] });
  const result = await getCrmReply(id, "5519999991234", body);
  expect(result?.text).toContain("não receberá mais");
  expect((query as jest.Mock).mock.calls[0][0]).toContain("opted_out_at=now()");
  expect((query as jest.Mock).mock.calls).toHaveLength(1);
  expect((query as jest.Mock).mock.calls[0][0]).not.toContain("marketing_consent");
});

test("an ordinary message containing sair does not opt out", async () => {
  (query as jest.Mock).mockResolvedValue({ rows: [] });
  expect(await getCrmReply(id, "5519999991234", "Vai sair para entrega?")).toBeNull();
  expect((query as jest.Mock).mock.calls[0][0]).not.toContain("opted_out_at");
});

describe("CRM recipient resolution", () => {
  const phone = "5519999991234";
  const lid = "123456789@lid";
  function setup() {
    (query as jest.Mock).mockImplementation(async (sql: string) => ({
      rows: sql.includes("s.automations,r.name")
        ? [{ restaurant_id: id, name: "Test", automations: { reactivation: { enabled: true } }, session_name: "test" }]
        : sql.includes("FROM customers c JOIN orders")
          ? [{ phone, name: "Cliente", identity: "purchase" }] : [],
    }));
    const client = { query: jest.fn(async (sql: string, args?: unknown[]) => ({
      rows: sql.includes("INSERT INTO whatsapp_outbound_messages") ? [{ dedupe_key: String(args?.[0]) }] : [],
    })) };
    (withTransaction as jest.Mock).mockImplementation(fn => fn(client));
    return client;
  }
  test("uses the canonical LID for the claim and integrated send, retaining the original CRM phone", async () => {
    const client = setup();
    (checkWahaPhoneExists as jest.Mock).mockResolvedValue({ numberExists: true, chatId: lid });
    expect(await processCustomerAutomations()).toEqual({ sent: 1, failed: 0 });
    expect(checkWahaPhoneExists).toHaveBeenCalledWith("test", phone);
    expect(client.query.mock.calls[1][1]?.[2]).toBe(lid);
    expect(client.query.mock.calls[1][1]?.[4]).toBe(phone);
    expect(sendWahaText).not.toHaveBeenCalled();
    expect(sendWahaList).toHaveBeenCalledWith("test", lid, expect.any(Array), expect.objectContaining({ description: expect.any(String) }));
  });
  test("falls back to a reply instruction only on an explicit list rejection", async () => {
    setup();
    (sendWahaList as jest.Mock).mockRejectedValueOnce(Object.assign(new Error("unsupported"), { status: 422 }));
    expect(await processCustomerAutomations()).toEqual({ sent: 1, failed: 0 });
    expect(sendWahaText).toHaveBeenCalledWith("test", phone + "@c.us", expect.stringContaining('Responda "Ver o cardápio"'));
  });
  test("does not duplicate an ambiguously delivered list", async () => {
    setup();
    (sendWahaList as jest.Mock).mockRejectedValueOnce(new Error("timeout"));
    expect(await processCustomerAutomations()).toEqual({ sent: 0, failed: 1 });
    expect(sendWahaText).not.toHaveBeenCalled();
  });
  test("records a nonexistent number separately and sends nothing", async () => {
    setup();
    (checkWahaPhoneExists as jest.Mock).mockResolvedValue({ numberExists: false, chatId: null });
    expect(await processCustomerAutomations()).toEqual({ sent: 0, failed: 1 });
    expect(sendWahaText).not.toHaveBeenCalled();
    expect(sendWahaList).not.toHaveBeenCalled();
    expect(query).toHaveBeenCalledWith(expect.stringContaining("last_error=$3"), [expect.any(String), "failed", "Número não existe no WhatsApp."]);
  });
  test("does not send when lookup fails or has no canonical ID", async () => {
    setup();
    (checkWahaPhoneExists as jest.Mock).mockResolvedValue({ numberExists: true, chatId: null });
    expect(await processCustomerAutomations()).toEqual({ sent: 0, failed: 1 });
    expect(sendWahaText).not.toHaveBeenCalled();
    expect(sendWahaList).not.toHaveBeenCalled();
  });
  test("CRM reply and opt-out match the canonical chat even when the phone differs", async () => {
    (query as jest.Mock).mockResolvedValue({ rows: [] });
    await getCrmReply(id, "551999991234", "SAIR", lid);
    expect(query).toHaveBeenCalledWith(expect.stringContaining("UNION SELECT customer_phone"), [id, "551999991234", lid]);
    await getCrmReply(id, "551999991234", "Olá", lid);
    expect(query).toHaveBeenCalledWith(expect.stringContaining("customer_phone=$2 OR chat_id=$3"), [id, "551999991234", lid]);
  });
});

test("the original crm_offer row resolves the stored promotion to its product link", async () => {
  (query as jest.Mock).mockImplementation(async (sql: string) => ({
    rows: sql.includes("SELECT context,automation_type FROM whatsapp_outbound_messages")
      ? [{ context: { offer: "promotion:promo" } }]
      : sql.includes("SELECT url_slug") ? [{ url_slug: "loja" }]
      : sql.includes("FROM promotions p") ? [{ id: "promo", name: "Oferta", type: "percent", value: 10, item_id: "item" }]
      : [],
  }));
  const result = await getCrmReply(id, "5519999991234", "crm_offer");
  expect(result?.text).toContain("https://test.invalid/loja?p=item");
});

test("SAIR can opt out a campaign recipient by WhatsApp LID when number lookup fails", async () => {
  (query as jest.Mock).mockResolvedValue({ rows: [], rowCount: 1 });
  const reply = await getCrmReply(id, null, "SAIR!", "recipient@lid");
  expect(reply?.text).toContain("não receberá");
  expect(query).toHaveBeenCalledWith(expect.stringContaining("'campaign'"), [id, null, "recipient@lid"]);
});

test("an unresolved LID uses only that restaurant's stored contact before the first campaign send", async () => {
  (query as jest.Mock).mockResolvedValue({ rows: [], rowCount: 1 });
  const reply = await getCrmReply(id, null, "SAIR!", "123456789@lid");
  expect(reply?.text).toContain("não receberá");
  expect(query).toHaveBeenCalledTimes(1);
  const [statement, args] = (query as jest.Mock).mock.calls[0];
  expect(args).toEqual([id, null, "123456789@lid"]);
  expect(statement).toContain("FROM whatsapp_conversations c");
  expect(statement).toContain("c.restaurant_id=$1 AND c.chat_id=$3");
  expect(statement).toContain("$2::text IS NULL AND $3::text LIKE '%@lid'");
  expect(statement).toContain("c.inbox_phone, c.handoff_phone");
  expect(statement).toContain("ORDER BY candidate.priority LIMIT 1");
});

test.each([null, "", "inválido"])("no confirmation for unresolvable LID and unusable phone %p", async (phone) => {
  (query as jest.Mock).mockResolvedValue({ rows: [], rowCount: 0 });
  expect(await getCrmReply(id, phone, "SAIR!", "123456789@lid")).toBeNull();
  expect(query).toHaveBeenCalledWith(expect.stringContaining("opted_out_at"), [id, null, "123456789@lid"]);
});

test("campaigns count against the daily budget before looking up other contacts", async () => {
  (query as jest.Mock)
    .mockResolvedValueOnce({ rows: [{restaurant_id:id,automations:{dailyTotalLimit:1,cart:{enabled:true}}}] })
    .mockResolvedValueOnce({ rows: [{automation_type:"campaign",n:1}] });
  expect(await processCustomerAutomations()).toEqual({sent:0,failed:0});
  expect(query).toHaveBeenCalledTimes(2);
  expect(checkWahaPhoneExists).not.toHaveBeenCalled();
});
