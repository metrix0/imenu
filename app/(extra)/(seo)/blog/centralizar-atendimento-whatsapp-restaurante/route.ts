import { permanentRedirect } from "next/navigation";
import type { NextRequest } from "next/server";

export function GET(request: NextRequest) {
    permanentRedirect(`/blog/como-vender-delivery-pelo-whatsapp${request.nextUrl.search}`);
}
