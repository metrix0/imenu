import fs from "node:fs";
import { onRequestError } from "../../../instrumentation";
import { query } from "@/lib/database/sql";
import { SCAN_REPORTING_EXCLUDED_RESTAURANTS } from "../scanReporting";
import { checkAiFunctionalFailureAlarms } from "../aiFunctionalHealth";
import { menuLinkErrors } from "@/lib/menu/menuLinkErrors";
import { checkMenuScanFailures, recordDevAlert, recordGeminiMenuFallback, recordImageGenerationFailure, recordAiRequestFailure, recordIntegrationProbe, resolveDevIncident, IMAGE_GENERATION_FAILURE_OPERATION } from "../health";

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
    jest.spyOn(Date, "now").mockReturnValue(Date.parse("2026-12-27T12:00:00Z"));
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
    await checkAiFunctionalFailureAlarms();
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

test("daily spend alarm atomically claims up to three occurrences and then stops", async () => {
    const input = { source: "openai", title: "ALARM TRIGGER", message: "Daily spend", trigger: "alarm" as const,
        incidentKey: "openai:daily-cost:2026-12-21", maxAlarmOccurrences: 3 };
    mockQuery.mockResolvedValueOnce({ rows: [{ id: "unit-alert" }] });
    await expect(recordDevAlert(input)).resolves.toMatchObject({ phoneNotified: true });
    expect(mockQuery).toHaveBeenCalledWith(expect.stringContaining("WHERE dev_alerts.occurrences < $10::int"),
        expect.arrayContaining([input.incidentKey, 3]));

    mockQuery.mockClear().mockResolvedValueOnce({ rows: [] });
    (global.fetch as jest.Mock).mockClear();
    // PostgreSQL returns no row once the limit has been reached, including an existing incident above the cap.
    await expect(recordDevAlert(input)).resolves.toMatchObject({ phoneNotified: false });
    expect(mockQuery).toHaveBeenCalledTimes(1);
    expect(global.fetch).not.toHaveBeenCalled();

    mockQuery.mockRejectedValueOnce(new Error("Database unavailable"));
    await expect(recordDevAlert(input)).resolves.toMatchObject({ phoneNotified: false });
    expect(global.fetch).not.toHaveBeenCalled();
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

test("each image failure raises one immediate alarm regardless of prior failures", async () => {
    await recordImageGenerationFailure("free-restaurant", new Error("HTTP 400 unsupported input_fidelity"));
    await recordImageGenerationFailure("plus-restaurant", new Error("HTTP 400"));
    expect(mockQuery).toHaveBeenCalledWith(expect.stringContaining("INSERT INTO public.dev_alerts"),
        expect.arrayContaining(["openai", "critical", "alarm", IMAGE_GENERATION_FAILURE_OPERATION]));
    expect(global.fetch).toHaveBeenCalledTimes(2);
    const keys = mockQuery.mock.calls.filter(([sql, params]) =>
        sql.includes("INSERT INTO public.dev_alerts") && params[4] === "alarm").map(([, params]) => params[8]);
    expect(new Set(keys).size).toBe(2);
    expect(keys.every(key => key.startsWith("openai:final-failure:direct:"))).toBe(true);
});

test("preview image failures do not touch production alert state or send alarms", async () => {
    deploymentEnvironment = "preview\n";
    await recordImageGenerationFailure("plus-restaurant", new Error("HTTP 400"));
    expect(mockQuery).not.toHaveBeenCalled();
    expect(global.fetch).not.toHaveBeenCalled();
});

test("provider failure telemetry records events without ringing", async () => {
    await recordAiRequestFailure("supportAudio", "HTTP 400", 400);
    expect(mockQuery).toHaveBeenCalledWith(expect.stringContaining("INSERT INTO public.dev_alerts"),
        expect.arrayContaining(["openai", "info", "none", "OpenAI: falha funcional:supportAudio", 400]));
    expect(global.fetch).not.toHaveBeenCalled();
});
test("every terminal WhatsApp failure rings once with a separate delivery key", async () => {
    await recordAiRequestFailure("whatsapp", "Operação de IA não concluída.", null, true);
    await recordAiRequestFailure("whatsapp", "HTTP 503", 503, true);
    expect(global.fetch).toHaveBeenCalledTimes(2);
    const keys = mockQuery.mock.calls.filter(([sql]) => sql.includes("INSERT INTO public.dev_alerts")).map(([, params]) => params[8]);
    expect(new Set(keys).size).toBe(2);
    expect(keys.every(key => key.startsWith("openai:final-failure:direct:"))).toBe(true);
    expect(mockQuery).toHaveBeenCalledWith(expect.stringContaining("ON CONFLICT (fingerprint)"),
        expect.arrayContaining(["openai", "critical", "alarm", "OpenAI: falha final:whatsapp"]));
});

test("a delivered failure key does not ring on retry", async () => {
    mockQuery.mockResolvedValueOnce({ rows: [] });
    await recordDevAlert({ source: "openai", title: "Failure", message: "Final", trigger: "alarm",
        repeatAlarm: false, deliveryKey: "openai:final-failure:direct:existing" });
    expect(mockQuery).toHaveBeenCalledWith(expect.stringContaining("WHERE NOT dev_alerts.phone_notified"),
        expect.arrayContaining(["openai:final-failure:direct:existing"]));
    expect(global.fetch).not.toHaveBeenCalled();
});

test("historical functional counts do not trigger an integration alarm", async () => {
    const result = await recordIntegrationProbe({
        id: "openai", state: "connected", operation: "Modelos e funcionalidades", status: 200,
        detail: "Leitura de relatório: 3 falhas/1h",
        functionalFailures: [{ feature: "tool:read_report", label: "Leitura de relatório", lastHour: 3, lastDay: 3 }],
    });
    expect(result.state).toBe("connected");
    expect(mockQuery).toHaveBeenCalledWith(expect.stringContaining("INSERT INTO public.dev_integration_status"),
        expect.arrayContaining(["openai", true, 200, "connected"]));
    expect(global.fetch).not.toHaveBeenCalled();
});

const failureCursor = { since: "2026-12-19 14:32:00+00", through: "2026-12-19 14:47:00+00" };
const storedRunFailure = {
    failure_id: "run:123", feature: "assistant", failed_at: "2026-12-19 14:40:00+00",
    detail: null, http_status: null,
};

function failureMonitorQueries(failures: Record<string, unknown>[]) {
    mockQuery.mockImplementation(async (sql: string) => {
        if (sql.includes("SELECT GREATEST(checked_at")) return { rows: [failureCursor] };
        if (sql.includes("SELECT failure_id, feature")) return { rows: failures };
        return { rows: [{ id: "unit-alert" }], rowCount: 1 };
    });
}

test("monitor rings for the first stored failure and excludes already notified events on subsequent checks", async () => {
    failureMonitorQueries([storedRunFailure]);
    await checkAiFunctionalFailureAlarms();
    expect(global.fetch).toHaveBeenCalledTimes(1);
    expect(mockQuery).toHaveBeenCalledWith(expect.stringContaining("INSERT INTO public.dev_alerts"),
        expect.arrayContaining(["openai:final-failure:run:123"]));
    expect(mockQuery).toHaveBeenCalledWith(expect.stringContaining("a.fingerprint = $5 || f.failure_id AND a.phone_notified"),
        expect.arrayContaining([failureCursor.since, failureCursor.through]));
    expect(mockQuery).toHaveBeenCalledWith(expect.stringContaining("WHERE source='openai'), now()) AS baseline"),
        ["openai:functional-failure-alarms"]);
    expect(mockQuery).toHaveBeenCalledWith(expect.stringContaining("UPDATE public.dev_integration_status SET checked_at"),
        ["openai:functional-failure-alarms", failureCursor.through]);
    failureMonitorQueries([]);
    await checkAiFunctionalFailureAlarms();
    expect(global.fetch).toHaveBeenCalledTimes(1);
    failureMonitorQueries([{ ...storedRunFailure, failure_id: "run:456" }]);
    await checkAiFunctionalFailureAlarms();
    expect(global.fetch).toHaveBeenCalledTimes(2);
    expect(mockQuery).toHaveBeenCalledWith(expect.stringContaining("INSERT INTO public.dev_alerts"),
        expect.arrayContaining(["openai:final-failure:run:456"]));
});

test("monitor retries an undelivered alarm with the same key and preserves its cursor", async () => {
    failureMonitorQueries([storedRunFailure]);
    (global.fetch as jest.Mock).mockResolvedValueOnce(new Response("", { status: 503 }));
    await checkAiFunctionalFailureAlarms();
    expect(mockQuery).not.toHaveBeenCalledWith(expect.stringContaining("UPDATE public.dev_integration_status SET checked_at"), expect.anything());
    await checkAiFunctionalFailureAlarms();
    expect(global.fetch).toHaveBeenCalledTimes(2);
    const keys = mockQuery.mock.calls.filter(([sql]) => sql.includes("INSERT INTO public.dev_alerts")).map(([, params]) => params[8]);
    expect(keys).toEqual(["openai:final-failure:run:123", "openai:final-failure:run:123"]);
    expect(mockQuery).toHaveBeenCalledWith(expect.stringContaining("UPDATE public.dev_integration_status SET checked_at"),
        ["openai:functional-failure-alarms", failureCursor.through]);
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
    ["2026-12-28T05:59:59.999Z", "vps-monitor", "notification", false],
    ["2026-12-28T06:00:00.000Z", "vps-monitor", "notification", true],
    ["2026-12-28T06:30:00.000Z", "openai", "alarm", true],
    ["2026-12-28T06:59:59.999Z", "resend", "alarm", true],
    ["2026-12-28T07:00:00.000Z", "resend", "alarm", false],
] as const)("overnight maintenance at %s for %s", async (time, source, trigger, suppressed) => {
    jest.mocked(Date.now).mockReturnValue(Date.parse(time));
    const result = await recordDevAlert({ source, title: "Failure", message: "safe", trigger });
    expect(result.maintenanceSuppressed === true).toBe(suppressed);
    expect(result.overnightSuppressed === true).toBe(suppressed);
    expect(global.fetch).toHaveBeenCalledTimes(suppressed ? 0 : 1);
    if (suppressed) {
        expect(mockQuery).toHaveBeenCalledWith(expect.stringContaining("last_seen_at,read_at"), [
            source, "Manutenção programada · Failure", "safe", expect.stringMatching(/^overnight-maintenance:/),
            null, null, true,
        ]);
    }
});

test("waits to notify if claiming a delivery crosses into overnight maintenance", async () => {
    const clock = jest.mocked(Date.now);
    clock.mockReturnValue(Date.parse("2026-12-28T05:59:59.999Z"));
    mockQuery.mockImplementationOnce(async () => {
        clock.mockReturnValue(Date.parse("2026-12-28T06:00:00.000Z"));
        return { rows: [{ id: "unit-alert" }], rowCount: 1 };
    });
    const alert = { source: "support", title: "Failure", message: "safe", trigger: "alarm", deliveryKey: "pending" } as const;
    await expect(recordDevAlert(alert)).resolves.toEqual({
        phoneNotified: false, deliveryError: null, maintenanceSuppressed: true, overnightSuppressed: true,
    });
    expect(mockQuery).toHaveBeenLastCalledWith(expect.stringContaining("SET delivery_error=$2"),
        ["unit-alert", "Manutenção programada"]);
    expect(global.fetch).not.toHaveBeenCalled();
    clock.mockReturnValue(Date.parse("2026-12-28T07:00:00.000Z"));
    await expect(recordDevAlert(alert)).resolves.toEqual({ phoneNotified: true, deliveryError: null });
    expect(global.fetch).toHaveBeenCalledTimes(1);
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

describe("consecutive menu scan failure alarm", () => {
    const failures = Array.from({ length: 5 }, (_, i) => ({
        id: String(10 - i), restaurant_id: `restaurant-${i}`, outcome: "failed",
    }));

    test("skips preview", async () => {
        deploymentEnvironment = "preview\n";
        await checkMenuScanFailures();
        expect(mockQuery).not.toHaveBeenCalled();
        expect(global.fetch).not.toHaveBeenCalled();
    });

    test("selects only eligible completed scans using shared link-error codes and legacy codes", async () => {
        mockQuery.mockResolvedValueOnce({ rows: [] });
        await checkMenuScanFailures();
        expect(mockQuery).toHaveBeenCalledTimes(1);
        const [sql, params] = mockQuery.mock.calls[0];
        expect(sql).toContain("analysis_finished_at IS NOT NULL");
        expect(sql).toContain("reused_from_attempt_id IS NULL");
        expect(sql).toContain("restaurant_id <> ALL($1::uuid[])");
        expect(sql).toContain("outcome = 'success' OR (");
        expect(sql).toContain("outcome = 'failed'");
        expect(sql).toContain("error_code IS NOT NULL OR gemini_error IS NOT NULL OR openai_error IS NOT NULL");
        expect(sql).toContain("coalesce(error_code, '') <> ALL($2::text[])");
        expect(sql).toContain("^link_http_[0-9]{3}$");
        expect(sql).toContain("LIMIT 5");
        expect(params).toEqual([SCAN_REPORTING_EXCLUDED_RESTAURANTS,
            [...Object.keys(menuLinkErrors), "invalid_files", "scan_result_unavailable"]]);
        expect(global.fetch).not.toHaveBeenCalled();
    });

    test.each([
        ["fewer than five scans", failures.slice(0, 4)],
        ["a successful scan", [{ ...failures[0], outcome: "success" }, ...failures.slice(1)]],
        ["a repeated restaurant", [{ ...failures[0], restaurant_id: failures[1].restaurant_id }, ...failures.slice(1)]],
    ])("does not alarm for %s", async (_description, rows) => {
        mockQuery.mockResolvedValueOnce({ rows });
        await checkMenuScanFailures();
        expect(mockQuery).toHaveBeenCalledTimes(1);
        expect(global.fetch).not.toHaveBeenCalled();
    });

    test("triggers a critical alarm for five distinct restaurant failures", async () => {
        mockQuery.mockResolvedValueOnce({ rows: failures });
        await checkMenuScanFailures();
        expect(mockQuery).toHaveBeenCalledWith(expect.stringContaining("INSERT INTO public.dev_alerts"),
            expect.arrayContaining(["critical", "alarm", "menu-scan:five-failures:10:9:8:7:6"]));
        expect((global.fetch as jest.Mock).mock.calls[0][1].headers.Priority).toBe("5");
        expect((global.fetch as jest.Mock).mock.calls[0][1].body).toContain("5 restaurantes diferentes");
    });

    test("does not ring again for an already-delivered group of scans", async () => {
        mockQuery.mockResolvedValueOnce({ rows: failures }).mockResolvedValueOnce({ rows: [] });
        await checkMenuScanFailures();
        expect(mockQuery).toHaveBeenCalledWith(expect.stringContaining("ON CONFLICT (fingerprint) DO UPDATE"),
            expect.arrayContaining(["menu-scan:five-failures:10:9:8:7:6"]));
        expect(global.fetch).not.toHaveBeenCalled();
    });
});
