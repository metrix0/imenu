import { runIntegrationChecks } from "../integrationProbes";
import { query } from "@/lib/database/sql";
import { recordDevAlert, recordIntegrationProbe, resolveDevIncident } from "../health";
import { checkCnefe } from "@/lib/delivery/cnefe";

jest.mock("@/lib/database/sql", () => ({ query: jest.fn() }));
jest.mock("@/lib/delivery/cnefe", () => ({ checkCnefe: jest.fn() }));
jest.mock("@/lib/analytics/posthogQuery", () => ({
    getPostHogConfig: jest.fn(() => ({
        personalApiKey: "test-personal-token", projectId: "1", rawHost: "https://us.posthog.com",
    })),
    postHogApiHost: jest.fn((host: string) => host),
}));
jest.mock("@/lib/dev/health", () => ({
    recordDevAlert: jest.fn().mockResolvedValue(undefined),
    recordIntegrationProbe: jest.fn(async (result: unknown) => result),
    resolveDevIncident: jest.fn().mockResolvedValue(undefined),
    GEMINI_FALLBACK_INCIDENT: "integration:gemini:menu-fallback",
    GEMINI_FALLBACK_OPERATION: "Importação de cardápio: fallback OpenAI",
    GEMINI_FALLBACK_THRESHOLD: 3,
    IMAGE_GENERATION_FAILURE_OPERATION: "Vendas IA: falha na geração de imagem",
    AI_FUNCTIONAL_FAILURE_OPERATION_PREFIX: "OpenAI: falha funcional:",
    AI_FINAL_FAILURE_OPERATION_PREFIX: "OpenAI: falha final:",
    AI_FAILURE_DELIVERY_PREFIX: "openai:final-failure:",
    AI_FUNCTIONAL_LABELS: jest.requireActual("../health").AI_FUNCTIONAL_LABELS,
    isProductionAlertRuntime: jest.fn(() => false),
}));

const mockQuery = query as jest.Mock;
const mockProbe = recordIntegrationProbe as jest.Mock;
const mockCnefe = checkCnefe as jest.Mock;
const originalFetch = global.fetch;
const keys = ["NEXT_PUBLIC_TOMTOM_API_KEY", "NEXT_PUBLIC_ARCGIS_API_KEY", "NTFY_TOPIC", "OPENAI_API_KEY", "OPENAI_ADMIN_KEY", "OPENAI_ASSISTANT_API_KEY", "OPENAI_SUPPORT_API_KEY", "JINA_API_KEY"] as const;
const saved = Object.fromEntries(keys.map(key => [key, process.env[key]]));
let previousCheck: string | null = null;
let lastDeliveryError: string | null = null;
let posthogStatus = 200;
let functionalRows: { feature: string; last_hour: number; last_day: number }[] = [];
let functionalQueryFails = false;
let jinaBalance: number | null = null;

