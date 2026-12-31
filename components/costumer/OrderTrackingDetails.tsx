import type { ReactNode } from "react";
import type { IconDefinition } from "@fortawesome/fontawesome-svg-core";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import { faPix } from "@fortawesome/free-brands-svg-icons";
import { faChair } from "@fortawesome/free-solid-svg-icons";
import { cardAtDeliveryLabel, isCardAtDeliveryMethod } from "@/lib/payments/deliveryMethods";
import type { Order } from "@/lib/types/types";
import { icons } from "@/lib/utils/fontawesome";
import { formatPrice, promotionPrice } from "@/lib/utils/formatPrice";

type TrackingOrder = Pick<Order, "is_delivery" | "payment_method" | "service_fee_cents" | "service_fee_percentage"> & {
    paymentMethod?: string;
    table_name_snapshot?: string;
    items?: {
        id: string;
        name: string;
        quantity: number;
        total_cents: number;
        observation?: string;
        pizza?: unknown;
        subitems?: { id: string; quantity: number; subitem_name: string; price_cents: number }[];
    }[];
};

// Keep live data, purchase tracking and actionable payment controls in the order route.
export default function OrderTrackingDetails({ order, status, eta, restaurantName, totalDisplay, promotionSummary, children }: {
    order: TrackingOrder;
    status: string;
    eta: string;
    restaurantName: string;
    totalDisplay: string;
    promotionSummary?: ReactNode;
    children?: ReactNode;
}) {
    const isTableOrder = order.is_delivery === "mesa";
    const isPickup = isTableOrder || order.is_delivery === "retirada";
    const isCounterOrder = order.is_delivery === "balcao";
    const paymentMethod = order.payment_method ?? order.paymentMethod;

    const iconMap: Record<string, IconDefinition> = {
        pix: faPix,
        "pix-entrega": faPix,
        cartao: icons.faCreditCard,
        dinheiro: icons.faMoneyBill,
        "trazer-maquininha": icons.faPersonBiking,
    };

    const statusMap: Record<string, ReactNode> = {
        pending_online_payment: "Aguardando pagamento",
        pending_physical_payment: "Aguardando confirmação do restaurante",
        paid: <><b>Pagamento aprovado</b>, aguardando confirmação do restaurante</>,
        preparing: "Preparando pedido",
        delivering: isTableOrder ? "Pedido pronto" : isCounterOrder ? "Pedido pronto no balcão" : isPickup ? "Pedido pronto para retirada" : "Pedido a caminho",
        done: isTableOrder ? "Pedido concluído, bom apetite!" : isCounterOrder ? "Venda concluída" : isPickup ? "Pedido retirado, bom apetite!" : "Pedido entregue, bom apetite!",
        canceled: (
            <>
                Pedido cancelado pelo restaurante.
                {paymentMethod === "pix" && (
                    <><br />Seu dinheiro foi reembolsado.</>
                )}
            </>
        ),
    };

    const readableStatus = statusMap[status] ?? status;

    const isDeliveryCard = isCardAtDeliveryMethod(paymentMethod);
    const paymentIcon = isDeliveryCard ? icons.faCreditCard : iconMap[paymentMethod];
    const paymentText =
        paymentMethod === "pix"
            ? "Pix"
            : paymentMethod === "pix-entrega"
                ? isCounterOrder ? "Pix no balcão" : isPickup ? "Pix na retirada" : "Pix na entrega"
                : paymentMethod === "cartao"
                    ? "Cartão"
                    : paymentMethod === "dinheiro"
                        ? "Dinheiro"
                        : isDeliveryCard
                            ? cardAtDeliveryLabel(paymentMethod, isCounterOrder ? "balcao" : isPickup ? "retirada" : null)
                            : "Maquininha";

    return (
        <>
            <section className="p-5">
                <h2 className="text-gray-500 text-lg 2xl:text-xl">
                    {isTableOrder ? "Mesa" : isCounterOrder ? "Balcão" : isPickup ? "Previsão de retirada" : "Previsão de entrega"}
                </h2>
                <p className="flex items-center gap-2 font-semibold text-text text-2xl 2xl:text-3xl 2xl:mt-3 mt-1">
                    {isTableOrder && <FontAwesomeIcon icon={faChair} className="text-brand" />}
                    {isTableOrder ? order.table_name_snapshot || "Mesa" : isCounterOrder ? "Venda presencial" : eta}
                </p>
            </section>

            {status === "canceled" ? (
                <div className="flex gap-2 w-[94%] ml-[3%] h-1 rounded-full overflow-hidden relative mt-2 mb-2">
                    <div className="relative inset-0 bg-red-500 rounded-full min-w-[25%] w-full max-w-[50%] border-white left-0" />
                    <div className="relative inset-0 bg-red-500 rounded-full min-w-[25%] w-full max-w-[50%] border-white left-0" />
                </div>
            ) : !status.includes("pending") && status !== "paid" ? (
                <div className="flex gap-2 w-[94%] ml-[3%] h-1 rounded-full overflow-hidden relative mt-2 mb-2">
                    {status === "preparing" ? (
                        <div className="relative inset-0 bg-gray-200 overflow-hidden rounded-full min-w-[25%] w-full max-w-[50%] border-white left-0">
                            <div className="absolute inset-0 animate-[sweep_1.5s_linear_infinite] bg-gradient-to-r from-green/0 via-green to-green/0" />
                        </div>
                    ) : (
                        <div className="relative inset-0 bg-green rounded-full min-w-[25%] w-full max-w-[50%] border-white left-0" />
                    )}
                    {status === "done" ? (
                        <div className="relative inset-0 bg-green overflow-hidden rounded-full min-w-[25%] w-full max-w-[50%] border-white left-0" />
                    ) : (
                        <div className="relative inset-0 bg-gray-200 overflow-hidden rounded-full min-w-[25%] w-full max-w-[50%] border-white left-0">
                            {status === "delivering" && (
                                <div className="absolute inset-0 animate-[sweep_1.5s_linear_infinite] bg-gradient-to-r from-green/0 via-green to-green/0" />
                            )}
                        </div>
                    )}
                </div>
            ) : (
                <div className="w-[94%] ml-[3%] h-1 bg-gray-200 rounded-full overflow-hidden relative mt-2 mb-2">
                    <div className="absolute inset-0 animate-[sweep_1.5s_linear_infinite] bg-gradient-to-r from-green/0 via-green to-green/0" />
                </div>
            )}

            <section className="p-5 flex items-center gap-6">
                <div className="relative">
                    <div className={`w-3 h-3 rounded-full ${status === "canceled" ? "bg-red-500" : "bg-green"}`} />
                    <div className={`absolute inset-0 rounded-full opacity-40 animate-[pulseHalo_2s_ease-out_infinite] ${status === "canceled" ? "bg-red-500" : "bg-green"}`} />
                </div>
                <div>
                    <p className="font-medium text-[15px] 2xl:text-lg leading-tight">{readableStatus}</p>
                </div>
            </section>

            {children}

            {!isTableOrder && <section className="bg-white rounded-xl p-5 shadow space-y-3 mt-5">
                <p className="text-gray-500 text-sm 2xl:text-lg">
                    {paymentMethod === "pix" || paymentMethod === "cartao"
                        ? "Pago pelo site"
                        : isCounterOrder ? "Pagamento no balcão" : isPickup ? "Pagamento na retirada" : "Pagamento na entrega"}
                </p>
                <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2 2xl:text-lg">
                        <FontAwesomeIcon icon={paymentIcon} />
                        <span className="font-medium">{paymentText}</span>
                    </div>
                    <span className="font-semibold text-lg 2xl:text-lg">{totalDisplay}</span>
                </div>
            </section>}

            <section className="bg-white rounded-xl p-5 shadow space-y-4 mt-6">
                <h3 className="font-semibold text-lg text-gray-700">
                    Itens do Pedido <span className="text-sm font-normal text-gray-500 2xl:text-lg">{restaurantName}</span>
                </h3>
                {!order.items || order.items.length === 0 ? (
                    <p className="text-gray-400 text-sm 2xl:text-lg">Carregando itens...</p>
                ) : (
                    order.items.map(item => (
                        <div key={item.id} className="pb-3 mb-3">
                            <div className="flex justify-between 2xl:text-lg">
                                <p className="font-medium">{item.quantity}× {item.name}</p>
                                <p className="font-semibold">{formatPrice(promotionPrice(item) || item.total_cents)}</p>
                            </div>
                            {item.observation && (
                                <p className="text-sm 2xl:text-lg text-gray-600 mt-1">
                                    <span className="font-medium">Obs:</span> {item.observation}
                                </p>
                            )}
                            {!!item.subitems?.length && (
                                <ul className="ml-4 mt-2 space-y-1">
                                    {item.subitems.map(subitem => (
                                        <li key={subitem.id} className="text-sm text-gray-600 flex justify-between">
                                            <span>- {subitem.quantity > 1 ? `${subitem.quantity}x ` : ""}{subitem.subitem_name}</span>
                                            <span>{item.pizza ? "Incluído" : `+R$ ${(subitem.price_cents / 100).toFixed(2).replace(".", ",")}`}</span>
                                        </li>
                                    ))}
                                </ul>
                            )}
                        </div>
                    ))
                )}
                {promotionSummary}
                {Number(order.service_fee_cents) > 0 && (
                    <div className="flex items-center justify-between text-sm text-gray-600">
                        <span>Taxa de serviço ({Number(order.service_fee_percentage).toLocaleString("pt-BR")}%)</span>
                        <span>{formatPrice(Number(order.service_fee_cents))}</span>
                    </div>
                )}
                {isTableOrder && (
                    <div className="flex items-center justify-between border-t border-gray-200 pt-4 text-lg font-semibold">
                        <span>Total</span>
                        <span>{totalDisplay}</span>
                    </div>
                )}
            </section>
        </>
    );
}
