import { contrastRatio, getMenuBrandTokens, normalizeMenuBrandColor, recommendMenuBrandColor } from "./brandColor";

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

test("does not warn for the iMenu default or readable light-menu colors", () => {
    expect(recommendMenuBrandColor("#f14400")).toBeNull();
    expect(recommendMenuBrandColor("#2563eb")).toBeNull();
    expect(recommendMenuBrandColor("#111827")).toBeNull();
    expect(recommendMenuBrandColor("invalid")).toBeNull();
});

test.each(["#ffffff", "#ffed00", "#f87171"] )("recommends a readable nearby color for %s", color => {
    const recommended = recommendMenuBrandColor(color);
    expect(recommended).not.toBeNull();
    expect(contrastRatio(recommended!, "#ffffff")).toBeGreaterThanOrEqual(4.5);
    expect(recommendMenuBrandColor(recommended)).toBeNull();
});

test.each(["#000000", "#111827", "#ffffff", "#ffed00"])("recommends a color visible on dark menus for %s", color => {
    const recommended = recommendMenuBrandColor(color, true);
    expect(recommended).not.toBeNull();
    expect(contrastRatio(recommended!, "#ffffff")).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(recommended!, "#202020")).toBeGreaterThanOrEqual(3);
    expect(recommendMenuBrandColor(recommended, true)).toBeNull();
});
