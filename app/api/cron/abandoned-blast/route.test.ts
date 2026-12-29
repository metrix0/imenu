import { GET } from "./route";
import { getTodayRecoveryForecast } from "@/lib/dev/abandonedBlastPlan";
import { PLUS_ABANDONED_BLAST_MESSAGE, SINGLE_ORDER_DAY_RECOVERY_MESSAGE, NO_FIRST_ORDER_RECOVERY_MESSAGE, RECOVERY_MESSAGES, RECOVERY_COOLDOWN_DAYS } from "@/lib/dev/abandonedBlast";
import { PLUS_FIRST_MONTH_FEEDBACK_MESSAGES } from "@/lib/dev/plusFeedbackBlast";
import { query } from "@/lib/database/sql";
import { createSupportBlast } from "@/lib/services/supportBlast";

jest.mock("@/lib/database/sql", () => ({ query: jest.fn() }));
jest.mock("@/lib/services/supportBlast", () => ({
    createSupportBlast: jest.fn(),
    normalizeBlastPhone: (phone: string) => phone,
}));

const phone = "5511999999999";
const request = () => new Request("https://example.com/api/cron/abandoned-blast", {
    headers: { authorization: "Bearer test-secret" },
});
const mockQuery = query as jest.Mock;
const mockBlast = createSupportBlast as jest.Mock;

beforeEach(() => {
    jest.useFakeTimers().setSystemTime(new Date("2026-10-22T22:00:00Z"));
    process.env.CRON_SECRET = "test-secret";
    mockQuery.mockImplementation(async (sql: string, params: unknown[] = []) => {
        if (sql.includes("AS total FROM support_blast_recipients")) return { rows: [{ total: 0 }] };
        if (sql.includes("WITH first_month AS")) return { rows: [] };
        if (sql.includes("SELECT DISTINCT phone FROM support_blast_recipients")) {
            return { rows: params[3] === 60 ? [{ phone }] : [] };
        }
        if (sql.includes("completed AS (")) {
            return { rows: [{ account_id: "account-1", restaurant_name: "Loja", owner_phone: phone, has_plus: false }] };
        }
        return { rows: [] };
    });
    mockBlast.mockResolvedValue("campaign-id");
});

afterEach(() => {
    jest.useRealTimers();
    delete process.env.CRON_SECRET;
    jest.clearAllMocks();
});

test("recovery checks the 60-day cooldown in both history sources only within the recovery group", async () => {
    const response = await GET(request());
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({
        day: "2026-10-22", eligible: 1, queued: 0, feedbackQueued: 0,
    });
    expect(mockBlast).not.toHaveBeenCalled();

    const [historySql, historyParams] = mockQuery.mock.calls.find(([sql]) =>
        String(sql).includes("SELECT DISTINCT phone FROM support_blast_recipients")
    )!;
    expect(historyParams).toEqual([[phone], [phone + "@c.us"], RECOVERY_MESSAGES, RECOVERY_COOLDOWN_DAYS]);
    expect(historySql).toContain("sent_at >= NOW() - ($4::int * INTERVAL '1 day')");
    expect(historySql).toContain("updated_at >= NOW() - ($4::int * INTERVAL '1 day')");
    expect(historySql).toContain("campaign_id IN (SELECT id FROM recovery_campaigns)");
    expect(historySql).toContain("split_part(dedupe_key, ':', 4) IN (SELECT id::text FROM recovery_campaigns)");
    expect(historySql).toContain("dedupe_key LIKE 'support:bulk:%'");
    expect(historySql).toContain("status IN ('pending', 'processing')");
    const eligibilitySql = mockQuery.mock.calls.find(([sql]) => String(sql).includes("completed AS ("))?.[0] as string;
    expect(eligibilitySql).toContain("o.created_at >= clock.as_of - INTERVAL '30 days'");
});

