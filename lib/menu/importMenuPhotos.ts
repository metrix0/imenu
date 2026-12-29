import { createHash } from "node:crypto";
import { menuPhotoPdfParts } from "@/lib/menu/menuPhotoPdf";
import sharp from "sharp";
import { MENU_IMAGE_MAX_DIMENSION, menuImageVariantPath } from "@/lib/menu/itemImages";
import { compressProductImage, productImageVariants } from "@/lib/menu/compressProductImage";
import { createSupabaseServerClient } from "@/lib/database/supabaseServerClient";
import { downloadPublicMenuPhoto, type MenuPhoto } from "@/lib/menu/readPublicMenuLink";

const MAX_PHOTOS = 100;
const PHOTO_WORKERS = 6;
const PHOTO_BATCH_TIMEOUT_MS = 22_000;
const PHOTO_DOWNLOAD_TIMEOUT_MS = 6000;

const normalizeName = (name: string) => name.normalize("NFD").replace(/\p{M}/gu, "")
    .replace(/[^\p{L}\p{N}]+/gu, " ").trim().toLowerCase();

function menuPhotoStorage(signal: AbortSignal) {
    return createSupabaseServerClient((input, init) => fetch(input, { ...init, signal }))
        .storage.from("menu-images");
}

async function storeMenuPhoto(
    storage: ReturnType<typeof menuPhotoStorage>, restaurantId: string, image: Buffer,
): Promise<string> {
    const hash = createHash("sha256").update(image).digest("hex");
    const path = `menu-images/${restaurantId}/${hash}-v3.webp`;
    async function upload(key: string, bytes: Buffer) {
        const { error } = await storage.upload(key, bytes, {
            upsert: false,
            contentType: "image/webp",
            cacheControl: "31536000",
        });
        if (error && !("statusCode" in error && String(error.statusCode) === "409") &&
            !("status" in error && error.status === 409)) throw error;
    }
    const variants = await productImageVariants(image);
    await Promise.all(variants.map(({ size, bytes }) => upload(menuImageVariantPath(path, size), bytes)));
    await upload(path, image);
    return path;
}

// Public scans supply an in-memory writer. Only an owner import has a storage destination.
type PhotoTarget = string | ((image: Buffer) => Promise<string>);

function photoWriter(target: PhotoTarget, signal: AbortSignal) {
    if (typeof target === "function") return target;
    const storage = menuPhotoStorage(signal);
    return (image: Buffer) => storeMenuPhoto(storage, target, image);
}

function optimizeMenuPhoto(bytes: Buffer) {
    return compressProductImage(sharp(bytes, { limitInputPixels: 40_000_000 }));
}

async function renderSinglePhotoPdf(bytes: Buffer): Promise<Buffer> {
    const { PDFiumLibrary } = await import("@hyzyla/pdfium");
    const library = await PDFiumLibrary.init();
    try {
        const document = await library.loadDocument(bytes);
        try {
            if (document.getPageCount() !== 1) throw new Error("Envie um PDF de uma única página para usar a foto no produto.");
            const page = document.getPage(0);
            const { originalWidth, originalHeight } = page.getOriginalSize();
            const longestSide = Math.max(originalWidth, originalHeight);
            if (!Number.isFinite(longestSide) || longestSide <= 0) throw new Error("Tamanho da página do PDF inválido.");
            const scale = MENU_IMAGE_MAX_DIMENSION / longestSide;
            const { data, width, height } = await page.render({ scale, colorSpace: "RGBA" });
            return await compressProductImage(sharp(data, { raw: { width, height, channels: 4 } }));
        } finally {
            document.destroy();
        }
    } finally {
        library.destroy();
    }
}

export async function importScannedProductPhoto(target: PhotoTarget, bytes: Buffer, mimeType: string) {
    const image = await (mimeType === "application/pdf" ? renderSinglePhotoPdf(bytes) : optimizeMenuPhoto(bytes));
    return photoWriter(target, AbortSignal.timeout(PHOTO_DOWNLOAD_TIMEOUT_MS))(image);
}

