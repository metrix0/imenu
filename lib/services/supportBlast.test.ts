import { isSupportContactExcluded } from "@/lib/services/supportExclusions";
import { createSupportBlast, processSupportBlastQueue, hasRecentGroupBlast } from "./supportBlast";
import { query, withTransaction } from "@/lib/database/sql";
import { checkWahaPhoneExists, sendWahaImage, sendWahaText, sendWahaVideo } from "@/lib/services/wahaClient";
import { createSupabaseServerClient } from "@/lib/database/supabaseServerClient";
import { PLUS_ABANDONED_BLAST_MESSAGE, PLUS_EXPIRY_BLAST_MESSAGES, SINGLE_ORDER_DAY_RECOVERY_MESSAGE, NO_FIRST_ORDER_RECOVERY_MESSAGE, RECOVERY_MESSAGES } from "@/lib/dev/abandonedBlast";
import { ANALYSIS_OUTREACH_MESSAGE, SALES_POTENTIAL_BLAST_MESSAGE } from '@/lib/dev/analysisOutreach';
import { PLUS_CHECKOUT_RECOVERY_MESSAGE } from '@/lib/dev/plusCheckoutRecovery';
import { PLUS_FIRST_MONTH_FEEDBACK_MESSAGES, PLUS_CONVERSION_MESSAGE_COOLDOWN_DAYS } from "@/lib/dev/plusFeedbackBlast";
import { PLUS_ACTIVATION_MESSAGE } from "@/lib/dev/plusActivationBlast";

jest.mock("@/lib/services/supportExclusions", () => ({ isSupportContactExcluded: jest.fn() }));
jest.mock("@/lib/database/sql", () => ({ query: jest.fn(), withTransaction: jest.fn() }));
beforeEach(() => (isSupportContactExcluded as jest.Mock).mockResolvedValue(false));
jest.mock("@/lib/database/supabaseServerClient", () => ({ createSupabaseServerClient: jest.fn() }));
jest.mock("@/lib/services/wahaClient", () => ({
    sendWahaText: jest.fn(),
    sendWahaImage: jest.fn(),
    sendWahaVideo: jest.fn(),
    checkWahaPhoneExists: jest.fn(),
    isWahaHttpErrorStatus: jest.fn(),
}));

beforeEach(() => {
    jest.clearAllMocks();
});

// Unit tests exercise queue outcomes without waiting for the randomized send delay.
async function runMockedQueue() {
    jest.useFakeTimers();
    try {
        const run = processSupportBlastQueue();
        const [result] = await Promise.all([run, jest.runAllTimersAsync()]);
        return result;
    } finally {
        jest.useRealTimers();
    }
}

test("daily Plus activation queues a corrected number and skips the previous invalid number", async () => {
    const invalid = "5511999999999";
    const corrected = "5511988888888";
    const candidate = {
        account_id: "account", restaurant_id: "restaurant", campaign_id: "campaign",
        owner_phone: invalid, store_phone: null, best_day_gmv: 0, total_gmv: 0,
    };
    const write = jest.fn().mockResolvedValue({ rowCount: 1 });
    (withTransaction as jest.Mock).mockImplementation(async fn => fn({ query: write }));
    (query as jest.Mock).mockImplementation(async (sql: string) => {
        if (sql.includes("WITH first_paid AS (")) return { rows: [candidate] };
        if (sql.includes("recipient.attempted_at")) return { rows: [{ phone: invalid }] };
        if (sql.includes("FROM support_whatsapp_connection")) return { rows: [{ desired_state: "connected", status: "WORKING" }] };
        return { rows: [], rowCount: 0 };
    });
    jest.useFakeTimers().setSystemTime(new Date("2026-12-18T21:00:00Z"));
    try {
        await processSupportBlastQueue();
        expect(write).not.toHaveBeenCalled();
        candidate.owner_phone = corrected;
        await processSupportBlastQueue();
        expect(write).toHaveBeenCalledWith(expect.stringContaining("INSERT INTO support_blast_campaigns"),
            expect.arrayContaining([PLUS_ACTIVATION_MESSAGE]));
        const recipients = write.mock.calls.find(([sql]) => String(sql).includes("INSERT INTO support_blast_recipients"));
        expect(JSON.parse(recipients![1][1])).toEqual([expect.objectContaining({ phone: corrected })]);
    } finally {
        jest.useRealTimers();
    }
});