test("invalid-number cooldown follows the phone across campaigns before allocating recovery slots", async () => {
    let ownerPhone = phone;
    mockQuery.mockImplementation(async (sql: string) => {
        if (sql.includes("SELECT DISTINCT recipient.phone") && sql.includes("recipient.attempted_at")) {
            return { rows: [{ phone: "(11) 99999-9999" }] };
        }
        if (sql.includes("AS total FROM support_blast_recipients")) return { rows: [{ total: 0 }] };
        if (sql.includes("per_restaurant AS (")) {
            return { rows: [{ account_id: "account-1", restaurant_name: "Loja", owner_phone: ownerPhone }] };
        }
        return { rows: [] };
    });

    expect(await (await GET(request())).json()).toMatchObject({ eligible: 1, queued: 0 });
    expect(mockBlast).not.toHaveBeenCalled();
    const [sql, params] = mockQuery.mock.calls.find(([sql]) => String(sql).includes("recipient.attempted_at"))!;
    expect(sql).toContain("recipient.status = 'failed' AND recipient.error = $1");
    expect(sql).toContain("recipient.attempted_at >= NOW() - ($2::int * INTERVAL '1 day')");
    expect(params).toEqual(["Número não existe no WhatsApp.", 15]);

    ownerPhone = "5511988888888";
    expect(await (await GET(request())).json()).toMatchObject({ eligible: 1, queued: 1 });
    expect(mockBlast).toHaveBeenCalledWith(expect.objectContaining({
        recipients: [{ phone: ownerPhone, message: expect.stringContaining("Loja") }],
    }));
});

test.each([
    ["single_day", SINGLE_ORDER_DAY_RECOVERY_MESSAGE, "per_restaurant AS ("],
    ["no_first_order", NO_FIRST_ORDER_RECOVERY_MESSAGE, "r.onboarding_completed_at >= clock.as_of"],
] as const)("recovery %s shares the 60-day group cooldown", async (_kind, template, candidateSql) => {
    let previouslyBlasted = true;
    mockQuery.mockImplementation(async (sql: string, params: unknown[] = []) => {
        if (sql.includes("AS total FROM support_blast_recipients")) return { rows: [{ total: 0 }] };
        if (sql.includes("WITH first_month AS")) return { rows: [] };
        if (sql.includes(candidateSql)) {
            return { rows: [{ account_id: "account-1", restaurant_name: "Loja", owner_phone: phone }] };
        }
        if (sql.includes("SELECT DISTINCT phone FROM support_blast_recipients")) {
            expect(params).toEqual([[phone], [phone + "@c.us"], RECOVERY_MESSAGES, RECOVERY_COOLDOWN_DAYS]);
            expect(sql).toContain("campaign_id IN (SELECT id FROM recovery_campaigns)");
            return { rows: previouslyBlasted ? [{ phone }] : [] };
        }
        return { rows: [] };
    });

    expect(await (await GET(request())).json()).toMatchObject({ queued: 0 });
    expect(mockBlast).not.toHaveBeenCalled();

    previouslyBlasted = false;
    expect(await (await GET(request())).json()).toMatchObject({ queued: 1 });
    expect(mockBlast).toHaveBeenCalledWith(expect.objectContaining({
        message: template, recipients: [{ phone, message: expect.stringContaining("Loja") }],
    }));
});

test("Plus churn is unlimited while iMenu churn keeps the shared 20/day quota", async () => {
    mockQuery.mockImplementation(async (sql: string) => {
        if (sql.includes("AS total FROM support_blast_recipients")) return { rows: [{ total: 0 }] };
        if (sql.includes("WITH first_month AS")) return { rows: [] };
        if (sql.includes("completed AS (") || sql.includes("WITH churn_bounds AS")) {
            const rows = Array.from({ length: 44 }, (_, i) => ({
                account_id: `account-${i + 1}`,
                restaurant_name: `Loja ${i + 1}`,
                owner_phone: `551199999${String(i + 1).padStart(4, "0")}`,
                store_phone: i === 21 ? "(11) 99999-0022" : null,
                has_plus: false,
            }));
            return { rows: sql.includes("WITH churn_bounds AS") ? rows.slice(0, 22) : rows.slice(22) };
        }
        if (sql.includes("AS gmv_cents")) return { rows: Array.from({ length: 44 }, (_, i) => ({
            account_id: `account-${i + 1}`, gmv_cents: (i + 1) * 10000,
        })) };
        return { rows: [] };
    });

    const response = await GET(request());
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ queued: 42, eligible: 44 });
    const calls = mockBlast.mock.calls.map(([arg]) => arg);
    expect(calls.reduce((sum, arg) => sum + arg.recipients.length, 0)).toBe(42);
    expect(calls.map(arg => arg.dailyLimit)).toEqual([null, 20]);
    expect(calls.map(arg => arg.skipRecent)).toEqual([false, true]);
    expect(calls.every(arg => arg.sender === "blast")).toBe(true);
    const selected = calls.flatMap(arg => arg.recipients.map((row: { phone: string }) => row.phone));
    expect(selected).toEqual([...Array.from({ length: 22 }, (_, i) => 22 - i), ...Array.from({ length: 20 }, (_, i) => 44 - i)].map(i => `551199999${String(i).padStart(4, "0")}`));
});

