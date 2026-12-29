import { GET } from "./route";
import { query } from "@/lib/database/sql";
import { authorize } from "@/lib/dev/authorize";
import { loadAcquisitionSeries } from "@/lib/dev/analyticsSeries";
import { loadPostHogConsumerMetrics } from "@/lib/analytics/posthogConsumer";
import { loadPostHogMetrics, loadPostHogPanelTabUsage, loadPostHogSeoTraffic, loadPostHogPageViewTimeline, loadPostHogConsumerTimeline } from "@/lib/dev/dashboardPosthog";

jest.mock("@/lib/database/sql", () => ({ query: jest.fn() }));
jest.mock("@/lib/dev/authorize", () => ({ authorize: jest.fn() }));
jest.mock("@/lib/dev/analyticsSeries", () => ({ loadAcquisitionSeries: jest.fn() }));
jest.mock("@/lib/analytics/posthogConsumer", () => ({ loadPostHogConsumerMetrics: jest.fn() }));
jest.mock("@/lib/dev/dashboardPosthog", () => ({
    loadPostHogMetrics: jest.fn(), loadPostHogPanelTabUsage: jest.fn(),
    loadPostHogSeoTraffic: jest.fn(), loadPostHogPageViewTimeline: jest.fn(),
    loadPostHogConsumerTimeline: jest.fn(),
}));

const orders = [
    ...["2026-11-01", "2026-11-27", "2026-11-28", "2026-11-29"].map((day, i) => ({
        account_id: "old", status: "done", total_cents: 1000, payment_method: "pix",
        customer_phone: "1199999999" + i, created_at: day + "T12:00:00Z",
    })),
    { account_id: "new", status: "done", total_cents: 2000, payment_method: "dinheiro",
        customer_phone: "11999999995", created_at: "2026-11-29T12:00:00Z" },
];

beforeEach(() => {
    jest.clearAllMocks();
    (authorize as jest.Mock).mockResolvedValue(null);
    (query as jest.Mock).mockImplementation(async (sql: string) => {
        if (sql.includes("WITH clock AS")) return { rows: [{
            start_at: "2026-11-28T03:00:00Z",
            end_at: "2026-12-01T03:00:00Z",
            churn_30d_start_at: "2026-11-20T03:00:00Z",
        }] };
        if (sql.includes("ORDER BY o.created_at ASC")) return { rows: orders };
        if (sql.includes("WITH paid_addons AS")) return { rows: [{ product_key: "ia_plus", buyers: 1, churn_base: 2, churned_users: 1 }] };
        return { rows: [] };
    });
    (loadPostHogMetrics as jest.Mock).mockResolvedValue({ available: true, productPageViews: { imenu: 20, ia_plus: 10, qr_code_mesa: null }, landingViews: 15, uniqueBlogViews: 8, registerClicks: 4 });
    (loadPostHogPanelTabUsage as jest.Mock).mockResolvedValue({ available: true, totalOpens: 0, tabs: [] });
    (loadPostHogConsumerMetrics as jest.Mock).mockResolvedValue({ available: false, menuViews: null, itemViews: null, addedToCart: null, averageCartCents: null, informationStarted: null, addressStarted: null, paymentStarted: null });
    (loadPostHogConsumerTimeline as jest.Mock).mockResolvedValue({ menuViews: [], cartAdds: [], averageCartCents: [] });
    (loadPostHogPageViewTimeline as jest.Mock).mockResolvedValue({ landingPageViews: [], publicContentPageViews: [] });
    (loadPostHogSeoTraffic as jest.Mock).mockResolvedValue({ available: false, pages: [] });
    (loadAcquisitionSeries as jest.Mock).mockResolvedValue({ registrations: [], subscriptions: [], previous: { registrations: 0, subscriptions: 0 } });
});

const request = (compact = false) => new Request("https://example.com/api/dev/dashboard?startDate=2026-11-28&endDate=2026-11-30" + (compact ? "&compact=1" : ""));