test("dispatch applies the 60-day cooldown only within recovery", async () => {
    let claimCount = 0;
    (query as jest.Mock).mockImplementation(async (sql: string, params: unknown[] = []) => {
        if (sql.includes("WITH claimed AS")) {
            claimCount++;
            if (claimCount > 1) return { rows: [], rowCount: 0 };
            return { rows: [{
                id: 7,
                campaign_id: "c7eaa724-463e-48fb-a51d-e6cbe5cd6841",
                phone: "5511999999999",
                message: "Mensagem de recuperação",
                sender: "blast",
                skip_recent: true,
                campaign_message: SINGLE_ORDER_DAY_RECOVERY_MESSAGE,
            }], rowCount: 1 };
        }
        if (sql.includes("FROM support_whatsapp_connection")) {
            return { rows: [{ session_name: "imenu-blast", status: "WORKING", desired_state: "connected" }], rowCount: 1 };
        }
        if (sql.includes("FROM support_blast_campaigns WHERE id")) {
            return { rows: [{ id: "c7eaa724-463e-48fb-a51d-e6cbe5cd6841" }], rowCount: 1 };
        }
        if (sql.includes("SELECT DISTINCT r.id AS restaurant_id")) {
            return { rows: [{ restaurant_id: "48d60032-7c4f-4d4c-8a0f-9d5ea2a0d754", account_id: "account-1", owner_phone: "5511999999999", store_phone: "5511988888888" }], rowCount: 1 };
        }
        if (sql.includes("GROUP BY o.restaurant_id")) {
            return { rows: [{ eligible: 1 }], rowCount: 1 };
        }
        if (sql.includes("SELECT 1 FROM whatsapp_outbound_messages")) {
            expect(params.slice(3)).toEqual(["recovery", RECOVERY_MESSAGES, 60]);
            expect(sql).toContain("WHERE message = ANY($5::text[])");
            expect(sql).toContain("ELSE campaign_id IN (SELECT id FROM group_campaigns)");
            expect(sql).toContain("ELSE split_part(dedupe_key, ':', 4) IN (SELECT id::text FROM group_campaigns)");
            expect(sql).toContain("dedupe_key LIKE 'support:bulk:%'");
            expect(sql).toContain("updated_at >= NOW() - ($6::int * INTERVAL '1 day')");
            expect(sql).toContain("sent_at >= NOW() - ($6::int * INTERVAL '1 day')");
            expect(sql).not.toContain("status IN ('sending', 'failed')");
            return { rows: [{ found: 1 }], rowCount: 1 };
        }
        return { rows: [], rowCount: 1 };
    });

    const outcome = await runMockedQueue();
    expect(outcome).toEqual({ sent: 0, failed: 0, skipped: 1, disconnected: false });
    expect(sendWahaText).not.toHaveBeenCalled();
    const skipCall = (query as jest.Mock).mock.calls.find(([sql, params]) =>
        String(sql).includes("UPDATE support_blast_recipients SET status = $2") &&
        params?.[0] === 7
    );
    expect(skipCall?.[1]).toEqual([7, "skipped_recent", "O contato recebeu um blast recente do mesmo grupo."]);
});

test.each([
    {group: "plus-analysis" as const, message: ANALYSIS_OUTREACH_MESSAGE, other: PLUS_CHECKOUT_RECOVERY_MESSAGE},
    {group: "plus-checkout" as const, message: PLUS_CHECKOUT_RECOVERY_MESSAGE, other: ANALYSIS_OUTREACH_MESSAGE},
])("conversion cooldown is 60 days for $group only", async ({group, message, other}) => {
    (query as jest.Mock).mockResolvedValue({ rows: [], rowCount: 0 });
    expect(await hasRecentGroupBlast(group, "5511999999999", [])).toBe(false);
    const [sql, params] = (query as jest.Mock).mock.calls[0];
    expect(params.slice(3)).toEqual([group, [message], PLUS_CONVERSION_MESSAGE_COOLDOWN_DAYS]);
    expect(params[5]).toBe(60);
    expect(params[4]).not.toContain(other);
    expect(params[4]).not.toContain(SINGLE_ORDER_DAY_RECOVERY_MESSAGE);
    expect(params[4]).not.toContain(PLUS_FIRST_MONTH_FEEDBACK_MESSAGES[0]);
    expect(params[4]).not.toContain(SALES_POTENTIAL_BLAST_MESSAGE);
    expect(sql).toContain("WHERE $4='plus-analysis' AND credited.status='sent'");
    expect(sql).toContain("credited.context->>'analysis_outreach_credit_run_id' IS NOT NULL");
});

