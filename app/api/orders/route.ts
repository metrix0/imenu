import { confirmedWhatsAppOrder, finishWhatsAppOrder, lockWhatsAppOrder, WhatsAppOrderError } from "@/lib/services/whatsappOrderDraft";
import { getStaffRestaurant, assertStaffRestaurant } from "@/lib/auth/staffAccess";
import { loadWhatsAppCheckoutRestaurant, quoteWhatsAppOrder } from "@/lib/services/whatsappOrderPricing";
import { LEGACY_CARD_METHOD, isCardAtDeliveryMethod, isCheckoutCardMethodEnabled, isPhysicalPaymentMethod } from "@/lib/payments/deliveryMethods";
import { isItemAvailableForChannel } from "@/lib/menu/itemAvailability";
import { isServiceFeePercentage, readServiceFeeSettings, serviceFeeBaseCents, serviceFeeCents, serviceFeeChannel } from "@/lib/menu/serviceFee";
import { isCategoryAvailable, type CategorySchedule } from "@/lib/menu/categorySchedule";
import { getOrderScheduleDate, getSameDayOrderEarliestAt } from "@/lib/menu/orderAvailability";
import { isStoreOnVacation } from "@/lib/menu/storeHoursOverride";
import { metaCommerceData, metaPurchaseEventId, type MetaCommerceData } from "@/lib/analytics/metaEvents";
import {
    discardMetaPixPurchase, metaContext, metaCustomerFromOrder, metaDestination,
    saveMetaPixPurchase, sendMetaEvent,
} from "@/lib/analytics/metaServer";
import { readCookie, checkoutCookie, structuredAddress, trustCustomer, savedCheckoutProfile } from "@/lib/services/checkoutCustomer";
import { attributeMenuOrder, menuCookie, parseMenuVisit } from "@/lib/services/menuOrdering";
import { orderBlocked } from "@/lib/services/customerBlocks";
import { normalizeCustomerPhone } from "@/lib/services/crmRules";
// app/api/orders/route.ts
import { after, NextResponse } from "next/server";

import {
    query,
    withTransaction,
} from "@/lib/database/sql";
import { createMercadoPagoPixCharge } from "@/lib/payments/mercadoPagoPix";
import { automaticOrderPricing, PromotionPricingError } from "@/lib/promotions/orderPricing";
import { pricePizzaOrderItems } from "@/lib/pizza/orderPricing";
import { PizzaPricingError, pizzaStockItemIds } from "@/lib/pizza/pricing";
import type { AppliedPromotion } from "@/lib/promotions/automatic";
import { promotionPrice } from "@/lib/utils/formatPrice";
import { notifyOrderReady } from "@/lib/push/server";
import { autoAcceptNewOrder, runAutomaticAcceptanceEffects } from "@/lib/services/autoAcceptOrders";
import { requireRestaurantOwner, RestaurantOwnerAuthError } from "@/lib/auth/restaurantOwner";
import { fiscalCpf } from "@/lib/nfce/cpf";
import { loyaltyCycleJoin, loyaltyCount, redeemManagedLoyalty, restoreLoyaltyReward } from "@/lib/services/loyaltyCycles";

export const dynamic = "force-dynamic";

class OrderRequestError extends Error {
    status: number;
    details?: Record<string, unknown>;

    constructor(
        message: string,
        status = 400,
        details?: Record<string, unknown>
    ) {
        super(message);
        this.name = "OrderRequestError";
        this.status = status;
        this.details = details;
    }
}

function assertItemSchedule(item: {
    name: string;
    availability_schedule?: CategorySchedule;
    category_schedule?: CategorySchedule;
}, at: Date) {
    if (!isCategoryAvailable(item.availability_schedule, at) ||
        !isCategoryAvailable(item.category_schedule, at)) {
        throw new OrderRequestError(`${item.name} não está disponível no horário escolhido.`, 409);
    }
}

function normalizePhone(value: unknown): string {
    let digits = String(value ?? "").replace(/\D/g, "");

    if (
        digits.startsWith("55") &&
        (digits.length === 12 || digits.length === 13)
    ) {
        digits = digits.slice(2);
    }

    return digits;
}

function parseIdArray(value: unknown): string[] {
    if (Array.isArray(value)) {
        return value
            .map((item) => String(item))
            .filter(Boolean);
    }

    if (typeof value === "string") {
        try {
            const parsed = JSON.parse(value);

            return Array.isArray(parsed)
                ? parsed
                      .map((item) => String(item))
                      .filter(Boolean)
                : [];
        } catch {
            return [];
        }
    }

    return [];
}

function getCartItemId(item: any): string {
    return String(
        item?.item_id || item?.base_item_id || ""
    );
}

function getSelectedSubitems(item: any): any[] {
    return Array.isArray(item?.selectedSubitems)
        ? item.selectedSubitems
        : [];
}

async function cancelUnpaidOnlineOrder(
    orderId: string
): Promise<void> {
    await withTransaction(async (client) => {
        const orderResult = await client.query(
            `
                SELECT
                    id,
                    restaurant_id,
                    customer_phone,
                    status,
                    payment_ref,
                    loyalty_points_used, loyalty_reward_cycle_id
                FROM orders
                WHERE id = $1
                FOR UPDATE
            `,
            [orderId]
        );

        const order = orderResult.rows[0];

        if (
            !order ||
            order.status !==
                "pending_online_payment" ||
            order.payment_ref
        ) {
            return;
        }

        const orderItemsResult =
            await client.query(
                `
                    SELECT item_id, quantity, pizza
                    FROM order_items
                    WHERE order_id = $1
                `,
                [orderId]
            );

        for (const orderItem of orderItemsResult.rows) {
            for (const stockItemId of pizzaStockItemIds(orderItem)) {
            await client.query(
                `
                    UPDATE items
                    SET
                        stock_quantity =
                            stock_quantity + $1,
                        is_available = true
                    WHERE id = $2
                      AND stock_enabled = true
                `,
                [
                    Number(orderItem.quantity) || 0,
                    stockItemId,
                ]
            );
            }
        }

        const pointsUsed =
            Number(order.loyalty_points_used) || 0;
        const cleanPhone = normalizePhone(
            order.customer_phone
        );

        if (
            pointsUsed > 0 &&
            (cleanPhone.length === 10 ||
                cleanPhone.length === 11)
        ) {
            await restoreLoyaltyReward(client, order, cleanPhone, pointsUsed);
        }

        await client.query(
            `
                UPDATE orders
                SET
                    status =
                        'canceled'::public.order_status,
                    loyalty_points_used = 0,
                    loyalty_reward_cycle_id = NULL,
                    updated_at = NOW()
                WHERE id = $1
            `,
            [orderId]
        );
    });
}

