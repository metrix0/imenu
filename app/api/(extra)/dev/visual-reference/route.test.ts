import { readFile } from "node:fs/promises";
import path from "node:path";
import { NextResponse } from "next/server";
import { authorize } from "@/lib/dev/authorize";
import { GET } from "./route";
import catalog from "@/lib/dev/visual-reference.json";

jest.mock("node:fs/promises", () => ({ readFile: jest.fn() }));
jest.mock("@/lib/dev/authorize", () => ({ authorize: jest.fn() }));

const sha = "1".repeat(40);
const manifest = { sha, capturedAt: "2026-09-01T00:00:00.000Z" };
const request = (query = "") => new Request(`http://localhost:3000/api/dev/visual-reference${query}`);
const previousLocalAppData = process.env.LOCALAPPDATA;

beforeEach(() => {
    jest.resetAllMocks();
    jest.mocked(authorize).mockResolvedValue(null);
    process.env.LOCALAPPDATA = "/qa";
});

afterEach(() => {
    if (previousLocalAppData === undefined) delete process.env.LOCALAPPDATA;
    else process.env.LOCALAPPDATA = previousLocalAppData;
});

test("the gallery requires the existing developer authorization", async () => {
    jest.mocked(authorize).mockResolvedValue(NextResponse.json({}, { status: 403 }));
    expect((await GET(request())).status).toBe(403);
    expect(readFile).not.toHaveBeenCalled();
});

test("reads exactly the published manifest and a catalog image for its revision", async () => {
    jest.mocked(readFile)
        .mockResolvedValueOnce(sha)
        .mockResolvedValueOnce(JSON.stringify(manifest))
        .mockResolvedValueOnce(Buffer.from("test image"));

    expect(await (await GET(request())).json()).toEqual({ manifest });
    expect(readFile).toHaveBeenNthCalledWith(1, path.join("/qa", "iMenu-QA", "visual-reference", catalog.format, "current"), "utf8");
    const response = await GET(request(`?sha=${sha}&image=configuracoes-desktop.png`));
    expect(response.headers.get("Cache-Control")).toBe("private, no-store");
    expect(await response.json()).toEqual({ image: Buffer.from("test image").toString("base64") });
});

test("ignores missing references and rejects filenames outside of the catalog", async () => {
    jest.mocked(readFile).mockRejectedValueOnce(Object.assign(new Error("missing"), { code: "ENOENT" }));
    expect(await (await GET(request())).json()).toEqual({ manifest: null });
    expect((await GET(request(`?sha=${sha}&image=..%2Fsecret.txt`))).status).toBe(400);
    for (const removedPage of ["cardapio", "loja", "painel"]) {
        expect((await GET(request(`?sha=${sha}&image=${removedPage}-desktop.png`))).status).toBe(400);
    }
    expect(readFile).toHaveBeenCalledTimes(1);
});
