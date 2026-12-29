import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import MenuClientPage from "@/app/[slug]/menu-client";
import ItemModal from "@/app/[slug]/ItemModal";
import MenuPage from "@/app/[slug]/page";
import VitrinePage from "@/app/vitrine/[slug]/page";
import { getPublicMenuRestaurant } from "@/app/[slug]/restaurant-data";

let mockAddons: Array<{ product_key: string; status: string; current_period_ends_at: string | null }> = [];
let mockAddonError: Error | null = null;

jest.mock("next/navigation", () => ({ useRouter: () => ({}), usePathname: () => "/vitrine/test", useParams: () => ({ slug: "test" }), notFound: () => { throw new Error("NOT_FOUND"); } }));
jest.mock("next/image", () => ({ __esModule: true, default: ({ fill, preload, ...props }: any) => <img {...props} /> }));
jest.mock("@/lib/database/supabaseClient", () => ({ supabase: {} }));
jest.mock("@/lib/database/sql", () => ({ query: jest.fn().mockResolvedValue({ rows: [] }) }));
jest.mock("@/app/[slug]/restaurant-data", () => ({ getPublicMenuRestaurant: jest.fn() }));
jest.mock("@/components/ui/HybridModal", () => ({ __esModule: true, default: ({ children, open }: any) => <div data-modal-open={String(open)}>{children}</div> }));
jest.mock("@/components/ui/Tooltip", () => ({ __esModule: true, default: ({ children }: any) => <div>{children}</div> }));
jest.mock("@/components/costumer/CartBar", () => ({ __esModule: true, default: () => <div>CART_CONTROL</div> }));
jest.mock("@/app/[slug]/CartModal", () => ({ __esModule: true, default: () => <div>CHECKOUT_CONTROL</div> }));
jest.mock("@/components/costumer/HistoryModal", () => ({ __esModule: true, default: () => null }));
jest.mock("@/components/common/analytics/ConsumerMenuViewTracker", () => ({ __esModule: true, default: () => null }));
jest.mock("@/components/costumer/TrackingScripts", () => ({ __esModule: true, default: () => null }));
jest.mock("@/app/[slug]/PickupAvailabilityGuard", () => ({ __esModule: true, default: () => null }));
jest.mock("@/lib/database/supabaseServerClient", () => ({ createSupabaseServerClient: () => ({
    from: (table: string) => {
        const chain: any = { then: (resolve: any) => resolve(table === "restaurant_addons" ? { data: mockAddons, error: mockAddonError } : { data: [] }) };
        for (const method of ["select", "eq", "in", "order", "limit", "maybeSingle", "lte", "or"]) chain[method] = () => chain;
        return chain;
    },
    storage: { from: () => ({ getPublicUrl: () => ({ data: { publicUrl: "/test.png" } }) }) },
}) }));

const restaurant: any = {
    id: "restaurant", name: "Test Restaurant", logo_url: null, banner_url: null,
    rating: null, min_order_cents: 0,
    availability_json: { 1: [{ open: "18:00", close: "22:00" }] }, delivery_fee_json: {},
    latitude: 0, longitude: 0, is_closed: null, allow_future_order_scheduling: true,
};
const item: any = { id: "item", name: "Açaí", description: "Açaí cremoso", price_cents: 1500, is_available: true };
const subcategories: any[] = [{ id: "group", name: "Adicionais", min_select: 1, max_select: 3, subitems: [{ id: "extra", name: "Leite em pó", price_cents: 200 }]}];

function renderMenu(readOnly?: boolean, availability = restaurant.availability_json) {
    return renderToStaticMarkup(<MenuClientPage readOnly={readOnly} slug="test" restaurant={{ ...restaurant, availability_json: availability }} categories={[]} itemsByCategory={{}} />);
}
function renderItem(readOnly?: boolean) {
    return renderToStaticMarkup(<ItemModal readOnly={readOnly} restaurant={restaurant} item={item} subcategories={subcategories} loading={false} onClose={() => {}} deliveryTax={null} deliveryTime={null} flavorSearch={false} setFlavorSearch={() => {}} />);
}