// Coordinates are normalized to the displayed page, with one-based source/page indices.
export type MenuPhotoBox = [number, number, number, number, number, number];
type CropItem = {
    name: string;
    image_path: string | null;
    menu_photo_box: MenuPhotoBox | null;
    product_photo_source_index: number | null;
};
type CropJob = { items: CropItem[]; box: MenuPhotoBox };
const MENU_CROP_RENDER_DIMENSION = 3200;

// Uploaded photos are wrapped in a deterministic PDF; use the original JPEG
// directly instead of rasterizing/upscaling the page with PDFium.
function wrappedMenuJpeg(bytes: Buffer): Buffer | null {
    const prefix = bytes.subarray(0, 1024).toString("latin1");
    const match = prefix.match(/\/Subtype \/Image \/Width (\d+) \/Height (\d+) \/ColorSpace \/DeviceRGB \/BitsPerComponent 8 \/Filter \/DCTDecode \/Length (\d+) >>\nstream\n/);
    if (!match) return null;
    const [width, height, length] = match.slice(1).map(Number);
    if (![width, height, length].every(Number.isSafeInteger) || width < 1 || height < 1 || length < 4 ||
        width * height > 40_000_000 || length > bytes.length) return null;
    const { before, after } = menuPhotoPdfParts(width, height, length);
    if (!prefix.startsWith(before) || bytes.length !== before.length + length + after.length ||
        bytes.subarray(before.length + length).toString("latin1") !== after) return null;
    const jpeg = bytes.subarray(before.length, before.length + length);
    return jpeg.readUInt16BE(0) === 0xffd8 && jpeg.readUInt16BE(jpeg.length - 2) === 0xffd9 ? jpeg : null;
}

// Product images are displayed as squares. Pad the selected rectangle instead
// of running it through the ordinary center crop, which can cut off the food.
async function compressMenuCrop(image: sharp.Sharp): Promise<Buffer> {
    const { data, info } = await image.resize(MENU_IMAGE_MAX_DIMENSION, MENU_IMAGE_MAX_DIMENSION, { fit: "inside", withoutEnlargement: true })
        .ensureAlpha().raw().toBuffer({ resolveWithObject: true });
    const side = Math.max(info.width, info.height);
    const left = Math.floor((side - info.width) / 2), top = Math.floor((side - info.height) / 2);
    return sharp(data, { raw: { width: info.width, height: info.height, channels: info.channels } })
        .extend({ left, right: side - info.width - left, top, bottom: side - info.height - top,
            background: { r: 0, g: 0, b: 0, alpha: 0 } })
        .webp({ quality: 80, effort: 3 }).toBuffer();
}

function overlappingPhotos(a: MenuPhotoBox, b: MenuPhotoBox) {
    if (a[1] !== b[1]) return false;
    const intersection = Math.max(0, Math.min(a[4], b[4]) - Math.max(a[2], b[2])) *
        Math.max(0, Math.min(a[5], b[5]) - Math.max(a[3], b[3]));
    return intersection >= 0.8 * Math.min((a[4] - a[2]) * (a[5] - a[3]), (b[4] - b[2]) * (b[5] - b[3]));
}

