import { authorize, failure } from "@/lib/ia-vendas/http";
import { download, saveFile, signedAttachment } from "@/lib/ia-vendas/files";
import { SalesError } from "@/lib/ia-vendas/types";
import { isUuid } from "@/lib/ia-vendas/catalog";
export const runtime = "nodejs";
export const maxDuration = 60;
export async function GET(request: Request) {
  try {
    const params = new URL(request.url).searchParams;
    const restaurant = await authorize(request, params.get("restaurant_id"));
    const id = params.get("id") || "";
    if (!isUuid(id)) throw new SalesError("Anexo inválido.");
    const { row, bytes } = await download(restaurant, id);
    if (!(row.mime.startsWith("image/") || row.mime === "application/pdf"))
      throw new SalesError("Use uma imagem ou PDF.");
    return new Response(new Uint8Array(bytes), { headers: { "Content-Type": row.mime, "Cache-Control": "private, no-store" } });
  } catch (e) {
    return failure(e);
  }
}
export async function POST(request: Request) {
  try {
    const form = await request.formData(),
      restaurant = await authorize(
        request,
        String(form.get("restaurant_id") || ""),
      ),
      file = form.get("file");
    if (!(file instanceof File) || file.size > 8388608)
      throw new SalesError("Envie um arquivo de até 8 MB.");
    let mime = file.type;
    if (!mime && /\.(txt|md|csv)$/i.test(file.name))
      mime = file.name.endsWith(".csv") ? "text/csv" : "text/plain";
    const saved = await saveFile(
      restaurant,
      file.name,
      mime,
      Buffer.from(await file.arrayBuffer()),
    );
    return Response.json(await signedAttachment(restaurant, saved.id));
  } catch (e) {
    return failure(e);
  }
}
