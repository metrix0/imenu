import { CARD_AT_DELIVERY_METHODS, LEGACY_CARD_METHOD } from "@/lib/payments/deliveryMethods";

export const HISTORY_PAYMENT_FILTERS = {
    pix: ["pix", "pix-entrega"],
    dinheiro: ["dinheiro"],
    cartao: ["cartao", LEGACY_CARD_METHOD, ...CARD_AT_DELIVERY_METHODS],
};

export const HISTORY_ORDER_TYPE_FILTERS = {
    entrega: ["entrega", "delivery", "true"],
    retirada: ["retirada", "pickup", "false"],
    balcao: ["balcao"],
    mesa: ["mesa"],
};

export type OrderHistoryFilters = {
    status: string;
    paymentMethod: keyof typeof HISTORY_PAYMENT_FILTERS | "";
    orderType: keyof typeof HISTORY_ORDER_TYPE_FILTERS | "";
};

export const EMPTY_HISTORY_FILTERS: OrderHistoryFilters = {
    status: "",
    paymentMethod: "",
    orderType: "",
};

/** Quote PostgREST filter values so punctuation cannot become filter syntax. */
export function orderSearchFilter(search: string): string {
    const term = search.trim();
    if (!term) return "";
    const pattern = JSON.stringify(`%${term.replace(/[\\%_*]/g, "\\$&")}%`);
    const filters = [`customer_name.ilike.${pattern}`, `customer_address.ilike.${pattern}`];
    const number = term.replace(/^#/, "");
    if (/^\d+$/.test(number) && BigInt(number) <= BigInt("9223372036854775807")) filters.unshift(`display_id.eq.${number}`);
    return filters.join(",");
}
