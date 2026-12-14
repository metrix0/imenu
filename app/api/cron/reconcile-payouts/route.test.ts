import { GET } from "./route";
import { query } from "@/lib/database/sql";
import { sendNtfyNotification } from "@/lib/services/ntfy";
import { getPayoutCutoffAt, hasDuePayouts, reconcileProcessingPayouts } from "@/lib/services/payouts";

jest.mock("@/lib/database/sql", () => ({ query: jest.fn() }));
jest.mock("@/lib/services/ntfy", () => ({ sendNtfyNotification: jest.fn() }));
jest.mock("@/lib/services/payouts", () => ({
    getPayoutCutoffAt: jest.fn((date: Date) => new Date(date.getTime() - 90 * 60_000)),
    hasDuePayouts: jest.fn(),
    reconcileProcessingPayouts: jest.fn(),
}));

const previousSecret = process.env.CRON_SECRET;
function request(authorized = true) {
    return new Request("https://example.com/api/cron/reconcile-payouts", {
        headers: { authorization: authorized ? "Bearer test-secret" : "Bearer invalid" },
    });
}
function setRun(status: string, failed_count = 0, error_message: string | null = null, has_pending_payouts = false, failed_payout_ids: string[] = []) {
    (query as jest.Mock).mockResolvedValueOnce({ rows: [{ status, failed_count, error_message, has_pending_payouts, failed_payout_ids }] });
}

beforeEach(() => {
    jest.resetAllMocks();
    (getPayoutCutoffAt as jest.Mock).mockImplementation((date: Date) => new Date(date.getTime() - 90 * 60_000));
    jest.useFakeTimers().setSystemTime(new Date("2026-12-11T15:05:00Z"));
    process.env.CRON_SECRET = "test-secret";
    (query as jest.Mock).mockResolvedValue({ rows: [] });
    (hasDuePayouts as jest.Mock).mockResolvedValue(false);
    (reconcileProcessingPayouts as jest.Mock).mockResolvedValue(undefined);
});
afterEach(() => jest.useRealTimers());
afterAll(() => {
    if (previousSecret === undefined) delete process.env.CRON_SECRET;
    else process.env.CRON_SECRET = previousSecret;
});

test("alarms on a missing daily run only when payments are due at the original cutoff", async () => {
    (hasDuePayouts as jest.Mock).mockResolvedValue(true);
    expect((await GET(request())).status).toBe(200);
    expect(getPayoutCutoffAt).toHaveBeenCalledWith(new Date("2026-12-11T14:30:00Z"));
    expect(hasDuePayouts).toHaveBeenCalledWith(new Date("2026-12-11T13:00:00Z"));
    expect(sendNtfyNotification).toHaveBeenCalledWith(expect.objectContaining({
        trigger: "alarm", incidentKey: "payout:daily-reconciliation:2026-12-11",
    }));
});

test("does not alarm when the run is missing but no payments are due", async () => {
    expect((await GET(request())).status).toBe(200);
    expect(hasDuePayouts).toHaveBeenCalledTimes(1);
    expect(sendNtfyNotification).not.toHaveBeenCalled();
});

test.each(["failed", "partial", "blocked", "running"])("alarms on an incomplete %s daily run with due payments", async status => {
    setRun(status);
    (hasDuePayouts as jest.Mock).mockResolvedValue(true);
    expect((await GET(request())).status).toBe(200);
    expect(sendNtfyNotification).toHaveBeenCalledWith(expect.objectContaining({ trigger: "alarm" }));
    expect(hasDuePayouts).toHaveBeenCalledWith(new Date("2026-12-11T13:00:00Z"));
});

test.each(["failed", "partial", "blocked", "running"])("does not alarm on an incomplete %s run when nothing remains due", async status => {
    setRun(status);
    expect((await GET(request())).status).toBe(200);
    expect(sendNtfyNotification).not.toHaveBeenCalled();
});

test("alarms on reserved pending payout records even when no unreserved orders remain", async () => {
    setRun("failed", 1, null, true);
    expect((await GET(request())).status).toBe(200);
    expect(query).toHaveBeenCalledWith(expect.stringContaining("p.status = 'pending'"), ["2026-12-11"]);
    expect(hasDuePayouts).not.toHaveBeenCalled();
    expect(sendNtfyNotification).toHaveBeenCalledWith(expect.objectContaining({ trigger: "alarm" }));
});

