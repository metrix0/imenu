"use client";
import { useCheckoutSession } from "@/components/costumer/CheckoutCustomerFields";

import {
    getCartStorageKey,
    useCartStore,
} from "@/lib/stores/costumer/cartStore";
import Button from "@/components/ui/Button";
import { PromotionBadge } from "./PromotionBanner";
import Tooltip from "@/components/ui/Tooltip";
import HybridModal from "@/components/ui/HybridModal";
import { useCheckoutStore } from "@/lib/stores/costumer/checkoutStore";
import { useEffect, useLayoutEffect, useRef, useState, type Ref } from "react";
import type { MenuBackLayer } from "@/lib/menu/navigationHistory";
import {formatPrice, promotionPrice} from "@/lib/utils/formatPrice";
import { captureConsumerEvent } from "@/lib/analytics/captureConsumerEvent";
import { CONSUMER_EVENTS } from "@/lib/analytics/consumerEvents";
import { rememberPixPixelPurchase, trackMetaPixel } from "@/lib/analytics/metaBrowser";
import { metaCommerceData, metaPurchaseEventId, type TrackMetaFunnelEvent } from "@/lib/analytics/metaEvents";
import { useRouter } from "next/navigation";
import type { PromotionResult } from "@/lib/promotions/automatic";
import type { QrTableMenuContext } from "@/lib/qr-table/types";
import { getCheckoutFulfillment } from "@/lib/delivery/restaurantLocation";
import { fiscalCpf } from "@/lib/nfce/cpf";

const viewCartLabel = "Ver Sacola";
const promotionRowStyles = "flex items-center gap-1 md:gap-1.5 whitespace-nowrap [&>[data-ui=badge]]:min-w-0 [&>[data-ui=badge]]:shrink [&>[data-ui=badge]]:leading-tight max-md:[&>[data-ui=badge]]:px-1 max-md:[&>[data-ui=badge]]:py-0.5 max-md:[&>[data-ui=badge]]:!text-[10px]";
type PromotionPlacement = "inline" | "above" | "above-overflow";

