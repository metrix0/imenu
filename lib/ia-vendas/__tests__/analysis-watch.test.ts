import { after } from "next/server";
import { GET } from "@/app/api/cron/ia-plus-analysis-watch/route";
import { query } from "@/lib/database/sql";
import { sendNtfyNotification } from "@/lib/services/ntfy";
import { processDueAnalyses } from "../analysis";

jest.mock("next/server", () => ({ after: jest.fn(), NextResponse: Response }));
jest.mock("@/lib/database/sql", () => ({ query: jest.fn() }));
jest.mock("@/lib/services/ntfy", () => ({ sendNtfyNotification: jest.fn() }));
jest.mock("../analysis", () => ({ processDueAnalyses: jest.fn() }));

const original = process.env.CRON_SECRET;
const request = (token = "cron") => new Request("https://example.test/api/cron/ia-plus-analysis-watch", {
  headers: { authorization: "Bearer " + token },
});
const due = {
  addon_id: "addon", restaurant_id: "shop", restaurant_name: "QA",
  activated_at: "2026-11-24T12:00:00Z", requested_at: "2026-12-19T12:00:00Z",
  latest_status: "não iniciada", delay_hours: 25, reason: "refresh",
};
beforeEach(() => {
  process.env.CRON_SECRET = "cron";
  (query as jest.Mock).mockResolvedValue({ rowCount: 1, rows: [] });
});
afterAll(() => {
  if (original === undefined) delete process.env.CRON_SECRET;
  else process.env.CRON_SECRET = original;
});

test("alarms on an overdue refresh without a run and catches up once before the hourly sweep", async () => {
  (query as jest.Mock).mockResolvedValueOnce({ rows: [due], rowCount: 1 });
  expect(await (await GET(request())).json()).toMatchObject({ sent: 1 });
  expect((query as jest.Mock).mock.calls[0][0]).toContain("due.addon_id IS NOT NULL");
  expect(query).toHaveBeenCalledWith(expect.stringContaining("ON CONFLICT"), ["addon", 13, due.requested_at]);
  expect(sendNtfyNotification).toHaveBeenCalledWith(expect.objectContaining({ message: expect.stringContaining("Atualização automática") }));
  await (after as jest.Mock).mock.calls[0][0]();
  expect(processDueAnalyses).toHaveBeenCalledTimes(1);
});

test("duplicate alert claims do not page the owner twice", async () => {
  (query as jest.Mock).mockResolvedValueOnce({ rows: [due], rowCount: 1 }).mockResolvedValueOnce({ rowCount: 0 });
  expect(await (await GET(request())).json()).toMatchObject({ skipped: 1 });
  expect(sendNtfyNotification).not.toHaveBeenCalled();
});

test("failed delivery releases the claim for retry, preserving owner alarms", async () => {
  (query as jest.Mock).mockResolvedValueOnce({ rows: [{ ...due, reason: "owner", delay_hours: 2 }], rowCount: 1 });
  (sendNtfyNotification as jest.Mock).mockRejectedValueOnce(new Error("offline"));
  const log = jest.spyOn(console, "error").mockImplementation(() => {});
  try {
    expect(await (await GET(request())).json()).toMatchObject({ failed: 1 });
    expect(query).toHaveBeenCalledWith(expect.stringContaining("DELETE FROM"), ["addon", 2]);
  } finally { log.mockRestore(); }
});

test("a legacy watch token can alert but cannot start paid work", async () => {
  (query as jest.Mock).mockResolvedValueOnce({ rowCount: 1 }).mockResolvedValueOnce({ rows: [{ ...due, reason: "first" }], rowCount: 1 });
  await GET(request("watch"));
  expect(sendNtfyNotification).toHaveBeenCalledWith(expect.objectContaining({ message: expect.stringContaining("Primeira análise") }));
  expect(after).not.toHaveBeenCalled();
});
