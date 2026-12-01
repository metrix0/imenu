import fs from "node:fs";
import { query } from "@/lib/database/sql";
import { recordDevAlert, recordGeminiMenuFallback, recordImageGenerationFailure, recordIntegrationProbe, resolveDevIncident, IMAGE_GENERATION_FAILURE_OPERATION } from "../health";

jest.mock("@/lib/database/sql", () => ({
    query: jest.fn().mockResolvedValue({rows:[{id:"unit-alert"}],rowCount:1}),
}));

const mockQuery = query as jest.Mock;
const readFileSync = fs.readFileSync;
const originalFetch = global.fetch;
const originalTopic = process.env.NTFY_TOPIC;
let deploymentEnvironment: string | undefined;

beforeEach(() => {
    deploymentEnvironment = "production\n";
    jest.spyOn(fs, "readFileSync").mockImplementation((path, options) => {
        if (path !== ".imenu-deployment-environment") return readFileSync(path, options);
        if (deploymentEnvironment === undefined) throw new Error("Missing deployment metadata");
        return deploymentEnvironment;
    });
    mockQuery.mockReset().mockResolvedValue({rows:[{id:"unit-alert"}],rowCount:1});
    process.env.NTFY_TOPIC = "test-notifications";
    global.fetch = jest.fn().mockResolvedValue(new Response("",{status:200}));
});
afterEach(() => {
    jest.restoreAllMocks();
    global.fetch = originalFetch;
    if(originalTopic===undefined) delete process.env.NTFY_TOPIC;
    else process.env.NTFY_TOPIC = originalTopic;
});

test.each([
    ["preview", "preview\n"],
    ["localhost", undefined],
    ["unknown deployment", "staging\n"],
])("%s leaves production alert state and delivery untouched", async (_runtime, environment) => {
    deploymentEnvironment = environment;
    const localLog = jest.spyOn(console, "warn").mockImplementation(() => {});
    const alert = { source: "app", title: "Failed", message: "safe", severity: "critical" };
    const probe = { id: "waha", state: "failed" as const, operation: "Listar sessões", status: 500, detail: "HTTP 500" };

    await expect(recordDevAlert(alert)).resolves.toEqual({ phoneNotified: false, deliveryError: null });
    await resolveDevIncident("integration:waha");
    await recordGeminiMenuFallback("Gemini HTTP 429");
    await expect(recordIntegrationProbe(probe)).resolves.toEqual(probe);

    expect(mockQuery).not.toHaveBeenCalled();
    expect(global.fetch).not.toHaveBeenCalled();
    expect(localLog).toHaveBeenCalledWith("[DEV_HEALTH]", expect.objectContaining({ source: "app", severity: "critical" }));
});

test("notification records its trigger and sends a normal phone notification",async()=>{
    await recordDevAlert({source:"test",title:"Warning",message:"safe",severity:"warning"});
    expect(mockQuery).toHaveBeenCalledWith(expect.stringContaining("INSERT INTO public.dev_alerts"),
        expect.arrayContaining(["test","notification"]));
    expect(global.fetch).toHaveBeenCalledTimes(1);
    expect((global.fetch as jest.Mock).mock.calls[0][1].headers.Priority).toBe("4");
});

test("genuine critical alerts use Alarm priority and record actual delivery",async()=>{
    await recordDevAlert({source:"critical",title:"Failed",message:"safe",severity:"critical"});
    expect((global.fetch as jest.Mock).mock.calls[0][1].headers.Title).toContain("TRIGGER ALARM");
    expect((global.fetch as jest.Mock).mock.calls[0][1].headers.Priority).toBe("5");
    expect(mockQuery).toHaveBeenCalledWith(expect.stringContaining("UPDATE public.dev_alerts SET phone_notified"),
        ["unit-alert",true,true,null]);
});

test("Blast is classification only, never sends a mass message or a phone notification",async()=>{
    await recordDevAlert({source:"payouts",title:"PIX warning sent",message:"safe",trigger:"blast",severity:"info"});
    expect(global.fetch).not.toHaveBeenCalled();
    expect(mockQuery).toHaveBeenCalledWith(expect.stringContaining("INSERT INTO public.dev_alerts"),
        expect.arrayContaining(["blast"]));
});

test("repeated incident increments occurrence without sending another notification",async()=>{
    mockQuery.mockResolvedValueOnce({rows:[]}).mockResolvedValueOnce({rows:[],rowCount:1});
    const value=await recordDevAlert({source:"health",title:"Bad",message:"HTTP 503",incidentKey:"integration:waha",severity:"warning"});
    expect(value).toEqual({phoneNotified:false,deliveryError:null});
    expect(mockQuery).toHaveBeenCalledWith(expect.stringContaining("occurrences=occurrences+1"),
        ["integration:waha","HTTP 503",null]);
    expect(global.fetch).not.toHaveBeenCalled();
});

