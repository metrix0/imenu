import { get, request } from "node:https";
import puppeteer from "puppeteer";
import { startPublicMenuBrowserNetwork } from "./publicMenuBrowserNetwork";
import { EventEmitter } from "node:events";
import { Readable } from "node:stream";
import { downloadPublicMenuPhoto, readPublicMenuLink, MenuLinkError } from "./readPublicMenuLink";

jest.mock("puppeteer", () => ({ __esModule: true, default: { launch: jest.fn() } }));
jest.mock("node:https", () => ({ get: jest.fn(), request: jest.fn() }));
jest.mock("./publicMenuBrowserNetwork", () => ({
    isPublicMenuHostname: jest.fn((host: string) => host !== "127.0.0.1"),
    resolvePublicMenuIpv4: jest.fn(async () => "93.184.216.34"),
    startPublicMenuBrowserNetwork: jest.fn(),
}));

function mockDownload(data: Buffer, contentType: string) {
    (get as jest.Mock).mockImplementation((_url, _options, onResponse) => {
        const response = Object.assign(Readable.from([data]), {
            statusCode: 200,
            headers: { "content-type": contentType },
        });
        onResponse(response);
        return new EventEmitter();
    });
}

it.each(["application/octet-stream", "binary/octet-stream", ""])(
    "accepts raster photos with a generic content type (%s)", async contentType => {
        const jpeg = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff]), Buffer.alloc(20)]);
        mockDownload(jpeg, contentType);

        await expect(downloadPublicMenuPhoto("https://example.test/photo", AbortSignal.timeout(1000)))
            .resolves.toEqual(jpeg);
    }
);

it.each(["application/octet-stream", "text/html"])(
    "rejects HTML from a photo URL (%s)", async contentType => {
        mockDownload(Buffer.from("<html>Photo unavailable</html>"), contentType);

        await expect(downloadPublicMenuPhoto("https://example.test/photo", AbortSignal.timeout(1000)))
            .rejects.toBeInstanceOf(MenuLinkError);
    }
);

it("continues accepting explicit raster content types", async () => {
    const bytes = Buffer.from("raster image contents");
    mockDownload(bytes, "image/webp");

    await expect(downloadPublicMenuPhoto("https://example.test/photo.webp", AbortSignal.timeout(1000)))
        .resolves.toEqual(bytes);
});

type MockLinkResponse = { status: number; location?: string; body?: string; contentType?: string };

function mockLinkResponses(responses: MockLinkResponse[]) {
    const pending = [...responses];
    (get as jest.Mock).mockImplementation((_url, _options, onResponse) => {
        const next = pending.shift();
        if (!next) throw new Error("Unexpected link request");
        const response = Object.assign(Readable.from([Buffer.from(next.body ?? "")]), {
            statusCode: next.status,
            headers: {
                "content-type": next.contentType ?? "text/plain",
                ...(next.location ? { location: next.location } : {}),
            },
        });
        onResponse(response);
        return new EventEmitter();
    });
}

function mockShortLinkBrowser(destination: string) {
    const page = {
        setUserAgent: jest.fn(),
        setExtraHTTPHeaders: jest.fn(),
        setViewport: jest.fn(),
        createCDPSession: jest.fn(async () => ({ send: jest.fn() })),
        setBypassServiceWorker: jest.fn(async () => undefined),
        setRequestInterception: jest.fn(async () => undefined),
        on: jest.fn(),
        goto: jest.fn(async () => undefined),
        url: jest.fn(() => destination),
        waitForFunction: jest.fn(async () => undefined),
    };
    const close = jest.fn(async () => undefined);
    (puppeteer.launch as jest.Mock).mockResolvedValue({
        newPage: jest.fn(async () => page),
        userAgent: jest.fn(async () => "Mozilla/5.0 HeadlessChrome/140.0.0.0"),
        close,
    });
    (startPublicMenuBrowserNetwork as jest.Mock).mockResolvedValue({
        url: "socks5://127.0.0.1:5555",
        close: jest.fn(async () => undefined),
    });
    return { page, close };
}

