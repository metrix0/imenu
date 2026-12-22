import type { CartItem, Item, Subcategory } from "@/lib/types/types";
import { isPizzaItem, matchPizzaComplements, parsePizzaSettings, PizzaPricingError, pricePizza } from "@/lib/pizza/pricing";

type OrderLine = {
    item_id: string;
    name: string;
    quantity: number;
    flavors: string[] | null;
    extras: { id: string; quantity: number }[] | null;
};

export async function prepareReorder(
    restaurantId: string, phone: string, orderId: string, catalog: Item[],
    pizzaSettings: unknown, loadOptions: (id: string) => Promise<Subcategory[]>, signal: AbortSignal,
) {
    const response = await fetch("/api/loyalty/status", {
        method: "POST",
        signal,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ restaurant_id: restaurantId, phone, reorder_id: orderId }),
    });
    if (!response.ok) throw new Error("Falha ao consultar pedido");
    const lines: OrderLine[] = await response.json();
    const menu = new Map(catalog.map(item => [item.id, item]));
    const productIds = new Set(lines.flatMap(line => line.flavors ?? [line.item_id]));
    const options = new Map<string, Subcategory[]>();
    await Promise.all(Array.from(productIds, async id => {
        if (menu.has(id)) options.set(id, await loadOptions(id));
    }));
    signal.throwIfAborted();
    const settings = parsePizzaSettings(pizzaSettings);
    const items: CartItem[] = [];
    const skipped: string[] = [];
    for (const line of lines) {
        const item = menu.get(line.item_id);
        const groups = options.get(line.item_id);
        const qty = Number(line.quantity);
        if (!item || !groups || !Number.isInteger(qty) || qty < 1) {
            skipped.push(line.name);
            continue;
        }
        try {
            const choices = (line.extras ?? []).map(extra => {
                const group = groups.find(g => g.subitems.some(option => option.id === extra.id));
                if (!group) throw new PizzaPricingError("Opção indisponível");
                return {
                    subcategoryId: group.id, subcategoryName: group.name, subitemId: extra.id,
                    subitemName: "", price_cents: 0, quantity: extra.quantity ?? 1,
                };
            });
            const selected = matchPizzaComplements(choices, groups, true);
            let quote;
            if (line.flavors) {
                if (line.flavors[0] !== item.id || line.flavors.length > settings.max_flavors) {
                    throw new PizzaPricingError("Sabores incompatíveis");
                }
                const flavors = line.flavors.map(id => {
                    const flavor = menu.get(id);
                    const subcategories = options.get(id);
                    if (!flavor || !subcategories || !isPizzaItem(flavor, settings)) throw new PizzaPricingError("Sabor indisponível");
                    return { ...flavor, subcategories, pizza_same_category_only: settings.same_category_only };
                });
                quote = pricePizza(flavors, selected, settings.pricing_rule);
            }
            const unit = quote?.unit_price_cents ?? selected.reduce(
                (sum, option) => sum + option.price_cents * (option.quantity ?? 1), item.price_cents,
            );
            items.push({
                id: crypto.randomUUID(), base_item_id: item.id, name: quote?.name ?? item.name,
                qty, unit_price_cents: unit, total_cents: unit * qty, image: item.image_public_url || "",
                selectedSubitems: quote?.selectedSubitems ?? selected, pizza: quote?.pizza,
                promotion: quote ? undefined : item.promotion ?? undefined, observation: "",
            });
        } catch (error) {
            if (!(error instanceof PizzaPricingError)) throw error;
            skipped.push(line.name);
        }
    }
    return { items, skipped };
}
