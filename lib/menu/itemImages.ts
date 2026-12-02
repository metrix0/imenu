import type { SupabaseClient } from "@supabase/supabase-js";

export const MENU_IMAGE_MAX_DIMENSION = 800;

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