beforeEach(() => {
    jest.clearAllMocks();
    mockCnefe.mockResolvedValue({ state: "failed", operation: "Geocodificação local", detail: "Base CNEFE indisponível.", status: null });
    process.env.NEXT_PUBLIC_TOMTOM_API_KEY = "tomtom-key";
    process.env.NEXT_PUBLIC_ARCGIS_API_KEY = "arcgis-key";
    process.env.NTFY_TOPIC = "test-topic";
    delete process.env.JINA_API_KEY;
    delete process.env.OPENAI_ADMIN_KEY;
    previousCheck = null;
    lastDeliveryError = null;
    posthogStatus = 200;
    functionalRows = [];
    functionalQueryFails = false;
    jinaBalance = null;

    mockQuery.mockImplementation(async (sql: string, params?: unknown[]) => {
        if (sql.includes("FROM failures GROUP BY feature")) {
            if (functionalQueryFails) throw new Error("DB unavailable");
            return { rows: functionalRows };
        }
        if (sql.includes("FROM public.dev_integration_status")) return {
            rows: previousCheck ? [{
                checked_at: previousCheck, operation: params?.[0] === "arcgis"
                    ? "Geocodificação pública diária" : "Geocodificação autenticada diária",
            }] : [{ checked_at: new Date().toISOString(), operation: "Metadados públicos" }],
        };
        if (sql.includes("FROM public.dev_alerts") && sql.includes("phone_notified")) {
            return { rows: [{ phone_notified: !lastDeliveryError, delivery_error: lastDeliveryError }] };
        }
        if (sql.includes("COUNT(*)::int AS total")) return { rows: [{ total: 0 }] };
        return { rows: [] };
    });

    global.fetch = jest.fn(async (url: string | URL) => {
        const address = String(url);
        if (address === "https://billing.jina.ai/api/v1/api_keys/lookup")
            return new Response(JSON.stringify({ data: [jinaBalance === null ? null : { wallet: { total_balance: jinaBalance } }] }), { status: 200 });
        if (address.includes("/api/projects/1/query/"))
            return new Response(
                posthogStatus === 200 ? JSON.stringify({ results: [[1]] }) : "Forbidden",
                { status: posthogStatus }
            );
        if (address.includes("viacep.com.br/ws/"))
            return new Response(JSON.stringify({ cep: "01001-000", localidade: "São Paulo", uf: "SP", logradouro: "Praça da Sé", bairro: "Sé" }), { status: 200 });
        if (address.includes("ntfy.sh/v1/health"))
            return new Response(JSON.stringify({ healthy: true }), { status: 200 });
        if (address.includes("api.tomtom.com/search/2/geocode/"))
            return new Response(JSON.stringify({ results: [{ position: { lat: -23, lon: -46 } }] }), { status: 200 });
        if (address.includes("geocode.arcgis.com") && address.includes("findAddressCandidates"))
            return new Response(JSON.stringify({ candidates: [{ score: 99 }] }), { status: 200 });
        return new Response(JSON.stringify({}), { status: 200 });
    }) as unknown as typeof fetch;
});

afterAll(() => {
    global.fetch = originalFetch;
    for (const key of keys) {
        if (saved[key] === undefined) delete process.env[key];
        else process.env[key] = saved[key];
    }
});

const observed = (source: string): any => mockProbe.mock.calls
    .map(([result]) => result)
    .find((result: any) => result.id === source);

test("checks TomTom and ArcGIS actual geocoding once and validates PostHog queries and ntfy health", async () => {
    await runIntegrationChecks();
    expect(observed("tomtom")).toMatchObject({ state: "connected", status: 200 });
    expect(observed("arcgis")).toMatchObject({
        state: "connected", status: 200, operation: "Geocodificação pública diária",
        detail: "Geocodificação pública OK · 1 consulta diária.",
    });
    expect(observed("posthog")).toMatchObject({ state: "connected", status: 200 });
    expect(observed("ntfy")).toMatchObject({ state: "connected", status: 200 });
    const calls = (global.fetch as jest.Mock).mock.calls;
    expect(calls.filter(([url]) => String(url).includes("api.tomtom.com"))).toHaveLength(1);
    const arcgisCalls = calls.filter(([url]) => String(url).includes("findAddressCandidates"));
    expect(arcgisCalls).toHaveLength(1);
    const arcgisUrl = new URL(String(arcgisCalls[0][0]));
    expect(arcgisUrl.hostname).toBe("geocode.arcgis.com");
    expect(arcgisUrl.searchParams.has("token")).toBe(false);
    expect(calls.filter(([url]) => String(url).includes("ntfy.sh"))).toHaveLength(1);
    expect(calls.some(([, init]) => init?.body?.includes("SELECT 1"))).toBe(true);
});

test("skips provider geocoding while the daily verification is fresh", async () => {
    previousCheck = new Date().toISOString();
    await runIntegrationChecks();
    expect(observed("tomtom")).toBeUndefined();
    expect(observed("arcgis")).toBeUndefined();
    const calls = (global.fetch as jest.Mock).mock.calls;
    expect(calls.some(([url]) => /api.tomtom.com|findAddressCandidates/.test(String(url)))).toBe(false);
});

