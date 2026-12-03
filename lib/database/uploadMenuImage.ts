// lib/uploadMenuImage.ts
import { supabase } from "@/lib/database/supabaseClient";
import { getCenteredMenuImageCrop, MENU_GALLERY_IMAGE_PREFIX, MENU_IMAGE_MAX_DIMENSION, MENU_IMAGE_PREFIX, MENU_IMAGE_VARIANT_SIZES, menuImageVariantPath } from "@/lib/menu/itemImages";

async function compressMenuImage(file: File): Promise<HTMLCanvasElement> {
    const imageBitmap = await createImageBitmap(file);

    const maxSize = MENU_IMAGE_MAX_DIMENSION;
    const scale = Math.min(
        maxSize / imageBitmap.width,
        maxSize / imageBitmap.height,
        1
    );

    const width = Math.max(1, Math.round(imageBitmap.width * scale));
    const height = Math.max(1, Math.round(imageBitmap.height * scale));
    const { left, top, size } = getCenteredMenuImageCrop(width, height);

    const canvas = document.createElement("canvas");
    canvas.width = size;
    canvas.height = size;

    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("Could not create canvas context");

    ctx.drawImage(imageBitmap, -left, -top, width, height);
    imageBitmap.close();

    return canvas;
}

function encodeMenuImage(canvas: HTMLCanvasElement, mime: string): Promise<Blob> {
    return new Promise((resolve, reject) => {
        canvas.toBlob(
            (blob) => {
                if (blob?.type === mime) {
                    resolve(blob);
                    return;
                }

                // Browsers without WebP encoding can silently return PNG.
                // Use JPEG instead, filling transparency with white.
                const ctx = canvas.getContext("2d");
                if (!ctx) { reject(new Error("Could not create canvas context")); return; }
                ctx.globalCompositeOperation = "destination-over";
                ctx.fillStyle = "#fff";
                ctx.fillRect(0, 0, canvas.width, canvas.height);

                canvas.toBlob(
                    (jpegBlob) => {
                        if (jpegBlob?.type !== "image/jpeg") {
                            reject(new Error("Failed to convert image to a supported format"));
                            return;
                        }

                        resolve(jpegBlob);
                    },
                    "image/jpeg",
                    0.8
                );
            },
            mime,
            0.8
        );
    });
}

function sanitizeFileName(name: string): string {
    return name
        .replace(/\.[^/.]+$/, "")
        .toLowerCase()
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .replace(/[^a-z0-9-_]/g, "-")
        .replace(/-+/g, "-")
        .replace(/^-|-$/g, "");
}

export async function uploadMenuImage(
    file: File,
    restaurantId?: string | null,
    prefix: typeof MENU_IMAGE_PREFIX | typeof MENU_GALLERY_IMAGE_PREFIX = MENU_IMAGE_PREFIX,
): Promise<string> {
    const canvas = await compressMenuImage(file);
    const imageBlob = await encodeMenuImage(canvas, "image/webp");
    const variants = await Promise.all(MENU_IMAGE_VARIANT_SIZES.map(async size => {
        const small = document.createElement("canvas");
        small.width = small.height = Math.min(size, canvas.width);
        const ctx = small.getContext("2d");
        if (!ctx) throw new Error("Could not create canvas context");
        ctx.drawImage(canvas, 0, 0, small.width, small.height);
        const blob = await encodeMenuImage(small, imageBlob.type);
        if (blob.type !== imageBlob.type) throw new Error("Image variant format mismatch");
        return { size, blob };
    }));
    return storeMenuImage(imageBlob, variants, file.name, restaurantId, prefix);
}

async function storeMenuImage(
    imageBlob: Blob,
    variants: { size: typeof MENU_IMAGE_VARIANT_SIZES[number]; blob: Blob }[],
    name: string,
    restaurantId: string | null | undefined,
    prefix: string,
): Promise<string> {
    const extension = imageBlob.type === "image/webp" ? "webp" : imageBlob.type === "image/png" ? "png" : "jpg";
    const safeName = sanitizeFileName(name);

    // Identical uploads within a restaurant share a single Storage object.
    // Keep the previous unique-name behavior if the restaurant isn't known yet.
    const hasRestaurant = !!restaurantId && /^[0-9a-f-]{36}$/i.test(restaurantId);
    const digest = hasRestaurant
        ? await crypto.subtle.digest("SHA-256", await imageBlob.arrayBuffer())
        : null;
    const hash = digest
        ? Array.from(new Uint8Array(digest), (byte) =>
              byte.toString(16).padStart(2, "0")
          ).join("")
        : null;
    const key = hash
        ? `${prefix}/${restaurantId}/${hash}-v3.${extension}`
        : `${prefix}/${crypto.randomUUID()}-${safeName}-v3.${extension}`;

    async function upload(path: string, blob: Blob) {
        const { error } = await supabase.storage
            .from("menu-images")
            .upload(path, blob, {
                upsert: false,
                contentType: blob.type,
                cacheControl: "31536000",
            });
        if (error && !(hash && "statusCode" in error && String(error.statusCode) === "409")) throw error;
    }

    await Promise.all(variants.map(({ size, blob }) => upload(menuImageVariantPath(key, size), blob)));
    await upload(key, imageBlob);

    return key;
}

export async function copyCoverToGallery(path: string, restaurantId: string, itemId: string): Promise<string> {
    if (!path.startsWith(`${MENU_IMAGE_PREFIX}/`)) return path;
    const { data: { session } } = await supabase.auth.getSession();
    if (!session) throw new Error("Entre novamente para mover a foto principal.");

    const params = new URLSearchParams({ restaurantId, itemId });
    const response = await fetch(`/api/menu/item-media?${params}`, {
        method: "POST",
        headers: { Authorization: `Bearer ${session.access_token}`, "Content-Type": "application/json" },
        body: JSON.stringify({ path }),
    }).catch(() => null);
    const result = await response?.json().catch(() => null);
    if (!response?.ok || typeof result?.path !== "string") {
        throw new Error(result?.error || "Não foi possível mover a foto principal.");
    }
    return result.path;
}
