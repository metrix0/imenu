export function brazilDateKey(date: Date): string {
    const parts = new Intl.DateTimeFormat("en", {
        timeZone: "America/Sao_Paulo", year: "numeric", month: "2-digit", day: "2-digit",
    }).formatToParts(date);
    const part = (type: string) => parts.find((item) => item.type === type)?.value;
    return `${part("year")}-${part("month")}-${part("day")}`;
}

export function recentDeliveryDays(now = new Date()) {
    const today = brazilDateKey(now);
    return ["Hoje", "Ontem", "Anteontem"].map((title, offset) => {
        const date = new Date(`${today}T12:00:00Z`);
        date.setUTCDate(date.getUTCDate() - offset);
        return { title, dateKey: date.toISOString().slice(0, 10) };
    });
}

export function deliveryDateKey(updatedAt: string): string {
    // orders.updated_at is a timestamp without time zone, written in UTC.
    const utcValue = /(?:Z|[+-]\d{2}:?\d{2})$/i.test(updatedAt) ? updatedAt : `${updatedAt}Z`;
    return brazilDateKey(new Date(utcValue));
}

export function recentDeliveryRange(now = new Date()) {
    const days = recentDeliveryDays(now);
    const start = new Date(`${days[2].dateKey}T00:00:00-03:00`);
    const end = new Date(`${days[0].dateKey}T00:00:00-03:00`);
    end.setUTCDate(end.getUTCDate() + 1);
    return { start: start.toISOString().replace("Z", ""), end: end.toISOString().replace("Z", "") };
}