test("first failed probe becomes degraded and never sends a notification",async()=>{
    mockQuery.mockResolvedValueOnce({rows:[]});
    const result=await recordIntegrationProbe({id:"waha",state:"failed",operation:"Listar sessões",status:500,detail:"HTTP 500"});
    expect(result.state).toBe("degraded");
    expect(global.fetch).not.toHaveBeenCalled();
});

test("second failed probe opens a deduplicated incident, recovery closes it",async()=>{
    mockQuery.mockResolvedValueOnce({rows:[{state:"degraded",check_kind:"probe"}]});
    await recordIntegrationProbe({id:"waha",state:"failed",operation:"Listar sessões",status:500,detail:"HTTP 500"});
    expect(mockQuery).toHaveBeenCalledWith(expect.stringContaining("INSERT INTO public.dev_alerts"),
        expect.arrayContaining(["integration:waha"]));
    await resolveDevIncident("integration:waha");
    expect(mockQuery).toHaveBeenCalledWith(expect.stringContaining("resolved_at=NOW()"),["integration:waha"]);
});

test("monitoring storage failure does not throw into business operations",async()=>{
    mockQuery.mockRejectedValueOnce(new Error("Database unavailable"));
    await expect(recordDevAlert({source:"app",title:"Failed",message:"safe"})).resolves.toMatchObject({phoneNotified:true});
});

test("each Gemini fallback is recorded without a notification below threshold", async () => {
    mockQuery.mockImplementation(async (sql: string) => sql.includes("COUNT(*)::int AS total")
        ? { rows: [{ total: 1 }] }
        : { rows: [{ id: "unit-alert" }] });
    await recordGeminiMenuFallback("Gemini HTTP 429");
    expect(mockQuery).toHaveBeenCalledWith(expect.stringContaining("INSERT INTO public.dev_alerts"),
        expect.arrayContaining(["gemini", "none", "Importação de cardápio: fallback OpenAI"]));
    expect(global.fetch).not.toHaveBeenCalled();
});

test("repeated Gemini fallbacks raise a deduplicated Health notification", async () => {
    mockQuery.mockImplementation(async (sql: string) => sql.includes("COUNT(*)::int AS total")
        ? { rows: [{ total: 3 }] }
        : { rows: [{ id: "unit-alert" }] });
    await recordGeminiMenuFallback("Gemini não identificou produtos");
    expect(mockQuery).toHaveBeenCalledWith(expect.stringContaining("INSERT INTO public.dev_alerts"),
        expect.arrayContaining(["gemini", "notification", "integration:gemini:menu-fallback"]));
    expect(global.fetch).toHaveBeenCalledTimes(1);
    expect((global.fetch as jest.Mock).mock.calls[0][1].headers.Priority).toBe("4");
});

test("failure to record a Gemini fallback does not block imports", async () => {
    mockQuery.mockRejectedValue(new Error("DB unavailable"));
    await expect(recordGeminiMenuFallback("GEMINI_API_KEY ausente")).resolves.toBeUndefined();
});

test("CNEFE failure triggers critical alarm at priority 5 on the first check", async () => {
    mockQuery.mockResolvedValueOnce({ rows: [] });
    const result = await recordIntegrationProbe({
        id: "ibge", state: "failed", operation: "Geocodificação local",
        status: null, detail: "Base CNEFE indisponível.",
    });
    expect(result.state).toBe("failed");
    expect(mockQuery).toHaveBeenCalledWith(expect.stringContaining("INSERT INTO public.dev_alerts"),
        expect.arrayContaining(["ibge", "critical", "alarm", "integration:ibge"]));
    const send = (global.fetch as jest.Mock).mock.calls[0];
    expect(send[1].headers.Priority).toBe("5");
    expect(send[1].headers.Title).toContain("TRIGGER ALARM");
});

test("CNEFE recovery closes the critical incident", async () => {
    mockQuery.mockResolvedValueOnce({ rows: [{ state: "failed", check_kind: "probe" }] });
    await recordIntegrationProbe({
        id: "ibge", state: "connected", operation: "Geocodificação local",
        status: null, detail: "27/27 UFs disponíveis.",
    });
    expect(mockQuery).toHaveBeenCalledWith(expect.stringContaining("resolved_at=NOW()"), ["integration:ibge"]);
    expect(global.fetch).not.toHaveBeenCalled();
});

