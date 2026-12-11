import { planItemMove } from "./itemOrder";

const items = [
    { id: "a", category_id: "A", position: 0 },
    { id: "b", category_id: "A", position: 1 },
    { id: "c", category_id: "B", position: 0 },
    { id: "d", category_id: "B", position: 1 },
];
const move = (id: string, categoryId: string, itemId: string | null, after = false) =>
    planItemMove(items, id, { categoryId, itemId, after });

test("moves across categories before a target and closes the source gap", () => {
    expect(move("a", "B", "c")).toEqual([
        { id: "a", category_id: "B", position: 0 },
        { id: "c", category_id: "B", position: 1 },
        { id: "d", category_id: "B", position: 2 },
        { id: "b", category_id: "A", position: 0 },
    ]);
});
test("moves after a target and into empty categories", () => {
    expect(move("b", "B", "c", true)).toEqual([
        { id: "b", category_id: "B", position: 1 },
        { id: "d", category_id: "B", position: 2 },
    ]);
    expect(move("b", "Empty", null)).toEqual([{ id: "b", category_id: "Empty", position: 0 }]);
});
test("preserves intra-category reorder and no-op behavior", () => {
    expect(move("a", "A", "b", true)).toEqual([
        { id: "b", category_id: "A", position: 0 },
        { id: "a", category_id: "A", position: 1 },
    ]);
    expect(move("a", "A", "b")).toEqual([]);
    expect(move("a", "A", "a")).toEqual([]);
    expect(move("a", "B", "missing")).toEqual([]);
    expect(move("missing", "B", "c")).toEqual([]);
});
test("uses all rows, including hidden items, when appending", () => {
    expect(move("a", "B", null)).toEqual([
        { id: "a", category_id: "B", position: 2 },
        { id: "b", category_id: "A", position: 0 },
    ]);
});