beforeEach(() => {
    mockAddons = [];
    mockAddonError = null;
});

test("Vitrine keeps products and complement prices but removes all product ordering controls", () => {
    const html = renderItem(true);
    expect(html).toContain("Açaí cremoso");
    expect(html).toContain("Leite em pó");
    expect(html).toContain("2,00");
    expect(html).not.toContain("Adicionar");
    expect(html).not.toContain("Alguma observação?");
    expect(html).not.toContain("Escolha até");
    expect(html).not.toContain("OBRIGATÓRIO");
    expect(html).not.toContain("textarea");
});

test("normal product ordering is preserved when readOnly is omitted", () => {
    const html = renderItem();
    expect(html).toContain("Adicionar");
    expect(html).toContain("Alguma observação?");
    expect(html).toContain("OBRIGATÓRIO");
});

test("Vitrine hides an existing delivery cart, even when future orders are enabled", () => {
    expect(renderMenu(true)).toContain("Somente visualização");
    expect(renderMenu(true)).not.toContain("CART_CONTROL");
    expect(renderMenu(true)).not.toContain("CHECKOUT_CONTROL");
    expect(renderMenu()).toContain("CART_CONTROL");
});

test("the first menu render includes the correct hours, promotion and loyalty gift", () => {
    const promo = {
        id: "20000000-0000-4000-8000-000000000001", name: "Entrega grátis",
        active: true, show_on_menu: true, delivery: true, mesa: false, allow_coupon: false,
        rules: [], benefits: [{ type: "delivery" }],
    };
    const menuAt = (time: string) => renderToStaticMarkup(
        <MenuClientPage slug="test" restaurant={{ ...restaurant, automatic_promotions: [promo] }}
            initialMenuTime={time} categories={[]} itemsByCategory={{}}
            loyaltyOffer={{ active: true, goal_count: 10, min_order_value_cents: 0, rewards: [], reward_unavailable: false }} />
    );
    const beforeOpening = menuAt("2026-11-16T20:59:00Z");
    expect(beforeOpening).toContain("data-menu-closed-status");
    expect(beforeOpening).toContain("Abre às 18:00");
    expect(beforeOpening.split("data-menu-closed-status")[1].split("</div></div>")[0]).not.toContain("Abre às 18:00");
    expect(beforeOpening).toContain('aria-label="Promoção"');
    expect(beforeOpening).toContain('aria-label="Fidelidade"');
    expect(menuAt("2026-11-17T00:30:00Z")).not.toContain("data-menu-closed-status");
    expect(menuAt("2026-11-17T01:01:00Z")).toContain("data-menu-closed-status");
});

test("vacation menus show the next opening in the header only when scheduling is available", () => {
    const menu = (allowFuture: boolean) => renderToStaticMarkup(
        <MenuClientPage slug="test" restaurant={{ ...restaurant, allow_future_order_scheduling: allowFuture,
            vacation_period: { startDate: "2026-11-16", endDate: "2026-11-17" },
            availability_json: { 4: [{ open: "18:00", close: "22:00" }] } }}
            initialMenuTime="2026-11-16T16:00:00Z" categories={[]} itemsByCategory={{}} />
    );
    const [header, banner] = menu(true).split("data-menu-closed-status");
    expect(header).toContain("Em férias • Volta dia 19/11");
    expect(banner).toContain("Estamos de férias");
    expect(banner).toContain("Agende seu pedido para quando voltarmos.");
    expect(banner).not.toContain("Voltaremos a atender em");

    const unavailable = menu(false);
    expect(unavailable).toContain("Atendimento em recesso");
    expect(unavailable).toContain("Voltaremos a atender em 19/11/2026.");
    expect(unavailable).not.toContain("Volta dia");
    expect(unavailable).not.toContain("Agende seu pedido para quando voltarmos.");
});