test("manual cooldown excludes both automated outreach groups", async () => {
    (query as jest.Mock).mockResolvedValue({ rows: [], rowCount: 0 });
    expect(await hasRecentGroupBlast("manual", "5511999999999", [])).toBe(false);
    const [sql, params] = (query as jest.Mock).mock.calls[0];
    expect(params[3]).toBe("manual");
    expect(params[4]).toContain(SINGLE_ORDER_DAY_RECOVERY_MESSAGE);
    expect(params[4]).toContain(ANALYSIS_OUTREACH_MESSAGE);
    expect(params[4]).toContain(PLUS_FIRST_MONTH_FEEDBACK_MESSAGES[0]);
    expect(params[4]).toContain(PLUS_EXPIRY_BLAST_MESSAGES[0]);
    expect(sql).toContain("dedupe_key NOT LIKE 'support:bulk:abandoned:%'");
    expect(sql).toContain("THEN campaign_id NOT IN (SELECT id FROM group_campaigns)");
});

test.each([
    {eligible:true,fallback:false,cooldown:false},
    {eligible:false,fallback:false,cooldown:false},
    {eligible:true,fallback:true,cooldown:false},
    {eligible:true,fallback:true,cooldown:true},
    {eligible:false,fallback:false,cooldown:true},
])("D+3 Plus recovery rechecks eligibility and fallback ($eligible, $fallback, $cooldown)", async ({eligible,fallback,cooldown}) => {
    let claimed = false;
    const candidate = { id: "restaurant", account_id: "account", restaurant_name: "Loja", owner_phone: "5511999999999", store_phone: "5511988888888", marketing: 0, assistant: 0 };
    const { buildPlusChurnRecoveryMessage } = await import("@/lib/dev/plusChurn");
    const message = buildPlusChurnRecoveryMessage("Loja", candidate);
    (query as jest.Mock).mockImplementation(async (sql: string) => {
        if (sql.includes("WITH claimed AS")) {
            if (claimed) return { rows: [], rowCount: 0 };
            claimed = true;
            return { rows: [{ id: 7, campaign_id: "campaign", phone: candidate.owner_phone, message,
                sender: "blast", skip_recent: false, campaign_message: PLUS_ABANDONED_BLAST_MESSAGE }], rowCount: 1 };

        }
        if (sql.includes("FROM support_whatsapp_connection")) return { rows: [{ session_name: "imenu-blast", status: "WORKING", desired_state: "connected" }], rowCount: 1 };
        if (sql.includes("SELECT DISTINCT r.id AS restaurant_id")) return { rows: [{ restaurant_id: "restaurant", account_id: "account", owner_phone: "5511999999999", store_phone: "5511988888888" }], rowCount: 1 };
        if (sql.includes("WITH churn_bounds AS")) return { rows: eligible || cooldown ? [candidate] : [], rowCount: Number(eligible || cooldown) };
        if (sql.includes("recipient.attempted_at")) return { rows: cooldown ? [{ phone: candidate.owner_phone }, ...(!eligible ? [{ phone: candidate.store_phone }] : [])] : [] };
        if (sql.includes("SELECT 1 FROM whatsapp_outbound_messages")) return { rows: [], rowCount: 0 };
        return { rows: [], rowCount: 1 };
    });
    (checkWahaPhoneExists as jest.Mock).mockResolvedValue({ numberExists: true, chatId: candidate.owner_phone + "@c.us" });
    if (fallback) {
        if (!cooldown) (checkWahaPhoneExists as jest.Mock).mockResolvedValueOnce({ numberExists: false, chatId: null });
        (checkWahaPhoneExists as jest.Mock).mockResolvedValueOnce({ numberExists: true, chatId: "store@lid" });
    }
    (sendWahaText as jest.Mock).mockResolvedValue(undefined);
    const result = await runMockedQueue();
    expect(result).toMatchObject({ sent: Number(eligible), skipped: Number(!eligible) });
    expect(sendWahaText).toHaveBeenCalledTimes(Number(eligible));
    if (fallback) {
        expect(sendWahaText).toHaveBeenCalledWith("imenu-blast", "store@lid", message);
        expect(query).toHaveBeenCalledWith(expect.stringContaining("SET phone=$2"), [7, candidate.store_phone]);
    }
    if (cooldown) {
        expect(checkWahaPhoneExists).not.toHaveBeenCalledWith("imenu-blast", candidate.owner_phone);
        expect(checkWahaPhoneExists).toHaveBeenCalledTimes(Number(eligible));
    }
});

