import { qrTableAuthenticatedFetch } from "./clientApi";
import { supabase } from "@/lib/database/supabaseClient";

jest.mock("@/lib/database/supabaseClient", () => ({
    supabase: { auth: { getSession: jest.fn(), refreshSession: jest.fn() } },
}));

const fetchMock = jest.fn();
const getSession = supabase.auth.getSession as jest.Mock;
const refreshSession = supabase.auth.refreshSession as jest.Mock;
const originalFetch = global.fetch;

beforeEach(() => {
    jest.resetAllMocks();
    global.fetch = fetchMock;
    getSession.mockResolvedValue({ data: { session: { access_token: "old-token" } } });
    refreshSession.mockResolvedValue({ data: { session: { access_token: "fresh-token" } }, error: null });
});

afterEach(() => { global.fetch = originalFetch; });

test("an authenticated read retries once with a refreshed token after a 401", async () => {
    fetchMock.mockResolvedValueOnce(new Response(null, { status: 401 }))
        .mockResolvedValueOnce(new Response(null, { status: 200 }));
    expect((await qrTableAuthenticatedFetch("/api/settings")).status).toBe(200);
    expect(refreshSession).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls.map(([, init]) => init.headers.Authorization)).toEqual(["Bearer old-token", "Bearer fresh-token"]);
});

test("overlapping unauthorized reads share the token refresh", async () => {
    let complete!: (value: unknown) => void;
    refreshSession.mockReturnValue(new Promise(resolve => { complete = resolve; }));
    fetchMock.mockImplementation((_input, init) => Promise.resolve(new Response(null, {
        status: init.headers.Authorization === "Bearer old-token" ? 401 : 200,
    })));
    const reads = Promise.all([qrTableAuthenticatedFetch("/one"), qrTableAuthenticatedFetch("/two")]);
    await new Promise<void>(resolve => setTimeout(resolve, 0));
    expect(refreshSession).toHaveBeenCalledTimes(1);
    complete({ data: { session: { access_token: "fresh-token" } }, error: null });
    expect((await reads).map(response => response.status)).toEqual([200, 200]);
});

test.each(["PATCH", "POST", "DELETE"])("does not repeat a %s request", async method => {
    fetchMock.mockResolvedValue(new Response(null, { status: 401 }));
    expect((await qrTableAuthenticatedFetch("/api/settings", { method })).status).toBe(401);
    expect(refreshSession).not.toHaveBeenCalled();
    expect(fetchMock).toHaveBeenCalledTimes(1);
});

test("still returns unauthorized when the session cannot be refreshed", async () => {
    fetchMock.mockResolvedValue(new Response(null, { status: 401 }));
    refreshSession.mockResolvedValue({ data: { session: null }, error: new Error("expired") });
    expect((await qrTableAuthenticatedFetch("/api/settings")).status).toBe(401);
    expect(fetchMock).toHaveBeenCalledTimes(1);
});
