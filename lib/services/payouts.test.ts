import { EventEmitter } from "node:events";
import * as https from "node:https";
import { query, withTransaction } from "@/lib/database/sql";
import { getMercadoPagoPixPayment } from "@/lib/payments/mercadoPagoPix";
import { alarmUnnotifiedPayoutFailures, notifyPayoutProblem } from "@/lib/services/payoutNotifications";
import { PAYOUT_RETRY_CONFIRMATION_REQUIRED } from "@/lib/services/payoutAutomation";
import { createPayoutPlan, getPayoutDashboardOverview, isAsaasTransferSafeToRetry, markPayoutPaidManually, reconcileProcessingPayouts, retryFailedPayout, sendPayouts, withPayoutReservation } from "./payouts";
jest.mock("@/lib/services/payoutNotifications", () => ({ notifyPayoutProblem: jest.fn(), alarmUnnotifiedPayoutFailures: jest.fn(), notifyUpcomingPayoutPixProblem: jest.fn() }));
jest.mock("node:https", () => ({ request: jest.fn() }));
jest.mock("@/lib/database/sql", () => ({ query: jest.fn(), withTransaction: jest.fn() }));
jest.mock("@/lib/payments/mercadoPagoPix", () => ({ getMercadoPagoPixPayment: jest.fn() }));
beforeEach(() => {
    jest.clearAllMocks();
    (query as jest.Mock).mockResolvedValue({ rows: [{ restaurant_id: "r", restaurant_name: "R", payment_info: "pix@example.com", payment_info_type: "EMAIL", gross_cents: 10000, pix_order_count: 2,
        payments: [{ id: "first", payment_ref: "123", total_cents: 5000 }, { id: "second", payment_ref: "456", total_cents: 5000 }] }] });
    (getMercadoPagoPixPayment as jest.Mock).mockImplementation(async ({ id }: { id: string }) => ({
        id, externalReference: id === "123" ? "first" : "second", status: "approved",
        paymentMethodId: "pix", amount: 50, feeCents: id === "123" ? 10 : 50,
    }));
});
it("returns unverified gross amounts immediately without contacting a payment provider", async () => {
    (query as jest.Mock).mockResolvedValueOnce({ rows: [
        { restaurant_id: "r", restaurant_name: "R", payment_info: "pix@example.com", payment_info_type: "EMAIL", gross_cents: "10000" },
    ] }).mockResolvedValueOnce({ rows: [
        { restaurant_id: "r", restaurant_name: "R", waiting_gross_cents: "500", next_eligible_at: "2026-12-11T15:00:00Z" },
        { restaurant_id: "w", restaurant_name: "W", payment_info: null, payment_info_type: null, waiting_gross_cents: "300" },
    ] });
    const result = await getPayoutDashboardOverview();
    expect(result.payables).toMatchObject([
        { restaurantId: "r", grossCents: 10000, waitingGrossCents: 500, canSend: false },
        { restaurantId: "w", grossCents: 0, waitingGrossCents: 300, canSend: false },
    ]);
    expect(result.payables[0]).not.toHaveProperty("payzuFeeCents");
    expect(query).toHaveBeenCalledTimes(2);
    expect(getMercadoPagoPixPayment).not.toHaveBeenCalled();
    expect(withTransaction).not.toHaveBeenCalled();
});

it("combines verified Mercado Pago fees without changing the 1% total deduction", async () => {
    const plan = await createPayoutPlan({ cutoffAt: new Date(), adjustToOnePercent: true });
    expect(plan).toMatchObject({ grossCents: 10000, payzuFeeCents: 60, discountCents: 40, totalNetCents: 9900 });
    expect(getMercadoPagoPixPayment).toHaveBeenCalledTimes(2);
});
it("does not infer a missing PIX type when planning transfers", async () => {
    (query as jest.Mock).mockResolvedValueOnce({ rows: [{
        restaurant_id: "r", restaurant_name: "R", payment_info: "pix@example.com", payment_info_type: null,
        payments: [{ id: "first", payment_ref: "123", total_cents: 5000 }],
    }] });
    const plan = await createPayoutPlan({ cutoffAt: new Date(), adjustToOnePercent: true });
    expect(plan.payables).toHaveLength(1);
    expect(plan.sendable).toHaveLength(0);
    expect(plan.totalNetCents).toBe(0);
});

