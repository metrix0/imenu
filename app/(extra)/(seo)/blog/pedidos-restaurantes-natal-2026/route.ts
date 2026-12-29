import { permanentRedirect } from "next/navigation";
import type { NextRequest } from "next/server";

export function GET(request: NextRequest) {
    permanentRedirect(`/blog/pedidos-restaurantes-fim-de-semana-antes-natal-2026${request.nextUrl.search}`);
}
