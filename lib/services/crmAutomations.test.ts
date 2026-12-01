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
  expect(client.query.mock.calls[1][0]).toContain("automation_type IN ('cart','reactivation','habit')");
  expect(client.query.mock.calls[1][0]).toContain("<$8");
  expect(client.query.mock.calls[1][0]).toContain("<$11");
  const totalsSql = (query as jest.Mock).mock.calls.find(([sql]) => String(sql).includes("GROUP BY automation_type"))?.[0];
  expect(totalsSql).not.toContain("AT TIME ZONE 'America/Sao_Paulo')\n");
  expect(client.query.mock.calls[1][0]).toContain("plus.product_key='ia_plus'");
  expect(client.query.mock.calls[1][0]).toContain("plus.current_period_ends_at>now()");
  expect((query as jest.Mock).mock.calls[0][0]).toContain("plus.product_key='ia_plus'");
  const cartSql = (query as jest.Mock).mock.calls.find(([sql]) => String(sql).includes("FROM checkout_sessions s"))?.[0];
  expect(cartSql).toContain("c.opted_out_at IS NULL");
  expect(cartSql).not.toContain("marketing_consent");
  expect(client.query.mock.calls[1][0]).toContain("opted_out_at IS NOT NULL");
  expect(client.query.mock.calls[1][0]).not.toContain("marketing_consent");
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
    dates: [
      "2026-10-02T23:00:00Z",
      "2026-10-09T23:00:00Z",
      "2026-10-16T23:00:00Z",
    ],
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
    expect(sendWahaText).toHaveBeenCalledTimes(10);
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
test("SAIR persists opt-out without requiring campaign context", async () => {
  (query as jest.Mock).mockResolvedValue({ rows: [] });
  const result = await getCrmReply(id, "5519999991234", "SAIR");
  expect(result?.text).toContain("não receberá mais");
  expect((query as jest.Mock).mock.calls[0][0]).toContain("opted_out_at=now()");
  expect((query as jest.Mock).mock.calls).toHaveLength(1);
  expect((query as jest.Mock).mock.calls[0][0]).not.toContain("marketing_consent");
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
  test("uses the canonical LID for the claim and both sends, retaining the original CRM phone", async () => {
    const client = setup();
    (checkWahaPhoneExists as jest.Mock).mockResolvedValue({ numberExists: true, chatId: lid });
    expect(await processCustomerAutomations()).toEqual({ sent: 1, failed: 0 });
    expect(checkWahaPhoneExists).toHaveBeenCalledWith("test", phone);
    expect(client.query.mock.calls[1][1]?.[2]).toBe(lid);
    expect(client.query.mock.calls[1][1]?.[4]).toBe(phone);
    expect(sendWahaText).toHaveBeenCalledWith("test", lid, expect.any(String));
    expect(sendWahaList).toHaveBeenCalledWith("test", lid, expect.any(Array), expect.any(Object));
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
