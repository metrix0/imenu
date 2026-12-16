import type { PoolClient } from "pg";

type Program = { goal_count: number; closing?: boolean; completion_expiry_days?: number | null; reward_expiry_days?: number | null };
type Balance = { id: string; customer_phone: string; current_count: number | null; expiry_managed: boolean };
type Order = { id: string; restaurant_id: string; loyalty_credit_cycle_id?: string | null; loyalty_reward_cycle_id?: string | null };
type Cycle = { id: string; current_count: number; expires_at: Date | null };

// Read and redeem use the same eligibility rule. A deadline is exclusive.
const expiry = "CASE WHEN lc.earned_at IS NULL THEN lc.progress_expires_at ELSE lc.reward_expires_at END";
const available = "lc.stamp_count - lc.redeemed_count";
const live = `${available} > 0 AND ((${expiry}) IS NULL OR (${expiry}) > now())`;
const cycleOrder = `${available} DESC, (${expiry}) ASC NULLS LAST, lc.started_at, lc.id`;
export const loyaltyCycleJoin = `LEFT JOIN LATERAL (
    SELECT lc.id, (${available}) AS current_count, (${expiry}) AS expires_at
    FROM loyalty_cycles lc WHERE lc.balance_id = b.id AND ${live}
    ORDER BY ${cycleOrder} LIMIT 1
) cycle ON b.expiry_managed`;
export const loyaltyCount = "CASE WHEN b.expiry_managed THEN COALESCE(cycle.current_count, 0) ELSE COALESCE(b.current_count, 0) END";

// Both the owner and public offer use the same unexpired balance as redemption.
export function loyaltyPendingExists(restaurantIdSql: string) {
    return `EXISTS (SELECT 1 FROM loyalty_balances b ${loyaltyCycleJoin}
        WHERE b.restaurant_id=${restaurantIdSql} AND (${loyaltyCount})>0)`;
}

export async function lockLoyaltyBalance(client: PoolClient, restaurantId: string, phone: string): Promise<Balance | undefined> {
    const result = await client.query<Balance>(`
        SELECT id, customer_phone, current_count, expiry_managed FROM loyalty_balances
        WHERE restaurant_id = $1 AND customer_phone = ANY($2::text[])
        ORDER BY CASE WHEN customer_phone = $3 THEN 0 ELSE 1 END
        LIMIT 1 FOR UPDATE`, [restaurantId, [phone, `55${phone}`], phone]);
    return result.rows[0];
}

async function ensureBalance(client: PoolClient, restaurantId: string, phone: string): Promise<Balance> {
    const existing = await lockLoyaltyBalance(client, restaurantId, phone);
    if (existing) return existing;
    await client.query(`INSERT INTO loyalty_balances (restaurant_id, customer_phone, current_count, total_lifetime_count)
        VALUES ($1,$2,0,0) ON CONFLICT (restaurant_id, customer_phone) DO NOTHING`, [restaurantId, phone]);
    const balance = await lockLoyaltyBalance(client, restaurantId, phone);
    if (!balance) throw new Error("Loyalty balance not found after insertion");
    return balance;
}

async function currentCycle(client: PoolClient, balanceId: string, minimum = 1): Promise<Cycle | undefined> {
    return (await client.query<Cycle>(`SELECT lc.id, (${available}) AS current_count, (${expiry}) AS expires_at
        FROM loyalty_cycles lc WHERE lc.balance_id=$1 AND ${live} AND (${available}) >= $2
        ORDER BY ${cycleOrder} LIMIT 1 FOR UPDATE`, [balanceId, minimum])).rows[0];
}

async function syncBalance(client: PoolClient, balance: Balance, lifetimeDelta = 0) {
    const cycle = await currentCycle(client, balance.id);
    await client.query(`UPDATE loyalty_balances SET current_count=$2,
        total_lifetime_count=GREATEST(0, COALESCE(total_lifetime_count,0)+$3),
        last_order_at=CASE WHEN $3>0 THEN now() ELSE last_order_at END WHERE id=$1`,
        [balance.id, cycle?.current_count ?? 0, lifetimeDelta]);
}

async function initializeCycles(client: PoolClient, balance: Balance, goal: number) {
    if (balance.expiry_managed) return;
    const count = Number(balance.current_count) || 0;
    // Existing stamps and already earned rewards are grandfathered, not dated retroactively.
    if (count > 0) await client.query(`INSERT INTO loyalty_cycles (balance_id, stamp_count, legacy, earned_at)
        VALUES ($1,$2::int,true,CASE WHEN $2::int >= $3::int THEN now() ELSE NULL END)`, [balance.id, count, goal]);
    await client.query("UPDATE loyalty_balances SET expiry_managed=true WHERE id=$1", [balance.id]);
    balance.expiry_managed = true;
}