export async function POST(request: Request) {
    const whatsapp = confirmedWhatsAppOrder(request);
    let body: any;

    try {
        body = await request.json();
    } catch {
        return NextResponse.json(
            { error: "Invalid JSON" },
            { status: 400 }
        );
    }

    try {
        const stockCheckOnly =
            new URL(request.url).searchParams.get("stock_check") === "1";

        const {
            restaurantId,
            customer_name,
            customer_phone,
            customer_address,
            items: requestedItems,
            delivery_fee_cents,
            delivery_time_minutes,
            paymentMethod,
            coupon_id,
            coupon_code,
            coupon_discount_cents,
            coupon_type,
            is_delivery,
            scheduled_for,
            table_token,
            table_id,
            expected_promotion,
            service_fee_percentage,
            expected_service_fee_cents,
            panel_order,
        } = body;

        let items = requestedItems;
        let appliedPromotion: AppliedPromotion | null = null;
        let promotionCouponDiscount: number | null = null;

        const isTableOrder =
            String(is_delivery || "").toLowerCase() === "mesa";
        const isCounterOrder = is_delivery === "balcao";

        if (
            !Array.isArray(items) ||
            items.length === 0 ||
            !restaurantId ||
            (!isTableOrder && !paymentMethod)
        ) {
            throw new OrderRequestError(
                "Campos obrigatórios incompletos."
            );
        }

        if (isTableOrder && panel_order !== true && !String(customer_name || "").trim()) {
            throw new OrderRequestError("Informe seu nome.");
        }

        const staff = await getStaffRestaurant(request);
        if (staff) {
            assertStaffRestaurant(staff, restaurantId);
            if (panel_order !== true || is_delivery !== "mesa" || !table_id) {
                throw new RestaurantOwnerAuthError("Acesso negado.", 403);
            }
        } else if (panel_order === true || isCounterOrder) {
            await requireRestaurantOwner(request, restaurantId);
        }
        if (isCounterOrder) {
            if (panel_order !== true) {
                throw new OrderRequestError("Pedidos de balcão devem ser feitos pelo painel.");
            }
            if (!isPhysicalPaymentMethod(paymentMethod)) {
                throw new OrderRequestError("No balcão, use dinheiro, cartão ou Pix.");
            }
        }
        if (panel_order === true && !["entrega", "retirada", "balcao", "mesa"].includes(is_delivery)) {
            throw new OrderRequestError("Selecione um destino válido para o pedido.");
        }

        if (stockCheckOnly) {
            const paused = await query("SELECT id FROM restaurants WHERE id = $1 AND paused_at IS NOT NULL", [restaurantId]);
            if (paused.rows.length) throw new OrderRequestError("Esta loja está temporariamente indisponível.", 409);
            const requestedTime = !isTableOrder && scheduled_for ? new Date(scheduled_for) : null;
            const availabilityTime = requestedTime && Number.isFinite(requestedTime.getTime()) ? requestedTime : new Date();
            const requestedQuantities = new Map<string, number>();

            for (const cartItem of items) {
                const requestedQuantity = Number(cartItem?.qty);

                if (
                    !Number.isInteger(requestedQuantity) ||
                    requestedQuantity <= 0
                ) {
                    throw new OrderRequestError(
                        `Quantidade inválida para ${
                            cartItem?.name || "um item"
                        }.`
                    );
                }

                for (const stockItemId of pizzaStockItemIds(cartItem)) {
                    if (!stockItemId) {
                        throw new OrderRequestError(
                            "Um item do pedido não foi identificado."
                        );
                    }

                    requestedQuantities.set(
                        stockItemId,
                        (requestedQuantities.get(stockItemId) || 0) +
                            requestedQuantity
                    );
                }
            }

            for (const [itemId, requestedQuantity] of requestedQuantities) {
                const itemResult = await query(
                    `
                        SELECT
                            id,
                            restaurant_id,
                            name,
                            stock_enabled,
                            stock_quantity,
                            is_available,
                            available_for_delivery,
                            available_for_salao,
                            availability_schedule,
                            (SELECT availability_schedule FROM categories WHERE id = items.category_id) AS category_schedule,
                            (SELECT is_paused FROM categories WHERE id = items.category_id) AS category_paused
                        FROM items
                        WHERE id = $1
                        LIMIT 1
                    `,
                    [itemId]
                );
                const databaseItem = itemResult.rows[0];

                if (
                    !databaseItem ||
                    String(databaseItem.restaurant_id) !==
                        String(restaurantId)
                ) {
                    throw new OrderRequestError(
                        "Um item não pertence a este restaurante."
                    );
                }

                const availableStock =
                    Number(databaseItem.stock_quantity) || 0;

                if (
                    databaseItem.stock_enabled === true &&
                    availableStock < requestedQuantity
                ) {
                    throw new OrderRequestError(
                        `Estoque insuficiente para ${databaseItem.name}.`,
                        409,
                        {
                            code: "INSUFFICIENT_STOCK",
                            item_name: databaseItem.name,
                            available_stock: availableStock,
                            requested_quantity: requestedQuantity,
                        }
                    );
                }

                if (!isItemAvailableForChannel(databaseItem, is_delivery)) {
                    throw new OrderRequestError(`${databaseItem.name} não está disponível para este destino.`, 409);
                }

                if (panel_order !== true) assertItemSchedule(databaseItem, availabilityTime);

                if (databaseItem.is_available === false || databaseItem.category_paused === true) {
                    throw new OrderRequestError(
                        `${databaseItem.name} não está disponível.`,
                        409
                    );
                }
            }

            return NextResponse.json({ ok: true });
        }

        const uuidPattern =
            /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
        const tableToken = String(table_token || "").trim();
        const selectedTableId = table_id ? String(table_id).trim() : null;
        if (
            isTableOrder &&
            (!uuidPattern.test(tableToken) ||
                (selectedTableId !== null &&
                    !uuidPattern.test(selectedTableId)))
        ) {
            throw new OrderRequestError("QR Code de mesa inválido.");
        }

        if (!isTableOrder && panel_order !== true) {
            const phone = normalizeCustomerPhone(customer_phone);
            if (!phone) throw new OrderRequestError("Informe o telefone com DDD.");
            if (await orderBlocked(request, restaurantId, phone)) {
                throw new OrderRequestError("Não foi possível concluir o pedido. Entre em contato com a loja.", 403);
            }
        }

        const preorderSettings = !isTableOrder
            ? (await query(
                "SELECT preorder_only, preorder_availability_json, preorder_min_days, delivery_disabled, delivery_fee_mode, delivery_fee_json, delivery_neighborhood_fee_json, availability_json, is_closed, manual_open_until, paused_at, vacation_period FROM public.restaurants WHERE id = $1 LIMIT 1",
                [restaurantId]
            )).rows[0]
            : null;
        if (preorderSettings?.paused_at) throw new OrderRequestError("Esta loja está temporariamente indisponível.", 409);
        if (preorderSettings?.delivery_disabled === true && is_delivery !== "retirada" && !isCounterOrder) {
            throw new OrderRequestError("Este restaurante aceita apenas retiradas.");
        }
        if (panel_order !== true && is_delivery === "entrega" && preorderSettings &&
            preorderSettings.delivery_fee_mode !== "neighborhood" &&
            (!Array.isArray(preorderSettings.delivery_fee_json) || preorderSettings.delivery_fee_json.length === 0)) {
            throw new OrderRequestError("O restaurante não tem faixas de entrega cadastradas.", 409);
        }
        if (preorderSettings?.preorder_only === true && !scheduled_for && panel_order !== true) {
            throw new OrderRequestError("É obrigatório agendar a data e o horário da encomenda.");
        }

        let scheduledFor: Date | null = null;
        if (!isTableOrder && scheduled_for) {
            const now = new Date();
            const parsedScheduledFor = new Date(scheduled_for);
            if (
                Number.isNaN(parsedScheduledFor.getTime()) ||
                parsedScheduledFor.getTime() <= now.getTime()
            ) {
                throw new OrderRequestError(
                    "Horário de agendamento inválido."
                );
            }
            if (panel_order !== true && preorderSettings &&
                getOrderScheduleDate(parsedScheduledFor) === getOrderScheduleDate(now)) {
                const earliest = getSameDayOrderEarliestAt(preorderSettings, now);
                if (earliest !== null && parsedScheduledFor.getTime() < earliest) {
                    throw new OrderRequestError("O horário escolhido é anterior ao prazo máximo de entrega. Selecione um horário mais tarde.");
                }
            }
            scheduledFor = parsedScheduledFor;
        }

        if (panel_order !== true && isStoreOnVacation(preorderSettings?.vacation_period, scheduledFor ?? new Date())) {
            throw new OrderRequestError("O restaurante está em férias na data escolhida.", 409);
        }

        if (preorderSettings?.preorder_only === true && scheduledFor) {
            // Validate the same weekly schedule and minimum advance days used by the checkout.
            const timeFormatter = new Intl.DateTimeFormat("en-US", {
                timeZone: "America/Sao_Paulo",
                weekday: "short",
                year: "numeric",
                month: "2-digit",
                day: "2-digit",
                hour: "2-digit",
                minute: "2-digit",
                hourCycle: "h23",
            });
            const zonedParts = (date: Date) =>
                Object.fromEntries(timeFormatter.formatToParts(date).map(({ type, value }) => [type, value]));
            const nowParts = zonedParts(new Date());
            const scheduledParts = zonedParts(scheduledFor);
            const dateDay = (parts: Record<string, string>) =>
                Date.UTC(Number(parts.year), Number(parts.month) - 1, Number(parts.day));
            const daysAhead = (dateDay(scheduledParts) - dateDay(nowParts)) / 86_400_000;
            if (daysAhead < preorderSettings.preorder_min_days) {
                throw new OrderRequestError("A data não respeita a antecedência mínima para encomendas.");
            }

            const weekDay = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"]
                .indexOf(scheduledParts.weekday);
            const requestedMinutes = Number(scheduledParts.hour) * 60 + Number(scheduledParts.minute);
            const windows = preorderSettings.preorder_availability_json?.[String(weekDay)];
            const minuteValue = (time: string) => {
                const parts = /^(\d{2}):(\d{2})$/.exec(time);
                if (!parts) return -1;
                return Number(parts[1]) * 60 + Number(parts[2]);
            };
            const validSlot = Array.isArray(windows) && windows.some((slot: { open?: string; close?: string }) => {
                const start = minuteValue(String(slot.open ?? ""));
                const end = slot.close === "00:00" || slot.close === "24:00"
                    ? 1439
                    : minuteValue(String(slot.close ?? ""));
                return start >= 0 && end >= start && requestedMinutes >= start &&
                    requestedMinutes <= end && (requestedMinutes - start) % 15 === 0;
            });
            if (!validSlot) {
                throw new OrderRequestError("Horário indisponível para encomendas. Selecione outro horário.");
            }
        }

        const isPickup =
            isTableOrder || is_delivery === "retirada";
        const safeDeliveryFeeCents = isPickup || isCounterOrder
            ? 0
            : Math.max(
                  Number(delivery_fee_cents) || 0,
                  0
              );

        let subtotal = items.reduce(
            (totalValue: number, item: any) =>
                totalValue +
                (promotionPrice(item) ?? Number(item?.total_cents) ?? 0),
            0
        );

        let safeCouponDiscount = isTableOrder
            ? 0
            : coupon_type === "delivery" &&
            isPickup
                ? 0
                : Number(coupon_discount_cents) >
                    0
                  ? Math.min(
                        Number(
                            coupon_discount_cents
                        ),
                        subtotal
                    )
                  : 0;

        let total = Math.max(
            subtotal +
                safeDeliveryFeeCents -
                safeCouponDiscount,
            0
        );

        const programResult = isTableOrder
            ? { rows: [] }
            : await query(
                  `
                SELECT
                    goal_count,
                    reward_item_id,
                    reward_subitem_ids,
                    to_jsonb(loyalty_programs)->'additional_rewards' AS additional_rewards
                FROM loyalty_programs
                WHERE restaurant_id = $1
                  AND active = true
                  AND goal_count > 0
                LIMIT 1
            `,
            [restaurantId]
              );

        const program =
            programResult.rows[0] || null;

        const configuredRewards = new Map<string, unknown>();
        if (program?.reward_item_id) configuredRewards.set(String(program.reward_item_id), program.reward_subitem_ids);
        for (const reward of program?.additional_rewards ?? []) {
            configuredRewards.set(reward.item_id, reward.subitem_ids);
        }

        const rewardItems = items.filter(
            (item: any) => {
                const itemId = getCartItemId(item);
                const matchesConfiguredReward =
                    program?.reward_item_id && String(itemId) === String(program.reward_item_id) &&
                    Number(item.total_cents) === 0;

                return (
                    item?.is_reward === true ||
                    matchesConfiguredReward
                );
            }
        );

        const rewardItemSet = new Set(rewardItems);
        const cleanPhone = normalizePhone(
            customer_phone
        );
        let pointsToDeduct = 0;

        if (rewardItems.length > 0) {
            if (!program) {
                throw new OrderRequestError(
                    "Programa de fidelidade inativo."
                );
            }

            if (
                cleanPhone.length !== 10 &&
                cleanPhone.length !== 11
            ) {
                throw new OrderRequestError(
                    "Telefone necessário para resgate."
                );
            }

            const redeemedIds = new Set(rewardItems.map(getCartItemId));
            if (rewardItems.length !== configuredRewards.size ||
                redeemedIds.size !== configuredRewards.size ||
                [...redeemedIds].some(id => !configuredRewards.has(id))) {
                throw new OrderRequestError("A recompensa mudou. Remova o prêmio da sacola e resgate a recompensa completa.");
            }

            for (const rewardItem of rewardItems) {
                const rewardItemId =
                    getCartItemId(rewardItem);

                if (
                    Number(rewardItem.qty) !== 1 ||
                    Number(rewardItem.total_cents) !==
                        0 ||
                    Number(
                        rewardItem.unit_price_cents
                    ) !== 0
                ) {
                    throw new OrderRequestError(
                        "A recompensa deve ter quantidade 1 e valor zero."
                    );
                }

                const rewardSubitemIds = new Set(
                    parseIdArray(
                        configuredRewards.get(rewardItemId)
                    )
                );

                const selectedRewardSubitems =
                    getSelectedSubitems(rewardItem);
                const selectedRewardIds =
                    selectedRewardSubitems.map(
                        (subitem: any) =>
                            String(
                                subitem?.subitemId || ""
                            )
                    );

                if (
                    new Set(selectedRewardIds).size !==
                    selectedRewardIds.length
                ) {
                    throw new OrderRequestError(
                        "A recompensa possui complementos duplicados."
                    );
                }

                const invalidRewardSubitem =
                    selectedRewardIds.some(
                        (subitemId: string) =>
                            !rewardSubitemIds.has(
                                subitemId
                            )
                    );

                if (invalidRewardSubitem) {
                    throw new OrderRequestError(
                        "A recompensa contém um complemento não configurado."
                    );
                }
            }

            pointsToDeduct = Math.max(
                1,
                Math.round(
                    Number(program.goal_count) ||
                        10
                )
            );
        }

        const deliveryTime = isTableOrder || isCounterOrder
            ? 0
            : Math.max(Number(delivery_time_minutes) || 40, 0);
        const eta = scheduledFor ?? new Date(
            Date.now() +
                deliveryTime * 60_000
        );
        let isOnlinePix = !isTableOrder &&
            paymentMethod === "pix" &&
            total > 0;
        let orderStatus = isOnlinePix
            ? "pending_online_payment"
            : "pending_physical_payment";

        const transactionResult =
            await withTransaction(
                async (client) => {
                    if (whatsapp) {
                        const existingOrderId = await lockWhatsAppOrder(client, whatsapp);
                        if (existingOrderId) return { orderId: existingOrderId, slug: null, reused: true };
                        const restaurant = await loadWhatsAppCheckoutRestaurant(client, restaurantId);
                        const quote = await quoteWhatsAppOrder(client, restaurant, whatsapp.draft, whatsapp.point);
                        if (quote.hash !== whatsapp.draft.quote.hash) {
                            throw new WhatsAppOrderError("O pedido mudou. Peça um novo resumo e confira os valores.");
                        }
                    }
                    let validatedTable: {
                        id: string;
                        name: string;
                    } | null = null;

                    if (isTableOrder) {
                        const tableResult = await client.query(
                            `
                                SELECT table_entry.id, table_entry.name
                                FROM public.restaurant_tables AS table_entry
                                WHERE table_entry.restaurant_id = $1
                                  AND table_entry.is_active = true
                                  AND (
                                        (
                                            table_entry.id = $3::uuid
                                            AND (
                                                EXISTS (SELECT 1 FROM public.restaurant_qr_settings qr
                                                    WHERE qr.restaurant_id=$1 AND qr.universal_token=$2::uuid)
                                                OR EXISTS (SELECT 1 FROM public.restaurant_addons legacy
                                                    WHERE legacy.restaurant_id=$1
                                                      AND legacy.product_key IN ('qr_code_mesa','ia_plus')
                                                      AND legacy.universal_token=$2::uuid)
                                            )
                                        )
                                     OR (
                                            table_entry.public_token = $2::uuid
                                            AND (
                                                $3::uuid IS NULL
                                                OR table_entry.id = $3::uuid
                                            )
                                        )
                                  )
                                LIMIT 1
                            `,
                            [restaurantId, tableToken, selectedTableId]
                        );

                        validatedTable = tableResult.rows[0] || null;
                        if (!validatedTable) {
                            throw new OrderRequestError(
                                "Mesa inválida ou QR Code inativo."
                            );
                        }
                    }

                    const restaurantResult = await client.query(
                        "SELECT url_slug, automatic_promotions, pizza_settings, allowed_payment_methods, paused_at, auto_accept_orders, vacation_period, service_fee_settings FROM restaurants WHERE id = $1 FOR SHARE",
                        [restaurantId]
                    );
                    if (!restaurantResult.rows[0]) throw new OrderRequestError("Restaurante não encontrado.");
                    if (restaurantResult.rows[0].paused_at) throw new OrderRequestError("Esta loja está temporariamente indisponível.", 409);
                    if (panel_order !== true && isStoreOnVacation(restaurantResult.rows[0].vacation_period, scheduledFor ?? new Date())) {
                        throw new OrderRequestError("O restaurante está em férias na data escolhida.", 409);
                    }
                    const fiscalEnvironment = process.env.NFCE_ENV && panel_order !== true && !whatsapp && !isTableOrder && !isCounterOrder && !isPickup
                        ? await (await import("@/lib/nfce/service")).deliveryFiscalEnvironment(restaurantId, client) : null;
                    const recipientCpf = fiscalEnvironment ? fiscalCpf(body.recipient_cpf) : null;
                    if (fiscalEnvironment && !recipientCpf) throw new OrderRequestError("Informe um CPF válido para a nota fiscal da entrega.", 409, { fiscal_cpf_required: true });
                    if (fiscalEnvironment && !String(customer_name || "").trim()) throw new OrderRequestError("Informe seu nome para a nota fiscal da entrega.");
                    if (!isTableOrder && panel_order !== true &&
                        (isCardAtDeliveryMethod(paymentMethod) || paymentMethod === LEGACY_CARD_METHOD) &&
                        !isCheckoutCardMethodEnabled(paymentMethod, restaurantResult.rows[0].allowed_payment_methods)) {
                        throw new OrderRequestError("Esta forma de pagamento não está disponível. Escolha outra opção.", 409);
                    }
                    if (items.some((item: any) => item.pizza != null)) {
                        items = await pricePizzaOrderItems(client, restaurantId, restaurantResult.rows[0].pizza_settings, items);
                        subtotal = items.reduce((sum: number, item: any) => sum + (promotionPrice(item) ?? Number(item.total_cents) ?? 0), 0);
                        safeCouponDiscount = Math.min(safeCouponDiscount, subtotal);
                        total = Math.max(0, subtotal + safeDeliveryFeeCents - safeCouponDiscount);
                        isOnlinePix = !isTableOrder && paymentMethod === "pix" && total > 0;
                        orderStatus = isOnlinePix ? "pending_online_payment" : "pending_physical_payment";
                    }
                    // Panel orders use the same active product prices/promotions as the storefront.
                    if (panel_order === true) {
                        const ids = [...new Set(items.map((item: any) => String(item.base_item_id || item.item_id || "")))];
                        const currentPromotions = await client.query(
                            `SELECT p.item_id, p.type, p.value FROM promotions p
                             WHERE p.restaurant_id = $1 AND p.item_id = ANY($2::uuid[])
                             AND p.active = true AND p.starts_at <= NOW()
                             AND (p.ends_at >= NOW() OR p.ends_at IS NULL)`,
                            [restaurantId, ids],
                        );
                        const promotionsByItem = new Map(currentPromotions.rows.map(p => [p.item_id, { type: p.type, value: p.value }]));
                        items = items.map((item: any) => ({
                            ...item,
                            promotion: promotionsByItem.get(String(item.base_item_id || item.item_id)) || undefined,
                        }));
                        subtotal = items.reduce((sum: number, item: any) => sum + (promotionPrice(item) ?? Number(item.total_cents) ?? 0), 0);
                        total = Math.max(0, subtotal + safeDeliveryFeeCents - safeCouponDiscount);
                    }
                    const pricing = await automaticOrderPricing(client, {
                        restaurantId, promotions: restaurantResult.rows[0].automatic_promotions,
                        items: items.map((item: any) => rewardItemSet.has(item) ? Object.assign(item, { is_reward: true }) : item),
                        subtotal_cents: subtotal, delivery_cents: safeDeliveryFeeCents,
                        coupon_discount_cents: safeCouponDiscount, coupon_type,
                        channel: isTableOrder || isCounterOrder ? "mesa" : "delivery", pickup: isPickup,
                        at: scheduledFor ?? new Date(),
                    });
                    if (expected_promotion && (whatsapp || panel_order === true || pricing.result.promotion || expected_promotion.id) && (
                        expected_promotion.id !== (pricing.result.promotion?.id || null) ||
                        expected_promotion.total_cents !== pricing.result.total_cents
                    )) throw new OrderRequestError("A promoção ou os preços mudaram. Atualize a sacola e confira o total antes de confirmar novamente.", 409);
                    if (pricing.result.promotion) {
                        items = pricing.items;
                        subtotal = pricing.subtotal_cents;
                        appliedPromotion = pricing.result.promotion;
                        promotionCouponDiscount = pricing.result.coupon_discount_cents;
                        // Legacy printers read this field as the total discount.
                        // applied_promotion keeps the automatic/coupon breakdown.
                        safeCouponDiscount = pricing.result.discount_cents;
                        total = pricing.result.total_cents;
                    }

                    let serviceFee = 0;
                    const settings = readServiceFeeSettings(restaurantResult.rows[0].service_fee_settings);
                    const channel = serviceFeeChannel(isTableOrder, isPickup);
                    const offersServiceFee = !whatsapp && panel_order !== true && !isCounterOrder && settings.channels.includes(channel);
                    if (offersServiceFee && settings.required && service_fee_percentage == null) {
                        throw new OrderRequestError("Selecione uma taxa de serviço para confirmar o pedido.", 409);
                    }
                    if (service_fee_percentage != null) {
                        if (!offersServiceFee || !isServiceFeePercentage(service_fee_percentage) ||
                            !settings.percentages.includes(service_fee_percentage)) {
                            throw new OrderRequestError("A taxa de serviço mudou. Confira as opções antes de confirmar novamente.", 409);
                        }
                        const deliveryDiscount = pricing.result.promotion ? pricing.result.delivery_discount_cents ?? 0
                            : coupon_type === "delivery" ? safeCouponDiscount : 0;
                        serviceFee = serviceFeeCents(serviceFeeBaseCents(total, safeDeliveryFeeCents, deliveryDiscount), service_fee_percentage);
                        if (expected_service_fee_cents !== serviceFee) {
                            throw new OrderRequestError("O valor da taxa de serviço mudou. Confira o total antes de confirmar novamente.", 409);
                        }
                        total += serviceFee;
                    }
                    isOnlinePix = !isTableOrder && paymentMethod === "pix" && total > 0;
                    orderStatus = isOnlinePix ? "pending_online_payment" : "pending_physical_payment";

                    const lockedItems =
                        new Map<string, any>();
                    const requestedQuantities =
                        new Map<string, number>();

                    for (const cartItem of items) {
                        const itemId =
                            getCartItemId(cartItem);
                        const requestedQuantity =
                            Number(cartItem?.qty);

                        if (!itemId) {
                            throw new OrderRequestError(
                                "Um item do pedido não foi identificado."
                            );
                        }

                        if (
                            !Number.isInteger(
                                requestedQuantity
                            ) ||
                            requestedQuantity <= 0
                        ) {
                            throw new OrderRequestError(
                                `Quantidade inválida para ${
                                    cartItem?.name ||
                                    "um item"
                                }.`
                            );
                        }

                        for (const stockItemId of pizzaStockItemIds(cartItem)) {
                            requestedQuantities.set(stockItemId, (requestedQuantities.get(stockItemId) || 0) + requestedQuantity);
                        }
                    }

                    const availabilityTime = scheduledFor ?? new Date();
                    for (const [
                        itemId,
                        requestedQuantity,
                    ] of [...requestedQuantities].sort(([a], [b]) => a.localeCompare(b))) {
                        const itemResult =
                            await client.query(
                                `
                                    SELECT
                                        id,
                                        restaurant_id,
                                        name,
                                        stock_enabled,
                                        stock_quantity,
                                        is_available,
                                        available_for_delivery,
                                        available_for_salao,
                                        availability_schedule,
                                        (SELECT availability_schedule FROM categories WHERE id = items.category_id) AS category_schedule,
                            (SELECT is_paused FROM categories WHERE id = items.category_id) AS category_paused
                                    FROM items
                                    WHERE id = $1
                                    FOR UPDATE
                                `,
                                [itemId]
                            );

                        const databaseItem =
                            itemResult.rows[0];

                        if (
                            !databaseItem ||
                            String(
                                databaseItem.restaurant_id
                            ) !==
                                String(
                                    restaurantId
                                )
                        ) {
                            throw new OrderRequestError(
                                "Um item não pertence a este restaurante."
                            );
                        }

                        if (!isItemAvailableForChannel(databaseItem, is_delivery)) {
                            throw new OrderRequestError(`${databaseItem.name} não está disponível para este destino.`, 409);
                        }

                        if (panel_order !== true) assertItemSchedule(databaseItem, availabilityTime);

                        const availableStock =
                            Number(
                                databaseItem.stock_quantity
                            ) || 0;

                        if (
                            databaseItem.stock_enabled ===
                                true &&
                            availableStock <
                                requestedQuantity
                        ) {
                            throw new OrderRequestError(
                                `Estoque insuficiente para ${databaseItem.name}.`,
                                409,
                                {
                                    code: "INSUFFICIENT_STOCK",
                                    item_name: databaseItem.name,
                                    available_stock: availableStock,
                                    requested_quantity: requestedQuantity,
                                }
                            );
                        }

                        if (
                            databaseItem.is_available ===
                            false || databaseItem.category_paused === true
                        ) {
                            throw new OrderRequestError(
                                `${databaseItem.name} não está disponível.`
                            );
                        }

                        lockedItems.set(
                            itemId,
                            databaseItem
                        );
                    }

                    let rewardCycleId: string | null = null;
                    if (rewardItems.length > 0) {
                        const phoneCandidates = [
                            cleanPhone,
                            `55${cleanPhone}`,
                        ];

                        const balanceResult =
                            await client.query(
                                `
                                    SELECT b.id, b.customer_phone, b.current_count, b.expiry_managed
                                    FROM loyalty_balances b
                                    ${loyaltyCycleJoin}
                                    WHERE b.restaurant_id = $1
                                      AND b.customer_phone = ANY($2::text[])
                                      AND (${loyaltyCount}) >= $3
                                      AND EXISTS (SELECT 1 FROM loyalty_programs p
                                          WHERE p.restaurant_id=b.restaurant_id AND p.active=true FOR SHARE)
                                    ORDER BY
                                        CASE
                                            WHEN b.customer_phone =
                                                $4
                                                THEN 0
                                            ELSE 1
                                        END
                                    LIMIT 1
                                    FOR UPDATE OF b
                                `,
                                [
                                    restaurantId,
                                    phoneCandidates,
                                    pointsToDeduct,
                                    cleanPhone,
                                ]
                            );

                        const balancePhone =
                            balanceResult.rows[0]
                                ?.customer_phone;

                        if (!balancePhone) {
                            throw new OrderRequestError(
                                "Saldo de fidelidade insuficiente para este prêmio."
                            );
                        }

                        const balance = balanceResult.rows[0];
                        if (balance.expiry_managed) {
                            rewardCycleId = await redeemManagedLoyalty(client, balance, pointsToDeduct);
                            if (!rewardCycleId) throw new OrderRequestError("Saldo de fidelidade insuficiente ou expirado para este prêmio.");
                        } else {
                        const deductionResult =
                            await client.query(
                                `
                                    UPDATE loyalty_balances
                                    SET current_count =
                                        current_count - $1
                                    WHERE restaurant_id = $2
                                      AND customer_phone = $3
                                      AND current_count >= $1
                                    RETURNING current_count
                                `,
                                [
                                    pointsToDeduct,
                                    restaurantId,
                                    balancePhone,
                                ]
                            );

                        if (
                            deductionResult.rowCount ===
                            0
                        ) {
                            throw new OrderRequestError(
                                "Saldo de fidelidade insuficiente para este prêmio."
                            );
                        }
                        }
                    }

                    const orderResult =
                        await client.query(
                            `
                                INSERT INTO orders (
                                    restaurant_id,
                                    status,
                                    subtotal_cents,
                                    delivery_cents,
                                    total_cents,
                                    customer_name,
                                    customer_phone,
                                    customer_address,
                                    delivery_eta,
                                    scheduled_for,
                                    payment_method,
                                    is_delivery,
                                    loyalty_points_used,
                                    coupon_id,
                                    coupon_code,
                                    coupon_discount_cents,
                                    table_id,
                                    table_name_snapshot,
                                    applied_promotion,
                                    whatsapp_chat_id,
                                    service_fee_percentage,
                                    service_fee_cents
                                )
                                VALUES (
                                    $1,
                                    $2,
                                    $3,
                                    $4,
                                    $5,
                                    $6,
                                    $7,
                                    $8,
                                    $9,
                                    $10,
                                    $11,
                                    $12,
                                    $13,
                                    $14,
                                    $15,
                                    $16,
                                    $17,
                                    $18,
                                    $19::jsonb,
                                    $20,
                                    $21,
                                    $22
                                )
                                RETURNING id
                            `,
                            [
                                restaurantId,
                                orderStatus,
                                subtotal,
                                safeDeliveryFeeCents,
                                total,
                                String(customer_name || "").trim() || null,
                                isTableOrder ? null : customer_phone ?? null,
                                isPickup || isCounterOrder
                                    ? null
                                    : customer_address ??
                                      null,
                                eta,
                                scheduledFor,
                                isTableOrder ? null : paymentMethod,
                                isTableOrder
                                    ? "mesa"
                                    : isCounterOrder
                                      ? "balcao"
                                    : isPickup
                                      ? "retirada"
                                      : recipientCpf ? "entrega" : is_delivery ??
                                      null,
                                pointsToDeduct,
                                isTableOrder || promotionCouponDiscount === 0 ? null : coupon_id ?? null,
                                isTableOrder || promotionCouponDiscount === 0 ? null : coupon_code ?? null,
                                safeCouponDiscount > 0
                                    ? safeCouponDiscount
                                    : null,
                                validatedTable?.id ?? null,
                                validatedTable?.name ?? null,
                                appliedPromotion ? JSON.stringify(appliedPromotion) : null,
                                whatsapp?.chatId ?? null,
                                service_fee_percentage ?? null,
                                service_fee_percentage != null ? serviceFee : null,
                            ]
                        );

                    const orderId =
                        orderResult.rows[0].id;
                    if (rewardCycleId) await client.query("UPDATE orders SET loyalty_reward_cycle_id=$2 WHERE id=$1", [orderId, rewardCycleId]);

                    const crmAddress = isPickup || isCounterOrder || isTableOrder ? null : structuredAddress(body.customer_address_details);
                    if (recipientCpf && fiscalEnvironment) {
                        const { sealFiscalRecipient } = await import("@/lib/nfce/sefaz");
                        const encrypted = sealFiscalRecipient(restaurantId, orderId, fiscalEnvironment, {
                            cpf: recipientCpf, city: crmAddress?.cidade, state: crmAddress?.estado,
                        });
                        await client.query(`INSERT INTO public.nfce_order_details (restaurant_id,order_id,recipient_cpf_encrypted)
                            VALUES ($1,$2,$3)`, [restaurantId, orderId, encrypted]);
                    }

                    const crmPhone = normalizeCustomerPhone(customer_phone);
                    if (crmPhone && !isTableOrder) {
                        await client.query(`UPDATE customers SET address=coalesce($3::jsonb,address),updated_at=now() WHERE restaurant_id=$1 AND phone=$2`,[restaurantId,crmPhone,crmAddress ? JSON.stringify(crmAddress) : null]);
                    }
                    const crmSession = readCookie(request,checkoutCookie(restaurantId));
                    if (/^[0-9a-f-]{36}$/i.test(crmSession)) {
                        await client.query(`UPDATE checkout_sessions SET order_id=$1,completed_at=now(),items='[]',updated_at=now() WHERE id=$2 AND restaurant_id=$3 AND completed_at IS NULL`,[orderId,crmSession,restaurantId]);
                    }

                    for (const cartItem of items) {
                        const itemId =
                            getCartItemId(cartItem);
                        const selectedSubitems =
                            getSelectedSubitems(
                                cartItem
                            );
                        const isRewardItem =
                            rewardItemSet.has(cartItem);

                        // This optional cap does not change existing unlimited groups.
                        const quantitiesByOption = new Map<string, number>();
                        for (const selected of selectedSubitems) {
                            const id = String(selected?.subitemId || "");
                            if (!id) continue;
                            const quantity = isRewardItem ? 1 : Math.max(
                                1, Math.min(99, Math.round(Number(selected?.quantity) || 1))
                            );
                            quantitiesByOption.set(id, (quantitiesByOption.get(id) || 0) + quantity);
                        }
                        if (quantitiesByOption.size) {
                            const capped = await client.query(
                                `SELECT s.id, g.max_per_option
                                 FROM subitems s
                                 JOIN item_subcategories g ON g.id = s.item_subcategory_id
                                 WHERE s.id = ANY($1::uuid[]) AND g.item_id = $2
                                   AND g.allow_multiple_units = true AND g.max_per_option IS NOT NULL`,
                                [[...quantitiesByOption.keys()], itemId]
                            );
                            for (const option of capped.rows) {
                                if ((quantitiesByOption.get(String(option.id)) || 0) > Number(option.max_per_option)) {
                                    throw new OrderRequestError("Você selecionou mais unidades de um complemento do que o permitido. Atualize as escolhas.");
                                }
                            }
                        }

                        const orderItemResult =
                            await client.query(
                                `
                                    INSERT INTO order_items (
                                        order_id,
                                        item_id,
                                        name,
                                        price_cents,
                                        quantity,
                                        observation,
                                        total_cents,
                                        original_value,
                                        pizza
                                    )
                                    VALUES (
                                        $1,
                                        $2,
                                        $3,
                                        $4,
                                        $5,
                                        $6,
                                        $7,
                                        $8,
                                        $9::jsonb
                                    )
                                    RETURNING id
                                `,
                                [
                                    orderId,
                                    itemId,
                                    cartItem.name,
                                    isRewardItem
                                        ? 0
                                        : promotionPrice(
                                              cartItem,
                                              false
                                          ) ??
                                          Number(
                                              cartItem.unit_price_cents
                                          ) ??
                                          0,
                                    Number(
                                        cartItem.qty
                                    ),
                                    cartItem.observation ??
                                        null,
                                    isRewardItem
                                        ? 0
                                        : promotionPrice(
                                              cartItem
                                          ) ??
                                          Number(
                                              cartItem.total_cents
                                          ) ??
                                          0,
                                    isRewardItem
                                        ? 0
                                        : Number(
                                              cartItem.unit_price_cents
                                          ) ||
                                          0,
                                    cartItem.pizza ? JSON.stringify(cartItem.pizza) : null,
                                ]
                            );

                        const orderItemId =
                            orderItemResult.rows[0].id;

                        for (const subitem of selectedSubitems) {
                            const subitemId = String(
                                subitem?.subitemId ||
                                    ""
                            );

                            if (!subitemId) {
                                throw new OrderRequestError(
                                    "Um complemento do pedido não foi identificado."
                                );
                            }

                            const subitemQuantity = isRewardItem
                                ? 1
                                : Math.max(
                                      1,
                                      Math.min(
                                          99,
                                          Math.round(
                                              Number(subitem?.quantity) || 1
                                          )
                                      )
                                  );

                            await client.query(
                                `
                                    INSERT INTO order_item_subitems (
                                        order_item_id,
                                        subitem_id,
                                        name,
                                        price_cents,
                                        quantity
                                    )
                                    VALUES (
                                        $1,
                                        (SELECT id FROM subitems WHERE id = $2),
                                        $3,
                                        $4,
                                        $5
                                    )
                                `,
                                [
                                    orderItemId,
                                    subitemId,
                                    subitem.subitemName,
                                    isRewardItem || cartItem.pizza
                                        ? 0
                                        : Number(
                                              subitem.price_cents
                                          ) ||
                                          0,
                                    subitemQuantity,
                                ]
                            );
                        }

                        for (const stockItemId of pizzaStockItemIds(cartItem)) {
                        const lockedItem =
                            lockedItems.get(stockItemId);

                        if (
                            lockedItem?.stock_enabled ===
                            true
                        ) {
                            await client.query(
                                `
                                    UPDATE items
                                    SET
                                        stock_quantity =
                                            GREATEST(
                                                stock_quantity -
                                                    $1,
                                                0
                                            ),
                                        is_available =
                                            CASE
                                                WHEN
                                                    stock_quantity -
                                                        $1 <=
                                                    0
                                                    THEN false
                                                ELSE
                                                    is_available
                                            END
                                    WHERE id = $2
                                `,
                                [
                                    Number(
                                        cartItem.qty
                                    ),
                                    stockItemId,
                                ]
                            );
                        }
                        }
                    }

                    if (whatsapp) await finishWhatsAppOrder(client, whatsapp, orderId);
                    const autoAccepted = !isOnlinePix && restaurantResult.rows[0].auto_accept_orders === true
                        ? await autoAcceptNewOrder((sql, params) => client.query(sql, params), orderId, "pending_physical_payment")
                        : false;
                    return {
                        orderId,
                        autoAccepted,
                        reused: false,
                        slug:
                            restaurantResult.rows[0]
                                ?.url_slug,
                    };
                }
            );

        const {
            orderId,
            slug,
            reused,
            autoAccepted,
        } = transactionResult;
        if (reused) return NextResponse.json({ order_id: orderId });

        const visit = !whatsapp && !panel_order && !isTableOrder && !isCounterOrder
            ? readCookie(request, menuCookie(restaurantId)) : "";
        if (visit) after(() => attributeMenuOrder(restaurantId, orderId, visit).catch(error => {
            console.error("[MENU_ORDER] Attribution failed", error);
        }));

        const rememberCheckout = (response: NextResponse) => {
            const saved = savedCheckoutProfile(request, restaurantId);
            const sameCustomer = saved?.phone === normalizeCustomerPhone(customer_phone);
            const snapshot = sameCustomer && saved?.verified ? undefined : {
                name: String(customer_name || "").slice(0, 100),
                address: structuredAddress(body.customer_address_details),
            };
            // Remember only orders actually created by this browser. Entering a
            // phone number must never grant access to that number's history.
            const recent = visit && process.env.CRON_SECRET && parseMenuVisit(visit)?.id === restaurantId
                ? [orderId, ...(sameCustomer ? saved?.recentOrders ?? [] : [])] : [];
            return trustCustomer(response, restaurantId, customer_phone, snapshot, recent);
        };

        let metaPurchase: MetaCommerceData | undefined;
        let savedPixAttribution = false;
        if (body.meta_tracking === true && panel_order !== true && !isCounterOrder && slug) {
            try {
                const destination = await metaDestination({ id: restaurantId });
                if (destination) {
                    metaPurchase = metaCommerceData(
                        items.map((item: any) => ({ id: getCartItemId(item) || "", quantity: Number(item.qty) })),
                        total,
                        orderId,
                    );
                    if (destination.token) {
                        const customer = metaCustomerFromOrder(
                            { ...body, customer_phone: isTableOrder ? null : customer_phone },
                            !isTableOrder && !isPickup,
                        );
                        const context = metaContext(request, slug, restaurantId, customer);
                        if (isOnlinePix) {
                            await saveMetaPixPurchase(orderId, destination.pixelId, metaPurchase, context);
                            savedPixAttribution = true;
                        } else {
                            const purchase = metaPurchase;
                            after(async () => {
                                try {
                                    await sendMetaEvent(destination, "Purchase", metaPurchaseEventId(orderId), purchase, context);
                                } catch (error) {
                                    console.warn("[META] Offline purchase delivery failed", error);
                                }
                            });
                        }
                    }
                }
            } catch (error) {
                console.warn("[META] Could not prepare purchase tracking", error);
            }
        }

        if (!isOnlinePix) {
            after(async () => {
                try {
                    await notifyOrderReady(orderId);
                } catch (error) {
                    console.error("[ORDERS] Failed to send owner push:", error);
                }
                if (autoAccepted) await runAutomaticAcceptanceEffects(orderId);
            });
            return rememberCheckout(NextResponse.json({
                order_id: orderId,
                payment_type: "offline",
                ...(metaPurchase ? { meta_purchase: metaPurchase } : {}),
                redirect: `/${slug}/${orderId}`,
            }));
        }

        let payment;

        try {
            payment = await createMercadoPagoPixCharge({
                amount: total / 100,
                notificationUrl: new URL(
                    "/api/webhooks/mercadopago",
                    process.env.NEXT_PUBLIC_BASE_URL || request.url
                ).toString(),
                externalReference: orderId.toString(),
                payerName: customer_name ?? null,
                payerEmail: `cliente_${orderId}@fake.com`,
                idempotencyKey: orderId.toString(),
            });
        } catch (paymentError) {
            if (savedPixAttribution) {
                await discardMetaPixPurchase(orderId).catch(error => {
                    console.warn("[META] Could not clear failed Pix attribution", error);
                });
            }
            try {
                await cancelUnpaidOnlineOrder(
                    orderId
                );
            } catch (compensationError) {
                console.error(
                    "[FIDELIDADE] Falha ao restaurar pedido após erro no PIX:",
                    compensationError
                );
            }

            throw paymentError;
        }

        const pixQrBase64 =
            payment.qrCodeBase64 ?? null;
        const pixCopyPaste =
            payment.qrCodeText ?? null;

        await query(
            `
                UPDATE orders
                SET
                    payment_ref = $1,
                    pix_qr_base64 = $2,
                    pix_copia_cola = $3
                WHERE id = $4
            `,
            [
                payment.id?.toString() ?? null,
                pixQrBase64,
                pixCopyPaste,
                orderId,
            ]
        );

        return rememberCheckout(NextResponse.json({
            id: orderId,
            payment_type: "pix",
            ...(metaPurchase ? { meta_purchase: metaPurchase } : {}),
        }));
    } catch (error) {
        console.error(
            "[ORDERS] Falha ao criar pedido:",
            error
        );

        if (error instanceof WhatsAppOrderError) {
            return NextResponse.json({ error: error.message }, { status: 409 });
        }
        if (error instanceof PizzaPricingError) {
            return NextResponse.json({ error: error.message }, { status: 409 });
        }
        if (error instanceof PromotionPricingError) {
            return NextResponse.json({ error: error.message }, { status: 409 });
        }
        if (error instanceof RestaurantOwnerAuthError) {
            return NextResponse.json({ error: error.message }, { status: error.status });
        }
        if (error instanceof OrderRequestError) {
            return NextResponse.json(
                {
                    error: error.message,
                    ...(error.details || {}),
                },
                { status: error.status }
            );
        }

        return NextResponse.json(
            {
                error:
                    error instanceof Error
                        ? error.message
                        : "Erro interno",
            },
            { status: 500 }
        );
    }
}