// Only the caller's verified, owned upload URLs may be fetched. Render each
// relevant PDF page once and retain only one bounded page bitmap at a time per source.
export async function importScannedMenuPhotos(
    target: PhotoTarget, items: CropItem[], sourceUrls: string[],
    loadSource: (url: string, signal: AbortSignal) => Promise<{ bytes: ArrayBuffer; mimeType: string }>,
    options?: { signal?: AbortSignal; onPhoto?: (item: CropItem, path: string) => void },
) {
    const standaloneUrls = new Set(items.flatMap(item => {
        const index = item.product_photo_source_index;
        return index !== null && sourceUrls[index - 1] ? [sourceUrls[index - 1]] : [];
    }));
    const groups = new Map<string, CropJob[]>();
    for (const item of items) {
        const box = item.menu_photo_box;
        if (!box || item.image_path || item.product_photo_source_index !== null) continue;
        const url = sourceUrls[box[0] - 1];
        if (!url || standaloneUrls.has(url)) continue;
        const group = groups.get(url) ?? [];
        group.push({ items: [item], box });
        groups.set(url, group);
    }
    if (!groups.size) return;

    // Exact matching boxes may be shared only by variants of the same named
    // product. Other overlapping claims remain ambiguous and are discarded.
    let remaining = MAX_PHOTOS;
    for (const [url, group] of groups) {
        const byBox = new Map<string, CropJob>();
        for (const job of group) {
            const key = job.box.slice(1).join(",");
            const existing = byBox.get(key);
            if (existing) existing.items.push(...job.items);
            else byBox.set(key, job);
        }
        const variantBase = (name: string) => {
            const parts = name.split(/\s+[—–-]\s+/);
            return parts.length > 1 ? normalizeName(parts[0]) : "";
        };
        const combined = [...byBox.values()];
        const unique = combined.filter((job, i) => {
            const base = variantBase(job.items[0].name);
            if (job.items.length > 1 && (!base || !job.items.every(item => variantBase(item.name) === base) ||
                new Set(job.items.map(item => normalizeName(item.name))).size !== job.items.length)) return false;
            return !combined.some((other, j) => i !== j && overlappingPhotos(job.box, other.box));
        }).slice(0, remaining);
        remaining -= unique.length;
        if (unique.length) groups.set(url, unique);
        else groups.delete(url);
    }
    if (!groups.size) return;

    const deadline = AbortSignal.timeout(PHOTO_BATCH_TIMEOUT_MS);
    const batch = options?.signal ? AbortSignal.any([deadline, options.signal]) : deadline;
    const writePhoto = photoWriter(target, batch);
    let failed = 0;
    async function savePage(data: Buffer | Uint8Array, width: number, height: number, jobs: CropJob[]) {
        for (let i = 0; i < jobs.length && !batch.aborted; i += 4) {
            await Promise.all(jobs.slice(i, i + 4).map(async ({ items, box }) => {
                const [, , x1, y1, x2, y2] = box;
                const left = Math.floor(x1 * width / 1000), top = Math.floor(y1 * height / 1000);
                const cropWidth = Math.ceil(x2 * width / 1000) - left;
                const cropHeight = Math.ceil(y2 * height / 1000) - top;
                if (cropWidth < 32 || cropHeight < 32) return;
                try {
                    const image = await compressMenuCrop(sharp(data, { raw: { width, height, channels: 4 } })
                        .extract({ left, top, width: cropWidth, height: cropHeight }));
                    if (!batch.aborted) {
                        const path = await writePhoto(image);
                        for (const item of items) {
                            item.image_path = path;
                            options?.onPhoto?.(item, path);
                        }
                    }
                } catch {
                    failed++;
                }
            }));
        }
    }
    const sources = groups.entries();
    async function processSources() {
        for (const [url, jobs] of sources) {
            if (batch.aborted) return;
            try {
                const { bytes, mimeType } = await loadSource(url, AbortSignal.any([batch, AbortSignal.timeout(PHOTO_DOWNLOAD_TIMEOUT_MS)]));
                if (batch.aborted) return;
                const source = Buffer.from(bytes);
                const wrappedJpeg = mimeType === "application/pdf" ? wrappedMenuJpeg(source) : null;
                if (mimeType !== "application/pdf" || wrappedJpeg) {
                    const firstPageJobs = jobs.filter(job => job.box[1] === 1);
                    if (!firstPageJobs.length) continue;
                    const { data, info } = await sharp(wrappedJpeg ?? source, { limitInputPixels: 40_000_000 })
                        .autoOrient().resize(MENU_CROP_RENDER_DIMENSION, MENU_CROP_RENDER_DIMENSION,
                            { fit: "inside", withoutEnlargement: true })
                        .toColourspace("srgb").ensureAlpha().raw().toBuffer({ resolveWithObject: true });
                    await savePage(data, info.width, info.height, firstPageJobs);
                    continue;
                }
                const { PDFiumLibrary } = await import("@hyzyla/pdfium");
                const library = await PDFiumLibrary.init();
                try {
                    const document = await library.loadDocument(source);
                    try {
                        const pages = new Map<number, CropJob[]>();
                        for (const job of jobs) {
                            const pageNumber = job.box[1];
                            if (pageNumber > document.getPageCount()) continue;
                            const pageJobs = pages.get(pageNumber) ?? [];
                            pageJobs.push(job);
                            pages.set(pageNumber, pageJobs);
                        }
                        for (const [pageNumber, pageJobs] of pages) {
                            if (batch.aborted) break;
                            try {
                                const page = document.getPage(pageNumber - 1);
                                const { originalWidth, originalHeight } = page.getOriginalSize();
                                const longestSide = Math.max(originalWidth, originalHeight);
                                if (!Number.isFinite(longestSide) || longestSide <= 0) continue;
                                const { data, width, height } = await page.render({
                                    scale: MENU_CROP_RENDER_DIMENSION / longestSide, colorSpace: "RGBA",
                                });
                                await savePage(data, width, height, pageJobs);
                            } catch {
                                failed++;
                            }
                        }
                    } finally {
                        document.destroy();
                    }
                } finally {
                    library.destroy();
                }
            } catch {
                failed++;
            }
        }
    }
    await Promise.all(Array.from({ length: Math.min(2, groups.size) }, processSources));
    if (failed || batch.aborted) console.warn("[SCAN_MENU] Algumas fotos recortadas do cardápio não puderam ser copiadas.");
}