test.each([
    [19, ["5511999990003"]],
    [18, ["5511999990003", "5511999990002"]],
    [17, ["5511999990003", "5511999990002", "5511999990001"]],
])("free churn ranks separate numbers first with %i slots already used", async (alreadyQueued, expected) => {
    const candidates = [
        { account_id: "shared", restaurant_name: "Shared", owner_phone: "5511999990001", store_phone: "(11) 99999-0001" },
        { account_id: "separate-low", restaurant_name: "Separate Low", owner_phone: "5511999990002", store_phone: "5511988880002" },
        { account_id: "separate-high", restaurant_name: "Separate High", owner_phone: "5511999990003", store_phone: "5511988880003" },
    ];
    mockQuery.mockImplementation(async (sql: string) => {
        if (sql.includes("completed AS (")) return { rows: candidates };
        if (sql.includes("per_restaurant AS (")) return { rows: [
            { account_id: "activation", restaurant_name: "Activation", owner_phone: "5511999990004" },
        ] };
        if (sql.includes("AS gmv_cents")) return { rows: [
            { account_id: "shared", gmv_cents: 90000 },
            { account_id: "separate-low", gmv_cents: 10000 },
            { account_id: "separate-high", gmv_cents: 20000 },
            { account_id: "activation", gmv_cents: 100000 },
        ] };
        if (sql.includes("AS total FROM support_blast_recipients")) return { rows: [{ total: alreadyQueued }] };
        return { rows: [] };
    });

    expect(await (await GET(request())).json()).toMatchObject({ eligible: 4, queued: expected.length });
    expect(mockBlast).toHaveBeenCalledTimes(1);
    expect(mockBlast.mock.calls[0][0].recipients.map((row: { phone: string }) => row.phone)).toEqual(expected);
});

test("activation ranks by GMV without the old 60-day preference", async () => {
    const candidates = [
        { account_id: "high-blasted", restaurant_name: "High Blasted", owner_phone: "5511999990001" },
        { account_id: "low-fresh", restaurant_name: "Low Fresh", owner_phone: "5511999990002" },
        { account_id: "high-fresh", restaurant_name: "High Fresh", owner_phone: "5511999990003" },
        { account_id: "low-blasted", restaurant_name: "Low Blasted", owner_phone: "5511999990004" },
    ];
    const amounts: Record<string, number> = {
        "high-blasted": 90000, "low-fresh": 10000, "high-fresh": 40000, "low-blasted": 20000,
    };
    mockQuery.mockImplementation(async (sql: string, params: unknown[] = []) => {
        if (sql.includes("WITH first_month AS")) return { rows: [] };
        if (sql.includes("per_restaurant AS (")) return { rows: candidates };
        if (sql.includes("AS gmv_cents")) {
            return { rows: candidates.map(row => ({
                account_id: row.account_id, gmv_cents: amounts[row.account_id],
            })) };
        }
        if (sql.includes("AS total FROM support_blast_recipients")) return { rows: [{ total: 0 }] };
        return { rows: [] };
    });
    const response = await GET(request());
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ queued: 4, eligible: 4 });
    const messages = mockBlast.mock.calls.flatMap(([input]) =>
        input.recipients.map((r: { message: string }) => r.message)
    ) as string[];
    expect(messages).toEqual([
        expect.stringContaining("High Blasted"),
        expect.stringContaining("High Fresh"),
        expect.stringContaining("Low Blasted"),
        expect.stringContaining("Low Fresh"),
    ]);
});

