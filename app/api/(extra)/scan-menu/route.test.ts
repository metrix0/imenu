import { GET, PATCH, POST } from "./route";
import sharp from "sharp";
import { query, withTransaction } from "@/lib/database/sql";
import { menuLinkErrors, reusableMenuLinkErrors } from "@/lib/menu/menuLinkErrors";
import { requireRestaurantOwner, RestaurantOwnerAuthError } from "@/lib/auth/restaurantOwner";
import { MenuLinkError, readPublicMenuLink } from "@/lib/menu/readPublicMenuLink";
import { recordGeminiMenuFallback } from "@/lib/dev/health";
import { importMenuPhotos, importScannedProductPhoto, importScannedMenuPhotos } from "@/lib/menu/importMenuPhotos";
import { menuPhotoPdfParts } from "@/lib/menu/menuPhotoPdf";

const mockOpenAiCreate = jest.fn();
jest.mock("openai", () => ({
    __esModule: true,
    default: class MockOpenAI {
        responses = { create: (...args: unknown[]) => mockOpenAiCreate(...args) };
    },
}));
jest.mock("@/lib/menu/readPublicMenuLink", () => ({
    readPublicMenuLink: jest.fn(),
    MenuLinkError: jest.requireActual("@/lib/menu/menuLinkErrors").MenuLinkError,
}));

jest.mock("@/lib/menu/importMenuPhotos", () => ({
    importMenuPhotos: jest.fn(),
    importScannedProductPhoto: jest.fn(),
    importScannedMenuPhotos: jest.fn(),
}));
jest.mock("@/lib/database/sql", () => ({ query: jest.fn(), withTransaction: jest.fn() }));
jest.mock("@/lib/dev/health", () => ({ recordGeminiMenuFallback: jest.fn().mockResolvedValue(undefined) }));
jest.mock("@/lib/auth/restaurantOwner", () => {
    class RestaurantOwnerAuthError extends Error {
        constructor(message: string, public status: number) { super(message); }
    }
    return { requireRestaurantOwner: jest.fn(), RestaurantOwnerAuthError };
});

const restaurantId = "restaurant-1";
const url = `https://example.test/api/scan-menu?restaurantId=${restaurantId}`;
const request = () => new Request(url, { headers: { Authorization: "Bearer test" } });
const submitLink = (menuUrl = "https://example.test/menu") => new Request(url, {
    method: "POST", headers: { Authorization: "Bearer test", "Content-Type": "application/json" },
    body: JSON.stringify({ restaurantId, menuUrl, urls: [] }),
});
const diagnostics = () => (query as jest.Mock).mock.calls.filter(([sql]) => sql.includes("INSERT INTO public.menu_scan_events"));
const post = () => new Request(url, {
    method: "POST", headers: { Authorization: "Bearer test", "Content-Type": "application/json" },
    body: JSON.stringify({ restaurantId, urls: ["https://example.test/menu.png"] }),
});

const setExistingItems = (itemCount: number) => {
    (query as jest.Mock).mockImplementation(async (sql: string) => {
        if (sql.includes("existing_items")) return { rows: [{ present: itemCount >= 2 }] };
        return { rows: [] };
    });
};

const configuredMenuModel = process.env.OPENAI_MENU_SCAN_MODEL;
const configuredProvider = process.env.MENU_SCAN_PROVIDER;

beforeEach(() => {
    jest.resetAllMocks();
    (requireRestaurantOwner as jest.Mock).mockResolvedValue({});
    process.env.OPENAI_API_KEY = "test-only-key";
    process.env.MENU_SCAN_PROVIDER = "gemini";
    delete process.env.OPENAI_MENU_SCAN_MODEL;
});

afterEach(() => {
    delete process.env.OPENAI_API_KEY;
    if (configuredProvider === undefined) delete process.env.MENU_SCAN_PROVIDER;
    else process.env.MENU_SCAN_PROVIDER = configuredProvider;
    delete process.env.GEMINI_API_KEY;
    delete process.env.GEMINI_API_KEY_2;
    delete process.env.GEMINI_API_KEY_3;
    if (configuredMenuModel === undefined) delete process.env.OPENAI_MENU_SCAN_MODEL;
    else process.env.OPENAI_MENU_SCAN_MODEL = configuredMenuModel;
    jest.restoreAllMocks();
});

it.each(["menu.zip", "menu.docx", "menu.xlsx", "menu.svg", "menu"])(
    "rejects unsupported scan files before reaching OpenAI: %s", async filename => {
        setExistingItems(0);
        delete process.env.MENU_SCAN_PROVIDER;
        const response = await POST(new Request(url, {
            method: "POST", headers: { Authorization: "Bearer test", "Content-Type": "application/json" },
            body: JSON.stringify({ restaurantId, urls: ["https://example.test/menu.png", `https://example.test/${filename}`] }),
        }));
        expect(response.status).toBe(400);
        expect(await response.json()).toMatchObject({ errorCode: "invalid_files" });
        expect(mockOpenAiCreate).not.toHaveBeenCalled();
        expect(recordGeminiMenuFallback).not.toHaveBeenCalled();
        expect(diagnostics().at(-1)?.[1].slice(3, 8)).toEqual([null, null, null, null, "invalid_files"]);
    },
);

it("rejects an uploaded ZIP even if its filename ends in PDF", async () => {
    setExistingItems(0);
    const standardQuery = (query as jest.Mock).getMockImplementation()!;
    (query as jest.Mock).mockImplementation((sql, params) => sql.includes("FROM unnest")
        ? Promise.resolve({ rows: [{ size: "100", etag: null, mime: "application/zip" }] })
        : standardQuery(sql, params));
    (requireRestaurantOwner as jest.Mock).mockResolvedValue({ user: { id: "test-owner" } });
    jest.replaceProperty(process, "env", { ...process.env, NEXT_PUBLIC_SUPABASE_URL: "https://storage.example.test" });
    const source = "https://storage.example.test/storage/v1/object/public/full-menu-images-ai/10000000-1000-1000-1000-100000000000-menu.pdf";
    const response = await POST(new Request(url, {
        method: "POST", body: JSON.stringify({ restaurantId, urls: [source] }),
    }));
    expect(response.status).toBe(400);
    expect(mockOpenAiCreate).not.toHaveBeenCalled();
    expect(recordGeminiMenuFallback).not.toHaveBeenCalled();
    expect(diagnostics().at(-1)?.[1].slice(3, 8)).toEqual([null, null, null, null, "invalid_files"]);
});

it("rejects a ZIP content type before Gemini upload or OpenAI fallback", async () => {
    setExistingItems(0);
    process.env.GEMINI_API_KEY = "test-gemini-key";
    const fetchSource = jest.spyOn(global, "fetch").mockResolvedValueOnce(new Response("zip", { headers: { "content-type": "application/zip" } }));
    const response = await POST(post());
    expect(response.status).toBe(400);
    expect(fetchSource).toHaveBeenCalledTimes(1);
    expect(mockOpenAiCreate).not.toHaveBeenCalled();
    expect(recordGeminiMenuFallback).not.toHaveBeenCalled();
    expect(diagnostics().at(-1)?.[1].slice(3, 8)).toEqual([null, null, null, null, "invalid_files"]);
});

it.each([0, 1, 2, 10])("allows free scans with %i existing products", async itemCount => {
    setExistingItems(itemCount);
    expect(await (await GET(request())).json()).toEqual({ hasItems: itemCount >= 2, allowed: true });
    expect((query as jest.Mock).mock.calls.every(([sql]) => !sql.includes("restaurant_addons"))).toBe(true);
});

it("does not send existing-menu context with a single product", async () => {
    setExistingItems(1);
    const response = await POST(new Request(url, {
        method: "POST", headers: { Authorization: "Bearer test", "Content-Type": "application/json" },
        body: JSON.stringify({ restaurantId, urls: [] }),
    }));
    expect(response.status).toBe(400);
    expect((query as jest.Mock).mock.calls.some(([sql]) => sql.includes("SELECT i.name"))).toBe(false);
});

it("includes existing-menu context for free scans with 2 or more products", async () => {
    setExistingItems(2);
    expect(await (await GET(request())).json()).toEqual({ hasItems: true, allowed: true });
    const response = await POST(new Request(url, {
        method: "POST", headers: { Authorization: "Bearer test", "Content-Type": "application/json" },
        body: JSON.stringify({ restaurantId, urls: [] }),
    }));
    expect(response.status).toBe(400);
    expect((query as jest.Mock).mock.calls.some(([sql]) => sql.includes("SELECT i.name"))).toBe(true);
    expect((query as jest.Mock).mock.calls.every(([sql]) => !sql.includes("restaurant_addons"))).toBe(true);
});

it("does not disclose access for another restaurant owner", async () => {
    (requireRestaurantOwner as jest.Mock).mockRejectedValue(
        new RestaurantOwnerAuthError("Acesso negado.", 403)
    );
    expect((await GET(request())).status).toBe(403);
    expect((await POST(post())).status).toBe(403);
    expect(query).not.toHaveBeenCalled();
});

