import { buildConsumerPipeline } from "@/lib/analytics/consumerPipeline";

// Explicit local development preview. Never writes orders or tracking events.
export function isLocalAnalyticsDemo(): boolean {
    return process.env.NODE_ENV === "development" && typeof window !== "undefined" &&
        ["localhost", "127.0.0.1", "[::1]"].includes(window.location.hostname) &&
        new URLSearchParams(window.location.search).get("demo") === "1";
}

export function getLocalAnalyticsDemo(from: string, to: string) {
    if (!isLocalAnalyticsDemo()) return null;
    const days: string[] = [];
    const date = new Date(from + "T12:00:00Z");
    const end = new Date(to + "T12:00:00Z");
    while (date <= end && days.length < 3660) {
        days.push(date.toISOString().slice(0, 10));
        date.setUTCDate(date.getUTCDate() + 1);
    }
    const revenueSeries = days.map((date, index) => {
        const orders = [18, 14, 19, 23, 21, 30, 27][index % 7];
        return { date, orders, revenueCents: orders * (3800 + (index % 7) * 120) };
    });
    const orderSeries = revenueSeries.map(({ date, orders }) => ({ date, orders: orders + 1 }));
    const completedOrders = revenueSeries.reduce((sum, row) => sum + row.orders, 0);
    const revenueCents = revenueSeries.reduce((sum, row) => sum + row.revenueCents, 0);
    const createdOrders = completedOrders + days.length;
    const count = (rate: number) => Math.round(completedOrders * rate);
    const pct = (value: number, total = completedOrders) => total ? Math.round(value / total * 1000) / 10 : 0;
    const distribute = (rows: {key: string; orders: number}[]) => rows.map(row => ({ ...row, percentage: pct(row.orders) }));
    const menuViews = createdOrders * 6;
    const categorySets = [
        { categoryIds: ["acai"], orders: count(.44) },
        { categoryIds: ["acai", "bebidas"], orders: count(.24) },
        { categoryIds: ["combos", "bebidas"], orders: count(.14) },
        { categoryIds: ["combos"], orders: count(.10) },
    ];
    categorySets.push({ categoryIds: ["bebidas"], orders: Math.max(0, completedOrders - categorySets.reduce((sum, set) => sum + set.orders, 0)) });
    const categories = [{ id: "acai", name: "Açaís" }, { id: "bebidas", name: "Bebidas" }, { id: "combos", name: "Combos" }].map(category => ({
        ...category, orders: categorySets.filter(set => set.categoryIds.includes(category.id)).reduce((sum, set) => sum + set.orders, 0),
    }));
    return {
        analytics: {
            summary: { revenueCents, createdOrders, completedOrders, averageTicketCents: completedOrders ? Math.round(revenueCents / completedOrders) : 0, deliveryRate: pct(count(.82)), averageDeliveryFeeCents: 650, cancellationRate: pct(Math.floor(days.length / 2), createdOrders), averageItemsPerOrder: 2.1, couponRate: pct(count(.12)) },
            revenueSeries, orderSeries,
            paymentTypes: distribute([{ key: "pix", orders: count(.6) }, { key: "cartao", orders: count(.26) }, { key: "dinheiro", orders: Math.max(0, completedOrders - count(.6) - count(.26)) }]),
            fulfillment: distribute([{ key: "delivery", orders: count(.82) }, { key: "pickup", orders: completedOrders - count(.82) }]),
            hourlyOrders: [0,0,0,0,0,0,0,0,0,0,0,4,7,8,8,11,13,13,11,10,8,5,2,0].map((weight, hour) => ({ hour, orders: count(weight / 100) })),
            items: ["Açaí tradicional 500 ml", "Açaí 300 ml", "Combo Açaí + Bebida", "Açaí 700 ml", "Creme de cupuaçu", "Água mineral", "Granola", "Sorvete"].map((name, i) => ({ name, quantity: count(.5 - i * .055), revenueCents: count(.5 - i * .055) * (2200 + i * 100) })),
            categories: categories.map(category => ({ name: category.name, orders: category.orders, quantity: Math.round(category.orders * 1.25) })),
            categoryPairs: [{ firstCategory: "Açaís", secondCategory: "Bebidas", orders: count(.24), rate: pct(count(.24)) }, { firstCategory: "Combos", secondCategory: "Bebidas", orders: count(.14), rate: pct(count(.14)) }],
            consumer: { postHogAvailable: true, series: orderSeries.map(({date, orders}) => ({ date, menuViews: orders * 6, averageCartCents: 4500 + orders * 25 })) },
        },
        combinations: { categories, categorySets, totalOrders: completedOrders },
        pipeline: {
            pipeline: buildConsumerPipeline({ available: true, menuViews, itemViews: Math.round(menuViews * .72), addedToCart: Math.round(menuViews * .45), averageCartCents: 5120, informationStarted: Math.round(menuViews * .36), addressStarted: Math.round(menuViews * .28), paymentStarted: Math.round(menuViews * .23) }, createdOrders),
            sources: [{ source: "instagram", clicks: menuViews * 2, uniqueConsumers: Math.round(menuViews * .5) }, { source: "whatsapp", clicks: menuViews, uniqueConsumers: Math.round(menuViews * .25) }, { source: "$direct", clicks: Math.round(menuViews * .6), uniqueConsumers: Math.round(menuViews * .15) }, { source: "google", clicks: Math.round(menuViews * .4), uniqueConsumers: Math.round(menuViews * .10) }],
            tracking: { postHogAvailable: true },
        },
    };
}
