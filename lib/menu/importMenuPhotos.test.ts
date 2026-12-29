import sharp from "sharp";
import { createSupabaseServerClient } from "@/lib/database/supabaseServerClient";
import { downloadPublicMenuPhoto } from "@/lib/menu/readPublicMenuLink";
import { importMenuPhotos, importScannedProductPhoto, importScannedMenuPhotos, type MenuPhotoBox } from "./importMenuPhotos";
import { menuImageVariantPath } from "./itemImages";
import { menuPhotoPdfParts } from "./menuPhotoPdf";

jest.mock("@/lib/database/supabaseServerClient", () => ({ createSupabaseServerClient: jest.fn() }));
jest.mock("@/lib/menu/readPublicMenuLink", () => ({ downloadPublicMenuPhoto: jest.fn() }));

jest.mock("@/lib/api/openAiFeatureKeys", () => ({ openAiFeatureKey: () => "test-only" }));

const upload = jest.fn();
const photo = (filename: string, names: string[], area = 10_000) =>
    ({ url: "https://images.example.test/" + filename, names, area });
const item = (name: string) => ({ name, image_path: null as string | null });

beforeEach(() => {
    jest.resetAllMocks();
    (createSupabaseServerClient as jest.Mock).mockReturnValue({
        storage: {
            from: (bucket: string) => {
                expect(bucket).toBe("menu-images");
                return { upload };
            },
        },
    });
    upload.mockResolvedValue({ error: null });
});

it("stores a normalized WebP photo once for products sharing the source image", async () => {
    const image = await sharp({ create: { width: 1200, height: 800, channels: 3, background: "#802808" } })
        .png().toBuffer();
    (downloadPublicMenuPhoto as jest.Mock).mockResolvedValue(image);
    const items = [item("Guaraná Lata"), item("Guaraná Zero"), item("Água"), item("Outro"), item("Outro")];
    await importMenuPhotos("test-restaurant", items, [
        photo("small.jpg", ["Guaraná Lata"], 1500),
        photo("large.jpg", ["Guarana Lata", "Guaraná Zero"]),
        photo("logo.jpg", ["Logo da loja"]),
        photo("ambiguous.jpg", ["Outro"]),
    ]);

    expect(downloadPublicMenuPhoto).toHaveBeenCalledTimes(1);
    expect(downloadPublicMenuPhoto).toHaveBeenCalledWith("https://images.example.test/large.jpg", expect.any(AbortSignal));
    expect(upload).toHaveBeenCalledTimes(3);
    const [key, bytes, options] = upload.mock.calls[2];
    expect(key).toMatch(/^menu-images\/test-restaurant\/[0-9a-f]{64}-v3\.webp$/);
    expect(await sharp(bytes).metadata()).toMatchObject({ format: "webp", width: 533, height: 533 });
    expect(options).toMatchObject({ contentType: "image/webp", upsert: false });
    for (const size of [160, 480] as const) {
        const variant = upload.mock.calls.find(([path]) => path === menuImageVariantPath(key, size));
        expect(variant).toBeDefined();
        expect(await sharp(variant![1]).metadata()).toMatchObject({ width: size, height: size, format: "webp" });
    }
    expect(items.map(product => product.image_path)).toEqual([key, key, null, null, null]);
});

it.each(["image/jpeg", "application/pdf"])("stores the centered square of %s as the product photo", async mimeType => {
    const jpeg = await sharp({ create: { width: 900, height: 600, channels: 3, background: "#802808" } })
        .jpeg().toBuffer();
    const { before, after } = menuPhotoPdfParts(900, 600, jpeg.length);
    const source = mimeType === "application/pdf"
        ? Buffer.concat([Buffer.from(before), jpeg, Buffer.from(after)]) : jpeg;

    const path = await importScannedProductPhoto("test-restaurant", source, mimeType);

    expect(path).toMatch(/^menu-images\/test-restaurant\/[0-9a-f]{64}-v3\.webp$/);
    expect(upload).toHaveBeenCalledTimes(3);
    const [key, bytes] = upload.mock.calls[2];
    expect(key).toBe(path);
    expect(await sharp(bytes).metadata()).toMatchObject({ format: "webp", width: mimeType === "application/pdf" ? 532 : 533, height: mimeType === "application/pdf" ? 532 : 533 });
});

