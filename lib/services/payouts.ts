import { alarmUnnotifiedPayoutFailures, notifyPayoutProblem, notifyUpcomingPayoutPixProblem } from "@/lib/services/payoutNotifications";
import { getMercadoPagoPixPayment } from "@/lib/payments/mercadoPagoPix";
import { inferPixKeyType, type PixKeyType } from "@/lib/payments/pixKeyType";
import * as https from "node:https";
import type { PoolClient } from "pg";
import { setTimeout as delay } from "node:timers/promises";

import { query, withTransaction } from "@/lib/database/sql";
import { calculateOnePercentPayout, PAYOUT_MARGIN_MINUTES } from "@/lib/services/payoutSafety";
import { getPayoutPixProblem, PAYOUT_RETRY_CONFIRMATION_REQUIRED } from "@/lib/services/payoutAutomation";

const ASAAS_BASE_URL = (
    process.env.ASAAS_API_BASE_URL?.trim() || "https://api.asaas.com/v3"
).replace(/\/+$/, "");
const ASAAS_REQUEST_TIMEOUT_MS = 10_000;

export type { PixKeyType } from "@/lib/payments/pixKeyType";

type PayableRestaurant = {
    restaurant_id: string;
    restaurant_name: string;
    payment_info: string | null;
    payment_info_type: PixKeyType | null;
    gross_cents: number | string;
    pix_order_count: number | string;
    provider_fee_cents: number;
    payments: Array<{ id: string; payment_ref: string; total_cents: number }>;

};

export type PayoutRestaurantError = {
    restaurantId: string;
    restaurantName: string;
    orderId: string;
    paymentRef: string;
    grossCents: number;
    message: string;
};

type VerifiedPayables = {
    payables: PayableRestaurant[];
    validationErrors: PayoutRestaurantError[];
};

type AsaasTransfer = {
    id?: string;
    status?: string;
    externalReference?: string | null;
    failReason?: string | null;
};

// A previous transfer must be definitively unsuccessful before a second Pix is attempted.
export function isAsaasTransferSafeToRetry(
    transfer: AsaasTransfer,
    expectedTransferId: string,
    payoutId: string
): boolean {
    return transfer.id === expectedTransferId &&
        ["CANCELLED", "FAILED", "REFUSED"].includes(transfer.status || "") &&
        (!transfer.externalReference || transfer.externalReference === `imenu-payout-${payoutId}`);
}

export type PayoutPlanItem = {
    row: PayableRestaurant;
    grossCents: number;
    discountCents: number;
    payzuFeeCents: number;
    netCents: number;
    orderCount: number;
};

export type PayoutPlan = {
    cutoffAt: Date;
    payables: PayableRestaurant[];
    validationErrors: PayoutRestaurantError[];
    sendable: PayoutPlanItem[];
    grossCents: number;
    payzuFeeCents: number;
    discountCents: number;
    totalNetCents: number;
};

export type SendPayoutResult = {
    cutoffAt: string;
    discountPercent: number;
    adjustToOnePercent: boolean;
    paidCount: number;
    processingCount: number;
    failedCount: number;
    validationErrors: PayoutRestaurantError[];
    results: Array<{
        restaurantId: string;
        restaurantName: string;
        amountCents: number;
        status: "paid" | "processing" | "failed";
        message?: string;
    }>;
};

export class PayoutValidationError extends Error {
    status: number;
    details: Record<string, unknown>;

    constructor(
        message: string,
        status: number,
        details: Record<string, unknown> = {}
    ) {
        super(message);
        this.name = "PayoutValidationError";
        this.status = status;
        this.details = details;
    }
}

// Use a rolling margin instead of a fixed daily cutoff for confirmed Pix orders.
export function getPayoutCutoffAt(referenceAt: Date = new Date()): Date {
    return new Date(referenceAt.getTime() - PAYOUT_MARGIN_MINUTES * 60_000);
}

export function getAsaasApiKey(): string | null {
    return process.env.ASAAS_API_KEY?.trim() || null;
}

function parseJsonText(text: string): any {
    if (!text) return {};

    try {
        return JSON.parse(text);
    } catch {
        return { error: text };
    }
}

async function asaasRequest<T>(
    path: string,
    init: { method?: "GET" | "POST"; body?: string; freshConnection?: boolean } = {}
): Promise<T> {
    const apiKey = getAsaasApiKey();
    if (!apiKey) throw new Error("ASAAS_API_KEY não configurada.");

    const target = new URL(`${ASAAS_BASE_URL}${path}`);

    return new Promise((resolve, reject) => {
        const request = https.request(
            target,
            {
                method: init.method || "GET",
                headers: {
                    accept: "application/json",
                    access_token: apiKey,
                    "user-agent": "iMenu/1.0",
                    ...(init.body
                        ? {
                              "content-type": "application/json",
                              "content-length": Buffer.byteLength(init.body),
                          }
                        : {}),
                },
                timeout: ASAAS_REQUEST_TIMEOUT_MS,
                ...(init.freshConnection ? { agent: false } : {}),
            },
            (response) => {
                const chunks: Buffer[] = [];

                response.on("data", (chunk) => {
                    chunks.push(
                        Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)
                    );
                });
                response.on("error", reject);
                response.on("end", () => {
                    const status = response.statusCode ?? 500;
                    const payload = parseJsonText(
                        Buffer.concat(chunks).toString("utf8")
                    );

                    if (status < 200 || status >= 300) {
                        const message =
                            payload?.errors?.[0]?.description ||
                            payload?.error ||
                            `Asaas retornou HTTP ${status}.`;
                        reject(Object.assign(new Error(message), { status }));
                        return;
                    }

                    resolve(payload as T);
                });
            }
        );

        request.on("timeout", () => {
            request.destroy(new Error("Tempo limite excedido ao chamar Asaas."));
        });
        request.on("error", reject);
        if (init.body) request.write(init.body);
        request.end();
    });
}

function normalizePixKey(value: string, type: PixKeyType): string {
    const raw = value.trim();
    if (type === "EMAIL" || type === "EVP") return raw;

    let digits = raw.replace(/\D/g, "");
    if (type === "PHONE" && digits.length === 13 && digits.startsWith("55")) {
        digits = digits.slice(2);
    }
    return digits;
}

async function getPayableRows(
    cutoffAt: Date,
    options: { retryPayoutId?: string; restaurantId?: string } = {},
    read: (sql: string, params: unknown[]) => Promise<{ rows: PayableRestaurant[] }> = query<PayableRestaurant>
): Promise<PayableRestaurant[]> {
    const { rows } = await read(
        `
        WITH last_payout AS (
            SELECT restaurant_id, MAX(created_at) AS last_created_at
            FROM public.payouts
            WHERE ($2::uuid IS NULL OR (id <> $2::uuid AND created_at < $1::timestamptz))
            GROUP BY restaurant_id
        )
        SELECT
            r.id AS restaurant_id,
            COALESCE(r.name, 'Restaurante') AS restaurant_name,
            r.payment_info,
            r.payment_info_type,
            COALESCE(SUM(o.total_cents), 0)::bigint AS gross_cents,
            COUNT(*)::bigint AS pix_order_count,
            jsonb_agg(jsonb_build_object('id', o.id, 'payment_ref', o.payment_ref, 'total_cents', o.total_cents)) AS payments
        FROM public.restaurants r
        LEFT JOIN last_payout lp ON lp.restaurant_id = r.id
        JOIN public.orders o
          ON o.restaurant_id = r.id
         AND ($3::uuid IS NULL OR o.restaurant_id = $3::uuid)
         AND o.payment_method = 'pix'
         AND o.payment_ref IS NOT NULL
         AND o.status IN ('paid', 'preparing', 'delivering', 'done')
         AND GREATEST(o.created_at, COALESCE(o.payment_paid_at, o.created_at)) > COALESCE(lp.last_created_at, '-infinity'::timestamptz)
         AND GREATEST(o.created_at, COALESCE(o.payment_paid_at, o.created_at)) <= $1
        GROUP BY r.id, r.name, r.payment_info, r.payment_info_type
        HAVING COALESCE(SUM(o.total_cents), 0) > 0
        ORDER BY gross_cents DESC, restaurant_name ASC
        `,
        [cutoffAt.toISOString(), options.retryPayoutId || null, options.restaurantId || null]
    );

    return rows;
}

