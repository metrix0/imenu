import { permanentRedirect } from "next/navigation";
import type { NextRequest } from "next/server";

export function GET(request: NextRequest) {
    permanentRedirect(`/blog/ticket-medio-restaurantes-2026${request.nextUrl.search}`);
}