it("prepares four different standalone photo PDFs concurrently without mixing their images", async () => {
    const colors = ["#802808", "#128020", "#204080", "#b09020"];
    const sources = await Promise.all(colors.map(async background => {
        const jpeg = await sharp({ create: { width: 900, height: 600, channels: 3, background } }).jpeg().toBuffer();
        const { before, after } = menuPhotoPdfParts(900, 600, jpeg.length);
        return Buffer.concat([Buffer.from(before), jpeg, Buffer.from(after)]);
    }));

    const paths = await Promise.all(sources.map(source =>
        importScannedProductPhoto("test-restaurant", source, "application/pdf")));

    expect(new Set(paths).size).toBe(4);
    expect(upload).toHaveBeenCalledTimes(12);
    for (const [index, path] of paths.entries()) {
        const saved = upload.mock.calls.find(([key]) => key === path);
        expect(saved).toBeDefined();
        const pixel = await sharp(saved![1]).extract({ left: 266, top: 266, width: 1, height: 1 }).removeAlpha().raw().toBuffer();
        const expected = Buffer.from(colors[index].slice(1), "hex");
        expect([...pixel].every((value, channel) => Math.abs(value - expected[channel]) < 10)).toBe(true);
    }
});

it("keeps an item without a corrupt photo and reuses an existing identical photo", async () => {
    const image = await sharp({ create: { width: 80, height: 80, channels: 3, background: "#0080aa" } })
        .png().toBuffer();
    (downloadPublicMenuPhoto as jest.Mock).mockImplementation(async (url: string) =>
        url.endsWith("bad.jpg") ? Buffer.from("not an image") : image);
    upload.mockResolvedValue({ error: { statusCode: "409" } });
    const items = [item("Café"), item("Suco")];

    await importMenuPhotos("test-restaurant", items, [
        photo("bad.jpg", ["Café"]),
        photo("suco.jpg", ["Suco"]),
    ]);

    expect(upload).toHaveBeenCalledTimes(3);
    expect(items[0].image_path).toBeNull();
    expect(items[1].image_path).toBe(upload.mock.calls[2][0]);
});

// A small, deterministic two-page PDF with separate colored product regions.
// PDF coordinates are bottom-up; the crop protocol is top-down.
function twoPageMenuPdf() {
    const streams = ["1 0 0 rg 0 50 50 50 re f\n0 1 0 rg 50 0 50 50 re f\n",
        "0 0 1 rg 0 50 50 50 re f\n1 1 0 rg 50 0 50 50 re f\n"];
    const objects = [
        "<< /Type /Catalog /Pages 2 0 R >>",
        "<< /Type /Pages /Kids [3 0 R 5 0 R] /Count 2 >>",
        "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 100 100] /Resources << >> /Contents 4 0 R >>",
        "<< /Length " + streams[0].length + " >>\nstream\n" + streams[0] + "endstream",
        "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 100 100] /Resources << >> /Contents 6 0 R >>",
        "<< /Length " + streams[1].length + " >>\nstream\n" + streams[1] + "endstream",
    ];
    let pdf = "%PDF-1.4\n";
    const offsets = objects.map((object, i) => {
        const offset = pdf.length;
        pdf += (i + 1) + " 0 obj\n" + object + "\nendobj\n";
        return offset;
    });
    const xref = pdf.length;
    pdf += "xref\n0 7\n0000000000 65535 f \n" +
        offsets.map(offset => String(offset).padStart(10, "0") + " 00000 n \n").join("") +
        "trailer\n<< /Size 7 /Root 1 0 R >>\nstartxref\n" + xref + "\n%%EOF\n";
    return Buffer.from(pdf);
}

const cropItem = (name: string, box: MenuPhotoBox) => ({
    ...item(name), menu_photo_box: box, product_photo_source_index: null,
});
async function savedColor(path: string | null) {
    expect(path).not.toBeNull();
    const saved = upload.mock.calls.find(([key]) => key === path)!;
    const { width, height } = await sharp(saved[1]).metadata();
    const pixel = await sharp(saved[1]).extract({ left: Math.floor(width! / 2), top: Math.floor(height! / 2), width: 1, height: 1 }).removeAlpha().raw().toBuffer();
    return [...pixel].map(value => value > 128 ? 255 : 0);
}

