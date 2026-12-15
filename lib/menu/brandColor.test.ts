import { DEFAULT_MENU_BRAND_COLOR, MENU_BRAND_COLOR_PRESETS, contrastRatio, getMenuBrandTokens, normalizeMenuBrandColor, recommendMenuBrandColor } from "./brandColor";

test("preserves the original default and rejects malformed colors", () => {
    expect(normalizeMenuBrandColor("#F14400")).toBeNull();
    expect(getMenuBrandTokens("red", false)).toEqual({});
    expect(getMenuBrandTokens(null, true)).toEqual({});
});
test.each(["#ffffff", "#000000", "#ffed00", "#2563eb", "#f87171"])("derives readable accents from %s", color => {
    for (const dark of [false, true]) {
        const tokens = getMenuBrandTokens(color, dark);
        expect(contrastRatio(tokens["--im-menu-action"], "#ffffff")).toBeGreaterThanOrEqual(4.5);
        expect(contrastRatio(tokens["--im-menu-link"], dark ? "#363636" : "#e5e5e5")).toBeGreaterThanOrEqual(4.5);
        expect(tokens["--im-menu-accent-soft"]).toBe(color + "1f");
    }
});

test("does not warn for the iMenu default or colors suitable for both themes", () => {
    expect(recommendMenuBrandColor("#f14400")).toBeNull();
    expect(recommendMenuBrandColor("#2563eb")).toBeNull();
    expect(recommendMenuBrandColor("#6b6b6b")).toBeNull();
    expect(recommendMenuBrandColor("invalid")).toBeNull();
});

test.each(["#ffffff", "#ffed00", "#f87171"] )("recommends a readable nearby color for %s", color => {
    const recommended = recommendMenuBrandColor(color);
    expect(recommended).not.toBeNull();
    expect(contrastRatio(recommended!, "#ffffff")).toBeGreaterThanOrEqual(4.5);
    expect(recommendMenuBrandColor(recommended)).toBeNull();
});

test.each(["#000000", "#111827", "#ffffff", "#ffed00", "#b91c1c", "#be185d"])("recommends a color visible on dark menus for %s", color => {
    const recommended = recommendMenuBrandColor(color);
    expect(recommended).not.toBeNull();
    expect(contrastRatio(recommended!, "#ffffff")).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(recommended!, "#202020")).toBeGreaterThanOrEqual(3);
    expect(recommendMenuBrandColor(recommended)).toBeNull();
});

test("every returned recommendation passes both theme checks and is stable", () => {
    for (let r = 0; r <= 255; r += 17) for (let g = 0; g <= 255; g += 17) for (let b = 0; b <= 255; b += 17) {
        const color = "#" + [r, g, b].map(x => x.toString(16).padStart(2, "0")).join("");
        const recommended = recommendMenuBrandColor(color);
        const accepted = recommended ?? color;
        expect(contrastRatio(accepted, "#ffffff")).toBeGreaterThanOrEqual(4.5);
        expect(contrastRatio(accepted, "#202020")).toBeGreaterThanOrEqual(3);
        expect(recommendMenuBrandColor(accepted)).toBeNull();
    }
});

test.each(MENU_BRAND_COLOR_PRESETS)("preset $label never triggers a warning in either theme", ({ color }) => {
    expect(recommendMenuBrandColor(color)).toBeNull();
    if (color !== DEFAULT_MENU_BRAND_COLOR) {
        for (const dark of [false, true]) {
            const tokens = getMenuBrandTokens(color, dark);
            const action = tokens["--im-menu-action"];
            const foreground = tokens["--im-menu-action-text"] ?? "#ffffff";
            expect(contrastRatio(action, foreground)).toBeGreaterThanOrEqual(4.5);
            if (tokens["--im-menu-action-text"]) {
                expect(action).toBe(color);
                expect(contrastRatio(tokens["--im-menu-action-hover"], foreground)).toBeGreaterThanOrEqual(4.5);
                expect(contrastRatio(tokens["--im-menu-action-border"], dark ? "#363636" : "#e5e5e5")).toBeGreaterThanOrEqual(3);
            } else {
                expect(contrastRatio(color, "#202020")).toBeGreaterThanOrEqual(3);
            }
        }
    }
});

test.each(["#eab308", "#783c15"])("preserves the adaptive preset %s in both themes", color => {
    for (const dark of [false, true]) {
        const tokens = getMenuBrandTokens(color, dark);
        expect(tokens["--im-menu-action"]).toBe(color);
        expect(tokens["--im-menu-action-text"]).toBe(color === "#eab308" ? "#111827" : "#ffffff");
        const surface = dark ? "#363636" : "#e5e5e5";
        if (contrastRatio(color, surface) < 3) {
            expect(tokens["--im-menu-action-outline"]).toContain(tokens["--im-menu-action-border"]);
        }
    }
});