test("rechecks providers when the previous test is older than 24 hours", async () => {
    previousCheck = new Date(Date.now() - 25 * 60 * 60 * 1000).toISOString();
    await runIntegrationChecks();
    expect(observed("tomtom")).toMatchObject({ state: "connected" });
    expect(observed("arcgis")).toMatchObject({ state: "connected" });
});

test("PostHog still exposes an actionable scope error when queries return 403", async () => {
    posthogStatus = 403;
    await runIntegrationChecks();
    expect(observed("posthog")).toMatchObject({ state: "failed", status: 403 });
    expect(observed("posthog").detail).toContain("query:read");
});

test("ntfy shows degraded only for an actual failed send, not untested phone delivery", async () => {
    lastDeliveryError = "ntfy HTTP 429";
    await runIntegrationChecks();
    expect(observed("ntfy")).toMatchObject({ state: "degraded" });
});

test("scheduled integration checks include the local CNEFE failure", async () => {
    await runIntegrationChecks();
    expect(mockCnefe).toHaveBeenCalledTimes(1);
    expect(observed("ibge")).toMatchObject({
        state: "failed", operation: "Geocodificação local",
        detail: "Base CNEFE indisponível.", status: null,
    });
});

test("checks Jina using one small public reader request", async () => {
    await runIntegrationChecks();
    expect(observed("jina")).toMatchObject({ state: "connected", status: 200 });
    expect((global.fetch as jest.Mock).mock.calls.filter(([url]) => String(url).startsWith("https://r.jina.ai/"))).toHaveLength(1);
    expect((global.fetch as jest.Mock).mock.calls.some(([url]) => String(url).includes("billing.jina.ai"))).toBe(false);
});

test.each([1_000_000, 999_999, 0])("notifies at or below the Jina 90%% usage threshold (%i tokens remaining)", async balance => {
    process.env.JINA_API_KEY = "test-reader-key";
    jinaBalance = balance;
    await runIntegrationChecks();
    const lookup = (global.fetch as jest.Mock).mock.calls.filter(([url]) => String(url) === "https://billing.jina.ai/api/v1/api_keys/lookup");
    expect(lookup).toHaveLength(1);
    expect(lookup[0][1]).toMatchObject({ method: "POST", body: JSON.stringify({ api_keys: ["test-reader-key"] }), redirect: "error" });
    expect(recordDevAlert).toHaveBeenCalledWith(expect.objectContaining({
        source: "jina", trigger: "notification", incidentKey: "integration:jina:token-balance",
        message: expect.stringContaining(balance.toLocaleString("pt-BR")),
    }));
});

test("resolves a Jina balance alert when tokens have been replenished", async () => {
    process.env.JINA_API_KEY = "test-reader-key";
    jinaBalance = 1_000_001;
    await runIntegrationChecks();
    expect(resolveDevIncident).toHaveBeenCalledWith("integration:jina:token-balance");
    expect(recordDevAlert).not.toHaveBeenCalledWith(expect.objectContaining({ source: "jina", operation: "Saldo de tokens Jina" }));
});

test("does not report a low Jina balance when the key could not be looked up", async () => {
    process.env.JINA_API_KEY = "test-reader-key";
    await runIntegrationChecks();
    expect(recordDevAlert).not.toHaveBeenCalledWith(expect.objectContaining({ source: "jina", operation: "Saldo de tokens Jina" }));
    expect(resolveDevIncident).not.toHaveBeenCalledWith("integration:jina:token-balance");
});


