import { NextRequest, NextResponse, after } from "next/server";
import { instagramInboxEnabled, isInstagramId, verifyInstagramSignature } from "@/lib/api/instagram";
import { recordInstagramInboxEvent } from "@/lib/services/instagramInbox";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
    if (!instagramInboxEnabled()) return new NextResponse(null, { status: 404 });
    const params = request.nextUrl.searchParams;
    const token = process.env.INSTAGRAM_VERIFY_TOKEN;
    if (token && params.get("hub.mode") === "subscribe" && params.get("hub.verify_token") === token) {
        return new NextResponse(params.get("hub.challenge"), { status: 200 });
    }
    return new NextResponse(null, { status: 403 });
}

export async function POST(request: NextRequest) {
    if (!instagramInboxEnabled()) return new NextResponse(null, { status: 404 });
    const raw = await request.text();
    if (!verifyInstagramSignature(raw, request.headers.get("x-hub-signature-256"))) return new NextResponse(null, { status: 403 });
    try {
        const body = JSON.parse(raw);
        if (body.object !== "instagram" || !Array.isArray(body.entry)) return new NextResponse("EVENT_RECEIVED");
        for (const entry of body.entry) {
            if (!isInstagramId(entry?.id) || !Array.isArray(entry.messaging)) continue;
            for (const event of entry.messaging) {
                if (event && typeof event === "object") await recordInstagramInboxEvent(entry.id, event, after);
            }
        }
        return new NextResponse("EVENT_RECEIVED");
    } catch {
        console.error("[INSTAGRAM_INBOX] Webhook processing failed");
        return new NextResponse(null, { status: 500 });
    }
}
