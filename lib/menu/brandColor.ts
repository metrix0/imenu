export const DEFAULT_MENU_BRAND_COLOR = "#f14400";

export const MENU_BRAND_COLOR_PRESETS = [
    { color: DEFAULT_MENU_BRAND_COLOR, label: "Laranja (padrão)" },
    { color: "#c73333", label: "Vermelho" },
    { color: "#eab308", label: "Amarelo" },
    { color: "#15803d", label: "Verde" },
    { color: "#2563eb", label: "Azul" },
    { color: "#8549e8", label: "Roxo" },
    { color: "#c52e6b", label: "Rosa" },
    { color: "#783c15", label: "Marrom chocolate" },
    { color: "#bf4e80", label: "Rosa claro" },
] as const;

// These presets preserve their fill with adaptive foreground and outline tokens.
const adaptivePresets = new Set(["#eab308", "#783c15"]);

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

function readableColor(color: string, background: string, toward: string, minimum = 4.5) {
    if (contrastRatio(color, background) >= minimum) return color;
    for (let step = 1; step <= 100; step++) {
        const candidate = mix(color, toward, step / 100);
        if (contrastRatio(candidate, background) >= minimum) return candidate;
    }
    return toward;
}

/**
 * Check the chosen brand color before saving. White text is used on action buttons;
 * the action must also stand out from the dark surface, regardless of the selected theme.
 * Adaptive presets supply their own foreground and outline.
 * Keep the original iMenu preset exempt to preserve its existing appearance.
 */
export function recommendMenuBrandColor(value: unknown): string | null {
    const color = normalizeMenuBrandColor(value);
    if (!color || adaptivePresets.has(color)) return null;
    const suitable = (candidate: string) => contrastRatio(candidate, "#ffffff") >= 4.5
        && contrastRatio(candidate, "#202020") >= 3;
    if (suitable(color)) return null;
    // Adjust only as much as necessary, maintaining the original hue as closely as possible.
    const toward = contrastRatio(color, "#ffffff") < 4.5 ? "#000000" : "#ffffff";
    for (let step = 1; step <= 100; step++) {
        const candidate = mix(color, toward, step / 100);
        if (suitable(candidate)) return candidate;
    }
    return "#6b6b6b";
}

/** Only custom palettes override the existing light/dark menu defaults. */
export function getMenuBrandTokens(value: unknown, dark: boolean): Record<string, string> {
    const color = normalizeMenuBrandColor(value);
    if (!color) return {};
    const legacyAction = readableColor(color, "#ffffff", "#000000");
    const adaptive = adaptivePresets.has(color);
    const action = adaptive ? color : legacyAction;
    const foreground = contrastRatio(action, "#ffffff") >= 4.5 ? "#ffffff" : "#111827";
    const hover = mix(action, "#000000", 0.12);
    const link = readableColor(color, dark ? "#363636" : "#e5e5e5", dark ? "#ffffff" : "#000000");
    const surface = dark ? "#363636" : "#e5e5e5";
    const needsOutline = adaptive && Math.min(contrastRatio(action, surface), contrastRatio(hover, surface)) < 3;
    const border = needsOutline ? readableColor(action, surface, dark ? "#ffffff" : "#000000", 3.3) : action;
    return {
        "--color-brand": legacyAction,
        "--color-dark-brand": mix(legacyAction, "#000000", 0.12),
        "--im-menu-action": action,
        "--im-menu-action-hover": hover,
        ...(adaptive ? {
            "--im-menu-action-text": foreground,
            "--im-menu-action-border": border,
            "--im-menu-action-outline": needsOutline ? `inset 0 0 0 1px ${border}` : "none",
        } : {}),
        "--im-menu-link": link,
        "--im-menu-link-hover": mix(link, dark ? "#ffffff" : "#000000", 0.12),
        "--im-menu-accent-soft": color + "1f",
        "--im-menu-accent-border": link + "59",
    };
}
