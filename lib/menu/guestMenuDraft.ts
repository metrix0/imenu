import type { ScannedPizzaOption } from "./scannedPizza";

export const guestMaxBytes = 8 * 1024 * 1024;
export const guestMaxPages = 8;
const storageKey = "imenu:guest-menu-draft";

export function getBlockedMenuLinkProvider(value: string): "iFood" | "Claude" | "ChatGPT" | "Google Maps" | null {
    const url = value.trim();
    if (!url) return null;

    try {
        const parsedUrl = new URL(/^https?:/i.test(url) ? url : `https://${url}`);
        const hostname = parsedUrl.hostname.replace(/\.$/, "");
        const matchesDomain = (domain: string) => hostname === domain || hostname.endsWith(`.${domain}`);
        if (matchesDomain("ifood.com.br")) return "iFood";
        if (hostname.startsWith("maps.google.") || hostname === "maps.app.goo.gl" ||
            (hostname === "goo.gl" && /^\/maps(?:\/|$)/i.test(parsedUrl.pathname)) ||
            (/^(?:www\.)?google\.(?:com(?:\.[a-z]{2})?|co\.[a-z]{2}|[a-z]{2,3})$/.test(hostname) &&
                /^\/maps(?:\/|$)/i.test(parsedUrl.pathname))) return "Google Maps";
        if (matchesDomain("claude.ai")) return "Claude";
        if (matchesDomain("chatgpt.com") || matchesDomain("chat.openai.com")) return "ChatGPT";
    } catch {
        return null;
    }
    return null;
}
type DraftItem = {
    preview_photo?: string;
    name: string;
    description: string | null;
    price_cents: number | null;
    category_name: string;
    is_pizza_flavor: boolean;
    pizza_sizes: ScannedPizzaOption[];
    pizza_crusts: ScannedPizzaOption[];
};

export type GuestDraft = ReturnType<typeof guestMenuDraft>;

// Only editable menu fields cross registration. Never use stored IDs, media URLs or save actions.
export function guestMenuDraft(input: DraftItem[]) {
    const text = (value: string) => typeof value === "string" ? value.trim() : "";
    const price = (value: number | null) => value !== null && Number.isSafeInteger(value) && value >= 0 ? value : null;
    const options = (values: ScannedPizzaOption[]) => Array.isArray(values)
        ? values.map(v => ({ name: text(v?.name), price_cents: price(v?.price_cents) })).filter(v => v.name)
        : [];
    // Keep session storage bounded and never accept a remote URL or a storage path.
    let remaining = 1_800_000;
    function photo(value?: string) {
        if (typeof value !== "string" || value.length > remaining ||
            !/^data:image\/webp;base64,UklGR[A-Za-z0-9+/]+={0,2}$/.test(value)) return undefined;
        remaining -= value.length;
        return value;
    }
    const items = input.filter(item => text(item?.name)).map(item => ({
        name: text(item.name),
        description: text(item.description ?? "") || null,
        price_cents: price(item.price_cents),
        category_name: text(item.category_name) || "Outros",
        image_path: null,
        preview_photo: photo(item.preview_photo),
        is_pizza_flavor: item.is_pizza_flavor === true,
        pizza_sizes: options(item.pizza_sizes),
        pizza_crusts: options(item.pizza_crusts),
    }));
    const categories = Array.from(new Set(items.map(item => item.category_name)), name => ({ name }));
    return { items, categories };
}

export function saveGuestMenu(draft: GuestDraft) {
    sessionStorage.setItem(storageKey, JSON.stringify({ items: draft.items, expires: Date.now() + 3600_000 }));
}

export function readGuestMenu(): GuestDraft | null {
    try {
        const raw = sessionStorage.getItem(storageKey);
        if (!raw) return null;
        const value = JSON.parse(raw);
        if (Number.isFinite(value?.expires) && value.expires > Date.now() && Array.isArray(value.items)) {
            const draft = guestMenuDraft(value.items);
            if (draft.items.length) return draft;
        }
        sessionStorage.removeItem(storageKey);
    } catch { /* Storage can be disabled in private browsing. */ }
    return null;
}

export function clearGuestMenu() {
    try { sessionStorage.removeItem(storageKey); } catch { /* No storage available. */ }
}
