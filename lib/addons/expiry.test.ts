import { getCardRenewalChargeDate, getPlusRenewalNotice, getRenewalDays } from "./expiry";

const now = new Date("2026-12-20T23:30:00-03:00");

test.each([
    [true, "pix", "2026-12-23T12:00:00-03:00", "renew", "Vence em 3 dias", "/painel/planos?checkout=renew"],
    [true, "pix", "2026-12-20T23:59:59-03:00", "renew", "Vence hoje", "/painel/planos?checkout=renew"],
    [false, "pix", "2026-12-20T23:30:00-03:00", "renew", "Plus vencido", "/painel/planos?checkout=renew"],
    [false, "pix", "2026-12-17T23:30:00.001-03:00", "renew", "Plus vencido", "/painel/planos?checkout=renew"],
    [false, "card", "2026-12-20T23:29:58-03:00", "renew", "Plus vencido", "/painel/planos?checkout=renew"],
    [false, "card_renewal", "2026-12-17T23:30:00.001-03:00", "regularize", "Pagamento pendente", "/painel/planos"],
] as const)("shows the appropriate renewal notice with active=%s, kind=%s, end=%s", (active, kind, end, action, detail, href) => {
    expect(getPlusRenewalNotice(end, active, kind, now)).toEqual({ action, detail, href });
});

test.each([
    [false, "pix", "2026-12-17T23:30:00-03:00"],
    [false, "card_renewal", "2026-12-17T23:30:00-03:00"],
    [true, "card_renewal", "2026-12-21T00:00:00-03:00"],
    [true, null, "2027-01-20T23:30:00-03:00"],
    [false, null, "2026-12-20T23:30:00-03:00"],
] as const)("hides the renewal notice with active=%s, kind=%s, end=%s", (active, kind, end) => {
    expect(getPlusRenewalNotice(end, active, kind, now)).toBeNull();
});

test.each([
    ["2026-12-24T00:00:00-03:00", null],
    ["2026-12-23T12:00:00-03:00", 3],
    ["2026-12-22T12:00:00-03:00", 2],
    ["2026-12-21T00:00:00-03:00", 1],
    ["2026-12-20T23:59:59-03:00", 0],
    ["2026-12-20T23:30:00-03:00", null],
    ["invalid", null],
    [null, null],
])("counts São Paulo calendar days to %s", (end, days) => {
    expect(getRenewalDays(end, now)).toBe(days);
});

test.each([
    ["2026-12-23T00:00:00Z", "card", "2026-12-23"],
    ["2026-12-23T00:00:00Z", "pix", "2026-12-22"],
    ["2026-12-23T12:00:00-03:00", "pix", "2026-12-23"],
    ["2026-12-20T23:59:59-03:00", "card", null],
    ["2026-12-20T23:30:00-03:00", "card", null],
    [null, "pix", null],
] as const)("schedules %s from a %s period", (end, method, expected) => {
    expect(getCardRenewalChargeDate(end, method, now)).toBe(expected);
});
