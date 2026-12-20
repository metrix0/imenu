import { NextResponse } from "next/server";
import { requireRestaurantOwner, RestaurantOwnerAuthError } from "@/lib/auth/restaurantOwner";
import { query } from "@/lib/database/sql";
import { getOrderScheduleDate } from "@/lib/menu/orderAvailability";
import { parseVacationPeriod } from "@/lib/menu/storeHoursOverride";

export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
    const { id } = await params;
    const body = await request.json().catch(() => null);
    const period = parseVacationPeriod(body?.period);
    if (body?.period !== null && (!period || period.endDate < getOrderScheduleDate(new Date()))) {
        return NextResponse.json({ error: "Selecione um período de férias válido." }, { status: 400 });
    }

    try {
        const { user } = await requireRestaurantOwner(request, id);
        const { rows: [restaurant] } = await query(
            `UPDATE public.restaurants SET vacation_period = $3::jsonb, updated_at = NOW()
             WHERE id = $1 AND user_id = $2 RETURNING vacation_period`,
            [id, user.id, period ? JSON.stringify(period) : null],
        );
        if (!restaurant) return NextResponse.json({ error: "Restaurante não encontrado." }, { status: 404 });
        return NextResponse.json(restaurant);
    } catch (error) {
        if (error instanceof RestaurantOwnerAuthError) {
            return NextResponse.json({ error: error.message }, { status: error.status });
        }
        console.error("Erro ao atualizar férias da loja:", error);
        return NextResponse.json({ error: "Não foi possível atualizar as férias da loja." }, { status: 500 });
    }
}