test.each(["completed", "processing"])("does not alarm on a normal %s run", async status => {
    setRun(status);
    expect((await GET(request())).status).toBe(200);
    expect(sendNtfyNotification).not.toHaveBeenCalled();
});

test("does not alarm on a normal no-sales run", async () => {
    setRun("blocked", 0, "Nenhum restaurante com valor e chave PIX válidos para pagar.");
    expect((await GET(request())).status).toBe(200);
    expect(sendNtfyNotification).not.toHaveBeenCalled();
});

test.each(["failed", "partial", "processing"])("alarms on a %s run with an unnotified reserved failure", async status => {
    setRun(status, 1, null, false, ["p1"]);
    (query as jest.Mock).mockResolvedValueOnce({ rows: [
        { id: "p1", automation_run_id: "run1", restaurant_name: "Test", amount_cents: 100, failure_reason: "Falha", notice_status: null },
    ] });
    expect((await GET(request())).status).toBe(200);
    expect(query).toHaveBeenNthCalledWith(1, expect.stringContaining("p.status IN ('failed', 'cancelled')"), ["2026-12-11"]);
    expect(query).toHaveBeenNthCalledWith(2, expect.stringContaining("notice.status IS DISTINCT FROM 'sent'"), expect.arrayContaining([["p1"]]));
    expect(sendNtfyNotification).toHaveBeenCalledTimes(1);
    expect(sendNtfyNotification).toHaveBeenCalledWith(expect.objectContaining({
        trigger: "alarm", incidentKey: "payout:unnotified:run1",
    }));
});

test.each(["failed", "partial", "processing"])("does not alarm on a %s run whose only failed payout was already notified", async status => {
    setRun(status, 1, null, false, ["p1"]);
    // The notice-aware SQL excludes failures with a matching sent notice.
    (query as jest.Mock).mockResolvedValueOnce({ rows: [] });
    expect((await GET(request())).status).toBe(200);
    expect(query).toHaveBeenNthCalledWith(2, expect.stringContaining("notice.status IS DISTINCT FROM 'sent'"), expect.arrayContaining([["p1"]]));
    expect(sendNtfyNotification).not.toHaveBeenCalled();
});

test("still alarms on a partial run with pending payouts even if its failed payout was notified", async () => {
    setRun("partial", 1, null, true, ["p1"]);
    (query as jest.Mock).mockResolvedValueOnce({ rows: [] });
    expect((await GET(request())).status).toBe(200);
    expect(sendNtfyNotification).toHaveBeenCalledTimes(1);
    expect(sendNtfyNotification).toHaveBeenCalledWith(expect.objectContaining({
        trigger: "alarm", incidentKey: "payout:daily-reconciliation:2026-12-11",
    }));
});

test("alarms if a processing run has a recorded execution error", async () => {
    setRun("processing", 0, "Erro de validação");
    (hasDuePayouts as jest.Mock).mockResolvedValue(true);
    expect((await GET(request())).status).toBe(200);
    expect(sendNtfyNotification).toHaveBeenCalledWith(expect.objectContaining({ trigger: "alarm" }));
});

test("does not alarm on processing with a historical failure when nothing remains due", async () => {
    setRun("processing", 1, "Erro anterior");
    expect((await GET(request())).status).toBe(200);
    expect(sendNtfyNotification).not.toHaveBeenCalled();
});

test("does not check the daily run before the reconciliation schedule", async () => {
    jest.setSystemTime(new Date("2026-12-11T15:04:59Z"));
    await GET(request());
    expect(reconcileProcessingPayouts).toHaveBeenCalledTimes(1);
    expect(query).not.toHaveBeenCalled();
});

test("preserves authorization", async () => {
    expect((await GET(request(false))).status).toBe(401);
    expect(reconcileProcessingPayouts).not.toHaveBeenCalled();
    expect(query).not.toHaveBeenCalled();
});

test("still checks the daily run if transfer reconciliation throws", async () => {
    setRun("failed");
    (hasDuePayouts as jest.Mock).mockResolvedValue(true);
    (reconcileProcessingPayouts as jest.Mock).mockRejectedValueOnce(new Error("reconcile failed"));
    expect((await GET(request())).status).toBe(500);
    expect(sendNtfyNotification).toHaveBeenCalledWith(expect.objectContaining({ trigger: "alarm" }));
});
