import { NextResponse } from "next/server";

import {
    RestaurantOwnerAuthError,
    requireRestaurantOwner,
} from "@/lib/auth/restaurantOwner";
import { query, withAdvisoryLock } from "@/lib/database/sql";
import { getCardRenewalChargeDate, manualRenewalKindSql, saoPauloDateKey, type ManualRenewalKind } from "@/lib/addons/expiry";
import { AsaasApiError, asaasRequest } from "@/lib/qr-table/asaas";
import { getAsaasSubscription, getAsaasSubscriptionPayments, hasUnsettledAsaasPayments, isReusableAsaasCard, removeUnpaidAsaasSubscriptionPayments, resolveAsaasSubscriptionId, suspendAsaasSubscription, type AsaasSubscription } from "@/lib/qr-table/asaasSubscription";
import type { QrTableAddon } from "@/lib/qr-table/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type AddonRow = QrTableAddon & {
    product_key: string;
    renewal_kind: ManualRenewalKind | null;
};

async function markCanceledPayments(addonId: string, paymentIds: string[]) {
    if (!paymentIds.length) return;
    await query(`
        UPDATE public.restaurant_addon_payments SET status = 'CANCELED', updated_at = NOW()
        WHERE addon_id = $1 AND asaas_payment_id = ANY($2::text[]) AND paid_at IS NULL AND UPPER(status) IN ('PENDING', 'OVERDUE')
    `, [addonId, paymentIds]);
}

async function reactivateSubscription(addon: AddonRow, expectedChargeDate: unknown) {
    const subscriptionId = addon.asaas_subscription_id;
    if (addon.product_key !== "ia_plus" || addon.status !== "canceled" || addon.renewal_kind !== "card" || !subscriptionId) {
        return NextResponse.json({ error: "Esta assinatura não pode ser reativada." }, { status: 409 });
    }
    const nextDueDate = getCardRenewalChargeDate(addon.effective_period_ends_at ?? addon.current_period_ends_at, "card") ?? saoPauloDateKey(new Date());
    if (expectedChargeDate !== nextDueDate) {
        return NextResponse.json({ error: "A data da renovação mudou. Atualize a página e tente novamente." }, { status: 409 });
    }

    const subscription = await getAsaasSubscription(subscriptionId);
    if (!isReusableAsaasCard(subscription, addon)) {
        return NextResponse.json({ error: "O cartão anterior não está disponível. Escolha outra forma de pagamento.", cardUnavailable: true }, { status: 409 });
    }
    if (subscription.status === "INACTIVE") {
        await markCanceledPayments(addon.id, await removeUnpaidAsaasSubscriptionPayments(subscriptionId));
        const updated = await asaasRequest<AsaasSubscription>(`/subscriptions/${encodeURIComponent(subscriptionId)}`, {
            method: "PUT", body: JSON.stringify({ status: "ACTIVE", nextDueDate }),
        });
        if (!isReusableAsaasCard(updated, addon) || updated.status !== "ACTIVE") {
            throw new Error("O Asaas não confirmou a reativação da assinatura.");
        }
        if (updated.nextDueDate !== nextDueDate && !(await getAsaasSubscriptionPayments(subscriptionId)).some(payment => payment.dueDate === nextDueDate)) {
            throw new Error("O Asaas ainda não confirmou a data da próxima cobrança. Tente novamente para verificar a reativação.");
        }
    } else {
        // Recover an already successful reactivation if the local update was interrupted.
        const payments = await getAsaasSubscriptionPayments(subscriptionId);
        if (hasUnsettledAsaasPayments(payments.filter(payment => !payment.dueDate || payment.dueDate < nextDueDate)) ||
            (subscription.nextDueDate !== nextDueDate && !payments.some(payment => payment.dueDate === nextDueDate))) {
            return NextResponse.json({ error: "A assinatura já possui outra data de cobrança. Consulte o suporte." }, { status: 409 });
        }
    }

    const result = await query<{ status: string }>(`
        UPDATE public.restaurant_addons
        SET status = CASE WHEN public.imenu_plus_has_access(restaurant_addons) THEN 'active' ELSE 'pending' END,
            canceled_at = NULL, updated_at = NOW()
        WHERE id = $1 AND payment_provider = 'asaas' AND asaas_subscription_id = $2 AND status = 'canceled'
        RETURNING status
    `, [addon.id, subscriptionId]);
    if (!result.rows[0]) throw new Error("A assinatura foi alterada. Atualize a página para conferir a reativação.");
    return NextResponse.json({ ok: true, nextDueDate, active: result.rows[0].status === "active" });
}