it("retries a hydrated public menu with OpenAI when Gemini returns HTTP 503", async () => {
    setExistingItems(0);
    process.env.GEMINI_API_KEY = "test-gemini-key";
    (readPublicMenuLink as jest.Mock).mockResolvedValue({ text: "Churros tradicionais: Nutella (Original) R$ 19,00", images: [] });

    const previousFetch = global.fetch;
    const geminiFetch = jest.fn().mockResolvedValue({
        ok: false, status: 503, text: async () => "Service unavailable",
    });
    global.fetch = geminiFetch as unknown as typeof fetch;
    mockOpenAiCreate.mockResolvedValue({
        output_text: JSON.stringify({
            items: [{
                name: "Nutella (Original)", description: null, price_cents: 1900,
                image_path: null, category_name: "Churros tradicionais",
                is_pizza_flavor: false, pizza_sizes: [], pizza_crusts: [],
            }],
            categories: [{ name: "Churros tradicionais" }],
        }),
    });
    try {
        const response = await POST(new Request(url, {
            method: "POST",
            headers: { Authorization: "Bearer test", "Content-Type": "application/json" },
            body: JSON.stringify({ restaurantId, menuUrl: "https://example.test/menu", urls: [] }),
        }));
        const payload = await response.json();
        expect(response.status).toBe(200);
        expect(payload.items).toHaveLength(1);
        expect(payload.items[0].price_cents).toBe(1900);
        expect(readPublicMenuLink).toHaveBeenCalledTimes(1);
        expect(diagnostics()).toHaveLength(1);
        expect(diagnostics()[0][1].slice(0,7)).toEqual([restaurantId, "link", "success", null, "Gemini HTTP 503", 1, null]);
        expect(diagnostics()[0][1][12]).toEqual({ input: "https://example.test/menu", url: "https://example.test/menu" });
        expect(diagnostics()[0][1][17]).toEqual({
            link_read: expect.any(Number),
            gemini_generation: expect.any(Number),
            openai_fallback: expect.any(Number),
        });
        expect(geminiFetch).toHaveBeenCalledTimes(1);
        expect(mockOpenAiCreate).toHaveBeenCalledTimes(1);
        expect(mockOpenAiCreate).toHaveBeenCalledWith(expect.objectContaining({
            model: "gpt-6-luna",
            reasoning: { effort: "none" },
            text: {
                format: {
                    type: "json_schema",
                    name: "menu_scan",
                    strict: true,
                    schema: expect.objectContaining({
                        required: ["items", "categories"],
                        additionalProperties: false,
                    }),
                },
            },
        }));
        expect(recordGeminiMenuFallback).toHaveBeenCalledWith("Gemini HTTP 503");
    } finally {
        global.fetch = previousFetch;
    }
});

it.each([
    { requested: true, eligible: true, name: "  Pizzaria da Casa  ", saved: "Pizzaria da Casa" },
    { requested: true, eligible: true, name: null, saved: null },
    { requested: false, eligible: true, name: "Pizzaria da Casa", saved: null },
    { requested: true, eligible: false, name: "Pizzaria da Casa", saved: null },
])("only fills a missing name for the initial onboarding scan: %j", async ({ requested, eligible, name, saved }) => {
    (query as jest.Mock).mockImplementation(async (sql: string) => {
        if (sql.includes("AS eligible")) return { rows: [{ eligible }] };
        if (sql.includes("existing_items")) return { rows: [{ present: false }] };
        return { rows: [] };
    });
    (readPublicMenuLink as jest.Mock).mockResolvedValue({ text: "Pizzaria da Casa - Pizza R$ 20", images: [] });
    mockOpenAiCreate.mockResolvedValue({ output_text: JSON.stringify({
        restaurant_name: name, items: [{ name: "Pizza", category_name: "Pizzas", price_cents: 2000 }], categories: [],
    }) });
    const response = await POST(new Request(url, {
        method: "POST", headers: { Authorization: "Bearer test", "Content-Type": "application/json" },
        body: JSON.stringify({ restaurantId, menuUrl: "https://example.test/menu", urls: [], extractRestaurantName: requested }),
    }));
    expect(response.status).toBe(200);
    const schema = mockOpenAiCreate.mock.calls[0][0].text.format.schema;
    expect(schema.required.includes("restaurant_name")).toBe(requested && eligible);
    const updates = (query as jest.Mock).mock.calls.filter(([sql]) => sql.includes("UPDATE public.restaurants SET name"));
    if (saved) {
        expect(updates).toEqual([[expect.stringContaining("AND NULLIF(BTRIM(name), '') IS NULL"), [restaurantId, saved]]]);
        expect(updates[0][0]).toContain("creation_step = 1");
    } else {
        expect(updates).toHaveLength(0);
    }
    expect((await response.json()).restaurant_name).toBe(saved ?? undefined);
});

it("honors the OpenAI model override when Gemini is unavailable", async () => {
    setExistingItems(0);
    process.env.OPENAI_MENU_SCAN_MODEL = "gpt-4.1";
    mockOpenAiCreate.mockResolvedValue({
        output_text: JSON.stringify({
            items: [{ name: "Suco", description: null, price_cents: 900,
                image_path: null, category_name: "Bebidas", is_pizza_flavor: false,
                pizza_sizes: [], pizza_crusts: [] }],
            categories: [{ name: "Bebidas" }],
        }),
    });
    const response = await POST(post());
    expect(response.status).toBe(200);
    expect(recordGeminiMenuFallback).toHaveBeenCalledWith("GEMINI_API_KEY ausente");
    const [request] = mockOpenAiCreate.mock.calls[0];
    expect(request.model).toBe("gpt-4.1");
    expect(request).not.toHaveProperty("reasoning");
    expect(request.text.format.strict).toBe(true);
});


it("sends wrapped menu photos as the original high-detail JPEG and keeps other inputs in order", async () => {
    setExistingItems(0);
    jest.replaceProperty(process, "env", { ...process.env, NEXT_PUBLIC_SUPABASE_URL: "https://storage.example.test" });
    const bucket = "https://storage.example.test/storage/v1/object/public/full-menu-images-ai/";
    const photoUrl = bucket + "10000000-1000-1000-1000-100000000000-photo.pdf";
    const pdfUrl = bucket + "20000000-2000-2000-2000-200000000000-menu.pdf";
    const external = "https://example.test/menu.pdf";
    const direct = "https://example.test/photo.jpg";
    const jpeg = Buffer.from([0xff, 0xd8, 0x3a, 0xff, 0xd9]);
    const { before, after } = menuPhotoPdfParts(800, 1200, jpeg.length);
    const wrapped = Buffer.concat([Buffer.from(before), jpeg, Buffer.from(after)]);
    const native = Buffer.from("%PDF-1.4\n1 0 obj\n<< /Type /Catalog >>\nendobj\n%%EOF\n");
    const rangeFetch = jest.spyOn(global, "fetch").mockImplementation(async (input, init) => {
        const source = input === photoUrl ? wrapped : input === pdfUrl ? native : null;
        if (!source) throw new Error("Unexpected file fetch");
        expect(init?.redirect).toBe("error");
        const [, startText, endText] = /^bytes=(\d+)-(\d+)$/.exec(new Headers(init?.headers).get("Range")!)!;
        const start = Number(startText);
        const end = Math.min(Number(endText), source.length - 1);
        return new Response(new Uint8Array(source.subarray(start, end + 1)), {
            status: 206,
            headers: { "Content-Length": String(end - start + 1), "Content-Range": `bytes ${start}-${end}/${source.length}` },
        });
    });
    mockOpenAiCreate.mockResolvedValue({
        output_text: JSON.stringify({
            items: [{ name: "Suco", price_cents: 900, category_name: "Bebidas" }],
            categories: [{ name: "Bebidas" }],
        }),
    });

    const response = await POST(new Request(url, {
        method: "POST", headers: { Authorization: "Bearer test", "Content-Type": "application/json" },
        body: JSON.stringify({ restaurantId, urls: [photoUrl, pdfUrl, external, direct] }),
    }));

    expect(response.status).toBe(200);
    expect(rangeFetch.mock.calls.map(([input]) => input)).toEqual([photoUrl, photoUrl, pdfUrl]);
    expect(mockOpenAiCreate.mock.calls[0][0].input[1].content.slice(1)).toEqual([
        { type: "input_text", text: "Arquivo 1:" },
        { type: "input_image", image_url: `data:image/jpeg;base64,${jpeg.toString("base64")}`, detail: "high" },
        { type: "input_text", text: "Arquivo 2:" },
        { type: "input_file", file_url: pdfUrl },
        { type: "input_text", text: "Arquivo 3:" },
        { type: "input_file", file_url: external },
        { type: "input_text", text: "Arquivo 4:" },
        { type: "input_image", image_url: direct, detail: "high" },
    ]);
});

it.each(["gemini", "openai"])("imports a standalone product photo with %s", async (provider) => {
    setExistingItems(0);
    const output = {
        items: [{ name: "Hambúrguer", price_cents: null, category_name: "Lanches", product_photo_source_index: 1 }],
        categories: [{ name: "Lanches" }],
    };
    const providerFetch = jest.spyOn(global, "fetch");
    if (provider === "gemini") {
        process.env.GEMINI_API_KEY = "test-gemini-key";
        providerFetch
            .mockResolvedValueOnce(new Response("image", { headers: { "content-type": "image/png" } }))
            .mockResolvedValueOnce(new Response(null, { headers: { "x-goog-upload-url": "https://example.test/upload" } }))
            .mockResolvedValueOnce(Response.json({
                file: { name: "files/photo", uri: "https://example.test/file", mimeType: "image/png", state: "ACTIVE" },
            }))
            .mockResolvedValueOnce(Response.json({ candidates: [{ content: { parts: [{ text: JSON.stringify(output) }] } }] }))
            .mockResolvedValueOnce(new Response(null, { status: 204 }));
    } else {
        mockOpenAiCreate.mockResolvedValue({ output_text: JSON.stringify(output) });
    }

    const response = await POST(post());
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({
        single_product_photo: true,
        items: [{ name: "Hambúrguer", price_cents: null, product_photo: true }],
    });
    const providerRequest = provider === "gemini"
        ? String(providerFetch.mock.calls[3][1]?.body)
        : JSON.stringify(mockOpenAiCreate.mock.calls[0][0]);
    expect(providerRequest).toContain("product_photo_source_index");
    expect(providerRequest).toContain("Arquivo 1:");
});