test("unlimited Plus churn does not consume the last shared slot; iMenu churn outranks activation", async () => {
    const plus = { account_id: "plus", restaurant_name: "Expired Plus", owner_phone: "5511999990001" };
    const free = { account_id: "free", restaurant_name: "Churned Free", owner_phone: "5511999990002", has_plus: false };
    const activation = { account_id: "activation", restaurant_name: "Fresh Activation", owner_phone: "5511999990003" };
    mockQuery.mockImplementation(async (sql: string) => {
        if (sql.includes("WITH churn_bounds AS")) return { rows: [plus] };
        if (sql.includes("completed AS (")) return { rows: [free] };
        if (sql.includes("per_restaurant AS (")) return { rows: [activation] };
        if (sql.includes("AS gmv_cents")) return { rows: [
            { account_id: plus.account_id, gmv_cents: 100 },
            { account_id: free.account_id, gmv_cents: 200 },
            { account_id: activation.account_id, gmv_cents: 100000 },
        ] };
        if (sql.includes("AS total FROM support_blast_recipients")) return { rows: [{ total: 19 }] };
        return { rows: [] };
    });
    expect(await (await GET(request())).json()).toMatchObject({ queued: 2, eligible: 3 });
    expect(mockBlast.mock.calls.flatMap(([arg]) => arg.recipients.map((row: { phone: string }) => row.phone)).sort())
        .toEqual([plus.owner_phone, free.owner_phone].sort());
});

test("Plus forecast and enqueue use D+3 expiry eligibility even if feedback is also queued for the phone", async () => {
    mockQuery.mockImplementation(async (sql: string) => {
        if (sql.includes("WITH first_month AS")) {
            return { rows: [{ addon_id: "other-addon", account_id: "other-account", restaurant_name: "Outra Loja", owner_phone: phone, pix_first: true }] };
        }
        if (sql.includes("WITH churn_bounds AS")) {
            return { rows: [{ account_id: "expired-plus", restaurant_name: "Loja", owner_phone: phone, marketing: 0, assistant: 0 }] };
        }
        return { rows: [] };
    });
    jest.setSystemTime(new Date("2026-10-22T20:00:00Z"));
    expect(await getTodayRecoveryForecast("churned_plus")).toEqual({
        day: "2026-10-22", accounts: new Set(["expired-plus"]),
    });
    expect(mockBlast).not.toHaveBeenCalled();

    jest.setSystemTime(new Date("2026-10-22T22:00:00Z"));
    expect(await (await GET(request())).json()).toMatchObject({ queued: 1, feedbackQueued: 1 });
    expect(mockBlast).toHaveBeenCalledWith(expect.objectContaining({
        message: PLUS_ABANDONED_BLAST_MESSAGE,
        recipients: [{ phone, message: expect.stringContaining("o iMenu Plus da loja Loja venceu há alguns dias") }],
    }));
    const [sql] = mockQuery.mock.calls.find(([sql]) => sql.includes("WITH churn_bounds AS"))!;
    expect(sql).toContain("(NOW() AT TIME ZONE 'America/Sao_Paulo')::date - 3");
    expect(sql).toContain("(NOW() AT TIME ZONE 'America/Sao_Paulo')::date - 2");
    expect(sql).toContain("public.imenu_plus_effective_end(addon) >= bounds.start_at");
    expect(sql).toContain("public.imenu_plus_effective_end(addon) < bounds.end_at");
    expect(sql).toContain("public.imenu_plus_has_access(addon, NOW())");
    expect(sql).toContain("public.imenu_plus_effective_end(renewed) >= bounds.end_at");
    expect(sql).toContain("p.usage_end");
});

test("capped recovery does not replenish its daily limit after campaigns are queued", async () => {
    mockQuery.mockImplementation(async (sql: string) => {
        if (sql.includes("AS total FROM support_blast_recipients")) return { rows: [{ total: 20 }] };
        if (sql.includes("WITH first_month AS")) return { rows: [] };
        if (sql.includes("completed AS (")) return { rows: [{ account_id: "account-1", restaurant_name: "Loja", owner_phone: phone }] };
        return { rows: [] };
    });
    const body = await (await GET(request())).json();
    expect(body).toMatchObject({ queued: 0 });
    expect(mockBlast).not.toHaveBeenCalled();
});

