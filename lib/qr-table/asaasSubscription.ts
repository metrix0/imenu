import type { QrTableAddon } from "@/lib/qr-table/types";
import { AsaasApiError, asaasRequest } from "@/lib/qr-table/asaas";

export type AsaasSubscription = {
    id?: string;
    dateCreated?: string;
    value?: number;
    nextDueDate?: string;
    cycle?: string;
    billingType?: string;
    status?: string;
    externalReference?: string | null;
    deleted?: boolean;
};

type SubscriptionListResponse = {
    data?: AsaasSubscription[];
};

type AsaasSubscriptionPayment = {
    id?: string;
    status?: string;
    dueDate?: string;
    deleted?: boolean;
};

const unpaidStatuses = new Set(["PENDING", "OVERDUE"]);
const processingStatuses = new Set(["AUTHORIZED", "AWAITING_RISK_ANALYSIS"]);

export async function getAsaasSubscription(subscriptionId: string): Promise<AsaasSubscription | null> {
    try {
        const subscription = await asaasRequest<AsaasSubscription>(`/subscriptions/${encodeURIComponent(subscriptionId)}`);
        if (subscription.id !== subscriptionId) throw new Error("O Asaas retornou uma assinatura divergente.");
        return subscription.deleted ? null : subscription;
    } catch (error) {
        if (error instanceof AsaasApiError && error.status === 404) return null;
        throw error;
    }
}

export function isReusableAsaasCard(
    subscription: AsaasSubscription | null,
    addon: Pick<QrTableAddon, "asaas_subscription_id" | "price_cents">,
): subscription is AsaasSubscription {
    return Boolean(subscription && subscription.id === addon.asaas_subscription_id &&
        !subscription.deleted && subscription.billingType === "CREDIT_CARD" &&
        subscription.cycle === "MONTHLY" && Math.round(Number(subscription.value) * 100) === addon.price_cents &&
        (subscription.status === "INACTIVE" || subscription.status === "ACTIVE"));
}

export async function getAsaasSubscriptionPayments(subscriptionId: string): Promise<AsaasSubscriptionPayment[]> {
    const payments: AsaasSubscriptionPayment[] = [];
    for (let offset = 0; ; offset += 100) {
        const page = await asaasRequest<{ data?: AsaasSubscriptionPayment[]; hasMore?: boolean }>(
            `/payments?subscription=${encodeURIComponent(subscriptionId)}&limit=100&offset=${offset}`,
        );
        if (!Array.isArray(page.data) || (page.hasMore && page.data.length !== 100)) {
            throw new Error("Não foi possível verificar todas as cobranças da assinatura.");
        }
        payments.push(...page.data.filter(payment => !payment.deleted));
        if (!page.hasMore) return payments;
    }
}

export function hasUnsettledAsaasPayments(payments: AsaasSubscriptionPayment[]): boolean {
    return payments.some(payment => unpaidStatuses.has(payment.status || "") || processingStatuses.has(payment.status || ""));
}

// Suspending a recurrence does not cancel invoices Asaas has already generated.
export async function removeUnpaidAsaasSubscriptionPayments(subscriptionId: string): Promise<string[]> {
    const payments = await getAsaasSubscriptionPayments(subscriptionId);
    const removed: string[] = [];
    for (const payment of payments) {
        if (!unpaidStatuses.has(payment.status || "")) continue;
        if (!payment.id) throw new Error("O Asaas retornou uma cobrança sem identificação.");
        const path = `/payments/${encodeURIComponent(payment.id)}`;
        try {
            const current = await asaasRequest<AsaasSubscriptionPayment>(path);
            if (!current.deleted && unpaidStatuses.has(current.status || "")) {
                await asaasRequest(path, { method: "DELETE" });
                removed.push(payment.id);
            }
        } catch (error) {
            if (!(error instanceof AsaasApiError && error.status === 404)) throw error;
            removed.push(payment.id);
        }
    }
    const remaining = await getAsaasSubscriptionPayments(subscriptionId);
    if (hasUnsettledAsaasPayments(remaining)) {
        throw new AsaasApiError("Há cobranças pendentes ou em processamento no Asaas. Tente novamente em instantes.", 409);
    }
    return removed.filter(id => !remaining.some(payment => payment.id === id));
}