it("crops the right region of each page of a full menu PDF, downloading it once", async () => {
    const bytes = twoPageMenuPdf();
    const load = jest.fn(async () => ({ bytes: Uint8Array.from(bytes).buffer, mimeType: "application/pdf" }));
    const items = [
        cropItem("Red", [1, 1, 50, 50, 450, 450]),
        cropItem("Green", [1, 1, 550, 550, 950, 950]),
        cropItem("Blue", [1, 2, 50, 50, 450, 450]),
        cropItem("Invalid page", [1, 3, 50, 50, 450, 450]),
        cropItem("Invalid source", [2, 1, 50, 50, 450, 450]),
    ];
    await importScannedMenuPhotos("test-restaurant", items, ["owned.pdf"], load);
    expect(load).toHaveBeenCalledTimes(1);
    expect(await savedColor(items[0].image_path)).toEqual([255, 0, 0]);
    expect(await savedColor(items[1].image_path)).toEqual([0, 255, 0]);
    expect(await savedColor(items[2].image_path)).toEqual([0, 0, 255]);
    expect(items.slice(3).map(product => product.image_path)).toEqual([null, null]);
    expect(upload).toHaveBeenCalledTimes(9);
});

it("crops a menu image and skips overlapping, standalone and invalid-page claims", async () => {
    const left = await sharp({ create: { width: 200, height: 400, channels: 3, background: "#ff0000" } }).png().toBuffer();
    const bytes = await sharp({ create: { width: 400, height: 400, channels: 3, background: "#0000ff" } })
        .composite([{ input: left, left: 0, top: 0 }]).png().toBuffer();
    const load = jest.fn(async () => ({ bytes: Uint8Array.from(bytes).buffer, mimeType: "image/png" }));
    const items = [
        cropItem("Blue", [1, 1, 550, 50, 950, 950]),
        cropItem("Ambiguous A", [1, 1, 50, 50, 450, 950]),
        cropItem("Ambiguous B", [1, 1, 60, 60, 440, 940]),
        cropItem("Invalid page", [1, 2, 50, 50, 450, 450]),
        { ...cropItem("Standalone", [2, 1, 50, 50, 450, 450]), product_photo_source_index: 2 },
        cropItem("Conflicting standalone source", [2, 1, 550, 50, 950, 950]),
    ];
    await importScannedMenuPhotos("test-restaurant", items, ["owned.png", "standalone.png"], load);
    expect(load).toHaveBeenCalledTimes(1);
    expect(await savedColor(items[0].image_path)).toEqual([0, 0, 255]);
    expect(items.slice(1).map(product => product.image_path)).toEqual([null, null, null, null, null]);
    expect(upload).toHaveBeenCalledTimes(3);
});

it("shares a single exact crop across named variants, but not unrelated products", async () => {
    const bytes = await sharp({ create: { width: 400, height: 400, channels: 3, background: "#ff0000" } }).png().toBuffer();
    const load = jest.fn(async () => ({ bytes: Uint8Array.from(bytes).buffer, mimeType: "image/png" }));
    const items = [
        cropItem("Clássico — Salsicha", [1, 1, 50, 50, 450, 450]),
        cropItem("Clássico — Linguiça", [1, 1, 50, 50, 450, 450]),
        cropItem("Pizza", [1, 1, 550, 550, 950, 950]),
        cropItem("Suco", [1, 1, 550, 550, 950, 950]),
    ];
    await importScannedMenuPhotos("test-restaurant", items, ["owned.png"], load);
    expect(items[0].image_path).not.toBeNull();
    expect(items[1].image_path).toBe(items[0].image_path);
    expect(items.slice(2).map(product => product.image_path)).toEqual([null, null]);
    expect(upload).toHaveBeenCalledTimes(3);
});

