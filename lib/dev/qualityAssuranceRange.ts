import type { DateRange } from "@/lib/utils/dateRange";

const DAY_MS = 86400000;
const dateFormatter = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo", year: "numeric", month: "2-digit", day: "2-digit" });

export function parseQualityAssuranceRange(params: URLSearchParams, now = Date.now()) {
    const today = dateFormatter.format(new Date(now));
    const defaultStart = new Date(Date.parse(today + "T00:00:00Z") - 6 * DAY_MS).toISOString().slice(0, 10);
    const requestedStart = params.get("startDate");
    const requestedEnd = params.get("endDate");
    const valid = (value: string | null): value is string => Boolean(value && /^\d{4}-\d{2}-\d{2}$/.test(value) &&
        Number.isFinite(Date.parse(value)) && new Date(value + "T12:00:00Z").toISOString().slice(0, 10) === value);
    if ((requestedStart !== null || requestedEnd !== null) && (!valid(requestedStart) || !valid(requestedEnd))) return null;
    const startDate = requestedStart ?? defaultStart;
    const endDate = requestedEnd && requestedEnd < today ? requestedEnd : today;
    if (startDate > endDate) return null;
    const range: DateRange = { startDate, endDate };
    return {
        ...range,
        startAt: new Date(startDate + "T00:00:00-03:00").toISOString(),
        endAt: new Date(Math.min(now, Date.parse(endDate + "T00:00:00-03:00") + DAY_MS)).toISOString(),
    };
}
