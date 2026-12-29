export type PromotionType = "fixed" | "percent";

export interface Promotion {
    id: string;
    item_id: string;
    type: PromotionType;
    value: number;
    starts_at: string;
    ends_at: string;
    active: boolean;
}

export type Restaurant = {
    service_fee_settings?: unknown;
    pizza_settings?: PizzaSettings;
    automatic_promotions?: import("@/lib/promotions/automatic").AutomaticPromotion[];
    id: string;
    name: string;
    logo_url: string | null;
    banner_url: string | null;
    rating: number | null;
    min_order_cents: number;
    prep_time_min_minutes?: number | null;
    prep_time_max_minutes?: number | null;
    prep_time_source?: "manual" | "auto" | null;
    prep_time_computed_at?: string | null;
    availability_json: any;
    delivery_fee_json: any;
    delivery_fee_mode?: "radius" | "neighborhood" | null;
    delivery_neighborhood_fee_json?: unknown;
    small_city_mode_enabled?: boolean;
    latitude: number;
    longitude: number;
    is_closed: any;
    manual_open_until?: string | null;
    vacation_period?: import("@/lib/menu/storeHoursOverride").VacationPeriod | null;
    url_slug?: string;
    phone?: string | null;
    store_whatsapp?: string | null;
    allowed_payment_methods?: string[] | null;
    pickup_enabled?: boolean;
    delivery_disabled?: boolean;
    address?: Partial<AddressData> | null;
    allow_future_order_scheduling?: boolean;
    preorder_only?: boolean;
    preorder_availability_json?: any;
    preorder_min_days?: number;
};

export type Menu = {
    id: string;
    name: string;
    description: string | null;
    banner_url: string | null;
    restaurant_id: string;
    is_active?: boolean | null;
};

export type Category = {
    id: string;
    name: string;
    position: number;
    is_paused?: boolean;
    availability_schedule?: import("@/lib/menu/categorySchedule").CategorySchedule;
};

export type Item = {
    category_id?: string | null;
    id: string;
    name: string;
    description: string | null;
    price_cents: number;
    image_path: string | null;
    is_available: boolean;
    available_for_delivery?: boolean;
    available_for_salao?: boolean;
    availability_schedule?: import("@/lib/menu/categorySchedule").CategorySchedule;
    position: number;
    category?: Category | null;
    image_public_url?: string | null;
    gallery_media?: import("@/lib/menu/itemMedia").PublicItemMedia[];
    promotion?: Promotion;
};

export type Subcategory = {
    id: string;
    item_id: string;
    name: string;
    description: string | null;
    min_select: number;
    max_select: number;
    max_per_option?: number | null;
    allow_multiple_units: boolean;
    position: number;
    subitems: Subitem[];
};

export type Subitem = {
    id: string;
    item_subcategory_id: string;
    name: string;
    description: string | null;
    price_cents: number;
    is_available: boolean;
    position: number;
};

export type ItemsByCategory = {
    [categoryId: string]: Item[];
};

export type CartItem = {
    pizza?: PizzaSelection;
    id: string;
    base_item_id: string;
    name: string;
    image: string | null;
    qty: number;
    unit_price_cents: number;
    total_cents: number;
    observation?: string;
    is_reward?: boolean;
    automatic_promotion_id?: string;
    selectedSubitems: {
        subcategoryId: string;
        subcategoryName: string;
        subitemId: string;
        subitemName: string;
        price_cents: number;
        quantity?: number;
    }[];
    promotion?: Promotion;
};

export type CartStore = {
    items: CartItem[];
    add: (item: CartItem) => void;
    remove: (itemId: string) => void;
    setQty: (itemId: string, qty: number) => void;
    total_cents: () => number;
    clearCart: () => void;
};

export type PizzaSettings = {
    enabled: boolean;
    pricing_rule: "highest" | "average";
    max_flavors: number;
    category_ids: string[];
    same_category_only: boolean;
};

export type PizzaSelection = {
    pricing_rule: PizzaSettings["pricing_rule"];
    flavors: { item_id: string; name: string; price_cents: number }[];
};

export type PizzaCatalogItem = Item & {
    subcategories: Subcategory[];
    pizza_same_category_only?: boolean;
};

export type AddressData = {
    cep: string;
    state: string;
    city: string;
    neighborhood: string;
    street: string;
    number: string;
    complement: string;
    latitude: number | null;
    longitude: number | null;
};

export type Order = {
    id: string;
    restaurant_id: string;
    status: string;
    subtotal_cents: number;
    delivery_cents: number;
    total_cents: number;
    customer_name: string;
    customer_phone: string;
    customer_address: string;
    payment_ref: string | null;
    created_at: string;
    updated_at: string;
    is_delivery: string;
    display_id: number;
    payment_method: string;
    delivery_eta: string | null;
    coupon_id: string | null;
    coupon_code: string | null;
    coupon_discount_cents: number | null;
    service_fee_cents?: number | null;
    service_fee_percentage?: number | null;
    owner_notified: boolean;
    loyalty_credited: boolean;
    loyalty_points_used: number;
};

export type LoyaltyProgram = {
    id: string;
    restaurant_id: string;
    goal_count: number;
    active: boolean;
    closing?: boolean;
    has_pending?: boolean;
    min_order_value_cents: number;
    reward_item_id: string | null;
    reward_subitem_ids: string[];
    additional_rewards?: LoyaltyRewardSelection[];
    completion_expiry_days?: number | null;
    reward_expiry_days?: number | null;
    created_at?: string;
    updated_at?: string;
};

export type LoyaltyRewardSelection = {
    item_id: string;
    subitem_ids: string[];
};

export type LoyaltyReward = {
    id: string;
    name: string;
    image: string | null;
    complements: { subcategoryId: string; subcategoryName: string; subitemId: string; subitemName: string; price_cents: number }[];
};

export type LoyaltyOffer = {
    active: boolean;
    closing?: boolean;
    goal_count: number;
    min_order_value_cents: number;
    rewards: LoyaltyReward[];
    reward_unavailable: boolean;
    completion_expiry_days?: number | null;
    reward_expiry_days?: number | null;
};

export type LoyaltyBalance = {
    id: string;
    restaurant_id: string;
    customer_phone: string;
    current_count: number;
    total_lifetime_count: number;
    last_order_at: string | null;
    expires_at?: string | null;
};

