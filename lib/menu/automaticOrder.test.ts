import { applyMenuOrder, chooseVariant, isDrinkSection, positiveLift, rankMenu } from "./automaticOrder";
import type { Item } from "@/lib/types/types";

const categories = ["a","b","c","d"].map((id, position) => ({ id, name: id, position }));
const item = (id: string, image_path = "") => ({ id, image_path } as Item);
const groups = { a: [item("1"),item("2","photo")], b: [item("3")], c: [item("4")], d: [item("5")] };
const signals = [
    { id: "5", sales: 15, revenue: 5 },
    { id: "2", sales: 2, revenue: 20 },
    { id: "4", sales: 10, revenue: 40 },
];

test("pins visible slots, sorts products and never edits the manual menu", () => {
    const order = rankMenu(categories, groups, ["b"], signals, "sales");
    const result = applyMenuOrder(categories, groups, order);
    expect(result.categories.map(c => c.id)).toEqual(["d","b","c","a"]);
    expect(result.itemsByCategory.a.map(i => i.id)).toEqual(["2","1"]);
    expect(applyMenuOrder(categories.slice(1), groups, order).categories.map(c => c.id)).toEqual(["b","d","c"]);
    expect(groups.a[0].id).toBe("1");
    expect(rankMenu(categories, groups, [], signals, "manual")).toBeNull();
    expect(rankMenu(categories, groups, [], signals, "revenue")?.categoryIds).toEqual(["c","a","d","b"]);
});

test.each(["sales", "revenue"] as const)("personalizes %s while preserving pins and unavailable items", variant => {
    const order = rankMenu(categories, groups, ["b"], signals, variant, ["removed", "3", "1", "4"]);
    expect(order?.itemIds).not.toContain("removed");
    const result = applyMenuOrder(categories, groups, order);
    expect(result.categories.map(c => c.id)).toEqual(variant === "sales" ? ["a","b","d","c"] : ["a","b","c","d"]);
    expect(result.itemsByCategory.a.map(i => i.id)).toEqual(["1","2"]);
    expect(applyMenuOrder(categories, { ...groups, a: [item("2")] }, order).itemsByCategory.a).toEqual([item("2")]);
    expect(rankMenu(categories, groups, [], signals, "manual", ["1"])).toBeNull();
    expect(rankMenu(categories, groups, [], signals, variant, ["removed"]))
        .toEqual(rankMenu(categories, groups, [], signals, variant));
});

test("a low volume restaurant can prioritize different purchases for two customers", () => {
    expect(rankMenu(categories, groups, [], [], "sales", ["4"])?.categoryIds).toEqual(["c","a","b","d"]);
    expect(rankMenu(categories, groups, [], [], "sales", ["5"])?.categoryIds).toEqual(["d","a","b","c"]);
    expect(rankMenu(categories, groups, [], [], "sales")?.categoryIds).toEqual(["a","b","c","d"]);
});

test("a cache miss preserves the manual order and can still promote signed favorites", () => {
    expect(rankMenu(categories, groups, [], null, "sales")).toBeNull();
    const order = rankMenu(categories, groups, ["b"], null, "sales", ["4"]);
    const result = applyMenuOrder(categories, groups, order);
    expect(result.categories.map(c => c.id)).toEqual(["c","b","a","d"]);
    expect(result.itemsByCategory.a).toEqual(groups.a);
    expect(rankMenu(categories, groups, [], null, "manual", ["4"])).toBeNull();
});

test("sparse data preserves tabs and promotes a neighboring item with a photo", () => {
    const order = rankMenu(categories, groups, [], [], "sales");
    expect(order?.categoryIds).toEqual(["a","b","c","d"]);
    expect(order?.itemIds).toEqual(["2","1","3","4","5"]);
});

const lunch = ["MARMITAS", "Combo com bebida", "🥤 BEBIDAS ", "Águas e sucos"].map(
    (name, i) => ({ ...categories[i], name }),
);

test("recognizes drink headings without treating a mixed section or breakfast as drinks", () => {
    for (const name of ["01. 🥤 Coca-Cola", "Coca lata 350ml", "Refrescos da Casa", "CAPPUCCINOS GELADOS",
        "Vitamina de Açaí", "Para beber", "🍺 Nossas bebidas", "🥤 𝗕𝗘𝗕𝗜𝗗𝗔𝗦"]) {
        expect(isDrinkSection({ name })).toBe(true);
    }
    for (const name of ["Bebidas e Lanches", "Bebidas, Espetinho", "Bebidas / Açaí / Mousses", "Bebidas + marmitas",
        "Café-da-manhã", "Combo com bebida", "Marmita e suco"]) {
        expect(isDrinkSection({ name })).toBe(false);
    }
});

test("a favorite soft drink cannot displace a mixed lunch section", () => {
    const menu = [{ ...categories[0], name: "Bebidas e Lanches" }, { ...categories[1], name: "Coca-Cola" }];
    const order = rankMenu(menu, groups, [], null, "sales", ["3"]);
    expect(applyMenuOrder(menu, groups, order).categories).toEqual(menu);
});

test.each(["sales", "revenue"] as const)("drinks cannot displace meals under %s or personalized ranking", variant => {
    const active = [lunch[0], lunch[2]];
    const drinkOnly = [{ id: "4", sales: 1, revenue: 800 }];
    for (const history of [drinkOnly, [], null]) {
        const order = rankMenu(lunch, groups, [], history, variant, history === drinkOnly ? [] : ["4"]);
        expect(applyMenuOrder(active, groups, order).categories).toEqual(active);
    }
});

test("keeps visible drink slots while ranking within each group, respecting pins and drink-first menus", () => {
    const order = rankMenu(lunch, groups, [], signals, "sales", ["3"]);
    const visible = (menu: typeof lunch, ranking = order) =>
        applyMenuOrder(menu, groups, ranking).categories.map(c => c.id);
    expect(visible(lunch)).toEqual(["b", "a", "d", "c"]);
    expect(visible(lunch, rankMenu(lunch, groups, ["c"], signals, "sales"))).toEqual(["a", "b", "c", "d"]);
    expect(visible(lunch.slice(2))).toEqual(["d", "c"]);
    const bar = [lunch[2], lunch[0], lunch[3]];
    expect(visible(bar, rankMenu(bar, groups, [], signals, "revenue", ["1"]))).toEqual(["c", "a", "d"]);
});

const manual = { visitors: 400, buyers: 100, mean: 100, variance: 10000 };
const better = { ...manual, mean: 130 };
test("keeps a manual holdout and explores both policies after learning", () => {
    const samples = { sales: better, revenue: manual };
    expect(chooseVariant(samples, 0.19)).toBe("manual");
    expect(chooseVariant({}, 0.75)).toBe("revenue");
    expect(chooseVariant(samples, 0.75)).toBe("sales");
    expect(chooseVariant(samples, 0.99)).toBe("revenue");
});
test("only shows reliable positive lift against a nonzero baseline", () => {
    expect(positiveLift({ manual, automatic: better })).toBe(30);
    expect(positiveLift({ manual: better, automatic: manual })).toBeNull();
    expect(positiveLift({ manual, automatic: { ...better, buyers: 1 } })).toBeNull();
    expect(positiveLift({ manual, automatic: { ...better, mean: 101 } })).toBeNull();
    expect(positiveLift({ manual: { ...manual, mean: 0 }, automatic: better })).toBeNull();
});
