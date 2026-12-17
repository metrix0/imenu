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
        expect(query).toHaveBeenNthCalledWith(1, expect.stringContaining("WHERE status = 'processing'"));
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


describe("automatic retry only after a confirmed initial payout failure", () => {
    const originalKey = process.env.ASAAS_API_KEY;
    const reference = "imenu-payout-payout-id";
    const ready = "retry-ready:EMAIL";
    const claimed = "retry-sent:original";
    type Transfer = { id: string; status: string; externalReference: string; failReason?: string };
    const row = {
        restaurant_id: "r", restaurant_name: "R", payment_info: "pix@example.com", payment_info_type: "EMAIL",
        gross_cents: 10000, pix_order_count: 2,
        payments: [{ id: "first", payment_ref: "123", total_cents: 5000 }, { id: "second", payment_ref: "456", total_cents: 5000 }],
    };
    let marker: string | null;
    let state: string;
    let transferId: string | null;
    let old: Transfer;
    let history: Transfer[];
    let confirmationStatus: string;
    let confirmationHttp: number;
    let retryStatus: string;
    let retryHttp: number;
    let initialPost: boolean;
    let initialHttp: number;
    let listingHttp: number;
    let listingHasMore: boolean;
    let initialWithoutId: boolean;
    let initialReason: string;
    let posts: number;
    let events: string[];

    beforeEach(() => {
        process.env.ASAAS_API_KEY = "test-key";
        marker = ready; state = "processing"; transferId = "original";
        old = { id: "original", status: "FAILED", externalReference: reference, failReason: "Falha ao processar a transferência." };
        history = [old]; confirmationStatus = "FAILED"; confirmationHttp = 200;
        retryStatus = "DONE"; retryHttp = 200; initialPost = false; initialHttp = 200;
        listingHttp = 200; listingHasMore = false; initialWithoutId = false;
        initialReason = "Ocorreu um erro desconhecido.";
        posts = 0; events = [];
        (notifyPayoutProblem as jest.Mock).mockImplementation(async () => { events.push("notice"); });
        (alarmUnnotifiedPayoutFailures as jest.Mock).mockImplementation(async () => { events.push("alarm-check"); });
        (query as jest.Mock).mockImplementation(async (sql: string, params: unknown[] = []) => {
            if (sql.includes("SELECT id, created_at, asaas_transfer_id")) {
                return { rows: state === "processing" ? [{ id: "payout-id", created_at: "2026-12-16T13:00:00Z", asaas_transfer_id: transferId, asaas_attempt: marker }] : [] };
            }
            if (sql.includes("jsonb_agg")) return { rows: [row] };
            if (sql.includes("SET asaas_attempt = $4")) {
                if (state !== "processing" || marker !== params[2] || transferId !== params[1]) return { rows: [] };
                marker = String(params[3]); transferId = null; events.push("claim");
                return { rows: [{ restaurant_id: "r", restaurant_name: "R", amount_cents: 9900, pix_address_key: "pix@example.com" }] };
            }
            if (sql.includes("paid_at = CASE WHEN $4 = 'paid'")) {
                if (state !== "processing" || marker !== params[2]) return { rows: [] };
                state = String(params[3]); transferId = params[1] as string | null;
                marker = String(params[2]).startsWith("retry-sent:") ? "retry-used" : null;
                return { rows: [{ restaurant_id: "r" }] };
            }
            if (sql.includes("SET status = 'failed'") && sql.includes("CASE WHEN")) {
                if (state !== "processing" || (params[2] != null && marker !== params[2])) return { rows: [] };
                state = "failed";
                if (params[2] != null) marker = null;
                transferId = transferId || (params[3] as string | null);
                return { rows: [{ id: "payout-id" }] };
            }
            if (sql.includes("SET status = 'paid'")) {
                state = "paid"; transferId = String(params[1]); return { rows: [] };
            }
            if (sql.includes("SET status = 'cancelled'")) {
                state = "cancelled"; transferId = String(params[1]); return { rows: [{ restaurant_id: "r" }] };
            }
            if (sql.includes("SET asaas_transfer_id = $2")) {
                if (state === "processing" && marker === params[2]) transferId = String(params[1]);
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
                    posts++;
                    const body = JSON.parse(request.write.mock.calls[0][0]);
                    expect(body.externalReference).toBe(reference);
                    expect(body.value).toBe(99);
                    expect(body.pixAddressKey).toBe("pix@example.com");
                    expect(body.pixAddressKeyType).toBe("EMAIL");
                    if (initialPost && posts === 1) {
                        events.push("initial");
                        statusCode = initialHttp;
                        if (statusCode === 200) {
                            history.push(old);
                            data = initialWithoutId ? { status: old.status, failReason: old.failReason } : old;
                        }
                    } else {
                        events.push("retry");
                        statusCode = retryHttp;
                        if (statusCode === 200) {
                            const transfer = { id: "second", status: retryStatus, externalReference: reference, failReason: "Falha no processamento." };
                            history.push(transfer); data = transfer;
                        }
                    }
                    if (statusCode !== 200) data = { errors: [{ description: initialReason }] };
                } else if (url.pathname.endsWith("/finance/balance")) data = { balance: 1000 };
                else if (url.pathname.endsWith("/transfers/original")) {
                    statusCode = confirmationHttp;
                    data = { ...old, status: confirmationStatus };
                } else if (url.pathname.endsWith("/transfers")) {
                    statusCode = listingHttp;
                    data = { data: history, hasMore: listingHasMore };
                }
                else throw Error("Unexpected request " + url.pathname);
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

    function prepareInitial() {
        initialPost = true; state = "unreserved"; transferId = null; history = [];
        (withTransaction as jest.Mock).mockImplementation(async cb => cb({ query: async (sql: string, params: unknown[]) => {
            if (sql.includes("FOR UPDATE")) return { rows: [{ id: "r" }] };
            if (sql.includes("jsonb_agg")) return { rows: [row] };
            if (sql.includes("INSERT INTO public.payouts")) {
                expect(params[9]).toBe(ready);
                marker = ready; state = "processing";
                return { rows: [{ id: "payout-id" }] };
            }
            throw Error("Unexpected reservation");
        } }));
        return { cutoffAt: new Date("2026-12-16T13:00:00Z"), discountPercent: 1, adjustToOnePercent: true };
    }

    it("sends a new automatic payout even when historical reconciliation would fail", async () => {
        const input = prepareInitial(); old.status = "DONE";
        const originalQuery = (query as jest.Mock).getMockImplementation()!;
        (query as jest.Mock).mockImplementation(async (sql: string, params?: unknown[]) => {
            if (sql.includes("SELECT id, created_at, asaas_transfer_id")) throw new Error("Asaas history unavailable");
            return originalQuery(sql, params);
        });
        const result = await sendPayouts({ ...input, automationRunId: "new-run" });
        expect(result.paidCount).toBe(1);
        expect(posts).toBe(1);
        expect(query).not.toHaveBeenCalledWith(expect.stringContaining("SELECT id, created_at, asaas_transfer_id"));
    });

    it("leaves a successful initial payout on the original reference with one POST", async () => {
        const input = prepareInitial(); old.status = "DONE";
        const result = await sendPayouts(input);
        expect(result.paidCount).toBe(1);
        expect(posts).toBe(1);
        expect(events).toEqual(["initial"]);
    });
    it("retries a definitively failed initial transfer once, before notification", async () => {
        const result = await sendPayouts(prepareInitial());
        expect(result.paidCount).toBe(1);
        expect(posts).toBe(2);
        expect(events).toEqual(["initial", "claim", "retry"]);
    });
    it("preserves original HTTP-error handling when no transfer ID is available", async () => {
        const input = prepareInitial(); initialHttp = 400;
        const result = await sendPayouts(input);
        expect(result.failedCount).toBe(1);
        expect(posts).toBe(1);
        expect(events).toEqual(["initial", "notice", "alarm-check"]);
        expect(marker).toBeNull();
    });
    it("recovers an initial HTTP error by exact reference and retries once after confirmation", async () => {
        const input = prepareInitial(); initialHttp = 400; history = [old];
        const result = await sendPayouts(input);
        expect(result.paidCount).toBe(1);
        expect(posts).toBe(2);
        expect(marker).toBe("retry-used");
        expect(events).toEqual(["initial", "claim", "retry"]);
    });
    it("recovers a terminal initial response missing the transfer ID", async () => {
        const input = prepareInitial(); initialWithoutId = true;
        const result = await sendPayouts(input);
        expect(result.paidCount).toBe(1);
        expect(posts).toBe(2);
        expect(marker).toBe("retry-used");
    });
    it.each(["other reference", "multiple matches", "pending", "done", "lookup error", "incomplete list", "confirmation error", "confirmation pending", "PIX error"])(
        "does not retry an initial HTTP error with %s", async scenario => {
            const input = prepareInitial(); initialHttp = 400; history = [old];
            if (scenario === "other reference") history = [{ ...old, externalReference: "other" }];
            if (scenario === "multiple matches") history.push({ ...old, id: "another" });
            if (scenario === "pending") old.status = "PENDING";
            if (scenario === "done") old.status = "DONE";
            if (scenario === "lookup error") listingHttp = 500;
            if (scenario === "incomplete list") listingHasMore = true;
            if (scenario === "confirmation error") confirmationHttp = 500;
            if (scenario === "confirmation pending") confirmationStatus = "PENDING";
            if (scenario === "PIX error") initialReason = "Chave PIX inválida.";
            const result = await sendPayouts(input);
            expect(result.failedCount).toBe(1);
            expect(posts).toBe(1);
            expect(marker).toBeNull();
            expect(events).toEqual(["initial", "notice", "alarm-check"]);
        }
    );
    it("does not overwrite a claimed retry when the retry response is uncertain", async () => {
        const input = prepareInitial(); initialHttp = 400; history = [old]; retryHttp = 500;
        const result = await sendPayouts(input);
        expect(result.processingCount).toBe(1);
        expect(posts).toBe(2);
        expect(marker).toBe(claimed);
        expect(events).toEqual(["initial", "claim", "retry"]);
    });
    it("reconciles a known transfer directly without querying history", async () => {
        marker = "retry-used"; old.status = "DONE"; confirmationStatus = "DONE"; listingHttp = 500;
        await reconcileProcessingPayouts();
        expect(state).toBe("paid");
        expect(posts).toBe(0);
        expect((https.request as jest.Mock).mock.calls.map(([url]) => url.pathname))
            .toEqual([expect.stringContaining("/transfers/original")]);
    });
    it("uses small history pages for unresolved references", async () => {
        marker = null; transferId = null; history = [];
        await reconcileProcessingPayouts();
        const calls = (https.request as jest.Mock).mock.calls;
        expect(calls).toHaveLength(1);
        expect(calls[0][0].searchParams.get("limit")).toBe("20");
        expect(calls[0][1].agent).toBe(false);
        expect(state).toBe("processing");
        expect(posts).toBe(0);
    });
    it("reconciles known transfers even if another payout's history lookup fails", async () => {
        marker = "retry-used"; old.status = "DONE"; confirmationStatus = "DONE"; listingHttp = 500;
        const originalQuery = (query as jest.Mock).getMockImplementation()!;
        (query as jest.Mock).mockImplementation(async (sql: string, params?: unknown[]) => {
            if (sql.includes("SELECT id, created_at, asaas_transfer_id")) {
                return { rows: [
                    { id: "unresolved", created_at: "2026-12-14T13:00:00Z", asaas_transfer_id: null, asaas_attempt: null },
                    { id: "payout-id", created_at: "2026-12-16T13:00:00Z", asaas_transfer_id: transferId, asaas_attempt: marker },
                ] };
            }
            return originalQuery(sql, params);
        });
        await expect(reconcileProcessingPayouts()).rejects.toThrow();
        expect(state).toBe("paid");
        expect(posts).toBe(0);
        expect(query).toHaveBeenCalledWith(expect.stringContaining("UPDATE public.payout_automation_runs"));
    });
    it("retries a failure discovered during reconciliation", async () => {
        await reconcileProcessingPayouts();
        await reconcileProcessingPayouts();
        expect(state).toBe("paid");
        expect(posts).toBe(1);
        expect(events).toEqual(["claim", "retry"]);
    });
    it("notifies and checks the existing alarm only after the retry fails", async () => {
        retryStatus = "FAILED";
        await reconcileProcessingPayouts();
        await reconcileProcessingPayouts();
        expect(state).toBe("cancelled");
        expect(posts).toBe(1);
        expect(events).toEqual(["claim", "retry", "notice", "alarm-check"]);
        expect(alarmUnnotifiedPayoutFailures).toHaveBeenCalledWith(["payout-id"]);
    });
    it.each(["Chave PIX inválida.", "Tipo de chave Pix incorreto."])("does not retry %s", async reason => {
        old.failReason = reason;
        await reconcileProcessingPayouts();
        expect(posts).toBe(0);
        expect(marker).toBeNull();
        expect(events).toEqual(["notice", "alarm-check"]);
    });
    it.each(["PENDING", "DONE", "BANK_PROCESSING"])("does not retry if Asaas reports %s", async status => {
        confirmationStatus = status;
        await reconcileProcessingPayouts();
        expect(state).toBe("processing");
        expect(posts).toBe(0);
        expect(events).toEqual([]);
    });
    it("does not retry when confirmation is unavailable", async () => {
        confirmationHttp = 500;
        await reconcileProcessingPayouts();
        expect(state).toBe("processing");
        expect(posts).toBe(0);
        expect(events).toEqual([]);
    });
    it("allows one concurrent automatic claim only", async () => {
        await Promise.all([reconcileProcessingPayouts(), reconcileProcessingPayouts()]);
        expect(posts).toBe(1);
        expect(state).toBe("paid");
        expect(events).toEqual(["claim", "retry"]);
    });
    it("never treats the first failed transfer as the outcome of an uncertain retry", async () => {
        retryHttp = 500;
        await reconcileProcessingPayouts();
        await reconcileProcessingPayouts();
        expect(state).toBe("processing");
        expect(marker).toBe(claimed);
        expect(posts).toBe(1);
        expect(events).toEqual(["claim", "retry"]);
        history.push({ id: "second", status: "FAILED", externalReference: reference });
        await reconcileProcessingPayouts();
        expect(state).toBe("cancelled");
        expect(posts).toBe(1);
        expect(events).toEqual(["claim", "retry", "notice", "alarm-check"]);
    });
    it("does not automatically retry existing or manually retried payouts", async () => {
        marker = null;
        await reconcileProcessingPayouts();
        expect(state).toBe("cancelled");
        expect(posts).toBe(0);
        expect(events).toEqual(["notice", "alarm-check"]);
    });
});
