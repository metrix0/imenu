import { permanentRedirect } from "next/navigation";
import type { NextRequest } from "next/server";

export function GET(request: NextRequest) {
    permanentRedirect(`/blog/ifood-vale-a-pena-restaurante${request.nextUrl.search}`);
}
