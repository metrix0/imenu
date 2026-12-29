const { assertStableLayout } = require("./layout-stability.cjs");

const rect = (x, y, height = 20) => ({ x, y, width: 20, height });
const initial = { row: rect(10, 0, 64), trigger: rect(10, 22), field: rect(10, 64) };
const anchors = Object.keys(initial);

test("allows wrapping when stable controls stay in place", () => {
    const wrapped = { ...initial, row: rect(10, 0, 84) };
    expect(assertStableLayout([initial, wrapped, wrapped], anchors)).toEqual({ row: 0, trigger: 0, field: 0 });
});

test("rejects trigger recentering and field displacement even when explained by row growth", () => {
    const shifted = { row: rect(10, 0, 84), trigger: rect(10, 32), field: rect(10, 84) };
    for (const frames of [[initial, shifted, shifted], [shifted, initial, initial]]) {
        expect(() => assertStableLayout(frames, anchors)).toThrow(/trigger 10px, field 20px/);
    }
});

test("rejects a transient one-pixel jump even if the final position matches", () => {
    const mid = { ...initial, trigger: rect(11, 22) };
    expect(() => assertStableLayout([initial, mid, initial], anchors)).toThrow(/trigger 1px/);
});

test("requires an intermediate frame and all agreed anchors", () => {
    expect(() => assertStableLayout([initial, initial], anchors)).toThrow(/samples/);
    expect(() => assertStableLayout([initial, {}, initial], anchors)).toThrow(/anchor row/);
    expect(() => assertStableLayout([initial, initial, initial], [])).toThrow(/anchors/);
});