it("holds the restaurant payout when a Mercado Pago fee is unconfirmed", async () => {
    (getMercadoPagoPixPayment as jest.Mock).mockImplementation(async ({ id }: { id: string }) => ({
        id, externalReference: id === "123" ? "first" : "second", status: "approved",
        paymentMethodId: "pix", amount: 50, feeCents: id === "123" ? null : 50,
    }));
    const plan = await createPayoutPlan({ cutoffAt: new Date(), adjustToOnePercent: true });
    expect(plan).toMatchObject({ grossCents: 0, payzuFeeCents: 0, totalNetCents: 0 });
    expect(plan.sendable).toHaveLength(0);
    expect(plan.payables).toHaveLength(0);
    expect(plan.validationErrors).toMatchObject([{ orderId: "first", paymentRef: "123", message: expect.stringContaining("confirmar a taxa") }]);
});
it("excludes legacy PayZu orders rather than assuming they were paid", async () => {
    (query as jest.Mock).mockResolvedValue({ rows: [{
        restaurant_id: "r", restaurant_name: "R", payment_info: "pix@example.com", payment_info_type: "EMAIL",
        payments: [{ id: "legacy", payment_ref: "PIX1", total_cents: 5000 }],
    }] });
    const plan = await createPayoutPlan({ cutoffAt: new Date(), adjustToOnePercent: true });
    expect(plan.sendable).toHaveLength(0);
    expect(plan.validationErrors).toMatchObject([{ orderId: "legacy", message: expect.stringContaining("não pertence ao Mercado Pago") }]);
    expect(getMercadoPagoPixPayment).not.toHaveBeenCalled();
});

it("holds the entire restaurant batch until its pending payment is approved", async () => {
    (query as jest.Mock).mockResolvedValue({ rows: [{
        restaurant_id: "r", restaurant_name: "R", payment_info: "pix@example.com", payment_info_type: "EMAIL",
        gross_cents: 7000, pix_order_count: 2,
        payments: [{ id: "pending", payment_ref: "111", total_cents: 2000 }, { id: "approved", payment_ref: "222", total_cents: 5000 }],
    }] });
    (getMercadoPagoPixPayment as jest.Mock).mockImplementation(async ({ id }: { id: string }) =>
        id === "111"
            ? { id, externalReference: "pending", status: "pending", paymentMethodId: "pix", amount: 20, feeCents: 0 }
            : { id, externalReference: "approved", status: "approved", paymentMethodId: "pix", amount: 50, feeCents: 50 }
    );
    const plan = await createPayoutPlan({ cutoffAt: new Date(), adjustToOnePercent: true, restaurantIds: ["r"] });
    expect(plan).toMatchObject({ grossCents: 0, totalNetCents: 0, payables: [], sendable: [] });
    expect(plan.validationErrors).toMatchObject([{ restaurantId: "r", orderId: "pending", grossCents: 2000, message: expect.stringContaining("não aprovado (pending)") }]);
    expect(withTransaction).not.toHaveBeenCalled();

    // The cutoff has not advanced, so both orders become payable on the next attempt.
    (getMercadoPagoPixPayment as jest.Mock).mockImplementation(async ({ id }: { id: string }) =>
        id === "111"
            ? { id, externalReference: "pending", status: "approved", paymentMethodId: "pix", amount: 20, feeCents: 20 }
            : { id, externalReference: "approved", status: "approved", paymentMethodId: "pix", amount: 50, feeCents: 50 }
    );
    const recovered = await createPayoutPlan({ cutoffAt: new Date(), adjustToOnePercent: true, restaurantIds: ["r"] });
    expect(recovered).toMatchObject({ grossCents: 7000, totalNetCents: 6930, validationErrors: [] });
    expect(recovered.sendable[0].row.payments.map(payment => payment.id)).toEqual(["pending", "approved"]);
});

it("holds verified orders when other orders in the same restaurant fail validation", async () => {
    (query as jest.Mock).mockResolvedValue({ rows: [{
        restaurant_id: "r", restaurant_name: "R", payment_info: "pix@example.com", payment_info_type: "EMAIL",
        gross_cents: 12000, pix_order_count: 3,
        payments: [
            { id: "bad1", payment_ref: "111", total_cents: 2000 },
            { id: "bad2", payment_ref: "222", total_cents: 5000 },
            { id: "good", payment_ref: "333", total_cents: 5000 },
        ],
    }] });
    (getMercadoPagoPixPayment as jest.Mock).mockImplementation(async ({ id }: { id: string }) => {
        if (id === "111") throw new Error("API indisponível");
        return { id, externalReference: id === "222" ? "bad2" : "good",
            status: id === "222" ? "rejected" : "approved", paymentMethodId: "pix",
            amount: 50, feeCents: 50 };
    });
    const plan = await createPayoutPlan({ cutoffAt: new Date(), adjustToOnePercent: true, restaurantIds: ["r"] });
    expect(plan.sendable).toHaveLength(0);
    expect(plan.payables).toHaveLength(0);
    expect(plan.totalNetCents).toBe(0);
    expect(plan.validationErrors.map(error => error.orderId)).toEqual(["bad1", "bad2"]);
});

