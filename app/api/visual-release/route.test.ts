import { readReleaseSha } from "@/lib/dev/visual-release";
import { GET } from "./route";

jest.mock("@/lib/dev/visual-release", () => ({ readReleaseSha: jest.fn() }));

const request = (signal?: AbortSignal) => new Request("https://www.imenuapp.com.br/api/visual-release", { signal });
const sha = "1".repeat(40);

test("reports the served release immediately and closes the stream on disconnect", async () => {
    jest.mocked(readReleaseSha).mockResolvedValue(sha);
    const controller = new AbortController();
    const response = await GET(request(controller.signal));
    expect(response.headers.get("Content-Type")).toBe("text/event-stream");
    expect(response.headers.get("Cache-Control")).toBe("no-store");
    const reader = response.body!.getReader();
    expect(new TextDecoder().decode((await reader.read()).value)).toBe(`data: ${sha}\n\n`);
    controller.abort();
    expect((await reader.read()).done).toBe(true);
});

test("limits concurrent streams and frees capacity when clients disconnect", async () => {
    jest.mocked(readReleaseSha).mockResolvedValue(sha);
    const clients = await Promise.all(Array.from({ length: 8 }, () => GET(request())));
    expect(clients.map(client => client.status)).toEqual(Array(8).fill(200));
    expect((await GET(request())).status).toBe(503);
    await clients[0].body!.cancel();
    const replacement = await GET(request());
    expect(replacement.status).toBe(200);
    await Promise.all([...clients.slice(1), replacement].map(client => client.body!.cancel()));
});

test("does not emit a release event for an unversioned build", async () => {
    jest.mocked(readReleaseSha).mockResolvedValue(null);
    expect((await GET(request())).status).toBe(404);
});
