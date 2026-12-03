import sharp from "sharp";
import { menuImageMasterPath, menuImageVariantPath, menuImageVariantUrl } from "./itemImages";
import { compressProductImage, productImageVariants } from "./compressProductImage";

it.each([[1600, 1200, 600], [1200, 1600, 600], [1600, 1600, 800], [300, 200, 200], [1, 1000, 1]])(
    "limits %ix%i by its longest side and stores a centered %ipx square",
    async (width, height, size) => {
        const image = sharp({ create: { width, height, channels: 3, background: "#a06020" } });
        const result = await compressProductImage(image);
        expect(await sharp(result).metadata()).toMatchObject({ format: "webp", width: size, height: size });
    }
);

it("removes both outer edges without cutting the center", async () => {
    const raw = Buffer.alloc(1200 * 600 * 3);
    for (let y = 0; y < 600; y++) {
        for (let x = 0; x < 1200; x++) {
            const i = (y * 1200 + x) * 3;
            raw[i + (x >= 300 && x < 900 ? 1 : 0)] = 255;
        }
    }
    const result = await compressProductImage(sharp(raw, { raw: { width: 1200, height: 600, channels: 3 } }));
    const { data, info } = await sharp(result).raw().toBuffer({ resolveWithObject: true });
    expect(info.width).toBe(400);
    expect(info.height).toBe(400);
    const center = (200 * info.width + 200) * info.channels;
    expect(data[center + 1]).toBeGreaterThan(230);
    expect(data[center]).toBeLessThan(25);
    const edge = (200 * info.width + 10) * info.channels;
    expect(data[edge + 1]).toBeGreaterThan(230);
    expect(data[edge]).toBeLessThan(25);
});

it.each([800, 200, 80])("generates variants without enlargement for %ipx master", async dimension => {
    const master = await sharp({create:{width:dimension,height:dimension,channels:3,background:"red"}}).webp().toBuffer();
    const variants = await productImageVariants(master);
    for (const {size, bytes} of variants) expect(await sharp(bytes).metadata()).toMatchObject({width:Math.min(size,dimension),height:Math.min(size,dimension)});
});
it("preserves legacy paths and maps variant references back to the master", () => {
    const master = "menu-images/r/file-v3.webp";
    const base = "https://example.com/storage/v1/object/public/menu-images/";
    expect(menuImageVariantPath("menu-images/r/legacy.webp",160)).toBe("menu-images/r/legacy.webp");
    expect(menuImageVariantUrl(base + master,480)).toBe(base + menuImageVariantPath(master,480));
    expect(menuImageMasterPath(menuImageVariantPath(master,160))).toBe(master);
    expect(menuImageVariantUrl("/images/menu-examples/pizza.webp",480)).toBe("/images/menu-examples/pizza.webp");
});
