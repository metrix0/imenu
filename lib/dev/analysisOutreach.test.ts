import { ANALYSIS_OUTREACH_START_AT, getAnalysisOutreachCandidates, getSalesPotentialBlastCandidates, SALES_POTENTIAL_BLAST_MESSAGE, meetsSalesPotentialBlastMinimum, buildSalesPotentialBlastMessage, buildAnalysisOutreachMessage, isAnalysisOutreachEnabled, meetsAnalysisOutreachMinimum } from "./analysisOutreach";
import { isProductionAlertRuntime } from "./health";
import { query } from "@/lib/database/sql";
jest.mock("./health", () => ({ isProductionAlertRuntime: jest.fn() }));
jest.mock("@/lib/database/sql", () => ({ query: jest.fn() }));

test("approved outreach is production-only", () => {
    (isProductionAlertRuntime as jest.Mock).mockReturnValue(false);
    expect(isAnalysisOutreachEnabled()).toBe(false);
    (isProductionAlertRuntime as jest.Mock).mockReturnValue(true);
    expect(isAnalysisOutreachEnabled()).toBe(true);
});
test.each([7, 28])("requires at least R$300 at the upper end for a %i-day report", days => {
    expect(meetsAnalysisOutreachMinimum({available:true,min_cents:10000,max_cents:29999,days})).toBe(false);
    expect(meetsAnalysisOutreachMinimum({available:true,min_cents:10000,max_cents:30000,days})).toBe(true);
    expect(meetsAnalysisOutreachMinimum({available:true,min_cents:30001,max_cents:30000,days})).toBe(false);
    expect(meetsAnalysisOutreachMinimum(null)).toBe(false);
});
test("queue filters low or invalid potential before LIMIT without relying on alerts", async () => {
    (query as jest.Mock).mockResolvedValue({rows: []});
    await getAnalysisOutreachCandidates();
    const [sql, params] = (query as jest.Mock).mock.calls.slice(-1)[0];
    expect(params).toEqual([null, 30000, ANALYSIS_OUTREACH_START_AT]);
    expect(sql).not.toContain("dev_alerts");
    expect(sql).toContain("->'available' = 'true'::jsonb");
    expect(sql).toContain("->>'max_cents')::numeric >= $2::int");
    expect(sql).toContain("->>'min_cents')::numeric > 0");
    expect(sql).toContain("->'days' IN ('7'::jsonb, '28'::jsonb)");
    expect(sql.indexOf("->>'max_cents')::numeric >= $2::int")).toBeLessThan(sql.indexOf("ORDER BY v.finished_at,v.id LIMIT 10"));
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


test("sales potential uses R$500 upper bound and only the upper amount in copy", () => {
    expect(meetsSalesPotentialBlastMinimum({available:true,min_cents:10000,max_cents:49999,days:28})).toBe(false);
    expect(meetsSalesPotentialBlastMinimum({available:true,min_cents:10000,max_cents:50000,days:28})).toBe(true);
    const text = buildSalesPotentialBlastMessage({restaurant_name:"Ideal Pizzaria",potential:{available:true,min_cents:10000,max_cents:193600,days:28}});
    expect(text).toContain("*R$ 1.936 adicionais em faturamento nos próximos 28 dias*");
    expect(text).not.toContain("R$ 100");
    expect(text).not.toContain("{{");
});
test("sales potential rejects unavailable and inverted estimates", () => {
    expect(meetsSalesPotentialBlastMinimum(null)).toBe(false);
    expect(meetsSalesPotentialBlastMinimum({available:true,min_cents:50001,max_cents:50000,days:28})).toBe(false);
    expect(meetsSalesPotentialBlastMinimum({available:true,min_cents:0,max_cents:50000,days:28})).toBe(false);
});

test("Plus potential reminders require current Plus access and use the 72-hour trigger, not conversion cooldown", async () => {
    (query as jest.Mock).mockResolvedValue({rows: []});
    await getSalesPotentialBlastCandidates();
    const calls = (query as jest.Mock).mock.calls;
    const [sql, params] = calls[calls.length - 1];
    expect(sql).toContain("addon.product_key = 'ia_plus'");
    expect(sql).toContain("AND owned.id=r.id");
    expect(sql).toContain("GREATEST(q.finished_at, h.last_type) <= NOW()-INTERVAL '72 hours'");
    expect(sql).not.toContain("last_group");
    expect(params).toEqual([SALES_POTENTIAL_BLAST_MESSAGE, 50000, null, ANALYSIS_OUTREACH_START_AT]);
    expect(sql).toContain("(potential->>'max_cents')::numeric >= $2::int");
    expect(sql).toContain("(potential->>'min_cents')::numeric > 0");
    expect(sql).toContain("v.created_at > $4::timestamptz");
    expect(sql).toContain("v.finished_at > $4::timestamptz");
});

test("first Plus delivery fulfills conversion outreach for the same analysis even during send-time revalidation", async () => {
    (query as jest.Mock).mockResolvedValue({rows: []});
    await getAnalysisOutreachCandidates("run");
    const calls = (query as jest.Mock).mock.calls;
    const [sql, params] = calls[calls.length - 1];
    expect(sql).toContain("v.created_at > $3::timestamptz");
    expect(sql).toContain("v.finished_at > $3::timestamptz");
    expect(params[2]).toBe(ANALYSIS_OUTREACH_START_AT);
    expect(sql).toContain("sent.status='sent'");
    expect(sql).toContain("sent.context->>'analysis_outreach_credit_run_id'=v.id::text");
});
