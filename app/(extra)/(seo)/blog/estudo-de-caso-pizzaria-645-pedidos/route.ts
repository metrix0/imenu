import { permanentRedirect } from "next/navigation";
import type { NextRequest } from "next/server";

export function GET(request: NextRequest) {
    permanentRedirect(`/blog/estudo-de-caso-sushi-265-pedidos${request.nextUrl.search}`);
}
