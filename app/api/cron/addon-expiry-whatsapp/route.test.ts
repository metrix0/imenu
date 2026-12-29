import { GET } from "./route";
import { query } from "@/lib/database/sql";
import { checkWahaPhoneExists, sendWahaText } from "@/lib/services/wahaClient";
import { CARD_RENEWAL_FAILURE_MESSAGE, CARD_RENEWAL_PENDING_MESSAGE, buildCardRenewalGraceMessage } from "@/lib/services/addonExpiryMessage";
import { expiryUsageSql } from "@/lib/dev/plusUsage";
import { IA_PLUS_BENEFITS, IA_PLUS_BONUSES } from "@/lib/addons/products";

jest.mock("@/lib/services/supportExclusions", () => ({ isSupportContactExcluded: jest.fn().mockResolvedValue(false) }));
jest.mock("@/lib/database/sql", () => ({ query: jest.fn() }));
jest.mock("@/lib/services/wahaClient", () => ({ isWahaHttpErrorStatus: (error: { status?: number }, status: number) => error.status === status, sendWahaText: jest.fn(), checkWahaPhoneExists: jest.fn() }));

const makeRequest = (authorized = true) =>
    new Request("https://example.com/api/cron/addon-expiry-whatsapp", {
        headers: authorized ? { authorization: "Bearer cron-test-secret" } : {},
    });
const baseRow = {
    restaurant_id: "restaurant-1",
    addon_id: "addon-1",
    product_key: "ia_plus",
    owner_phone: "11912345678",
    store_phone: null as string | null,
};

const failedRenewal = { ...baseRow, addon_id: "addon-1", renewal_date: "2026-11-14", renewal_status: "OVERDUE", still_active: false, access_until: "2026-11-18T03:00:00Z" };

function mockDatabase(rows: Array<typeof baseRow & { reminder_kind: "pix" | "card" }>, claimed = true, failures: Array<typeof failedRenewal> = [], usage: Record<string, unknown>[] | Error = []) {
    (query as jest.Mock).mockImplementation(async (sql: string) => {
        if (sql.includes("support_whatsapp_connection")) {
            return { rows: [{ session_name: "support-session" }], rowCount: 1 };
        }
        if (sql.includes("FROM public.restaurant_addons ra")) {
            return { rows, rowCount: rows.length };
        }
        if (sql === expiryUsageSql) {
            if (usage instanceof Error) throw usage;
            return { rows: usage, rowCount: usage.length };
        }
        if (sql.includes("FROM public.restaurant_addons a\n")) {
            return { rows: failures, rowCount: failures.length };
        }
        if (sql.includes("INSERT INTO public.whatsapp_outbound_messages")) {
            return { rows: claimed ? [{ dedupe_key: "claim" }] : [], rowCount: claimed ? 1 : 0 };
        }
        return { rows: [], rowCount: 1 };
    });
}

beforeEach(() => {
    jest.resetAllMocks();
    (require("@/lib/services/supportExclusions").isSupportContactExcluded as jest.Mock).mockResolvedValue(false);
    (checkWahaPhoneExists as jest.Mock).mockResolvedValue({ numberExists: true, chatId: null });
    process.env.CRON_SECRET = "cron-test-secret";
    (sendWahaText as jest.Mock).mockResolvedValue({});
});

afterAll(() => {
    delete process.env.CRON_SECRET;
});

it("rejects unauthenticated requests without accessing subscriptions", async () => {
    expect((await GET(makeRequest(false))).status).toBe(401);
    expect(query).not.toHaveBeenCalled();
});

it("selects day-30 Pix reminders and day-29 canceled paid-card reminders", async () => {
    mockDatabase([]);
    expect((await GET(makeRequest())).status).toBe(200);
    const sql = (query as jest.Mock).mock.calls.find(([statement]) =>
        String(statement).includes("FROM public.restaurant_addons ra")
    )?.[0] as string;
    expect(sql).toContain("(NOW() AT TIME ZONE 'America/Sao_Paulo')::date + 1");
    expect(sql).toContain("ra.payment_provider = 'mercadopago'");
    expect(sql).toContain("ra.payzu_recurrence_id IS NULL");
    expect(sql).toContain("ra.payment_provider = 'asaas'");
    expect(sql).toContain("ra.status = 'canceled'");
    expect(sql).toContain("ra.asaas_subscription_id IS NOT NULL");
    expect(sql).toContain("payment.billing_type");
    expect(sql).toContain("payment.paid_at IS NOT NULL");
    expect(sql).toContain("ra.product_key = 'ia_plus'");
    expect(sendWahaText).not.toHaveBeenCalled();
});

