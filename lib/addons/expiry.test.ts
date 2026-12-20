import { getRenewalDays } from "./expiry";

const now = new Date("2026-12-20T23:30:00-03:00");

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