test("checks dedicated OpenAI keys and shared fallback once each, reporting failed feature keys", async () => {
    process.env.OPENAI_API_KEY = "shared-key";
    process.env.OPENAI_ASSISTANT_API_KEY = "assistant-key";
    process.env.OPENAI_SUPPORT_API_KEY = "support-key";
    const fetchBefore = global.fetch;
    global.fetch = jest.fn(async (url, init) => {
        if (String(url).endsWith("/v1/models"))
            return new Response("{}", { status: new Headers(init?.headers).get("Authorization") === "Bearer support-key" ? 401 : 200 });
        return fetchBefore(url, init);
    }) as typeof fetch;
    await runIntegrationChecks();
    const calls = (global.fetch as jest.Mock).mock.calls.filter(([url]) => String(url).endsWith("/v1/models"));
    expect(calls).toHaveLength(3);
    expect(observed("openai")).toMatchObject({ state: "failed", status: 401 });
    expect(observed("openai").detail).toContain("support");
    expect(observed("openai").detail).not.toContain("support-key");
});


test("all historical functional failures remain visible without declaring an API outage", async () => {
    process.env.OPENAI_API_KEY = "shared-key";
    functionalRows = [
        { feature: "images", last_hour: 3, last_day: 3 },
        { feature: "tool:read_report", last_hour: 1, last_day: 5 },
        { feature: "support", last_hour: 2, last_day: 2 },
        { feature: "supportAudio", last_hour: 0, last_day: 20 },
    ];
    await runIntegrationChecks();
    expect(observed("openai")).toMatchObject({ state: "connected", status: 200, functionalFailures: [
        { feature: "images", lastHour: 3, lastDay: 3 },
        { feature: "tool:read_report", lastHour: 1, lastDay: 5 },
        { feature: "support", lastHour: 2, lastDay: 2 },
        { feature: "supportAudio", lastHour: 0, lastDay: 20 },
    ] });
    expect(observed("openai").detail).toContain("Geração de imagens");
    expect(observed("openai").detail).toContain("Leitura de relatório");
    expect(observed("openai").detail).toContain("Transcrição de áudio");
});
test("old functional failures remain in diagnostics without changing API health", async () => {
    process.env.OPENAI_API_KEY = "shared-key";
    functionalRows = [{ feature: "images", last_hour: 0, last_day: 12 }];
    await runIntegrationChecks();
    expect(observed("openai")).toMatchObject({ state: "connected", functionalFailures: [
        { feature: "images", lastHour: 0, lastDay: 12 },
    ] });
});
test("an unavailable telemetry query cannot yield a healthy OpenAI status", async () => {
    process.env.OPENAI_API_KEY = "shared-key";
    functionalQueryFails = true;
    await runIntegrationChecks();
    expect(observed("openai")).toMatchObject({ state: "unverified", status: null });
});

test.each([
    { primary: 200, fallback: 200, expected: "connected", requests: 1 },
    { primary: 404, fallback: 200, expected: "connected", requests: 2 },
    { primary: 404, fallback: 404, expected: "failed", requests: 2 },
    { primary: 503, fallback: 503, expected: "failed", requests: 2 },
])("BrasilAPI uses a second CEP before declaring outage ($primary/$fallback)", async ({ primary, fallback, expected, requests }) => {
    const fetchBefore = global.fetch;
    global.fetch = jest.fn(async (url, init) => {
        if (String(url).endsWith("/api/cep/v1/01001000")) return new Response("{}", { status: primary });
        if (String(url).endsWith("/api/cep/v1/01310100")) return new Response("{}", { status: fallback });
        return fetchBefore(url, init);
    }) as typeof fetch;
    await runIntegrationChecks();
    expect(observed("brasilapi")).toMatchObject({ state: expected, status: requests === 1 ? primary : fallback });
    expect(observed("nominatim")).toMatchObject({ state: "connected", status: 200 });
    expect(observed("google")).toMatchObject({ state: "unverified", status: null });
    expect((global.fetch as jest.Mock).mock.calls.filter(([url]) => String(url).includes("brasilapi.com.br/api/cep/"))).toHaveLength(requests);
    if (requests === 2) expect(observed("brasilapi").detail).toContain("CEP 01310-100");
});