async function cancelSubscription(addon: AddonRow) {
    const subscriptionId = await resolveAsaasSubscriptionId(addon);
    if (!subscriptionId) {
        return NextResponse.json({ error: "Não foi possível localizar a assinatura ativa no Asaas." }, { status: 409 });
    }
    if (addon.product_key === "ia_plus") {
        await markCanceledPayments(addon.id, await suspendAsaasSubscription(subscriptionId));
    } else {
        await asaasRequest<void>(`/subscriptions/${encodeURIComponent(subscriptionId)}`, { method: "DELETE" });
    }

    const result = await query<{ current_period_ends_at: string | null }>(`
        UPDATE public.restaurant_addons
        SET asaas_subscription_id = COALESCE(asaas_subscription_id, $2),
            status = 'canceled',
            canceled_at = COALESCE(canceled_at, NOW()),
            current_period_ends_at = COALESCE(
                public.imenu_plus_card_due_date(restaurant_addons)::timestamp AT TIME ZONE 'UTC',
                current_period_ends_at, NOW()
            ),
            updated_at = NOW()
        WHERE id = $1 AND payment_provider = 'asaas' AND COALESCE(asaas_subscription_id, $2) = $2
        RETURNING current_period_ends_at
    `, [addon.id, subscriptionId]);
    if (!result.rows[0]) throw new Error("A assinatura foi alterada. Atualize a página para conferir o cancelamento.");
    return NextResponse.json({ ok: true, currentPeriodEndsAt: result.rows[0].current_period_ends_at });
}

async function subscriptionAction(request: Request, action: "cancel" | "reactivate") {
    try {
        const body = (await request.json()) as {
            restaurantId?: string;
            addonId?: string;
            expectedChargeDate?: string;
        };
        const restaurantId = String(body.restaurantId || "");
        const addonId = String(body.addonId || "");

        if (!restaurantId || !addonId) {
            return NextResponse.json(
                { error: "Adicional não informado." },
                { status: 400 }
            );
        }

        await requireRestaurantOwner(request, restaurantId);

        return await withAdvisoryLock(`addon-billing:${restaurantId}`, async () => {
            const result = await query<AddonRow>(`
                SELECT *, public.imenu_plus_effective_end(restaurant_addons) AS effective_period_ends_at,
                    ${manualRenewalKindSql} AS renewal_kind
                FROM public.restaurant_addons
                WHERE id = $1
                  AND restaurant_id = $2
                LIMIT 1
            `, [addonId, restaurantId]);
            const addon = result.rows[0];
            if (!addon) return NextResponse.json({ error: "Assinatura não encontrada." }, { status: 404 });
            if (addon.payment_provider !== "asaas") {
                return NextResponse.json({ error: "Este adicional não possui cobrança recorrente ativa." }, { status: 409 });
            }
            return action === "reactivate" ? reactivateSubscription(addon, body.expectedChargeDate) : cancelSubscription(addon);
        });
    } catch (error) {
        console.error("[ADDON_SUBSCRIPTION] Falha ao alterar assinatura:", error);

        if (
            error instanceof RestaurantOwnerAuthError ||
            error instanceof AsaasApiError
        ) {
            return NextResponse.json(
                { error: error.message },
                { status: error.status }
            );
        }

        return NextResponse.json(
            { error: action === "cancel" ? "Não foi possível cancelar a assinatura." : "Não foi possível reativar a assinatura." },
            { status: 500 }
        );
    }
}

export async function DELETE(request: Request) {
    return subscriptionAction(request, "cancel");
}

export async function PATCH(request: Request) {
    return subscriptionAction(request, "reactivate");
}
