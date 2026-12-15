export type MandatoryPriceGroup = {
    id: string;
    price_cents: number;
    min_select: number;
    max_select: number;
    allow_multiple_units: boolean;
    max_per_option: number | null;
    prices: number[];
};

export type MenuStartingPrice = { id: string; minimumCents?: number; variable: boolean };

// Only required units contribute to the advertised price. Additional optional
// selections do not turn equal-priced required choices into a price range.
export function calculateMenuStartingPrices(groups: MandatoryPriceGroup[]): MenuStartingPrice[] {
    const byItem = new Map<string, MandatoryPriceGroup[]>();
    for (const group of groups) {
        if (group.min_select <= 0 || !group.prices.length) continue;
        const existing = byItem.get(group.id) ?? [];
        existing.push(group);
        byItem.set(group.id, existing);
    }
    return [...byItem].map(([id, required]) => {
        const variable = required.some(group => new Set(group.prices).size > 1);
        // Preserve the established label and base price for nonzero products.
        if (required[0].price_cents !== 0) return { id, variable };
        let minimumCents = 0;
        let maximumCents = 0;
        for (const group of required) {
            const count = group.min_select;
            const limit = group.allow_multiple_units
                ? (group.max_select > 0 ? group.max_select : Infinity)
                : Math.max(1, group.max_select);
            const capacity = group.allow_multiple_units
                ? Math.min(count, group.max_per_option ?? count)
                : 1;
            if (count > limit || capacity <= 0 || group.prices.length * capacity < count) {
                // No valid required selection: retain the prior display rather
                // than advertise a calculated price that cannot be purchased.
                return { id, variable };
            }
            const sorted = [...group.prices].sort((a, b) => a - b);
            const cost = (prices: number[]) => {
                let remaining = count;
                let cents = 0;
                for (const price of prices) {
                    const units = Math.min(remaining, capacity);
                    cents += units * price;
                    remaining -= units;
                    if (remaining === 0) break;
                }
                return cents;
            };
            minimumCents += cost(sorted);
            maximumCents += cost([...sorted].reverse());
        }
        return { id, minimumCents, variable: minimumCents !== maximumCents };
    });
}