// Serialize new payout reservations with manual settlement using the restaurant row.
export async function withPayoutReservation<T>(
    row: PayableRestaurant,
    cutoffAt: Date,
    reserve: (client: PoolClient) => Promise<T>
): Promise<T | null> {
    return withTransaction(async client => {
        const restaurant = await client.query(
            "SELECT id FROM public.restaurants WHERE id = $1 FOR UPDATE",
            [row.restaurant_id]
        );
        if (!restaurant.rows.length) return null;

        // Recheck the previously verified orders after acquiring the lock.
        // Keep provider requests outside the transaction.
        const [current] = await getPayableRows(cutoffAt, { restaurantId: row.restaurant_id },
            (sql, params) => client.query<PayableRestaurant>(sql, params));
        if (!current || current.payment_info !== row.payment_info ||
            current.payment_info_type !== row.payment_info_type || !row.payments.length ||
            current.payments.length !== row.payments.length) return null;
        const eligible = new Map(current.payments.map(payment => [payment.id, payment]));
        if (!row.payments.every(payment => {
            const match = eligible.get(payment.id);
            return match?.payment_ref === payment.payment_ref &&
                Number(match.total_cents) === Number(payment.total_cents);
        })) return null;

        return reserve(client);
    });
}

// Use the same local eligibility and payout boundaries as the daily run.
export async function hasDuePayouts(cutoffAt: Date): Promise<boolean> {
    return (await getPayableRows(cutoffAt)).length > 0;
}

async function getPayables(
    cutoffAt: Date,
    options: { retryPayoutId?: string; restaurantId?: string } = {}
): Promise<VerifiedPayables> {
    const rows = await getPayableRows(cutoffAt, options);

    // A payout advances the entire restaurant's cutoff. Never reserve a partially verified batch.
    const payables: PayableRestaurant[] = [];
    const validationErrors: PayoutRestaurantError[] = [];
    for (const row of rows) {
        const verifiedPayments: PayableRestaurant["payments"] = [];
        let grossCents = 0;
        let feeCents = 0;
        for (let offset = 0; offset < row.payments.length; offset += 5) {
            const orders = row.payments.slice(offset, offset + 5);
            const fees = await Promise.allSettled(orders.map(async order => {
                if (!/^\d+$/.test(order.payment_ref)) {
                    throw new Error(`Pagamento ${order.payment_ref} não pertence ao Mercado Pago.`);
                }
                let payment;
                try {
                    payment = await getMercadoPagoPixPayment({ id: order.payment_ref });
                } catch (error) {
                    throw new Error(`Consulta Mercado Pago ${order.payment_ref}: ${error instanceof Error ? error.message : "erro desconhecido"}`);
                }
                if (!payment || payment.id !== order.payment_ref ||
                    payment.externalReference !== order.id ||
                    payment.paymentMethodId !== "pix" ||
                    Math.round(payment.amount * 100) !== Number(order.total_cents)) {
                    throw new Error(`Pagamento Mercado Pago ${order.payment_ref} não corresponde ao pedido.`);
                }
                if (payment.status !== "approved") {
                    throw new Error(`Pagamento Mercado Pago ${order.payment_ref} não aprovado (${payment.status}).`);
                }
                if (payment.feeCents === null) {
                    throw new Error(`Não foi possível confirmar a taxa do pagamento Mercado Pago ${order.payment_ref}.`);
                }
                return payment.feeCents;
            }));
            for (let index = 0; index < orders.length; index += 1) {
                const order = orders[index];
                const fee = fees[index];
                if (fee.status === "fulfilled") {
                    verifiedPayments.push(order);
                    grossCents += Number(order.total_cents);
                    feeCents += fee.value;
                } else {
                    validationErrors.push({
                        restaurantId: row.restaurant_id,
                        restaurantName: row.restaurant_name,
                        orderId: order.id,
                        paymentRef: order.payment_ref,
                        grossCents: Number(order.total_cents) || 0,
                        message: (fee.reason instanceof Error ? fee.reason.message : "Não foi possível validar o pagamento.") +
                            " Repasse do restaurante pendente até a validação de todos os pedidos.",
                    });
                }
            }
        }
        if (grossCents > 0 && verifiedPayments.length === row.payments.length) {
            payables.push({
                ...row,
                gross_cents: grossCents,
                pix_order_count: verifiedPayments.length,
                provider_fee_cents: feeCents,
                payments: verifiedPayments,
            });
        }
    }

    return { payables, validationErrors };
}

const PIX_KEY_FORMATS: Record<PixKeyType, RegExp> = {
    CPF: /^(?:\d{11}|\d{3}\.\d{3}\.\d{3}-\d{2})$/,
    CNPJ: /^(?:\d{14}|\d{2}\.\d{3}\.\d{3}\/\d{4}-\d{2})$/,
    EMAIL: /^[^\s@]+@[^\s@]+\.[^\s@]+$/,
    PHONE: /^(?:(?:\+55[ -]?)?(?:\(\d{2}\)|\d{2})[ -]?\d{4,5}-?\d{4}|55\d{10,11})$/,
    EVP: /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i,
};

function getPixLookupParams(row: PayableRestaurant): URLSearchParams | null {
    const type = row.payment_info_type;
    const storedKey = row.payment_info?.trim();
    if (!type || !storedKey || !Object.hasOwn(PIX_KEY_FORMATS, type) || !PIX_KEY_FORMATS[type].test(storedKey)) {
        return null;
    }
    let key = normalizePixKey(storedKey, type);
    if (type === "PHONE") {
        key = "+55" + (key.length === 12 ? key.slice(2) : key);
    }
    return new URLSearchParams({ type, key });
}

function asaasRejectedPixKey(error: unknown): boolean {
    if (!(error instanceof Error) || !("status" in error) || error.status !== 400) return false;
    const message = error.message.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
    return /chave (?:pix|de enderecamento)(?: informada)? (?:nao (?:foi )?(?:encontrada|cadastrada|localizada)|(?:e )?invalida)/.test(message);
}

export async function warnAboutUpcomingPayoutPix(now = new Date()) {
    // Check payments already confirmed before today's payout cutoff.
    const { payables, validationErrors } = await getPayables(now);
    const day = new Intl.DateTimeFormat("sv-SE", { timeZone: "America/Sao_Paulo" }).format(now);
    const lookup = new Map<string, { row: PayableRestaurant; detectedType: PixKeyType | null }[]>();
    let invalid = 0;
    let sent = 0;

    for (const row of payables) {
        // The store's automatic option is saved without a Pix type.
        const detectedType = !row.payment_info_type ? inferPixKeyType(row.payment_info ?? "") : null;
        const params = getPixLookupParams(detectedType ? { ...row, payment_info_type: detectedType } : row);
        if (!params) {
            invalid++;
            if (await notifyUpcomingPayoutPixProblem(row.restaurant_id, day)) sent++;
            continue;
        }
        const path = `/pix/addressKeys/external?${params}`;
        const candidates = lookup.get(path) ?? [];
        candidates.push({ row, detectedType });
        lookup.set(path, candidates);
    }

    let remaining = 0;
    let checked = 0;
    if (lookup.size) {
        try {
            const bucket = await asaasRequest<{ remaining?: number }>("/pix/tokenBucket/addressKey");
            remaining = bucket.remaining ?? 0;
        } catch {
            console.warn("[PAYOUT_PIX_WARNING] Não foi possível consultar o saldo de consultas Pix.");
        }
    }
    for (const [path, candidates] of lookup) {
        // Asaas allows five lookups a minute and can charge 15 tokens for a rejected key.
        if (remaining < 15) break;
        if (checked > 0) await delay(15_000);

        let rejected = false;
        try {
            const resolved = await asaasRequest<{ key?: string }>(path);
            if (!resolved.key) break;
            remaining--;
        } catch (error) {
            if (!asaasRejectedPixKey(error)) break;
            remaining -= 15;
            rejected = true;
        }

        for (const { row, detectedType } of candidates) {
            if (rejected) {
                invalid++;
                if (await notifyUpcomingPayoutPixProblem(row.restaurant_id, day)) sent++;
            } else if (detectedType) {
                await query(
                    `UPDATE public.restaurants SET payment_info_type = $3, updated_at = NOW()
                     WHERE id = $1 AND payment_info = $2 AND NULLIF(payment_info_type, '') IS NULL`,
                    [row.restaurant_id, row.payment_info, detectedType],
                );
            }
        }
        checked++;
    }

    return {
        eligible: payables.length,
        invalid,
        sent,
        uncheckedKeys: lookup.size - checked,
        unverifiedPayments: validationErrors.length,
    };
}

