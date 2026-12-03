import { checkoutRecoveryCampaignId, getCheckoutRecoveryCandidates, isCheckoutRecoveryReady, PLUS_CHECKOUT_RECOVERY_MESSAGE } from "./plusCheckoutRecovery";
import { runPostHogQuery } from "@/lib/analytics/posthogQuery";
import { query } from "@/lib/database/sql";

jest.mock("@/lib/analytics/posthogQuery", () => ({ runPostHogQuery: jest.fn() }));
jest.mock("@/lib/database/sql", () => ({ query: jest.fn() }));
jest.mock("./health", () => ({ isProductionAlertRuntime: () => false }));

const restaurant = "a1234567-1234-4123-8123-123456789abc";
const owner = "b1234567-1234-4123-8123-123456789abc";

test("waits one hour from the latest opening and expires after seven days", () => {
    const now = Date.UTC(2026, 11, 2, 13);
    const seconds = now / 1000;
    expect(isCheckoutRecoveryReady(seconds - 3599, now)).toBe(false);
    expect(isCheckoutRecoveryReady(seconds - 3600, now)).toBe(true);
    expect(isCheckoutRecoveryReady(seconds - 7 * 86400, now)).toBe(true);
    expect(isCheckoutRecoveryReady(seconds - 7 * 86400 - 1, now)).toBe(false);
    expect(isCheckoutRecoveryReady(seconds + 1, now)).toBe(false);
});

test("campaign identity is stable for each checkout opening and restaurant", () => {
    const open = 1796210000;
    expect(checkoutRecoveryCampaignId(restaurant, open)).toBe(checkoutRecoveryCampaignId(restaurant.toUpperCase(), open));
    expect(checkoutRecoveryCampaignId(restaurant, open)).not.toBe(checkoutRecoveryCampaignId(owner, open));
    expect(checkoutRecoveryCampaignId(restaurant, open)).not.toBe(checkoutRecoveryCampaignId(restaurant, open + 60 * 86400));
    expect(checkoutRecoveryCampaignId(restaurant, open)).toMatch(/^[0-9a-f-]{36}$/);
});

test("uses latest checkout, validates identifiers and checks lifetime payment in DB", async () => {
    (runPostHogQuery as jest.Mock).mockResolvedValue([[restaurant, owner, 1796210000], ["invalid", owner, 1796210000]]);
    (query as jest.Mock).mockResolvedValue({ rows: [], rowCount: 0 });
    await getCheckoutRecoveryCandidates();
    expect(runPostHogQuery).toHaveBeenCalledWith(expect.stringContaining("max(timestamp)"));
    expect(query).toHaveBeenCalledWith(expect.stringContaining("r.user_id=e.owner_id"),
        [JSON.stringify([{ restaurant_id: restaurant, owner_id: owner, last_open: 1796210000 }])]);
    expect((query as jest.Mock).mock.calls[0][0]).toContain("restaurant_addon_payments");
    expect((query as jest.Mock).mock.calls[0][0]).toContain("p.paid_at IS NOT NULL");
    expect(PLUS_CHECKOUT_RECOVERY_MESSAGE).toContain("Estamos à disposição para tirar quaisquer dúvidas! 😉");
});
