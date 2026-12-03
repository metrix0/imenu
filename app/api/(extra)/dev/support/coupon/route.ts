import { NextResponse } from "next/server";
import { authorize } from "@/lib/dev/authorize";
import { query } from "@/lib/database/sql";
import { SUPPORT_COUPON_DEFAULT_DAYS, SUPPORT_COUPON_MAX_DAYS } from "@/lib/addons/promoQr";
import { createSupportCoupon } from "@/lib/addons/supportCoupon";

export async function POST(request: Request) {
    try {
        const denied = await authorize(request);
        if (denied) return denied;
        const { restaurantId, discount, validityDays = SUPPORT_COUPON_DEFAULT_DAYS } = await request.json();
        if (typeof restaurantId !== "string" || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(restaurantId)
            || !Number.isInteger(discount) || discount < 1 || discount > 98
            || !Number.isInteger(validityDays) || validityDays < 1 || validityDays > SUPPORT_COUPON_MAX_DAYS) {
            return NextResponse.json({ error: "Restaurante, desconto ou validade inválidos." }, { status: 400 });
        }
        const restaurant = await query<{ id: string }>("SELECT id FROM public.restaurants WHERE id = $1", [restaurantId]);
        if (!restaurant.rows[0]) return NextResponse.json({ error: "Restaurante não encontrado." }, { status: 404 });
        return NextResponse.json({ coupon: createSupportCoupon(restaurant.rows[0].id, discount, Date.now(), validityDays) }, { headers: { "Cache-Control": "no-store" } });
    } catch (error) {
        console.error("[SUPPORT_COUPON] Falha ao gerar cupom", error);
        return NextResponse.json({ error: "Não foi possível gerar o cupom." }, { status: 500 });
    }
}
