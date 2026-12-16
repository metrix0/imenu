import { GET } from "./route";
import { query } from "@/lib/database/sql";
import { SCAN_REPORTING_EXCLUDED_RESTAURANTS } from "@/lib/dev/scanReporting";

jest.mock("@/lib/dev/authorize", () => ({ authorize: jest.fn().mockResolvedValue(null) }));
jest.mock("@/lib/database/sql", () => ({ query: jest.fn() }));

const mockQuery = query as jest.Mock;
const base = "http://localhost/api/dev/quality-assurance/menu-scans";

beforeEach(() => mockQuery.mockReset());

test("excludes internal restaurants before summary, pagination and history", async () => {
    mockQuery.mockResolvedValue({ rows: [{
        total: 1, restaurants_tried: 1, restaurants_tracked: 1, restaurants_completed: 1,
        fallback_attempts: 0, average_analysis_ms: 9000, rows: [{ id: "123", restaurant_name: "Cliente" }],
    }] });
    const response = await GET(new Request(base));
    expect(response.status).toBe(200);
    const [sql, params] = mockQuery.mock.calls[0];
    expect(sql).toContain("restaurant_id <> ALL($5::uuid[])");
    expect(sql.indexOf("restaurant_id <> ALL")).toBeLessThan(sql.indexOf("), summary AS"));
    expect(params[4]).toEqual(SCAN_REPORTING_EXCLUDED_RESTAURANTS);
    expect(await response.json()).toMatchObject({ restaurantsTried: 1, averageAnalysisMs: 9000 });
});

test("applies the same reporting filter to direct scan details", async () => {
    mockQuery.mockResolvedValue({ rows: [] });
    const response = await GET(new Request(base + "?scanId=123"));
    expect(response.status).toBe(404);
    expect(mockQuery).toHaveBeenCalledWith(expect.stringContaining("scan.restaurant_id <> ALL($4::uuid[])"),
        ["123", expect.any(String), expect.any(String), SCAN_REPORTING_EXCLUDED_RESTAURANTS]);
});
