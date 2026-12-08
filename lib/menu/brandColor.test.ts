import { contrastRatio, getMenuBrandTokens, normalizeMenuBrandColor } from "./brandColor";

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