test.each(PLUS_EXPIRY_BLAST_MESSAGES)("legacy Plus expiry campaigns no longer send", async campaign_message => {
    let claimed = false;
    (query as jest.Mock).mockImplementation(async (sql: string) => {
        if (sql.includes("WITH claimed AS")) {
            if (claimed) return { rows: [], rowCount: 0 };
            claimed = true;
            return { rows: [{ id: 7, campaign_id: "campaign", phone: "5511999999999", message: "legacy",
                sender: "blast", skip_recent: false, campaign_message }], rowCount: 1 };
        }
        if (sql.includes("FROM support_whatsapp_connection")) return { rows: [{ session_name: "imenu-blast", status: "WORKING", desired_state: "connected" }], rowCount: 1 };
        return { rows: [], rowCount: 1 };
    });
    expect(await runMockedQueue()).toMatchObject({ sent: 0, skipped: 1 });
    expect(sendWahaText).not.toHaveBeenCalled();
});

test("paces up to three sends 3–5 seconds apart in one worker run", async () => {
    jest.useFakeTimers();
    jest.setSystemTime(new Date("2026-10-23T23:00:00.000Z"));
    jest.spyOn(Math, "random").mockReturnValue(0); // Minimum 3-second pause.
    const sendTimes: number[] = [];
    let claims = 0;
    (query as jest.Mock).mockImplementation(async (sql: string) => {
        if (sql.includes("WITH claimed AS")) {
            claims++;
            return { rows: [{
                id: claims, campaign_id: "campaign", phone: "5511999999999",
                message: "Mensagem", sender: "blast", skip_recent: false,
                campaign_message: "Mensagem",
            }], rowCount: 1 };
        }
        if (sql.includes("FROM support_whatsapp_connection")) {
            return { rows: [{ session_name: "imenu-blast", status: "WORKING", desired_state: "connected" }], rowCount: 1 };
        }
        if (sql.includes("FROM support_blast_campaigns WHERE id")) return { rows: [{ id: "campaign" }], rowCount: 1 };
        if (sql.includes("SELECT DISTINCT r.id AS restaurant_id")) return { rows: [], rowCount: 0 };
        if (sql.includes("SELECT 1 FROM support_blast_recipients WHERE id")) return { rows: [{ id: claims }], rowCount: 1 };
        return { rows: [], rowCount: 1 };
    });
    (checkWahaPhoneExists as jest.Mock).mockResolvedValue({ numberExists: true, chatId: "5511999999999@c.us" });
    (sendWahaText as jest.Mock).mockImplementation(async () => { sendTimes.push(Date.now()); });
    const start = Date.now();
    try {
        const run = processSupportBlastQueue();
        await jest.advanceTimersByTimeAsync(10_000);
        const result = await run;
        expect(result).toEqual({ sent: 3, failed: 0, skipped: 0, disconnected: false });
        expect(sendTimes).toEqual([start, start + 3_000, start + 6_000]);
        expect(claims).toBe(3);
    } finally {
        jest.useRealTimers();
        jest.restoreAllMocks();
    }
});