test("closed menus replace the minimum with the next opening and keep scheduling in the banner", () => {
    const at = (time: string) => renderToStaticMarkup(
        <MenuClientPage slug="test" restaurant={{ ...restaurant, min_order_cents: 1500,
            availability_json: { 2: [{ open: "18:30", close: "22:00" }] } }}
            initialMenuTime={time} categories={[]} itemsByCategory={{}} />
    );
    const today = at("2026-11-17T16:00:00Z");
    const [header, banner] = today.split("data-menu-closed-status");
    expect(header).toContain("Fechado • Abre às 18:30");
    expect(header).not.toContain(" • Min ");
    expect(header).not.toContain("Agende");
    expect(banner).toContain("Agende seu pedido");
    expect(at("2026-11-16T16:00:00Z")).toContain("Fechado • Abre amanhã às 18:30");
    expect(at("2026-11-15T16:00:00Z")).toContain("Fechado • Abre terça às 18:30");
    expect(at("2026-11-17T22:00:00Z")).toContain("Aberto • Min ");
});

test("an empty availability calendar does not expose a delivery cart", () => {
    expect(renderMenu(false, {})).not.toContain("CART_CONTROL");
});

test("disabled Vitrine returns not found while the delivery menu still renders", async () => {
    (getPublicMenuRestaurant as jest.Mock).mockResolvedValue({ ...restaurant, vitrine_enabled: false });
    const params = Promise.resolve({ slug: "test" });
    await expect(MenuPage({ params, searchParams: Promise.resolve({ origem: "vitrine" }) })).rejects.toThrow("NOT_FOUND");
    await expect(MenuPage({ params, searchParams: Promise.resolve({}) })).resolves.toBeTruthy();
});

test("enabled Vitrine forwards a read-only menu and cannot be changed to Mesa through query params", async () => {
    mockAddons = [{ product_key: "qr_code_mesa", status: "active", current_period_ends_at: null }];
    (getPublicMenuRestaurant as jest.Mock).mockResolvedValue({ ...restaurant, vitrine_enabled: true });
    const forwarded = await VitrinePage({ params: Promise.resolve({ slug: "test" }), searchParams: Promise.resolve({ p: "item", origem: "mesa", c: "COUPON" } as any) });
    const menu = React.Children.toArray(forwarded.props.children).find((child): child is React.ReactElement<Parameters<typeof MenuPage>[0]> => React.isValidElement(child) && child.type === MenuPage);
    if (!menu) throw new Error("Expected forwarded MenuPage");
    expect(await menu.props.searchParams).toEqual({ p: "item", origem: "vitrine" });
    const result = await MenuPage(menu.props);
    const html = renderToStaticMarkup(result);
    expect(html).toContain("Somente visualização");
    expect(html).not.toContain("CART_CONTROL");
});

test.each(["qr_code_mesa", "ia_plus"])("Vitrine accepts an active %s subscription", async (product_key) => {
    mockAddons = [{ product_key, status: "active", current_period_ends_at: null }];
    (getPublicMenuRestaurant as jest.Mock).mockResolvedValue({ ...restaurant, vitrine_enabled: true });
    await expect(MenuPage({ params: Promise.resolve({ slug: "test" }), searchParams: Promise.resolve({ origem: "vitrine" }) })).resolves.toBeTruthy();
});

test("enabled Vitrine remains free without a subscription and after Plus expiry", async () => {
    (getPublicMenuRestaurant as jest.Mock).mockResolvedValue({ ...restaurant, vitrine_enabled: true });
    const props = { params: Promise.resolve({ slug: "test" }), searchParams: Promise.resolve({ origem: "vitrine" }) };
    await expect(MenuPage(props)).resolves.toBeTruthy();
    mockAddons = [{ product_key: "ia_plus", status: "canceled", current_period_ends_at: "2020-01-01T00:00:00Z" }];
    await expect(MenuPage(props)).resolves.toBeTruthy();
    mockAddonError = new Error("Subscription lookup failed");
    await expect(MenuPage(props)).resolves.toBeTruthy();
});
