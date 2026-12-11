import { GET, POST } from "./route";
import { createClient } from "@supabase/supabase-js";
import { query } from "@/lib/database/sql";
import {
    createPayoutPlan,
    getAsaasBalance,
    getPayoutDashboardData,
    getPayoutDashboardOverview,
    markPayoutPaidManually,
    retryFailedPayout,
    sendPayouts,
} from "@/lib/services/payouts";
import {
    assertMercadoPagoPayoutConfigured,
    transferMercadoPagoToAsaas,
} from "@/lib/services/mercadoPagoPayout";

jest.mock("@supabase/supabase-js", () => ({ createClient: jest.fn() }));
jest.mock("@/lib/database/sql", () => ({ query: jest.fn() }));
jest.mock("@/lib/services/payouts", () => ({
    createPayoutPlan: jest.fn(),
    getAsaasBalance: jest.fn(),
    getPayoutCutoffAt: jest.fn(() => new Date("2026-10-23T00:00:00Z")),
    getPayoutDashboardData: jest.fn(),
    getPayoutDashboardOverview: jest.fn(),
    markPayoutPaidManually: jest.fn(),
    retryFailedPayout: jest.fn(),
    sendPayouts: jest.fn(),
    PayoutValidationError: class extends Error {},
}));
jest.mock("@/lib/services/mercadoPagoPayout", () => ({
    assertMercadoPagoPayoutConfigured: jest.fn(),
    transferMercadoPagoToAsaas: jest.fn(),
}));

const originalUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
const originalAnon = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
const originalProductionUrl = process.env.IMENU_SUPPORT_PUBLIC_URL;

function request() {
    return POST(
        new Request("https://example.com/api/dev/payout", {
            method: "POST",
            headers: {
                authorization: "Bearer token",
                "content-type": "application/json",
            },
            body: JSON.stringify({ action: "fund_asaas" }),
        })
    );
}

beforeEach(() => {
    jest.clearAllMocks();
    process.env.NEXT_PUBLIC_SUPABASE_URL = "https://example.supabase.co";
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = "anon";
    process.env.IMENU_SUPPORT_PUBLIC_URL = "https://www.imenuapp.com.br";
    (query as jest.Mock).mockResolvedValue({ rows: [{ cents: "0" }], rowCount: 1 });
    (createClient as jest.Mock).mockReturnValue({
        auth: {
            getUser: jest.fn(async () => ({
                data: { user: { email: "joaovralmeida@hotmail.com" } },
                error: null,
            })),
        },
    });
    (createPayoutPlan as jest.Mock).mockResolvedValue({
        totalNetCents: 10_000,
        sendable: [
            {
                row: {
                    payments: [
                        { id: "order-b" },
                        { id: "order-a" },
                    ],
                },
            },
        ],
    });
    (getAsaasBalance as jest.Mock).mockResolvedValue(2_500);
    (transferMercadoPagoToAsaas as jest.Mock).mockResolvedValue({
        transactionStatus: "processed",
    });
});

afterAll(() => {
    if (originalUrl === undefined) delete process.env.NEXT_PUBLIC_SUPABASE_URL;
    else process.env.NEXT_PUBLIC_SUPABASE_URL = originalUrl;
    if (originalAnon === undefined) delete process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
    else process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = originalAnon;
    if (originalProductionUrl === undefined) delete process.env.IMENU_SUPPORT_PUBLIC_URL;
    else process.env.IMENU_SUPPORT_PUBLIC_URL = originalProductionUrl;
});

it.each([
    [undefined, false],
    ["true", false],
    [true, true],
])("requires an explicit boolean to confirm retry after a later payout (%j)", async (confirmedLaterPayout, expected) => {
    (retryFailedPayout as jest.Mock).mockResolvedValue({ paidCount: 1 });

    const response = await POST(new Request("https://example.com/api/dev/payout", {
        method: "POST",
        headers: { authorization: "Bearer token", "content-type": "application/json" },
        body: JSON.stringify({ retryPayoutId: "original-payout", confirmedLaterPayout }),
    }));

    expect(response.status).toBe(200);
    expect(retryFailedPayout).toHaveBeenCalledWith("original-payout", expected);
});