export async function creditLoyaltyOrder(client: PoolClient, order: Order, phone: string, program: Program) {
    const goal = Math.max(1, Number(program.goal_count) || 10);
    const balance = program.closing
        ? await lockLoyaltyBalance(client, order.restaurant_id, phone)
        : await ensureBalance(client, order.restaurant_id, phone);
    if (!balance || (program.closing && !balance.expiry_managed && !(Number(balance.current_count) > 0))) return;
    if (!balance.expiry_managed && !program.completion_expiry_days && !program.reward_expiry_days) {
        if ((Number(balance.current_count) || 0) >= goal) return;
        await client.query(`UPDATE loyalty_balances SET current_count=COALESCE(current_count,0)+1,
            total_lifetime_count=COALESCE(total_lifetime_count,0)+1, last_order_at=now() WHERE id=$1`, [balance.id]);
        await client.query("UPDATE orders SET loyalty_credited=true WHERE id=$1", [order.id]);
        return;
    }
    await initializeCycles(client, balance, goal);
    let cycle = await currentCycle(client, balance.id);
    if (cycle && cycle.current_count >= goal) return;
    if (!cycle) {
        if (program.closing) return;
        cycle = (await client.query<Cycle>(`INSERT INTO loyalty_cycles (balance_id, stamp_count, progress_expires_at)
            VALUES ($1,0,now()+$2::int*interval '1 day') RETURNING id, 0 AS current_count, progress_expires_at AS expires_at`,
            [balance.id, program.completion_expiry_days ?? null])).rows[0];
    }
    await client.query(`UPDATE loyalty_cycles SET stamp_count=stamp_count+1,
        earned_at=CASE WHEN earned_at IS NULL AND stamp_count+1-redeemed_count >= $2 THEN now() ELSE earned_at END,
        reward_expires_at=CASE WHEN earned_at IS NULL AND stamp_count+1-redeemed_count >= $2
            THEN now()+$3::int*interval '1 day' ELSE reward_expires_at END WHERE id=$1`,
        [cycle.id, goal, program.reward_expiry_days ?? null]);
    await syncBalance(client, balance, 1);
    await client.query("UPDATE orders SET loyalty_credited=true, loyalty_credit_cycle_id=$2 WHERE id=$1", [order.id, cycle.id]);
}

export async function redeemManagedLoyalty(client: PoolClient, balance: Balance, points: number): Promise<string | null> {
    const cycle = await currentCycle(client, balance.id, points);
    if (!cycle) return null;
    await client.query("UPDATE loyalty_cycles SET redeemed_count=redeemed_count+$2 WHERE id=$1", [cycle.id, points]);
    await syncBalance(client, balance);
    return cycle.id;
}

async function currentGoal(client: PoolClient, restaurantId: string): Promise<number> {
    const { rows } = await client.query("SELECT goal_count FROM loyalty_programs WHERE restaurant_id=$1", [restaurantId]);
    return Math.max(1, Number(rows[0]?.goal_count) || 10);
}

export async function cancelLoyaltyCredit(client: PoolClient, order: Order, phone: string) {
    const balance = await lockLoyaltyBalance(client, order.restaurant_id, phone);
    if (balance?.expiry_managed) {
        const goal = await currentGoal(client, order.restaurant_id);
        // Cancel only the originating cycle; never subtract a stamp from a newer cycle.
        await client.query(`UPDATE loyalty_cycles SET stamp_count=GREATEST(0,stamp_count-1),
            earned_at=CASE WHEN redeemed_count=0 AND stamp_count-1 < $3 AND (reward_expires_at IS NULL OR reward_expires_at > now()) THEN NULL ELSE earned_at END,
            reward_expires_at=CASE WHEN redeemed_count=0 AND stamp_count-1 < $3 AND (reward_expires_at IS NULL OR reward_expires_at > now()) THEN NULL ELSE reward_expires_at END
            WHERE balance_id=$1 AND id=COALESCE($2::uuid,(SELECT id FROM loyalty_cycles
                WHERE balance_id=$1 AND legacy AND stamp_count>0 ORDER BY started_at,id LIMIT 1))`,
            [balance.id, order.loyalty_credit_cycle_id ?? null, goal]);
        await syncBalance(client, balance, -1);
    } else if (balance) {
        await client.query(`UPDATE loyalty_balances SET current_count=GREATEST(0,current_count-1),
            total_lifetime_count=GREATEST(0,total_lifetime_count-1) WHERE id=$1`, [balance.id]);
    }
    await client.query("UPDATE orders SET loyalty_credited=false, loyalty_credit_cycle_id=NULL WHERE id=$1 AND loyalty_credited=true", [order.id]);
}

export async function restoreLoyaltyReward(client: PoolClient, order: Order, phone: string, points: number) {
    const balance = await lockLoyaltyBalance(client, order.restaurant_id, phone);
    if (balance?.expiry_managed) {
        if (order.loyalty_reward_cycle_id) {
            const goal = await currentGoal(client, order.restaurant_id);
            // Restoring a reservation does not renew its deadline. Expired cycles remain unusable.
            await client.query(`UPDATE loyalty_cycles SET redeemed_count=GREATEST(0,redeemed_count-$3),
                earned_at=CASE WHEN redeemed_count <= $3 AND stamp_count < $4 AND (reward_expires_at IS NULL OR reward_expires_at > now()) THEN NULL ELSE earned_at END,
                reward_expires_at=CASE WHEN redeemed_count <= $3 AND stamp_count < $4 AND (reward_expires_at IS NULL OR reward_expires_at > now()) THEN NULL ELSE reward_expires_at END
                WHERE id=$1 AND balance_id=$2`, [order.loyalty_reward_cycle_id, balance.id, points, goal]);
        } else {
            // A redemption made before expiration support has no deadline.
            await client.query("INSERT INTO loyalty_cycles (balance_id,stamp_count,legacy,earned_at) VALUES ($1,$2,true,now())",
                [balance.id, points]);
        }
        await syncBalance(client, balance);
    } else {
        await client.query(`INSERT INTO loyalty_balances (restaurant_id,customer_phone,current_count,total_lifetime_count,last_order_at)
            VALUES ($1,$2,$3,0,now()) ON CONFLICT (restaurant_id,customer_phone) DO UPDATE SET
            current_count=COALESCE(loyalty_balances.current_count,0)+EXCLUDED.current_count,last_order_at=now()`,
            [order.restaurant_id, balance?.customer_phone ?? phone, points]);
    }
}