it.each(["image/jpeg", "application/pdf"])("attaches a confirmed single product's owned %s", async mimeType => {
    setExistingItems(0);
    const standardQuery = (query as jest.Mock).getMockImplementation()!;
    (query as jest.Mock).mockImplementation((sql, params) =>
        sql.includes("FROM unnest") ? Promise.resolve({ rows: [{ size: "5", etag: null, mime: mimeType }] }) : standardQuery(sql, params));
    (requireRestaurantOwner as jest.Mock).mockResolvedValue({ user: { id: "test-owner" } });
    jest.replaceProperty(process, "env", { ...process.env, NEXT_PUBLIC_SUPABASE_URL: "https://storage.example.test" });
    const extension = mimeType === "application/pdf" ? "pdf" : "jpg";
    const photoUrl = `https://storage.example.test/storage/v1/object/public/full-menu-images-ai/10000000-1000-1000-1000-100000000000-photo.${extension}`;
    const photoFetch = jest.spyOn(global, "fetch").mockImplementation(async () =>
        new Response("image", { headers: { "content-type": mimeType } }));
    const imagePath = "menu-images/restaurant-1/photo.webp";
    (importScannedProductPhoto as jest.Mock).mockResolvedValue(imagePath);
    mockOpenAiCreate.mockResolvedValue({ output_text: JSON.stringify({
        items: [{ name: "Hambúrguer", price_cents: null, category_name: "Lanches", product_photo_source_index: 1 }],
        categories: [{ name: "Lanches" }],
    }) });
    const response = await POST(new Request(url, {
        method: "POST", headers: { Authorization: "Bearer test", "Content-Type": "application/json" },
        body: JSON.stringify({ restaurantId, urls: [photoUrl] }),
    }));
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ items: [{ image_path: imagePath }] });
    expect(importScannedProductPhoto).toHaveBeenCalledWith(restaurantId, Buffer.from("image"), mimeType);
    expect(photoFetch).toHaveBeenLastCalledWith(photoUrl, expect.objectContaining({ redirect: "error" }));
});

it.each([false, true])("attaches each owned product photo to the right item (mixed menu: %s)", async mixed => {
    setExistingItems(0);
    const standardQuery = (query as jest.Mock).getMockImplementation()!;
    (query as jest.Mock).mockImplementation((sql, params) =>
        sql.includes("FROM unnest") ? Promise.resolve({ rows: Array.from({ length: mixed ? 3 : 2 }, (_, index) => ({ size: "5", etag: null, mime: index === 1 ? "application/pdf" : "image/jpeg" })) }) : standardQuery(sql, params));
    (requireRestaurantOwner as jest.Mock).mockResolvedValue({ user: { id: "test-owner" } });
    jest.replaceProperty(process, "env", { ...process.env, NEXT_PUBLIC_SUPABASE_URL: "https://storage.example.test" });
    const prefix = "https://storage.example.test/storage/v1/object/public/full-menu-images-ai/";
    const first = prefix + "10000000-1000-1000-1000-100000000000-burger.jpg";
    const second = prefix + "20000000-2000-2000-2000-200000000000-pizza.pdf";
    const third = prefix + "30000000-3000-3000-3000-300000000000-menu.jpg";
    jest.spyOn(global, "fetch").mockImplementation(async (input, init) => {
        expect(init?.redirect).toBe("error");
        if (new Headers(init?.headers).has("Range")) return new Response(null, { status: 404 });
        if (input === first) return new Response("burger", { headers: { "content-type": "image/jpeg" } });
        if (input === second) return new Response("pizza", { headers: { "content-type": "application/pdf" } });
        throw new Error("Unexpected attachment fetch");
    });
    (importScannedProductPhoto as jest.Mock).mockImplementation(async (_id, bytes) => bytes.toString() + ".webp");
    mockOpenAiCreate.mockResolvedValue({ output_text: JSON.stringify({
        items: [
            { name: "Pizza", product_photo_source_index: 2, price_cents: 9999, description: "Inventada", is_pizza_flavor: true, pizza_sizes: [{ name: "G", price_cents: 9999 }] },
            ...(mixed ? [{ name: "Suco", product_photo_source_index: null, price_cents: 800 }] : []),
            { name: "Hambúrguer", product_photo_source_index: 1 },
        ],
        categories: [],
    }) });
    const response = await POST(new Request(url, {
        method: "POST", headers: { Authorization: "Bearer test", "Content-Type": "application/json" },
        body: JSON.stringify({ restaurantId, urls: mixed ? [first, second, third] : [first, second] }),
    }));
    expect(response.status).toBe(200);
    const result = await response.json();
    expect(result).not.toHaveProperty("single_product_photo");
    expect(result.items).toHaveLength(mixed ? 3 : 2);
    expect(result.items[0]).toMatchObject({ name: "Pizza", image_path: "pizza.webp", product_photo: true, price_cents: null, description: null, is_pizza_flavor: false, pizza_sizes: [] });
    expect(result.items.at(-1)).toMatchObject({ name: "Hambúrguer", image_path: "burger.webp", product_photo: true, price_cents: null });
    if (mixed) {
        expect(result.items[1]).toMatchObject({ name: "Suco", price_cents: 800, image_path: null });
        expect(result.items[1]).not.toHaveProperty("product_photo");
    }
    expect(importScannedProductPhoto).toHaveBeenCalledTimes(2);
    expect(mockOpenAiCreate.mock.calls[0][0].input[1].content).toEqual(expect.arrayContaining([
        { type: "input_text", text: "Arquivo 1:" },
        { type: "input_text", text: "Arquivo 2:" },
    ]));
});

it("prepares owned menu photo crops without changing the item details or standalone flags", async () => {
    setExistingItems(0);
    const standardQuery = (query as jest.Mock).getMockImplementation()!;
    (query as jest.Mock).mockImplementation((sql, params) =>
        sql.includes("FROM unnest") ? Promise.resolve({ rows: [{ size: "5", etag: null, mime: "application/pdf" }] }) : standardQuery(sql, params));
    (requireRestaurantOwner as jest.Mock).mockResolvedValue({ user: { id: "test-owner" } });
    jest.replaceProperty(process, "env", { ...process.env, NEXT_PUBLIC_SUPABASE_URL: "https://storage.example.test" });
    const source = "https://storage.example.test/storage/v1/object/public/full-menu-images-ai/10000000-1000-1000-1000-100000000000-menu.pdf";
    jest.spyOn(global, "fetch").mockResolvedValue(new Response(null, { status: 404 }));
    const box = [1, 2, 10, 20, 40, 50];
    mockOpenAiCreate.mockResolvedValue({ output_text: JSON.stringify({
        items: [
            { name: "Pizza", description: "Queijo", price_cents: 2500, menu_photo_box: box },
            { name: "Suco", price_cents: 900, menu_photo_box: [1, 1, 80, 0, 10, 90] },
        ],
        categories: [],
    }) });
    (importScannedMenuPhotos as jest.Mock).mockImplementation(async (_id, items, urls) => {
        expect(urls).toEqual([source]);
        expect(items[0].menu_photo_box).toEqual([1, 2, 100, 200, 400, 500]);
        expect(items[1].menu_photo_box).toBeNull();
        items[0].image_path = "menu-images/restaurant-1/crop.webp";
    });
    const response = await POST(new Request(url, {
        method: "POST", headers: { Authorization: "Bearer test", "Content-Type": "application/json" },
        body: JSON.stringify({ restaurantId, urls: [source] }),
    }));
    expect(response.status).toBe(200);
    const result = await response.json();
    expect(result.items[0]).toMatchObject({ name: "Pizza", description: "Queijo", price_cents: 2500, image_path: "menu-images/restaurant-1/crop.webp" });
    expect(result.items[0]).not.toHaveProperty("product_photo");
    expect(result.items[0]).not.toHaveProperty("menu_photo_box");
    expect(result.items[1]).toMatchObject({ name: "Suco", price_cents: 900, image_path: null });
    expect(importScannedMenuPhotos).toHaveBeenCalledTimes(1);
    expect(mockOpenAiCreate.mock.calls[0][0].text.format.schema.properties.items.items.required).toContain("menu_photo_box");
});


