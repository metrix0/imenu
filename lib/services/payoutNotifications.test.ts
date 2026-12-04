import { query } from "@/lib/database/sql";
import { checkWahaPhoneExists, sendWahaText } from "@/lib/services/wahaClient";
import { alarmUnnotifiedPayoutFailures, notifyPayoutProblem, notifyUpcomingPayoutPixProblem } from "./payoutNotifications";
import { MISSING_PIX_KEY_REASON, MISSING_PIX_TYPE_REASON, PAYOUT_BLAST_AUTOMATIONS } from "./payoutAutomation";
import { sendNtfyNotification } from "@/lib/services/ntfy";
import { recordDevAlert } from "@/lib/dev/health";

jest.mock("@/lib/database/sql", () => ({ query: jest.fn() }));
jest.mock("@/lib/services/supportExclusions", () => ({ isSupportContactExcluded: jest.fn().mockResolvedValue(false) }));
jest.mock("@/lib/services/wahaClient", () => ({ checkWahaPhoneExists: jest.fn(), sendWahaText: jest.fn() }));
jest.mock("@/lib/services/ntfy", () => ({ sendNtfyNotification: jest.fn() }));
jest.mock("@/lib/dev/health", () => ({ recordDevAlert: jest.fn() }));

beforeEach(() => {
    jest.clearAllMocks();
    const claims = new Set<string>();
    (query as jest.Mock).mockImplementation(async (sql: string, values: unknown[]) => {
        if (sql.includes("FROM restaurants r")) return { rows: [{ owner_phone: "11999999999", store_phone: "31986491086", session_name: "blast", status: "WORKING", desired_state: "connected", day: "2026-11-04" }], rowCount: 1 };
        if (sql.startsWith("INSERT")) {
            const key = String(values[0]);
            if (claims.has(key)) return { rows: [], rowCount: 0 };
            claims.add(key); return { rows: [{ dedupe_key: key }], rowCount: 1 };
        }
        return { rows: [], rowCount: 1 };
    });
    (checkWahaPhoneExists as jest.Mock).mockResolvedValue({ numberExists: true, chatId: "5511999999999@c.us" });
    (sendWahaText as jest.Mock).mockResolvedValue(undefined);
});

test("concurrent missing-key and failure notices share one daily atomic claim", async () => {
    await Promise.all([notifyPayoutProblem("restaurant", "missing-key"), notifyPayoutProblem("restaurant", "failed")]);
    expect(sendWahaText).toHaveBeenCalledTimes(1);
    expect(query).toHaveBeenCalledWith(expect.stringContaining("ON CONFLICT(dedupe_key) DO NOTHING"), expect.arrayContaining(["support:payout:2026-11-04:restaurant"]));
});

test("a malformed owner phone falls back to the valid store phone for payout and preventive notices", async () => {
    const row = { owner_phone: "(55) 31986-4910", store_phone: "31986491086", session_name: "blast", status: "WORKING", desired_state: "connected", day: "2026-11-04" };
    (checkWahaPhoneExists as jest.Mock).mockResolvedValue({ numberExists: true, chatId: "5531986491086@c.us" });
    (query as jest.Mock).mockResolvedValueOnce({ rows: [row], rowCount: 1 });
    await notifyPayoutProblem("restaurant", "missing-key");
    (query as jest.Mock).mockResolvedValueOnce({ rows: [row], rowCount: 1 });
    await expect(notifyUpcomingPayoutPixProblem("restaurant", "2026-11-04")).resolves.toBe(true);
    expect(checkWahaPhoneExists).toHaveBeenCalledTimes(2);
    expect(checkWahaPhoneExists).toHaveBeenNthCalledWith(1, "blast", "5531986491086");
    expect(checkWahaPhoneExists).toHaveBeenNthCalledWith(2, "blast", "5531986491086");
    expect(sendWahaText).toHaveBeenNthCalledWith(1, "blast", "5531986491086@c.us", PAYOUT_BLAST_AUTOMATIONS["missing-key"].message);
    expect(sendWahaText).toHaveBeenNthCalledWith(2, "blast", "5531986491086@c.us", PAYOUT_BLAST_AUTOMATIONS.preflight.message);
});

