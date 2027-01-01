import { beginRun, finishRun, reserveAssistantRetryInput } from "../runs";
import { query, withTransaction } from "@/lib/database/sql";
jest.mock("@/lib/addons/access", () => ({ hasIMenuPlusAccess: jest.fn().mockResolvedValue(false) }));
jest.mock("@/lib/database/sql", () => ({
  query: jest.fn(),
  withTransaction: jest.fn(),
}));
const c = { query: jest.fn() };
beforeEach(() => {
  (withTransaction as jest.Mock).mockImplementation(async (fn) => fn(c));
  c.query.mockImplementation(async (sql: string) => ({
    rows: sql.includes("AS has_available_items")
      ? [{ has_available_items: true, completed_orders: 0 }]
      : sql.includes("sum(greatest")
      ? [{ input: 0, output: 0, recent: 0 }]
      : [],
    rowCount: 0,
  }));
});
test("manual analysis is allowed immediately after completed analyses", async () => {
  c.query.mockImplementation(async (sql: string) => ({
    rows: sql.includes("SELECT finished_at")
      ? [{ finished_at: new Date() }]
      : sql.includes("SELECT count(*)::int n")
        ? [{ n: 2 }]
        : sql.includes("sum(greatest")
          ? [{ input: 9000000, output: 900000, recent: 5 }]
          : [],
    rowCount: 0,
  }));
  await expect(
    beginRun("restaurant", "conversation", "run", "analysis"),
  ).resolves.toBeNull();
  expect(c.query.mock.calls.some(([sql]) => sql.includes("INSERT INTO"))).toBe(true);
});
test("owner analysis reuses a recent completed or running analysis within the restaurant lock", async () => {
  const { hasIMenuPlusAccess } = require("@/lib/addons/access");
  (hasIMenuPlusAccess as jest.Mock).mockResolvedValueOnce(true);
  c.query.mockImplementation(async (sql: string) => ({
    rows: sql.includes("coalesce(finished_at,created_at)>now()") ? [{ id: "existing", status: "completed" }] : [],
    rowCount: 0,
  }));
  await expect(beginRun("restaurant", "conversation", "new", "analysis", { owner_requested: true }))
    .resolves.toEqual({ id: "existing", status: "completed" });
  expect(c.query.mock.calls[0][0]).toContain("pg_advisory_xact_lock");
  expect(c.query.mock.calls.some(([sql]) => sql.includes("INSERT INTO public.ia_vendas_runs"))).toBe(false);
});
test("a fresh owner analysis checks Plus and persists its request with the run", async () => {
  const { hasIMenuPlusAccess } = require("@/lib/addons/access");
  (hasIMenuPlusAccess as jest.Mock).mockResolvedValueOnce(false).mockResolvedValueOnce(true);
  await expect(beginRun("restaurant", "conversation", "run", "analysis", { owner_requested: true }))
    .rejects.toMatchObject({ status: 402 });
  await expect(beginRun("restaurant", "conversation", "run", "analysis", { owner_requested: true }))
    .resolves.toBeNull();
  expect(c.query.mock.calls.some(([sql]) => sql.includes("INSERT INTO public.ia_vendas_runs"))).toBe(true);
  expect(c.query.mock.calls.some(([sql]) => sql.includes("Solicitar análise"))).toBe(true);
});
test("an empty restaurant cannot reserve a paid owner analysis", async () => {
  const { hasIMenuPlusAccess } = require("@/lib/addons/access");
  (hasIMenuPlusAccess as jest.Mock).mockResolvedValueOnce(true);
  c.query.mockImplementation(async (sql: string) => ({
    rows: sql.includes("AS has_available_items") ? [{ has_available_items: false, completed_orders: 0 }] : [],
    rowCount: 0,
  }));
  await expect(beginRun("restaurant", "conversation", "new", "analysis", { owner_requested: true }))
    .rejects.toMatchObject({ status: 422 });
  expect(c.query.mock.calls.some(([sql]) => sql.includes("INSERT INTO public.ia_vendas_runs"))).toBe(false);
});
test("duplicate completed run is idempotent", async () => {
  c.query.mockImplementation(async (sql: string) => ({
    rows: sql.includes("SELECT id,status,result")
      ? [{ id: "run", status: "completed" }]
      : [],
    rowCount: 0,
  }));
  expect(await beginRun("restaurant", "conversation", "run", "chat")).toEqual({
    id: "run",
    status: "completed",
  });
  expect(c.query.mock.calls.some(([sql]) => sql.includes("INSERT INTO"))).toBe(
    false,
  );
});
test("completion is always tenant scoped", async () => {
  (query as jest.Mock).mockResolvedValue({ rows: [] });
  await finishRun("owner", "run", {});
  expect((query as jest.Mock).mock.calls[0][0]).toContain(
    "restaurant_id=$1 AND id=$2",
  );
  expect((query as jest.Mock).mock.calls[0][1].slice(0, 2)).toEqual([
    "owner",
    "run",
  ]);
});
test("deep analysis ignores monthly token totals while chat keeps its quota", async () => {
  const { hasIMenuPlusAccess } = require("@/lib/addons/access");
  (hasIMenuPlusAccess as jest.Mock).mockResolvedValueOnce(true);
  c.query.mockImplementation(async (sql: string) => ({
    rows: sql.includes("sum(greatest")
      ? [{ input: 9000000, output: 900000, recent: 0 }]
      : [],
    rowCount: 0,
  }));
  await expect(
    beginRun("restaurant", "conversation", "run", "analysis"),
  ).resolves.toBeNull();
  await expect(
    beginRun("restaurant", "conversation", "chat-run", "chat"),
  ).rejects.toThrow("Limite mensal de IA atingido.");
});
test("manual analysis has no minute quota while chat retains storm protection", async () => {
  c.query.mockImplementation(async (sql: string) => ({
    rows: sql.includes("sum(greatest")
      ? [{ input: 0, output: 0, recent: 5 }]
      : [],
    rowCount: 0,
  }));
  await expect(
    beginRun("restaurant", "conversation", "run", "analysis"),
  ).resolves.toBeNull();
  await expect(
    beginRun("restaurant", "conversation", "chat-run", "chat"),
  ).rejects.toThrow("Caso precise de mais limite ou ajuda, entre em contato com o suporte.");
});

