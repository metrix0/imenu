import { NextRequest, NextResponse } from "next/server";
import { requireRestaurantOwner, RestaurantOwnerAuthError } from "@/lib/auth/restaurantOwner";
import { hasIMenuPlusAccess } from "@/lib/addons/access";
import { IA_PLUS_FEATURE_MESSAGE } from "@/lib/addons/products";
import { isUuid } from "@/lib/promotions/automatic";
import { createInstagramState, instagramInboxEnabled, instagramLoginUrl, instagramPublicOrigin, InstagramInboxError } from "@/lib/api/instagram";
import { disconnectInstagramInbox } from "@/lib/services/instagramInbox";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: NextRequest) {
    if (!instagramInboxEnabled()) return NextResponse.json({ error: "Integração indisponível." }, { status: 404 });
    try {
        const restaurantId = request.nextUrl.searchParams.get("restaurantId") || "";
        if (!isUuid(restaurantId)) throw new InstagramInboxError("Loja inválida.");
        const { user } = await requireRestaurantOwner(request, restaurantId);
        if (!(await hasIMenuPlusAccess(restaurantId))) throw new InstagramInboxError(IA_PLUS_FEATURE_MESSAGE, 403);
        const { action } = await request.json();
        if (action === "disconnect") {
            await disconnectInstagramInbox(restaurantId);
            return NextResponse.json({ ok: true });
        }
        if (action !== "connect") throw new InstagramInboxError("Ação inválida.");
        const redirectUri = new URL("/api/instagram/callback", instagramPublicOrigin(request.nextUrl.origin, request.headers.get("host"))).href;
        const state = createInstagramState(restaurantId, user.id, redirectUri);
        const response = NextResponse.json({ url: instagramLoginUrl(redirectUri, state) });
        response.cookies.set("imenu_instagram_state", state, {
            httpOnly: true, sameSite: "lax", secure: new URL(redirectUri).protocol === "https:", maxAge: 600, path: "/api/instagram/callback",
        });
        return response;
    } catch (error) {
        if (error instanceof InstagramInboxError || error instanceof RestaurantOwnerAuthError)
            return NextResponse.json({ error: error.message }, { status: error.status });
        console.error("[INSTAGRAM_INBOX] Connection request failed");
        return NextResponse.json({ error: "Não foi possível atualizar a conexão com o Instagram." }, { status: 500 });
    }
}
