export const PAYOUT_MARGIN_MINUTES = 90;
export const MIN_PAYOUT_DIFFERENCE_CENTS = -300;

export function getMaxPayoutDifferenceCents(totalCents: number): number {
    return Math.max(0, Math.round(totalCents * 0.01));
}

export function calculateOnePercentPayout(
    grossCents: number,
    providerFeeCents: number,
    creditGrossCents = 0,
    creditFeeCents = 0
) {
    // Legacy column/property name retained for historical payout compatibility.
    const payzuFeeCents = providerFeeCents;
    const totalDiscountCents = Math.round((grossCents - creditGrossCents) * 0.01) + creditFeeCents;
    const discountCents = totalDiscountCents - payzuFeeCents;
    const netCents = Math.max(
        0,
        grossCents - payzuFeeCents - discountCents
    );

    return { payzuFeeCents, discountCents, netCents };
}

export function creditOrderFeeCents(totalCents: number) {
    return Math.round(totalCents * 51 / 1000);
}

export function isSafePayoutDifference(
    differenceCents: number,
    totalCents: number
): boolean {
    return (
        differenceCents >= MIN_PAYOUT_DIFFERENCE_CENTS &&
        differenceCents <= getMaxPayoutDifferenceCents(totalCents)
    );
}

export function summarizeOnePercentPayouts(rows: { grossCents: number; payzuFeeCents: number; creditGrossCents?: number; creditFeeCents?: number }[]) {
    const initial = { grossCents: 0, payzuFeeCents: 0, discountCents: 0, netCents: 0 };
    return rows.reduce<typeof initial>((total, row) => {
        const payout = calculateOnePercentPayout(row.grossCents, row.payzuFeeCents, row.creditGrossCents, row.creditFeeCents);
        return { grossCents: total.grossCents + row.grossCents, payzuFeeCents: total.payzuFeeCents + row.payzuFeeCents,
            discountCents: total.discountCents + payout.discountCents, netCents: total.netCents + payout.netCents };
    }, initial);
}
