import { buildPlusActivationMessage, getPlusActivationCandidates, getSentPlusActivationBlasts, PLUS_ACTIVATION_MESSAGE, PLUS_LOW_GMV_MESSAGE, PLUS_NO_GMV_MESSAGE } from "./plusActivationBlast";
import { query } from "@/lib/database/sql";
import { IA_PLUS_BENEFITS, IA_PLUS_BONUSES } from "@/lib/addons/products";
import { MESSAGE_ROWS_SQL } from "./messageHistory";
import { usageSql } from "./plusUsage";

jest.mock("@/lib/database/sql", () => ({ query: jest.fn() }));

const unused = {
    marketing: 0, nfce: null, assistant: 0, sales: 0, whatsapp_ai: 0,
    menu_media: 0, automatic_upsell: 0, order_notifications: 0, dark_menu: 0,
};

test("restaurant campaigns appear in customer automation history and sent marketing usage", () => {
    expect(MESSAGE_ROWS_SQL).toMatch(/o\.automation_type IN \([^)]*'campaign'/);
    expect(usageSql).toMatch(/COUNT\(\*\) FILTER \(WHERE automation_type IN \([^)]*'campaign'[^)]*\)\) AS marketing/);
    expect(usageSql).toContain("AND status = 'sent'");
});

test("recommends exactly the top two unused tracked features from the global list", () => {
    const message = buildPlusActivationMessage({ ...unused, assistant: 1, automatic_upsell: 1, dark_menu: 1 });
    const [marketing, sales] = [IA_PLUS_BENEFITS[0], IA_PLUS_BENEFITS[3]];
    expect(message).toBe(PLUS_ACTIVATION_MESSAGE.replace("{{Recursos}}",
        `📢 *${marketing.title}*\n${marketing.description}\n\n📈 *${sales.title}*\n${sales.description}`));
});

test("skips NFC-e even when measurable and skips already used top-ranked features", () => {
    const message = buildPlusActivationMessage({ ...unused, nfce: 0, marketing: 1, assistant: 1, sales: 1 });
    expect(message).toContain(IA_PLUS_BENEFITS[4].title);
    expect(message).toContain(IA_PLUS_BENEFITS.find(feature => feature.id === "dark_menu")!.title);
    expect(message).not.toContain(IA_PLUS_BENEFITS[1].title);
    expect(message).not.toContain(IA_PLUS_BONUSES.find(feature => feature.id === "menu_media")!.title);
});

test("excludes adoption of exactly 50 percent or more", () => {
    expect(buildPlusActivationMessage({ ...unused, marketing: 1, assistant: 1, sales: 1, whatsapp_ai: 1 })).toBeNull();
    expect(buildPlusActivationMessage({ ...unused, marketing: 1, assistant: 1, sales: 1, whatsapp_ai: 1, menu_media: 1 })).toBeNull();
});

test("prioritizes low GMV regardless of adoption and keeps the existing adoption fallback at R$70", async () => {
    const candidate = (id: string, best: string, total: string) => ({
        restaurant_id: id, account_id: id, owner_phone: "5511999999999", campaign_id: id,
        best_day_gmv: best, total_gmv: total,
    });
    const mockQuery = query as jest.Mock;
    mockQuery.mockResolvedValueOnce({ rows: [
        candidate("zero", "0", "0"),
        candidate("low", "6999", "9000"),
        candidate("boundary", "7000", "7000"),
        candidate("healthy", "10000", "10000"),
    ] }).mockResolvedValueOnce({ rows: [
        { id: "boundary", ...unused },
        { id: "healthy", ...unused, marketing: 1, assistant: 1, sales: 1, whatsapp_ai: 1 },
    ] });
    const result = await getPlusActivationCandidates();
    expect(result.map(({ restaurant_id, message }) => [restaurant_id, message])).toEqual([
        ["zero", PLUS_NO_GMV_MESSAGE],
        ["low", PLUS_LOW_GMV_MESSAGE],
        ["boundary", buildPlusActivationMessage(unused)],
    ]);
    expect(mockQuery.mock.calls[1][1]).toEqual([["boundary", "healthy"]]);
});

test("does not query feature adoption when every eligible candidate has low GMV", async () => {
    const mockQuery = query as jest.Mock;
    mockQuery.mockResolvedValueOnce({ rows: [{
        restaurant_id: "low", account_id: "low", owner_phone: null, campaign_id: "low",
        best_day_gmv: 6900, total_gmv: 9000,
    }] });
    expect(await getPlusActivationCandidates()).toEqual([expect.objectContaining({ message: PLUS_LOW_GMV_MESSAGE })]);
    expect(mockQuery).toHaveBeenCalledTimes(1);
});

test("reports the variant from recorded sent activation blasts and leaves restaurants without history absent", async () => {
    const sentAt = "2026-12-08T21:10:00Z";
    const mockQuery = query as jest.Mock;
    mockQuery.mockResolvedValueOnce({ rows: [
        { restaurant_id: "zero", message: PLUS_NO_GMV_MESSAGE, sent_at: sentAt },
        { restaurant_id: "low", message: PLUS_LOW_GMV_MESSAGE, sent_at: sentAt },
        { restaurant_id: "adoption", message: buildPlusActivationMessage(unused), sent_at: sentAt },
        { restaurant_id: "missing-text", message: null, sent_at: sentAt },
    ] });
    const ids = ["zero", "low", "adoption", "missing-text", "unsent"];

    expect(await getSentPlusActivationBlasts(ids)).toEqual(new Map([
        ["zero", { label: "Sem GMV", sentAt }],
        ["low", { label: "GMV baixo", sentAt }],
        ["adoption", { label: "Baixa adoção", sentAt }],
        ["missing-text", { label: "Ativação Plus", sentAt }],
    ]));
    expect(mockQuery).toHaveBeenCalledWith(expect.stringContaining("w.status = 'sent'"), [ids, "support:plus-activation:%"]);
});