test("a valid owner phone retains priority over the store phone", async () => {
    await notifyPayoutProblem("restaurant", "missing-key");
    expect(checkWahaPhoneExists).toHaveBeenCalledTimes(1);
    expect(checkWahaPhoneExists).toHaveBeenCalledWith("blast", "5511999999999");
});

test("two invalid phones do not claim or send a payout notice", async () => {
    (query as jest.Mock).mockResolvedValueOnce({ rows: [{ owner_phone: "123", store_phone: "456", session_name: "blast", status: "WORKING", desired_state: "connected", day: "2026-11-04" }], rowCount: 1 });
    await notifyPayoutProblem("restaurant", "missing-key");
    expect(query).toHaveBeenCalledTimes(1);
    expect(checkWahaPhoneExists).not.toHaveBeenCalled();
    expect(sendWahaText).not.toHaveBeenCalled();
});

test("a failed/uncertain WhatsApp attempt is not sent again the same day", async () => {
    (sendWahaText as jest.Mock).mockRejectedValue(new Error("timeout"));
    await expect(notifyPayoutProblem("restaurant", "failed")).resolves.toBeUndefined();
    await notifyPayoutProblem("restaurant", "failed");
    expect(sendWahaText).toHaveBeenCalledTimes(1);
    expect(query).toHaveBeenCalledWith(expect.stringContaining("status='failed'"), expect.arrayContaining(["timeout"]));
});

test("different restaurants have independent daily claims", async () => {
    await notifyPayoutProblem("one", "missing-key"); await notifyPayoutProblem("two", "missing-key");
    expect(sendWahaText).toHaveBeenCalledTimes(2);
});

test("sends the dedicated missing PIX type notice over the existing blast connection", async () => {
    await notifyPayoutProblem("restaurant", "missing-type");
    expect(sendWahaText).toHaveBeenCalledWith("blast", "5511999999999@c.us", PAYOUT_BLAST_AUTOMATIONS["missing-type"].message);
});

test("successful preventive Pix WhatsApp messages do not create dev alerts", async () => {
    await expect(notifyUpcomingPayoutPixProblem("restaurant", "2026-11-04")).resolves.toBe(true);
    expect(sendWahaText).toHaveBeenCalledTimes(1);
    expect(query).toHaveBeenCalledWith(expect.stringContaining("status='sent'"), expect.any(Array));
    expect(recordDevAlert).not.toHaveBeenCalled();
});

test("the evening warning has its own daily claim and uses the preventive message", async () => {
    await Promise.all([
        notifyUpcomingPayoutPixProblem("restaurant", "2026-11-04"),
        notifyUpcomingPayoutPixProblem("restaurant", "2026-11-04"),
    ]);
    await notifyPayoutProblem("restaurant", "failed");

    expect(sendWahaText).toHaveBeenCalledTimes(2);
    expect(sendWahaText).toHaveBeenNthCalledWith(1, "blast", "5511999999999@c.us", PAYOUT_BLAST_AUTOMATIONS.preflight.message);
    expect(sendWahaText).toHaveBeenNthCalledWith(2, "blast", "5511999999999@c.us", PAYOUT_BLAST_AUTOMATIONS.failed.message);
    expect(recordDevAlert).toHaveBeenCalledTimes(1);
    expect(recordDevAlert).toHaveBeenCalledWith(expect.objectContaining({ title: "Aviso de repasse enviado" }));
});

test("messages require the owner to edit Loja for safety and contain no actual PIX data", () => {
    for (const { message } of Object.values(PAYOUT_BLAST_AUTOMATIONS)) {
        expect(message).toMatch(/aba (?:Loja|\*Loja\*)/);
        expect(message).toContain("Por segurança");
        expect(message).toContain("somente você");
    }
});

