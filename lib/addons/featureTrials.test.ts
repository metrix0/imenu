import { getPlusFeatureTrials, recordPlusFeatureTrials } from "./featureTrials";
import { query } from "@/lib/database/sql";

jest.mock("@/lib/database/sql", () => ({ query: jest.fn() }));

const mockQuery = jest.mocked(query);
const id = "1d93c23a-794c-4173-9eae-f414e83141fb";

beforeEach(() => mockQuery.mockReset());

test("stores the first trial only while Plus access is active", async () => {
    await recordPlusFeatureTrials(id, ["whatsapp_ai"]);
    expect(mockQuery).toHaveBeenCalledWith(expect.stringContaining("public.imenu_plus_has_access(a, NOW())"), [id, ["whatsapp_ai"]]);
    expect(mockQuery.mock.calls[0][0]).toContain("ON CONFLICT (restaurant_id, feature_key) DO NOTHING");
});

test("can require saved evidence of a client-side setting or gallery change", async () => {
    await recordPlusFeatureTrials(id, ["automatic_upsell"], { feature: "automatic_upsell" });
    await recordPlusFeatureTrials(id, ["menu_media"], { feature: "menu_media", itemId: id });
    expect(mockQuery).toHaveBeenNthCalledWith(1, expect.stringContaining("u.enabled IS TRUE"), [id, ["automatic_upsell"]]);
    expect(mockQuery).toHaveBeenNthCalledWith(2, expect.stringContaining("i.restaurant_id = $1 AND i.id = $3"), [id, ["menu_media"], id]);
});

test("groups permanent trial timestamps by restaurant without a subscription window", async () => {
    mockQuery.mockResolvedValueOnce({ rows: [
        { restaurant_id: id, feature_key: "menu_pdf", first_tried_at: new Date("2026-12-22T15:37:00Z") },
        { restaurant_id: id, feature_key: "dark_menu", first_tried_at: new Date("2026-12-23T15:37:00Z") },
    ], rowCount: 2 });
    const result = await getPlusFeatureTrials([id]);
    expect(result.get(id)).toEqual({ menu_pdf: "2026-12-22T15:37:00.000Z", dark_menu: "2026-12-23T15:37:00.000Z" });
    expect(mockQuery).toHaveBeenCalledWith(expect.stringContaining("restaurant_id = ANY($1::uuid[])"), [[id]]);
});