it("keeps another restaurant payable when one Mercado Pago payment is pending", async () => {
    (query as jest.Mock).mockResolvedValue({ rows: [
        { restaurant_id: "bad", restaurant_name: "Bad", payment_info: "bad@example.com", payment_info_type: "EMAIL",
          gross_cents: 200, pix_order_count: 1,
          payments: [{ id: "pending-order", payment_ref: "111", total_cents: 200 }] },
        { restaurant_id: "good", restaurant_name: "Good", payment_info: "good@example.com", payment_info_type: "EMAIL",
          gross_cents: 5000, pix_order_count: 1,
          payments: [{ id: "good-order", payment_ref: "222", total_cents: 5000 }] },
    ] });
    (getMercadoPagoPixPayment as jest.Mock).mockImplementation(async ({ id }: { id: string }) =>
        id === "111"
            ? { id, externalReference: "pending-order", status: "pending", paymentMethodId: "pix", amount: 2, feeCents: 0 }
            : { id, externalReference: "good-order", status: "approved", paymentMethodId: "pix", amount: 50, feeCents: 50 }
    );
    const plan = await createPayoutPlan({ cutoffAt: new Date(), adjustToOnePercent: true });
    expect(plan.validationErrors).toMatchObject([{ restaurantId: "bad", grossCents: 200, message: expect.stringContaining("não aprovado (pending)") }]);
    expect(plan.sendable).toHaveLength(1);
    expect(plan.sendable[0].row.restaurant_id).toBe("good");
    expect(plan.totalNetCents).toBe(4950);
});

it("reconciles automation runs without looking for old failures to re-alert", async () => {
    const originalKey = process.env.ASAAS_API_KEY;
    process.env.ASAAS_API_KEY = "test-key";
    (query as jest.Mock).mockResolvedValue({ rows: [] });

    try {
        await reconcileProcessingPayouts();

        expect(query).toHaveBeenCalledTimes(2);
        expect(query).toHaveBeenNthCalledWith(1, expect.stringContaining("WHERE p.status = 'processing'"));
        expect(query).toHaveBeenNthCalledWith(2, expect.stringContaining("UPDATE public.payout_automation_runs"));
    } finally {
        if (originalKey === undefined) delete process.env.ASAAS_API_KEY;
        else process.env.ASAAS_API_KEY = originalKey;
    }
});

describe("retry failed payouts", () => {
    const originalAsaasKey = process.env.ASAAS_API_KEY;
    let hasLaterPayout: boolean;
    const payout = {
        id: "payout-id", restaurant_id: "r", restaurant_name: "R",
        amount_cents: 4950, gross_cents: 5000, payzu_fee_cents: 50,
        order_count: 1, created_at: "2026-11-01T12:00:00Z",
        automation_run_id: null,
        asaas_transfer_id: null, payment_info: "pix@example.com", payment_info_type: "EMAIL",
    };
    beforeEach(() => {
        process.env.ASAAS_API_KEY = "test-key";
        hasLaterPayout = false;
        (query as jest.Mock).mockImplementation(async (sql: string) => {
            if (sql.includes("WHERE p.id = $1") && sql.includes("p.gross_cents")) {
                return { rows: [{ ...payout, has_later_payout: hasLaterPayout }] };
            }
            if (sql.includes("jsonb_agg")) {
                return { rows: [{
                    restaurant_id: "r", restaurant_name: "R",
                    payment_info: "pix@example.com", payment_info_type: "EMAIL",
                    payments: [{ id: "order-1", payment_ref: "123", total_cents: 5000 }],
                }] };
            }
            return { rows: [] };
        });
    });
    afterAll(() => {
        if (originalAsaasKey === undefined) delete process.env.ASAAS_API_KEY;
        else process.env.ASAAS_API_KEY = originalAsaasKey;
    });
    it("requests a second confirmation when a later payout exists", async () => {
        hasLaterPayout = true;
        await expect(retryFailedPayout("payout-id")).rejects.toMatchObject({
            status: 409,
            details: { code: PAYOUT_RETRY_CONFIRMATION_REQUIRED },
        });
        expect(getMercadoPagoPixPayment).not.toHaveBeenCalled();
        expect(query).not.toHaveBeenCalledWith(expect.stringContaining("status = 'processing',"), expect.anything());
    });

    it("revalidates the original charges after the second confirmation", async () => {
        hasLaterPayout = true;
        (getMercadoPagoPixPayment as jest.Mock).mockResolvedValue({
            id: "123", externalReference: "order-1", status: "refunded",
            paymentMethodId: "pix", amount: 50, feeCents: 50,
        });

        await expect(retryFailedPayout("payout-id", true)).rejects.toMatchObject({
            status: 409,
            details: { validationErrors: [expect.objectContaining({ orderId: "order-1" })] },
        });
        expect(getMercadoPagoPixPayment).toHaveBeenCalledWith({ id: "123" });
    });

    it("blocks retry when Mercado Pago has refunded the original charge", async () => {
        (getMercadoPagoPixPayment as jest.Mock).mockResolvedValue({
            id: "123", externalReference: "order-1", status: "refunded",
            paymentMethodId: "pix", amount: 50, feeCents: 50,
        });
        await expect(retryFailedPayout("payout-id")).rejects.toMatchObject({
            status: 409,
            details: { validationErrors: [expect.objectContaining({ orderId: "order-1" })] },
        });
        expect(getMercadoPagoPixPayment).toHaveBeenCalledWith({ id: "123" });
    });
    it("blocks retry if the original totals no longer match", async () => {
        (getMercadoPagoPixPayment as jest.Mock).mockResolvedValue({
            id: "123", externalReference: "order-1", status: "approved",
            paymentMethodId: "pix", amount: 50, feeCents: 10,
        });
        await expect(retryFailedPayout("payout-id")).rejects.toMatchObject({
            status: 409, message: expect.stringContaining("valores mudaram"),
        });
        expect(getMercadoPagoPixPayment).toHaveBeenCalledWith({ id: "123" });
    });
});
 
