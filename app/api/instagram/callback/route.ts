import { NextRequest, NextResponse } from "next/server";
import { query } from "@/lib/database/sql";
import { hasIMenuPlusAccess } from "@/lib/addons/access";
import { exchangeInstagramCode, getInstagramAccount, instagramInboxEnabled, instagramPublicOrigin, InstagramInboxError, parseInstagramState } from "@/lib/api/instagram";
import { connectInstagramInbox } from "@/lib/services/instagramInbox";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
    if (!instagramInboxEnabled()) return new NextResponse(null, { status: 404 });
    const origin = instagramPublicOrigin(request.nextUrl.origin, request.headers.get("host"));
    const destination = new URL("/painel/conversas", origin);
    const cookieName = "imenu_instagram_state";
    try {
        const state = request.nextUrl.searchParams.get("state") || "";
        const code = request.nextUrl.searchParams.get("code");
        const verified = state && state === request.cookies.get(cookieName)?.value ? parseInstagramState(state) : null;
        if (!code || !verified || verified.redirectUri !== new URL("/api/instagram/callback", origin).href)
            throw new InstagramInboxError("A conexão foi cancelada ou expirou.");
        const owner = await query("SELECT 1 FROM restaurants WHERE id = $1 AND user_id = $2", [verified.restaurantId, verified.userId]);
        if (!owner.rowCount || !(await hasIMenuPlusAccess(verified.restaurantId))) throw new InstagramInboxError("Acesso negado.", 403);
        const token = await exchangeInstagramCode(code, verified.redirectUri);
        if (!token.access_token) throw new InstagramInboxError("O Instagram não autorizou a conexão.");
        const account = await getInstagramAccount(token.access_token);
        await connectInstagramInbox(verified.restaurantId, account, token.access_token, token.expires_in);
        destination.searchParams.set("instagram", "connected");
    } catch (error) {
        if (!(error instanceof InstagramInboxError)) console.error("[INSTAGRAM_INBOX] OAuth callback failed");
        destination.searchParams.set("instagram", "error");
        destination.searchParams.set("message", error instanceof InstagramInboxError ? error.message : "Não foi possível conectar o Instagram.");
    }
    const response = NextResponse.redirect(destination);
    response.cookies.set(cookieName, "", { path: "/api/instagram/callback", maxAge: 0 });
    return response;
}
