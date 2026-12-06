import { supabase } from "@/lib/database/supabaseClient";

export type StaffPanel = "garcom" | "motoboy";
type StaffRestaurant = { id: string; name: string | null; url_slug: string | null; allow_future_order_scheduling?: boolean; plus?: boolean };
export type StaffPanelAccess = { restaurant: StaffRestaurant; token: string; isOwner: boolean };

export function staffPanelLink(panel: StaffPanel, token: string) {
    const url = new URL(`/${panel}`, window.location.origin);
    url.hash = new URLSearchParams({ access: token }).toString();
    return url.href;
}

export async function staffAuthorization(token?: string): Promise<string> {
    if (token) return `Staff ${token}`;
    const { data: { session } } = await supabase.auth.getSession();
    if (!session?.access_token) throw new Error("Sessão expirada.");
    return `Bearer ${session.access_token}`;
}

export async function staffRead<T = any>(
    token: string, panel: StaffPanel, action: string, params: Record<string, string> = {}
): Promise<{ data: T | null; error: Error | null }> {
    try {
        const search = new URLSearchParams({ ...params, panel, action });
        const response = await fetch(`/api/staff?${search}`, {
            headers: { Authorization: `Staff ${token}` }, cache: "no-store",
        });
        const result = await response.json();
        if (!response.ok) throw new Error(result?.error || "Não foi possível carregar o painel.");
        return { data: result as T, error: null };
    } catch (error) {
        return { data: null, error: error instanceof Error ? error : new Error("Não foi possível carregar o painel.") };
    }
}

export async function getStaffPanelAccess(panel: StaffPanel): Promise<StaffPanelAccess | null> {
    const fragment = new URLSearchParams(window.location.hash.slice(1));
    if (fragment.has("access")) {
        const token = fragment.get("access") || "";
        if (!token) throw new Error("Link de acesso inválido.");
        const { data: restaurant, error } = await staffRead<StaffRestaurant>(token, panel, "restaurant");
        if (error || !restaurant) throw error || new Error("Link de acesso inválido.");
        // A signed-in account only gets the owner navigation if it owns this restaurant.
        let isOwner = false;
        try {
            const { data: { session } } = await supabase.auth.getSession();
            if (session?.user) {
                const { data } = await supabase.from("restaurants").select("id")
                    .eq("id", restaurant.id).eq("user_id", session.user.id).maybeSingle();
                isOwner = Boolean(data);
            }
        } catch { /* Shared access must not depend on an owner session. */ }
        return { restaurant, token, isOwner };
    }
    const { data: { session } } = await supabase.auth.getSession();
    if (!session?.user) return null;
    const { data, error } = await supabase.from("restaurants")
        .select("id, name, url_slug, staff_access_token").eq("user_id", session.user.id).maybeSingle();
    if (error || !data?.staff_access_token) throw new Error("Restaurante não encontrado.");
    const { staff_access_token: token, ...restaurant } = data;
    return { restaurant, token, isOwner: true };
}

/** Public invalidation only: the protected staff read API remains the data source. */
export function subscribeStaffOrders(restaurantId: string, refresh: () => Promise<void>) {
    let active = true;
    let connected = false;
    let running = false;
    let pending = false;
    let scheduled: number | undefined;

    const schedule = () => {
        if (!active || document.hidden) return;
        pending = true;
        if (running || scheduled !== undefined) return;
        scheduled = window.setTimeout(async () => {
            scheduled = undefined;
            if (!active) return;
            pending = false;
            running = true;
            try {
                await refresh();
            } catch (error) {
                console.error("Staff order refresh failed:", error);
            } finally {
                running = false;
                if (pending) schedule();
            }
        }, 250);
    };

    const channel = supabase.channel(`staff-orders:${restaurantId}`, { config: { private: false } })
        .on("broadcast", { event: "orders_changed" }, schedule)
        .subscribe(status => {
            if (!active) return;
            connected = status === "SUBSCRIBED";
            if (connected) schedule();
        });
    const fallback = window.setInterval(() => {
        if (!connected) schedule();
    }, 15_000);
    window.addEventListener("focus", schedule);
    document.addEventListener("visibilitychange", schedule);

    return () => {
        active = false;
        window.clearInterval(fallback);
        if (scheduled !== undefined) window.clearTimeout(scheduled);
        window.removeEventListener("focus", schedule);
        document.removeEventListener("visibilitychange", schedule);
        void supabase.removeChannel(channel);
    };
}