test("BrasilAPI fallback also runs when the primary lookup times out", async () => {
    const fetchBefore = global.fetch;
    global.fetch = jest.fn(async (url, init) => {
        if (String(url).endsWith("/api/cep/v1/01001000")) throw new Error("timeout");
        if (String(url).endsWith("/api/cep/v1/01310100")) return new Response("{}", { status: 200 });
        return fetchBefore(url, init);
    }) as typeof fetch;
    await runIntegrationChecks();
    expect(observed("brasilapi")).toMatchObject({ state: "connected", status: 200 });
});

test.each([
    { primary: "valid", fallback: "valid", expected: "connected", requests: 1 },
    { primary: "error", fallback: "valid", expected: "connected", requests: 2 },
    { primary: "error", fallback: "error", expected: "failed", requests: 2 },
    { primary: "http", fallback: "http", expected: "failed", requests: 2 },
    { primary: "timeout", fallback: "valid", expected: "connected", requests: 2 },
    { primary: "invalid", fallback: "invalid", expected: "failed", requests: 2 },
])("ViaCEP validates real addresses and tries a second CEP ($primary/$fallback)", async ({primary,fallback,expected,requests}) => {
    const fetchBefore = global.fetch;
    global.fetch = jest.fn(async (url, init) => {
        if (!String(url).includes("viacep.com.br/ws/")) return fetchBefore(url, init);
        const first = String(url).includes("01001000");
        const kind = first ? primary : fallback;
        if (kind === "timeout") throw new Error("timeout");
        if (kind === "http") return new Response("Unavailable", { status: 503 });
        const body = kind === "error" ? { erro: "true" } : kind === "invalid" ? {} : {
            cep: first ? "01001-000" : "01310-100", localidade: "São Paulo", uf: "SP",
            logradouro: first ? "Praça da Sé" : "Avenida Paulista", bairro: "Centro",
        };
        return new Response(JSON.stringify(body), { status: 200 });
    }) as typeof fetch;
    await runIntegrationChecks();
    expect(observed("viacep")).toMatchObject({ state: expected });
    expect((global.fetch as jest.Mock).mock.calls.filter(([url]) => String(url).includes("viacep.com.br/ws/"))).toHaveLength(requests);
});

test.each([1.99, 2])("daily spend only alarms on confirmed iMenu key usage ($%s)", async ownSpend => {
    process.env.OPENAI_ADMIN_KEY = "admin-test";
    const fallbackFetch = global.fetch;
    const day = Math.floor(Date.now() / 86400000) * 86400 - 86400;
    global.fetch = jest.fn(async (input: string | URL, init?: RequestInit) => {
        const url = new URL(String(input));
        if (url.pathname.endsWith("/projects")) return Response.json({ data: [{ id: "project" }], has_more: false });
        if (url.pathname.endsWith("/api_keys")) return Response.json({ data: [
            { id: "ours", name: "imenu-assistant" }, { id: "other", name: "Other service" },
        ], has_more: false });
        if (url.pathname.endsWith("/costs")) {
            expect(url.searchParams.getAll("group_by")).toContain("api_key_id");
            return Response.json({ has_more: false, data: [{ start_time: day, results: [
                { api_key_id: "ours", amount: { value: ownSpend, currency: "usd" } },
                { api_key_id: "other", line_item: "gpt-4.1, input", amount: { value: 10, currency: "usd" } },
                { api_key_id: null, line_item: "gpt-4.1, input", amount: { value: 100, currency: "usd" } },
            ] }] });
        }
        return fallbackFetch(input, init);
    }) as typeof fetch;
    await runIntegrationChecks();
    const alarms = (recordDevAlert as jest.Mock).mock.calls.map(([alert]) => alert)
        .filter(alert => alert.incidentKey?.startsWith("openai:daily-cost:"));
    expect(recordDevAlert).not.toHaveBeenCalledWith(expect.objectContaining({ incidentKey: expect.stringContaining("gemini:possible-fallback-cost:") }));
    if (ownSpend < 2) expect(alarms).toHaveLength(0);
    else expect(alarms).toEqual([expect.objectContaining({
        maxAlarmOccurrences: 3, message: expect.stringContaining("US$ 2.00"),
    })]);
});
