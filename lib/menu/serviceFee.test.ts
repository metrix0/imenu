import { readServiceFeeConfiguration, readServiceFeeSettings, serviceFeeCents } from "./serviceFee";

test("starts with useful rates and no active menu", () => {
    expect(readServiceFeeConfiguration(null)).toEqual({
        enabled: false, channels: [], percentages: [10, 15, 20], required: false,
    });
    expect(readServiceFeeSettings(null)).toEqual({ channels: [], percentages: [], required: false });
});

test("offers the same defaults to customers when the owner enables a menu", () => {
    const settings = readServiceFeeSettings({ enabled: true, channels: ["mesa"] });
    expect(settings).toEqual({ channels: ["mesa"], percentages: [10, 15, 20], required: false });
    expect(serviceFeeCents(5865, settings.percentages[1])).toBe(880);
});

test("keeps saved custom rates and deliberate removals", () => {
    expect(readServiceFeeSettings({ channels: ["entrega"], percentages: [12.5] })).toEqual({
        channels: ["entrega"], percentages: [12.5], required: false,
    });
    expect(readServiceFeeSettings({ enabled: true, channels: ["retirada"], percentages: [] })).toEqual({
        channels: ["retirada"], percentages: [], required: false,
    });
});

test("requires a rate only when the feature is active and has a valid percentage", () => {
    expect(readServiceFeeSettings({ enabled: true, required: true, channels: ["mesa"], percentages: [15] }).required).toBe(true);
    expect(readServiceFeeSettings({ enabled: false, required: true, channels: ["mesa"], percentages: [15] }).required).toBe(false);
    expect(readServiceFeeConfiguration({ enabled: true, required: true, percentages: [] }).required).toBe(false);
});
