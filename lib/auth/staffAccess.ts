import { query } from "@/lib/database/sql";
import { RestaurantOwnerAuthError } from "@/lib/auth/restaurantOwner";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const STAFF_OPEN_TABLE_STATUSES = ["paid", "pending_physical_payment", "preparing", "delivering"];

export type StaffRestaurant = { id: string; name: string | null; url_slug: string | null; allow_future_order_scheduling?: boolean };
type StaffOrder = { restaurant_id: string; is_delivery: string | null; status: string; table_id?: string | null };

export async function getStaffRestaurant(request: Request): Promise<StaffRestaurant | null> {
    const authorization = request.headers.get("authorization")?.trim() || "";
    if (!/^Staff(?:\s|$)/i.test(authorization)) return null;
    const token = authorization.match(/^Staff\s+(\S+)$/i)?.[1];
    if (!token || !UUID.test(token)) throw new RestaurantOwnerAuthError("Link de acesso inválido.", 401);
    const { rows: [restaurant] } = await query<StaffRestaurant>(
        "SELECT id, name, url_slug, allow_future_order_scheduling FROM public.restaurants WHERE staff_access_token = $1 LIMIT 1",
        [token]
    );
    if (!restaurant) throw new RestaurantOwnerAuthError("Link de acesso inválido.", 403);
    return restaurant;
}

export function assertStaffRestaurant(staff: StaffRestaurant, restaurantId: string) {
    if (staff.id !== restaurantId) throw new RestaurantOwnerAuthError("Acesso negado.", 403);
}

export function isStaffOpenTableOrder(staff: StaffRestaurant, order: StaffOrder) {
    return order.restaurant_id === staff.id && order.is_delivery === "mesa" &&
        Boolean(order.table_id) && STAFF_OPEN_TABLE_STATUSES.includes(order.status);
}

export function isStaffDeliveryOrder(staff: StaffRestaurant, order: StaffOrder) {
    return order.restaurant_id === staff.id && order.is_delivery === "entrega" && order.status === "delivering";
}

export function assertStaffTableOrder(staff: StaffRestaurant, order: StaffOrder) {
    if (!isStaffOpenTableOrder(staff, order)) throw new RestaurantOwnerAuthError("Acesso negado.", 403);
}

export function assertStaffCompletion(staff: StaffRestaurant, order: StaffOrder, status: string) {
    if (status !== "done" || (!isStaffOpenTableOrder(staff, order) && !isStaffDeliveryOrder(staff, order))) {
        throw new RestaurantOwnerAuthError("Acesso negado.", 403);
    }
}