it("returns the menu before deferred cropping, streams photos with no second AI call, and rejects tampering", async () => {
    setExistingItems(0);
    const standardQuery = (query as jest.Mock).getMockImplementation()!;
    (query as jest.Mock).mockImplementation((sql, params) =>
        sql.includes("FROM unnest") ? Promise.resolve({ rows: [{ size: "5", etag: null, mime: "application/pdf" }] }) : standardQuery(sql, params));
    (requireRestaurantOwner as jest.Mock).mockResolvedValue({ user: { id: "test-owner" } });
    jest.replaceProperty(process, "env", { ...process.env, NEXT_PUBLIC_SUPABASE_URL: "https://storage.example.test", SUPABASE_SERVICE_ROLE_KEY: "test-signing-key" });
    const source = "https://storage.example.test/storage/v1/object/public/full-menu-images-ai/10000000-1000-1000-1000-100000000000-menu.pdf";
    jest.spyOn(global, "fetch").mockResolvedValue(new Response(null, { status: 404 }));
    mockOpenAiCreate.mockResolvedValue({ output_text: JSON.stringify({
        items: [{ name: "Pizza", price_cents: 2500, menu_photo_box: [1, 1, 10, 20, 40, 50] },
            { name: "Suco", price_cents: 900, menu_photo_box: null }], categories: [],
    }) });
    const submit = (body: object) => POST(new Request(url, {
        method: "POST", headers: { Authorization: "Bearer test", "Content-Type": "application/json" },
        body: JSON.stringify({ restaurantId, ...body }),
    }));
    const first = await submit({ urls: [source], deferMenuPhotos: true });
    expect(first.status).toBe(200);
    const draft = await first.json();
    expect(draft.items.map((item: { image_path: string | null }) => item.image_path)).toEqual([null, null]);
    expect(draft.photo_job.indices).toEqual([0]);
    expect(importScannedMenuPhotos).not.toHaveBeenCalled();
    expect((await submit({ photoJob: draft.photo_job.token + "x" })).status).toBe(403);
    (requireRestaurantOwner as jest.Mock).mockResolvedValueOnce({ user: { id: "another-owner" } });
    expect((await submit({ photoJob: draft.photo_job.token })).status).toBe(403);
    (importScannedMenuPhotos as jest.Mock).mockImplementation(async (_id, items, urls, _load, options) => {
        expect(urls).toEqual([source]);
        expect(items[0].menu_photo_box).toEqual([1, 1, 100, 200, 400, 500]);
        options.onPhoto(items[0], "menu-images/restaurant-1/crop.webp");
    });
    const response = await submit({ photoJob: draft.photo_job.token });
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toContain("application/x-ndjson");
    const events = (await response.text()).trim().split("\n").map(line => JSON.parse(line));
    expect(events).toEqual([{ index: 0, image_path: "menu-images/restaurant-1/crop.webp" },
        { done: true, elapsedMs: expect.any(Number) }]);
    expect(importScannedMenuPhotos).toHaveBeenCalledTimes(1);
    expect(mockOpenAiCreate).toHaveBeenCalledTimes(1);
});


it("maps padded guide coordinates back to the original uploaded JPEG before cropping", async () => {
    setExistingItems(0);
    const standardQuery = (query as jest.Mock).getMockImplementation()!;
    (query as jest.Mock).mockImplementation((sql, params) =>
        sql.includes("FROM unnest") ? Promise.resolve({ rows: [{ size: "5", etag: null, mime: "application/pdf" }] }) : standardQuery(sql, params));
    (requireRestaurantOwner as jest.Mock).mockResolvedValue({ user: { id: "test-owner" } });
    jest.replaceProperty(process, "env", { ...process.env, NEXT_PUBLIC_SUPABASE_URL: "https://storage.example.test" });
    const source = "https://storage.example.test/storage/v1/object/public/full-menu-images-ai/10000000-1000-1000-1000-100000000000-menu.pdf";
    const jpeg = await sharp({ create: { width: 1000, height: 1500, channels: 3, background: "red" } }).jpeg().toBuffer();
    const { before, after } = menuPhotoPdfParts(1000, 1500, jpeg.length);
    const wrapped = Buffer.concat([Buffer.from(before), jpeg, Buffer.from(after)]);
    jest.spyOn(global, "fetch").mockImplementation(async (_input, init) => {
        const [, startText, endText] = /^bytes=(\d+)-(\d+)$/.exec(new Headers(init?.headers).get("Range")!)!;
        const start = Number(startText), end = Math.min(Number(endText), wrapped.length - 1);
        return new Response(new Uint8Array(wrapped.subarray(start, end + 1)), {
            status: 206,
            headers: { "Content-Length": String(end - start + 1), "Content-Range": `bytes ${start}-${end}/${wrapped.length}` },
        });
    });
    mockOpenAiCreate.mockResolvedValue({ output_text: JSON.stringify({
        items: [{ name: "Pizza", price_cents: 2500, menu_photo_box: [1, 1, 12, 15, 33, 24] }], categories: [],
    }) });
    (importScannedMenuPhotos as jest.Mock).mockImplementation(async (_id, items) => {
        expect(items[0].menu_photo_box).toEqual([1, 1, 81, 126, 313, 222]);
    });
    const response = await POST(new Request(url, {
        method: "POST", headers: { Authorization: "Bearer test", "Content-Type": "application/json" },
        body: JSON.stringify({ restaurantId, urls: [source] }),
    }));
    expect(response.status).toBe(200);
    expect(importScannedMenuPhotos).toHaveBeenCalledTimes(1);
    const supplied = mockOpenAiCreate.mock.calls[0][0].input[1].content.find((part: { type: string }) => part.type === "input_image");
    expect(await sharp(Buffer.from(supplied.image_url.split(",")[1], "base64")).metadata()).toMatchObject({ width: 1102, height: 1602 });
});

it("rejects ambiguous or out-of-range photo source claims without dropping menu items", async () => {
    setExistingItems(0);
    mockOpenAiCreate.mockResolvedValue({ output_text: JSON.stringify({
        items: [
            { name: "A", product_photo_source_index: 1, price_cents: 100 },
            { name: "B", product_photo_source_index: 1, price_cents: 200 },
            { name: "C", product_photo_source_index: 2, price_cents: 300 },
        ],
        categories: [],
    }) });
    const response = await POST(post());
    expect(response.status).toBe(200);
    const result = await response.json();
    expect(result.items.map((item: { price_cents: number }) => item.price_cents)).toEqual([100, 200, 300]);
    expect(result.items.every((item: object) => !("product_photo" in item))).toBe(true);
    expect(importScannedProductPhoto).not.toHaveBeenCalled();
});

it("does not treat link imports as standalone product photos", async () => {
    setExistingItems(0);
    (readPublicMenuLink as jest.Mock).mockResolvedValue({ text: "Suco R$ 9,00", images: [] });
    mockOpenAiCreate.mockResolvedValue({ output_text: JSON.stringify({
        items: [{ name: "Suco", product_photo_source_index: 1, price_cents: 900 }],
        categories: [],
    }) });
    const response = await POST(submitLink());
    expect(response.status).toBe(200);
    const result = await response.json();
    expect(result.items[0]).toMatchObject({ name: "Suco", price_cents: 900, image_path: null });
    expect(result.items[0]).not.toHaveProperty("product_photo");
    expect(importScannedProductPhoto).not.toHaveBeenCalled();
});

it("returns link products with no price for review", async () => {
    setExistingItems(0);
    (readPublicMenuLink as jest.Mock).mockResolvedValue({ text: "Suco natural de laranja", images: [] });
    mockOpenAiCreate.mockResolvedValue({ output_text: JSON.stringify({
        items: [{ name: "Suco natural", price_cents: null, category_name: "Bebidas" }],
        categories: [{ name: "Bebidas" }],
    }) });

    const response = await POST(submitLink());
    expect(response.status).toBe(200);
    expect((await response.json()).items).toEqual([
        expect.objectContaining({ name: "Suco natural", price_cents: null }),
    ]);
});

it("keeps a one-item menu on the regular review path", async () => {
    setExistingItems(0);
    mockOpenAiCreate.mockResolvedValue({ output_text: JSON.stringify({
        items: [{ name: "Hambúrguer", price_cents: 1600, category_name: "Lanches", product_photo_source_index: null }],
        categories: [{ name: "Lanches" }],
    }) });

    const response = await POST(post());
    expect(response.status).toBe(200);
    const result = await response.json();
    expect(result.items).toHaveLength(1);
    expect(result).not.toHaveProperty("single_product_photo");
});

it("keeps the source as a PDF if the photo inspection fails", async () => {
    setExistingItems(0);
    jest.replaceProperty(process, "env", { ...process.env, NEXT_PUBLIC_SUPABASE_URL: "https://storage.example.test" });
    const photoUrl = "https://storage.example.test/storage/v1/object/public/full-menu-images-ai/10000000-1000-1000-1000-100000000000-photo.pdf";
    jest.spyOn(global, "fetch").mockRejectedValueOnce(new Error("Storage request failed"));
    mockOpenAiCreate.mockResolvedValue({
        output_text: JSON.stringify({
            items: [{ name: "Suco", price_cents: 900, category_name: "Bebidas" }],
            categories: [{ name: "Bebidas" }],
        }),
    });

    const response = await POST(new Request(url, {
        method: "POST", headers: { Authorization: "Bearer test", "Content-Type": "application/json" },
        body: JSON.stringify({ restaurantId, urls: [photoUrl] }),
    }));

    expect(response.status).toBe(200);
    expect(mockOpenAiCreate.mock.calls[0][0].input[1].content.at(-1)).toEqual({
        type: "input_file", file_url: photoUrl,
    });
});

it.each(["link", "files"] as const)("uses OpenAI directly by default even with Gemini configured (%s)", async inputType => {
    delete process.env.MENU_SCAN_PROVIDER;
    process.env.GEMINI_API_KEY = "test-gemini-key";
    setExistingItems(0);
    (readPublicMenuLink as jest.Mock).mockResolvedValue({ text: "Suco R$ 9,00", images: [] });
    const providerFetch = jest.spyOn(globalThis, "fetch").mockRejectedValue(new Error("Unexpected fetch"));
    mockOpenAiCreate.mockResolvedValue({ output_text: JSON.stringify({ items: [{ name: "Suco", description: null, price_cents: 900, image_path: null, category_name: "Bebidas", is_pizza_flavor: false, pizza_sizes: [], pizza_crusts: [] }], categories: [{ name: "Bebidas" }] }) });
    const response = await POST(inputType === "files" ? post() : submitLink());
    expect(response.status).toBe(200);
    expect(mockOpenAiCreate).toHaveBeenCalledTimes(1);
    expect(providerFetch).not.toHaveBeenCalled();
    expect(recordGeminiMenuFallback).not.toHaveBeenCalled();
    const params = diagnostics()[0][1];
    expect(params.slice(2, 6)).toEqual(["success", null, null, 1]);
    expect(params[17]).toEqual({ ...(inputType === "link" ? { link_read: expect.any(Number) } : {}), openai_generation: expect.any(Number) });
});

