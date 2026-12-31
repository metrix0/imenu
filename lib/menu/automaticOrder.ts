import type { Category, ItemsByCategory } from "@/lib/types/types";

export type Variant = "manual" | "sales" | "revenue";
export type Sample = { visitors: number; buyers: number; mean: number; variance: number };
export type Samples = Partial<Record<Variant | "automatic", Sample>>;
export type Signal = { id: string; sales: number; revenue: number };
export type MenuOrder = { pinned: string[]; categoryIds: string[]; itemIds: string[] };

// Keep a fixed manual holdout. Within the treatment, learn which ranking
// earns more per visitor while continuing to sample both policies.
function difference(a?: Sample, b?: Sample) {
    if (!a || !b || Math.min(a.visitors, b.visitors) < 100 || Math.min(a.buyers, b.buyers) < 20) return 0;
    const error = Math.sqrt(a.variance / a.visitors + b.variance / b.visitors);
    return error > 0 ? (a.mean - b.mean) / error : 0;
}

export function chooseVariant(samples: Samples, draw: number): Variant {
    if (draw < 0.2) return "manual";
    const z = difference(samples.sales, samples.revenue);
    const salesShare = z > 1.96 ? 0.9 : z < -1.96 ? 0.1 : 0.5;
    return draw < 0.2 + 0.8 * salesShare ? "sales" : "revenue";
}

export function positiveLift({ automatic, manual }: Samples) {
    if (!automatic || !manual || manual.mean <= 0 || difference(automatic, manual) <= 2.58) return null;
    const percent = Math.round((automatic.mean / manual.mean - 1) * 1000) / 10;
    return percent > 0 ? percent : null;
}

// Only send the resulting order to the browser, never the restaurant's sales.
export function rankMenu(categories: Category[], groups: ItemsByCategory, pinned: string[],
    signals: Signal[] | null, variant: Variant, favorites: string[] = []): MenuOrder | null {
    if (variant === "manual" || (signals === null && !favorites.length)) return null;
    const byId = new Map(signals?.map(row => [row.id, row[variant]]));
    const scores = new Map<string, number>();
    const itemIds: string[] = [];
    for (const category of categories) {
        const items = groups[category.id] ?? [];
        // Missing rankings keep the owner's order as the base for favorites.
        if (signals === null) {
            scores.set(category.id, 0);
            itemIds.push(...items.map(item => item.id));
            continue;
        }
        // With fewer than five orders, only promote nearby items with a
        // photo or description. Leave the owner's category sequence intact.
        if (!signals.length) {
            scores.set(category.id, 0);
            const quality = (item: typeof items[number]) => Number(!!item.image_path) * 2 + Number(!!item.description?.trim());
            for (let i = 0; i < items.length; i += 2) {
                const pair = items.slice(i, i + 2);
                itemIds.push(...pair.sort((a, b) => quality(b) - quality(a)).map(item => item.id));
            }
            continue;
        }
        const score = (id: string) => byId.get(id) ?? 0;
        scores.set(category.id, items.reduce((sum, item) => sum + score(item.id), 0));
        itemIds.push(...[...items].sort((a, b) => score(b.id) - score(a.id)).map(item => item.id));
    }
    const categoryIds = [...categories].sort((a, b) => scores.get(b.id)! - scores.get(a.id)!).map(c => c.id);
    if (favorites.length) {
        // Give repeat choices priority within their own sections. Move at most
        // one unpinned section and preserve the general ranking everywhere else.
        const preferred = new Set(favorites);
        const sections = new Map<string, string>();
        for (const c of categories) {
            for (const item of groups[c.id] ?? []) {
                if (preferred.has(item.id)) sections.set(item.id, c.id);
            }
        }
        const first = favorites.map(id => sections.get(id)).find(id => id && !pinned.includes(id));
        if (first) categoryIds.unshift(...categoryIds.splice(categoryIds.indexOf(first), 1));
        return { pinned, categoryIds, itemIds: [
            ...favorites.filter(id => sections.has(id)), ...itemIds.filter(id => !preferred.has(id)),
        ] };
    }
    return { pinned, categoryIds, itemIds };
}

// Match the section heading, not a meal that happens to include a drink.
export function isDrinkSection({ name }: Pick<Category, "name">) {
    const heading = name.normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase()
        .replace(/^[^a-z]+/, "").replace(/[^a-z0-9]+/g, " ");
    // Mixed headings such as "Bebidas e Lanches" may contain the main meal.
    if (/\b(marmitas?|lanches?|refeicao|refeicoes|pratos?|combos?|hamburguer(?:es)?|salgados?|espetinhos?|pizzas?|sobremesas?|mousses?)\b/.test(heading)) return false;
    return /^(?:(?:(?:outras?|nossas?) )?bebidas?|(?:pra|para) beber|refris?|refrigerantes?|sucos?|aguas?|energeticos?|milk ?shakes?)\b/.test(heading)
        || /^(?:coca|refrescos?|cap+uc+inos?|vitaminas?)\b/.test(heading)
        || /^(?:cervejas?|chopps?|vinhos?|(?:soft )?drinks?|destilados?|cachacas?|licor(?:es)?|gins?|growlers?)\b/.test(heading)
        || /^(?:chas?|cafes?)\b(?! da (?:manha|tarde)\b)/.test(heading);
}

// Fill only unpinned slots after the channel and schedule filters have run.
export function applyMenuOrder(categories: Category[], itemsByCategory: ItemsByCategory, order?: MenuOrder | null) {
    if (!order) return { categories, itemsByCategory };
    const pinned = new Set(order.pinned);
    const ranks = new Map(order.categoryIds.map((id, i) => [id, i]));
    const products = new Map(order.itemIds.map((id, i) => [id, i]));
    const movable = categories.filter(c => !pinned.has(c.id)).sort((a, b) => ranks.get(a.id)! - ranks.get(b.id)!);
    // Sales and repeat purchases can favor a drink even when every main is new.
    // Respect the owner's beverage slots, including a drinks-first or bar menu.
    const drinks = movable.filter(isDrinkSection);
    const drinkIds = new Set(drinks.map(c => c.id));
    const other = movable.filter(c => !drinkIds.has(c.id));
    let drinkIndex = 0, otherIndex = 0;
    const ordered = categories.map(c => {
        if (pinned.has(c.id)) return c;
        return drinkIds.has(c.id) ? drinks[drinkIndex++] : other[otherIndex++];
    });
    const groups = { ...itemsByCategory };
    for (const c of categories) {
        groups[c.id] = [...groups[c.id]].sort((a, b) => products.get(a.id)! - products.get(b.id)!);
    }
    return { categories: ordered, itemsByCategory: groups };
}