it("funds only the current Asaas shortfall through Mercado Pago", async () => {
    const response = await request();

    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({
        success: true,
        skipped: false,
        amountCents: 7_500,
        requiredCents: 10_000,
        asaasBalanceBeforeCents: 2_500,
    });
    expect(assertMercadoPagoPayoutConfigured).toHaveBeenCalledTimes(1);
    expect(transferMercadoPagoToAsaas).toHaveBeenCalledWith(
        expect.objectContaining({
            amountCents: 7_500,
            clientReference: expect.stringMatching(
                /^imenu-mp-manual-[0-9a-f]{16}-7500$/
            ),
        })
    );
});

it("does not create a payout when Asaas already covers the pending repasses", async () => {
    (getAsaasBalance as jest.Mock).mockResolvedValue(10_000);

    const response = await request();

    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({
        success: true,
        skipped: true,
        amountCents: 0,
    });
    expect(assertMercadoPagoPayoutConfigured).not.toHaveBeenCalled();
    expect(transferMercadoPagoToAsaas).not.toHaveBeenCalled();
});

it("blocks staging from funding the production Asaas account", async () => {
    delete process.env.IMENU_SUPPORT_PUBLIC_URL;
    const response = await request();
    expect(response.status).toBe(403);
    expect(createPayoutPlan).not.toHaveBeenCalled();
    expect(transferMercadoPagoToAsaas).not.toHaveBeenCalled();
});

test("loads staging payout dashboard without reconciling production records", async () => {
    delete process.env.IMENU_SUPPORT_PUBLIC_URL;
    (getPayoutDashboardData as jest.Mock).mockResolvedValue({ payables: [], history: [], automationRuns: [] });
    const response = await GET(new Request("https://example.com/api/dev/payout", {
        headers: { authorization: "Bearer token" },
    }));
    expect(response.status).toBe(200);
    expect(getPayoutDashboardData).toHaveBeenCalledWith({ readOnly: true });
    expect(await response.json()).not.toHaveProperty("outstandingPayoutCents");
    expect(query).not.toHaveBeenCalled();
});

it("loads the authenticated overview without waiting for provider verification", async () => {
    (getPayoutDashboardOverview as jest.Mock).mockResolvedValue({ asaasConfigured: true, payables: [{ grossCents: 10000, canSend: false }] });
    const response = await GET(new Request("https://example.com/api/dev/payout?section=overview", {
        headers: { authorization: "Bearer token" },
    }));
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ payables: [{ grossCents: 10000, canSend: false }] });
    expect(getPayoutDashboardOverview).toHaveBeenCalledTimes(1);
    expect(getPayoutDashboardData).not.toHaveBeenCalled();
    expect(sendPayouts).not.toHaveBeenCalled();
});

it("blocks unauthenticated overview reads", async () => {
    const response = await GET(new Request("https://example.com/api/dev/payout?section=overview"));
    expect(response.status).toBe(401);
    expect(getPayoutDashboardOverview).not.toHaveBeenCalled();
});

it("blocks unauthenticated payout reads and transfers", async () => {
    const read = await GET(new Request("https://example.com/api/dev/payout"));
    const transfer = await POST(new Request("https://example.com/api/dev/payout", { method: "POST" }));

    expect(read.status).toBe(401);
    expect(transfer.status).toBe(401);
    expect(createPayoutPlan).not.toHaveBeenCalled();
    expect(transferMercadoPagoToAsaas).not.toHaveBeenCalled();
});