function imageMonitoringQueries(total: number, plus: boolean, suppressAlarm = false) {
    mockQuery.mockImplementation(async (sql: string, params: unknown[]) => {
        if (sql.includes("COUNT(*)::int AS total")) return { rows: [{ total }] };
        if (sql.includes("FROM public.restaurant_addons")) return { rows: plus ? [{ status: "active" }] : [] };
        if (suppressAlarm && sql.includes("INSERT INTO public.dev_alerts") && params[4] === "alarm") return { rows: [] };
        return { rows: [{ id: "unit-alert" }], rowCount: 1 };
    });
}

test("first free image failure is recorded without ringing", async () => {
    imageMonitoringQueries(1, false);
    await recordImageGenerationFailure("free-restaurant", new Error("HTTP 400 unsupported input_fidelity"));
    expect(mockQuery).toHaveBeenCalledWith(expect.stringContaining("INSERT INTO public.dev_alerts"),
        expect.arrayContaining(["openai", "info", "none", IMAGE_GENERATION_FAILURE_OPERATION]));
    expect(global.fetch).not.toHaveBeenCalled();
});

test("third failure across restaurants raises a platform alarm", async () => {
    imageMonitoringQueries(3, false);
    await recordImageGenerationFailure("free-restaurant", new Error("HTTP 400"));
    expect(mockQuery).toHaveBeenCalledWith(expect.stringContaining("INTERVAL '1 hour'"), [IMAGE_GENERATION_FAILURE_OPERATION]);
    expect(global.fetch).toHaveBeenCalledTimes(1);
    expect((global.fetch as jest.Mock).mock.calls[0][1]).toMatchObject({
        headers: { Priority: "5", Title: expect.stringContaining("ALARM TRIGGER") },
        body: expect.stringContaining("3 falhas"),
    });
});

test("first Plus image failure raises a restaurant-specific alarm", async () => {
    imageMonitoringQueries(1, true);
    await recordImageGenerationFailure("plus-restaurant", new Error("HTTP 400"));
    expect(global.fetch).toHaveBeenCalledTimes(1);
    expect((global.fetch as jest.Mock).mock.calls[0][1]).toMatchObject({
        headers: { Priority: "5", Title: expect.stringContaining("iMenu Plus") },
        body: expect.stringContaining("plus-restaurant"),
    });
    expect(mockQuery).toHaveBeenCalledWith(expect.stringContaining("ON CONFLICT (fingerprint)"),
        expect.arrayContaining([expect.stringMatching(/^openai:image:plus:plus-restaurant:/)]));
});

test("Plus and aggregate image alarms have independent persistent deduplication keys", async () => {
    imageMonitoringQueries(3, true);
    await recordImageGenerationFailure("plus-restaurant", new Error("HTTP 400"));
    expect(global.fetch).toHaveBeenCalledTimes(2);
    const keys = mockQuery.mock.calls.filter(([sql, params]) =>
        sql.includes("INSERT INTO public.dev_alerts") && params[4] === "alarm").map(([, params]) => params[8]);
    expect(keys).toEqual(expect.arrayContaining([
        expect.stringMatching(/^openai:image:plus:plus-restaurant:/),
        expect.stringMatching(/^openai:image:aggregate:/),
    ]));
    imageMonitoringQueries(4, true, true);
    (global.fetch as jest.Mock).mockClear();
    await recordImageGenerationFailure("plus-restaurant", new Error("HTTP 400"));
    expect(global.fetch).not.toHaveBeenCalled();
});

test("preview image failures do not touch production alert state or send alarms", async () => {
    deploymentEnvironment = "preview\n";
    await recordImageGenerationFailure("plus-restaurant", new Error("HTTP 400"));
    expect(mockQuery).not.toHaveBeenCalled();
    expect(global.fetch).not.toHaveBeenCalled();
});

test("failure to look up Plus entitlement does not prevent the accumulated alarm", async () => {
    imageMonitoringQueries(3, false);
    const implementation = mockQuery.getMockImplementation()!;
    mockQuery.mockImplementation((sql: string, params: unknown[]) => sql.includes("FROM public.restaurant_addons")
        ? Promise.reject(new Error("DB lookup unavailable")) : implementation(sql, params));
    await recordImageGenerationFailure("restaurant", new Error("HTTP 400"));
    expect(global.fetch).toHaveBeenCalledTimes(1);
    expect((global.fetch as jest.Mock).mock.calls[0][1].body).toContain("3 falhas");
});
