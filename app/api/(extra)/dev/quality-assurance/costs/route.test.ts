import { GET } from "./route";

jest.mock("@/lib/dev/authorize", () => ({ authorize: jest.fn().mockResolvedValue(null) }));
jest.mock("@/lib/ia-vendas/creditPricing", () => ({ getUsdBrlRate: jest.fn().mockResolvedValue(5) }));

test("attributes identical models to distinct features and excludes unrelated and unattributed costs", async () => {
    const originalFetch = global.fetch, originalKey = process.env.OPENAI_ADMIN_KEY, originalShared = process.env.OPENAI_API_KEY;
    process.env.OPENAI_ADMIN_KEY = "test-admin";
    process.env.OPENAI_API_KEY = "sk-project-test-shared-abcd";
    const yesterday = Math.floor(Date.now() / 86400000) * 86400 - 86400;
    const endDate = new Date(yesterday * 1000).toISOString().slice(0, 10);
    const startDate = new Date((yesterday - 6 * 86400) * 1000).toISOString().slice(0, 10);
    global.fetch = jest.fn(async (input: string | URL) => {
        const url = new URL(String(input));
        if (url.pathname.endsWith("/projects")) return Response.json({ data: [{ id: "proj" }], has_more: false });
        if (url.pathname.endsWith("/api_keys")) return Response.json({ data: [{ id: "key-a", name: "imenu-assistant" }, { id: "key-s", name: "imenu-support" }, { id: "key-shared", name: "Default", redacted_value: "sk-...abcd" }, { id: "old", name: "Other" }], has_more: false });
        expect(url.searchParams.getAll("group_by")).toEqual(["line_item", "api_key_id"]);
        return Response.json({ has_more: false, data: [{ start_time: yesterday, results: [
            { line_item: "gpt-6-luna, input", api_key_id: "key-a", amount: { value: 1, currency: "usd" } },
            { line_item: "gpt-6-luna, output", api_key_id: "key-a", amount: { value: 2, currency: "usd" } },
            { line_item: "gpt-6-luna, input", api_key_id: "key-s", amount: { value: 4, currency: "usd" } },
            { line_item: "gpt-6-luna, input", api_key_id: "old", amount: { value: 5, currency: "usd" } },
            { line_item: "gpt-4.1, input", api_key_id: "key-shared", amount: { value: 1, currency: "usd" } },
            { line_item: "gpt-4.1, input", api_key_id: null, amount: { value: 20, currency: "usd" } },
        ] }] });
    }) as typeof fetch;
    try {
        const payload = await (await GET(new Request(`https://localhost/api/dev/quality-assurance/costs?startDate=${startDate}&endDate=${endDate}`))).json();
        expect(payload.status).toBe("ok");
        expect(payload.totalUsd).toBe(8);
        expect(payload.period.days).toBe(7);
        expect(payload.averageDailyUsd).toBeCloseTo(8 / 7);
        expect(payload.breakdown).toEqual(expect.arrayContaining([
            expect.objectContaining({ label: "OpenAI · Assistente IA — Chat", usd: 3 }),
            expect.objectContaining({ label: "OpenAI · Suporte Chatbot IA — Chat e visão de imagens", usd: 4 }),
            expect.objectContaining({ label: "OpenAI · Chave compartilhada iMenu", usd: 1 }),
        ]));
        expect(payload.features.map((f: { id: string; dailyUsd: number[] }) => [f.id, f.dailyUsd.at(-1)])).toEqual(expect.arrayContaining([
            ["Assistente IA — Chat", 3], ["Suporte Chatbot IA — Chat e visão de imagens", 4], ["Chave compartilhada iMenu", 1],
        ]));
        expect(payload.daily.at(-1).usd).toBe(8);
        expect(payload.breakdown).toHaveLength(3);
        expect(payload.features).toHaveLength(3);
        expect(payload.models).toEqual(expect.arrayContaining([expect.objectContaining({ id: "gpt-6-luna", dailyUsd: expect.arrayContaining([7]) })]));
        const shorter = await (await GET(new Request(`https://localhost/api/dev/quality-assurance/costs?startDate=${endDate}&endDate=${endDate}`))).json();
        expect(shorter.period.days).toBe(1);
        expect(shorter.totalUsd).toBe(8);
        expect(shorter.averageDailyUsd).toBe(8);
        expect(shorter.daily).toHaveLength(1);
    } finally {
        global.fetch = originalFetch;
        if (originalKey === undefined) delete process.env.OPENAI_ADMIN_KEY;
        else process.env.OPENAI_ADMIN_KEY = originalKey;
        if (originalShared === undefined) delete process.env.OPENAI_API_KEY;
        else process.env.OPENAI_API_KEY = originalShared;
    }
});
