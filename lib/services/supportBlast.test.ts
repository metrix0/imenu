import { isSupportContactExcluded } from "@/lib/services/supportExclusions";
import { createSupportBlast, processSupportBlastQueue } from "./supportBlast";
import { query, withTransaction } from "@/lib/database/sql";
import { checkWahaPhoneExists, sendWahaImage, sendWahaText } from "@/lib/services/wahaClient";
import { createSupabaseServerClient } from "@/lib/database/supabaseServerClient";
import { PLUS_EXPIRY_BLAST_MESSAGES, SINGLE_ORDER_DAY_RECOVERY_MESSAGE, NO_FIRST_ORDER_RECOVERY_MESSAGE, RECOVERY_SHARED_COOLDOWN_DAYS } from "@/lib/dev/abandonedBlast";
import { PLUS_FIRST_MONTH_FEEDBACK_MESSAGES } from "@/lib/dev/plusFeedbackBlast";

jest.mock("@/lib/services/supportExclusions", () => ({ isSupportContactExcluded: jest.fn() }));
jest.mock("@/lib/database/sql", () => ({ query: jest.fn(), withTransaction: jest.fn() }));
beforeEach(() => (isSupportContactExcluded as jest.Mock).mockResolvedValue(false));
jest.mock("@/lib/database/supabaseServerClient", () => ({ createSupabaseServerClient: jest.fn() }));
jest.mock("@/lib/services/wahaClient", () => ({
    sendWahaText: jest.fn(),
    sendWahaImage: jest.fn(),
    checkWahaPhoneExists: jest.fn(),
    isWahaHttpErrorStatus: jest.fn(),
}));

beforeEach(() => {
    jest.clearAllMocks();
});

test("dispatch applies the 10-day history to sent blasts and excludes feedback", async () => {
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
            return { rows: [{ restaurant_id: "48d60032-7c4f-4d4c-8a0f-9d5ea2a0d754", account_id: "account-1" }], rowCount: 1 };
        }
        if (sql.includes("GROUP BY o.restaurant_id")) {
            return { rows: [{ eligible: 1 }], rowCount: 1 };
        }
        if (sql.includes("SELECT 1 FROM whatsapp_outbound_messages")) {
            expect(params.slice(3)).toEqual([true, PLUS_FIRST_MONTH_FEEDBACK_MESSAGES, 10]);
            expect(sql).toContain("WHERE $4::boolean AND message = ANY($5::text[])");
            expect(sql).toContain("campaign_id NOT IN (SELECT id FROM feedback_campaigns)");
            expect(sql).toContain("split_part(dedupe_key, ':', 4) NOT IN (SELECT id::text FROM feedback_campaigns)");
            expect(sql).toContain("dedupe_key LIKE 'support:bulk:%'");
            expect(sql).toContain("updated_at >= NOW() - ($6::int * INTERVAL '1 day')");
            expect(sql).toContain("sent_at >= NOW() - ($6::int * INTERVAL '1 day')");
            expect(sql).not.toContain("status IN ('sending', 'failed')");
            return { rows: [{ found: 1 }], rowCount: 1 };
        }
        return { rows: [], rowCount: 1 };
    });

    const outcome = await processSupportBlastQueue();
    expect(outcome).toEqual({ sent: 0, failed: 0, skipped: 1, disconnected: false });
    expect(sendWahaText).not.toHaveBeenCalled();
    const skipCall = (query as jest.Mock).mock.calls.find(([sql, params]) =>
        String(sql).includes("UPDATE support_blast_recipients SET status = $2") &&
        params?.[0] === 7
    );
    expect(skipCall?.[1]).toEqual([7, "skipped_recent", "O contato recebeu um blast nos últimos 10 dias."]);
});

test.each([SINGLE_ORDER_DAY_RECOVERY_MESSAGE, NO_FIRST_ORDER_RECOVERY_MESSAGE])(
    "dispatch blocks activation blast after ANY recovery blast within 60 days (%s)", async (message) => {
        let claimed = false;
        (query as jest.Mock).mockImplementation(async (sql: string, params: unknown[] = []) => {
            if (sql.includes("WITH claimed AS")) {
                if (claimed) return { rows: [], rowCount: 0 };
                claimed = true;
                return { rows: [{
                    id: 7, campaign_id: "campaign", phone: "5511999999999",
                    message: "Loja", sender: "blast", skip_recent: true,
                    campaign_message: message,
                }], rowCount: 1 };
            }
            if (sql.includes("FROM support_whatsapp_connection")) {
                return { rows: [{ session_name: "imenu-blast", status: "WORKING", desired_state: "connected" }], rowCount: 1 };
            }
            if (sql.includes("FROM support_blast_campaigns WHERE id")) return { rows: [{ id: "campaign" }], rowCount: 1 };
            if (sql.includes("SELECT DISTINCT r.id AS restaurant_id")) {
                return { rows: [{ restaurant_id: "48d60032-7c4f-4d4c-8a0f-9d5ea2a0d754", account_id: "account-1" }], rowCount: 1 };
            }
            if (sql.includes("GROUP BY o.restaurant_id")) return { rows: [{ eligible: 1 }], rowCount: 1 };
            if (sql.includes("SELECT 1 FROM orders o")) return { rows: [], rowCount: 0 };
            if (sql.includes("SELECT 1 FROM whatsapp_outbound_messages")) return { rows: [], rowCount: 0 };
            if (sql.includes("FROM support_blast_recipients recipient") &&
                sql.includes("outbound.dedupe_key LIKE 'support:bulk:abandoned:%'")) {
                expect(params).toEqual(["5511999999999", "5511999999999@c.us", RECOVERY_SHARED_COOLDOWN_DAYS]);
                expect(sql).toContain("campaign.sender = 'blast'");
                expect(sql).not.toContain("campaign.message =");
                expect(sql).toContain("recipient.status = 'sent'");
                return { rows: [{ found: 1 }], rowCount: 1 };
            }
            return { rows: [], rowCount: 1 };
        });

        const result = await processSupportBlastQueue();
        expect(result).toMatchObject({ sent: 0, skipped: 1 });
        expect(sendWahaText).not.toHaveBeenCalled();
        expect((query as jest.Mock).mock.calls.some(([sql, params]) =>
            String(sql).includes("UPDATE support_blast_recipients SET status = $2") &&
            params?.[1] === "skipped_recent" &&
            String(params?.[2]).includes("60 dias")
        )).toBe(true);
    }
);