test.each([
    { type: "image", extension: "jpg", send: sendWahaImage, other: sendWahaVideo },
    { type: "video", extension: "mp4", send: sendWahaVideo, other: sendWahaImage },
])("$type blast sends once with caption and uses a signed private URL", async ({ type, extension, send, other }) => {
    const path = `campaigns/campaign-15.${extension}`;
    let claims = 0;
    (query as jest.Mock).mockImplementation(async (sql: string) => {
        if (sql.includes("WITH claimed AS")) {
            if (++claims > 1) return { rows: [], rowCount: 0 };
            return { rows: [{
                id: 15, campaign_id: "campaign-15", phone: "5511999999999",
                message: "Oi, Maria!", sender: "blast", skip_recent: false,
                campaign_message: "Oi, {{Nome}}!",
                campaign_image_path: path,
            }], rowCount: 1 };
        }
        if (sql.includes("FROM support_whatsapp_connection")) {
            return { rows: [{ session_name: "imenu-blast", status: "WORKING", desired_state: "connected" }], rowCount: 1 };
        }
        if (sql.includes("FROM support_blast_campaigns WHERE id")) return { rows: [{ id: "campaign-15" }], rowCount: 1 };
        if (sql.includes("SELECT DISTINCT r.id AS restaurant_id")) return { rows: [], rowCount: 0 };
        if (sql.includes("SELECT 1 FROM support_blast_recipients WHERE id")) return { rows: [{ id: 15 }], rowCount: 1 };
        return { rows: [], rowCount: 1 };
    });
    (checkWahaPhoneExists as jest.Mock).mockResolvedValue({ numberExists: true, chatId: "5511999999999@c.us" });
    const createSignedUrl = jest.fn().mockResolvedValue({
        data: { signedUrl: "https://storage.example.com/signed-photo" }, error: null,
    });
    (createSupabaseServerClient as jest.Mock).mockReturnValue({
        storage: { from: jest.fn().mockReturnValue({ createSignedUrl }) },
    });

    const result = await runMockedQueue();
    expect(result).toEqual({ sent: 1, failed: 0, skipped: 0, disconnected: false });
    expect(send).toHaveBeenCalledTimes(1);
    expect(send).toHaveBeenCalledWith(
        "imenu-blast", "5511999999999@c.us", "https://storage.example.com/signed-photo", "Oi, Maria!"
    );
    expect(sendWahaText).not.toHaveBeenCalled();
    expect(other).not.toHaveBeenCalled();
    expect(createSignedUrl).toHaveBeenCalledWith(path, 120);
    const outboundClaim = (query as jest.Mock).mock.calls.find(([sql]) =>
        String(sql).includes("INSERT INTO whatsapp_outbound_messages")
    );
    expect(outboundClaim?.[1]?.[3]).toBe(type);
});

test("recovery ignores stale and out-of-hours campaigns even when daily_limit is NULL", async () => {
    (query as jest.Mock).mockResolvedValue({ rows: [], rowCount: 0 });
    const result = await runMockedQueue();
    const expiry = (query as jest.Mock).mock.calls.find(([sql]) =>
        String(sql).includes("Campanha de recuperação expirada.")
    );
    expect(expiry).toBeDefined();
    expect(expiry![0]).toContain("c.sender = 'blast'");
    expect(expiry![0]).toContain("c.message = ANY($1::text[])");
    expect(expiry![0]).toContain("r.status = 'pending'");
    expect(expiry![0]).toContain("c.created_at AT TIME ZONE 'America/Sao_Paulo'");
    const claim = (query as jest.Mock).mock.calls.find(([sql]) =>
        String(sql).includes("WITH claimed AS")
    );
    expect(claim).toBeDefined();
    expect(claim![0]).toContain("c.sender <> 'blast' OR c.message <> ALL($1::text[])");
    expect(claim![0]).toContain("TIME '08:00'");
    expect(claim![0]).toContain("TIME '21:00'");
    expect(claim![0]).toContain("c.daily_limit IS NULL OR c.message = ANY($3::text[])");
    expect(claim![1][2]).toContain(PLUS_FIRST_MONTH_FEEDBACK_MESSAGES[0]);
    expect(claim![1][2]).toContain(SALES_POTENTIAL_BLAST_MESSAGE);
    expect(claim![0]).toContain("ORDER BY CASE WHEN c.sender='support' AND c.message=$4 THEN 0 WHEN c.sender='support' AND c.message=$6 THEN 1 ELSE 2 END");
    expect(claim![1][1]).toBe(20);
    expect(claim![0]).toContain("WHEN c.message = ANY($8::text[])");
    expect(claim![0]).toContain("WHERE counted.message = ANY($8::text[])");
    expect(claim![1][7]).toContain(SINGLE_ORDER_DAY_RECOVERY_MESSAGE);
    for (const message of PLUS_EXPIRY_BLAST_MESSAGES) {
        expect(claim![1][0]).toContain(message);
        expect(claim![1][7]).not.toContain(message);
    }
    expect(result).toEqual({ sent: 0, failed: 0, skipped: 0, disconnected: false });
    expect(sendWahaText).not.toHaveBeenCalled();
});