describe("shortened menu URLs", () => {
    const shortUrl = "https://encurta.anota.ai/Ldgg-XB9Kfhj";
    const destination = "https://pedido.anota.ai/loja/example";
    const menu = "Açaí 300ml R$ 14,00\\nMilkshake Morango R$ 18,00\\n".repeat(3);

    beforeEach(() => jest.clearAllMocks());


    const readerMenu = [
        "Title: Tá na Mão Shakes e Açaí",
        "Final URL: https://pedido.anota.ai/loja/35515868-alexandre-gadiolli",
        "Markdown Content:",
        "## Shakes e Açaí 300ml",
        "### Shake Morango Supremo",
        "Shake de morango.",
        "R$15,00",
        "## Açaí Trufados",
        "### Açaí trufado Chocolate Intenso 300g",
        "Açaí com chocolate.",
        "R$20,00",
    ].join("\n");

    it("reads real product-like markdown from a blocked Anota shortlink", async () => {
        mockLinkResponses([{ status: 403 }, { status: 200, body: readerMenu }]);
        const { page } = mockShortLinkBrowser(shortUrl);
        const extracted = jest.fn();
        await expect(readPublicMenuLink(shortUrl, extracted)).resolves.toEqual(expect.objectContaining({
            text: expect.stringContaining("Shake Morango Supremo"),
        }));
        expect(extracted).toHaveBeenCalledWith(expect.stringContaining("Açaí trufado Chocolate Intenso"));
        expect((get as jest.Mock).mock.calls.map(([url]) => String(url))).toEqual([
            shortUrl, "https://r.jina.ai/" + shortUrl,
        ]);
        expect(puppeteer.launch).toHaveBeenCalledTimes(1);
        expect(page.setUserAgent).toHaveBeenCalledWith("Mozilla/5.0 Chrome/140.0.0.0");
    });

    it("uses the reader if Anota's HTML loads but the browser gets Cloudflare 403", async () => {
        mockLinkResponses([
            { status: 200, body: "<html>App</html>", contentType: "text/html" },
            { status: 200, body: readerMenu },
        ]);
        const { page, close } = mockShortLinkBrowser(destination);
        page.goto.mockResolvedValue({ status: () => 403 } as never);
        await expect(readPublicMenuLink(destination)).resolves.toEqual(expect.objectContaining({
            text: expect.stringContaining("Shake Morango Supremo"),
        }));
        expect(close).toHaveBeenCalledTimes(1);
        expect((get as jest.Mock).mock.calls.map(([url]) => String(url))).toEqual([
            destination, "https://r.jina.ai/" + destination,
        ]);
    });

    it("reads products with no advertised prices from an Anota menu", async () => {
        const menuWithoutPrices = readerMenu.replace(/^R\$.*$/gm, "");
        mockLinkResponses([{ status: 403 }, { status: 200, body: menuWithoutPrices }]);
        mockShortLinkBrowser(shortUrl);

        await expect(readPublicMenuLink(shortUrl)).resolves.toMatchObject({
            text: expect.stringContaining("Shake Morango Supremo"),
            readerFallback: true,
        });
    });

    it("rejects empty reader output rather than returning a successful empty scan", async () => {
        mockLinkResponses([{ status: 403 }, { status: 200, body: "Markdown Content:\nLoja fechada\nPedido mín. R$10,00" }]);
        mockShortLinkBrowser(shortUrl);
        await expect(readPublicMenuLink(shortUrl)).rejects.toMatchObject({ code: "link_anota_no_products", status: 422 });
    });

    it("tries the browser first and falls back to the reader for a blocked public menu", async () => {
        mockLinkResponses([{ status: 403 }, { status: 200, body: readerMenu }]);
        const { page, close } = mockShortLinkBrowser("https://example.test/menu");
        page.goto.mockResolvedValue({ status: () => 403 } as never);
        await expect(readPublicMenuLink("https://example.test/menu?private=value")).resolves.toMatchObject({ readerFallback: true });
        expect((get as jest.Mock).mock.calls.map(([url]) => String(url))).toEqual([
            "https://example.test/menu?private=value", "https://r.jina.ai/https://example.test/menu",
        ]);
        expect(close).toHaveBeenCalledTimes(1);
    });

    it("discovers and replays vetted menu choices through authenticated Reader requests", async () => {
        const originalKey = process.env.JINA_API_KEY;
        process.env.JINA_API_KEY = "test-reader-key";
        try {
            mockLinkResponses([{ status: 403 }]);
            const { page } = mockShortLinkBrowser(destination);
            page.goto.mockResolvedValue({ status: () => 403 } as never);
            const choices = [{ id: 1, label: "Petru's Emporium Sopa & Caldos", kind: "choice" }];
            const nextChoices = [{ id: 1, label: "Ver mais produtos", kind: "more" }];
            const responses = [
                { text: "Escolha de onde pedir. Você pode pedir onde preferir. Petru's Emporium Sopa & Caldos e Petru's Buffet", candidates: choices },
                { text: menu, candidates: nextChoices },
                { text: menu + "Mais produtos R$ 20,00", candidates: [] },
            ];
            const payloads: { url: string; waitForSelector: string[]; injectPageScript: string[] }[] = [];
            (request as jest.Mock).mockImplementation((url, options, onResponse) => {
                expect(String(url)).toBe("https://r.jina.ai/");
                expect(options.headers.Authorization).toBe("Bearer test-reader-key");
                return Object.assign(new EventEmitter(), {
                    end: (body: string) => {
                        const payload = JSON.parse(body);
                        const result = responses[payloads.length];
                        const marker = payload.waitForSelector[0].slice(1);
                        const text = result.text + `\n${marker}:${JSON.stringify({ applied: payloads.length, candidates: result.candidates })}`;
                        payloads.push(payload);
                        onResponse(Object.assign(Readable.from([Buffer.from(JSON.stringify({ data: { text, finalUrl: destination } }))]), {
                            statusCode: 200,
                            headers: { "content-type": "application/json" },
                        }));
                    },
                });
            });

            const extracted = jest.fn();
            const initial = await readPublicMenuLink(destination + "?private=value", extracted, true);
            expect(initial).toMatchObject({ readerFallback: true, candidates: choices });
            expect(extracted).toHaveBeenCalledWith(expect.stringContaining("Escolha de onde pedir"));
            expect(initial.text).not.toContain("imenu-reader-");
            expect(await initial.click!(99)).toBeNull();
            const first = await initial.click!(1);
            expect(first?.text).toContain("Milkshake Morango");
            expect(first?.candidates).toEqual(nextChoices);
            const second = await first?.click!(1);
            expect(second?.text).toContain("Mais produtos");
            expect(second?.click).toBeUndefined();
            expect(payloads.map(payload => payload.url)).toEqual([destination, destination, destination]);
            expect(payloads[2].injectPageScript[0]).toContain(JSON.stringify([...choices, ...nextChoices]));
        } finally {
            if (originalKey === undefined) delete process.env.JINA_API_KEY;
            else process.env.JINA_API_KEY = originalKey;
        }
    });

    it("retains anonymous Reader extraction if the authenticated interaction is unavailable", async () => {
        const originalKey = process.env.JINA_API_KEY;
        process.env.JINA_API_KEY = "test-reader-key";
        try {
            mockLinkResponses([{ status: 403 }, { status: 200, body: readerMenu }]);
            const { page } = mockShortLinkBrowser(destination);
            page.goto.mockResolvedValue({ status: () => 403 } as never);
            (request as jest.Mock).mockImplementation((_url, _options, onResponse) => Object.assign(new EventEmitter(), {
                end: () => onResponse(Object.assign(Readable.from([Buffer.from("{}")]), {
                    statusCode: 401,
                    headers: { "content-type": "application/json" },
                })),
            }));
            const result = await readPublicMenuLink(destination, undefined, true);
            expect(result.text).toContain("Shake Morango Supremo");
            expect(result.click).toBeUndefined();
            expect((get as jest.Mock).mock.calls.map(([url]) => String(url))).toEqual([destination, "https://r.jina.ai/" + destination]);
        } finally {
            if (originalKey === undefined) delete process.env.JINA_API_KEY;
            else process.env.JINA_API_KEY = originalKey;
        }
    });
    it("follows normal HTTP redirects without starting a browser", async () => {
        mockLinkResponses([{ status: 302, location: destination }, { status: 200, body: menu }]);
        await expect(readPublicMenuLink(shortUrl)).resolves.toEqual(expect.objectContaining({
            text: expect.stringContaining("Açaí 300ml"),
        }));
        expect((get as jest.Mock).mock.calls.map(([url]) => String(url))).toEqual([shortUrl, destination]);
        expect(puppeteer.launch).not.toHaveBeenCalled();
    });

    it("uses an isolated browser to resolve a blocked shortlink before extracting the menu", async () => {
        mockLinkResponses([{ status: 403 }, { status: 200, body: menu }]);
        const { close } = mockShortLinkBrowser(destination);
        await expect(readPublicMenuLink("https://bit.ly/generic-menu")).resolves.toEqual(expect.objectContaining({
            text: expect.stringContaining("Milkshake Morango"),
        }));
        expect((get as jest.Mock).mock.calls.map(([url]) => String(url))).toEqual(["https://bit.ly/generic-menu", destination]);
        expect(puppeteer.launch).toHaveBeenCalledTimes(1);
        expect(close).toHaveBeenCalledTimes(1);
    });

    it("rejects a blocked shortlink when the browser cannot leave the shortener", async () => {
        mockLinkResponses([{ status: 403 }]);
        mockShortLinkBrowser("https://bit.ly/generic-menu");
        await expect(readPublicMenuLink("https://bit.ly/generic-menu")).rejects.toMatchObject({ code: "link_shortener_failed", status: 422 });
    });

    it("rejects browser-resolved destinations pointing to private addresses", async () => {
        mockLinkResponses([{ status: 403 }]);
        mockShortLinkBrowser("http://127.0.0.1/private");
        await expect(readPublicMenuLink("https://bit.ly/generic-menu")).rejects.toBeInstanceOf(MenuLinkError);
        expect(get).toHaveBeenCalledTimes(1);
    });
});
