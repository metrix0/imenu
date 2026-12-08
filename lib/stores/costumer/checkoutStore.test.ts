import { createTransientCheckoutStore, type CouponDiscountType } from "./checkoutStore";
import { formatPriceNoRS } from "@/lib/utils/formatPrice";

describe("checkout coupon currency units", () => {
    function load(type: CouponDiscountType, value: number | string, max: number | null = null, min = 0) {
        const store = createTransientCheckoutStore();
        const { setField } = store.getState();
        setField("coupon_type", type);
        setField("coupon_value", value);
        setField("coupon_max_value", max);
        setField("coupon_min_order", min);
        return store;
    }

    it.each([
        [0.01, 1, "0,01"],
        [0.1, 10, "0,10"],
        [1.01, 101, "1,01"],
        [9.99, 999, "9,99"],
        [10, 1000, "10,00"],
        [50, 5000, "50,00"],
        [100.99, 10099, "100,99"],
        ["9.99", 999, "9,99"],
    ])("normalizes fixed coupon %s to %s cents", (raw, cents, label) => {
        const state = load("fixed", raw).getState();
        expect(state.coupon_value).toBe(cents);
        expect(formatPriceNoRS(state.coupon_value!)).toBe(label);
    });

    it("round-trips every cent amount from R$0.01 through R$100.00", () => {
        const store = createTransientCheckoutStore();
        const { setField } = store.getState();
        setField("coupon_type", "fixed");
        for (let cents = 1; cents <= 10000; cents++) {
            setField("coupon_value", cents / 100);
            expect(store.getState().coupon_value).toBe(cents);
        }
    });

    it.each([0, 0.01, 0.15, 0.3333, 1])("preserves percentage fraction %s", (fraction) => {
        expect(load("percent", fraction).getState().coupon_value).toBe(fraction);
    });

    it("preserves delivery coupon value and converts only monetary limits", () => {
        const state = load("delivery", 100, 12.34, 25.99).getState();
        expect(state.coupon_value).toBe(100);
        expect(state.coupon_max_value).toBe(1234);
        expect(state.coupon_min_order).toBe(2599);
    });

    it("converts fixed value, cap and minimum once, not the calculated discount", () => {
        const store = load("fixed", 9.99, 5, 20);
        store.getState().setField("coupon_discount_cents", 500);
        expect(store.getState()).toMatchObject({
            coupon_value: 999, coupon_max_value: 500, coupon_min_order: 2000,
            coupon_discount_cents: 500,
        });
    });

    it("handles changing type, reloading a fixed coupon and clearing it", () => {
        const store = load("fixed", 9.99);
        const { setField } = store.getState();
        setField("coupon_value", 9.99);
        expect(store.getState().coupon_value).toBe(999);
        setField("coupon_type", "percent");
        setField("coupon_value", 0.2);
        expect(store.getState().coupon_value).toBe(0.2);
        setField("coupon_type", "fixed");
        setField("coupon_value", 1.23);
        expect(store.getState().coupon_value).toBe(123);
        for (const key of ["coupon_type", "coupon_value", "coupon_max_value", "coupon_min_order", "coupon_discount_cents"]) {
            setField(key, null);
            expect(store.getState()[key as "coupon_value"]).toBeNull();
        }
    });
});
