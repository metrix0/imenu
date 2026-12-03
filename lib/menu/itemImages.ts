import type { SupabaseClient } from "@supabase/supabase-js";

export const MENU_IMAGE_MAX_DIMENSION = 800;
export const MENU_IMAGE_VARIANT_SIZES = [160, 480] as const;
export type MenuImageVariantSize = typeof MENU_IMAGE_VARIANT_SIZES[number];
export const MENU_IMAGE_VARIANTS_PREFIX = "menu-image-variants";

export function hasMenuImageVariants(path: string) {
    return /-v3\.(webp|jpg)$/i.test(path);
}

export function menuImageVariantPath(path: string, size: MenuImageVariantSize): string {
    if (!hasMenuImageVariants(path)) return path;
    return MENU_IMAGE_VARIANTS_PREFIX + "/" + path.replace(/\.(webp|jpg)$/i, "-" + size + ".$1");
}

export function menuImageMasterPath(path: string): string {
    if (!path.startsWith(MENU_IMAGE_VARIANTS_PREFIX + "/")) return path;
    return path.slice(MENU_IMAGE_VARIANTS_PREFIX.length + 1).replace(/-v3-(160|480)\.(webp|jpg)$/i, "-v3.$2");
}

export function menuImageVariantUrl(url: string | null | undefined, size: MenuImageVariantSize): string | null {
    if (!url) return null;
    const marker = "/storage/v1/object/public/menu-images/";
    const index = url.indexOf(marker);
    if (index < 0) return url;
    const start = index + marker.length;
    return url.slice(0, start) + menuImageVariantPath(url.slice(start), size);
}

export function getCenteredMenuImageCrop(width: number, height: number) {
    const size = Math.min(width, height);
    return { left: Math.floor((width - size) / 2), top: Math.floor((height - size) / 2), size };
}

export const MENU_IMAGE_PREFIX = "menu-images";
export const MENU_GALLERY_IMAGE_PREFIX = "menu-gallery";

export const MENU_EXAMPLE_IMAGES = {
    cola: "/images/menu-examples/coca-cola-350ml.webp",
    pizza: "/images/menu-examples/pizza-de-exemplo.webp",
} as const;

export function isMenuExampleImage(path: string): boolean {
    return path === MENU_EXAMPLE_IMAGES.cola || path === MENU_EXAMPLE_IMAGES.pizza;
}

export function getMenuItemImageUrl(
    supabase: Pick<SupabaseClient, "storage">,
    path: string | null | undefined,
): string | null {
    if (!path) return null;
    if (isMenuExampleImage(path)) return path;
    return supabase.storage.from("menu-images").getPublicUrl(path).data.publicUrl;
}
