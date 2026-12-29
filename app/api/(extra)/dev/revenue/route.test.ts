import { GET } from "./route";
import { query } from "@/lib/database/sql";
import { authorize } from "@/lib/dev/authorize";

jest.mock("@/lib/database/sql", () => ({ query: jest.fn() }));
jest.mock("@/lib/dev/authorize", () => ({ authorize: jest.fn() }));

const mockQuery = query as jest.Mock;
const mockAuthorize = authorize as jest.Mock;

beforeEach(() => {
    jest.clearAllMocks();
    mockAuthorize.mockResolvedValue(null);
});

it("lists confirmed Plus payments including renewals and aggregates revenue, new customers and renewal opportunities", async () => {
    mockQuery
        .mockResolvedValueOnce({ rows: [{ purchases30: 2, new30: 1, renewals30: 1, gross30: "9998", pix30: 1, pix_gross30: "4999", card30: 1, card_gross30: "4999", other30: 0, new_month: 1, renewal_opportunities: 2, renewed_opportunities: 1 }] })
        .mockResolvedValueOnce({ rows: [
            { id: "payment-2", restaurant_id: "restaurant-1", restaurant_name: "Exemplo", paid_at: "2026-11-06T12:00:00Z", purchase_elapsed_seconds: 83520, amount_cents: 4999, method: "Pix", payment_provider: "mercadopago", origin: "settings", purchase_rank: 2, notification_status: null, total: 2, purchase_total: 2, is_cancellation: false },
            { id: "payment-1", restaurant_id: "restaurant-1", restaurant_name: "Exemplo", paid_at: "2026-11-05T12:00:00Z", purchase_elapsed_seconds: 0, amount_cents: 4999, method: "Cartão", payment_provider: "mercadopago", origin: "onboarding", purchase_rank: 1, notification_status: "sent", total: 2, purchase_total: 2, is_cancellation: false },
        ] });

    const response = await GET(new Request("https://example.com/api/dev/revenue?page=0"));
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body.summary).toMatchObject({ purchases30: 2, new30: 1, renewals30: 1, gross30: 9998, pix30: 1, card30: 1, newMonth: 1, renewalOpportunities: 2, renewedOpportunities: 1 });
    expect(body.purchases).toMatchObject({ total: 2, purchaseTotal: 2, page: 0, pageCount: 1 });
    expect(body.purchases.rows[0]).toMatchObject({ restaurantId: "restaurant-1", purchaseElapsedSeconds: 83520, amountCents: 4999, method: "Pix", origin: "settings", isRenewal: true, notificationStatus: null });
    expect(body.purchases.rows[1]).toMatchObject({ isRenewal: false, origin: "onboarding", notificationStatus: "sent" });
    const [summarySql] = mockQuery.mock.calls[0];
    const [purchasesSql, params] = mockQuery.mock.calls[1];
    for (const sql of [summarySql, purchasesSql]) {
        expect(sql).toContain("addon.product_key = 'ia_plus'");
        expect(sql).toContain("PARTITION BY payment.addon_id");
        expect(sql).toContain("ROW_NUMBER() OVER");
        expect(sql).toContain("FROM paid");
        expect(sql).not.toContain("FROM first_purchases");
        expect(sql).toContain("payment.paid_at IS NOT NULL");
        expect(sql).toContain("UPPER(payment.status) IN");
    }
    expect(summarySql).toContain("purchase_rank > 1");
    expect(summarySql).toContain("GROUP BY COALESCE(r.user_id, r.id)");
    expect(summarySql).toContain("expires_at <= NOW() AND next_paid_at <= NOW()");
    expect(purchasesSql).toContain("addon.acquisition_source AS origin");
    expect(purchasesSql).toContain("FALSE AS is_cancellation");
    expect(purchasesSql).toContain("COUNT(*) FILTER (WHERE NOT is_cancellation) OVER()");
    expect(params.slice(0, 2)).toEqual([10, 0]);
});

it("rejects unauthorized requests without querying payments", async () => {
    const { NextResponse } = await import("next/server");
    mockAuthorize.mockResolvedValue(NextResponse.json({ error: "Acesso negado." }, { status: 403 }));
    const response = await GET(new Request("https://example.com/api/dev/revenue"));
    expect(response.status).toBe(403);
    expect(mockQuery).not.toHaveBeenCalled();
});

it("rejects invalid pages", async () => {
    const response = await GET(new Request("https://example.com/api/dev/revenue?page=-1"));
    expect(response.status).toBe(400);
    expect(mockQuery).not.toHaveBeenCalled();
});