type WaitingPayableRestaurant = Pick<
    PayableRestaurant,
    "restaurant_id" | "restaurant_name" | "payment_info" | "payment_info_type"
> & {
    waiting_gross_cents: number | string;
    next_eligible_at: string;
};

async function getWaitingPayables(cutoffAt: Date): Promise<WaitingPayableRestaurant[]> {
    const { rows } = await query<WaitingPayableRestaurant>(
        `
        WITH last_payout AS (
            SELECT restaurant_id, MAX(created_at) AS last_created_at
            FROM public.payouts
            GROUP BY restaurant_id
        )
        SELECT
            r.id AS restaurant_id,
            COALESCE(r.name, 'Restaurante') AS restaurant_name,
            r.payment_info,
            r.payment_info_type,
            SUM(o.total_cents)::bigint AS waiting_gross_cents,
            MIN(GREATEST(o.created_at, COALESCE(o.payment_paid_at, o.created_at)))
                + INTERVAL '90 minutes' AS next_eligible_at
        FROM public.restaurants r
        LEFT JOIN last_payout lp ON lp.restaurant_id = r.id
        JOIN public.orders o
          ON o.restaurant_id = r.id
         AND o.payment_method = 'pix'
         AND o.payment_ref IS NOT NULL
         AND o.status IN ('paid', 'preparing', 'delivering', 'done')
         AND GREATEST(o.created_at, COALESCE(o.payment_paid_at, o.created_at))
             > COALESCE(lp.last_created_at, '-infinity'::timestamptz)
         AND GREATEST(o.created_at, COALESCE(o.payment_paid_at, o.created_at)) > $1
        GROUP BY r.id, r.name, r.payment_info, r.payment_info_type
        HAVING SUM(o.total_cents) > 0
        `,
        [cutoffAt.toISOString()]
    );
    return rows;
}

export async function getAsaasBalance(): Promise<number> {
    const payload = await asaasRequest<{ balance?: number }>("/finance/balance");
    const value = Number(payload.balance);
    if (!Number.isFinite(value)) throw new Error("Saldo inválido retornado pelo Asaas.");
    return Math.round(value * 100);
}

async function listRecentTransfers(fromDate: string, requireComplete = false, pageSize = 100): Promise<AsaasTransfer[]> {
    const transfers: AsaasTransfer[] = [];
    let offset = 0;

    for (let page = 0; page < Math.ceil(1000 / pageSize); page += 1) {
        const params = new URLSearchParams({
            "dateCreated[ge]": fromDate,
            limit: String(pageSize),
            offset: String(offset),
        });
        const payload = await asaasRequest<{
            data?: AsaasTransfer[];
            hasMore?: boolean;
        }>(`/transfers?${params.toString()}`, { freshConnection: pageSize < 100 });

        if (requireComplete && (!Array.isArray(payload.data) || typeof payload.hasMore !== "boolean")) {
            throw new Error("Listagem de transferências incompleta.");
        }
        transfers.push(...(Array.isArray(payload.data) ? payload.data : []));
        if (!payload.hasMore) return transfers;
        offset += pageSize;
    }

    if (requireComplete) throw new Error("Limite da listagem de transferências atingido.");
    return transfers;
}

async function findInitialPayoutTransfer(payoutId: string): Promise<AsaasTransfer | undefined> {
    try {
        // The reservation cutoff can predate submission. Search from yesterday,
        // using Asaas's documented date filter, then compare the exact reference.
        const since = new Date(Date.now() - 86_400_000).toISOString().slice(0, 10);
        const matches = (await listRecentTransfers(since, true))
            .filter(transfer => transfer.externalReference === `imenu-payout-${payoutId}`);
        return matches.length === 1 && matches[0].id ? matches[0] : undefined;
    } catch {
        // A failed or incomplete lookup is not proof that a transfer failed.
        return undefined;
    }
}

async function syncAutomationRuns(): Promise<void> {
    await query(
        `
        WITH counts AS (
            SELECT
                automation_run_id,
                COUNT(*) FILTER (WHERE status = 'paid')::integer AS paid_count,
                COUNT(*) FILTER (WHERE status = 'processing')::integer AS processing_count,
                COUNT(*) FILTER (WHERE status NOT IN ('paid', 'processing'))::integer AS failed_count
            FROM public.payouts
            WHERE automation_run_id IS NOT NULL
            GROUP BY automation_run_id
        )
        UPDATE public.payout_automation_runs run
        SET
            paid_count = counts.paid_count,
            processing_count = counts.processing_count,
            failed_count = counts.failed_count,
            payout_step_status = CASE
                WHEN counts.processing_count > 0 THEN 'processing'
                WHEN counts.failed_count > 0 THEN 'failed'
                ELSE 'completed'
            END,
            status = CASE
                WHEN counts.processing_count > 0 THEN 'processing'
                WHEN counts.failed_count > 0 AND counts.paid_count > 0 THEN 'partial'
                WHEN counts.failed_count > 0 THEN 'failed'
                WHEN run.error_message IS NOT NULL THEN 'partial'
                WHEN counts.paid_count < run.restaurant_count THEN 'partial'
                ELSE 'completed'
            END,
            finished_at = CASE
                WHEN counts.processing_count = 0 THEN COALESCE(run.finished_at, NOW())
                ELSE NULL
            END,
            updated_at = NOW()
        FROM counts
        WHERE run.id = counts.automation_run_id
          AND run.comparison_step_status = 'completed'
        `
    );
}

export type FailedRecentPendingPayout = {
    id: string;
    restaurant_id: string;
    restaurant_name: string;
    amount_cents: number | string;
    created_at: string | Date;
};

export async function failRecentPendingPayouts(): Promise<
    FailedRecentPendingPayout[]
> {
    const { rows } = await query<FailedRecentPendingPayout>(
        `
        UPDATE public.payouts p
        SET status = 'failed'
        FROM public.restaurants r
        WHERE p.restaurant_id = r.id
          AND p.status = 'pending'
          AND p.created_at >= NOW() - INTERVAL '3 days'
        RETURNING
            p.id,
            p.restaurant_id,
            COALESCE(r.name, 'Restaurante') AS restaurant_name,
            p.amount_cents,
            p.created_at
        `
    );

    return rows;
}

