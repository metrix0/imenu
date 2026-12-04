import { conversion, formatCount, formatRatio, firstPhone, normalizeWhatsappNumber, accountAge, monthsSince, formatResponseTime, formatPurchaseElapsedTime, formatCompactAge } from "../dashboardFormat";

describe("developer dashboard formatters", () => {
    it("preserves numeric and conversion formatting", () => {
        expect(formatCount(1234)).toBe("1.234");
        expect(formatRatio(12.5)).toBe("12,5%");
        expect(conversion(5, 20)).toBe(25);
        expect(conversion(0, 0)).toBeNull();
    });
    it("normalizes the first WhatsApp contact", () => {
        expect(firstPhone("11999998888, 11988887777")).toBe("11999998888");
        expect(normalizeWhatsappNumber("11999998888")).toBe("5511999998888");
    });
});

const ageNow = new Date("2026-03-15T12:00:00Z");
test.each([
 ["2026-03-15T11:59:59Z","0 dias"],
 ["2026-03-14T12:00:00Z","1 dia"],
 ["2026-03-13T12:00:00Z","2 dias"],
 ["2026-03-08T12:00:01Z","6 dias"],
 ["2026-03-08T12:00:00Z","1 semana"],
 ["2026-03-07T12:00:00Z","2 semanas"],
 ["2026-02-15T12:00:00Z","1 mês"],
 ["2026-02-15T11:59:59Z","2 meses"],
 ["2026-01-15T12:00:00Z","2 meses"],
 ["2026-01-14T12:00:00Z","3 meses"],
])("account age rounds calendar periods for %s",(value,expected)=>{
 expect(accountAge(value,ageNow)).toBe(expected);
});
test("Plus tenure rounds up months and handles short months",()=>{
 expect(monthsSince("2026-03-14T12:00:00Z",ageNow)).toBe("1 mês");
 expect(monthsSince("2026-01-31T12:00:00Z",new Date("2026-02-28T12:00:00Z"))).toBe("1 mês");
 expect(monthsSince("2026-01-31T12:00:00Z",new Date("2026-02-28T12:00:01Z"))).toBe("2 meses");
 expect(accountAge("invalid",ageNow)).toBe("—");
 expect(accountAge("2027-01-01",ageNow)).toBe("—");
});


test.each([[170,"2m 50s"],[18240,"5h 4m"],[3599.8,"1h 0m"],[0,"0s"],[null,"—"],[NaN,"—"]])("formats response duration %s",(value,expected)=>{
 expect(formatResponseTime(value as number|null)).toBe(expected);
});

test.each([
    [0, "0min"],
    [690, "12min"],
    [3599, "1h"],
    [83520, "23h 12min"],
    [86399, "1d"],
    [2 * 86400, "2d"],
    [2.75 * 86400, "3d"],
    [30 * 86400, "1m"],
    [62 * 86400, "2m"],
    [null, "—"],
    [-1, "—"],
])("formats elapsed purchase time of %s seconds", (seconds, expected) => {
    expect(formatPurchaseElapsedTime(seconds)).toBe(expected);
});

test.each([
    [0, "0min"], [59, "59min"], [60, "1h"], [130, "2h"],
    [1439, "23h"], [1440, "1d"], [2880, "2d"], [4320, "3d"],
    [30 * 1440, "30d"], [45 * 1440, "45d"],
])("formats compact activation age of %s minutes", (minutes, expected) => {
    expect(formatCompactAge(new Date(ageNow.getTime() - minutes * 60000).toISOString(), ageNow)).toBe(expected);
});

test("handles missing, invalid and future activation dates", () => {
    expect(formatCompactAge(null, ageNow)).toBe("—");
    expect(formatCompactAge("invalid", ageNow)).toBe("—");
    expect(formatCompactAge("2027-01-01", ageNow)).toBe("—");
});