it.each(["choice", "more"] as const)("only follows a menu navigation candidate after finding products if it reveals more (%s)", async kind => {
    delete process.env.MENU_SCAN_PROVIDER;
    setExistingItems(0);
    const item = { name: "Suco", price_cents: 900, category_name: "Bebidas" };
    const nextItem = { name: "Água", price_cents: 500, category_name: "Bebidas" };
    const click = jest.fn().mockResolvedValue({ text: "Água R$ 5", images: [] });
    const close = jest.fn().mockResolvedValue(undefined);
    (readPublicMenuLink as jest.Mock).mockResolvedValue({ text: "Suco R$ 9", images: [], candidates: [{ id: 1, label: "Ver mais produtos", kind }], click, close });
    mockOpenAiCreate.mockResolvedValueOnce({ output_text: JSON.stringify({ items: [item], categories: [], click_id: 1 }) })
        .mockResolvedValueOnce({ output_text: JSON.stringify({ items: [nextItem], categories: [] }) });
    const response = await POST(submitLink());
    expect(response.status).toBe(200);
    expect((await response.json()).items).toHaveLength(kind === "more" ? 2 : 1);
    expect(mockOpenAiCreate).toHaveBeenCalledTimes(kind === "more" ? 2 : 1);
    expect(click).toHaveBeenCalledTimes(kind === "more" ? 1 : 0);
    expect(close).toHaveBeenCalledTimes(1);
});

it("follows at most two clicks in an empty menu and records the resulting count", async () => {
    delete process.env.MENU_SCAN_PROVIDER;
    setExistingItems(0);
    const close = jest.fn().mockResolvedValue(undefined);
    const candidates = [{ id: 1, label: "Cardápio", kind: "menu" }];
    const click = jest.fn();
    click.mockResolvedValueOnce({ text: "Selecione a loja", images: [], candidates, click });
    click.mockResolvedValueOnce({ text: "Suco R$ 9,00", images: [], candidates, click });
    (readPublicMenuLink as jest.Mock).mockResolvedValue({ text: "Veja nosso menu", images: [], candidates, click, close });
    mockOpenAiCreate.mockResolvedValueOnce({ output_text: JSON.stringify({ items: [], categories: [], click_id: 1 }) })
        .mockResolvedValueOnce({ output_text: JSON.stringify({ items: [], categories: [], click_id: 1 }) })
        .mockResolvedValueOnce({ output_text: JSON.stringify({ items: [{ name: "Suco", price_cents: 900, category_name: "Bebidas" }], categories: [], click_id: 1 }) });
    const response = await POST(submitLink());
    expect(response.status).toBe(200);
    expect(click).toHaveBeenCalledTimes(2);
    expect(mockOpenAiCreate).toHaveBeenCalledTimes(3);
    expect(mockOpenAiCreate.mock.calls[2][0].text.format.schema.required).not.toContain("click_id");
    expect(close).toHaveBeenCalledTimes(1);
    expect(diagnostics()[0][1][12]).toMatchObject({ navigationClicks: 2 });
});

it("records a Gemini rate-limit fallback without exposing the response body", async () => {
    setExistingItems(0);
    process.env.GEMINI_API_KEY = "test-gemini-key";
    (readPublicMenuLink as jest.Mock).mockResolvedValue({ text: "Suco R$ 9,00", images: [] });
    const previousFetch = global.fetch;
    global.fetch = jest.fn().mockResolvedValue({
        ok: false, status: 429, text: async () => "Too many requests",
    }) as unknown as typeof fetch;
    mockOpenAiCreate.mockResolvedValue({
        output_text: JSON.stringify({
            items: [{ name: "Suco", description: null, price_cents: 900,
                image_path: null, category_name: "Bebidas", is_pizza_flavor: false,
                pizza_sizes: [], pizza_crusts: [] }],
            categories: [{ name: "Bebidas" }],
        }),
    });
    try {
        const response = await POST(new Request(url, {
            method: "POST", headers: { Authorization: "Bearer test", "Content-Type": "application/json" },
            body: JSON.stringify({ restaurantId, menuUrl: "https://example.test/menu", urls: [] }),
        }));
        expect(response.status).toBe(200);
        expect(recordGeminiMenuFallback).toHaveBeenCalledWith("Gemini HTTP 429");
    } finally {
        global.fetch = previousFetch;
    }
});

it.each(["link", "files"] as const)("falls back to OpenAI when Gemini generation times out (%s)", async (inputType) => {
    setExistingItems(0);
    process.env.GEMINI_API_KEY = "test-gemini-key";
    (readPublicMenuLink as jest.Mock).mockResolvedValue({ text: "Suco R$ 9,00", images: [] });
    const timeout = jest.spyOn(AbortSignal, "timeout");
    const geminiFetch = jest.spyOn(globalThis, "fetch");
    if (inputType === "files") {
        geminiFetch
            .mockResolvedValueOnce(new Response("image", { headers: { "content-type": "image/png" } }))
            .mockResolvedValueOnce(new Response(null, { headers: { "x-goog-upload-url": "https://example.test/upload" } }))
            .mockResolvedValueOnce(Response.json({
                file: { name: "files/menu", uri: "https://example.test/file", mimeType: "image/png", state: "ACTIVE" },
            }));
    }
    geminiFetch
        .mockRejectedValueOnce(new DOMException("The operation was aborted due to timeout", "TimeoutError"))
        .mockResolvedValueOnce(new Response(null, { status: 204 }));
    mockOpenAiCreate.mockResolvedValue({
        output_text: JSON.stringify({
            items: [{
                name: "Suco", description: null, price_cents: 900, image_path: null,
                category_name: "Bebidas", is_pizza_flavor: false, pizza_sizes: [], pizza_crusts: [],
            }],
            categories: [{ name: "Bebidas" }],
        }),
    });

    try {
        const response = await POST(inputType === "files" ? post() : submitLink());
        expect(response.status).toBe(200);
        expect(timeout).toHaveBeenCalledWith(inputType === "files" ? 120_000 : 300_000);
        expect((await response.json()).items).toEqual([
            expect.objectContaining({ name: "Suco", price_cents: 900 }),
        ]);
        expect(mockOpenAiCreate).toHaveBeenCalledTimes(1);
        expect(recordGeminiMenuFallback).toHaveBeenCalledWith("Tempo limite do Gemini excedido");
        expect(diagnostics()[0][1].slice(2, 6)).toEqual([
            "success", null, "Tempo limite do Gemini excedido", 1,
        ]);
    } finally {
        geminiFetch.mockRestore();
    }
});

it("records short extracted text on link failure and redacts contact and URL details", async () => {
    setExistingItems(0);
    (readPublicMenuLink as jest.Mock).mockImplementation(async (_url, onExtracted) => {
        onExtracted("Carregando cardápio. contato@example.com\nhttps://example.test/m?secret=abc\nDados estruturados:\nhidden text");
        throw new MenuLinkError("link_no_content");
    });
    const response = await POST(submitLink("https://example.test/menu?secret=abc"));
    expect(response.status).toBe(422);
    expect(diagnostics()).toHaveLength(1);
    expect(diagnostics()[0][1].slice(2,11)).toEqual([
        "failed", null, null, null, null, "link_no_content", "example.test",
        expect.any(Number), "Carregando cardápio. [email] [url]",
    ]);
    expect(mockOpenAiCreate).not.toHaveBeenCalled();
});

it("records an empty result without calling OpenAI when Gemini finds zero items", async () => {
    setExistingItems(0);
    process.env.GEMINI_API_KEY = "test-gemini-key";
    (readPublicMenuLink as jest.Mock).mockImplementation(async (_url, onExtracted) => {
        onExtracted("Carregando cardápio.");
        return { text: "Carregando cardápio.", images: [] };
    });
    const previousFetch = global.fetch;
    const empty = JSON.stringify({ items: [], categories: [] });
    global.fetch = jest.fn().mockResolvedValue({
        ok: true, json: async () => ({ candidates: [{ content: { parts: [{ text: empty }] } }] }),
    }) as unknown as typeof fetch;
    try {
        expect((await POST(submitLink())).status).toBe(422);
        expect(mockOpenAiCreate).not.toHaveBeenCalled();
        expect(recordGeminiMenuFallback).not.toHaveBeenCalled();
        expect(diagnostics()).toHaveLength(1);
        expect(diagnostics()[0][1].slice(2,11)).toEqual([
            "empty", 0, null, null, null, "no_products", "example.test", 20, "Carregando cardápio.",
        ]);
    } finally {
        global.fetch = previousFetch;
    }
});