export async function reconcileProcessingPayouts(): Promise<void> {
    if (!getAsaasApiKey()) return;

    const { rows } = await query<{ id: string; created_at: string | Date; asaas_transfer_id: string | null; asaas_attempt: string | null }>(
        `
        SELECT id, created_at, asaas_transfer_id, asaas_attempt
        FROM public.payouts
        WHERE status = 'processing'
        ORDER BY created_at ASC
        LIMIT 200
        `
    );

    const failedPayoutIds: string[] = [];
    let historyError: unknown;
    if (rows.length > 0) {
        const direct = new Map<string, AsaasTransfer>();
        // Retry markers still require the existing reference-wide checks.
        const known = rows.filter(payout => payout.asaas_transfer_id &&
            !payout.asaas_attempt?.startsWith(RETRY_READY) &&
            !payout.asaas_attempt?.startsWith(RETRY_SENT));
        for (let i = 0; i < known.length; i += 5) {
            await Promise.all(known.slice(i, i + 5).map(async payout => {
                try {
                    const transfer = await asaasRequest<AsaasTransfer>(
                        `/transfers/${encodeURIComponent(payout.asaas_transfer_id!)}`,
                        { freshConnection: true }
                    );
                    if (transfer.id === payout.asaas_transfer_id && transfer.status &&
                        transfer.externalReference === `imenu-payout-${payout.id}`) {
                        direct.set(payout.id, transfer);
                    }
                } catch {
                    // Fall back to the reference history; absence is not a failure.
                }
            }));
        }

        const remaining = rows.filter(payout => !direct.has(payout.id));
        const byReference = new Map<string, AsaasTransfer[]>();
        if (remaining.length > 0) {
            const oldest = new Date(remaining[0].created_at);
            oldest.setDate(oldest.getDate() - 1);
            const fromDate = oldest.toISOString().slice(0, 10);
            try {
                // Smaller pages avoid the expensive bulk response while keeping
                // the same history window and 1,000-transfer search capacity.
                const transfers = await listRecentTransfers(fromDate, true, 20);
                for (const transfer of transfers) {
                    if (!transfer.externalReference) continue;
                    const existing = byReference.get(transfer.externalReference) || [];
                    existing.push(transfer);
                    byReference.set(transfer.externalReference, existing);
                }
            } catch (error) {
                historyError = error;
            }
        }

        for (const payout of rows) {
            const confirmed = direct.get(payout.id);
            const matches = confirmed ? [confirmed] : byReference.get(`imenu-payout-${payout.id}`) || [];
            // During an automatic retry, the original failed transfer must never
            // be interpreted as the outcome of the new transfer.
            if (payout.asaas_attempt?.startsWith(RETRY_SENT)) {
                const originalId = payout.asaas_attempt.slice(RETRY_SENT.length);
                const candidates = matches.filter(item => item.id && item.id !== originalId);
                if (candidates.length !== 1 ||
                    (payout.asaas_transfer_id && candidates[0].id !== payout.asaas_transfer_id)) continue;
                const outcome = await finishAutomaticRetry(payout.id, payout.asaas_attempt, candidates[0]);
                if (outcome.status === "failed") failedPayoutIds.push(payout.id);
                continue;
            }
            // A retried payout can have several Asaas transfers with the same externalReference.
            // Prefer its recorded transfer ID, never an older cancelled attempt.
            const transfer = matches.find((item) => payout.asaas_transfer_id && item.id === payout.asaas_transfer_id) ||
                matches.find((item) => !["CANCELLED", "FAILED", "REFUSED"].includes(item.status || "")) ||
                matches[0];
            if (!transfer?.status) continue;

            if (transfer.status === "DONE") {
                await query(
                    `UPDATE public.payouts SET status = 'paid', paid_at = NOW(), asaas_transfer_id = COALESCE(asaas_transfer_id, $2)
                     WHERE id = $1 AND status = 'processing' AND asaas_attempt IS NOT DISTINCT FROM $3`,
                    [payout.id, transfer.id || null, payout.asaas_attempt ?? null]
                );
            } else if (["CANCELLED", "FAILED", "REFUSED"].includes(transfer.status)) {
                if (payout.asaas_attempt?.startsWith(RETRY_READY)) {
                    if (matches.length !== 1 || (payout.asaas_transfer_id && transfer.id !== payout.asaas_transfer_id)) continue;
                    const outcome = await retryConfirmedPayoutFailure(payout.id, payout.asaas_attempt, transfer);
                    if (outcome.status === "failed") failedPayoutIds.push(payout.id);
                    continue;
                }
                const { rows: cancelled } = await query<{ restaurant_id: string }>(
                    `UPDATE public.payouts SET status = 'cancelled', asaas_transfer_id = COALESCE(asaas_transfer_id, $2), failure_reason=$3
                     WHERE id = $1 AND status = 'processing' RETURNING restaurant_id`,
                    [payout.id, transfer.id || null, transfer.failReason || 'Transferência cancelada pelo Asaas.']
                );
                if (cancelled[0]) {
                    await notifyPayoutProblem(cancelled[0].restaurant_id, "failed");
                    failedPayoutIds.push(payout.id);
                }
            }
        }
    }

    if (failedPayoutIds.length > 0) await alarmUnnotifiedPayoutFailures(failedPayoutIds);
    await syncAutomationRuns();
    if (historyError) throw historyError;
}

export async function createPayoutPlan(input: {
    cutoffAt: Date;
    discountPercent?: number;
    adjustToOnePercent: boolean;
    amountOverrides?: Record<string, unknown>;
    restaurantIds?: string[];
}): Promise<PayoutPlan> {
    const discountPercent = input.discountPercent ?? 0.75;
    const amountOverrides = input.amountOverrides || {};
    const restaurantIds = input.restaurantIds
        ? new Set(input.restaurantIds)
        : null;
    const verified = await getPayables(input.cutoffAt);
    const payables = verified.payables.filter(
        (row) => !restaurantIds || restaurantIds.has(row.restaurant_id)
    );
    const validationErrors = verified.validationErrors.filter(
        (error) => !restaurantIds || restaurantIds.has(error.restaurantId)
    );
    const knownRestaurantIds = new Set([
        ...payables.map((row) => row.restaurant_id),
        ...validationErrors.map((error) => error.restaurantId),
    ]);
    if (restaurantIds && [...restaurantIds].some((id) => !knownRestaurantIds.has(id))) {
        throw new PayoutValidationError(
            "Um ou mais restaurantes ainda não têm pedidos elegíveis após a margem de 1h30. Atualize a lista.",
            409
        );
    }
    const sendable = payables
        .filter((row) => !getPayoutPixProblem(row))
        .map((row) => {
            const grossCents = Number(row.gross_cents) || 0;
            const orderCount = Number(row.pix_order_count) || 0;
            const onePercentValues = calculateOnePercentPayout(
                grossCents,
                row.provider_fee_cents
            );
            const payzuFeeCents = onePercentValues.payzuFeeCents;
            const discountCents = input.adjustToOnePercent
                ? onePercentValues.discountCents
                : Math.round(grossCents * (discountPercent / 100)) -
                  payzuFeeCents;
            const calculatedNetCents = input.adjustToOnePercent
                ? onePercentValues.netCents
                : Math.max(
                      0,
                      grossCents - payzuFeeCents - discountCents
                  );
            const requestedAmount = amountOverrides[row.restaurant_id];
            const netCents =
                requestedAmount === undefined
                    ? calculatedNetCents
                    : Math.round(Number(requestedAmount));

            return {
                row,
                grossCents,
                discountCents,
                payzuFeeCents,
                netCents,
                orderCount,
            };
        });

    return {
        cutoffAt: input.cutoffAt,
        payables,
        validationErrors,
        sendable,
        grossCents: sendable.reduce((sum, item) => sum + item.grossCents, 0),
        payzuFeeCents: sendable.reduce((sum, item) => sum + item.payzuFeeCents, 0),
        discountCents: sendable.reduce((sum, item) => sum + item.discountCents, 0),
        totalNetCents: sendable.reduce((sum, item) => sum + item.netCents, 0),
    };
}

// Only newly reserved payouts are eligible. The original PIX key/type and amount are
// reused, and a persisted claim prevents a second automatic submission.
const RETRY_READY = "retry-ready:";
const RETRY_SENT = "retry-sent:";

type AutomaticRetryResult = { status: "paid" | "processing" | "failed"; message?: string };

function isPixKeyOrTypeError(reason: string): boolean {
    const normalized = reason.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
    return /chave\s*(?:do\s*)?pix|pix\s*(?:address\s*)?key|pixaddresskey|tipo\s+(?:de|da|do)\s+(?:chave|pix)|chave\s+(?:invalida|incorreta|nao encontrada|nao cadastrada)/.test(normalized);
}

async function finishAutomaticRetry(payoutId: string, marker: string, transfer: AsaasTransfer): Promise<AutomaticRetryResult> {
    const paid = transfer.status === "DONE";
    const failed = ["CANCELLED", "FAILED", "REFUSED"].includes(transfer.status || "");
    if (!paid && !failed) {
        if (transfer.id) await query(
            `UPDATE public.payouts SET asaas_transfer_id = $2 WHERE id = $1 AND status = 'processing' AND asaas_attempt = $3`,
            [payoutId, transfer.id, marker]
        );
        return { status: "processing" };
    }
    const reason = transfer.failReason || "Transferência cancelada pelo Asaas.";
    const updated = await query<{ restaurant_id: string }>(
        `UPDATE public.payouts SET status = $4, asaas_transfer_id = $2,
            paid_at = CASE WHEN $4 = 'paid' THEN NOW() ELSE paid_at END,
            failure_reason = $5,
            asaas_attempt = CASE WHEN $3 LIKE 'retry-sent:%' THEN 'retry-used' ELSE NULL END
         WHERE id = $1 AND status = 'processing' AND asaas_attempt = $3
         RETURNING restaurant_id`,
        [payoutId, transfer.id || null, marker, paid ? "paid" : "cancelled", paid ? null : reason]
    );
    if (!updated.rows[0]) return { status: "processing" };
    if (failed) await notifyPayoutProblem(updated.rows[0].restaurant_id, "failed");
    return paid ? { status: "paid" } : { status: "failed", message: reason };
}

