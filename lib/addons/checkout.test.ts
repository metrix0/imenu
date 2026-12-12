import { checkoutAddon } from "./checkout";
import { IA_PLUS } from "./products";
import { createSupportCoupon } from "./supportCoupon";
import { query } from "@/lib/database/sql";
import { asaasRequest } from "@/lib/qr-table/asaas";
import { createMercadoPagoPixCharge } from "@/lib/payments/mercadoPagoPix";

jest.mock("@/lib/auth/restaurantOwner", () => ({ requireRestaurantOwner: jest.fn(async () => ({ user: { id: "user", email: "test@example.com" }, restaurant: { name: "QA" } })), RestaurantOwnerAuthError: class extends Error {} }));
jest.mock("@/lib/analytics/affiliateAttribution", () => ({ rememberAffiliateReferral: jest.fn() }));
jest.mock("@/lib/database/sql", () => ({ query: jest.fn() }));
jest.mock("@/lib/qr-table/asaas", () => ({ ...jest.requireActual("@/lib/qr-table/asaas"), asaasRequest: jest.fn() }));
jest.mock("@/lib/payments/mercadoPagoPix", () => ({ ...jest.requireActual("@/lib/payments/mercadoPagoPix"), createMercadoPagoPixCharge: jest.fn() }));
jest.mock("@/lib/qr-table/mercadoPagoBilling", () => ({ activateMercadoPagoQrTablePrepaid: jest.fn(), saveMercadoPagoQrTablePayment: jest.fn(), setMercadoPagoQrTablePending: jest.fn() }));
jest.mock("@/lib/qr-table/payzuBilling", () => ({ activatePayZuQrTablePrepaid: jest.fn(), savePayZuQrTablePayment: jest.fn() }));

const restaurantId = "restaurant-1";
const addon = { id: "addon-1", restaurant_id: restaurantId, product_key: "ia_plus", status: "pending", price_cents: 4999, payment_provider: null, current_period_ends_at: null };
const previous = process.env.SUPABASE_SERVICE_ROLE_KEY;
beforeEach(() => {
    jest.resetAllMocks();
    process.env.SUPABASE_SERVICE_ROLE_KEY = "test-coupon-secret";
    const { requireRestaurantOwner } = jest.requireMock("@/lib/auth/restaurantOwner");
    requireRestaurantOwner.mockResolvedValue({ user: { id: "user", email: "test@example.com" }, restaurant: { name: "QA" } });
    (query as jest.Mock).mockImplementation(async (sql: string) => ({ rows: sql.includes("SELECT NOT EXISTS") ? [{ eligible: true }] : sql.includes("INSERT INTO public.restaurant_addons") ? [addon] : [] }));
});
afterAll(() => { if (previous === undefined) delete process.env.SUPABASE_SERVICE_ROLE_KEY; else process.env.SUPABASE_SERVICE_ROLE_KEY = previous; });
const card = { holderName: "Test Card", number: "4111111111111111", expiry: "12/30", ccv: "123", cpfCnpj: "12345678901", email: "test@example.com", postalCode: "12345678", addressNumber: "1", mobilePhone: "11987654321" };
const makeRequest = (body: object) => new Request("https://example.com/api/ia-plus/checkout", { method: "POST", headers: { "x-forwarded-for": "192.0.2.1", "content-type": "application/json" }, body: JSON.stringify({ restaurantId, ...body }) });

test("regular card uses the saved account phone and retains the original full-price subscription", async () => {
    const { requireRestaurantOwner } = jest.requireMock("@/lib/auth/restaurantOwner");
    requireRestaurantOwner.mockResolvedValue({ user: { id: "user", email: "test@example.com", phone: "+5511987654321" }, restaurant: { name: "QA" } });
    (asaasRequest as jest.Mock).mockResolvedValueOnce({ data: [] }).mockResolvedValueOnce({ data: [{ id: "cus-1" }] }).mockResolvedValueOnce({ id: "sub-1", status: "ACTIVE" });
    const response = await checkoutAddon(makeRequest({ paymentMethod: "credit_card", card: { ...card, mobilePhone: "" } }), IA_PLUS);
    expect(response.status).toBe(200);
    expect(asaasRequest).toHaveBeenCalledTimes(3);
    expect((asaasRequest as jest.Mock).mock.calls[2][0]).toBe("/subscriptions");
    expect(JSON.parse((asaasRequest as jest.Mock).mock.calls[2][1].body)).toMatchObject({ value: 49.99, externalReference: "addon-1", creditCard: { number: card.number }, creditCardHolderInfo: { phone: "11987654321" } });
});

test("card without any saved contact stops before provider calls", async () => {
    const response = await checkoutAddon(makeRequest({ paymentMethod: "credit_card", card: { ...card, mobilePhone: "" } }), IA_PLUS);
    expect(response.status).toBe(400);
    expect(asaasRequest).not.toHaveBeenCalled();
});

test.each([false, true])("Pix coupon=%s preserves the exact amount and provider path", async discounted => {
    const coupon = discounted ? createSupportCoupon(restaurantId, 50) : undefined;
    (createMercadoPagoPixCharge as jest.Mock).mockImplementation(async (input: { amount: number; externalReference: string }) => ({ id: "pix-1", paymentMethodId: "pix", amount: input.amount, externalReference: input.externalReference, status: "pending", qrCodeText: "test-pix" }));
    const response = await checkoutAddon(makeRequest({ paymentMethod: "pix", coupon }), IA_PLUS);
    expect(response.status).toBe(200);
    expect(createMercadoPagoPixCharge).toHaveBeenCalledWith(expect.objectContaining({ amount: discounted ? 25 : 49.99 }));
    expect(asaasRequest).not.toHaveBeenCalled();
    expect(await response.json()).toMatchObject({ paymentMethod: "pix", recurring: false, qrCodeText: "test-pix" });
});
