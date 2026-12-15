import { calculateMenuStartingPrices, type MandatoryPriceGroup } from "./startingPrice";

const group = (overrides: Partial<MandatoryPriceGroup> = {}): MandatoryPriceGroup => ({
    id: "product", price_cents: 0, min_select: 1, max_select: 10,
    allow_multiple_units: false, max_per_option: null, prices: [1700, 1600], ...overrides,
});
const calculate = (...groups: MandatoryPriceGroup[]) => calculateMenuStartingPrices(groups);

describe("public menu required complement starting price", () => {
    test("different mandatory prices", () => expect(calculate(group())).toEqual([{ id: "product", minimumCents: 1600, variable: true }]));
    test("equal mandatory prices even when extra selections are optional", () => expect(calculate(group({ prices: [850, 850] }))[0]).toEqual({ id: "product", minimumCents: 850, variable: false }));
    test("sum multiple required groups, ignore optional groups", () => expect(calculate(group(), group({ prices: [300, 300] }), group({ min_select: 0, prices: [1000] }))[0]).toEqual({ id: "product", minimumCents: 1900, variable: true }));
    test("two distinct mandatory choices", () => expect(calculate(group({ min_select: 2, prices: [300, 100, 200] }))[0]).toEqual({ id: "product", minimumCents: 300, variable: true }));
    test("all distinct options required: price is fixed", () => expect(calculate(group({ min_select: 2 }))[0]).toEqual({ id: "product", minimumCents: 3300, variable: false }));
    test("repeat the cheapest option when permitted", () => expect(calculate(group({ min_select: 3, allow_multiple_units: true }))[0].minimumCents).toBe(4800));
    test("respect per-option limit", () => expect(calculate(group({ min_select: 3, allow_multiple_units: true, max_per_option: 2 }))[0].minimumCents).toBe(4900));
    test("zero-priced available choice", () => expect(calculate(group({ prices: [0, 400] }))[0]).toEqual({ id: "product", minimumCents: 0, variable: true }));
    test("nonzero base keeps legacy behavior", () => expect(calculate(group({ price_cents: 1000 }))[0]).toEqual({ id: "product", variable: true }));
    test("no mandatory group", () => expect(calculate(group({ min_select: 0 }))).toEqual([]));
    test("insufficient available options", () => expect(calculate(group({ min_select: 2, prices: [100] }))[0]).toEqual({ id: "product", variable: false }));
    test("empty required groups do not contribute to starting prices", () => {
        expect(calculate(group(), group({ prices: [] }))[0].minimumCents).toBe(1600);
        expect(calculate(group({ prices: [] }))).toEqual([]);
    });
    test("independent products", () => expect(calculate(group(), group({ id: "other", prices: [900] }))).toEqual([{ id: "product", minimumCents: 1600, variable: true }, { id: "other", minimumCents: 900, variable: false }]));
});