test.each(PLUS_EXPIRY_BLAST_MESSAGES.flatMap((message, version) => [
    { message, version, stillChurned: true },
    { message, version, stillChurned: false },
]))("Plus churn rechecks expiry before sending (template $version, eligible $stillChurned)", async ({ message, stillChurned }) => {
    let claimed = false;
    (query as jest.Mock).mockImplementation(async (sql: string) => {
        if (sql.includes("WITH claimed AS")) {
            if (claimed) return { rows: [], rowCount: 0 };
            claimed = true;
            return { rows: [{
                id: 7, campaign_id: "campaign", phone: "5511999999999", message: "Plus acabou",
                sender: "blast", skip_recent: true, campaign_message: message,
            }], rowCount: 1 };
        }
        if (sql.includes("FROM support_whatsapp_connection")) {
            return { rows: [{ session_name: "imenu-blast", status: "WORKING", desired_state: "connected" }], rowCount: 1 };
        }
        if (sql.includes("SELECT DISTINCT r.id AS restaurant_id")) {
            return { rows: [{ restaurant_id: "restaurant", account_id: "account" }], rowCount: 1 };
        }
        if (sql.includes("WITH churn_bounds AS")) return { rows: [], rowCount: Number(stillChurned) };
        if (sql.includes("SELECT 1 FROM whatsapp_outbound_messages")) return { rows: [], rowCount: 0 };
        return { rows: [], rowCount: 1 };
    });
    (checkWahaPhoneExists as jest.Mock).mockResolvedValue({ numberExists: true, chatId: "5511999999999@c.us" });
    (sendWahaText as jest.Mock).mockResolvedValue(undefined);

    const result = await processSupportBlastQueue();
    expect(result).toMatchObject({ sent: Number(stillChurned), skipped: Number(!stillChurned) });
    expect(sendWahaText).toHaveBeenCalledTimes(Number(stillChurned));
    expect((query as jest.Mock).mock.calls.some(([sql]) => sql.includes("SELECT 1 FROM orders"))).toBe(false);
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

test("image blast sends once with caption and uses a signed private URL", async () => {
    let claims = 0;
    (query as jest.Mock).mockImplementation(async (sql: string) => {
        if (sql.includes("WITH claimed AS")) {
            if (++claims > 1) return { rows: [], rowCount: 0 };
            return { rows: [{
                id: 15, campaign_id: "campaign-15", phone: "5511999999999",
                message: "Oi, Maria!", sender: "blast", skip_recent: false,
                campaign_message: "Oi, {{Nome}}!",
                campaign_image_path: "campaigns/campaign-15.jpg",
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

    const result = await processSupportBlastQueue();
    expect(result).toEqual({ sent: 1, failed: 0, skipped: 0, disconnected: false });
    expect(sendWahaImage).toHaveBeenCalledTimes(1);
    expect(sendWahaImage).toHaveBeenCalledWith(
        "imenu-blast", "5511999999999@c.us", "https://storage.example.com/signed-photo", "Oi, Maria!"
    );
    expect(sendWahaText).not.toHaveBeenCalled();
    expect(createSignedUrl).toHaveBeenCalledWith("campaigns/campaign-15.jpg", 120);
    const outboundClaim = (query as jest.Mock).mock.calls.find(([sql]) =>
        String(sql).includes("INSERT INTO whatsapp_outbound_messages")
    );
    expect(outboundClaim?.[1]?.[3]).toBe("image");
});

test("recovery ignores stale and out-of-hours campaigns even when daily_limit is NULL", async () => {
    (query as jest.Mock).mockResolvedValue({ rows: [], rowCount: 0 });
    const result = await processSupportBlastQueue();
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
    expect(claim![0]).toContain("c.daily_limit IS NULL");
    expect(claim![1][1]).toBe(20);
    expect(claim![0]).toContain("WHEN c.message = ANY($9::text[])");
    expect(claim![0]).toContain("WHERE counted.message = ANY($9::text[])");
    expect(claim![1][8]).toContain(SINGLE_ORDER_DAY_RECOVERY_MESSAGE);
    for (const message of PLUS_EXPIRY_BLAST_MESSAGES) {
        expect(claim![1][0]).toContain(message);
        expect(claim![1][8]).not.toContain(message);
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