describe("retrying transfers already recorded in Asaas", () => {
    it("allows only confirmed terminal failures for the original transfer", () => {
        const id = "old-transfer";
        const payoutId = "payout-id";
        for (const status of ["CANCELLED", "FAILED", "REFUSED"]) {
            expect(isAsaasTransferSafeToRetry({ id, status, externalReference: "imenu-payout-payout-id" }, id, payoutId)).toBe(true);
        }
        for (const status of ["DONE", "PENDING", "BANK_PROCESSING", "BLOCKED", "SCHEDULED"]) {
            expect(isAsaasTransferSafeToRetry({ id, status }, id, payoutId)).toBe(false);
        }
    });
    it("never retries a different transfer or mismatched reference", () => {
        expect(isAsaasTransferSafeToRetry({ id: "another", status: "CANCELLED" }, "old", "payout-id")).toBe(false);
        expect(isAsaasTransferSafeToRetry({ id: "old", status: "CANCELLED", externalReference: "different" }, "old", "payout-id")).toBe(false);
        expect(isAsaasTransferSafeToRetry({ id: "old", status: undefined }, "old", "payout-id")).toBe(false);
    });
});

describe("manual payout settlement", () => {
    const cutoffAt = new Date(Date.now() - 4 * 60 * 60 * 1000);

    it("updates only failed/cancelled payouts, preserving their history", async () => {
        (query as jest.Mock).mockResolvedValueOnce({
            rows: [{ id: "failed-id", amount_cents: 4950, restaurant_name: "Loja", automation_run_id: null }],
        });
        const result = await markPayoutPaidManually({
            payoutId: "failed-id", expectedAmountCents: 4950,
        });
        expect(result).toEqual({
            payoutId: "failed-id", amountCents: 4950, restaurantName: "Loja",
        });
        const [sql, parameters] = (query as jest.Mock).mock.calls[0];
        expect(sql).toContain("SET status = 'paid', paid_at = NOW()");
        expect(sql).toContain("p.status IN ('failed', 'cancelled')");
        expect(sql).toContain("p.amount_cents = $2");
        expect(parameters.slice(0, 2)).toEqual(["failed-id", 4950]);
        expect(getMercadoPagoPixPayment).not.toHaveBeenCalled();
    });

    it("rejects a stale failed payout without marking it paid", async () => {
        (query as jest.Mock).mockResolvedValueOnce({ rows: [] });
        await expect(markPayoutPaidManually({
            payoutId: "failed-id", expectedAmountCents: 4950,
        })).rejects.toMatchObject({ status: 409 });
    });

    it("records verified restaurant earnings at the cutoff, retaining newer waiting orders", async () => {
        (query as jest.Mock).mockImplementation(async (sql: string) => {
            if (sql.startsWith("SELECT MAX(created_at)"))
                return { rows: [{ latest: new Date("2026-11-01T13:00:00Z") }] };
            return { rows: [{
                restaurant_id: "r", restaurant_name: "Loja",
                payment_info: null, payment_info_type: null,
                gross_cents: 10000, pix_order_count: 2,
                payments: [
                    { id: "first", payment_ref: "123", total_cents: 5000 },
                    { id: "second", payment_ref: "456", total_cents: 5000 },
                ],
            }] };
        });
        const clientQuery = jest.fn(async (sql: string, _params?: unknown[]) => {
            if (sql.includes("FROM public.restaurants WHERE id = $1 FOR UPDATE"))
                return { rows: [{ name: "Loja", payment_info: null }] };
            if (sql.includes("jsonb_agg"))
                return { rows: [{ restaurant_id: "r", payment_info: null, payment_info_type: null,
                    payments: [{ id: "first", payment_ref: "123", total_cents: 5000 }, { id: "second", payment_ref: "456", total_cents: 5000 }] }] };
            return { rows: [{ id: "manual-payout-id" }] };
        });
        (withTransaction as jest.Mock).mockImplementation(async cb => cb({ query: clientQuery }));
        const result = await markPayoutPaidManually({
            restaurantId: "r", cutoffAt, expectedAmountCents: 9900,
        });
        expect(result).toMatchObject({
            payoutId: "manual-payout-id", amountCents: 9900, restaurantName: "Loja",
        });
        const insert = clientQuery.mock.calls.find(([sql]) =>
            sql.includes("INSERT INTO public.payouts"));
        expect(insert).toBeDefined();
        expect(insert![1]).toEqual(["r", 9900, 10000, 60, 40, null, cutoffAt.toISOString(), 2,
            expect.stringContaining("Baixa manual")]);
        expect(getMercadoPagoPixPayment).toHaveBeenCalledTimes(2);
    });

    it("blocks manual settlement when one of the orders is unverified", async () => {
        (getMercadoPagoPixPayment as jest.Mock).mockImplementation(async ({ id }: { id: string }) => ({
            id, externalReference: id === "123" ? "first" : "second",
            status: id === "123" ? "pending" : "approved", paymentMethodId: "pix", amount: 50, feeCents: 50,
        }));
        await expect(markPayoutPaidManually({
            restaurantId: "r", cutoffAt, expectedAmountCents: 4950,
        })).rejects.toMatchObject({ status: 409, details: { validationErrors: [expect.objectContaining({ orderId: "first" })] } });
        expect(withTransaction).not.toHaveBeenCalled();
    });

    it("rejects changes to the payout boundary before writing", async () => {
        (query as jest.Mock).mockImplementation(async (sql: string) =>
            sql.startsWith("SELECT MAX(created_at)")
                ? { rows: [{ latest: new Date("2026-11-01T13:00:00Z") }] }
                : { rows: [{
                    restaurant_id: "r", restaurant_name: "Loja", payment_info: null,
                    payments: [{ id: "first", payment_ref: "123", total_cents: 5000 }],
                }] }
        );
        const clientQuery = jest.fn(async (sql: string, _params?: unknown[]) =>
            sql.includes("FOR UPDATE") ? { rows: [{ name: "Loja", payment_info: null }] }
                : { rows: [] }
        );
        (withTransaction as jest.Mock).mockImplementation(async cb => cb({ query: clientQuery }));
        await expect(markPayoutPaidManually({
            restaurantId: "r", cutoffAt, expectedAmountCents: 4950,
        })).rejects.toMatchObject({ status: 409 });
        expect(clientQuery.mock.calls.some(([sql]) => sql.includes("INSERT INTO public.payouts"))).toBe(false);
    });
});