it.each([
    { random: 0, primaryKey: "test-gemini-key", expectedKey: "test-gemini-key" },
    { random: 0.5, primaryKey: "test-gemini-key", expectedKey: "test-gemini-key-2" },
    { random: 0.99, primaryKey: "test-gemini-key", expectedKey: "test-gemini-key-3" },
    { random: 0, primaryKey: " ", expectedKey: "test-gemini-key-2" },
])("records timings and uses $expectedKey throughout a Gemini file scan", async ({ random, primaryKey, expectedKey }) => {
    setExistingItems(0);
    process.env.GEMINI_API_KEY = primaryKey;
    process.env.GEMINI_API_KEY_2 = "test-gemini-key-2";
    process.env.GEMINI_API_KEY_3 = "test-gemini-key-3";
    jest.spyOn(Math, "random").mockReturnValue(random);
    const providerFetch = jest.spyOn(global, "fetch")
        .mockResolvedValueOnce(new Response("image", { headers: { "content-type": "image/png" } }))
        .mockResolvedValueOnce(new Response(null, { headers: { "x-goog-upload-url": "https://example.test/upload" } }))
        .mockResolvedValueOnce(Response.json({
            file: { name: "files/menu", uri: "https://example.test/file", mimeType: "image/png", state: "ACTIVE" },
        }))
        .mockResolvedValueOnce(Response.json({
            candidates: [{ content: { parts: [{ text: JSON.stringify({ items: [], categories: [] }) }] } }],
        }))
        .mockResolvedValueOnce(new Response(null, { status: 204 }));

    expect((await POST(post())).status).toBe(422);
    expect(providerFetch).toHaveBeenCalledTimes(5);
    expect(providerFetch.mock.calls.map(([, init]) => new Headers(init?.headers).get("x-goog-api-key")))
        .toEqual([null, expectedKey, null, expectedKey, expectedKey]);
    expect(diagnostics()).toHaveLength(1);
    expect(diagnostics()[0][1][17]).toEqual({
        source_fetch: expect.any(Number),
        gemini_upload: expect.any(Number),
        gemini_file_ready: expect.any(Number),
        gemini_generation: expect.any(Number),
        gemini_cleanup: expect.any(Number),
    });
});

it("preserves the import response when writing diagnostics fails", async () => {
    setExistingItems(0);
    const baselineQuery = (query as jest.Mock).getMockImplementation()!;
    (query as jest.Mock).mockImplementation(async (sql, params) => {
        if (sql.includes("INSERT INTO public.menu_scan_events")) throw new Error("DB unavailable");
        return baselineQuery(sql, params);
    });
    (readPublicMenuLink as jest.Mock).mockRejectedValue(new MenuLinkError("link_unreachable"));
    expect((await POST(submitLink())).status).toBe(422);
    expect(diagnostics()).toHaveLength(1);
});

it("keeps only references to files in the menu upload bucket", async () => {
    const { menuScanFilePaths } = await import("@/lib/menu/scanDiagnostics");
    const previous = process.env.NEXT_PUBLIC_SUPABASE_URL;
    process.env.NEXT_PUBLIC_SUPABASE_URL = "https://storage.example.test";
    const path = "00000000-0000-4000-8000-000000000001-cardapio.pdf";
    const base = "https://storage.example.test/storage/v1/object/public/full-menu-images-ai/";
    try {
        expect(menuScanFilePaths([
            base + path,
            base + "%2F" + path,
            "https://other.example.test/storage/v1/object/public/full-menu-images-ai/" + path,
        ])).toEqual([path]);
    } finally {
        if (previous === undefined) delete process.env.NEXT_PUBLIC_SUPABASE_URL;
        else process.env.NEXT_PUBLIC_SUPABASE_URL = previous;
    }
});

it.each([
    ["  https://example.test/menu?restaurant=7  ", "https://example.test/menu?restaurant=7"],
    ["example.test/menu", "https://example.test/menu"],
    ["https://example.test/menu?access_token=private", undefined],
    ["javascript:alert(1)", undefined],
    ["cardápio sem endereço", undefined],
])("records the original input and any usable source URL even if link reading fails (%s)", async (input, sourceUrl) => {
    setExistingItems(0);
    (readPublicMenuLink as jest.Mock).mockRejectedValue(new MenuLinkError("invalid_link_url"));

    expect((await POST(submitLink(input))).status).toBe(400);
    expect(diagnostics()).toHaveLength(1);
    expect(diagnostics()[0][1][12]).toEqual({ input, url: sourceUrl });
});

it("returns only photos matched to source product images for link scans", async () => {
    setExistingItems(0);
    const images = [{ url: "https://images.example.test/suco.png", names: ["Suco"], area: 6400 }];
    (readPublicMenuLink as jest.Mock).mockResolvedValue({ text: "Suco R$ 9,00", images });
    mockOpenAiCreate.mockResolvedValue({
        output_text: JSON.stringify({
            items: [
                { name: "Suco", price_cents: 900, category_name: "Bebidas" },
                { name: "Café", price_cents: 500, category_name: "Bebidas", image_path: "untrusted/model-path" },
            ],
            categories: [{ name: "Bebidas" }],
        }),
    });
    (importMenuPhotos as jest.Mock).mockImplementation(async (_restaurant, items) => {
        expect(items[1].image_path).toBeNull();
        items[0].image_path = "menu-images/restaurant-1/suco.webp";
    });

    const response = await POST(submitLink());
    expect(response.status).toBe(200);
    expect((await response.json()).items).toEqual([
        expect.objectContaining({ name: "Suco", image_path: "menu-images/restaurant-1/suco.webp" }),
        expect.objectContaining({ name: "Café", image_path: null }),
    ]);
    expect(importMenuPhotos).toHaveBeenCalledWith(restaurantId, expect.any(Array), images);
});

it("preserves products when preparing source photos fails", async () => {
    setExistingItems(0);
    const images = [{ url: "https://images.example.test/suco.png", names: ["Suco"], area: 6400 }];
    (readPublicMenuLink as jest.Mock).mockResolvedValue({ text: "Suco R$ 9,00", images });
    mockOpenAiCreate.mockResolvedValue({
        output_text: JSON.stringify({
            items: [{ name: "Suco", price_cents: 900 }],
            categories: [],
        }),
    });
    (importMenuPhotos as jest.Mock).mockRejectedValue(new Error("Storage unavailable"));

    const response = await POST(submitLink());
    expect(response.status).toBe(200);
    expect((await response.json()).items).toEqual([
        expect.objectContaining({ name: "Suco", price_cents: 900, image_path: null }),
    ]);
});

const trackedRestaurant = "e5622834-472c-4727-94e3-40c064f5d67e";
const trackedAttempt = "f1c1ab43-ac19-4e94-b392-0af627b81835";
const newItem = "e9f9e97b-6733-4326-8426-d69564c670f4";
const scanProgress = (progress: object) => new Request(url, {
    method: "PATCH", headers: { Authorization: "Bearer test", "Content-Type": "application/json" },
    body: JSON.stringify({ restaurantId: trackedRestaurant, attemptId: trackedAttempt, ...progress }),
});

it("records the start and provider result on the same tracked attempt", async () => {
    setExistingItems(0);
    const transactionQuery = jest.fn().mockResolvedValue({ rows: [], rowCount: 1 });
    (withTransaction as jest.Mock).mockImplementation(callback => callback({ query: transactionQuery }));
    (readPublicMenuLink as jest.Mock).mockResolvedValue({ text: "Suco R$ 9,00", images: [] });
    mockOpenAiCreate.mockResolvedValue({ output_text: JSON.stringify({
        items: [{ name: "Suco", price_cents: 900, category_name: "Bebidas" }],
        categories: [{ name: "Bebidas" }],
    }) });
    const response = await POST(new Request(url, {
        method: "POST", headers: { Authorization: "Bearer test", "Content-Type": "application/json" },
        body: JSON.stringify({ restaurantId: trackedRestaurant, attemptId: trackedAttempt, menuUrl: "https://example.test/menu", urls: [] }),
    }));
    expect(response.status).toBe(200);
    expect(diagnostics()).toHaveLength(2);
    expect(diagnostics()[0][1].slice(0, 3)).toEqual([trackedRestaurant, "link", trackedAttempt]);
    expect(diagnostics()[0][1][4]).toEqual({ input: "https://example.test/menu", url: "https://example.test/menu" });
    expect(diagnostics()[1][1].slice(0, 3)).toEqual([trackedRestaurant, "link", "success"]);
    expect(diagnostics()[1][1][13]).toBe(trackedAttempt);
    const fingerprint = diagnostics()[1][1][14];
    expect(fingerprint).toMatch(/^[0-9a-f]{64}$/);
    expect(diagnostics()[1][1][15]).toEqual(await response.json());
    expect(transactionQuery).toHaveBeenCalledWith(expect.stringContaining("UPDATE public.menu_scan_events SET retry_fingerprint"),
        [trackedRestaurant, trackedAttempt, fingerprint, null]);
});

it("rejects tracking for a restaurant the caller does not own", async () => {
    (requireRestaurantOwner as jest.Mock).mockRejectedValue(new RestaurantOwnerAuthError("Acesso negado.", 403));
    expect((await PATCH(scanProgress({ event: "viewed" }))).status).toBe(403);
    expect(query).not.toHaveBeenCalled();
});

it("rejects completion when no eligible new product was persisted", async () => {
    (query as jest.Mock).mockResolvedValue({ rows: [], rowCount: 0 });
    expect((await PATCH(scanProgress({ event: "saved", itemId: newItem }))).status).toBe(409);
    expect(query).toHaveBeenCalledWith(expect.stringContaining("item.created_at >= scan.analysis_finished_at"),
        [trackedRestaurant, trackedAttempt, newItem]);
});

it("records the interruption stage and accepts repeated delivery", async () => {
    (query as jest.Mock).mockResolvedValue({ rows: [], rowCount: 0 });
    expect((await PATCH(scanProgress({ event: "interrupted", inputType: "link", stage: "review", reason: "page" }))).status).toBe(204);
    expect(query).toHaveBeenCalledWith(expect.stringContaining("scan.interrupted_at IS NULL"),
        [trackedRestaurant, trackedAttempt, "link", "review", "page"]);
});