it("blocks non-admin users from payout reads and transfers", async () => {
    (createClient as jest.Mock).mockReturnValue({
        auth: {
            getUser: jest.fn(async () => ({
                data: { user: { email: "other@example.com" } },
                error: null,
            })),
        },
    });
    const headers = { authorization: "Bearer non-admin-token" };
    const read = await GET(new Request("https://example.com/api/dev/payout", { headers }));
    const transfer = await POST(new Request("https://example.com/api/dev/payout", {
        method: "POST",
        headers,
    }));

    expect(read.status).toBe(403);
    expect(transfer.status).toBe(403);
    expect(createPayoutPlan).not.toHaveBeenCalled();
    expect(transferMercadoPagoToAsaas).not.toHaveBeenCalled();
});

it("sends only the selected restaurants with the reviewed cutoff and fee", async () => {
    const restaurantIds = ["30000000-0000-4000-8000-000000000001","30000000-0000-4000-8000-000000000002"];
    (sendPayouts as jest.Mock).mockResolvedValue({paidCount:2,processingCount:0,failedCount:0});
    const response = await POST(new Request("https://example.com/api/dev/payout", {
        method:"POST",headers:{authorization:"Bearer token","content-type":"application/json"},
        body:JSON.stringify({restaurantIds,cutoffAt:"2026-10-23T00:00:00.000Z",discountPercent:1,adjustToOnePercent:true}),
    }));
    expect(response.status).toBe(200);
    expect(sendPayouts).toHaveBeenCalledWith(expect.objectContaining({
        restaurantIds,cutoffAt:new Date("2026-10-23T00:00:00.000Z"),discountPercent:1,adjustToOnePercent:true,
    }));
    expect(transferMercadoPagoToAsaas).not.toHaveBeenCalled();
});

describe("mark payout as paid manually", () => {
    const payoutId = "30000000-0000-4000-8000-000000000001";
    const restaurantId = "30000000-0000-4000-8000-000000000002";
    const post = (body: unknown) => POST(new Request("https://example.com/api/dev/payout", {
        method: "POST",
        headers: { authorization: "Bearer token", "content-type": "application/json" },
        body: JSON.stringify(body),
    }));

    it("marks a failed payout without sending money", async () => {
        (markPayoutPaidManually as jest.Mock).mockResolvedValue({
            payoutId, amountCents: 9900, restaurantName: "Loja",
        });
        const response = await post({ action: "mark_paid", payoutId, expectedAmountCents: 9900 });
        expect(response.status).toBe(200);
        expect(markPayoutPaidManually).toHaveBeenCalledWith({ payoutId, expectedAmountCents: 9900 });
        expect(sendPayouts).not.toHaveBeenCalled();
        expect(transferMercadoPagoToAsaas).not.toHaveBeenCalled();
    });

    it("marks only a restaurant's reviewed cutoff amount", async () => {
        (markPayoutPaidManually as jest.Mock).mockResolvedValue({
            payoutId, amountCents: 9900, restaurantName: "Loja",
        });
        const response = await post({
            action: "mark_paid", restaurantId, cutoffAt: "2026-10-23T00:00:00.000Z",
            expectedAmountCents: 9900,
        });
        expect(response.status).toBe(200);
        expect(markPayoutPaidManually).toHaveBeenCalledWith({
            restaurantId, cutoffAt: new Date("2026-10-23T00:00:00.000Z"),
            expectedAmountCents: 9900,
        });
        expect(sendPayouts).not.toHaveBeenCalled();
    });

    it.each([
        { payoutId, restaurantId, expectedAmountCents: 9900 },
        { restaurantId, expectedAmountCents: 9900 },
        { payoutId: "invalid", expectedAmountCents: 9900 },
        { payoutId, expectedAmountCents: 0 },
    ])("rejects invalid manual confirmation %j", async fields => {
        const response = await post({ action: "mark_paid", ...fields });
        expect(response.status).toBe(400);
        expect(markPayoutPaidManually).not.toHaveBeenCalled();
    });

    it("blocks manual payout status changes on staging", async () => {
        delete process.env.IMENU_SUPPORT_PUBLIC_URL;
        const response = await post({ action: "mark_paid", payoutId, expectedAmountCents: 9900 });
        expect(response.status).toBe(403);
        expect(markPayoutPaidManually).not.toHaveBeenCalled();
    });
});