test("Plus monthly exhaustion displays the exact reset instant", async () => {
  const { hasIMenuPlusAccess } = require("@/lib/addons/access");
  (hasIMenuPlusAccess as jest.Mock).mockResolvedValueOnce(true);
  c.query.mockImplementation(async (sql: string) => ({
    rows: sql.includes("sum(input_tokens + output_tokens)")
      ? [{ tokens: 0, reserved: 0, images: 0, monthly_images: 0, monthly_input: 2_000_000, monthly_output: 0, monthly_reset_at: "2026-12-01T00:00:00Z" }]
      : sql.includes("sum(greatest")
        ? [{ input: 2_000_000, output: 0, recent: 0 }]
        : [],
    rowCount: 0,
  }));
  await expect(beginRun("restaurant", "conversation", "chat-run", "chat"))
    .rejects.toThrow("Limites serão reiniciados em 30/11 às 21:00.");
});
test("a recharge permits a new chat even when the recorded usage exceeded the cap", async () => {
  const { hasIMenuPlusAccess } = require("@/lib/addons/access");
  (hasIMenuPlusAccess as jest.Mock).mockResolvedValue(true);
  let inputBalance = 0;
  c.query.mockImplementation(async (sql: string, params: unknown[]) => {
    if (sql.includes("sum(input_tokens + output_tokens)")) {
      return { rows: [{ monthly_input: 4_946_985, monthly_output: 39_603, wallet_input: inputBalance }] };
    }
    if (sql.includes("sum(greatest")) {
      return { rows: [{ input: 4_946_985, output: 39_603, recent: 0 }] };
    }
    if (sql.includes("SET input_tokens=input_tokens-$2")) {
      const reservation = Number(params[1]);
      if (inputBalance < reservation) return { rowCount: 0 };
      inputBalance -= reservation;
      return { rowCount: 1 };
    }
    return { rows: [], rowCount: 0 };
  });
  try {
    await expect(beginRun("restaurant", "conversation", "run", "chat"))
      .rejects.toThrow("Limite mensal de IA atingido.");

    inputBalance = 1_000_000;
    await expect(beginRun("restaurant", "conversation", "run", "chat")).resolves.toBeNull();
    expect(inputBalance).toBe(900_000);
    const insert = c.query.mock.calls.find(([sql]) => sql.includes("INSERT INTO public.ia_vendas_runs"));
    expect(insert?.[1].slice(8, 12)).toEqual([100_000, 0, 0, 6_000]);
  } finally {
    (hasIMenuPlusAccess as jest.Mock).mockResolvedValue(false);
  }
});

