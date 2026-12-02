import sharp from "sharp";
import { getCenteredMenuImageCrop, MENU_IMAGE_MAX_DIMENSION, MENU_IMAGE_VARIANT_SIZES } from "./itemImages";

// Limit the longest side first, then crop the center without enlarging the short side.
export async function compressProductImage(image: sharp.Sharp): Promise<Buffer> {
    const { data, info } = await image.rotate()
        .resize(MENU_IMAGE_MAX_DIMENSION, MENU_IMAGE_MAX_DIMENSION, { fit: "inside", withoutEnlargement: true })
        .raw().toBuffer({ resolveWithObject: true });
    const { left, top, size } = getCenteredMenuImageCrop(info.width, info.height);

    return sharp(data, { raw: { width: info.width, height: info.height, channels: info.channels } })
        .extract({ left, top, width: size, height: size })
        .webp({ quality: 80 }).toBuffer();
}

export async function productImageVariants(master: Buffer) {
    return Promise.all(MENU_IMAGE_VARIANT_SIZES.map(async size => ({
        size,
        bytes: await sharp(master).resize(size, size, { fit: "inside", withoutEnlargement: true })
            .webp({ quality: 80 }).toBuffer(),
    })));
}
