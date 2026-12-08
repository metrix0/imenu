export const DEFAULT_MENU_BRAND_COLOR = "#f14400";

export function normalizeMenuBrandColor(value: unknown): string | null {
    if (typeof value !== "string" || !/^#[0-9a-f]{6}$/i.test(value)) return null;
    const color = value.toLowerCase();
    return color === DEFAULT_MENU_BRAND_COLOR ? null : color;
}

function rgb(hex: string) {
    return [1, 3, 5].map(offset => parseInt(hex.slice(offset, offset + 2), 16));
}

function mix(from: string, to: string, amount: number) {
    const target = rgb(to);
    return "#" + rgb(from).map((channel, index) =>
        Math.round(channel * (1 - amount) + target[index] * amount).toString(16).padStart(2, "0")
    ).join("");
}

function luminance(hex: string) {
    const [r, g, b] = rgb(hex).map(value => {
        const s = value / 255;
        return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

export function contrastRatio(first: string, second: string) {
    const a = luminance(first), b = luminance(second);
    return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
}

function readableColor(color: string, background: string, toward: string) {
    if (contrastRatio(color, background) >= 4.5) return color;
    for (let step = 1; step <= 100; step++) {
        const candidate = mix(color, toward, step / 100);
        if (contrastRatio(candidate, background) >= 4.5) return candidate;
    }
    return toward;
}

/** Only custom palettes override the existing light/dark menu defaults. */
export function getMenuBrandTokens(value: unknown, dark: boolean): Record<string, string> {
    const color = normalizeMenuBrandColor(value);
    if (!color) return {};
    const action = readableColor(color, "#ffffff", "#000000");
    const hover = mix(action, "#000000", 0.12);
    const link = readableColor(color, dark ? "#363636" : "#e5e5e5", dark ? "#ffffff" : "#000000");
    return {
        "--color-brand": action,
        "--color-dark-brand": hover,
        "--im-menu-action": action,
        "--im-menu-action-hover": hover,
        "--im-menu-link": link,
        "--im-menu-link-hover": mix(link, dark ? "#ffffff" : "#000000", 0.12),
        "--im-menu-accent-soft": color + "1f",
        "--im-menu-accent-border": link + "59",
    };
}
