const brazilDate = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Sao_Paulo", year: "numeric", month: "2-digit", day: "2-digit",
});
const brazilHour = new Intl.DateTimeFormat("en-GB", {
    timeZone: "America/Sao_Paulo", hour: "2-digit", hourCycle: "h23",
});

export type VacationPeriod = { startDate: string; endDate: string };

function validDate(value: unknown): value is string {
    if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
    const date = new Date(value + "T00:00:00Z");
    return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

export function parseVacationPeriod(value: unknown): VacationPeriod | null {
    if (!value || typeof value !== "object" || Array.isArray(value)) return null;
    const { startDate, endDate } = value as Partial<VacationPeriod>;
    return validDate(startDate) && validDate(endDate) && startDate <= endDate ? { startDate, endDate } : null;
}

export function isStoreOnVacation(value: unknown, at: Date | string): boolean {
    const period = parseVacationPeriod(value);
    const date = typeof at === "string" ? at : brazilDate.format(at);
    return !!period && period.startDate <= date && date <= period.endDate;
}

export function formatVacationDate(date: string): string {
    return new Date(date + "T12:00:00Z").toLocaleDateString("pt-BR", { timeZone: "UTC" });
}

export function nextStoreMidnight(now: Date): string {
    const date = new Date(brazilDate.format(now) + "T00:00:00-03:00");
    date.setUTCDate(date.getUTCDate() + 1);
    return date.toISOString();
}

export function isManualOpeningActive(until: string | null | undefined, now: Date): boolean {
    return Boolean(until && Date.parse(until) > now.getTime());
}

export function isStoreManuallyClosed(closedAt: string | null | undefined, now: Date): boolean {
    if (!closedAt) return false;
    // The legacy timestamp column stores UTC without an offset.
    const date = new Date(/^\d{4}-\d{2}-\d{2}T[\d:.]+$/.test(closedAt) ? closedAt + "Z" : closedAt);
    if (!Number.isFinite(date.getTime())) return false;
    const closedDay = brazilDate.format(date);
    return closedDay === brazilDate.format(now) ||
        (Number(brazilHour.format(now)) < 4 && closedDay === brazilDate.format(new Date(now.getTime() - 4 * 60 * 60_000)));
}

