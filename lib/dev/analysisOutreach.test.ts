import { alertAnalysisOutreachBlocked, buildAnalysisOutreachMessage, isAnalysisOutreachEnabled, meetsAnalysisOutreachMinimum } from "./analysisOutreach";
import { isProductionAlertRuntime, recordDevAlert } from "./health";
jest.mock("./health", () => ({ isProductionAlertRuntime: jest.fn(), recordDevAlert: jest.fn() }));
jest.mock("@/lib/database/sql", () => ({ query: jest.fn() }));

test("approved outreach is production-only", () => {
    (isProductionAlertRuntime as jest.Mock).mockReturnValue(false);
    expect(isAnalysisOutreachEnabled()).toBe(false);
    (isProductionAlertRuntime as jest.Mock).mockReturnValue(true);
    expect(isAnalysisOutreachEnabled()).toBe(true);
});
test.each([7, 28])("requires at least R$150 at the lower end for a %i-day report", days => {
    expect(meetsAnalysisOutreachMinimum({available:true,min_cents:14999,max_cents:50000,days})).toBe(false);
    expect(meetsAnalysisOutreachMinimum({available:true,min_cents:15000,max_cents:50000,days})).toBe(true);
    expect(meetsAnalysisOutreachMinimum({available:true,min_cents:15000,max_cents:14999,days})).toBe(false);
    expect(meetsAnalysisOutreachMinimum(null)).toBe(false);
});
test("blocked estimate records a deduplicated notification, never an alarm", async () => {
    await alertAnalysisOutreachBlocked({run_id:"run",restaurant_id:"restaurant",restaurant_name:"Loja",owner_phone:null,store_phone:null,potential:{available:true,min_cents:14999,max_cents:50000,days:28}});
    expect(recordDevAlert).toHaveBeenCalledWith(expect.objectContaining({
        trigger:"notification", severity:"info", deliveryKey:"analysis-outreach:low-potential:run",
        message:expect.stringContaining("149,99"),
    }));
});
test("outreach uses the persisted estimate and actual period", () => {
    const message = buildAnalysisOutreachMessage({restaurant_name: "Loja Teste", potential: {available:true,min_cents:12345,max_cents:45678,days:7}});
    expect(message).toContain("Loja Teste");
    expect(message).toContain("123,45");
    expect(message).toContain("456,78");
    expect(message).toContain("7 dias");
    expect(message).not.toContain("{{");
});
test("outreach omits invalid or unavailable estimates", () => {
    for (const potential of [null, {available:false}, {available:true,min_cents:300,max_cents:100,days:28}]) {
        const message=buildAnalysisOutreachMessage({restaurant_name:"Loja Teste",potential});
        expect(message).not.toContain("R$");
        expect(message).toContain("pontos de melhoria");
    }
});
