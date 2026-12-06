import sharp from "sharp";
import { createSupabaseServerClient } from "@/lib/database/supabaseServerClient";
import { downloadPublicMenuPhoto } from "@/lib/menu/readPublicMenuLink";
import { importMenuPhotos, importScannedProductPhoto } from "./importMenuPhotos";
import { menuImageVariantPath } from "./itemImages";
import { menuPhotoPdfParts } from "./menuPhotoPdf";

jest.mock("@/lib/database/supabaseServerClient", () => ({ createSupabaseServerClient: jest.fn() }));
jest.mock("@/lib/menu/readPublicMenuLink", () => ({ downloadPublicMenuPhoto: jest.fn() }));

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
