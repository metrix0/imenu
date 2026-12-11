import { GET } from "./route";
import { requireRestaurantOwner } from "@/lib/auth/restaurantOwner";
import { query } from "@/lib/database/sql";

jest.mock("@/lib/database/sql", () => ({ query: jest.fn() }));
jest.mock("@/lib/auth/restaurantOwner", () => ({
    ...jest.requireActual("@/lib/auth/restaurantOwner"),
    requireRestaurantOwner: jest.fn(),
}));

beforeEach(() => {
    jest.resetAllMocks();
    (requireRestaurantOwner as jest.Mock).mockResolvedValue({});
});

it("retorna alertas de Pix e cartão Asaas cancelado com pagamento confirmado", async () => {
    (query as jest.Mock).mockResolvedValueOnce({
        rows: [
            { id: "pix-1", product_key: "ia_plus", reminder_kind: "pix", current_period_ends_at: "2026-11-22T23:59:00Z" },
            { id: "card-1", product_key: "ia_plus", reminder_kind: "card", current_period_ends_at: "2026-11-22T23:59:00Z" },
        ],
    });
    (query as jest.Mock).mockResolvedValueOnce({ rows: [{ marketing: 3, assistant: 1, bot_ready: true, dark_menu: 1, nfce: null, sales: 0 }] });
    const result = await GET(new Request("https://example.com/api/addons/expiring?restaurantId=restaurant-1"));
    expect(result.status).toBe(200);
    const body = await result.json();
    expect(body.notices.map((n: { reminderKind: string }) => n.reminderKind)).toEqual(["pix", "card"]);
    const [sql, params] = (query as jest.Mock).mock.calls[0];
    expect(sql).toContain("payment_provider = 'mercadopago'");
    expect(sql).toContain("payment_provider = 'payzu'");
    expect(sql).toContain("payment_provider = 'asaas'");
    expect(sql).toContain("status = 'canceled'");
    expect(sql).toContain("asaas_subscription_id IS NOT NULL");
    expect(sql).toContain("payment.addon_id = restaurant_addons.id");
    expect(sql).toContain("payment.billing_type");
    expect(sql).toContain("payment.paid_at IS NOT NULL");
    expect(sql).toContain("current_period_ends_at AT TIME ZONE 'America/Sao_Paulo'");
    expect(sql).toContain(")::date <= (");
    expect(params).toEqual(["restaurant-1", null]);
    expect(body.usedFeatures).toEqual(["marketing", "assistant", "whatsapp_ai", "dark_menu"]);
    const [usageSql, usageParams] = (query as jest.Mock).mock.calls[1];
    expect(usageParams).toEqual(["restaurant-1", ["pix-1", "card-1"]]);
    expect(usageSql).toContain("a.restaurant_id = $1::uuid");
    expect(usageSql).not.toContain("public.orders");
    expect(usageSql).not.toContain("auth.users");
});

it("não consulta adoção quando não há vencimento", async () => {
    (query as jest.Mock).mockResolvedValueOnce({ rows: [] });
    const response = await GET(new Request("https://example.com/api/addons/expiring?restaurantId=restaurant-1"));
    expect(await response.json()).toEqual({ notices: [], usedFeatures: [] });
    expect(query).toHaveBeenCalledTimes(1);
});

it("preserva o aviso mesmo quando a adoção falha", async () => {
    (query as jest.Mock)
        .mockResolvedValueOnce({ rows: [{ id: "pix-1", product_key: "ia_plus", reminder_kind: "pix", current_period_ends_at: "2026-11-22T23:59:00Z" }] })
        .mockRejectedValueOnce(new Error("usage unavailable"));
    const log = jest.spyOn(console, "error").mockImplementation(() => {});
    try {
        const response = await GET(new Request("https://example.com/api/addons/expiring?restaurantId=restaurant-1"));
        const body = await response.json();
        expect(response.status).toBe(200);
        expect(body.notices).toHaveLength(1);
        expect(body.usedFeatures).toEqual([]);
    } finally {
        log.mockRestore();
    }
});

it("não retorna novamente o período já exibido no navegador", async () => {
    (query as jest.Mock).mockResolvedValueOnce({ rows: [] });
    const response = await GET(new Request("https://example.com/api/addons/expiring?restaurantId=restaurant-1&seenExpiryDate=2026-11-22"));
    expect(await response.json()).toEqual({ notices: [], usedFeatures: [] });
    const [sql, params] = (query as jest.Mock).mock.calls[0];
    expect(sql).toContain("TO_CHAR(current_period_ends_at AT TIME ZONE 'America/Sao_Paulo', 'YYYY-MM-DD') <> $2");
    expect(params).toEqual(["restaurant-1", "2026-11-22"]);
    expect(query).toHaveBeenCalledTimes(1);
});

it("retorna renovação de cartão não paga após o fim do acesso efetivo", async () => {
    (query as jest.Mock).mockResolvedValueOnce({
        rows: [{ id: "card-renewal", product_key: "ia_plus", reminder_kind: "card_renewal", current_period_ends_at: "2026-12-10T03:00:00Z" }],
    }).mockResolvedValueOnce({ rows: [] });
    const response = await GET(new Request("https://example.com/api/addons/expiring?restaurantId=restaurant-1"));
    expect(response.status).toBe(200);
    expect((await response.json()).notices).toEqual([{
        addonId: "card-renewal",
        productKey: "ia_plus",
        productName: "iMenu Plus",
        expiresAt: "2026-12-10T03:00:00.000Z",
        reminderKind: "card_renewal",
    }]);
    const [sql, params] = (query as jest.Mock).mock.calls[0];
    expect(sql).toContain("p.due_date = public.imenu_plus_card_due_date(a)");
    expect(sql).toContain("a.status IN ('active', 'past_due')");
    expect(sql).toContain("a.canceled_at IS NULL");
    expect(sql).toContain("public.imenu_plus_effective_end(a) <= NOW()");
    expect(sql).toContain("NOT public.imenu_plus_has_access(a)");
    expect(sql).toContain("UPPER(renewal.status) IN ('OVERDUE', 'CREDIT_CARD_CAPTURE_REFUSED', 'PENDING')");
    expect(sql).toContain("renewal.paid_at IS NULL");
    expect(sql).toContain("renewal.amount_cents > 0");
    expect(sql).toContain("paid.due_date = renewal.due_date");
    expect(sql).toContain("public.imenu_plus_has_access(other)");
    expect(params).toEqual(["restaurant-1", null]);
});
