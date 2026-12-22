import { NextResponse } from "next/server";
import { query } from "@/lib/database/sql";
import { menuCookie, parseMenuVisit } from "@/lib/services/menuOrdering";
import { cookieOptions } from "@/lib/services/checkoutCustomer";
import { hasIMenuPlusAccess } from "@/lib/addons/access";

// Only count mounted menus, never server prefetches.
export async function POST(request: Request) {
    const token = await request.text();
    const visit = parseMenuVisit(token);
    if (!visit) return new NextResponse(null, { status: 400 });
    if (!(await hasIMenuPlusAccess(visit.id))) return new NextResponse(null, { status: 403 });
    if (visit.variant) await query(`INSERT INTO imenu_private.menu_order_visitors(id,restaurant_id,revision,variant)
        SELECT $1,restaurant_id,revision,$2 FROM imenu_private.menu_order_settings
        WHERE restaurant_id=$3 AND revision=$4 AND enabled ON CONFLICT DO NOTHING`,
        [visit.visitor, visit.variant, visit.id, visit.revision]);
    const response = new NextResponse(null, { status: 204 });
    response.cookies.set(menuCookie(visit.id), token, { ...cookieOptions, maxAge: 30 * 86400 });
    return response;
}