const retryUploadOwner = "099de995-c717-4cc5-9bcc-c744a702669c";
const retryStorage = "https://storage.example.test";
const retryUploadPath = "2b8d3c6c-7545-4cc1-be37-9911aac77558-menu.pdf";
const retryOriginalAttempt = "72ce4307-3e13-4f41-b3a7-909155ff1876";
const fileMetadata = { etag: '"a8cfb0e4c0bd45cbbb08686865b3b137"', mime: "application/pdf", size: "710", pdf: true };

describe("interrupted scan retry drafts", () => {
    const trackedFile = (attemptId = trackedAttempt, paths = [retryUploadPath]) => new Request(url, {
        method: "POST", headers: { Authorization: "Bearer test", "Content-Type": "application/json" },
        body: JSON.stringify({
            restaurantId: trackedRestaurant, attemptId,
            urls: paths.map(path => retryStorage + "/storage/v1/object/public/full-menu-images-ai/" + path),
        }),
    });
    const trackedLink = (attemptId = trackedAttempt) => new Request(url, {
        method: "POST", headers: { Authorization: "Bearer test", "Content-Type": "application/json" },
        body: JSON.stringify({ restaurantId: trackedRestaurant, attemptId, menuUrl: "https://example.test/menu", urls: [] }),
    });
    const priorStorage = process.env.NEXT_PUBLIC_SUPABASE_URL;

    beforeEach(() => {
        process.env.NEXT_PUBLIC_SUPABASE_URL = retryStorage;
        (requireRestaurantOwner as jest.Mock).mockResolvedValue({ user: { id: retryUploadOwner } });
        jest.spyOn(global, "fetch").mockResolvedValue(new Response(null, { status: 404 }));
    });

    afterEach(() => {
        if (priorStorage === undefined) delete process.env.NEXT_PUBLIC_SUPABASE_URL;
        else process.env.NEXT_PUBLIC_SUPABASE_URL = priorStorage;
    });

    function mockDraftQueries(
        draft?: { attempt_id: string; result: object },
        metadata: Array<Omit<typeof fileMetadata, "etag"> & { etag: string | null }> = [fileMetadata],
    ) {
        setExistingItems(0);
        const defaultQuery = (query as jest.Mock).getMockImplementation()!;
        (query as jest.Mock).mockImplementation(async (sql, params) => {
            if (sql.includes("FROM unnest")) return { rows: metadata };
            return defaultQuery(sql, params);
        });

        const transactionQuery = jest.fn(async (sql: string, _params?: unknown[]): Promise<{ rows: object[]; rowCount?: number }> => {
            if (sql.includes("SELECT source.retry_result AS result")) {
                return { rows: draft ? [{ ...draft, outcome: "success", analysis_finished_at: new Date() }] : [] };
            }
            return { rows: [], rowCount: 1 };
        });
        (withTransaction as jest.Mock).mockImplementation(callback => callback({ query: transactionQuery }));
        return transactionQuery;
    }

    it("returns the previous result on a new attempt without either model and keeps the original draft", async () => {
        process.env.GEMINI_API_KEY = "test-gemini-key";
        const providerFetch = jest.spyOn(global, "fetch");
        const result = { items: [{ name: "Suco", price_cents: 900 }], categories: [] };
        const transactionQuery = mockDraftQueries({ attempt_id: retryOriginalAttempt, result });

        const response = await POST(trackedFile());
        expect(response.status).toBe(200);
        expect(await response.json()).toEqual(result);
        expect(providerFetch).not.toHaveBeenCalled();
        expect(mockOpenAiCreate).not.toHaveBeenCalled();
        expect(recordGeminiMenuFallback).not.toHaveBeenCalled();
        expect(query).toHaveBeenCalledWith(expect.stringContaining("object.owner_id = $3"),
            [[retryUploadPath], "full-menu-images-ai", retryUploadOwner]);
        expect(transactionQuery).toHaveBeenCalledWith(expect.stringContaining("interruption_reason IN ('modal', 'page')"),
            [trackedRestaurant, trackedAttempt, expect.stringMatching(/^[0-9a-f]{64}$/), "15 minutes", reusableMenuLinkErrors]);
        expect(diagnostics()[1][1].slice(2, 7)).toEqual(["success", null, null, null, null]);
        expect(diagnostics()[1][1].slice(14)).toEqual([null, null, retryOriginalAttempt, null]);
    });

    it("reuses an unseen link result without reading the site or calling AI again", async () => {
        process.env.GEMINI_API_KEY = "test-gemini-key";
        const result = { items: [{ name: "Suco", price_cents: 900, image_path: "menu/suco.jpg" }], categories: [] };
        const transactionQuery = mockDraftQueries({ attempt_id: retryOriginalAttempt, result });

        const response = await POST(trackedLink());
        expect(response.status).toBe(200);
        expect(await response.json()).toEqual(result);
        expect(readPublicMenuLink).not.toHaveBeenCalled();
        expect(importMenuPhotos).not.toHaveBeenCalled();
        expect(global.fetch).not.toHaveBeenCalled();
        expect(mockOpenAiCreate).not.toHaveBeenCalled();
        expect(transactionQuery).toHaveBeenCalledWith(expect.stringContaining("source.viewed_at IS NULL"),
            [trackedRestaurant, trackedAttempt, expect.stringMatching(/^[0-9a-f]{64}$/), "15 minutes", reusableMenuLinkErrors]);
        expect(diagnostics()[1][1].slice(14)).toEqual([null, null, retryOriginalAttempt, null]);
    });

    it("returns the same explanation for a repeated link with no importable products", async () => {
        const firstTransaction = mockDraftQueries();
        (readPublicMenuLink as jest.Mock).mockRejectedValue(new MenuLinkError("link_anota_no_products"));

        const original = await POST(trackedLink(retryOriginalAttempt));
        expect(original.status).toBe(422);
        expect(await original.json()).toEqual({
            error: menuLinkErrors.link_anota_no_products.message,
            errorCode: "link_anota_no_products",
        });
        expect(firstTransaction).toHaveBeenCalledWith(expect.stringContaining("source.error_code = ANY"),
            [trackedRestaurant, retryOriginalAttempt, expect.stringMatching(/^[0-9a-f]{64}$/), "15 minutes", reusableMenuLinkErrors]);
        expect(reusableMenuLinkErrors).not.toContain("link_timeout");
        expect(reusableMenuLinkErrors).not.toContain("link_unreachable");

        const transactionQuery = mockDraftQueries();
        transactionQuery.mockImplementation(async sql => sql.includes("SELECT source.retry_result AS result")
            ? { rows: [{
                attempt_id: retryOriginalAttempt, result: null, outcome: "failed",
                error_code: "link_anota_no_products", analysis_finished_at: new Date(),
            }] }
            : { rows: [], rowCount: 1 });

        const reused = await POST(trackedLink());
        expect(reused.status).toBe(422);
        expect(await reused.json()).toEqual({
            error: menuLinkErrors.link_anota_no_products.message,
            errorCode: "link_anota_no_products",
        });
        expect(readPublicMenuLink).toHaveBeenCalledTimes(1);
        expect(mockOpenAiCreate).not.toHaveBeenCalled();
        expect(diagnostics().at(-1)?.[1][16]).toBe(retryOriginalAttempt);
    });

    it.each([true, false])("stages only successful fresh results (products: %s)", async foundProducts => {
        mockDraftQueries();
        mockOpenAiCreate.mockResolvedValue({ output_text: JSON.stringify({
            items: foundProducts ? [{ name: "Suco", price_cents: 900, category_name: "Bebidas" }] : [],
            categories: [],
        }) });

        const response = await POST(trackedFile());
        expect(response.status).toBe(foundProducts ? 200 : 422);
        const payload = await response.json();
        expect(mockOpenAiCreate).toHaveBeenCalledTimes(1);
        expect(diagnostics()[1][1][12]).toEqual({ files: [retryUploadPath], totalBytes: 710 });
        expect(diagnostics()[1][1].slice(14)).toEqual(foundProducts
            ? [expect.stringMatching(/^[0-9a-f]{64}$/), payload, null, { openai_fallback: expect.any(Number) }]
            : [null, null, null, { openai_fallback: expect.any(Number) }]);
    });

    it("sums upload bytes even when the files cannot be fingerprinted for retries", async () => {
        mockDraftQueries(undefined, [fileMetadata, { ...fileMetadata, etag: null, size: "290" }]);
        const paths = [retryUploadPath, "2b8d3c6c-7545-4cc1-be37-9911aac77559-menu.pdf"];
        mockOpenAiCreate.mockResolvedValue({ output_text: JSON.stringify({
            items: [{ name: "Suco", price_cents: 900, category_name: "Bebidas" }],
            categories: [],
        }) });

        expect((await POST(trackedFile(trackedAttempt, paths))).status).toBe(200);
        expect(diagnostics()[1][1][12]).toEqual({ files: paths, totalBytes: 1000 });
        expect(withTransaction).not.toHaveBeenCalled();
    });

    it.each([
        ["files", true], ["files", false], ["link", true], ["link", false],
    ] as const)("joins %s analysis in progress even after closing the modal (products: %s)", async (inputType, foundProducts) => {
        const transactionQuery = mockDraftQueries();
        const submit = inputType === "link" ? trackedLink : trackedFile;
        (readPublicMenuLink as jest.Mock).mockResolvedValue({ text: "Suco R$ 9,00", images: [] });
        let claimed = false;
        let markJoined!: () => void;
        const joined = new Promise<void>(resolve => { markJoined = resolve; });
        transactionQuery.mockImplementation(async (sql, params) => {
            if (sql.includes("SELECT source.retry_result AS result")) {
                return { rows: claimed ? [{
                    attempt_id: retryOriginalAttempt, result: null, analysis_finished_at: null,
                    retry_until: new Date(Date.now() + 60_000),
                }] : [] };
            }
            if (sql.includes("UPDATE public.menu_scan_events SET retry_fingerprint")) {
                if (params?.[1] === retryOriginalAttempt) claimed = true;
                if (params?.[1] === trackedAttempt && params[3] === retryOriginalAttempt) markJoined();
            }
            return { rows: [], rowCount: 1 };
        });

        const defaultQuery = (query as jest.Mock).getMockImplementation()!;
        let finished: { outcome: string; error_code: string | null; result: unknown } | undefined;
        (query as jest.Mock).mockImplementation(async (sql, params) => {
            if (sql.includes("SELECT retry_result AS result")) return { rows: finished ? [finished] : [] };
            if (sql.includes("analysis_finished_at = EXCLUDED.analysis_finished_at") && params[13] === retryOriginalAttempt) {
                finished = { outcome: params[2], error_code: params[7], result: params[15] };
            }
            return defaultQuery(sql, params);
        });

        let startProvider!: () => void;
        const providerStarted = new Promise<void>(resolve => { startProvider = resolve; });
        let finishProvider!: (result: object) => void;
        const providerResult = new Promise<object>(resolve => { finishProvider = resolve; });
        mockOpenAiCreate.mockImplementationOnce(() => {
            startProvider();
            return providerResult;
        });

        const first = POST(submit(retryOriginalAttempt));
        await providerStarted;
        const closed = await PATCH(new Request(url, {
            method: "PATCH",
            body: JSON.stringify({
                restaurantId: trackedRestaurant, attemptId: retryOriginalAttempt,
                event: "interrupted", inputType, stage: "analysis", reason: "modal",
            }),
        }));
        expect(closed.status).toBe(204);
        const second = POST(submit());
        await joined;
        expect(mockOpenAiCreate).toHaveBeenCalledTimes(1);
        finishProvider({ output_text: JSON.stringify({
            items: foundProducts ? [{ name: "Suco", price_cents: 900 }] : [],
            categories: [],
        }) });

        const [original, resumed] = await Promise.all([first, second]);
        expect(original.status).toBe(foundProducts ? 200 : 422);
        expect(resumed.status).toBe(original.status);
        expect(await resumed.json()).toEqual(await original.json());
        expect(mockOpenAiCreate).toHaveBeenCalledTimes(1);
        expect(readPublicMenuLink).toHaveBeenCalledTimes(inputType === "link" ? 1 : 0);
        const resumedDiagnostic = diagnostics().find(([, params]) => params[13] === trackedAttempt);
        expect(resumedDiagnostic?.[1].slice(14)).toEqual([null, null, retryOriginalAttempt, null]);
    });

    it("does not call a provider if it cannot establish the analysis claim", async () => {
        mockDraftQueries();
        (withTransaction as jest.Mock).mockRejectedValue(new Error("database unavailable"));
        expect((await POST(trackedFile())).status).toBe(500);
        expect(mockOpenAiCreate).not.toHaveBeenCalled();
    });

    it("scopes the fingerprint to owned file content, file order and menu context", async () => {
        const { menuScanFileMetadata } = await import("@/lib/menu/scanDiagnostics");
        const fingerprint = async (paths: string[], context: string) =>
            (await menuScanFileMetadata(retryUploadOwner, paths, context))?.fingerprint;
        const other = { ...fileMetadata, etag: '"00000000000000000000000000000000"' };
        const sql = query as jest.Mock;
        sql.mockResolvedValueOnce({ rows: [fileMetadata, other] });
        const initial = await fingerprint(["a.pdf", "b.pdf"], "context");
        sql.mockResolvedValueOnce({ rows: [fileMetadata, other] });
        expect(await fingerprint(["c.pdf", "d.pdf"], "context")).toBe(initial);
        sql.mockResolvedValueOnce({ rows: [fileMetadata, other, fileMetadata] });
        expect(await fingerprint(["a.pdf", "b.pdf", "c.pdf"], "context")).toBe(initial);
        sql.mockResolvedValueOnce({ rows: [other, fileMetadata] });
        expect(await fingerprint(["b.pdf", "a.pdf"], "context")).not.toBe(initial);
        sql.mockResolvedValueOnce({ rows: [fileMetadata, other] });
        expect(await fingerprint(["a.pdf", "b.pdf"], "new context")).not.toBe(initial);
        sql.mockResolvedValueOnce({ rows: [fileMetadata] });
        expect(await menuScanFileMetadata(retryUploadOwner, ["a.pdf", "unavailable.pdf"], "context")).toBeUndefined();
    });

    it("scopes link fingerprints to the full submitted URL, current menu context and name extraction", async () => {
        const { menuScanLinkFingerprint } = await import("@/lib/menu/scanDiagnostics");
        const link = "https://example.test/menu?store=1#lunch";
        const initial = menuScanLinkFingerprint(link, "context", false);
        expect(initial).toMatch(/^[0-9a-f]{64}$/);
        expect(menuScanLinkFingerprint(` ${link} `, "context", false)).toBe(initial);
        expect(menuScanLinkFingerprint(link.replace("store=1", "store=2"), "context", false)).not.toBe(initial);
        expect(menuScanLinkFingerprint(link.replace("#lunch", "#dinner"), "context", false)).not.toBe(initial);
        expect(menuScanLinkFingerprint(link, "new context", false)).not.toBe(initial);
        expect(menuScanLinkFingerprint(link, "context", true)).not.toBe(initial);
    });

    it("continues with fresh analysis if file metadata lookup fails", async () => {
        const warn = jest.spyOn(console, "warn").mockImplementation(() => {});
        mockDraftQueries();
        const defaultQuery = (query as jest.Mock).getMockImplementation()!;
        (query as jest.Mock).mockImplementation(async (sql, params) => {
            if (sql.includes("FROM unnest")) throw new Error("database unavailable");
            return defaultQuery(sql, params);
        });
        mockOpenAiCreate.mockResolvedValue({ output_text: JSON.stringify({
            items: [{ name: "Suco", price_cents: 900 }], categories: [],
        }) });

        expect((await POST(trackedFile())).status).toBe(200);
        expect(mockOpenAiCreate).toHaveBeenCalledTimes(1);
        expect(warn).toHaveBeenCalledWith("[SCAN_MENU] Não foi possível identificar os arquivos da importação.");
    });
});