async function retryConfirmedPayoutFailure(
    payoutId: string, marker: string, transfer: AsaasTransfer
): Promise<AutomaticRetryResult> {
    const pending: AutomaticRetryResult = { status: "processing", message: "Aguardando confirmação do Asaas." };
    // A terminal transfer with a PIX key/type error is never retried.
    if (isPixKeyOrTypeError(transfer.failReason || "") || !transfer.id) {
        return finishAutomaticRetry(payoutId, marker, transfer);
    }
    const originalId = transfer.id;
    const reference = `imenu-payout-${payoutId}`;
    const keyType = marker.slice(RETRY_READY.length) as PixKeyType;
    if (!["CPF", "CNPJ", "EMAIL", "PHONE", "EVP"].includes(keyType)) return pending;

    // Save the original transfer ID and verify the failure directly with Asaas.
    // No transfer is submitted after an inconclusive lookup.
    try {
        await query(
            `UPDATE public.payouts SET asaas_transfer_id = $2 WHERE id = $1 AND status = 'processing'
             AND asaas_attempt = $3 AND (asaas_transfer_id IS NULL OR asaas_transfer_id = $2)`,
            [payoutId, originalId, marker]
        );
        const confirmed = await asaasRequest<AsaasTransfer>(`/transfers/${encodeURIComponent(originalId)}`);
        if (!isAsaasTransferSafeToRetry(confirmed, originalId, payoutId) ||
            confirmed.externalReference !== reference) return pending;
        if (isPixKeyOrTypeError(confirmed.failReason || "")) {
            return finishAutomaticRetry(payoutId, marker, confirmed);
        }

        const retryMarker = RETRY_SENT + originalId;
        // Only one worker can consume the original attempt. Manual retries require
        // a terminal database status, so they cannot race this processing payout.
        const claimed = await query<{ restaurant_id: string; restaurant_name: string; amount_cents: number; pix_address_key: string }>(
            `UPDATE public.payouts p SET asaas_attempt = $4, asaas_transfer_id = NULL
             FROM public.restaurants r
             WHERE p.id = $1 AND p.restaurant_id = r.id AND p.status = 'processing'
               AND p.asaas_attempt = $3 AND p.asaas_transfer_id = $2 AND p.pix_address_key IS NOT NULL
             RETURNING p.restaurant_id, COALESCE(r.name, 'Restaurante') AS restaurant_name,
                       p.amount_cents, p.pix_address_key`,
            [payoutId, originalId, marker, retryMarker]
        );
        const payout = claimed.rows[0];
        if (!payout) return pending;
        let retry: AsaasTransfer;
        try {
            retry = await asaasRequest<AsaasTransfer>("/transfers", {
                method: "POST",
                body: JSON.stringify({
                    value: Number(payout.amount_cents) / 100,
                    operationType: "PIX",
                    pixAddressKey: payout.pix_address_key,
                    pixAddressKeyType: keyType,
                    description: `Repasse iMenu - ${payout.restaurant_name}`.slice(0, 140),
                    externalReference: reference,
                }),
            });
        } catch (error) {
            // A missing response/ID does not prove that the retry was rejected.
            // Never resubmit it; reconciliation may discover the new transfer.
            const reason = error instanceof Error ? error.message : "Falha ao enviar PIX.";
            const status = (error as { status?: number } | null)?.status;
            if (status === 400 && isPixKeyOrTypeError(reason)) {
                return finishAutomaticRetry(payoutId, retryMarker, { id: originalId, status: "FAILED", failReason: reason });
            }
            return pending;
        }
        if (!retry.id || retry.id === originalId || (retry.externalReference && retry.externalReference !== reference)) return pending;
        return finishAutomaticRetry(payoutId, retryMarker, retry);
    } catch {
        // The claim may already have succeeded. Never fall through to another send.
        return pending;
    }
}

async function sendPayoutTransfer(input: {
    payoutId: string;
    restaurantId: string;
    restaurantName: string;
    amountCents: number;
    pixKey: string;
    keyType: PixKeyType;
    automaticRetryMarker?: string;
}): Promise<SendPayoutResult["results"][number]> {
    let initialRequestFailed = true;
    try {
        const transfer = await asaasRequest<AsaasTransfer>("/transfers", {
            method: "POST",
            body: JSON.stringify({
                value: input.amountCents / 100,
                operationType: "PIX",
                pixAddressKey: input.pixKey,
                pixAddressKeyType: input.keyType,
                description: `Repasse iMenu - ${input.restaurantName}`.slice(0, 140),
                externalReference: `imenu-payout-${input.payoutId}`,
            }),
        });

        initialRequestFailed = false;
        if (["CANCELLED", "FAILED", "REFUSED"].includes(transfer.status || "")) {
            if (input.automaticRetryMarker) {
                const marker = input.automaticRetryMarker;
                let outcome: AutomaticRetryResult;
                if (!transfer.id && !isPixKeyOrTypeError(transfer.failReason || "")) {
                    const found = await findInitialPayoutTransfer(input.payoutId);
                    if (found?.id && isAsaasTransferSafeToRetry(found, found.id, input.payoutId)) {
                        outcome = await retryConfirmedPayoutFailure(input.payoutId, marker, found);
                        // Preserve the original terminal failure if confirmation failed
                        // before a retry was claimed. The marker guard protects a claimed retry.
                        if (outcome.status === "processing") {
                            outcome = await finishAutomaticRetry(input.payoutId, marker, { ...transfer, id: found.id });
                        }
                    } else {
                        outcome = await finishAutomaticRetry(input.payoutId, marker, { ...transfer, id: found?.id });
                    }
                } else {
                    outcome = await retryConfirmedPayoutFailure(input.payoutId, marker, transfer);
                }
                return { restaurantId: input.restaurantId, restaurantName: input.restaurantName,
                    amountCents: input.amountCents, ...outcome };
            }
            await query(
                `UPDATE public.payouts SET status = 'cancelled', asaas_transfer_id = $2, failure_reason=$3 WHERE id = $1 AND status = 'processing'`,
                [input.payoutId, transfer.id || null, transfer.failReason || 'Transferência cancelada pelo Asaas.']
            );
            await notifyPayoutProblem(input.restaurantId, "failed");
            return {
                restaurantId: input.restaurantId,
                restaurantName: input.restaurantName,
                amountCents: input.amountCents,
                status: "failed",
                message: transfer.failReason || "Transferência cancelada pelo Asaas.",
            };
        }

        if (transfer.status === "DONE") {
            await query(
                `UPDATE public.payouts SET status = 'paid', paid_at = NOW(), asaas_transfer_id = $2 WHERE id = $1
                 AND ($3::text IS NULL OR asaas_attempt = $3)`,
                [input.payoutId, transfer.id || null, input.automaticRetryMarker || null]
            );
            return {
                restaurantId: input.restaurantId,
                restaurantName: input.restaurantName,
                amountCents: input.amountCents,
                status: "paid",
            };
        }

        await query(
            `UPDATE public.payouts SET asaas_transfer_id = $2 WHERE id = $1 AND ($3::text IS NULL OR asaas_attempt = $3)`,
            [input.payoutId, transfer.id || null, input.automaticRetryMarker || null]
        );
        return {
            restaurantId: input.restaurantId,
            restaurantName: input.restaurantName,
            amountCents: input.amountCents,
            status: "processing",
            message: "Transferência aceita e aguardando confirmação do Asaas.",
        };
    } catch (error) {
        const message = error instanceof Error ? error.message : "Falha ao enviar PIX.";
        const isNetworkFailure = /fetch|network|socket|timeout|ECONN|ETIMEDOUT|UND_ERR|tempo limite/i.test(message);

        let found: AsaasTransfer | undefined;
        if (initialRequestFailed && input.automaticRetryMarker && !isPixKeyOrTypeError(message)) {
            found = await findInitialPayoutTransfer(input.payoutId);
            if (found?.id && isAsaasTransferSafeToRetry(found, found.id, input.payoutId)) {
                const outcome = await retryConfirmedPayoutFailure(input.payoutId, input.automaticRetryMarker, found);
                if (outcome.status !== "processing" || isNetworkFailure) {
                    return { restaurantId: input.restaurantId, restaurantName: input.restaurantName,
                        amountCents: input.amountCents, ...outcome };
                }
                // If no retry was claimed, keep the existing HTTP-error handling.
                // If claimed, the guarded UPDATE below cannot overwrite its state.
            }
        }

        if (!isNetworkFailure) {
            const updated = await query<{ id: string }>(
                `UPDATE public.payouts SET status = 'failed', failure_reason=$2,
                    asaas_transfer_id = COALESCE(asaas_transfer_id, $4),
                    asaas_attempt = CASE WHEN $3::text IS NOT NULL THEN NULL ELSE asaas_attempt END
                 WHERE id = $1 AND status = 'processing' AND ($3::text IS NULL OR asaas_attempt = $3) RETURNING id`,
                [input.payoutId, message.slice(0, 2000), input.automaticRetryMarker || null, found?.id || null]
            );
            if (input.automaticRetryMarker && !updated.rows.length) return {
                restaurantId: input.restaurantId, restaurantName: input.restaurantName, amountCents: input.amountCents, status: 'processing', message
            };
            await notifyPayoutProblem(input.restaurantId, "failed");
        }

        return {
            restaurantId: input.restaurantId,
            restaurantName: input.restaurantName,
            amountCents: input.amountCents,
            status: isNetworkFailure ? "processing" : "failed",
            message,
        };
    }
}

