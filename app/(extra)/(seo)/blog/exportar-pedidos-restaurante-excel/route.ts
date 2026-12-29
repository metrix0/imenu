import { permanentRedirect } from "next/navigation";
import type { NextRequest } from "next/server";

export function GET(request: NextRequest) {
    permanentRedirect(`/blog/como-fazer-fechamento-de-caixa-restaurante${request.nextUrl.search}`);
}