test("automatic recovery always uses the shared daily cadence even when a caller provides 5", async () => {
    const write = jest.fn().mockResolvedValue({ rowCount: 1 });
    (withTransaction as jest.Mock).mockImplementation(async (fn) => fn({ query: write }));
    (query as jest.Mock).mockResolvedValue({
        rows: [{ desired_state: "connected", status: "WORKING" }],
    });
    const id = "ba0d64cc-1928-4690-93a5-3cd96af89e02";
    await createSupportBlast({
        sender: "blast", message: SINGLE_ORDER_DAY_RECOVERY_MESSAGE,
        dailyLimit: 5, skipRecent: true, campaignId: id,
        recipients: [{ phone: "5511999999999", message: "Oi, Loja!" }],
    });
    expect(write).toHaveBeenCalledTimes(2);
    expect(write.mock.calls[0][1][3]).toBe(20);
    expect(write.mock.calls[1][1][2]).toBe(20);
});

test.each(PLUS_EXPIRY_BLAST_MESSAGES)("Plus expiry recovery bypasses the shared cadence: %s", async message => {
    const write = jest.fn().mockResolvedValue({ rowCount: 1 });
    (withTransaction as jest.Mock).mockImplementation(async (fn) => fn({ query: write }));
    (query as jest.Mock).mockResolvedValue({ rows: [{ desired_state: "connected", status: "WORKING" }] });
    await createSupportBlast({ sender: "blast", message, dailyLimit: 20, skipRecent: true,
        recipients: [{ phone: "5511999999999", message: "Oi, Loja!" }] });
    expect(write.mock.calls[0][1][3]).toBeNull();
    expect(write.mock.calls[1][1][2]).toBeNull();
});

test("first-month feedback ignores stored cadence and skips recent-contact checks", async () => {
    const write = jest.fn().mockResolvedValue({ rowCount: 1 });
    (withTransaction as jest.Mock).mockImplementation(async (fn) => fn({ query: write }));
    (query as jest.Mock).mockResolvedValue({ rows: [{ desired_state: "connected", status: "WORKING" }] });
    await createSupportBlast({ sender: "support", message: PLUS_FIRST_MONTH_FEEDBACK_MESSAGES[0],
        dailyLimit: 5, skipRecent: false, recipients: [{ phone: "5511999999999", message: "Oi, Loja!" }] });
    expect(write.mock.calls[0][1][3]).toBeNull();
    expect(write.mock.calls[1][1][2]).toBeNull();
});

test("manual support blast cadence remains unchanged", async () => {
    const write = jest.fn().mockResolvedValue({ rowCount: 1 });
    (withTransaction as jest.Mock).mockImplementation(async (fn) => fn({ query: write }));
    (query as jest.Mock).mockResolvedValue({
        rows: [{ desired_state: "connected", status: "WORKING" }],
    });
    await createSupportBlast({
        sender: "support", message: "Aviso personalizado",
        dailyLimit: 5, skipRecent: true,
        recipients: [{ phone: "5511999999999", message: "Aviso personalizado" }],
    });
    expect(write.mock.calls[0][1][3]).toBe(5);
    expect(write.mock.calls[1][1][2]).toBe(5);
});

test("Plus sales potential inherits the unlimited lifecycle cadence", async () => {
    const write = jest.fn().mockResolvedValue({ rowCount: 1 });
    (withTransaction as jest.Mock).mockImplementation(async (fn) => fn({ query: write }));
    (query as jest.Mock).mockResolvedValue({ rows: [{ desired_state: "connected", status: "WORKING" }] });
    await createSupportBlast({ sender: "support", message: SALES_POTENTIAL_BLAST_MESSAGE,
        dailyLimit: 5, skipRecent: false, recipients: [{ phone: "5511999999999", message: "Oi, Loja!" }] });
    expect(write.mock.calls[0][1][3]).toBeNull();
    expect(write.mock.calls[1][1][2]).toBeNull();
});

test.each([ANALYSIS_OUTREACH_MESSAGE, PLUS_CHECKOUT_RECOVERY_MESSAGE])("conversion campaigns ignore an individual daily cap", async message => {
    const write = jest.fn().mockResolvedValue({ rowCount: 1 });
    (withTransaction as jest.Mock).mockImplementation(async fn => fn({ query: write }));
    (query as jest.Mock).mockResolvedValue({ rows: [{ desired_state: "connected", status: "WORKING" }] });
    await createSupportBlast({ sender: "support", message, dailyLimit: 1, skipRecent: true,
        recipients: [{ phone: "5511999999999", message: "Oi, Loja!" }] });
    expect(write.mock.calls[0][1][3]).toBeNull();
    expect(write.mock.calls[1][1][2]).toBeNull();
});
