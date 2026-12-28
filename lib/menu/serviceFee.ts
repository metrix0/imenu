export const SERVICE_FEE_CHANNELS = [
    { value: "mesa", label: "Mesa" },
    { value: "entrega", label: "Delivery" },
    { value: "retirada", label: "Retirada" },
] as const;

export type ServiceFeeChannel = (typeof SERVICE_FEE_CHANNELS)[number]["value"];
export type ServiceFeeSettings = { channels: ServiceFeeChannel[]; percentages: number[] };

export function isServiceFeePercentage(value: unknown): value is number {
    return typeof value === "number" && value > 0 && value <= 100 &&
        Math.round(value * 100) / 100 === value;
}

export function readServiceFeeSettings(value: unknown): ServiceFeeSettings {
    const settings = value as Partial<ServiceFeeSettings> | null | undefined;
    const channels = Array.isArray(settings?.channels) ? settings.channels : [];
    const percentages = Array.isArray(settings?.percentages) ? settings.percentages : [];
    return {
        channels: SERVICE_FEE_CHANNELS.map(channel => channel.value).filter(channel => channels.includes(channel)),
        percentages: [...new Set(percentages.filter(isServiceFeePercentage))].sort((a, b) => a - b),
    };
}

export function serviceFeeChannel(table: boolean, pickup: boolean): ServiceFeeChannel {
    return table ? "mesa" : pickup ? "retirada" : "entrega";
}

export function serviceFeeBaseCents(totalCents: number, deliveryCents: number, deliveryDiscountCents: number) {
    return Math.max(0, totalCents - Math.max(0, deliveryCents - deliveryDiscountCents));
}

export function serviceFeeCents(baseCents: number, percentage: number) {
    return Math.round(baseCents * Math.round(percentage * 100) / 10_000);
}
