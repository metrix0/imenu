import fs from "node:fs";
import { onRequestError } from "../../../instrumentation";
import { query } from "@/lib/database/sql";
import { SCAN_REPORTING_EXCLUDED_RESTAURANTS } from "../scanReporting";
import { checkMenuScanSuccessRate, recordDevAlert, recordGeminiMenuFallback, recordImageGenerationFailure, recordAiRequestFailure, recordIntegrationProbe, resolveDevIncident, IMAGE_GENERATION_FAILURE_OPERATION } from "../health";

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

test.each([
    ["waha", "waha:session:imenu-support"],
    ["waha", "waha:client-outdated:2026-12-19"],
    ["openai", "integration:openai:feature:support"],
    ["openai", "openai:daily-cost:2026-12-19"],
    ["menu-scan", "menu-scan:success-rate"],
    ["ibge", "integration:ibge"],
])("%s rings again for the already-open alarm %s", async (source, incidentKey) => {
    mockQuery.mockResolvedValueOnce({ rows: [] }).mockResolvedValueOnce({ rows: [{ id: "unit-alert" }] });
    await expect(recordDevAlert({ source, title: "Failure", message: "Still failing", trigger: "alarm", incidentKey }))
        .resolves.toMatchObject({ phoneNotified: true });
    expect(mockQuery).toHaveBeenCalledWith(expect.stringContaining("occurrences=occurrences+1"),
        [incidentKey, "Still failing", null, null]);
    expect(global.fetch).toHaveBeenCalledTimes(1);
    expect((global.fetch as jest.Mock).mock.calls[0][1].headers.Priority).toBe("5");
});

test("a resolved hourly fingerprint does not mute a new alarm incident", async () => {
    mockQuery.mockResolvedValueOnce({ rows: [] })
        .mockResolvedValueOnce({ rows: [] })
        .mockResolvedValueOnce({ rows: [{ id: "new-alert" }] });
    await recordDevAlert({ source: "menu-scan", title: "Failure", message: "Still failing", trigger: "alarm",
        incidentKey: "menu-scan:success-rate", deliveryKey: "previous-hour-key" });
    expect(mockQuery).toHaveBeenCalledWith(expect.stringContaining("UPDATE public.dev_alerts SET phone_notified"),
        ["new-alert", true, true, null]);
    expect(global.fetch).toHaveBeenCalledTimes(1);
});

test("payout alarm remains grouped and delivered once per run", async () => {
    mockQuery.mockResolvedValueOnce({ rows: [] }).mockResolvedValueOnce({ rows: [{ id: "unit-alert" }] });
    await recordDevAlert({ source: "payouts", title: "Failure", message: "Still failing", trigger: "alarm", incidentKey: "payout:unnotified:run1" });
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
    expect(mockQuery).toHaveBeenCalledWith(expect.stringContaining("ON CONFLICT DO NOTHING"),
        expect.arrayContaining([expect.stringMatching(/^openai:image:plus:plus-restaurant:/)]));
});

