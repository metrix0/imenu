import { NextResponse } from "next/server";
import { RestaurantOwnerAuthError, requireRestaurantOwner } from "@/lib/auth/restaurantOwner";
import { getCheckoutAffiliateCode } from "@/lib/analytics/affiliateAttribution";
import { IA_PLUS } from "@/lib/addons/products";
import { checkoutAddon } from "@/lib/addons/checkout";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export async function GET(request: Request) {
    const restaurantId = new URL(request.url).searchParams.get("restaurantId");
    const headers = { "Cache-Control": "private, no-store" };
    if (!restaurantId) return NextResponse.json({ code: null }, { status: 400, headers });
    try {
        const { user } = await requireRestaurantOwner(request, restaurantId);
        const code = await getCheckoutAffiliateCode(request, user.id);
        return NextResponse.json({ code }, { headers });
    } catch (error) {
        return NextResponse.json({ code: null }, {
            status: error instanceof RestaurantOwnerAuthError ? error.status : 500, headers,
        });
    }
}
export async function POST(request: Request) { return checkoutAddon(request, IA_PLUS); }