test("first-month feedback queues all eligible customers with Pix before card", async () => {
    mockQuery.mockImplementation(async (sql: string) => {
        if (sql.includes("AS total FROM support_blast_recipients")) return { rows: [{ total: 0 }] };
        if (sql.includes("WITH first_month AS")) return { rows: [
            ...Array.from({ length: 6 }, (_, i) => ({
                addon_id: `addon-pix-${i}`, account_id: `pix-${i}`,
                restaurant_name: `Pix ${i}`, owner_phone: `551198888${String(i).padStart(4, "0")}`, pix_first: true,
            })),
            ...Array.from({ length: 2 }, (_, i) => ({
                addon_id: `addon-card-${i}`, account_id: `card-${i}`,
                restaurant_name: `Cartao ${i}`, owner_phone: `551197777${String(i).padStart(4, "0")}`, pix_first: false,
            })),
        ] };
        return { rows: [] };
    });
    const body = await (await GET(request())).json();
    expect(body).toMatchObject({ feedbackQueued: 8, queued: 0, feedbackError: false });
    expect(mockBlast).toHaveBeenCalledTimes(1);
    const args = mockBlast.mock.calls[0][0];
    expect(args).toMatchObject({ sender: "support", dailyLimit: null, skipRecent: false });
    expect(args.recipients).toHaveLength(8);
    expect(args.recipients.slice(0, 6).every((r: { message: string }) => r.message.includes("Pix"))).toBe(true);
});

test("feedback excludes previous contacts without a daily cap", async () => {
    mockQuery.mockImplementation(async (sql: string) => {
        if (sql.includes("AS total FROM support_blast_recipients")) return { rows: [{ total: 0 }] };
        if (sql.includes("WITH first_month AS")) return { rows: Array.from({ length: 6 }, (_, i) => ({
            addon_id: `addon-${i}`, account_id: `acc-${i}`,
            restaurant_name: `Restaurante ${i}`, owner_phone: `551196666${String(i).padStart(4, "0")}`, pix_first: true,
        })) };
        if (sql.includes("SELECT DISTINCT recipient.phone, NULL::text AS account_id")) return { rows: [{ phone: "5511966660000" }] };
        return { rows: [] };
    });
    const body = await (await GET(request())).json();
    expect(body).toMatchObject({ feedbackQueued: 5 });
    const args = mockBlast.mock.calls[0][0];
    expect(args.recipients.map((r: { phone: string }) => r.phone)).toEqual(["5511966660001", "5511966660002", "5511966660003", "5511966660004", "5511966660005"]);
});

test("Plus churn bypasses recovery cooldown even for the same account", async () => {
    mockQuery.mockImplementation(async (sql: string) => {
        if (sql.includes("WITH churn_bounds AS")) return { rows: [{ account_id: "same", restaurant_name: "Loja", owner_phone: phone }] };
        if (sql.includes("completed AS (")) return { rows: [{ account_id: "same", restaurant_name: "Loja", owner_phone: phone, has_plus: false }] };
        if (sql.includes("SELECT DISTINCT phone FROM support_blast_recipients")) return { rows: [{ phone }] };
        return { rows: [] };
    });
    expect(await (await GET(request())).json()).toMatchObject({ queued: 1, eligible: 2 });
    expect(mockBlast).toHaveBeenCalledWith(expect.objectContaining({ message: PLUS_ABANDONED_BLAST_MESSAGE, dailyLimit: null, skipRecent: false }));
});

test("outside 19h São Paulo does not schedule messages", async () => {
    jest.setSystemTime(new Date("2026-10-22T23:00:00Z"));
    expect(await (await GET(request())).json()).toMatchObject({ skipped: "outside_sending_hour" });
    expect(mockQuery).not.toHaveBeenCalled();
    expect(mockBlast).not.toHaveBeenCalled();
});

test("a skipped recent contact can re-enter the feedback queue before expiry", async () => {
    mockQuery.mockImplementation(async (sql: string) => {
        if (sql.includes("WITH first_month AS")) {
            expect(sql).toContain("::date BETWEEN");
            expect(sql).toContain("::date + 1 AND");
            expect(sql).toContain("::date + 7");
            return { rows: [{ account_id: "eligible", restaurant_name: "Loja", owner_phone: phone }] };
        }
        if (sql.includes("SELECT DISTINCT recipient.phone, NULL::text AS account_id")) {
            expect(sql).toContain("recipient.status NOT IN ('failed','skipped_recent','pending','processing')");
            expect(sql).toContain("outbound.status IN ('sending','sent')");
        }
        return { rows: [] };
    });
    expect(await (await GET(request())).json()).toMatchObject({ feedbackQueued: 1 });
    expect(mockBlast).toHaveBeenCalledWith(expect.objectContaining({ skipRecent: false, dailyLimit: null }));
});