export async function importMenuPhotos(
    target: PhotoTarget,
    items: { name: string; image_path: string | null }[],
    photos: MenuPhoto[]
) {
    const photosByName = new Map<string, MenuPhoto>();
    for (const photo of photos) {
        for (const name of photo.names) {
            const key = normalizeName(name);
            const previous = photosByName.get(key);
            if (key && (!previous || previous.area < photo.area)) photosByName.set(key, photo);
        }
    }

    const nameCounts = new Map<string, number>();
    for (const item of items) {
        const key = normalizeName(item.name);
        nameCounts.set(key, (nameCounts.get(key) ?? 0) + 1);
    }
    const itemsByUrl = new Map<string, typeof items>();
    for (const item of items) {
        const key = normalizeName(item.name);
        const photo = photosByName.get(key);
        if (!photo || nameCounts.get(key) !== 1) continue;
        const linkedItems = itemsByUrl.get(photo.url);
        if (linkedItems) linkedItems.push(item);
        else if (itemsByUrl.size < MAX_PHOTOS) itemsByUrl.set(photo.url, [item]);
    }
    if (!itemsByUrl.size) return;

    const jobs = itemsByUrl.entries();
    const batch = AbortSignal.timeout(PHOTO_BATCH_TIMEOUT_MS);
    const writePhoto = photoWriter(target, batch);
    let failed = 0;

    async function savePhotos() {
        for (const [url, linkedItems] of jobs) {
            if (batch.aborted) return;
            try {
                const signal = AbortSignal.any([batch, AbortSignal.timeout(PHOTO_DOWNLOAD_TIMEOUT_MS)]);
                const bytes = await downloadPublicMenuPhoto(url, signal);
                const image = await optimizeMenuPhoto(bytes);
                if (batch.aborted) return;
                const path = await writePhoto(image);

                for (const item of linkedItems) item.image_path = path;
            } catch {
                failed++;
            }
        }
    }

    await Promise.all(Array.from({ length: Math.min(PHOTO_WORKERS, itemsByUrl.size) }, savePhotos));
    if (failed || batch.aborted) console.warn("[SCAN_MENU] Algumas fotos do cardápio não puderam ser copiadas.");
}
