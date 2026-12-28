export const SERVICE_FEE_CHANNELS = [
    { value: "mesa", label: "Mesa" },
    { value: "entrega", label: "Delivery" },
    { value: "retirada", label: "Retirada" },
] as const;

export type ServiceFeeChannel = (typeof SERVICE_FEE_CHANNELS)[number]["value"];
export type ServiceFeeSettings = { channels: ServiceFeeChannel[]; percentages: number[]; required: boolean; defaultPercentage: number };
export type ServiceFeeConfiguration = ServiceFeeSettings & { enabled: boolean };

const defaultPercentages = [10, 15, 20];

export function isServiceFeePercentage(value: unknown): value is number {
    return typeof value === "number" && value > 0 && value <= 100 &&
        Math.round(value * 100) / 100 === value;
}

export function readServiceFeeConfiguration(value: unknown): ServiceFeeConfiguration {
    const settings = value as Partial<ServiceFeeConfiguration> | null | undefined;
    const channels = Array.isArray(settings?.channels) ? settings.channels : [];
    const savedPercentages = settings?.percentages;
    const hasSavedPercentages = Array.isArray(savedPercentages);
    const percentages = hasSavedPercentages ? savedPercentages : defaultPercentages;
    const validChannels = SERVICE_FEE_CHANNELS.map(channel => channel.value).filter(channel => channels.includes(channel));
    const validPercentages = [...new Set(percentages.filter(isServiceFeePercentage))].sort((a, b) => a - b);
    const defaultPercentage = settings?.defaultPercentage ?? 0;
    return {
        enabled: typeof settings?.enabled === "boolean"
            ? settings.enabled
            : hasSavedPercentages && validChannels.length > 0 && validPercentages.length > 0,
        channels: validChannels,
        percentages: validPercentages,
        required: settings?.required === true && validPercentages.length > 0,
        defaultPercentage: validPercentages.includes(defaultPercentage) ? defaultPercentage : 0,
    };
}

export function readServiceFeeSettings(value: unknown): ServiceFeeSettings {
    const { enabled, ...settings } = readServiceFeeConfiguration(value);
    return enabled ? settings : { channels: [], percentages: [], required: false, defaultPercentage: 0 };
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
