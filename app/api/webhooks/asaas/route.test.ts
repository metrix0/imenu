import { POST } from "./route";
import { query } from "@/lib/database/sql";
import { asaasRequest } from "@/lib/qr-table/asaas";
import { resolveAsaasSubscriptionId } from "@/lib/qr-table/asaasSubscription";

jest.mock("@/lib/database/sql", () => ({ query: jest.fn() }));
jest.mock("@/lib/qr-table/asaas", () => ({
    asaasRequest: jest.fn(),
}));
jest.mock("@/lib/qr-table/asaasSubscription", () => ({
    resolveAsaasSubscriptionId: jest.fn(),
}));

const addonId = "10000000-0000-4000-8000-000000000001";
const originalToken = process.env.ASAAS_WEBHOOK_TOKEN;

beforeEach(() => {
    jest.clearAllMocks();
    process.env.ASAAS_WEBHOOK_TOKEN = "test-token";
});

afterAll(() => {
    if (originalToken === undefined) delete process.env.ASAAS_WEBHOOK_TOKEN;
    else process.env.ASAAS_WEBHOOK_TOKEN = originalToken;
});

it("ignores stale Asaas events for a Mercado Pago-owned QR Mesa addon", async () => {
    (query as jest.Mock)
        .mockResolvedValueOnce({ rows: [{ event_id: "evt-1" }] })
        .mockResolvedValueOnce({
            rows: [{ id: addonId, payment_provider: "mercadopago" }],
        })
        .mockResolvedValueOnce({ rows: [] });

    const response = await POST(
        new Request("https://example.com/api/webhooks/asaas", {
            method: "POST",
            headers: {
                "content-type": "application/json",
                "asaas-access-token": "test-token",
            },
            body: JSON.stringify({
                id: "evt-1",
                event: "PAYMENT_CONFIRMED",
                payment: {
                    id: "pay-1",
                    externalReference: addonId,
                    status: "CONFIRMED",
                    value: 5,
                },
            }),
        })
    );

    expect(response.status).toBe(200);
    expect(asaasRequest).not.toHaveBeenCalled();
    expect(resolveAsaasSubscriptionId).not.toHaveBeenCalled();

    const sql = (query as jest.Mock).mock.calls
        .map((call) => String(call[0]))
        .join("\n");
    expect(sql).not.toContain("UPDATE public.restaurant_addons");
    expect(sql).not.toContain("INSERT INTO public.restaurant_addon_payments");
});

it.each([49.99, 5])("iMenu Plus card confirmation validates payment amount %s", async value => {
    const spy = jest.spyOn(console, "error").mockImplementation(() => undefined);
    (query as jest.Mock).mockImplementation(async sql => ({ rows: sql.includes("INSERT INTO public.billing_webhook_events") ? [{ event_id: "plus-event" }] : sql.includes("SELECT *") ? [{ id: addonId, product_key: "ia_plus", price_cents: 4999, payment_provider: "asaas" }] : [] }));
    const response = await POST(new Request("https://example.com/api/webhooks/asaas", { method: "POST", headers: { "asaas-access-token": "test-token" }, body: JSON.stringify({ id: "plus-event", event: "PAYMENT_CONFIRMED", payment: { id: "plus-payment", externalReference: addonId, value, status: "CONFIRMED" } }) }));
    expect(response.status).toBe(value === 49.99 ? 200 : 500);
    expect((query as jest.Mock).mock.calls.some(([sql]) => sql.includes("UPDATE public.restaurant_addons") && sql.includes("ELSE 'active'"))).toBe(value === 49.99);
    spy.mockRestore();
});

it("records a deleted unpaid invoice as canceled, without altering paid access", async () => {
    (query as jest.Mock).mockImplementation(async sql => ({ rows: sql.includes("INSERT INTO public.billing_webhook_events") ? [{ event_id: "deleted-event" }] : sql.includes("SELECT *") ? [{ id: addonId, product_key: "ia_plus", price_cents: 4999, payment_provider: "asaas", status: "canceled" }] : [] }));
    const response = await POST(new Request("https://example.com/api/webhooks/asaas", { method: "POST", headers: { "asaas-access-token": "test-token" }, body: JSON.stringify({ id: "deleted-event", event: "PAYMENT_DELETED", payment: { id: "deleted-payment", externalReference: addonId, value: 49.99, status: "PENDING" } }) }));
    expect(response.status).toBe(200);
    expect(query).toHaveBeenCalledWith(expect.stringContaining("INSERT INTO public.restaurant_addon_payments"), expect.arrayContaining(["deleted-payment", "CANCELED", "PAYMENT_DELETED"]));
    expect((query as jest.Mock).mock.calls.some(([sql]) => sql.includes("UPDATE public.restaurant_addons"))).toBe(false);
});
