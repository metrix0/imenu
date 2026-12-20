import { getNextStoreOpening, getOrderScheduleOptions, getSameDayOrderEarliestAt, hasOrderDateAfterVacation, hasOrderHours } from "./orderAvailability";
import { isStoreOnVacation, parseVacationPeriod } from "./storeHoursOverride";

const today = "2026-11-15";
const now = new Date(today + "T18:00:00-03:00");
const tomorrow = "2026-11-16";

test("vacation dates are inclusive in Brasília and reject invalid periods", () => {
    const period = { startDate: today, endDate: tomorrow };
    expect(isStoreOnVacation(period, new Date("2026-11-15T02:59:59Z"))).toBe(false);
    expect(isStoreOnVacation(period, new Date("2026-11-15T03:00:00Z"))).toBe(true);
    expect(isStoreOnVacation(period, new Date("2026-11-17T02:59:59Z"))).toBe(true);
    expect(isStoreOnVacation(period, new Date("2026-11-17T03:00:00Z"))).toBe(false);
    expect(parseVacationPeriod({ startDate: tomorrow, endDate: today })).toBeNull();
    expect(parseVacationPeriod({ startDate: "2026-02-30", endDate: tomorrow })).toBeNull();
});

test("vacation blocks bookings across the selected dates and finds the next weekly opening", () => {
    const hours = { 0: [{ open: "19:00", close: "20:00" }], 1: [{ open: "19:00", close: "20:00" }] };
    const period = { startDate: today, endDate: "2026-11-29" };
    expect(getNextStoreOpening({ availability_json: hours, vacation_period: period }, now))
        .toEqual(new Date("2026-11-30T19:00:00-03:00"));
    expect(getOrderScheduleOptions(hours, today, now, false, null, period)).toEqual([]);
    expect(getOrderScheduleOptions(hours, "2026-11-29", now, false, null, period)).toEqual([]);
    expect(getOrderScheduleOptions(hours, "2026-11-30", now, false, null, period)).toHaveLength(5);
    expect(hasOrderDateAfterVacation(hours, now, period)).toBe(true);
    expect(hasOrderDateAfterVacation(hours, now, { ...period, endDate: "2027-02-01" })).toBe(false);
    expect(getSameDayOrderEarliestAt({ availability_json: hours, vacation_period: period, manual_open_until: "2026-11-16T03:00:00Z", delivery_fee_json: [{ time_minutes: 30 }] }, now)).toBeNull();
});

test("an empty calendar never exposes a bookable time", () => {
    expect(hasOrderHours({ 0: [], 1: [] })).toBe(false);
    expect(getOrderScheduleOptions({}, tomorrow, now)).toEqual([]);
});

test("reopening uses the earliest upcoming window in store time", () => {
    const hours = {
        0: [{ open: "21:00", close: "22:00" }, { open: "19:00", close: "20:00" }],
        2: [{ open: "11:00", close: "14:00" }],
    };
    expect(getNextStoreOpening({ availability_json: hours }, now)).toEqual(new Date(today + "T19:00:00-03:00"));
    expect(getNextStoreOpening({ availability_json: hours }, new Date(today + "T23:00:00-03:00")))
        .toEqual(new Date("2026-11-17T11:00:00-03:00"));
    expect(getNextStoreOpening({ availability_json: {} }, now)).toBeNull();
});

test("reopening skips a manual closure and honors the following day's 04:00 cutoff", () => {
    const hours = {
        0: [{ open: "19:00", close: "23:00" }],
        1: [{ open: "02:00", close: "03:00" }, { open: "03:30", close: "05:00" }],
    };
    const settings = { availability_json: hours, is_closed: now.toISOString() };
    expect(getNextStoreOpening(settings, now)).toEqual(new Date(tomorrow + "T04:00:00-03:00"));
    expect(getNextStoreOpening(settings, new Date(tomorrow + "T03:45:00-03:00")))
        .toEqual(new Date(tomorrow + "T04:00:00-03:00"));
});

test("after today's hours expire, the next scheduled day still has bookable times", () => {
    const hours = {
        0: [{ open: "12:00", close: "15:00" }],
        1: [{ open: "18:00", close: "19:00" }],
    };

    expect(hasOrderHours(hours)).toBe(true);
    expect(getOrderScheduleOptions(hours, today, now)).toEqual([]);
    expect(getOrderScheduleOptions(hours, tomorrow, now)).toHaveLength(5);
});

test("a manual closure applies today and allows scheduled times tomorrow", () => {
    const hours = {
        0: [{ open: "19:00", close: "20:00" }],
        1: [{ open: "19:00", close: "20:00" }],
    };

    expect(getOrderScheduleOptions(hours, today, now)).toHaveLength(5);
    expect(getOrderScheduleOptions(hours, today, now, true)).toEqual([]);
    expect(getOrderScheduleOptions(hours, tomorrow, now, true)).toHaveLength(5);
});

const deliveryHours = {
    0: [{ open: "12:00", close: "22:00" }],
    1: [{ open: "12:00", close: "22:00" }],
};
const deliverySettings = {
    availability_json: deliveryHours,
    delivery_fee_json: [{ time_minutes: 30 }, { time_minutes: 60 }],
};

test("an open store starts today's schedule at its longest delivery time", () => {
    const time = new Date(today + "T13:00:30-03:00");
    const earliest = getSameDayOrderEarliestAt(deliverySettings, time);
    expect(getOrderScheduleOptions(deliveryHours, today, time, false, earliest)[0]).toEqual({
        value: "2026-11-15T17:00:00.000Z",
        label: "14:00",
    });
    expect(getOrderScheduleOptions(deliveryHours, tomorrow, time, false, earliest)[0].label).toBe("12:00");
});

test("a deadline between slots rounds up to the next available quarter-hour", () => {
    const time = new Date(today + "T13:07:00-03:00");
    const earliest = getSameDayOrderEarliestAt(deliverySettings, time);
    expect(getOrderScheduleOptions(deliveryHours, today, time, false, earliest)[0].label).toBe("14:15");
});

test("a lead time that would run past closing leaves no same-day slots", () => {
    const time = new Date(today + "T21:30:00-03:00");
    const earliest = getSameDayOrderEarliestAt(deliverySettings, time);
    expect(getOrderScheduleOptions(deliveryHours, today, time, false, earliest)).toEqual([]);
});

test("a closed or preorder-only store does not add the delivery lead time", () => {
    const time = new Date(today + "T11:30:00-03:00");
    expect(getSameDayOrderEarliestAt(deliverySettings, time)).toBeNull();
    expect(getSameDayOrderEarliestAt({ ...deliverySettings, preorder_only: true }, now)).toBeNull();
    expect(getSameDayOrderEarliestAt({ ...deliverySettings, is_closed: "2026-11-15T12:00:00Z" }, now)).toBeNull();
    expect(getOrderScheduleOptions(deliveryHours, today, time)[0].label).toBe("12:00");
});

test("uses neighborhood times for a manually opened store", () => {
    const time = new Date(today + "T11:30:00-03:00");
    const earliest = getSameDayOrderEarliestAt({
        ...deliverySettings,
        manual_open_until: "2026-11-15T17:00:00Z",
        delivery_fee_mode: "neighborhood",
        delivery_neighborhood_fee_json: [{ neighborhood: "Centro", fee_cents: 500, time_minutes: 90 }],
    }, time);
    expect(earliest).toBe(new Date(today + "T13:00:00-03:00").getTime());
});
