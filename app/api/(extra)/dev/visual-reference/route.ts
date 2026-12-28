import { readFile } from "node:fs/promises";
import path from "node:path";
import { NextResponse } from "next/server";
import { authorize } from "@/lib/dev/authorize";
import catalog from "@/lib/dev/visual-reference.json";

export const dynamic = "force-dynamic";

const headers = { "Cache-Control": "private, no-store" };
const shaPattern = /^[0-9a-f]{40}$/;
const imageNames = new Set(catalog.scenes.flatMap(scene =>
    Object.keys(catalog.viewports).map(viewport => `${scene.id}-${viewport}.png`)
));

function reply(data: object, status = 200) {
    return NextResponse.json(data, { status, headers });
}

export async function GET(request: Request) {
    const denied = await authorize(request);
    if (denied) return denied;

    const localAppData = process.env.LOCALAPPDATA;
    if (!localAppData) return reply({ manifest: null });

    const root = path.join(localAppData, "iMenu-QA", "visual-reference", catalog.format);
    const params = new URL(request.url).searchParams;
    const image = params.get("image");
    const sha = params.get("sha") ?? "";

    try {
        if (image !== null) {
            if (!shaPattern.test(sha) || !imageNames.has(image)) {
                return reply({ error: "Captura inválida." }, 400);
            }
            const imageData = await readFile(path.join(root, "versions", sha, image));
            return reply({ image: imageData.toString("base64") });
        }

        const current = (await readFile(path.join(root, "current"), "utf8")).trim();
        if (!shaPattern.test(current)) return reply({ error: "Galeria inválida." }, 500);
        const manifest = JSON.parse(await readFile(path.join(root, "versions", current, "manifest.json"), "utf8"));
        if (manifest.sha !== current || !Number.isFinite(Date.parse(manifest.capturedAt))) {
            return reply({ error: "Galeria inválida." }, 500);
        }
        return reply({ manifest });
    } catch (error) {
        if ((error as NodeJS.ErrnoException).code === "ENOENT") {
            return image === null ? reply({ manifest: null }) : reply({ error: "Captura indisponível." }, 404);
        }
        return reply({ error: "Não foi possível carregar a galeria." }, 500);
    }
}
