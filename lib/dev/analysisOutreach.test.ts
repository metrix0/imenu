import { ANALYSIS_OUTREACH_APPROVED, buildAnalysisOutreachMessage } from "./analysisOutreach";
jest.mock("@/lib/database/sql", () => ({ query: jest.fn() }));

test("outreach remains disabled until copy approval", () => {
    expect(ANALYSIS_OUTREACH_APPROVED).toBe(false);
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
