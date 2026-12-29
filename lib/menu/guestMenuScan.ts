import type OpenAI from "openai";
import sharp from "sharp";
import { openAiFeatureKey } from "@/lib/api/openAiFeatureKeys";
import { guestMaxBytes, guestMaxPages, guestMenuDraft, getBlockedMenuLinkProvider } from "./guestMenuDraft";
import { importMenuPhotos, importScannedMenuPhotos, importScannedProductPhoto, type MenuPhotoBox } from "./importMenuPhotos";
import { MenuLinkError, readPublicMenuLink, type MenuPhoto } from "./readPublicMenuLink";
import { menuScanMimeTypeFromName } from "./scanFileFormats";

type Content = OpenAI.Responses.ResponseInputContent;
type PreviewItem = Parameters<typeof guestMenuDraft>[0][number] & {
    menu_photo_box: MenuPhotoBox | null;
    product_photo_source_index: number | null;
    image_path: string | null;
};
type Analyze = (key: string, files: Content[], text?: string) => Promise<{ items: PreviewItem[] }>;

async function previewPhotos(items: PreviewItem[], files: File[], photos: MenuPhoto[], signal: AbortSignal) {
    // Reserve room for the rest of the draft on large menus.
    const edge = items.length > 40 ? 192 : 400;
    const thumbnail = async (image: Buffer) => {
        const bytes = await sharp(image).resize(edge, edge, { fit: "inside", withoutEnlargement: true })
            .webp({ quality: 76 }).toBuffer();
        return "data:image/webp;base64," + bytes.toString("base64");
    };
    if (photos.length) {
        await importMenuPhotos(thumbnail, items, photos);
    } else if (files.length) {
        const sources = files.map((_, i) => String(i));
        if (items.some(item => item.menu_photo_box)) {
            await importScannedMenuPhotos(thumbnail, items, sources, async id => {
                const file = files[Number(id)];
                return { bytes: await file.arrayBuffer(), mimeType: menuScanMimeTypeFromName(file.name)! };
            }, { signal });
        }
        for (const [index, file] of files.entries()) {
            const matches = items.filter(item => item.product_photo_source_index === index + 1);
            if (signal.aborted || matches.length !== 1) continue;
            matches[0].image_path = await importScannedProductPhoto(
                thumbnail, Buffer.from(await file.arrayBuffer()), menuScanMimeTypeFromName(file.name)!,
            ).catch(() => null);
        }
    }
    for (const item of items) {
        if (item.image_path) item.preview_photo = item.image_path;
    }
}

// Local backstop for the anonymous tool. Do not consume the owner's scanner allowance.
const attempts = new Map<string, number[]>();
let pending = 0;
function reserve(request: Request) {
    const now = Date.now();
    let total = 0;
    for (const [ip, times] of attempts) {
        while (times.length && times[0] <= now - 3600_000) times.shift();
        if (!times.length) attempts.delete(ip);
        total += times.length;
    }
    const ip = request.headers.get("x-real-ip") || request.headers.get("x-forwarded-for")?.split(",")[0].trim() || "unknown";
    const recent = attempts.get(ip) ?? [];
    if (total >= 30 || pending >= 3 || recent.filter(t => t > now - 600_000).length >= 3) return false;
    attempts.set(ip, [...recent, now]);
    return true;
}