export async function sendPayouts(input: {
    cutoffAt: Date;
    discountPercent: number;
    adjustToOnePercent: boolean;
    amountOverrides?: Record<string, unknown>;
    restaurantIds?: string[];
    automationRunId?: string | null;
    expectedTotalCents?: number | null;
}): Promise<SendPayoutResult> {
    if (!getAsaasApiKey()) {
        throw new PayoutValidationError("ASAAS_API_KEY não configurada.", 503);
    }

    if (
        !input.adjustToOnePercent &&
        (!Number.isFinite(input.discountPercent) ||
            input.discountPercent < 0 ||
            input.discountPercent > 100)
    ) {
        throw new PayoutValidationError(
            "A porcentagem deve estar entre 0 e 100.",
            400
        );
    }

    // The standalone reconciliation job handles previous automatic payouts.
    if (!input.automationRunId) await reconcileProcessingPayouts();
    const plan = await createPayoutPlan({
        cutoffAt: input.cutoffAt,
        discountPercent: input.discountPercent,
        adjustToOnePercent: input.adjustToOnePercent,
        amountOverrides: input.amountOverrides,
        restaurantIds: input.restaurantIds,
    });

    const invalidAmount = plan.sendable.find(
        (item) =>
            !Number.isFinite(item.netCents) ||
            item.netCents <= 0 ||
            item.netCents > item.grossCents
    );
    if (invalidAmount) {
        throw new PayoutValidationError(
            `Valor de repasse inválido para ${invalidAmount.row.restaurant_name}.`,
            400
        );
    }

    if (plan.sendable.length === 0) {
        if (plan.validationErrors.length > 0) {
            throw new PayoutValidationError(
                "Repasses pendentes: nem todos os pedidos foram validados no Mercado Pago.",
                409,
                { validationErrors: plan.validationErrors }
            );
        }
        throw new PayoutValidationError(
            "Nenhum restaurante com valor e chave PIX válidos para pagar.",
            400
        );
    }

    if (
        input.expectedTotalCents != null &&
        plan.totalNetCents !== input.expectedTotalCents
    ) {
        throw new PayoutValidationError(
            "Os valores mudaram depois da comparação de segurança. Nenhum repasse foi enviado.",
            409,
            {
                expectedCents: input.expectedTotalCents,
                currentCents: plan.totalNetCents,
            }
        );
    }

    const balanceCents = await getAsaasBalance();
    if (balanceCents < plan.totalNetCents) {
        throw new PayoutValidationError(
            "Saldo Asaas insuficiente para enviar todos os repasses.",
            409,
            {
                balanceCents,
                requiredCents: plan.totalNetCents,
            }
        );
    }

    const results: SendPayoutResult["results"] = [];
    const failedPayoutIds: string[] = [];

    for (const item of plan.sendable) {
        const keyType = item.row.payment_info_type!;
        const pixKey = normalizePixKey(item.row.payment_info!, keyType);

        const payoutInsert = await withPayoutReservation(item.row, input.cutoffAt, client => client.query<{ id: string }>(
            `
            INSERT INTO public.payouts (
                restaurant_id,
                amount_cents,
                gross_cents,
                payzu_fee_cents,
                discount_cents,
                pix_address_key,
                status,
                created_at,
                paid_at,
                order_count,
                automation_run_id,
                asaas_attempt
            )
            VALUES ($1, $2, $3, $4, $5, $6, 'processing', $7, NULL, $8, $9, $10)
            ON CONFLICT (automation_run_id, restaurant_id)
                WHERE automation_run_id IS NOT NULL
                DO NOTHING
            RETURNING id
            `,
            [
                item.row.restaurant_id,
                item.netCents,
                item.grossCents,
                item.payzuFeeCents,
                item.discountCents,
                pixKey,
                input.cutoffAt.toISOString(),
                item.orderCount,
                input.automationRunId || null,
                RETRY_READY + keyType,
            ]
        ));
        const payoutId = payoutInsert?.rows[0]?.id;

        if (!payoutId && input.automationRunId) {
            const existing = await query<{ id: string; status: string }>(
                `SELECT id, status FROM public.payouts WHERE automation_run_id = $1 AND restaurant_id = $2 LIMIT 1`,
                [input.automationRunId, item.row.restaurant_id]
            );
            const row = existing.rows[0];
            if (row) {
                results.push({
                    restaurantId: item.row.restaurant_id,
                    restaurantName: item.row.restaurant_name,
                    amountCents: item.netCents,
                    status:
                        row.status === "paid"
                            ? "paid"
                            : row.status === "processing"
                              ? "processing"
                              : "failed",
                    message: "Repasse já registrado nesta execução.",
                });
                continue;
            }
        }

        if (!payoutId) {
            results.push({
                restaurantId: item.row.restaurant_id,
                restaurantName: item.row.restaurant_name,
                amountCents: item.netCents,
                status: "failed",
                message: "Os pedidos ou a chave PIX mudaram antes da reserva. Atualize a lista.",
            });
            continue;
        }

        const result = await sendPayoutTransfer({
            payoutId,
            restaurantId: item.row.restaurant_id,
            restaurantName: item.row.restaurant_name,
            amountCents: item.netCents,
            pixKey,
            keyType,
            automaticRetryMarker: RETRY_READY + keyType,
        });
        results.push(result);
        if (result.status === "failed") failedPayoutIds.push(payoutId);
    }

    const paidCount = results.filter((item) => item.status === "paid").length;
    const processingCount = results.filter((item) => item.status === "processing").length;
    const failedCount = results.filter((item) => item.status === "failed").length;

    if (failedPayoutIds.length > 0) await alarmUnnotifiedPayoutFailures(failedPayoutIds);
    if (input.automationRunId) await syncAutomationRuns();

    return {
        cutoffAt: input.cutoffAt.toISOString(),
        discountPercent: input.discountPercent,
        adjustToOnePercent: input.adjustToOnePercent,
        paidCount,
        processingCount,
        failedCount,
        validationErrors: plan.validationErrors,
        results,
    };
}

