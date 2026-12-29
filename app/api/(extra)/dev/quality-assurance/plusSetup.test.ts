import { GET } from "./route";
import { authorize } from "@/lib/dev/authorize";
import { runPostHogQuery } from "@/lib/analytics/posthogQuery";
import { query } from "@/lib/database/sql";

jest.mock("@/lib/dev/authorize", () => ({ authorize: jest.fn() }));
jest.mock("@/lib/analytics/posthogQuery", () => ({ runPostHogQuery: jest.fn() }));
jest.mock("@/lib/database/sql", () => ({ query: jest.fn() }));

const base = "http://localhost/api/dev/quality-assurance?section=plus-setup";
const posthog = jest.mocked(runPostHogQuery);
beforeEach(() => jest.clearAllMocks());

test("requires dev access and a valid date range before querying PostHog", async () => {
    (authorize as jest.Mock).mockResolvedValueOnce(new Response(null, { status: 403 }));
    expect((await GET(new Request(base))).status).toBe(403);
    expect((await GET(new Request(base + "&startDate=bad"))).status).toBe(400);
    expect(posthog).not.toHaveBeenCalled();
});

test("counts unique owners per action and stage for production openings on São Paulo dates", async () => {
    posthog.mockResolvedValueOnce([
        ["opened", "welcome", 10], ["started", "welcome", 7], ["deferred", "welcome", 2],
        ["completed", "explore", 5], ["closed", "welcome", 1], ["step_viewed", "welcome", 10],
        ["step_viewed", "phone", 4], ["phone_changed", "phone", 2], ["phone_kept", "phone", 1],
        ["closed", "phone", 1], ["closed", "bot", 1],
    ]);
    const response = await GET(new Request(base + "&startDate=2025-01-01&endDate=2025-01-01"));
    expect(response.status).toBe(200);
    expect(query).not.toHaveBeenCalled();
    const [sql] = posthog.mock.calls[0];
    expect(sql).toContain("uniqExact(distinct_id)");
    expect(sql).toContain("properties.environment = 'production'");
    expect(sql).toContain("properties.setup_id IN");
    expect(sql).toContain("properties.action = 'opened'");
    expect(sql).toContain("timestamp >= toDateTime(" + Date.parse("2025-01-01T03:00:00Z") / 1000 + ")");
    expect(sql).toContain("timestamp < toDateTime(" + Date.parse("2025-01-02T03:00:00Z") / 1000 + ")");
    expect(await response.json()).toMatchObject({
        opened: 10, started: 7, deferred: 2, completed: 5, changed: 2, kept: 1,
        steps: [
            { id: "welcome", reached: 10, closed: 1 }, { id: "phone", reached: 4, closed: 1 },
            { id: "marketing", closed: 0 }, { id: "bot", closed: 1 },
            { id: "menu", closed: 0 }, { id: "explore", closed: 0 },
        ],
    });
});

test("empty periods have no completions", async () => {
    posthog.mockResolvedValueOnce([]);
    expect(await (await GET(new Request(base))).json()).toMatchObject({ opened: 0, completed: 0 });
});