test("Analytics skips legacy-only queries, while preserving its displayed metrics", async () => {
    const fullResponse = await GET(request());
    expect(fullResponse.status).toBe(200);
    const full = await fullResponse.json();
    expect(loadPostHogConsumerMetrics).toHaveBeenCalledTimes(1);
    expect(loadPostHogPanelTabUsage).toHaveBeenCalledTimes(1);
    expect(full.consumerPipeline).toBeDefined();
    expect(full.paymentMethods).toBeDefined();

    jest.clearAllMocks();
    const response = await GET(request(true));
    expect(response.status).toBe(200);
    const data = await response.json();
    expect(data.cards).toEqual(full.cards);
    expect(data.cardChanges).toEqual(full.cardChanges);
    expect(data.productOverview.imenu).toEqual(full.productOverview.imenu);
    expect(data.productOverview.ia_plus).toEqual(full.productOverview.ia_plus);
    for (const key of ["activatedUsersPerDay", "activeUsers", "activeCustomerUsers", "moneyHandledCents", "onlineMoneyHandledCents"]) {
        expect(data.series[key]).toEqual(full.series[key]);
    }
    expect(data.traffic).toEqual({ landing: 15, blog: 8, previousLanding: 15 });
    expect(data.previousProductOverview.ia_plus).toBeDefined();
    expect(data.acquisitions).toBeDefined();
    expect(data.consumerPipeline).toBeUndefined();
    expect(data.paymentMethods).toBeUndefined();
    expect(data.abandonedUsers).toBeUndefined();
    expect(loadPostHogMetrics).toHaveBeenCalledTimes(2);
    expect(loadAcquisitionSeries).toHaveBeenCalledTimes(1);
    for (const unused of [loadPostHogConsumerMetrics, loadPostHogConsumerTimeline, loadPostHogPageViewTimeline, loadPostHogSeoTraffic, loadPostHogPanelTabUsage]) {
        expect(unused).not.toHaveBeenCalled();
    }
    const statements = (query as jest.Mock).mock.calls.map(([sql]) => sql).join("\n");
    expect(statements).not.toMatch(/registration_cohort|sessions_by_user|AS total_orders|string_agg/);
});

test("The headline Plus churn uses the latest two 30-day windows regardless of the selected period", async () => {
    const clock = jest.spyOn(Date, "now").mockReturnValue(Date.parse("2026-12-19T15:00:00Z"));
    try {
        const mockQuery = query as jest.Mock;
        const defaultQuery = mockQuery.getMockImplementation()!;
        mockQuery.mockImplementation((sql: string, params?: string[]) => {
            if (sql.includes("WITH paid_addons AS")) {
                if (params?.[1] === "2026-12-19T15:00:00.000Z") {
                    return { rows: [{ product_key: "ia_plus", buyers: 3, churn_base: "25", churned_users: "5" }] };
                }
                if (params?.[0] === "2026-10-21T03:00:00.000Z" && params?.[1] === "2026-11-20T03:00:00.000Z") {
                    return { rows: [{ product_key: "ia_plus", buyers: 2, churn_base: 20, churned_users: 2 }] };
                }
            }
            return defaultQuery(sql, params);
        });

        const selected = [request(true), new Request("https://example.com/api/dev/dashboard?startDate=2026-11-05&endDate=2026-11-08&compact=1")];
        for (const input of selected) {
            const response = await GET(input);
            expect(response.status).toBe(200);
            const data = await response.json();
            expect(data.plusChurn30d).toEqual({
                current: { churnBase: 25, churnedUsers: 5, churn: 20 },
                previous: { churnBase: 20, churnedUsers: 2, churn: 10 },
            });
            expect(data.productOverview.ia_plus.churn).toBe(50);
        }
        const presetResponse = await GET(new Request("https://example.com/api/dev/dashboard?startDate=2026-11-20&endDate=2026-12-19&compact=1"));
        expect(presetResponse.status).toBe(200);
        const presetData = await presetResponse.json();
        expect(presetData.productOverview.ia_plus).toMatchObject(presetData.plusChurn30d.current);
        const bounds = mockQuery.mock.calls.filter(([sql]) => sql.includes("WITH paid_addons AS")).map(([, params]) => params);
        expect(bounds).toEqual(expect.arrayContaining([
            ["2026-11-20T03:00:00.000Z", "2026-12-19T15:00:00.000Z"],
            ["2026-10-21T03:00:00.000Z", "2026-11-20T03:00:00.000Z"],
        ]));
    } finally {
        clock.mockRestore();
    }
});