test('does not alarm when there are no failed payouts lacking a confirmed notice', async () => {
    (query as jest.Mock).mockResolvedValueOnce({ rows: [] });
    await alarmUnnotifiedPayoutFailures(["p1"]);
    expect(sendNtfyNotification).not.toHaveBeenCalled();
});

test('alarms once per failed batch when the automatic restaurant notice was not confirmed', async () => {
    (query as jest.Mock).mockResolvedValueOnce({ rows: [
        { id: 'p1', automation_run_id: 'run1', restaurant_name: 'CN Burger', amount_cents: 198, failure_reason: 'Falha Asaas', notice_status: null },
        { id: 'p2', automation_run_id: 'run1', restaurant_name: 'Restaurante 2', amount_cents: 500, failure_reason: null, notice_status: 'failed' },
    ] });
    await alarmUnnotifiedPayoutFailures(["p1", "p2"]);
    expect(sendNtfyNotification).toHaveBeenCalledTimes(1);
    expect(sendNtfyNotification).toHaveBeenCalledWith(expect.objectContaining({
        trigger: 'alarm',
        incidentKey: 'payout:unnotified:run1',
        message: expect.stringContaining('CN Burger: R$ 1.98'),
    }));
    const sql = (query as jest.Mock).mock.calls[0][0] as string;
    expect(sql).toContain("p.status IN ('failed','cancelled')");
    expect(sql).toContain("p.id = ANY($6::uuid[])");
    expect(sql).toContain("to_char(NOW() AT TIME ZONE 'America/Sao_Paulo'");
    expect(sql).toContain("notice.status IS DISTINCT FROM 'sent'");
    expect(sql).toContain("notice.status IS DISTINCT FROM 'sending'");
    expect(sql).toContain("CASE p.failure_reason WHEN $4 THEN $2::text[] WHEN $5 THEN $3::text[] ELSE $1::text[] END");
    expect((query as jest.Mock).mock.calls[0][1]).toEqual([
        [PAYOUT_BLAST_AUTOMATIONS.failed.message, expect.stringContaining("Não foi possível concluir seu repasse iMenu")],
        [PAYOUT_BLAST_AUTOMATIONS["missing-key"].message, expect.stringContaining("Seu repasse iMenu está pendente porque sua loja não tem uma chave PIX cadastrada")],
        [PAYOUT_BLAST_AUTOMATIONS["missing-type"].message, expect.stringContaining("Seu repasse iMenu está pendente porque o tipo da sua chave PIX não está cadastrado")],
        MISSING_PIX_KEY_REASON,
        MISSING_PIX_TYPE_REASON,
        ["p1", "p2"],
    ]);
});

test('does not block reconciliation when phone alarm delivery fails', async () => {
    (query as jest.Mock).mockResolvedValueOnce({ rows: [
        { id: 'p3', automation_run_id: null, restaurant_name: 'R', amount_cents: 99, failure_reason: null, notice_status: 'failed' },
    ] });
    (sendNtfyNotification as jest.Mock).mockRejectedValueOnce(new Error('ntfy down'));
    await expect(alarmUnnotifiedPayoutFailures(["p3"])).resolves.toBeUndefined();
    expect(sendNtfyNotification).toHaveBeenCalledWith(expect.objectContaining({ incidentKey: 'payout:unnotified:p3' }));
});

test("payout uses store WhatsApp only after owner is confirmed unavailable", async () => {
    (checkWahaPhoneExists as jest.Mock).mockResolvedValueOnce({ numberExists: false, chatId: null })
        .mockResolvedValueOnce({ numberExists: true, chatId: "store@lid" });
    await notifyPayoutProblem("restaurant", "failed");
    expect(checkWahaPhoneExists).toHaveBeenNthCalledWith(1, "blast", "5511999999999");
    expect(checkWahaPhoneExists).toHaveBeenNthCalledWith(2, "blast", "5531986491086");
    expect(sendWahaText).toHaveBeenCalledTimes(1);
    expect(sendWahaText).toHaveBeenCalledWith("blast", "store@lid", expect.any(String));
});
