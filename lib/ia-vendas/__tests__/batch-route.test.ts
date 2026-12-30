import { POST as queue } from "@/app/api/ia-vendas/analysis/route";
import { POST as immediate } from "@/app/api/ia-vendas/analysis/test/route";
import { GET as poll } from "@/app/api/cron/ia-vendas-analysis/route";
import { authorizeAnalysis } from "../analysis";
import { beginRun, finishRun } from "../runs";
import { runChat } from "../chat";
import { query } from "@/lib/database/sql";
jest.mock("../runs", () => ({ beginRun: jest.fn(), finishRun: jest.fn() }));
jest.mock("../chat", () => ({ runChat: jest.fn().mockResolvedValue(undefined) }));
jest.mock("@/lib/database/sql", () => ({ query: jest.fn() }));
jest.mock("../http", () => ({ failure: (e: any) => Response.json({ error: e.message }, { status: e.status || 500 }) }));
const id = "11111111-1111-4111-8111-111111111111";
const originalSecret = process.env.IA_VENDAS_ANALYSIS_SECRET;
const originalCron = process.env.CRON_SECRET;
afterAll(() => {
  if (originalSecret === undefined) delete process.env.IA_VENDAS_ANALYSIS_SECRET; else process.env.IA_VENDAS_ANALYSIS_SECRET = originalSecret;
  if (originalCron === undefined) delete process.env.CRON_SECRET; else process.env.CRON_SECRET = originalCron;
});
beforeEach(() => {
  process.env.IA_VENDAS_ANALYSIS_SECRET = "internal-test";
  process.env.CRON_SECRET = "cron-test";
  (query as jest.Mock).mockResolvedValue({ rows: [{ id }], rowCount: 1 });
});
const request = (secret = "internal-test", body: any = { restaurant_id: id, run_id: id }) => new Request("https://example.test/api/ia-vendas/analysis", { method: "POST", headers: { Authorization: `Bearer ${secret}` }, body: JSON.stringify(body) });
test("both protected analysis routes use immediate inference", async () => {
  for (const handler of [queue, immediate]) {
    const response = await handler(request());
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ mode: "immediate", status: "completed", run_id: id });
  }
  expect(runChat).toHaveBeenCalledTimes(2);
  expect(runChat).toHaveBeenCalledWith(expect.objectContaining({ deep: true, immediate: true, run: id }));
});
test("both routes require a server secret before reading data or invoking models", async () => {
  expect((await queue(request("bad"))).status).toBe(401);
  expect((await immediate(request("bad"))).status).toBe(401);
  expect(query).not.toHaveBeenCalled();
  expect(runChat).not.toHaveBeenCalled();
});
test("missing configuration cannot authorize Bearer undefined", () => {
  delete process.env.CRON_SECRET; delete process.env.IA_VENDAS_ANALYSIS_SECRET;
  expect(() => authorizeAnalysis(request("undefined"))).toThrow("Não autorizado");
});
test("analysis refuses an invalid restaurant ID before reading data", async () => {
  expect((await queue(request("internal-test", { restaurant_id: "bad" }))).status).toBe(400);
  expect(query).not.toHaveBeenCalled();
  expect(runChat).not.toHaveBeenCalled();
});
test("polling checks CRON_SECRET independently of the analysis secret", async () => {
  expect((await poll(request())).status).toBe(401);
  (query as jest.Mock).mockResolvedValue({ rows: [], rowCount: 0 });
  expect((await poll(request("cron-test"))).status).toBe(200);
});
test("an empty sweep never resumes paid Batch requests", async () => {
  (query as jest.Mock).mockResolvedValue({ rows: [], rowCount: 0 });
  const response = await poll(request("cron-test"));
  expect(response.status).toBe(200);
  expect(await response.json()).toEqual({ processed: [] });
  expect(query).toHaveBeenCalledWith(expect.stringContaining("INTERVAL '25 days'"));
  expect(runChat).not.toHaveBeenCalled();
});
test("only reserved analyses use the immediate API and report persisted completion", async () => {
  (query as jest.Mock)
    .mockResolvedValueOnce({ rows: [{ restaurant_id: id, reason: "refresh" }] })
    .mockResolvedValueOnce({ rowCount: 1 })
    .mockResolvedValueOnce({ rows: [{ id }] })
    .mockResolvedValueOnce({ rows: [{ status: "completed", report_status: "complete" }] });
  (beginRun as jest.Mock).mockResolvedValueOnce(null);
  const response = await poll(request("cron-test"));
  expect(await response.json()).toMatchObject({ processed: [{ restaurant: id, status: "completed" }] });
  expect(beginRun).toHaveBeenCalledWith(id, id, expect.any(String), "analysis", { automatic: true, reason: "refresh" });
  expect(runChat).toHaveBeenCalledWith(expect.objectContaining({ restaurant: id, deep: true, immediate: true, reservedRun: true }));
});
test.each(["completed", "failed", "exhausted"])("automatic retries stop at %s", async (outcome) => {
  const consoleError = jest.spyOn(console, "error").mockImplementation(() => {});
  try {
    (query as jest.Mock).mockResolvedValueOnce({ rows: [{ restaurant_id: id, reason: "first" }] });
    (beginRun as jest.Mock).mockResolvedValue(null);
    (runChat as jest.Mock).mockRejectedValueOnce(new Error("ECONNRESET"));
    if (outcome === "completed") {
      (query as jest.Mock).mockResolvedValue({ rows: [{ id, status: "completed", report_status: "complete" }], rowCount: 1 });
    } else if (outcome === "failed") {
      (runChat as jest.Mock).mockRejectedValueOnce(new Error("ECONNRESET")).mockRejectedValueOnce(new Error("ECONNRESET"));
    } else {
      (beginRun as jest.Mock).mockResolvedValueOnce(null).mockResolvedValueOnce({ status: "skipped" });
    }
    const response = await poll(request("cron-test"));
    expect(await response.json()).toMatchObject({ processed: [{ restaurant: id, status: outcome === "completed" ? "completed" : "failed" }] });
    const attempts = outcome === "failed" ? 3 : outcome === "completed" ? 2 : 1;
    expect(runChat).toHaveBeenCalledTimes(attempts);
    expect(finishRun).toHaveBeenCalledTimes(outcome === "completed" ? 1 : attempts);
    expect(new Set((runChat as jest.Mock).mock.calls.map(([args]) => args.run)).size).toBe(attempts);
  } finally {
    consoleError.mockRestore();
  }
});
test("a competing reservation skips inference", async () => {
  (query as jest.Mock).mockResolvedValueOnce({ rows: [{ restaurant_id: id, reason: "first" }] });
  (beginRun as jest.Mock).mockResolvedValueOnce({ status: "skipped" });
  const response = await poll(request("cron-test"));
  expect(await response.json()).toEqual({ processed: [{ restaurant: id, status: "skipped" }] });
  expect(runChat).not.toHaveBeenCalled();
});