it("preserves the entire wide crop in a square and streams each saved photo from a wrapped JPEG", async () => {
    const red = await sharp({ create: { width: 400, height: 80, channels: 3, background: "#ff0000" } }).png().toBuffer();
    const jpeg = await sharp({ create: { width: 400, height: 400, channels: 3, background: "#0000ff" } })
        .composite([{ input: red, left: 0, top: 160 }]).jpeg({ quality: 100 }).toBuffer();
    const { before, after } = menuPhotoPdfParts(400, 400, jpeg.length);
    const bytes = Buffer.concat([Buffer.from(before), jpeg, Buffer.from(after)]);
    const items = [cropItem("Wide", [1, 1, 0, 400, 1000, 600])];
    const onPhoto = jest.fn();
    await importScannedMenuPhotos("test-restaurant", items, ["wrapped.pdf"],
        async () => ({ bytes: Uint8Array.from(bytes).buffer, mimeType: "application/pdf" }), { onPhoto });
    expect(onPhoto).toHaveBeenCalledWith(items[0], items[0].image_path);
    const saved = upload.mock.calls.find(([key]) => key === items[0].image_path)![1];
    expect(await sharp(saved).metadata()).toMatchObject({ width: 400, height: 400, hasAlpha: true });
    const pixels = await sharp(saved).ensureAlpha().raw().toBuffer();
    expect(pixels[3]).toBe(0);
    for (const x of [4, 395]) {
        const i = (200 * 400 + x) * 4;
        expect(pixels[i]).toBeGreaterThan(220);
        expect(pixels[i + 3]).toBe(255);
    }
});

it("shares crop, standalone and link previews without writing to restaurant storage", async () => {
    const image = await sharp({ create: { width: 240, height: 200, channels: 3, background: "#ce540a" } }).png().toBuffer();
    const write = jest.fn(async (webp: Buffer) => "data:image/webp;base64," + webp.toString("base64"));
    const crop = { ...item("Açaí"), menu_photo_box: [1, 1, 100, 100, 800, 800] as MenuPhotoBox, product_photo_source_index: null };
    await importScannedMenuPhotos(write, [crop], ["0"], async () => ({
        bytes: new Uint8Array(image).buffer, mimeType: "image/png",
    }));
    expect(crop.image_path).toMatch(/^data:image\/webp;base64,UklGR/);
    expect(await importScannedProductPhoto(write, image, "image/png")).toMatch(/^data:image\/webp;base64,UklGR/);
    (downloadPublicMenuPhoto as jest.Mock).mockResolvedValue(image);
    const drink = item("Suco");
    await importMenuPhotos(write, [drink], [photo("suco.jpg", ["Suco"])]);
    expect(drink.image_path).toMatch(/^data:image\/webp;base64,UklGR/);
    expect(write).toHaveBeenCalledTimes(3);
    expect(createSupabaseServerClient).not.toHaveBeenCalled();
    expect(upload).not.toHaveBeenCalled();
});


it("returns a real WebP crop for guest review and preserves it through the local draft", async () => {
    const { guestMenuScan } = await import("./guestMenuScan");
    const { guestMenuDraft } = await import("./guestMenuDraft");
    const { openAiFeatureKey } = await import("@/lib/api/openAiFeatureKeys");
    const source = await sharp({ create: { width: 240, height: 240, channels: 3, background: "#f14400" } }).png().toBuffer();
    const body = new FormData();
    body.set("files", new Blob([new Uint8Array(source)], { type: "image/png" }), "menu.png");
    const request = new Request("https://example.test/api/scan-menu", { method: "POST", body,
        headers: { "content-length": "2048", origin: "https://example.test", host: "example.test" } });
    expect(openAiFeatureKey("menuScan")).toBeTruthy();
    const response = await guestMenuScan(request, async () => ({ items: [{
        name: "Açaí", price_cents: 1500, category_name: "Sobremesas", description: null,
        image_path: null, menu_photo_box: [1, 1, 100, 100, 800, 800], product_photo_source_index: null,
        is_pizza_flavor: false, pizza_sizes: [], pizza_crusts: [],
    }] }));
    expect(response.status).toBe(200);
    const draft = await response.json();
    const [product] = guestMenuDraft(draft.items).items;
    expect(product.preview_photo).toMatch(/^data:image\/webp;base64,UklGR/);
    expect(product.image_path).toBeNull();
    expect(guestMenuDraft([{ ...product, preview_photo: "https://example.test/not-a-preview" }]).items[0].preview_photo).toBeUndefined();
    expect(createSupabaseServerClient).not.toHaveBeenCalled();
    expect(upload).not.toHaveBeenCalled();
});