export default function CartBar({
                                    barRef,
                                    onOpenCartAction,
                                    cartOpen,
                                    cartClosing,
                                    restaurant,
                                    onCloseCartAction,
    closeItemModalOpen, trackMeta, metaPixelId, slug, tableOrder, selectedTableId,
    selectedTableName, promotionResult, serviceFee, serviceFeeRequired = false, requiresSchedule = false, deliveryCpfRequired = false, onBackLayersChange
                                }: {
    barRef: Ref<HTMLDivElement>;
    onOpenCartAction: () => void,
    cartOpen: boolean,
    cartClosing: boolean,
    restaurant: any,
    onCloseCartAction: () => void;
    closeItemModalOpen: () => void;
    trackMeta?: TrackMetaFunnelEvent;
    metaPixelId?: string | null;
    slug?: string;
    tableOrder?: QrTableMenuContext | null;
    selectedTableId?: string | null;
    selectedTableName?: string | null;
    promotionResult?: PromotionResult;
    serviceFee?: { percentage: number; cents: number };
    serviceFeeRequired?: boolean;
    requiresSchedule?: boolean;
    deliveryCpfRequired?: boolean;
    onBackLayersChange?: (layers: MenuBackLayer[]) => void;
}) {
    const router = useRouter();
    const items = useCartStore((s) => s.items);
    const metaCheckout = useRef({ started: false, payment: false });
    useEffect(() => {
        if (!cartOpen || items.length === 0) metaCheckout.current = { started: false, payment: false };
        if (!cartOpen && useCheckoutStore.getState().fiscalCpf) useCheckoutStore.setState({ fiscalCpf: "" });
    }, [cartOpen, items.length]);

    const step = useCheckoutStore((s) => s.step);
    const setStep = useCheckoutStore((s) => s.setStep);
    const setShowAddressWarning = useCheckoutStore(s => s.setShowAddressWarning);
    const [cartWarningVisible, setCartWarningVisible] = useState(false);
    const [orderWarning, setOrderWarning] = useState<{
        message: string;
        itemName?: string;
        availableStock?: number;
        requestedQuantity?: number;
    } | null>(null);

    const hasOrderWarning = Boolean(orderWarning);
    useLayoutEffect(() => {
        const layers: MenuBackLayer[] = [];
        if (cartWarningVisible) layers.push({ close: () => setCartWarningVisible(false) });
        if (hasOrderWarning) layers.push({ close: () => setOrderWarning(null) });
        onBackLayersChange?.(layers);
        return () => onBackLayersChange?.([]);
    }, [cartWarningVisible, hasOrderWarning, onBackLayersChange]);

    const checkoutState = useCheckoutStore((s) => s);
    const isTableOrder = Boolean(tableOrder);
    useCheckoutSession(String(restaurant?.id || ""), !isTableOrder);
    const { isPickup, missingDeliveryOrigin } = getCheckoutFulfillment(
        restaurant ?? {}, isTableOrder, Boolean((checkoutState as any).is_pickup),
    );
    const smallCityMode = restaurant?.delivery_fee_mode === "neighborhood" && restaurant?.small_city_mode_enabled === true;
    const requiresFiscalCpf = deliveryCpfRequired && !isTableOrder && !isPickup && !missingDeliveryOrigin;
    const missingDeliveryRanges = !isTableOrder && !isPickup && restaurant?.delivery_fee_mode !== "neighborhood" && (() => {
        let configured = restaurant?.delivery_fee_json;
        if (typeof configured === "string") {
            try { configured = JSON.parse(configured); } catch { return true; }
        }
        const ranges = Array.isArray(configured)
            ? configured
            : Array.isArray(configured?.entrega) ? configured.entrega : [];
        return ranges.length === 0;
    })();
    const isContinueBlocked = useCheckoutStore(state => state.isContinueBlocked);

    const promotionLabels = promotionResult?.promotion?.benefits.map(({ label }) => {
        const gift = label.match(/^(\d+× .+) grátis$/s);
        return gift ? `Grátis: ${gift[1]}` : label;
    }) ?? [];
    const hasPromotions = promotionLabels.length > 0;
    const hasMultiplePromotions = promotionLabels.length > 1;
    const firstGiftWord = promotionLabels[0]?.match(/^Grátis: \d+× .*?\p{L}\S*/su)?.[0];
    const measureFirstWord = Boolean(firstGiftWord);
    const measurePromotions = items.length > 0 && hasPromotions;
    const actionLabel = !cartOpen
        ? viewCartLabel
        : isTableOrder && step === "info" ? "Confirmar pedido" : step === "checkout" ? "Confirmar" : "Continuar";
    const actionLoading = cartOpen && isContinueBlocked;
    const footerRow = useRef<HTMLDivElement>(null);
    const totalColumn = useRef<HTMLDivElement>(null);
    const priceRow = useRef<HTMLSpanElement>(null);
    const compactLabel = useRef<HTMLSpanElement>(null);
    const [countByLabel, setCountByLabel] = useState(false);
    const promotionMeasurement = useRef<HTMLSpanElement>(null);
    const firstWordMeasurement = useRef<HTMLSpanElement>(null);
    const overflowMeasurement = useRef<HTMLSpanElement>(null);
    const [promotionPlacement, setPromotionPlacement] = useState<PromotionPlacement>("above");
    const [visibleOverflowBadges, setVisibleOverflowBadges] = useState([0]);
    useLayoutEffect(() => {
        const footer = footerRow.current;
        const column = totalColumn.current;
        const measurement = promotionMeasurement.current;
        const wordMeasurement = firstWordMeasurement.current;
        const overflow = overflowMeasurement.current;
        if (!measurePromotions || !footer || !column || !measurement) return;

        const update = () => {
            const inlineWidth = column.getBoundingClientRect().width;
            if (measurement.getBoundingClientRect().width <= inlineWidth ||
                (!hasMultiplePromotions && wordMeasurement && wordMeasurement.getBoundingClientRect().width <= inlineWidth)) {
                setPromotionPlacement("inline");
                return;
            }

            const [firstBadge, ...extraBadges] = Array.from(measurement.children).slice(1);
            const firstBadgeBounds = firstBadge.getBoundingClientRect();
            const firstWordWidth = wordMeasurement?.lastElementChild?.getBoundingClientRect().width;
            const firstBadgeWidth = Math.min(firstBadgeBounds.width, firstWordWidth ?? firstBadgeBounds.width);
            const gap = Number.parseFloat(getComputedStyle(measurement).columnGap);
            const extraWidths = extraBadges.map(badge => badge.getBoundingClientRect().width + gap);
            const upperRowWidth = footer.getBoundingClientRect().width;
            const groupWidth = extraWidths.reduce((width, badgeWidth) => width + badgeWidth, firstBadgeWidth);
            if (!overflow || groupWidth <= upperRowWidth) {
                setPromotionPlacement("above");
                return;
            }

            const visible = [0];
            let remaining = upperRowWidth - firstBadgeWidth - gap - overflow.getBoundingClientRect().width;
            extraWidths.forEach((width, index) => {
                if (width <= remaining) {
                    visible.push(index + 1);
                    remaining -= width;
                }
            });
            setVisibleOverflowBadges(visible);
            setPromotionPlacement("above-overflow");
        };
        update();
        const observer = new ResizeObserver(update);
        observer.observe(footer);
        observer.observe(column);
        observer.observe(measurement);
        if (wordMeasurement) observer.observe(wordMeasurement);
        if (overflow) observer.observe(overflow);
        return () => observer.disconnect();
    }, [measurePromotions, measureFirstWord, hasMultiplePromotions]);

    useEffect(() => {
        const promotionId = promotionResult?.promotion?.id || null;
        const store = useCartStore.getState();

        for (const item of store.items) {
            if (item.automatic_promotion_id && item.automatic_promotion_id !== promotionId) {
                store.removeItem(item.id);
            }
        }

        if (!promotionId || !promotionResult?.free_products?.length) return;

        const controller = new AbortController();
        void (async () => {
            for (const gift of promotionResult.free_products || []) {
                const beforeFetch = useCartStore.getState().items;
                const currentQuantity = beforeFetch
                    .filter(
                        (item) =>
                            item.automatic_promotion_id === promotionId &&
                            item.base_item_id === gift.item_id
                    )
                    .reduce((sum, item) => sum + item.qty, 0);
                const targetQuantity = currentQuantity + gift.quantity;

                try {
                    const response = await fetch(`/api/items/${gift.item_id}`, {
                        signal: controller.signal,
                    });
                    if (!response.ok || controller.signal.aborted) continue;
                    const data = await response.json();
                    const product = data?.item;
                    if (!product?.id || product.is_available === false) continue;

                    const latestQuantity = useCartStore.getState().items
                        .filter(
                            (item) =>
                                item.automatic_promotion_id === promotionId &&
                                item.base_item_id === gift.item_id
                        )
                        .reduce((sum, item) => sum + item.qty, 0);
                    const missingQuantity = Math.max(0, targetQuantity - latestQuantity);
                    if (!missingQuantity || controller.signal.aborted) continue;

                    useCartStore.getState().addItem({
                        id: crypto.randomUUID(),
                        base_item_id: product.id,
                        name: product.name,
                        image: product.image_public_url || "",
                        qty: missingQuantity,
                        unit_price_cents: Number(product.price_cents) || 0,
                        total_cents: 0,
                        selectedSubitems: [],
                        automatic_promotion_id: promotionId,
                    });
                } catch (error: any) {
                    if (error?.name !== "AbortError") {
                        console.error("[AUTOMATIC_PROMOTION] Failed to add free item:", error);
                    }
                }
            }
        })();

        return () => controller.abort();
    }, [promotionResult?.promotion?.id, promotionResult?.free_products]);

    const discount_cents = isTableOrder || (isPickup && checkoutState.coupon_type === "delivery")
        ? 0
        : checkoutState.coupon_discount_cents || 0;
    const hasDiscount = (promotionResult?.discount_cents ?? discount_cents) > 0;
    // Keep inline promotions first. Only move a count that would wrap on a small phone.
    const canMoveCount = items.length > 0 && !isTableOrder && !(hasPromotions && promotionPlacement === "inline");
    useLayoutEffect(() => {
        const row = priceRow.current;
        const label = compactLabel.current;
        if (!canMoveCount || !row || !label) return;

        const small = window.matchMedia("(max-width: 360px)");
        const update = () => {
            if (!small.matches) {
                setCountByLabel(false);
                return;
            }
            const width = row.getBoundingClientRect().width;
            const gap = parseFloat(getComputedStyle(row).columnGap);
            const needed = Array.from(row.children).reduce(
                (sum, child) => sum + child.getBoundingClientRect().width + gap, -gap,
            );
            setCountByLabel(needed > width && label.getBoundingClientRect().width <= width);
        };
        update();
        const observer = new ResizeObserver(update);
        observer.observe(row);
        observer.observe(label);
        for (const child of row.children) observer.observe(child);
        small.addEventListener("change", update);
        return () => {
            small.removeEventListener("change", update);
            observer.disconnect();
        };
    }, [canMoveCount, hasDiscount]);

    if (items.length === 0) return null;

    const total = items.reduce((acc, i) => acc + (promotionPrice(i) || i.total_cents), 0);
    const itemCount = items.reduce((acc, i) => acc + i.qty, 0);

    const delivery_fee_cents = isPickup || isTableOrder
        ? 0
        : checkoutState.delivery_fee_cents
            ? Number(checkoutState.delivery_fee_cents)
            : 0;


    const allRequiredFilled = isTableOrder
        ? Boolean(checkoutState.nome && selectedTableId)
        : Boolean(
              checkoutState.nome &&
                  checkoutState.celular &&
                  (!requiresFiscalCpf || fiscalCpf(checkoutState.fiscalCpf)) &&
                  (isPickup ||
                      ((checkoutState.cep?.length >= 8 || (smallCityMode && !checkoutState.cep)) &&
                          checkoutState.rua &&
                          checkoutState.bairro &&
                          checkoutState.numero))
          );

    const deliveryUnavailable = cartOpen && step !== "cart" && missingDeliveryOrigin && !isPickup;
    const onServiceFeeStep = cartOpen && step === (isTableOrder ? "info" : "checkout");
    const missingServiceFee = onServiceFeeStep && serviceFeeRequired && !serviceFee;
    const disabledContinue = deliveryUnavailable || missingServiceFee || (cartOpen && step === "info" && !allRequiredFilled);

    const missingFields: string[] = [];
    if (isTableOrder) {
        if (!selectedTableId) missingFields.push("Mesa");
    } else if (!isPickup) {
        if ((!smallCityMode || checkoutState.cep) && (!checkoutState.cep || checkoutState.cep.length < 8)) {
            missingFields.push("CEP");
        }
        if (!checkoutState.rua) missingFields.push("Rua");
        if (!checkoutState.bairro) missingFields.push("Bairro");
        if (!checkoutState.numero) missingFields.push("Número");
    }
    if (!checkoutState.nome) missingFields.push("Nome");
    if (!isTableOrder && !checkoutState.celular) missingFields.push("Celular");
    if (requiresFiscalCpf && !fiscalCpf(checkoutState.fiscalCpf)) missingFields.push("CPF válido");

    const tooltipText =
        missingFields.length > 0
            ? `Preencha: ${missingFields.join(", ")}`
            : "";

    const originalTotalCents = total + delivery_fee_cents;
    const finalTotalCents = promotionResult?.total_cents ?? Math.max(originalTotalCents - discount_cents, 0);
    const displayedServiceFee = onServiceFeeStep ? serviceFee?.cents ?? 0 : 0;

    const consumerProperties = () => {
        const currentItems = useCartStore.getState().items;

        return {
            restaurant_id: restaurant?.id || null,
            restaurant_slug: slug || null,
            cart_total_cents: currentItems.reduce(
                (sum, item) =>
                    sum + (promotionPrice(item) || item.total_cents),
                0
            ),
            cart_item_count: currentItems.reduce(
                (sum, item) => sum + item.qty,
                0
            ),
        };
    };

    const maybeWrap = (children: React.ReactNode) => {
        if (missingServiceFee || (disabledContinue && !deliveryUnavailable && step === "info")) {
            return (
                <Tooltip text={missingServiceFee ? "Selecione uma taxa de serviço." : tooltipText} position="left" className={!disabledContinue ? "!hidden" : ""} tooltipClassName={!disabledContinue ? "!hidden" : ""}>
                    {children}
                </Tooltip>
            );
        }
        return children;
    };

    function advanceToPayment() {
        captureConsumerEvent(
            CONSUMER_EVENTS.paymentStarted,
            consumerProperties()
        );
        setStep("checkout");
    }

    async function handleClick() {
        if (deliveryUnavailable) return;
        closeItemModalOpen();
        if (!cartOpen) {
            captureConsumerEvent(
                CONSUMER_EVENTS.informationStarted,
                consumerProperties()
            );
            onOpenCartAction();
            return;
        }

        if (step === "cart") {
            const totalCents = items.reduce((acc,i)=>acc+i.total_cents,0);

            if (!isTableOrder && totalCents < restaurant.min_order_cents) {
                setCartWarningVisible(true);
                return;
            }
            if (!isTableOrder) {
                captureConsumerEvent(
                    CONSUMER_EVENTS.addressStarted,
                    consumerProperties()
                );
            }
            if (trackMeta && !metaCheckout.current.started) {
                metaCheckout.current.started = true;
                trackMeta("InitiateCheckout", metaCommerceData(
                    items.map(item => ({ id: item.base_item_id, quantity: item.qty })),
                    finalTotalCents,
                ));
            }
            setStep("info");
            return;
        }

        if (cartOpen && !allRequiredFilled && step !== "info") {
            captureConsumerEvent(
                CONSUMER_EVENTS.addressStarted,
                consumerProperties()
            );
            setStep("info");
            return;
        }

        if (step === "info" && !allRequiredFilled) return;
        if (cartOpen && step === "info" && missingDeliveryRanges) {
            setOrderWarning({ message: "O restaurante não tem faixas de entrega cadastradas." });
            return;
        }

        if (
            restaurant?.delivery_fee_mode === "neighborhood" &&
            !isTableOrder &&
            !isPickup &&
            cartOpen &&
            step === "info" &&
            isContinueBlocked
        ) {
            return;
        }

        const fee = useCheckoutStore.getState().delivery_fee_cents;

        if (!isTableOrder && !isPickup && cartOpen && step === "info" && fee === false) {
            if (smallCityMode) {
                setShowAddressWarning(true);
            } else {
                useCheckoutStore.setState({ cepTrigger: advanceToPayment });
            }
            return;
        }

        if (!isTableOrder && !isPickup && cartOpen && step === "info" && fee === null) {
            setShowAddressWarning(true)
            return;
        }

        if (step === "info") {
            if (isTableOrder) {
                if (isContinueBlocked) return;
                useCheckoutStore.setState({ isContinueBlocked: true });
                try {
                    await createOrder();
                } finally {
                    setTimeout(() => {
                        useCheckoutStore.setState({ isContinueBlocked: false });
                    }, 6000);
                }
                return;
            }

            advanceToPayment();
            return;
        }

        if (step === "checkout") {
            if (isContinueBlocked) return;
            useCheckoutStore.setState({ isContinueBlocked: true });

            try {
                await createOrder();
            } finally {
                setTimeout(() => {
                    useCheckoutStore.setState({ isContinueBlocked: false });
                },6000)
            }
        }
    }

    async function createOrder() {
        const cart = useCartStore.getState();
        const checkout = useCheckoutStore.getState();
        if (!isTableOrder && (restaurant.preorder_only === true || requiresSchedule) && !checkout.scheduled_for) {
            setOrderWarning({ message: "Selecione a data e o horário do agendamento." });
            return;
        }
        const { isPickup: pickup } = getCheckoutFulfillment(
            restaurant, isTableOrder, Boolean((checkout as any).is_pickup),
        );
        const shouldReturnToGarcom =
            isTableOrder &&
            typeof window !== "undefined" &&
            new URLSearchParams(window.location.search).get("source") === "garcom";
        const shouldOpenWhatsapp =
            restaurant.force_whatsapp_order_confirmation === true &&
            typeof window !== "undefined" &&
            window.matchMedia("(max-width: 767px)").matches;
        const shouldOpenWhatsappHandoff =
            shouldOpenWhatsapp && checkout.pagamento !== "pix";
        const whatsappRedirectKey = shouldOpenWhatsappHandoff
            ? crypto.randomUUID()
            : null;
        const whatsappRedirectStorageKey = whatsappRedirectKey
            ? `imenu-whatsapp-redirect:${whatsappRedirectKey}`
            : null;
        let whatsappWindow: Window | null = null;

        const notifyWhatsappWindow = (value: string) => {
            if (whatsappRedirectStorageKey) {
                try {
                    localStorage.setItem(whatsappRedirectStorageKey, value);
                } catch {}
            }

            if (whatsappWindow && whatsappRedirectKey) {
                try {
                    whatsappWindow.postMessage(
                        {
                            type: "IMENU_WHATSAPP_REDIRECT",
                            key: whatsappRedirectKey,
                            value,
                        },
                        window.location.origin
                    );
                } catch {}
            }
        };

        const closeWhatsappWindow = () => {
            if (!whatsappWindow) return;
            notifyWhatsappWindow("__close__");
            whatsappWindow.close();
        };

        const subtotal_cents = cart.items.reduce(
            (sum, i) => sum + (promotionPrice(i) || i.total_cents),
            0
        );

        const delivery_fee_cents = pickup || isTableOrder
            ? 0
            : checkout.delivery_fee_cents && checkout.delivery_fee_cents !== true
                ? Number(checkout.delivery_fee_cents)
                : 0;

        const discount_cents = isTableOrder || (pickup && checkout.coupon_type === "delivery")
            ? 0
            : checkout.coupon_discount_cents || 0;
        const changeFor = !isTableOrder && checkout.pagamento === "dinheiro"
            ? String((checkout as any).troco ?? "").replace(/^R\$\s*/i, "").trim()
            : "";
        const changeObservation = changeFor ? `Troco para: R$ ${changeFor}` : "";
        const currentPromotion = promotionResult;
        const totalBeforeServiceFee = currentPromotion?.total_cents ?? subtotal_cents + delivery_fee_cents - discount_cents;
        const total_cents = totalBeforeServiceFee + (serviceFee?.cents ?? 0);

        if (trackMeta && !isTableOrder && checkout.pagamento && !metaCheckout.current.payment) {
            metaCheckout.current.payment = true;
            trackMeta("AddPaymentInfo", metaCommerceData(
                cart.items.map(item => ({ id: item.base_item_id, quantity: item.qty })),
                total_cents,
            ), {
                name: checkout.nome,
                phone: checkout.celular,
                city: pickup ? undefined : checkout.cidade,
                state: pickup ? undefined : checkout.estado,
                postalCode: pickup ? undefined : checkout.cep,
            });
        }

        const body = {
            restaurantId: restaurant.id,
            ...(metaPixelId ? { meta_tracking: true } : {}),
            expected_promotion: { id: currentPromotion?.promotion?.id || null, total_cents: totalBeforeServiceFee },
            ...(serviceFee ? { service_fee_percentage: serviceFee.percentage, expected_service_fee_cents: serviceFee.cents } : {}),
            customer_name: checkout.nome,
            customer_address_details: pickup || isTableOrder ? null : {cep:checkout.cep,rua:checkout.rua,bairro:checkout.bairro,numero:checkout.numero,cidade:checkout.cidade,estado:checkout.estado,complemento:checkout.complemento,referencia:checkout.referencia},
            customer_phone: isTableOrder ? null : checkout.celular,
            customer_address: pickup || isTableOrder
                ? null
                : `${checkout.rua}, ${checkout.numero} - ${checkout.bairro}${checkout.cep ? ` - ${checkout.cep}` : ""}${checkout.complemento ? ` (${checkout.complemento})` : ""}${checkout.referencia ? ` - Referência: ${checkout.referencia}` : ""}`,
            delivery_fee_cents,
            is_delivery: isTableOrder ? "mesa" : pickup ? "retirada" : "entrega",
            paymentMethod: isTableOrder ? null : checkout.pagamento,
            delivery_time_minutes: pickup || isTableOrder ? null : checkout.delivery_time_minutes,
            scheduled_for: isTableOrder ? null : checkout.scheduled_for || null,
            table_token: isTableOrder ? tableOrder?.token : null,
            table_id: isTableOrder ? selectedTableId : null,
            items: cart.items.map((i, index) => {
                const existingObservation = i.observation ?? null;
                const observation = index === 0 && changeObservation
                    ? existingObservation
                        ? `${existingObservation}\n${changeObservation}`
                        : changeObservation
                    : existingObservation;

                return {
                    cart_row_id: i.id,
                    base_item_id: i.base_item_id,
                    pizza: i.pizza,
                    name: i.name,
                    qty: i.qty,
                    unit_price_cents: i.unit_price_cents,
                    total_cents: i.total_cents,
                    observation,
                    selectedSubitems: i.selectedSubitems,
                    promotion: i.promotion,
                    is_reward: i.is_reward === true,
                    automatic_promotion_id: i.automatic_promotion_id,
                };
            }),
            coupon_id: isTableOrder ? null : checkout.coupon_id || null,
            coupon_code: isTableOrder ? null : checkout.coupon_code || null,
            coupon_type: isTableOrder ? null : checkout.coupon_type || null,
            coupon_discount_cents: discount_cents,
            subtotal_cents,
            total_cents,
        };

        if (shouldOpenWhatsappHandoff) {
            const stockResponse = await fetch("/api/orders?stock_check=1", {
                method: "POST",
                body: JSON.stringify(body),
                headers: { "Content-Type": "application/json" },
            });
            const stockData = await stockResponse.json();

            if (!stockResponse.ok) {
                setOrderWarning({
                    message:
                        stockData?.error ||
                        "Não foi possível confirmar o pedido. Tente novamente.",
                    itemName: stockData?.item_name || undefined,
                    availableStock:
                        typeof stockData?.available_stock === "number"
                            ? stockData.available_stock
                            : undefined,
                    requestedQuantity:
                        typeof stockData?.requested_quantity === "number"
                            ? stockData.requested_quantity
                            : undefined,
                });
                return;
            }

            if (whatsappRedirectKey) {
                whatsappWindow = window.open(
                    `/whatsapp-redirect?key=${encodeURIComponent(whatsappRedirectKey)}`,
                    "_blank"
                );
            }
        }

        const res = await fetch("/api/orders", {
            method: "POST",
            body: JSON.stringify({ ...body, ...(requiresFiscalCpf ? { recipient_cpf: fiscalCpf(checkout.fiscalCpf) } : {}) }),
            headers: { "Content-Type": "application/json" }
        });

        const data = await res.json();

        if (!res.ok) {
            closeWhatsappWindow();
            if (res.status === 409) router.refresh();
            if (data?.fiscal_cpf_required) setStep("info");
            setOrderWarning({
                message:
                    data?.error ||
                    "Não foi possível criar o pedido. Tente novamente.",
                itemName: data?.item_name || undefined,
                availableStock:
                    typeof data?.available_stock === "number"
                        ? data.available_stock
                        : undefined,
                requestedQuantity:
                    typeof data?.requested_quantity === "number"
                        ? data.requested_quantity
                        : undefined,
            });
            return;
        }

        try {
            if (!isTableOrder && checkout.coupon_id && (!currentPromotion?.promotion || currentPromotion.coupon_discount_cents > 0)) {
                const couponUsage = {
                    coupon_id: checkout.coupon_id,
                    coupon_code: checkout.coupon_code,
                    used_at: Date.now()
                };
                if (typeof window !== "undefined") {
                    localStorage.setItem(`coupon_used_${body.restaurantId}`, JSON.stringify(couponUsage));
                }
                document.cookie = `coupon_used_${body.restaurantId}=${encodeURIComponent(JSON.stringify(couponUsage))}; path=/; max-age=${60 * 60 * 24 * 30}`;
            }
        } catch (err) {
            console.error("[COUPON] Failed to persist coupon usage:", err);
        }

        const createdOrderId = data.order_id || data.id;
        if (createdOrderId) {
            try {
                document.cookie = `order_page_entered_id_${body.restaurantId}=${createdOrderId}; path=/; max-age=${60 * 60 * 5}`;
            } catch (err) {
                console.error("[COOKIE] Failed to set order_page_entered cookie:", err);
            }
        }

        try {
            if (typeof window !== "undefined") localStorage.removeItem(getCartStorageKey());
            else localStorage.removeItem("cart-storage");
        } catch (err) {
            console.error("[CART] Failed to clear cart-storage:", err);
        }

        useCheckoutStore.setState({ is_pickup: false, scheduled_for: null, fiscalCpf: "" } as any);

        if (data.meta_purchase && metaPixelId && createdOrderId) {
            if (data.payment_type === "pix") {
                rememberPixPixelPurchase({ pixelId: metaPixelId, data: data.meta_purchase });
            } else if (data.payment_type === "offline") {
                trackMetaPixel(metaPixelId, "Purchase", data.meta_purchase, metaPurchaseEventId(createdOrderId));
            }
        }
        if (shouldOpenWhatsappHandoff && createdOrderId) {
            try {
                const confirmationResponse = await fetch(
                    `/api/orders/${createdOrderId}/whatsapp-confirmation`,
                    { cache: "no-store" }
                );

                if (confirmationResponse.ok) {
                    const confirmation = await confirmationResponse.json();
                    if (confirmation?.url) {
                        if (whatsappWindow) {
                            notifyWhatsappWindow(confirmation.url);
                        } else {
                            window.open(confirmation.url, "_blank", "noopener,noreferrer");
                        }
                    } else closeWhatsappWindow();
                } else closeWhatsappWindow();
            } catch (error) {
                closeWhatsappWindow();
                console.error("[WHATSAPP_ORDER_CONFIRMATION] Failed to open WhatsApp:", error);
            }
        } else closeWhatsappWindow();

        if (shouldReturnToGarcom) {
            window.location.href = "/garcom";
            return;
        }

        if (data.payment_type === "offline") {
            window.location.href = data.redirect;
            return;
        }

        if (data.payment_type === "online") {
            window.location.href = data.init_point;
            return;
        }
        if (data.id) {
            const orderSlug = slug || restaurant?.url_slug;
            window.location.href = orderSlug
                ? `/${orderSlug}/${data.id}`
                : `/pedido/${data.id}`;
        }
    }

    const displayTotalCents = total + (delivery_fee_cents || 0);

    const orderWarningContent = orderWarning ? (
        <div className="p-6 text-center md:p-8">
            <div className="text-[var(--im-menu-text,#1d1d1d)] mb-2 mt-2 text-md font-medium">
                Não foi possível confirmar o pedido
            </div>
            <p className="text-sm text-[var(--im-menu-muted,#6b7280)]">
                {orderWarning.message}
            </p>
            {typeof orderWarning.availableStock === "number" && (
                <div className="mt-4 rounded-lg border border-[var(--im-menu-border,#e5e7eb)] bg-[var(--im-menu-soft,#f9fafb)] px-4 py-3 text-sm text-[var(--im-menu-text-soft,#374151)]">
                    <div>
                        Estoque disponível: <b>{orderWarning.availableStock}</b>
                    </div>
                    {typeof orderWarning.requestedQuantity === "number" && (
                        <div className="mt-1">
                            Quantidade no pedido: <b>{orderWarning.requestedQuantity}</b>
                        </div>
                    )}
                </div>
            )}
            <Button
                variant="primary"
                className="mt-5 w-full py-3 text-sm"
                onClick={() => setOrderWarning(null)}
            >
                Revisar pedido
            </Button>
        </div>
    ) : null;

    const minimumOrderContent = (
        <div className="p-6 text-center md:p-8">
            <div className="text-[var(--im-menu-text,#1d1d1d)] mb-2 mt-2 text-md font-medium">
                Valor mínimo do pedido.
            </div>
            <p className="mb-4 text-sm text-[var(--im-menu-muted,#6b7280)]">
                O pedido mínimo deste restaurante é de <b>R$ {(restaurant.min_order_cents/100).toFixed(2).replace(".",",")}</b>, sem contar com a taxa de entrega.
            </p>
            <Button variant="primary" className="w-full py-3 text-sm" onClick={() => {
                setCartWarningVisible(false);
                onCloseCartAction();
            }}>
                Adicionar mais itens
            </Button>
            <button type="button" className="mt-4 cursor-pointer text-sm text-[var(--im-menu-link,#f14400)]" onClick={() => setCartWarningVisible(false)}>
                Ok, entendi
            </button>
        </div>
    );

    const totalLabel = isTableOrder
        ? selectedTableName ? `Total • ${selectedTableName}` : "Total"
        : isPickup ? "Total para retirada"
        : checkoutState.delivery_fee_cents ? "Total com a entrega" : "Total sem a entrega";
    const countText = `${itemCount} ${itemCount === 1 ? "item" : "itens"}`;
    const compact = canMoveCount && countByLabel;
    const promotionBadges = promotionLabels.map((label, index) => (
        <PromotionBadge key={index}>
            <span className="truncate" title={label}>{label}</span>
        </PromotionBadge>
    ));
    const hiddenPromotions = promotionLabels.filter((_, index) => !visibleOverflowBadges.includes(index));
    const morePromotions = hiddenPromotions.join(" · ");

    return (
        <>
            <div ref={barRef} className={`fixed pb-8 2xl:pb-6 2xl:pt-5 md:pb-4 bottom-0 left-0 right-[var(--modal-scrollbar-width,0px)] ${cartOpen || cartClosing ? "z-[60]" : "z-[40]"} isolate bg-[var(--im-menu-surface,#fff)] shadow-[0_-4px_12px_rgba(0,0,0,0.12)] px-4 max-[360px]:px-3 py-3 border-t border-[var(--im-menu-border,#e5e7eb)]`}>
                {hasPromotions && promotionPlacement !== "inline" && (
                    <div className={`${promotionRowStyles} mb-1 md:mb-2 overflow-hidden [&>[data-ui=badge]:not(:first-child)]:shrink-0`} aria-live="polite">
                        {promotionPlacement === "above-overflow" ? (
                            <>
                                {visibleOverflowBadges.map(index => promotionBadges[index])}
                                <PromotionBadge>
                                    <span title={morePromotions} aria-label={morePromotions}>+{hiddenPromotions.length}</span>
                                </PromotionBadge>
                            </>
                        ) : promotionBadges}
                    </div>
                )}
                <div ref={footerRow} className={`relative z-10 flex items-end justify-between gap-3 ${hasPromotions ? "max-[375px]:gap-2" : "max-[360px]:gap-2"} w-full md:items-center md:px-7 2xl:px-12`}>
                    <div ref={totalColumn} className={`flex min-w-0 flex-1 flex-col text-left text-[12px] 2xl:text-lg text-[var(--im-menu-muted,#4b5563)] ${hasPromotions ? "max-[375px]:text-[11px]" : ""}`}>
                        {hasPromotions && (
                            <span className="invisible absolute inset-x-0 top-0 h-0 overflow-hidden" aria-hidden="true">
                                <span ref={promotionMeasurement} className={`${promotionRowStyles} w-max`}>
                                    <span>{totalLabel}</span>
                                    {promotionBadges}
                                </span>
                                {firstGiftWord && (
                                    <span ref={firstWordMeasurement} className={`${promotionRowStyles} w-max`}>
                                        <span>{totalLabel}</span>
                                        <PromotionBadge>{firstGiftWord}…</PromotionBadge>
                                    </span>
                                )}
                                {hasMultiplePromotions && (
                                    <span ref={overflowMeasurement} className={`${promotionRowStyles} w-max`}>
                                        <PromotionBadge>+{promotionLabels.length - 1}</PromotionBadge>
                                    </span>
                                )}
                            </span>
                        )}
                        <span className={`${promotionRowStyles} overflow-hidden`} aria-live="polite">
                            {canMoveCount && (
                                <span ref={compactLabel} className={`max-[310px]:text-[10px] ${compact ? "shrink-0" : "invisible absolute w-max"}`}>
                                    {totalLabel} · {countText}
                                </span>
                            )}
                            {!compact && <span className={hasPromotions && promotionPlacement === "inline" ? "shrink-0" : "truncate"}>{totalLabel}</span>}
                            {promotionPlacement === "inline" && promotionBadges}
                        </span>
                        <span ref={priceRow} className={`flex flex-wrap items-baseline gap-x-2 tabular-nums ${hasDiscount ? "max-[375px]:gap-x-1" : ""}`}>
                            <strong className="whitespace-nowrap text-lg leading-tight text-[var(--im-menu-text,#111827)] 2xl:text-xl">
                                {formatPrice((hasDiscount ? finalTotalCents : displayTotalCents) + displayedServiceFee)}
                            </strong>
                            {hasDiscount && <del className="whitespace-nowrap">{formatPrice(displayTotalCents + displayedServiceFee)}</del>}
                            <span className={`whitespace-nowrap ${compact ? "invisible absolute" : ""}`}>{countText}</span>
                        </span>
                    </div>

                    {maybeWrap(
                        <Button
                            variant="primary"
                            appearance="storefront"
                            onClick={handleClick}
                            style={{ overflow: "hidden", whiteSpace: "nowrap" }}
                            aria-busy={actionLoading}
                            disabled={disabledContinue || actionLoading}
                            className={`relative z-10 !rounded-xl shrink-0 min-h-11 py-3 !px-8 sm:!px-10 2xl:!px-15 2xl:py-4 text-sm 2xl:text-lg !font-semibold ${disabledContinue ? "!bg-[var(--im-menu-raised,#d1d5db)] focus:ring-transparent" : ""}`}
                        >
                            <span aria-hidden="true" className="invisible">{viewCartLabel}</span>
                            <span className="absolute inset-0 flex items-center justify-center">
                                {actionLoading ? "Carregando" : actionLabel}
                            </span>
                        </Button>
                    )}
                </div>
            </div>

            {!isTableOrder && (
                <HybridModal
                    open={cartWarningVisible}
                    onClose={() => setCartWarningVisible(false)}
                    height={0.3}
                    className="md:!h-auto md:max-w-md"
                >
                    {minimumOrderContent}
                </HybridModal>
            )}

            <HybridModal
                open={Boolean(orderWarning)}
                onClose={() => setOrderWarning(null)}
                height={0.3}
                className="md:!h-auto md:max-w-md"
            >
                {orderWarningContent}
            </HybridModal>
        </>
    );
}