// Administrative bookkeeping only. This never calls Mercado Pago/Asaas transfer APIs.
export async function markPayoutPaidManually(input:
    | { payoutId: string; expectedAmountCents: number }
    | { restaurantId: string; cutoffAt: Date; expectedAmountCents: number }
): Promise<{ payoutId: string; amountCents: number; restaurantName: string }> {
    if (!Number.isSafeInteger(input.expectedAmountCents) || input.expectedAmountCents <= 0) {
        throw new PayoutValidationError("Valor confirmado inválido. Atualize a lista.", 400);
    }

    const note = "Baixa manual no painel administrativo (nenhum Pix enviado pelo iMenu).";
    if ("payoutId" in input) {
        const updated = await query<{
            id: string; amount_cents: number; restaurant_name: string;
            automation_run_id: string | null;
        }>(
            `UPDATE public.payouts p
             SET status = 'paid', paid_at = NOW(),
                 failure_reason = CONCAT($3::text, CASE WHEN p.failure_reason IS NOT NULL
                     THEN ' Falha anterior: ' || p.failure_reason ELSE '' END)
             FROM public.restaurants r
             WHERE p.id = $1 AND p.restaurant_id = r.id
               AND p.status IN ('failed', 'cancelled') AND p.amount_cents = $2
             RETURNING p.id, p.amount_cents, r.name AS restaurant_name, p.automation_run_id`,
            [input.payoutId, input.expectedAmountCents, note]
        );
        const payout = updated.rows[0];
        if (!payout) throw new PayoutValidationError(
            "Repasse com falha não encontrado, já pago ou com valor alterado. Atualize a lista.", 409
        );
        if (payout.automation_run_id) await syncAutomationRuns();
        return { payoutId: payout.id, amountCents: Number(payout.amount_cents),
            restaurantName: payout.restaurant_name };
    }

    const cutoffAt = input.cutoffAt;
    if (!Number.isFinite(cutoffAt.getTime()) ||
        cutoffAt.getTime() > getPayoutCutoffAt().getTime()) {
        throw new PayoutValidationError("O período de segurança mudou. Atualize a lista.", 409);
    }

    const verified = await getPayables(cutoffAt, { restaurantId: input.restaurantId });
    if (verified.validationErrors.length > 0) {
        throw new PayoutValidationError(
            "Repasse pendente: nem todos os pedidos foram validados no Mercado Pago.",
            409,
            { validationErrors: verified.validationErrors }
        );
    }
    const row = verified.payables.find(item => item.restaurant_id === input.restaurantId);
    if (!row) throw new PayoutValidationError(
        "Nenhum pedido elegível e confirmado para este restaurante. Atualize a lista.",
        409
    );
    const grossCents = Number(row.gross_cents);
    const amounts = calculateOnePercentPayout(grossCents, row.provider_fee_cents);
    if (amounts.netCents <= 0 || amounts.netCents !== input.expectedAmountCents) {
        throw new PayoutValidationError("O valor do repasse mudou. Atualize a lista.", 409);
    }

    const reservation = await withPayoutReservation(row, cutoffAt, async client => {
        const inserted = await client.query<{ id: string }>(
            `INSERT INTO public.payouts
               (restaurant_id, amount_cents, gross_cents, payzu_fee_cents,
                discount_cents, pix_address_key, status, created_at, paid_at,
                order_count, failure_reason)
             VALUES ($1, $2, $3, $4, $5, $6, 'paid', $7, NOW(), $8, $9)
             RETURNING id`,
            [input.restaurantId, amounts.netCents, grossCents, amounts.payzuFeeCents,
                amounts.discountCents, row.payment_info,
                cutoffAt.toISOString(), Number(row.pix_order_count), note]
        );
        // The payout boundary is the verified cutoff, not NOW(): newer
        // orders still waiting for the 90-minute margin remain payable.
        return {
            payoutId: inserted.rows[0].id,
            amountCents: amounts.netCents,
            restaurantName: row.restaurant_name,
        };
    });
    if (!reservation) throw new PayoutValidationError(
        "Os pedidos ou a chave PIX mudaram antes da reserva. Atualize a lista.", 409
    );
    return reservation;
}

export async function retryFailedPayout(
    payoutId: string,
    confirmedLaterPayout = false
): Promise<SendPayoutResult> {
    if (!getAsaasApiKey()) {
        throw new PayoutValidationError("ASAAS_API_KEY não configurada.", 503);
    }

    await reconcileProcessingPayouts();

    const failed = await query<{
        id: string;
        restaurant_id: string;
        restaurant_name: string;
        amount_cents: number | string;
        gross_cents: number | string | null;
        payzu_fee_cents: number | string | null;
        order_count: number | string | null;
        created_at: string | Date;
        has_later_payout: boolean;
        automation_run_id: string | null;
        asaas_transfer_id: string | null;
        status: "failed" | "cancelled";
        payment_info: string | null;
        payment_info_type: PixKeyType | null;
    }>(
        `
        SELECT
            p.id,
            p.restaurant_id,
            COALESCE(r.name, 'Restaurante') AS restaurant_name,
            p.amount_cents,
            p.gross_cents,
            p.payzu_fee_cents,
            p.order_count,
            p.created_at,
            EXISTS (
                SELECT 1 FROM public.payouts newer
                WHERE newer.restaurant_id = p.restaurant_id
                  AND newer.id <> p.id
                  AND newer.created_at >= p.created_at
            ) AS has_later_payout,
            p.automation_run_id,
            p.asaas_transfer_id,
            p.status,
            r.payment_info,
            r.payment_info_type
        FROM public.payouts p
        JOIN public.restaurants r ON r.id = p.restaurant_id
        WHERE p.id = $1
          AND p.status IN ('failed', 'cancelled')
        LIMIT 1
        `,
        [payoutId]
    );
    const payout = failed.rows[0];
    if (!payout) {
        throw new PayoutValidationError(
            "Repasse com falha não encontrado ou já processado.",
            404
        );
    }
    if (payout.status === "cancelled" && !payout.asaas_transfer_id) {
        throw new PayoutValidationError(
            "O repasse cancelado não tem ID da transferência original para conferência no Asaas.",
            409
        );
    }
    if (payout.asaas_transfer_id) {
        let original: AsaasTransfer;
        try {
            original = await asaasRequest<AsaasTransfer>(
                `/transfers/${encodeURIComponent(payout.asaas_transfer_id)}`
            );
        } catch {
            throw new PayoutValidationError(
                "Não foi possível conferir a transferência anterior no Asaas. Reenvio bloqueado.",
                409
            );
        }
        if (!isAsaasTransferSafeToRetry(original, payout.asaas_transfer_id, payout.id)) {
            throw new PayoutValidationError(
                "A transferência anterior não consta como cancelada ou definitivamente falha no Asaas. Reenvio bloqueado.",
                409
            );
        }
    }

    const pixProblem = getPayoutPixProblem(payout);
    if (pixProblem) {
        await notifyPayoutProblem(payout.restaurant_id, pixProblem.kind);
        throw new PayoutValidationError(
            pixProblem.reason,
            400
        );
    }

    const amountCents = Number(payout.amount_cents) || 0;
    if (amountCents <= 0) {
        throw new PayoutValidationError("Valor de repasse inválido.", 400);
    }

    if (payout.has_later_payout && !confirmedLaterPayout) {
        throw new PayoutValidationError(
            "Há outro repasse posterior para este restaurante. Confira o histórico antes de reenviar.",
            409,
            { code: PAYOUT_RETRY_CONFIRMATION_REQUIRED }
        );
    }
    if (
        payout.gross_cents == null ||
        payout.payzu_fee_cents == null ||
        payout.order_count == null ||
        !Number.isSafeInteger(Number(payout.gross_cents)) ||
        !Number.isSafeInteger(Number(payout.payzu_fee_cents)) ||
        !Number.isSafeInteger(Number(payout.order_count)) ||
        Number(payout.gross_cents) <= 0 ||
        Number(payout.order_count) <= 0
    ) {
        throw new PayoutValidationError(
            "Este repasse não possui os dados originais necessários para revalidar os pagamentos.",
            409
        );
    }

    // Reconstruct the original batch, excluding the failed payout from the cutoff.
    const verified = await getPayables(new Date(payout.created_at), {
        retryPayoutId: payout.id,
        restaurantId: payout.restaurant_id,
    });
    const payable = verified.payables.find(
        (row) => row.restaurant_id === payout.restaurant_id
    );
    if (
        verified.validationErrors.length > 0 ||
        !payable ||
        Number(payable.gross_cents) !== Number(payout.gross_cents) ||
        Number(payable.pix_order_count) !== Number(payout.order_count) ||
        payable.provider_fee_cents !== Number(payout.payzu_fee_cents)
    ) {
        throw new PayoutValidationError(
            "Reenvio bloqueado: os pagamentos originais não estão todos aprovados no Mercado Pago ou os valores mudaram.",
            409,
            { validationErrors: verified.validationErrors }
        );
    }

    const balanceCents = await getAsaasBalance();
    if (balanceCents < amountCents) {
        throw new PayoutValidationError(
            "Saldo Asaas insuficiente para reenviar o repasse.",
            409,
            {
                balanceCents,
                requiredCents: amountCents,
            }
        );
    }

    const keyType = payout.payment_info_type!;
    const pixKey = normalizePixKey(payout.payment_info!, keyType);
    const reset = await query<{ id: string }>(
        `
        UPDATE public.payouts p
        SET
            status = 'processing',
            paid_at = NULL,
            failure_reason = NULL,
            asaas_transfer_id = NULL,
            pix_address_key = $2
        WHERE id = $1
          AND status IN ('failed','cancelled')
          AND asaas_transfer_id IS NOT DISTINCT FROM $3
          AND ($4::boolean OR NOT EXISTS (
              SELECT 1 FROM public.payouts newer
              WHERE newer.restaurant_id = p.restaurant_id
                AND newer.id <> p.id
                AND newer.created_at >= p.created_at
          ))
        RETURNING id
        `,
        [payout.id, pixKey, payout.asaas_transfer_id, confirmedLaterPayout]
    );
    if (!reset.rows[0]) {
        throw new PayoutValidationError(
            "O histórico ou o status do repasse mudou. Atualize a página.",
            409
        );
    }

    const result = await sendPayoutTransfer({
        payoutId: payout.id,
        restaurantId: payout.restaurant_id,
        restaurantName: payout.restaurant_name,
        amountCents,
        pixKey,
        keyType,
    });

    if (payout.automation_run_id) await syncAutomationRuns();
    if (result.status === "failed") await alarmUnnotifiedPayoutFailures([payout.id]);

    return {
        cutoffAt: new Date().toISOString(),
        discountPercent: 0,
        adjustToOnePercent: false,
        paidCount: result.status === "paid" ? 1 : 0,
        processingCount: result.status === "processing" ? 1 : 0,
        failedCount: result.status === "failed" ? 1 : 0,
        validationErrors: [],
        results: [result],
    };
}