it("includes cancellation events without increasing purchase counts or revenue", async () => {
    mockQuery
        .mockResolvedValueOnce({ rows: [{ purchases30: 1, new30: 1, gross30: 4999 }] })
        .mockResolvedValueOnce({ rows: [
            { id: "churn:1", restaurant_id: "restaurant-1", restaurant_name: "Exemplo", paid_at: "2026-11-01T19:00:00Z", event_at: "2026-11-30T19:00:00Z", purchase_elapsed_seconds: 86400, amount_cents: 4999, origin: "settings", method: "Pix", payment_provider: "mercadopago", is_cancellation: true, total: 2, purchase_total: 1, churn_status: "sent", feedback_status: "failed" },
            { id: "payment-1", restaurant_id: "restaurant-1", restaurant_name: "Exemplo", paid_at: "2026-11-01T19:00:00Z", amount_cents: 4999, is_cancellation: false, total: 2, purchase_total: 1, purchase_rank: 1 },
        ] });
    const body = await (await GET(new Request("https://example.com/api/dev/revenue"))).json();
    expect(body.summary).toMatchObject({ purchases30: 1, gross30: 4999 });
    expect(body.purchases).toMatchObject({ total: 2, purchaseTotal: 1 });
    expect(body.purchases.rows[0]).toMatchObject({
        isCancellation: true, churnNotificationSent: true, feedbackNotificationSent: false, isRenewal: false,
        paidAt: "2026-11-01T19:00:00Z", cancellationAt: "2026-11-30T19:00:00Z",
        purchaseElapsedSeconds: 86400, amountCents: 4999, origin: "settings", method: "Pix", provider: "mercadopago",
    });
    expect(body.purchases.rows[1]).toMatchObject({ isCancellation: false });
    const [sql, params] = mockQuery.mock.calls[1];
    expect(sql).toContain("paid.addon_id = churn.addon_id AND paid.paid_at < churn.event_at");
    expect(sql).toContain("expiry.dedupe_key = 'support:addon-expiry:' || p.restaurant_id || ':'");
    expect(sql).toContain("to_char((p.event_at AT TIME ZONE 'America/Sao_Paulo')::date - 1, 'YYYY-MM-DD')");
    expect(sql).not.toContain("churn_blast.status");
    expect(params).toHaveLength(3);
    expect(sql).toContain("feedback_blast.error AS feedback_error");
    expect(sql).toContain("renewal.last_error AS renewal_error");
    expect(sql).toContain("ORDER BY p.event_at DESC, p.id DESC");
});

it("returns historical churn including late renewals and respecting the effective expiration by payment method", async () => {
    mockQuery.mockResolvedValueOnce({ rows: [{
        renewal_opportunities: 20, renewed_opportunities: 7,
        pix_opportunities: 15, pix_renewed: 4,
        card_opportunities: 5, card_renewed: 3,
    }] });
    const response = await GET(new Request("https://example.com/api/dev/revenue?summaryOnly=1"));
    expect(response.status).toBe(200);
    expect((await response.json()).summary).toMatchObject({
        renewalOpportunities: 20, renewedOpportunities: 7,
        pixOpportunities: 15, pixRenewed: 4,
        cardOpportunities: 5, cardRenewed: 3,
    });
    expect(mockQuery).toHaveBeenCalledTimes(1);
    const [sql] = mockQuery.mock.calls[0];
    expect(sql).toContain("SELECT periods.next_paid_at, payment_cycles.method");
    expect(sql).toContain("public.imenu_plus_effective_end(addon) AS effective_period_end");
    expect(sql).toContain("COALESCE(payment_cycles.effective_period_end, periods.period_end)");
    expect(sql).toContain("expires_at <= NOW() AND next_paid_at <= NOW() AND method = 'Pix'");
    expect(sql).toContain("expires_at <= NOW() AND next_paid_at <= NOW() AND method = 'Cartão'");
    expect(sql).not.toContain("next_paid_at <= expires_at");
});

it.each([
    ["new", "WHERE NOT is_cancellation AND purchase_rank = 1"],
    ["activity", "WHERE is_cancellation OR purchase_rank > 1"],
])("filters the %s group before counting and paginating", async (group, filter) => {
    mockQuery.mockResolvedValueOnce({ rows: [{}] }).mockResolvedValueOnce({ rows: [] });
    const response = await GET(new Request(`https://example.com/api/dev/revenue?page=2&group=${group}`));
    expect(response.status).toBe(200);
    const [sql, params] = mockQuery.mock.calls[1];
    expect(sql).toContain(`FROM events\n                    ${filter}\n                    ORDER BY event_at DESC, id DESC\n                    LIMIT $1 OFFSET $2`);
    expect(params.slice(0, 2)).toEqual([10, 20]);
});

it("rejects invalid groups before querying", async () => {
    const response = await GET(new Request("https://example.com/api/dev/revenue?group=invalid"));
    expect(response.status).toBe(400);
    expect(mockQuery).not.toHaveBeenCalled();
});

it("keeps a sent card failure notice separate from D-1 and the skipped feedback", async () => {
    mockQuery.mockResolvedValueOnce({ rows: [{}] }).mockResolvedValueOnce({ rows: [{
        is_cancellation: true, renewal_status: "sent", renewal_at: "2026-12-08T18:00:00Z",
        feedback_status: "skipped_recent", feedback_error: "Número sem WhatsApp em período de espera.", churn_status: null,
    }] });
    const response = await GET(new Request("https://example.com/api/dev/revenue?group=activity"));
    expect((await response.json()).purchases.rows[0]).toMatchObject({
        expectsRenewalNotice: true, churnNotificationSent: false,
        feedback: { status: "skipped_recent", error: "Número sem WhatsApp em período de espera." },
        renewal: { status: "sent", at: "2026-12-08T18:00:00Z" },
    });
});
