import { POST } from "./route";
import { authorize } from "@/lib/dev/authorize";
import { query } from "@/lib/database/sql";

jest.mock("@/lib/dev/authorize", () => ({ authorize: jest.fn() }));
jest.mock("@/lib/database/sql", () => ({ query: jest.fn() }));
jest.mock("@/lib/services/supportWhatsApp", () => ({}));
jest.mock("@/lib/services/supportBlast", () => ({}));
jest.mock("@/lib/services/wahaClient", () => ({}));

const id = "30000000-0000-4000-8000-000000000001";
const originalUrl = process.env.IMENU_SUPPORT_PUBLIC_URL;
const change = (mode: string) => POST(new Request("https://example.com/api/dev/support", {
    method: "POST", body: JSON.stringify({ action: "set_conversation_mode", id, mode, modeOnly: true }),
}));

beforeEach(() => {
    jest.resetAllMocks();
    process.env.IMENU_SUPPORT_PUBLIC_URL = "https://www.imenuapp.com.br";
    (authorize as jest.Mock).mockResolvedValue(null);
    (query as jest.Mock).mockResolvedValue({ rowCount: 1 });
});
afterAll(() => {
    if (originalUrl === undefined) delete process.env.IMENU_SUPPORT_PUBLIC_URL;
    else process.env.IMENU_SUPPORT_PUBLIC_URL = originalUrl;
});

test.each(["human", "ai"])("changes the customer modal to %s without refreshing connections", async mode => {
    const response = await change(mode);
    expect(await response.json()).toEqual({ ok: true, mode });
    expect(query).toHaveBeenCalledTimes(1);
    expect(query).toHaveBeenCalledWith(expect.stringContaining(`SET mode = '${mode}'`), [id]);
    if (mode === "human") expect((query as jest.Mock).mock.calls[0][0]).toContain("AND mode <> 'human'");
});

test("keeps production and authorization gates for profile actions", async () => {
    process.env.IMENU_SUPPORT_PUBLIC_URL = "https://preview.imenuapp.com.br";
    expect((await change("human")).status).toBe(403);
    (authorize as jest.Mock).mockResolvedValue(new Response(null, { status: 401 }));
    expect((await change("human")).status).toBe(401);
    expect(query).not.toHaveBeenCalled();
});