// Fast read-only dashboard snapshot. Gross amounts are candidates, not verified payouts.
export async function getPayoutDashboardOverview() {
    const cutoffAt = getPayoutCutoffAt();
    const [rows, waiting] = await Promise.all([
        getPayableRows(cutoffAt),
        getWaitingPayables(cutoffAt),
    ]);
    const waitingByRestaurant = new Map(waiting.map(row => [row.restaurant_id, row]));
    const existing = new Set(rows.map(row => row.restaurant_id));
    const toOverview = (row: Pick<PayableRestaurant, "restaurant_id" | "restaurant_name" | "payment_info" | "payment_info_type">, grossCents: number) => ({
        restaurantId: row.restaurant_id,
        restaurantName: row.restaurant_name,
        grossCents,
        pixKey: row.payment_info,
        pixKeyType: row.payment_info_type,
        canSend: false as const,
        waitingGrossCents: Number(waitingByRestaurant.get(row.restaurant_id)?.waiting_gross_cents) || 0,
        nextEligibleAt: waitingByRestaurant.get(row.restaurant_id)?.next_eligible_at || null,
    });
    return {
        asaasConfigured: Boolean(getAsaasApiKey()),
        payables: [
            ...rows.map(row => toOverview(row, Number(row.gross_cents) || 0)),
            ...waiting.filter(row => !existing.has(row.restaurant_id)).map(row => toOverview(row, 0)),
        ],
    };
}

export async function getPayoutDashboardData(options: { readOnly?: boolean } = {}) {
    if (!options.readOnly) await reconcileProcessingPayouts();
    const now = new Date();
    const cutoffAt = getPayoutCutoffAt(now);
    const [verified, waitingPayables, historyResult, automationResult] = await Promise.all([
        getPayables(cutoffAt),
        getWaitingPayables(cutoffAt),
        query<{
            id: string;
            restaurant_id: string;
            restaurant_name: string;
            amount_cents: number;
            gross_cents: number | null;
            payzu_fee_cents: number | null;
            discount_cents: number | null;
            status: string;
            created_at: string | Date;
            paid_at: string | Date | null;
        }>(
            `
            SELECT
                p.id,
                p.restaurant_id,
                COALESCE(NULLIF(r.name, ''), p.restaurant_name_snapshot, 'Restaurante') AS restaurant_name,
                p.amount_cents,
                p.gross_cents,
                p.payzu_fee_cents,
                p.discount_cents,
                p.status,
                p.created_at,
                p.paid_at
            FROM public.payouts p
            LEFT JOIN public.restaurants r ON r.id = p.restaurant_id
            ORDER BY p.created_at DESC
            LIMIT 100
            `
        ),
        query(
            `
            SELECT
                run.*,
                paid.paid_profit_cents
            FROM public.payout_automation_runs run
            LEFT JOIN LATERAL (
                SELECT
                    COALESCE(
                        SUM(
                            p.gross_cents -
                            p.amount_cents -
                            COALESCE(p.payzu_fee_cents, 0)
                        ),
                        0
                    )::integer AS paid_profit_cents
                FROM public.payouts p
                WHERE p.automation_run_id = run.id
                  AND p.status = 'paid'
            ) paid ON TRUE
            ORDER BY run.run_date DESC, run.started_at DESC
            LIMIT 90
            `
        ),
    ]);

    let asaasBalanceCents: number | null = null;
    let asaasError: string | null = null;
    if (getAsaasApiKey()) {
        try {
            asaasBalanceCents = await getAsaasBalance();
        } catch (error) {
            asaasError = error instanceof Error ? error.message : "Erro ao consultar Asaas.";
        }
    }

    const payables = verified.payables;
    const waitingByRestaurant = new Map(
        waitingPayables.map((row) => [row.restaurant_id, row])
    );
    const eligibleRestaurants = new Set(payables.map((row) => row.restaurant_id));
    const dashboardPayables = [
        ...payables.map((row) => {
            const waiting = waitingByRestaurant.get(row.restaurant_id);
            return {
                restaurantId: row.restaurant_id,
                restaurantName: row.restaurant_name,
                grossCents: Number(row.gross_cents) || 0,
                payzuFeeCents: row.provider_fee_cents,
                pixKey: row.payment_info,
                pixKeyType: row.payment_info_type,
                pixKeyTypeStored: row.payment_info_type,
                canSend: !getPayoutPixProblem(row),
                waitingGrossCents: Number(waiting?.waiting_gross_cents) || 0,
                nextEligibleAt: waiting?.next_eligible_at || null,
            };
        }),
        ...waitingPayables
            .filter((row) => !eligibleRestaurants.has(row.restaurant_id))
            .map((row) => ({
                restaurantId: row.restaurant_id,
                restaurantName: row.restaurant_name,
                grossCents: 0,
                payzuFeeCents: 0,
                pixKey: row.payment_info,
                pixKeyType: row.payment_info_type,
                pixKeyTypeStored: row.payment_info_type,
                canSend: false,
                waitingGrossCents: Number(row.waiting_gross_cents) || 0,
                nextEligibleAt: row.next_eligible_at,
            })),
    ];

    return {
        asaasConfigured: Boolean(getAsaasApiKey()),
        asaasBalanceCents,
        asaasError,
        generatedAt: now.toISOString(),
        cutoffAt: cutoffAt.toISOString(),
        payables: dashboardPayables,
        validationErrors: verified.validationErrors,
        history: historyResult.rows.map((row) => ({
            ...row,
            amount_cents: Number(row.amount_cents) || 0,
            gross_cents: row.gross_cents == null ? null : Number(row.gross_cents),
            payzu_fee_cents:
                row.payzu_fee_cents == null ? null : Number(row.payzu_fee_cents),
            discount_cents:
                row.discount_cents == null ? null : Number(row.discount_cents),
        })),
        automationRuns: automationResult.rows,
    };
}
