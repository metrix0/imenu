import { checkoutAddon } from "./checkout";
import { IA_PLUS } from "./products";
import { getCardRenewalChargeDate } from "./expiry";
import { createSupportCoupon } from "./supportCoupon";
import { query } from "@/lib/database/sql";
import { asaasRequest } from "@/lib/qr-table/asaas";
import { createMercadoPagoPixCharge } from "@/lib/payments/mercadoPagoPix";
import { setMercadoPagoQrTablePending } from "@/lib/qr-table/mercadoPagoBilling";

jest.mock("@/lib/auth/restaurantOwner", () => ({ requireRestaurantOwner: jest.fn(async () => ({ user: { id: "user", email: "test@example.com" }, restaurant: { name: "QA" } })), RestaurantOwnerAuthError: class extends Error {} }));
jest.mock("@/lib/analytics/affiliateAttribution", () => ({ rememberAffiliateReferral: jest.fn() }));
jest.mock("@/lib/database/sql", () => ({ query: jest.fn(), withAdvisoryLock: (_key: string, callback: () => Promise<unknown>) => callback() }));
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

const canceledCard = {
    ...addon,
    status: "canceled",
    payment_provider: "asaas",
    asaas_subscription_id: "old-subscription",
    current_period_ends_at: new Date(Date.now() + 3 * 86_400_000).toISOString(),
    renewal_kind: "card",
};

test("early Pix renewal of a paid canceled card preserves the remaining access", async () => {
    (query as jest.Mock).mockResolvedValueOnce({ rows: [canceledCard] });
    (asaasRequest as jest.Mock).mockResolvedValueOnce(undefined);
    (createMercadoPagoPixCharge as jest.Mock).mockImplementation(async (input: { amount: number; externalReference: string }) => ({ id: "new-pix", paymentMethodId: "pix", amount: input.amount, externalReference: input.externalReference, status: "pending", qrCodeText: "test-pix" }));

    const response = await checkoutAddon(makeRequest({ paymentMethod: "pix", renew: true }), IA_PLUS);
    expect(response.status).toBe(200);
    expect(setMercadoPagoQrTablePending).toHaveBeenCalledWith(expect.objectContaining({ addonId: canceledCard.id, paymentId: "new-pix", preserveAccess: true }));
});

test.each([
    canceledCard,
    { ...canceledCard, status: "active", payment_provider: "mercadopago", asaas_subscription_id: null, renewal_kind: "pix" },
])("early card renewal schedules the existing period's expiry (%o)", async (existingAddon) => {
    const expectedChargeDate = getCardRenewalChargeDate(existingAddon.current_period_ends_at, existingAddon.renewal_kind as "card" | "pix");
    expect(expectedChargeDate).not.toBeNull();
    (query as jest.Mock).mockResolvedValueOnce({ rows: [existingAddon] });
    const provider = asaasRequest as jest.Mock;
    provider.mockResolvedValueOnce({ data: [] }).mockResolvedValueOnce({ data: [{ id: "cus-1" }] });
    if (existingAddon.asaas_subscription_id) provider.mockResolvedValueOnce({ id: existingAddon.asaas_subscription_id, status: "INACTIVE" });
    provider.mockResolvedValueOnce({ id: "new-subscription", status: "ACTIVE" });

    const response = await checkoutAddon(makeRequest({ paymentMethod: "credit_card", renew: true, card, expectedChargeDate }), IA_PLUS);
    expect(response.status).toBe(200);
    const creation = provider.mock.calls.find(([path]) => path === "/subscriptions");
    expect(JSON.parse(creation![1].body)).toMatchObject({ nextDueDate: expectedChargeDate, cycle: "MONTHLY" });
    expect(await response.json()).toMatchObject({ active: false, recurring: true, transactionId: "new-subscription", paymentStatus: "SCHEDULED", scheduledChargeDate: expectedChargeDate });
    expect(query).toHaveBeenCalledWith(expect.stringContaining("status = CASE WHEN $4 THEN 'active' WHEN $3 THEN status ELSE 'pending' END"), [existingAddon.id, "new-subscription", true, true]);
});

test("replacing a card cannot create a second subscription if an earlier reactivation already succeeded remotely", async () => {
    (query as jest.Mock).mockResolvedValueOnce({ rows: [canceledCard] });
    (asaasRequest as jest.Mock).mockResolvedValueOnce({ data: [] }).mockResolvedValueOnce({ data: [{ id: "cus-1" }] }).mockResolvedValueOnce({ id: canceledCard.asaas_subscription_id, status: "ACTIVE" });
    const response = await checkoutAddon(makeRequest({ paymentMethod: "credit_card", renew: true, card }), IA_PLUS);
    expect(response.status).toBe(409);
    expect((asaasRequest as jest.Mock).mock.calls.some(([path]) => path === "/subscriptions")).toBe(false);
});

test("a retry recovers a matching future card subscription without creating another one", async () => {
    const expectedChargeDate = getCardRenewalChargeDate(canceledCard.current_period_ends_at, "card");
    (query as jest.Mock).mockResolvedValueOnce({ rows: [canceledCard] });
    (asaasRequest as jest.Mock).mockResolvedValueOnce({ data: [{ id: "scheduled-subscription", nextDueDate: expectedChargeDate }] }).mockResolvedValueOnce({ data: [{ dueDate: expectedChargeDate, status: "PENDING" }] });
    const response = await checkoutAddon(makeRequest({ paymentMethod: "credit_card", renew: true, card, expectedChargeDate }), IA_PLUS);
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ paymentStatus: "SCHEDULED", scheduledChargeDate: expectedChargeDate, transactionId: "scheduled-subscription" });
    expect(asaasRequest).toHaveBeenCalledTimes(2);
});

test("a stale charge date stops before calling Asaas", async () => {
    (query as jest.Mock).mockResolvedValueOnce({ rows: [canceledCard] });
    const response = await checkoutAddon(makeRequest({ paymentMethod: "credit_card", renew: true, card, expectedChargeDate: "2000-01-01" }), IA_PLUS);
    expect(response.status).toBe(409);
    expect(asaasRequest).not.toHaveBeenCalled();
});

test.each([
    { status: "active", renewal_kind: null, renew: true },
    { status: "canceled", renewal_kind: null, renew: true },
    { status: "canceled", renewal_kind: "card", renew: false },
])("active access remains protected without an eligible manual renewal: %o", async ({ renew, ...state }) => {
    (query as jest.Mock).mockResolvedValueOnce({ rows: [{ ...canceledCard, ...state }] });
    const response = await checkoutAddon(makeRequest({ paymentMethod: "pix", renew }), IA_PLUS);
    expect(response.status).toBe(409);
    expect(asaasRequest).not.toHaveBeenCalled();
    expect(createMercadoPagoPixCharge).not.toHaveBeenCalled();
});