describe("guest menu preview", () => {
    function preview(body: FormData, ip: string) {
        return POST(new Request(url, { method: "POST", body, headers: {
            "x-imenu-scan": "preview", host: "example.test", origin: "https://example.test",
            "x-real-ip": ip, "content-length": "2048",
        } }));
    }

    it("reads an inline photo with no restaurant, media storage or writes", async () => {
        const png = await sharp({ create: { width: 32, height: 32, channels: 3, background: "white" } }).png().toBuffer();
        const body = new FormData();
        body.append("files", new Blob([new Uint8Array(png)], { type: "image/png" }), "menu.png");
        mockOpenAiCreate.mockResolvedValueOnce({ output_text: JSON.stringify({
            items: [{ name: "Pastel", category_name: "Lanches", price_cents: 1500, image_path: "forbidden" }], categories: [],
        }) });
        const response = await preview(body, "photo");
        expect(response.status).toBe(200);
        expect(response.headers.get("cache-control")).toBe("no-store");
        const data = await response.json();
        expect(data.items[0]).toMatchObject({ name: "Pastel", price_cents: 1500, image_path: null });
        expect(data.items[0]).not.toHaveProperty("restaurant_id");
        expect(data.categories).toEqual([{ name: "Lanches" }]);
        expect(mockOpenAiCreate.mock.calls[0][0].input[1].content.at(-1).image_url).toMatch(/^data:image\/jpeg;base64,/);
        expect(query).not.toHaveBeenCalled();
        expect(importScannedMenuPhotos).not.toHaveBeenCalled();
    });

    it("reads a public menu through the existing reader, closes it and returns an empty-menu error", async () => {
        const close = jest.fn();
        (readPublicMenuLink as jest.Mock).mockResolvedValueOnce({ text: "Cardápio", close });
        mockOpenAiCreate.mockResolvedValueOnce({ output_text: '{"items":[],"categories":[]}' });
        const body = new FormData();
        body.set("link", "https://example.test/menu");
        expect((await preview(body, "link")).status).toBe(422);
        expect(close).toHaveBeenCalled();
        expect(query).not.toHaveBeenCalled();
    });

    it("rejects owner inputs, broken PDFs, blocked links and excessive attempts before AI", async () => {
        const body = new FormData();
        body.set("restaurantId", restaurantId);
        expect((await preview(body, "bad")).status).toBe(400);
        body.delete("restaurantId");
        body.set("files", new Blob(["bogus"]), "menu.pdf");
        expect((await preview(body, "bad")).status).toBe(400);
        body.delete("files");
        body.set("link", "https://www.ifood.com.br/shop");
        expect((await preview(body, "bad")).status).toBe(400);
        expect((await preview(body, "bad")).status).toBe(429);
        expect(mockOpenAiCreate).not.toHaveBeenCalled();
        expect(readPublicMenuLink).not.toHaveBeenCalled();
        expect(query).not.toHaveBeenCalled();
    });
});
