const menuScanMimeTypes = {
    pdf: "application/pdf",
    jpg: "image/jpeg",
    jpeg: "image/jpeg",
    png: "image/png",
    webp: "image/webp",
    gif: "image/gif",
} as const;

export const invalidMenuScanFileMessage = "Formato de arquivo não suportado. Envie imagens JPG, PNG, WebP, GIF ou PDF.";

export function menuScanMimeTypeFromName(name: string): string | undefined {
    const extension = /\.([a-z0-9]+)$/i.exec(name)?.[1].toLowerCase();
    return extension && Object.hasOwn(menuScanMimeTypes, extension)
        ? menuScanMimeTypes[extension as keyof typeof menuScanMimeTypes] : undefined;
}

export function isMenuScanMimeType(mime: string | null | undefined): boolean {
    return Object.values(menuScanMimeTypes).some(value => value === mime);
}

export class InvalidMenuScanFileError extends Error {
    constructor() {
        super(invalidMenuScanFileMessage);
    }
}