it("groups Pix and canceled-card notices into one correct WhatsApp message", async () => {
    mockDatabase([
        { ...baseRow, reminder_kind: "pix" },
        { ...baseRow, reminder_kind: "card" },
    ]);
    const response = await GET(makeRequest());
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual(expect.objectContaining({
        restaurants: 1, sent: 1, failed: 0,
    }));
    expect(sendWahaText).toHaveBeenCalledTimes(1);
    const [session, chat, message] = (sendWahaText as jest.Mock).mock.calls[0];
    expect(session).toBe("support-session");
    expect(chat).toBe("5511912345678@c.us");
    expect(message).toContain("iMenu Plus");
    expect(message).not.toContain("QR Code Mesa");
    expect(message).toContain("vence amanhã");
    expect(message).toContain("A renovação via Pix ou cartão cancelado não será automática.");
    for (const feature of [...IA_PLUS_BENEFITS, ...IA_PLUS_BONUSES]) {
        expect(message.split("\n")).toContain(`• ${feature.title}`);
    }
    expect(message).not.toContain("Limites ampliados do Assistente IA");
    expect(message).toContain("Atualizações de pedidos pelo WhatsApp");
    expect(message).not.toContain("termina hoje");
});

it("keeps the existing per-restaurant daily deduplication", async () => {
    mockDatabase([{ ...baseRow, reminder_kind: "card" }], false);
    const response = await GET(makeRequest());
    expect(await response.json()).toEqual(expect.objectContaining({
        restaurants: 1, sent: 0, skipped: 1,
    }));
    expect(sendWahaText).not.toHaveBeenCalled();
    expect(query).not.toHaveBeenCalledWith(expiryUsageSql, expect.anything());
});

it("falls back to store WhatsApp when the owner is not on WhatsApp", async () => {
    mockDatabase([{ ...baseRow, store_phone: "11999999999", reminder_kind: "pix" }]);
    (checkWahaPhoneExists as jest.Mock).mockResolvedValueOnce({ numberExists: false, chatId: null })
        .mockResolvedValueOnce({ numberExists: true, chatId: "store@lid" });
    expect(await (await GET(makeRequest())).json()).toMatchObject({ sent: 1 });
    expect(sendWahaText).toHaveBeenCalledTimes(1);
    expect(sendWahaText).toHaveBeenCalledWith("support-session", "store@lid", expect.any(String));
});

it("selects recent unpaid card renewals, not canceled cards, first payments or renewed accounts", async () => {
    mockDatabase([]);
    expect((await GET(makeRequest())).status).toBe(200);
    const sql = (query as jest.Mock).mock.calls.find(([statement]) =>
        String(statement).includes("FROM public.restaurant_addons a\n")
    )?.[0] as string;
    expect(sql).toContain("a.status IN ('active', 'past_due')");
    expect(sql).toContain("a.canceled_at IS NULL");
    expect(sql).toContain("a.payment_provider = 'asaas'");
    expect(sql).toContain("a.asaas_subscription_id IS NOT NULL");
    expect(sql).toContain("public.imenu_plus_card_due_date(a) <=");
    expect(sql).toContain("INTERVAL '7 days'");
    expect(sql).toContain("UPPER(renewal.billing_type) = 'CREDIT_CARD'");
    expect(sql).toContain("('OVERDUE', 'CREDIT_CARD_CAPTURE_REFUSED')");
    expect(sql).toContain("UPPER(renewal.status) = 'PENDING'");
    expect(sql).toContain("(public.imenu_plus_effective_end(a) AT TIME ZONE 'America/Sao_Paulo')::date - 1");
    expect(sql).toContain("renewal.paid_at IS NULL");
    expect(sql).toContain("paid.paid_at IS NOT NULL");
    expect(sql).toContain("public.imenu_plus_has_access(other)");
    expect(sendWahaText).not.toHaveBeenCalled();
});

it("sends a payment failure message once per renewal independently of the expiry reminder", async () => {
    mockDatabase([], true, [failedRenewal]);
    const response = await GET(makeRequest());
    expect(await response.json()).toEqual(expect.objectContaining({ restaurants: 1, sent: 1, failed: 0 }));
    expect(sendWahaText).toHaveBeenCalledTimes(1);
    expect(sendWahaText).toHaveBeenCalledWith("support-session", "5511912345678@c.us", CARD_RENEWAL_FAILURE_MESSAGE);
    const claim = (query as jest.Mock).mock.calls.find(([statement]) =>
        String(statement).includes("INSERT INTO public.whatsapp_outbound_messages")
    );
    expect(claim?.[1]?.[0]).toBe("support:addon-renewal-failure:restaurant-1:addon-1:2026-11-14");
    expect(CARD_RENEWAL_FAILURE_MESSAGE).toContain("pagamento da renovação");
    expect(CARD_RENEWAL_FAILURE_MESSAGE).not.toContain("cancelada");
    expect(CARD_RENEWAL_FAILURE_MESSAGE).not.toContain("vence amanhã");
});

it("does not resend an already claimed failed renewal on another day", async () => {
    mockDatabase([], false, [failedRenewal]);
    const response = await GET(makeRequest());
    expect(await response.json()).toEqual(expect.objectContaining({ sent: 0, skipped: 1 }));
    expect(sendWahaText).not.toHaveBeenCalled();
});

