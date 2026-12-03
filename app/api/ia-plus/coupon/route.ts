import { NextResponse } from "next/server";
import { RestaurantOwnerAuthError, requireRestaurantOwner } from "@/lib/auth/restaurantOwner";
import { verifySupportCoupon } from "@/lib/addons/supportCoupon";

export async function GET(request: Request) {
    try {
        const params = new URL(request.url).searchParams;
        const restaurantId = params.get("restaurantId") || "";
        const coupon = params.get("coupon")?.trim().toUpperCase() || "";
        if (!restaurantId) return NextResponse.json({ valid: false }, { status: 400 });
        await requireRestaurantOwner(request, restaurantId);
        return NextResponse.json({ valid: verifySupportCoupon(coupon, restaurantId) }, { headers: { "Cache-Control": "no-store" } });
    } catch (error) {
        return NextResponse.json({ valid: false }, { status: error instanceof RestaurantOwnerAuthError ? error.status : 500 });
    }
}