test("Plus and aggregate image alarms ring again within the same hour while retaining independent history keys", async () => {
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
    expect(global.fetch).toHaveBeenCalledTimes(2);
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


test("provider failure telemetry records events without ringing", async () => {
    await recordAiRequestFailure("supportAudio", "HTTP 400", 400);
    expect(mockQuery).toHaveBeenCalledWith(expect.stringContaining("INSERT INTO public.dev_alerts"),
        expect.arrayContaining(["openai", "info", "none", "OpenAI: falha funcional:supportAudio", 400]));
    expect(global.fetch).not.toHaveBeenCalled();
});
test("functional outage immediately sets unhealthy and triggers a feature alarm", async () => {
    mockQuery.mockImplementation(async (sql: string) =>
        sql.includes("SELECT state,check_kind") ? { rows: [{ state: "connected", check_kind: "probe" }] } :
        sql.includes("SELECT incident_key,fingerprint") ? { rows: [] } : { rows: [{ id: "unit-alert" }], rowCount: 1 });
    const result = await recordIntegrationProbe({
        id: "openai", state: "failed", operation: "Modelos e funcionalidades", status: null,
        detail: "Leitura de relatório: 3 falhas/1h",
        functionalFailures: [{ feature: "tool:read_report", label: "Leitura de relatório", lastHour: 3, lastDay: 3 }],
    });
    expect(result.state).toBe("failed");
    expect(mockQuery).toHaveBeenCalledWith(expect.stringContaining("INSERT INTO public.dev_integration_status"),
        expect.arrayContaining(["openai", false, null, "failed"]));
    expect(global.fetch).toHaveBeenCalledTimes(1);
    expect((global.fetch as jest.Mock).mock.calls[0][1].headers).toMatchObject({ Priority: "5", Title: expect.stringContaining("ALARM TRIGGER") });
    expect(mockQuery).toHaveBeenCalledWith(expect.stringContaining("INSERT INTO public.dev_alerts"),
        expect.arrayContaining(["integration:openai:feature:tool:read_report"]));
});
test("functional incidents retain the delivery key and resolve only recovered features", async () => {
    const key = "integration:openai:feature:support", fingerprint = key + ":123";
    mockQuery.mockImplementation(async (sql: string, params: unknown[]) => {
        if (sql.includes("SELECT state,check_kind")) return { rows: [{ state: "failed", check_kind: "probe" }] };
        if (sql.includes("SELECT incident_key,fingerprint")) return { rows: [
            { incident_key: key, fingerprint }, { incident_key: "integration:openai:feature:supportAudio", fingerprint: "audio" },
        ] };
        if (sql.includes("INSERT INTO public.dev_alerts") && params[8] === fingerprint) return { rows: [] };
        return { rows: [{ id: "unit-alert" }], rowCount: 1 };
    });
    await recordIntegrationProbe({
        id: "openai", state: "failed", operation: "Modelos e funcionalidades", status: null, detail: "Suporte IA",
        functionalFailures: [{ feature: "support", label: "Suporte IA", lastHour: 3, lastDay: 4 }],
    });
    expect(mockQuery).toHaveBeenCalledWith(expect.stringContaining("ON CONFLICT DO NOTHING"), expect.arrayContaining([fingerprint]));
    expect(mockQuery).toHaveBeenCalledWith(expect.stringContaining("resolved_at=NOW()"), ["integration:openai:feature:supportAudio"]);
    expect(global.fetch).toHaveBeenCalledTimes(1);
});
test("functional image alarm reuses the immediate aggregate image alarm key", async () => {
    mockQuery.mockImplementation(async (sql: string) =>
        sql.includes("SELECT") ? { rows: [] } : { rows: [{ id: "unit-alert" }], rowCount: 1 });
    await recordIntegrationProbe({
        id: "openai", state: "failed", operation: "Modelos e funcionalidades", status: null, detail: "Geração de imagens",
        functionalFailures: [{ feature: "images", label: "Geração de imagens", lastHour: 3, lastDay: 3 }],
    });
    expect(mockQuery).toHaveBeenCalledWith(expect.stringContaining("INSERT INTO public.dev_alerts"),
        expect.arrayContaining([expect.stringMatching(/^openai:image:aggregate:/)]));
});

describe.each([
    { id: "posthog", name: "PostHog", operation: "Consulta de dados", status: null, detail: "Timeout" },
    { id: "brasilapi", name: "BrasilAPI / CEP", operation: "Consulta CEP pública", status: 404, detail: "HTTP 404" },
    { id: "viacep", name: "ViaCEP / CEP", operation: "Consulta CEP pública", status: 200, detail: "Resposta CEP inválida" },
    { id: "jina", name: "Jina Reader", operation: "Leitura pública", status: 503, detail: "HTTP 503" },
])("$name delayed outage notifications", ({id,name,operation,status,detail}) => {
    const failure = { id, state: "failed" as const, operation, status, detail };
    const key = "integration:" + id;
    const title = "Integração indisponível: " + name;
    const alertId = id + "-incident";

    test("starts a silent incident on the first failure", async () => {
        mockQuery.mockResolvedValueOnce({rows:[]})
            .mockResolvedValueOnce({rows:[]})
            .mockResolvedValueOnce({rows:[{id:alertId,trigger_type:"none"}]});
        expect((await recordIntegrationProbe(failure)).state).toBe("degraded");
        expect(mockQuery).toHaveBeenCalledWith(
            expect.stringContaining("created_at <= NOW() - ($10::int * INTERVAL '1 minute')"),
            [id,title,detail,"warning","none",operation,status,key,null,60]);
        expect(global.fetch).not.toHaveBeenCalled();
    });

    test("does not notify before the hour or after successful delivery", async () => {
        mockQuery.mockResolvedValueOnce({rows:[{state:"degraded",check_kind:"probe"}]})
            .mockResolvedValueOnce({rows:[]})
            .mockResolvedValueOnce({rows:[]})
            .mockResolvedValueOnce({rows:[]});
        expect((await recordIntegrationProbe(failure)).state).toBe("failed");
        expect(global.fetch).not.toHaveBeenCalled();
        expect(mockQuery).toHaveBeenCalledWith(expect.stringContaining("dev_alerts.phone_notified IS NOT TRUE"),
            expect.arrayContaining([key,60]));
    });

    test("claims the existing incident after one hour and sends a normal notification", async () => {
        mockQuery.mockResolvedValueOnce({rows:[{state:"failed",check_kind:"probe"}]})
            .mockResolvedValueOnce({rows:[]})
            .mockResolvedValueOnce({rows:[{id:alertId,trigger_type:"notification"}]});
        await recordIntegrationProbe(failure);
        expect(global.fetch).toHaveBeenCalledTimes(1);
        expect((global.fetch as jest.Mock).mock.calls[0][1].headers).toMatchObject({Priority:"4",Title:title});
        expect(mockQuery).toHaveBeenCalledWith(expect.stringContaining("UPDATE public.dev_alerts SET phone_notified"),
            [alertId,true,false,null]);
    });

    test("recovery resolves the timer", async () => {
        mockQuery.mockResolvedValueOnce({rows:[{state:"failed",check_kind:"probe"}]});
        await recordIntegrationProbe({...failure,state:"connected",status:200});
        expect(mockQuery).toHaveBeenCalledWith(expect.stringContaining("resolved_at=NOW()"),[key]);
        expect(global.fetch).not.toHaveBeenCalled();
    });

    test("storage failure cannot bypass the notification delay", async () => {
        mockQuery.mockResolvedValueOnce({rows:[{state:"failed",check_kind:"probe"}]})
            .mockResolvedValueOnce({rows:[]})
            .mockRejectedValueOnce(new Error("DB unavailable"));
        await recordIntegrationProbe(failure);
        expect(global.fetch).not.toHaveBeenCalled();
    });
});


test("malformed POST requests are logged locally but genuine app errors still notify", async () => {
    const previous = process.env.NEXT_RUNTIME;
    process.env.NEXT_RUNTIME = "nodejs";
    const warn = jest.spyOn(console, "warn").mockImplementation(() => {});
    try {
        const context = { routePath: "/[slug]/[id]/page" };
        await onRequestError(new Error('Failed to find Server Action "x". This request might be from an older or newer deployment.'), { method: "POST" }, context);
        await onRequestError(new TypeError("Failed to parse body as FormData.", { cause: new TypeError("no boundary found in multipart body") }), { method: "POST" }, context);
        expect(warn).toHaveBeenCalledTimes(2);
        expect(mockQuery).not.toHaveBeenCalled();
        expect(global.fetch).not.toHaveBeenCalled();
        await onRequestError(new Error('Failed to find Server Action "valid-action-id".'), { method: "POST" }, context);
        expect(global.fetch).toHaveBeenCalledTimes(1);
    } finally {
        if (previous === undefined) delete process.env.NEXT_RUNTIME;
        else process.env.NEXT_RUNTIME = previous;
    }
});

test("silent VPS recovery uses the diagnostic trigger without phone delivery", async () => {
    await recordDevAlert({ source: "vps-monitor", title: "iMenu: recovered", message: "operation:printer_recent_failures", severity: "info", notification: true, trigger: "none" });
    expect(mockQuery).toHaveBeenCalledWith(expect.stringContaining("INSERT INTO public.dev_alerts"), expect.arrayContaining(["vps-monitor", "none"]));
    expect(global.fetch).not.toHaveBeenCalled();
});


test.each([
    ["waha", "A sessão está indisponível", true],
    ["waha_webhooks", "Webhook indisponível", true],
    ["waha-webhook-delivery", "Webhook indisponível", true],
    ["vps-monitor", "TRIGGER ALARM\nhost:container:imenu-kinghost-waha (1)", true],
    ["vps-monitor", "TRIGGER ALARM\noperation:wa_webhooks_failed (4)", true],
    ["vps-monitor", "TRIGGER ALARM\nhost:container:supabase-db (1)", false],
    ["vps-monitor", "TRIGGER ALARM\nhost:container:imenu-kinghost-waha (1)\nhost:container:supabase-db (1)", false],
    ["waha-update", "Atualização falhou", false],
])("WAHA maintenance only suppresses its own alarms (%s)", async (source, message, suppressed) => {
    jest.spyOn(fs, "readFileSync").mockImplementation((path, options) =>
        path === ".next/cache/waha-maintenance-started" ? String(Math.floor(Date.now()/1000) - 10) :
        path === ".imenu-deployment-environment" ? "production\n" : readFileSync(path, options));
    const result = await recordDevAlert({source, title:"ALARM TRIGGER · Failed", message, trigger:"alarm", severity:"critical"});
    expect(result.maintenanceSuppressed === true).toBe(suppressed);
    expect(global.fetch).toHaveBeenCalledTimes(suppressed ? 0 : 1);
    if (suppressed) expect(mockQuery).toHaveBeenCalledWith(expect.stringContaining("'none'"),
        expect.arrayContaining([source, expect.stringContaining("Manutenção WAHA"), message, expect.stringMatching(/^waha-maintenance:/)]));
});

test("expired maintenance cannot prevent a WAHA alarm", async () => {
    jest.spyOn(fs, "readFileSync").mockImplementation((path, options) =>
        path === ".next/cache/waha-maintenance-started" ? String(Math.floor(Date.now()/1000) - 3600) :
        path === ".imenu-deployment-environment" ? "production\n" : readFileSync(path, options));
    await recordDevAlert({source:"waha", title:"Failed", message:"safe", trigger:"alarm", severity:"critical", incidentKey:"waha:api"});
    expect(global.fetch).toHaveBeenCalledTimes(1);
    expect(mockQuery).toHaveBeenCalledWith(expect.stringContaining("INSERT INTO public.dev_alerts"), expect.arrayContaining(["waha:api","alarm"]));
});

describe("hourly menu scan success-rate alarm", () => {
    const hour = new Date("2026-12-16T18:02:00Z");
    test("skips preview and the other three quarter-hour invocations", async () => {
        deploymentEnvironment = "preview\n";
        await checkMenuScanSuccessRate(hour);
        deploymentEnvironment = "production\n";
        for (const minute of [17, 32, 47]) {
            await checkMenuScanSuccessRate(new Date(`2026-12-16T18:${minute}:00Z`));
        }
        expect(mockQuery).not.toHaveBeenCalled();
        expect(global.fetch).not.toHaveBeenCalled();
    });

    test("does not alert or resolve an incident on fewer than five completed scans", async () => {
        mockQuery.mockResolvedValueOnce({ rows: [{ total: 4, successful: 0 }] });
        await checkMenuScanSuccessRate(hour);
        expect(mockQuery).toHaveBeenCalledTimes(1);
        expect(mockQuery).toHaveBeenCalledWith(expect.stringContaining("restaurant_id <> ALL($1::uuid[])"), [SCAN_REPORTING_EXCLUDED_RESTAURANTS]);
        expect(global.fetch).not.toHaveBeenCalled();
    });

    test.each([5, 6, 10])("resolves with %i of 10 successful scans (at or above 50%)", async (successful) => {
        mockQuery.mockResolvedValueOnce({ rows: [{ total: 10, successful }] });
        await checkMenuScanSuccessRate(hour);
        expect(mockQuery).toHaveBeenCalledWith(expect.stringContaining("resolved_at=NOW()"), ["menu-scan:success-rate"]);
        expect(global.fetch).not.toHaveBeenCalled();
    });

    test("triggers a critical alarm below 50% and reuses the existing incident key", async () => {
        mockQuery.mockResolvedValueOnce({ rows: [{ total: 5, successful: 2 }] })
            .mockResolvedValueOnce({ rows: [{ fingerprint: "existing-scan-alarm" }] });
        await checkMenuScanSuccessRate(hour);
        expect(mockQuery).toHaveBeenCalledWith(expect.stringContaining("INSERT INTO public.dev_alerts"),
            expect.arrayContaining(["critical", "alarm", "menu-scan:success-rate", "existing-scan-alarm"]));
        expect((global.fetch as jest.Mock).mock.calls[0][1].headers.Priority).toBe("5");
        expect((global.fetch as jest.Mock).mock.calls[0][1].body).toContain("2/5");
        expect((global.fetch as jest.Mock).mock.calls[0][1].body).toContain("Últimas 6 horas");
        expect((global.fetch as jest.Mock).mock.calls[0][1].body).toContain("Limite: 50%");
        expect(mockQuery).toHaveBeenCalledWith(expect.stringContaining("interval '6 hours'"), [SCAN_REPORTING_EXCLUDED_RESTAURANTS]);
    });
});
