import type { PoolClient } from "pg";
import { creditLoyaltyOrder, redeemManagedLoyalty, cancelLoyaltyCredit, restoreLoyaltyReward, loyaltyCycleJoin } from "./loyaltyCycles";

const order = { id: "order", restaurant_id: "restaurant" };
const balance = { id: "balance", customer_phone: "11900002065", current_count: 0, expiry_managed: true };
const program = { goal_count: 10, completion_expiry_days: 90, reward_expiry_days: 30 };
function database(...responses: Array<{ rows: unknown[] }>) {
    const query = jest.fn().mockImplementation(async () => responses.shift() ?? { rows: [] });
    return { query, client: { query } as unknown as PoolClient };
}

it("starts a fresh timed cycle when no eligible cycle remains", async () => {
    const { query, client } = database({ rows: [balance] }, { rows: [] },
        { rows: [{ id: "new-cycle", current_count: 0 }] }, { rows: [] },
        { rows: [{ id: "new-cycle", current_count: 1 }] });
    await creditLoyaltyOrder(client, order, balance.customer_phone, program);
    expect(query.mock.calls.find(([sql]) => sql.includes("INSERT INTO loyalty_cycles"))?.[1]).toEqual(["balance", 90]);
    expect(query.mock.calls.find(([sql]) => sql.includes("SET stamp_count=stamp_count+1"))?.[1]).toEqual(["new-cycle", 10, 30]);
    expect(query.mock.calls.find(([sql]) => sql.includes("loyalty_credit_cycle_id"))?.[1]).toEqual(["order", "new-cycle"]);
});

it("does not enroll a new customer during gradual closure", async () => {
    const { query, client } = database({ rows: [] });
    await creditLoyaltyOrder(client, order, balance.customer_phone, { ...program, closing: true });
    expect(query).toHaveBeenCalledTimes(1);
});

it("does not restart a redeemed or expired managed cycle during closure", async () => {
    const { query, client } = database({ rows: [balance] }, { rows: [] });
    await creditLoyaltyOrder(client, order, balance.customer_phone, { ...program, closing: true });
    expect(query).toHaveBeenCalledTimes(2);
});

it("does not restart an empty legacy balance during closure", async () => {
    const { query, client } = database({ rows: [{ ...balance, expiry_managed: false }] });
    await creditLoyaltyOrder(client, order, balance.customer_phone, { goal_count: 10, closing: true });
    expect(query).toHaveBeenCalledTimes(1);
});

it("continues an existing managed cycle during closure", async () => {
    const { query, client } = database({ rows: [balance] }, { rows: [{ id: "existing", current_count: 2 }] });
    await creditLoyaltyOrder(client, order, balance.customer_phone, { ...program, closing: true });
    expect(query.mock.calls.find(([sql]) => sql.includes("SET stamp_count=stamp_count+1"))?.[1]).toEqual(["existing", 10, 30]);
    expect(query.mock.calls.some(([sql]) => sql.includes("INSERT INTO loyalty_cycles"))).toBe(false);
});

it("continues an existing legacy balance during closure", async () => {
    const { query, client } = database({ rows: [{ ...balance, expiry_managed: false, current_count: 1 }] });
    await creditLoyaltyOrder(client, order, balance.customer_phone, { goal_count: 10, closing: true });
    expect(query.mock.calls.some(([sql]) => sql.includes("current_count=COALESCE(current_count,0)+1"))).toBe(true);
});

it("does not credit additional orders while an unexpired reward is ready", async () => {
    const { query, client } = database({ rows: [balance] }, { rows: [{ id: "cycle", current_count: 10 }] });
    await creditLoyaltyOrder(client, order, balance.customer_phone, program);
    expect(query).toHaveBeenCalledTimes(2);
});

it("grandfathers existing progress when enabling deadlines", async () => {
    const { query, client } = database({ rows: [{ ...balance, expiry_managed: false, current_count: 3 }] },
        { rows: [] }, { rows: [] }, { rows: [{ id: "legacy", current_count: 3 }] });
    await creditLoyaltyOrder(client, order, balance.customer_phone, program);
    expect(query.mock.calls.find(([sql]) => sql.includes("INSERT INTO loyalty_cycles"))?.[1]).toEqual(["balance", 3, 10]);
    expect(query.mock.calls.find(([sql]) => sql.includes("SET stamp_count=stamp_count+1"))?.[1]).toEqual(["legacy", 10, 30]);
});

it("blocks redemption when no eligible cycle remains and uses the same expiry filter as reads", async () => {
    const { query, client } = database({ rows: [] });
    await expect(redeemManagedLoyalty(client, balance, 10)).resolves.toBeNull();
    const sql = query.mock.calls[0][0] as string;
    expect(sql).toContain("reward_expires_at");
    expect(sql).toContain("> now()");
    expect(loyaltyCycleJoin).toContain("> now()");
    expect(query).toHaveBeenCalledTimes(1);
});

it("deducts an active reward from its originating cycle", async () => {
    const { query, client } = database({ rows: [{ id: "cycle", current_count: 10 }] });
    await expect(redeemManagedLoyalty(client, balance, 10)).resolves.toBe("cycle");
    expect(query.mock.calls.find(([sql]) => sql.includes("SET redeemed_count=redeemed_count+"))?.[1]).toEqual(["cycle", 10]);
});

it("cancels the original credit instead of touching a newer cycle", async () => {
    const { query, client } = database({ rows: [balance] }, { rows: [{ goal_count: 10 }] });
    await cancelLoyaltyCredit(client, { ...order, loyalty_credit_cycle_id: "old-cycle" }, balance.customer_phone);
    const update = query.mock.calls.find(([sql]) => sql.includes("SET stamp_count=GREATEST"));
    expect(update?.[1]).toEqual(["balance", "old-cycle", 10]);
    expect(update?.[0]).toContain("reward_expires_at > now()");
});

it("restores only the original reward cycle without extending its validity", async () => {
    const { query, client } = database({ rows: [balance] }, { rows: [{ goal_count: 10 }] });
    await restoreLoyaltyReward(client, { ...order, loyalty_reward_cycle_id: "redeemed-cycle" }, balance.customer_phone, 10);
    const update = query.mock.calls.find(([sql]) => sql.includes("SET redeemed_count=GREATEST"));
    expect(update?.[1]).toEqual(["redeemed-cycle", "balance", 10, 10]);
    expect(update?.[0]).not.toContain("interval");
    expect(update?.[0]).toContain("reward_expires_at > now()");
});