describe("atomic payout reservation", () => {
    const row = {
        restaurant_id: "r", restaurant_name: "R", payment_info: "pix@example.com",
        payment_info_type: "EMAIL" as const, gross_cents: 10000, pix_order_count: 2,
        provider_fee_cents: 60,
        payments: [{ id: "first", payment_ref: "123", total_cents: 5000 }, { id: "second", payment_ref: "456", total_cents: 5000 }],
    };
    const cutoffAt = new Date(Date.now() - 90 * 60_000);

    it("rejects a changed order set or PIX key under the restaurant lock", async () => {
        for (const current of [
            { ...row, payments: [row.payments[1]] },
            { ...row, payments: [...row.payments, { id: "newly-eligible", payment_ref: "789", total_cents: 1000 }] },
            { ...row, payment_info: "other@example.com" },
            { ...row, payments: [{ ...row.payments[0], total_cents: 4000 }, row.payments[1]] },
        ]) {
            const clientQuery = jest.fn(async (sql: string) => ({
                rows: sql.includes("FOR UPDATE") ? [{ id: "r" }] : [current],
            }));
            (withTransaction as jest.Mock).mockImplementation(async cb => cb({ query: clientQuery }));
            const reserve = jest.fn();
            expect(await withPayoutReservation(row, cutoffAt, reserve)).toBeNull();
            expect(clientQuery.mock.calls[0][0]).toContain("FOR UPDATE");
            expect(clientQuery.mock.calls[1][0]).toContain("jsonb_agg");
            expect(reserve).not.toHaveBeenCalled();
        }
    });

    it("does not reserve or send a partial restaurant payout", async () => {
        const originalKey = process.env.ASAAS_API_KEY;
        process.env.ASAAS_API_KEY = "test-key";
        (query as jest.Mock).mockImplementation(async (sql: string) => ({
            rows: sql.includes("jsonb_agg") ? [row] : [],
        }));
        (getMercadoPagoPixPayment as jest.Mock).mockImplementation(async ({ id }: { id: string }) => ({
            id, externalReference: id === "123" ? "first" : "second",
            status: id === "123" ? "pending" : "approved", paymentMethodId: "pix", amount: 50, feeCents: 50,
        }));
        try {
            await expect(sendPayouts({ cutoffAt, discountPercent: 1, adjustToOnePercent: true }))
                .rejects.toMatchObject({ status: 409, details: { validationErrors: [expect.objectContaining({ orderId: "first" })] } });
            expect(withTransaction).not.toHaveBeenCalled();
            expect(https.request).not.toHaveBeenCalled();
        } finally {
            if (originalKey === undefined) delete process.env.ASAAS_API_KEY;
            else process.env.ASAAS_API_KEY = originalKey;
        }
    });

    it.each([undefined, "cron-run"])("sends only one transfer for overlapping plans (second run: %s)", async automationRunId => {
        const originalKey = process.env.ASAAS_API_KEY;
        process.env.ASAAS_API_KEY = "test-key";
        let reserved = false;
        let tail = Promise.resolve();
        let reads = 0;
        let releasePlans!: () => void;
        const bothPlans = new Promise<void>(resolve => { releasePlans = resolve; });
        (query as jest.Mock).mockImplementation(async (sql: string) => {
            if (sql.includes("jsonb_agg")) {
                if (++reads === 2) releasePlans();
                await bothPlans;
                return { rows: [row] };
            }
            return { rows: [] };
        });
        (withTransaction as jest.Mock).mockImplementation(async cb => {
            const previous = tail;
            let release!: () => void;
            tail = new Promise<void>(resolve => { release = resolve; });
            await previous;
            try {
                return await cb({ query: async (sql: string) => {
                    if (sql.includes("FOR UPDATE")) return { rows: [{ id: "r" }] };
                    if (sql.includes("jsonb_agg")) return { rows: reserved ? [] : [row] };
                    if (sql.includes("INSERT INTO public.payouts")) {
                        reserved = true;
                        return { rows: [{ id: "reserved-payout" }] };
                    }
                    throw new Error("Unexpected transaction query");
                } });
            } finally { release(); }
        });
        (https.request as jest.Mock).mockImplementation((url: URL, options: { method: string }, callback) => {
            const request = new EventEmitter() as EventEmitter & { write: jest.Mock; end: () => void };
            request.write = jest.fn();
            request.end = () => {
                const response = Object.assign(new EventEmitter(), { statusCode: 200 });
                callback(response);
                response.emit("data", JSON.stringify(url.pathname.endsWith("/finance/balance")
                    ? { balance: 1000 } : { id: "transfer-id", status: "DONE" }));
                response.emit("end");
            };
            return request;
        });
        try {
            const input = { cutoffAt, discountPercent: 1, adjustToOnePercent: true };
            const results = await Promise.all([sendPayouts(input), sendPayouts({ ...input, automationRunId })]);
            expect(results.reduce((sum, result) => sum + result.paidCount, 0)).toBe(1);
            expect(results.reduce((sum, result) => sum + result.failedCount, 0)).toBe(1);
            expect((https.request as jest.Mock).mock.calls.filter(([, options]) => options.method === "POST")).toHaveLength(1);
            expect(getMercadoPagoPixPayment).toHaveBeenCalledTimes(4);
        } finally {
            if (originalKey === undefined) delete process.env.ASAAS_API_KEY;
            else process.env.ASAAS_API_KEY = originalKey;
        }
    });
});


