import { parseNeighborhoodDeliveryRules, type NeighborhoodDeliveryRule } from "@/lib/delivery/neighborhood";
import { isManualOpeningActive, isStoreManuallyClosed, isStoreOnVacation, parseVacationPeriod } from "./storeHoursOverride";

type OrderSlot = { open: string; close: string };
type WeeklyOrderHours = Record<number, OrderSlot[] | undefined> | null | undefined;
type OrderScheduleSettings = {
    availability_json?: WeeklyOrderHours;
    is_closed?: string | null;
    manual_open_until?: string | null;
    vacation_period?: unknown;
    preorder_only?: boolean;
    delivery_fee_mode?: string | null;
    delivery_fee_json?: unknown;
    delivery_neighborhood_fee_json?: unknown;
};

const STORE_TIME_ZONE = "America/Sao_Paulo";
const SLOT_MS = 15 * 60_000;
const storeDay = new Intl.DateTimeFormat("en-CA", {
    timeZone: STORE_TIME_ZONE, year: "numeric", month: "2-digit", day: "2-digit",
});
const slotLabel = new Intl.DateTimeFormat("pt-BR", {
    timeZone: STORE_TIME_ZONE, hour: "2-digit", minute: "2-digit",
});

export function getOrderScheduleDate(date: Date): string {
    return storeDay.format(date);
}

export function hasOrderHours(hours: WeeklyOrderHours): boolean {
    return Array.from({ length: 7 }, (_, day) => hours?.[day])
        .some((slots) => Array.isArray(slots) && slots.length > 0);
}

function minutesFromTime(value: string | undefined) {
    const [hour, minute] = String(value).split(":").map(Number);
    return hour * 60 + minute;
}

function getDayWindows(availability: WeeklyOrderHours, day: string) {
    const dayStart = Date.parse(day + "T00:00:00-03:00");
    const slots = availability?.[new Date(dayStart).getUTCDay()];
    if (!Array.isArray(slots)) return [];
    return slots.flatMap(slot => {
        const open = dayStart + minutesFromTime(slot?.open) * 60_000;
        const closeMinutes = minutesFromTime(slot?.close);
        const close = dayStart + (closeMinutes === 0 || closeMinutes === 1440 ? 1439 : closeMinutes) * 60_000;
        return Number.isFinite(open) && Number.isFinite(close) && close >= open ? [{ open, close }] : [];
    });
}

export function isWithinOrderHours(hours: WeeklyOrderHours, now: Date): boolean {
    const time = now.getTime();
    return getDayWindows(hours, getOrderScheduleDate(now))
        .some(({ open, close }) => open <= time && time <= close);
}

export function getNextStoreOpening(settings: OrderScheduleSettings, now: Date): Date | null {
    const today = Date.parse(getOrderScheduleDate(now) + "T00:00:00-03:00");
    const vacation = parseVacationPeriod(settings.vacation_period);

    let dayStart = today;
    for (let offset = 0; offset <= 7; offset++, dayStart += 86_400_000) {
        let day = getOrderScheduleDate(new Date(dayStart));
        if (vacation && isStoreOnVacation(vacation, day)) {
            dayStart = Date.parse(vacation.endDate + "T00:00:00-03:00") + 86_400_000;
            day = getOrderScheduleDate(new Date(dayStart));
            offset = 0;
        }
        const windows = getDayWindows(settings.availability_json, day);
        const openings = windows.flatMap(({ open, close }) => {
            // A manual closure lasts through 04:00 of the following day.
            const start = isStoreManuallyClosed(settings.is_closed, new Date(open))
                ? Math.max(open, dayStart + 4 * 60 * 60_000)
                : open;
            return start > now.getTime() && start <= close &&
                !isStoreManuallyClosed(settings.is_closed, new Date(start)) ? [start] : [];
        });
        if (openings.length) return new Date(Math.min(...openings));
    }

    return null;
}

export function getSameDayOrderEarliestAt(
    settings: OrderScheduleSettings,
    now: Date,
    neighborhoodRules?: readonly NeighborhoodDeliveryRule[],
): number | null {
    if (settings.preorder_only === true || isStoreOnVacation(settings.vacation_period, now)) return null;

    const nowMs = now.getTime();
    const manuallyOpen = isManualOpeningActive(settings.manual_open_until, now);
    if (!manuallyOpen && (isStoreManuallyClosed(settings.is_closed, now) ||
        !isWithinOrderHours(settings.availability_json, now))) {
        return null;
    }

    const rules = neighborhoodRules ?? (settings.delivery_fee_mode === "neighborhood"
        ? parseNeighborhoodDeliveryRules(settings.delivery_neighborhood_fee_json)
        : settings.delivery_fee_json);
    if (!Array.isArray(rules)) return null;
    const maxMinutes = rules.reduce((max, rule) => {
        const minutes = Number(rule?.time_minutes);
        return Number.isFinite(minutes) ? Math.max(max, minutes) : max;
    }, 0);
    // The checkout shows and accepts whole-minute times.
    return maxMinutes > 0 ? (Math.floor(nowMs / 60_000) + maxMinutes) * 60_000 : null;
}

export function getOrderScheduleOptions(
    availability: WeeklyOrderHours,
    targetDay: string,
    now: Date,
    manuallyClosedToday = false,
    earliestSameDayAt: number | null = null,
    vacationPeriod?: unknown,
) {
    const isToday = targetDay === getOrderScheduleDate(now);
    const options: { value: string; label: string }[] = [];
    if ((isToday && manuallyClosedToday) || isStoreOnVacation(vacationPeriod, targetDay)) return options;

    const nowMs = now.getTime();
    for (const { open, close } of getDayWindows(availability, targetDay)) {
        if (isToday && close <= nowMs) continue;

        let firstAvailable = isToday && nowMs >= open
            ? (Math.floor(nowMs / SLOT_MS) + 1) * SLOT_MS
            : open;
        if (isToday && earliestSameDayAt !== null && firstAvailable < earliestSameDayAt) {
            firstAvailable += Math.ceil((earliestSameDayAt - firstAvailable) / SLOT_MS) * SLOT_MS;
        }

        for (let cursor = firstAvailable; cursor <= close; cursor += SLOT_MS) {
            const date = new Date(cursor);
            options.push({ value: date.toISOString(), label: slotLabel.format(date) });
        }
    }

    return options;
}

export function hasOrderDateAfterVacation(availability: WeeklyOrderHours, now: Date, vacationPeriod: unknown, minAdvanceDays = 0): boolean {
    const today = Date.parse(getOrderScheduleDate(now));
    for (let offset = minAdvanceDays; offset < 60; offset++) {
        const date = new Date(today + offset * 86_400_000).toISOString().slice(0, 10);
        if (!isStoreOnVacation(vacationPeriod, date) && getDayWindows(availability, date).some(({ close }) => close > now.getTime())) return true;
    }
    return false;
}