async function prepareFiles(files: File[]) {
    const content: Content[] = [];
    let pages = 0;
    for (const [index, file] of files.entries()) {
        const mime = menuScanMimeTypeFromName(file.name);
        if (!mime || !file.size) throw new Error("Formato inválido");
        const bytes = Buffer.from(await file.arrayBuffer());
        content.push({ type: "input_text", text: `Arquivo ${index + 1}:` });
        if (mime === "application/pdf") {
            if (!bytes.subarray(0, 5).equals(Buffer.from("%PDF-"))) throw new Error("PDF inválido");
            const { PDFiumLibrary } = await import("@hyzyla/pdfium");
            const library = await PDFiumLibrary.init();
            try {
                const pdf = await library.loadDocument(bytes);
                try {
                    const count = pdf.getPageCount();
                    if (count < 1) throw new Error("PDF vazio");
                    pages += count;
                } finally { pdf.destroy(); }
            } finally { library.destroy(); }
            content.push({ type: "input_file", filename: `menu-${index + 1}.pdf`, file_data: "data:application/pdf;base64," + bytes.toString("base64") });
        } else {
            const image = sharp(bytes, { limitInputPixels: 40_000_000 });
            const { format } = await image.metadata();
            if (!["jpeg", "png", "webp", "gif"].includes(format)) throw new Error("Imagem inválida");
            const jpg = await image.rotate().resize(2200, 2200, { fit: "inside", withoutEnlargement: true })
                .flatten({ background: "#fff" }).jpeg({ quality: 88 }).toBuffer();
            content.push({ type: "input_image", detail: "high", image_url: "data:image/jpeg;base64," + jpg.toString("base64") });
            pages++;
        }
        if (pages > guestMaxPages) return null;
    }
    return content;
}

export async function guestMenuScan(request: Request, analyze: Analyze) {
    const reply = (data: object, status = 200) => Response.json(data, { status, headers: { "Cache-Control": "no-store" } });
    const fail = (error: string, status = 400) => reply({ error }, status);
    const size = Number(request.headers.get("content-length"));
    const origin = request.headers.get("origin");
    if (!origin || !/^https?:\/\//.test(origin) || origin.split("/")[2] !== request.headers.get("host") ||
        !request.headers.get("content-type")?.startsWith("multipart/form-data;")) return fail("Requisição inválida.", 403);
    if (!Number.isSafeInteger(size) || size < 1 || size > guestMaxBytes + 16_384) return fail("Envie até 8 MB no total.", 413);
    const key = openAiFeatureKey("menuScan");
    if (!key) return fail("Scanner indisponível. Tente novamente mais tarde.", 503);
    if (!reserve(request)) return fail("Limite de análises atingido. Tente novamente mais tarde.", 429);
    pending++;
    try {
        const body = await request.formData().catch(() => null);
        if (!body || Array.from(body.keys()).some(k => k !== "files" && k !== "link")) return fail("Envie arquivos ou um link público.");
        const input = body.get("link");
        const link = typeof input === "string" ? input.trim() : "";
        const values = body.getAll("files");
        const files = values.filter((v): v is File => typeof v !== "string");
        if (Boolean(link) === Boolean(files.length) || files.length !== values.length || files.length > guestMaxPages ||
            files.reduce((sum, file) => sum + file.size, 0) > guestMaxBytes) return fail("Envie até 8 páginas e 8 MB ou um link público.");
        let content: Content[];
        let text: string | undefined;
        let photos: MenuPhoto[] = [];
        if (link) {
            if (getBlockedMenuLinkProvider(link)) return fail("Esse site não permite a leitura. Envie fotos ou PDF.");
            const page = await readPublicMenuLink(link);
            try {
                text = page.text.trim().slice(0, 30_000);
                photos = page.images ?? [];
            } finally { await page.close?.(); }
            if (!text) return fail("Não encontramos produtos nesse link. Envie fotos ou PDF.");
            content = [{ type: "input_text", text }];
        } else {
            const parts = await prepareFiles(files).catch(() => null);
            if (!parts) return fail("Confira os arquivos e envie até 8 páginas legíveis em imagem ou PDF.");
            content = parts;
        }
        const result = await analyze(key, content, text);
        // Optional photo extraction should never discard readable products.
        await previewPhotos(result.items, files, photos, request.signal).catch(() => {
            console.warn("[SCAN_MENU] Algumas imagens da prévia não puderam ser preparadas.");
        });
        const draft = guestMenuDraft(result.items);
        if (!draft.items.length) return fail("Não encontramos produtos. Tente outra foto, PDF ou link.", 422);
        return reply(draft);
    } catch (error) {
        if (error instanceof MenuLinkError) return fail("Não foi possível ler o link. Envie fotos ou PDF.");
        return fail("Não foi possível analisar o cardápio. Tente novamente.", 502);
    } finally { pending--; }
}