describe("single automatic retry of a confirmed Asaas payout failure", () => {
    const initialReference = "imenu-payout-payout-id-initial";
    const retryReference = "imenu-payout-payout-id-automatic-retry";
    const originalKey = process.env.ASAAS_API_KEY;
    type Transfer = { id: string; status: string; externalReference: string; failReason?: string };
    let attempt: string;
    let state: string;
    let transferId: string | null;
    let history: Transfer[];
    let directStatus: string;
    let retryStatus: string;
    let postCount: number;
    let events: string[];
    let listingComplete: boolean;
    let retryHttpStatus: number;
    let initialHttpStatus: number;
    let initialPostCount: number;
    let old: Transfer;
    const payout = {
        id: "payout-id", restaurant_id: "r", restaurant_name: "R", amount_cents: 9900,
        created_at: "2026-12-14T13:00:00Z", gross_cents: 10000, payzu_fee_cents: 60,
        order_count: 2, pix_address_key: "pix@example.com", payment_info: "pix@example.com",
        payment_info_type: "EMAIL", has_later_payout: false,
    };
    const row = {
        restaurant_id: "r", restaurant_name: "R", payment_info: "pix@example.com", payment_info_type: "EMAIL",
        gross_cents: 10000, pix_order_count: 2, payments: [
            { id: "first", payment_ref: "123", total_cents: 5000 },
            { id: "second", payment_ref: "456", total_cents: 5000 },
        ],
    };

    beforeEach(() => {
        process.env.ASAAS_API_KEY = "test-key";
        attempt = "initial"; state = "processing"; transferId = "old-transfer";
        old = { id: "old-transfer", status: "FAILED", externalReference: initialReference, failReason: "Falha ao processar a transferência." };
        history = [old]; directStatus = "FAILED"; retryStatus = "DONE"; retryHttpStatus = 200;
        postCount = 0; initialPostCount = 0; initialHttpStatus = 200; events = []; listingComplete = true;
        (notifyPayoutProblem as jest.Mock).mockImplementation(async () => { events.push("notice"); });
        (alarmUnnotifiedPayoutFailures as jest.Mock).mockImplementation(async () => { events.push("alarm-check"); });
        (query as jest.Mock).mockImplementation(async (sql: string, params: unknown[] = []) => {
            if (sql.includes("FROM public.payouts p LEFT JOIN")) {
                return { rows: state === "processing" ? [{ ...payout, asaas_attempt: attempt, asaas_transfer_id: transferId }] : [] };
            }
            if (sql.includes("SELECT p.created_at, p.gross_cents")) {
                return { rows: state === "processing" && attempt === "initial" ? [payout] : [] };
            }
            if (sql.includes("jsonb_agg")) return { rows: [row] };
            if (sql.includes("SET asaas_attempt = 'automatic-retry'")) {
                if (state !== "processing" || attempt !== "initial" || transferId !== params[1]) return { rows: [] };
                attempt = "automatic-retry"; transferId = null; events.push("claim");
                return { rows: [{ id: payout.id }] };
            }
            if (sql.includes("SET status = $4")) {
                if (state !== "processing" || attempt !== params[2]) return { rows: [] };
                state = String(params[3]); transferId = params[1] as string | null;
                return { rows: [{ id: payout.id }] };
            }
            if (sql.includes("SET status = 'paid'") && state === "processing" && attempt === params[2]) {
                state = "paid"; transferId = String(params[1]);
            }
            if (sql.includes("SET asaas_transfer_id = $2") && state === "processing" && attempt === params[2]) {
                transferId = String(params[1]);
            }
            return { rows: [] };
        });
        (https.request as jest.Mock).mockImplementation((url: URL, options: { method: string }, callback) => {
            const request = new EventEmitter() as EventEmitter & { write: jest.Mock; end: () => void };
            request.write = jest.fn();
            request.end = () => {
                let statusCode = 200;
                let data: unknown;
                if (options.method === "POST") {
                    const body = JSON.parse(request.write.mock.calls[0][0]);
                    expect(body.value).toBe(99);
                    expect(body.pixAddressKey).toBe("pix@example.com");
                    if (body.externalReference === initialReference) {
                        initialPostCount++; events.push("initial");
                        statusCode = initialHttpStatus;
                        if (statusCode === 200) { history.push(old); data = old; }
                    } else {
                        expect(body.externalReference).toBe(retryReference);
                        postCount++; events.push("retry");
                        statusCode = retryHttpStatus;
                        if (statusCode === 200) {
                            const transfer = { id: "retry-transfer", status: retryStatus, externalReference: retryReference, failReason: "Falha no processamento." };
                            history.push(transfer); data = transfer;
                        }
                    }
                    if (statusCode !== 200) data = { errors: [{ description: "Ocorreu um erro desconhecido. Por favor, tente novamente." }] };
                } else if (url.pathname.endsWith("/finance/balance")) data = { balance: 1000 };
                else if (url.pathname.endsWith("/transfers/old-transfer")) data = { ...old, status: directStatus };
                else if (url.pathname.endsWith("/transfers")) data = { data: history, hasMore: !listingComplete };
                else throw new Error("Unexpected request " + url.pathname);
                const response = Object.assign(new EventEmitter(), { statusCode });
                callback(response);
                response.emit("data", JSON.stringify(data));
                response.emit("end");
            };
            return request;
        });
    });

    afterAll(() => {
        if (originalKey === undefined) delete process.env.ASAAS_API_KEY;
        else process.env.ASAAS_API_KEY = originalKey;
    });

    function prepareNewPayout() {
        state = "unreserved"; transferId = null; history = [];
        (withTransaction as jest.Mock).mockImplementation(async cb => cb({ query: async (sql: string) => {
            if (sql.includes("FOR UPDATE")) return { rows: [{ id: "r" }] };
            if (sql.includes("jsonb_agg")) return { rows: [row] };
            if (sql.includes("INSERT INTO public.payouts")) {
                expect(sql).toContain("'initial'");
                state = "processing"; attempt = "initial";
                return { rows: [{ id: payout.id }] };
            }
            throw Error("Unexpected reservation query");
        } }));
    }

    it("immediately retries a confirmed initial failure without sending a notice", async () => {
        prepareNewPayout();
        const result = await sendPayouts({ cutoffAt: new Date(payout.created_at), discountPercent: 1, adjustToOnePercent: true });
        expect(result.paidCount).toBe(1);
        expect(initialPostCount).toBe(1);
        expect(postCount).toBe(1);
        expect(events).toEqual(["initial", "claim", "retry"]);
    });

    it("holds an unknown initial HTTP failure until a terminal transfer is found", async () => {
        prepareNewPayout();
        initialHttpStatus = 500;
        const result = await sendPayouts({ cutoffAt: new Date(payout.created_at), discountPercent: 1, adjustToOnePercent: true });
        await reconcileProcessingPayouts();
        expect(result.processingCount).toBe(1);
        expect(initialPostCount).toBe(1);
        expect(postCount).toBe(0);
        expect(events).toEqual(["initial"]);
        history.push(old);
        await reconcileProcessingPayouts();
        expect(state).toBe("paid");
        expect(postCount).toBe(1);
        expect(events).toEqual(["initial", "claim", "retry"]);
    });

    it("retries once and does not send a failure notice when the retry succeeds", async () => {
        await reconcileProcessingPayouts();
        await reconcileProcessingPayouts();
        expect(state).toBe("paid");
        expect(postCount).toBe(1);
        expect(events).toEqual(["claim", "retry"]);
        expect(notifyPayoutProblem).not.toHaveBeenCalled();
    });

    it("sends the existing notice and checks the alarm only after the second definitive failure", async () => {
        retryStatus = "FAILED";
        await reconcileProcessingPayouts();
        await reconcileProcessingPayouts();
        expect(state).toBe("cancelled");
        expect(postCount).toBe(1);
        expect(events).toEqual(["claim", "retry", "notice", "alarm-check"]);
        expect(notifyPayoutProblem).toHaveBeenCalledWith("r", "failed");
        expect(alarmUnnotifiedPayoutFailures).toHaveBeenCalledWith([payout.id]);
    });

    it("does not retry PIX-key/type failures", async () => {
        old.failReason = "Chave PIX inválida.";
        await reconcileProcessingPayouts();
        expect(postCount).toBe(0);
        expect(state).toBe("cancelled");
        expect(events).toEqual(["notice", "alarm-check"]);
    });

    it.each(["DONE", "PENDING", "BANK_PROCESSING"])("does not retry when direct confirmation is %s", async status => {
        directStatus = status;
        await reconcileProcessingPayouts();
        expect(postCount).toBe(0);
        expect(state).toBe("processing");
        expect(events).toEqual([]);
    });

    it("does not retry when the transfer history is incomplete", async () => {
        listingComplete = false;
        await reconcileProcessingPayouts();
        expect(postCount).toBe(0);
        expect(state).toBe("processing");
        expect(events).toEqual([]);
    });

    it("claims only one retry even when reconciliation runs concurrently", async () => {
        await Promise.all([reconcileProcessingPayouts(), reconcileProcessingPayouts()]);
        expect(postCount).toBe(1);
        expect(state).toBe("paid");
        expect(events).toEqual(["claim", "retry"]);
    });

    it("never mistakes the initial failure for an inconclusive retry", async () => {
        retryHttpStatus = 500;
        await reconcileProcessingPayouts();
        await reconcileProcessingPayouts();
        expect(postCount).toBe(1);
        expect(state).toBe("processing");
        expect(events).toEqual(["claim", "retry"]);
        history.push({ id: "retry-transfer", status: "FAILED", externalReference: retryReference });
        await reconcileProcessingPayouts();
        expect(state).toBe("cancelled");
        expect(postCount).toBe(1);
        expect(events).toEqual(["claim", "retry", "notice", "alarm-check"]);
    });
});