test("queued analyses survive the synchronous stale timeout and don't block contextual chat", async () => {
  await beginRun("restaurant", "conversation", "run", "chat");
  const cleanup = c.query.mock.calls.find(([sql]) => sql.startsWith("UPDATE public.ia_vendas_runs"));
  expect(cleanup?.[0]).toContain("coalesce(result->'batch'->>'mode','')<>'batch'");
  const concurrent = c.query.mock.calls.find(([sql]) => sql.startsWith("SELECT 1 FROM public.ia_vendas_runs"));
  expect(concurrent?.[0]).toContain("$2='analysis'");
  expect(concurrent?.[1]).toEqual(["restaurant", "chat"]);
});

test("rechecks scheduled eligibility after taking the restaurant lock before any reservation", async () => {
  await expect(beginRun("restaurant", "conversation", "run", "analysis", { automatic: true }))
    .resolves.toMatchObject({ status: "skipped" });
  expect(c.query.mock.calls[0][0]).toContain("pg_advisory_xact_lock");
  const [sql, args] = c.query.mock.calls.find(([sql]) => sql.includes("eligible WHERE restaurant_id=$1"));
  expect(args).toEqual(["restaurant"]);
  expect(sql).toContain("imenu_plus_has_access");
  expect(sql).toContain("INTERVAL '25 days'");
  expect(sql).toContain("OFFSET 9");
  expect(sql).not.toContain("INTERVAL '4 hours'");
  expect(sql).toContain("v.created_at >= due.cycle_started_at");
  expect(sql).toContain(") < 3");
  expect(c.query.mock.calls.some(([sql]) => sql.includes("INSERT INTO public.ia_vendas_runs"))).toBe(false);
});

test("Assistant retries can only extend an included reservation within the monthly allowance", async () => {
  await expect(reserveAssistantRetryInput("restaurant", "run", 20_001)).resolves.toBe(false);
  expect(withTransaction).not.toHaveBeenCalled();
  c.query.mockResolvedValueOnce({}).mockResolvedValueOnce({ rowCount: 1 });
  await expect(reserveAssistantRetryInput("restaurant", "run", 8000)).resolves.toBe(true);
  expect(c.query.mock.calls[0][0]).toContain("pg_advisory_xact_lock");
  const [sql, params] = c.query.mock.calls[1];
  expect(sql).toContain("r.credit_input_reserved=0");
  expect(sql).toContain("r.reserved_input=$4");
  expect(sql).not.toContain("ia_vendas_credit_balances");
  expect(params).toEqual(["restaurant", "run", 8000, 100_000, 2_000_000]);
  await expect(reserveAssistantRetryInput("restaurant", "run", 8000)).resolves.toBe(false);
});