it("warns on pending renewals on the final grace day using the existing renewal key", async () => {
    mockDatabase([], true, [{ ...failedRenewal, renewal_status: "PENDING", still_active: true }]);
    expect(await (await GET(makeRequest())).json()).toMatchObject({ sent: 1 });
    expect(sendWahaText).toHaveBeenCalledWith("support-session", "5511912345678@c.us", CARD_RENEWAL_PENDING_MESSAGE);
    expect(CARD_RENEWAL_PENDING_MESSAGE).toContain("à meia-noite");
    expect(query).toHaveBeenCalledWith(expect.stringContaining("whatsapp_outbound_messages.status='failed'"), [
        "support:addon-renewal-failure:restaurant-1:addon-1:2026-11-14", "restaurant-1", "5511912345678@c.us",
    ]);
});

it("does not duplicate a pending warning when a renewal failure was already claimed", async () => {
    mockDatabase([], false, [{ ...failedRenewal, renewal_status: "PENDING", still_active: true }]);
    expect(await (await GET(makeRequest())).json()).toMatchObject({ sent: 0, skipped: 1 });
    expect(sendWahaText).not.toHaveBeenCalled();
});

it("uses suspension copy if a pending renewal is first noticed after the grace period", async () => {
    mockDatabase([], true, [{ ...failedRenewal, renewal_status: "PENDING" }]);
    expect(await (await GET(makeRequest())).json()).toMatchObject({ sent: 1 });
    expect(sendWahaText).toHaveBeenCalledWith("support-session", "5511912345678@c.us", CARD_RENEWAL_FAILURE_MESSAGE);
});

it("keeps the original confirmed failure warning during grace", async () => {
    mockDatabase([], true, [{ ...failedRenewal, still_active: true }]);
    expect(await (await GET(makeRequest())).json()).toMatchObject({ sent: 1 });
    expect(sendWahaText).toHaveBeenCalledWith("support-session", "5511912345678@c.us", buildCardRenewalGraceMessage(failedRenewal.access_until));
});

it("uses the existing owner-to-store WhatsApp fallback for a failed renewal", async () => {
    mockDatabase([], true, [{ ...failedRenewal, store_phone: "11999999999" }]);
    (checkWahaPhoneExists as jest.Mock).mockResolvedValueOnce({ numberExists: false, chatId: null })
        .mockResolvedValueOnce({ numberExists: true, chatId: "store@lid" });
    expect(await (await GET(makeRequest())).json()).toMatchObject({ sent: 1 });
    expect(sendWahaText).toHaveBeenCalledTimes(1);
    expect(sendWahaText).toHaveBeenCalledWith("support-session", "store@lid", CARD_RENEWAL_FAILURE_MESSAGE);
});

it("personalizes the expiry notice from the existing restaurant-scoped usage calculation", async () => {
    mockDatabase([{ ...baseRow, reminder_kind: "pix" }], true, [], [{ marketing: 1, sales: 2, automatic_upsell: 1, assistant: 0, nfce: null }]);
    expect(await (await GET(makeRequest())).json()).toMatchObject({ sent: 1 });
    expect(query).toHaveBeenCalledWith(expiryUsageSql, ["restaurant-1", ["addon-1"]]);
    const message = (sendWahaText as jest.Mock).mock.calls[0][2];
    const usedFeatureIds = ["marketing", "sales", "automatic_upsell"];
    for (const feature of [...IA_PLUS_BENEFITS, ...IA_PLUS_BONUSES]) {
        expect(message.split("\n")).toContain(`• ${feature.title}${usedFeatureIds.includes(feature.id) ? " 🟢 *EM USO*" : ""}`);
    }
    expect(message.match(/EM USO/g)).toHaveLength(3);
    expect(message.split("\n")).toContain("https://imenuapp.com.br/painel/planos?checkout=renew");
    expect(query).toHaveBeenCalledWith(expect.stringContaining("SET context="), [expect.any(String), JSON.stringify({ message, sender: "support" })]);
});
it("still sends the correct reminder without badges when usage cannot be measured", async () => {
    const log = jest.spyOn(console, "error").mockImplementation(() => {});
    try {
        mockDatabase([{ ...baseRow, reminder_kind: "card" }], true, [], new Error("metrics unavailable"));
        expect(await (await GET(makeRequest())).json()).toMatchObject({ sent: 1 });
        expect((sendWahaText as jest.Mock).mock.calls[0][2]).not.toContain("EM USO");
    } finally { log.mockRestore(); }
});

it("recovers a transient recipient lookup before dispatching once", async () => {
    mockDatabase([{ ...baseRow, reminder_kind: "pix" }]);
    (checkWahaPhoneExists as jest.Mock).mockRejectedValueOnce(new Error("temporary outage"));
    expect((await GET(makeRequest())).status).toBe(200);
    expect(sendWahaText).toHaveBeenCalledTimes(1);
});

it("reports an ambiguous dispatch failure without repeating the send", async () => {
    mockDatabase([], true, [failedRenewal]);
    (sendWahaText as jest.Mock).mockRejectedValueOnce(new Error("timeout"));
    expect((await GET(makeRequest())).status).toBe(503);
    expect(sendWahaText).toHaveBeenCalledTimes(1);
    expect(query).toHaveBeenCalledWith(expect.stringContaining("jsonb_build_object('retryable'"),
        [expect.any(String), "timeout", false]);
});