export async function suspendAsaasSubscription(subscriptionId: string): Promise<string[]> {
    const subscription = await getAsaasSubscription(subscriptionId);
    if (!subscription) throw new AsaasApiError("Não foi possível confirmar a assinatura no Asaas.", 409);
    if (subscription.status !== "INACTIVE") {
        const suspended = await asaasRequest<AsaasSubscription>(`/subscriptions/${encodeURIComponent(subscriptionId)}`, {
            method: "PUT", body: JSON.stringify({ status: "INACTIVE" }),
        });
        if (suspended.status !== "INACTIVE") throw new Error("O Asaas não confirmou a suspensão da assinatura.");
    }
    return removeUnpaidAsaasSubscriptionPayments(subscriptionId);
}

type ResolveOptions = {
    customerId?: string | null;
    nextDueDate?: string | null;
};

const MAX_CREATED_AT_DISTANCE_MS = 2 * 24 * 60 * 60 * 1000;

function datePart(value: string | null | undefined): string {
    return value?.match(/^\d{4}-\d{2}-\d{2}/)?.[0] || "";
}

function subscriptionIdWhenUnique(
    subscriptions: AsaasSubscription[]
): string | null {
    const ids = subscriptions
        .map((subscription) => subscription.id || "")
        .filter(Boolean);
    return ids.length === 1 ? ids[0] : null;
}

export async function resolveAsaasSubscriptionId(
    addon: QrTableAddon,
    options: ResolveOptions = {}
): Promise<string | null> {
    if (addon.asaas_subscription_id) return addon.asaas_subscription_id;

    const exact = await asaasRequest<SubscriptionListResponse>(
        `/subscriptions?externalReference=${encodeURIComponent(
            addon.id
        )}&status=ACTIVE&limit=100`
    );
    const exactId = subscriptionIdWhenUnique(
        (exact.data || []).filter((subscription) => !subscription.deleted)
    );
    if (exactId) return exactId;

    const params = new URLSearchParams({
        status: "ACTIVE",
        billingType: "CREDIT_CARD",
        limit: "100",
        sort: "dateCreated",
        order: "desc",
    });
    if (options.customerId) params.set("customer", options.customerId);

    const response = await asaasRequest<SubscriptionListResponse>(
        `/subscriptions?${params.toString()}`
    );

    let candidates = (response.data || []).filter(
        (subscription) =>
            Boolean(subscription.id) &&
            !subscription.deleted &&
            subscription.status === "ACTIVE" &&
            subscription.billingType === "CREDIT_CARD" &&
            subscription.cycle === "MONTHLY" &&
            Math.round((Number(subscription.value) || 0) * 100) ===
                addon.price_cents
    );

    const directMatch = subscriptionIdWhenUnique(candidates);
    if (directMatch) return directMatch;

    const expectedDueDate =
        datePart(options.nextDueDate) || datePart(addon.current_period_ends_at);
    if (expectedDueDate) {
        const dueDateMatches = candidates.filter(
            (subscription) =>
                datePart(subscription.nextDueDate) === expectedDueDate
        );
        const dueDateMatch = subscriptionIdWhenUnique(dueDateMatches);
        if (dueDateMatch) return dueDateMatch;
        if (dueDateMatches.length > 0) candidates = dueDateMatches;
    }

    const activatedAt = addon.activated_at
        ? new Date(addon.activated_at).getTime()
        : Number.NaN;
    if (Number.isFinite(activatedAt)) {
        const createdAtMatches = candidates.filter((subscription) => {
            const createdAt = subscription.dateCreated
                ? new Date(subscription.dateCreated).getTime()
                : Number.NaN;
            return (
                Number.isFinite(createdAt) &&
                Math.abs(createdAt - activatedAt) <= MAX_CREATED_AT_DISTANCE_MS
            );
        });
        const createdAtMatch = subscriptionIdWhenUnique(createdAtMatches);
        if (createdAtMatch) return createdAtMatch;
    }

    return null;
}
