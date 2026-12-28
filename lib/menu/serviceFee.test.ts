import { readServiceFeeConfiguration, readServiceFeeSettings, serviceFeeCents } from "./serviceFee";

test("starts with useful rates and no active menu", () => {
    expect(readServiceFeeConfiguration(null)).toEqual({
        enabled: false, channels: [], percentages: [10, 15, 20],
    });
    expect(readServiceFeeSettings(null)).toEqual({ channels: [], percentages: [] });
});

test("offers the same defaults to customers when the owner enables a menu", () => {
    const settings = readServiceFeeSettings({ enabled: true, channels: ["mesa"] });
    expect(settings).toEqual({ channels: ["mesa"], percentages: [10, 15, 20] });
    expect(serviceFeeCents(5865, settings.percentages[1])).toBe(880);
});

test("keeps saved custom rates and deliberate removals", () => {
    expect(readServiceFeeSettings({ channels: ["entrega"], percentages: [12.5] })).toEqual({
        channels: ["entrega"], percentages: [12.5],
    });
    expect(readServiceFeeSettings({ enabled: true, channels: ["retirada"], percentages: [] })).toEqual({
        channels: ["retirada"], percentages: [],
    });
});
