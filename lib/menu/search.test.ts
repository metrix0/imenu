import type { Item } from "@/lib/types/types";
import { createMenuSearch } from "./search";

function item(id: string, name: string, description: string | null = null): Item {
    return { id, name, description, price_cents: 1000, image_path: null, is_available: true, position: 1 };
}

const drinks = { id: "drinks", name: "Bebidas", position: 1 };
const snacks = { id: "snacks", name: "Lanches", position: 2 };
const pizzas = { id: "pizzas", name: "Pizzas", position: 3 };
const groups = [
    { category: drinks, items: [item("juice", "Suco de limão"), item("soda", "Coca-Cola 2L")] },
    { category: snacks, items: [
        item("combo", "Combo Família", "Hambúrguer de frango, bacon e refrigerante"),
        item("burger", "Hambúrguer de frango", "Queijo e cebola"),
        item("bacon", "X-Bacon", "Carne, queijo e bacon"),
    ] },
    { category: pizzas, items: [
        item("pizza", "Pizza de frango", "Frango e catupiry"),
        item("large", "Pizza Grande", "Molho de tomate e queijo"),
    ] },
];

const search = createMenuSearch(groups);
const ids = (query: string) => search(query).flatMap(group => group.items.map(product => product.id));

test("empty search preserves all groups, products, and their original order", () => {
    expect(search("  ")).toBe(groups);
    expect(search("")).toBe(groups);
    expect(ids("!!!")).toEqual([]);
});

test("finds accents, case, prefixes, and hyphenated names", () => {
    expect(ids("LIMAO")).toEqual(["juice"]);
    expect(ids("hambur")).toEqual(["burger", "combo"]);
    expect(ids("x bacon")[0]).toBe("bacon");
});

test("matches all keywords in any order across the name and ingredients", () => {
    expect(ids("queijo hambúrguer")).toEqual(["burger"]);
    expect(ids("catupiry com frango")).toEqual(["pizza"]);
    expect(ids("frango bacon")).toEqual(["combo"]);
    expect(ids("bacon tomate")).toEqual([]);
});

test("ranks name and phrase matches ahead of description matches and keeps groups together", () => {
    expect(ids("hamburguer de frango")).toEqual(["burger", "combo"]);
    expect(ids("pizza de frango")[0]).toBe("pizza");
    expect(search("frango").map(group => group.category.id)).toEqual(["snacks", "pizzas"]);
    expect(ids("queijo")).toEqual(["burger", "bacon", "large"]);
});

test("tolerates missing, added, substituted and transposed letters in names and descriptions", () => {
    for (const query of ["hambuguer", "hamburguerr", "hamburkuer", "hambruguer"]) {
        expect(ids(query)).toEqual(["burger", "combo"]);
    }
    expect(ids("catuipry")).toEqual(["pizza"]);
    expect(ids("bcaon")).toEqual(["bacon", "combo"]);
});

test("numeric and very short terms are not fuzzy matched, and unknown words return no results", () => {
    expect(ids("3l")).toEqual([]);
    expect(ids("qz")).toEqual([]);
    expect(ids("inexistente")).toEqual([]);
});
