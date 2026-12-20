import { DELETE, PATCH } from "./route";
import { GET as getBilling } from "../billing/route";
import { query } from "@/lib/database/sql";
import { AsaasApiError, asaasRequest } from "@/lib/qr-table/asaas";
import { getCardRenewalChargeDate, saoPauloDateKey } from "@/lib/addons/expiry";

jest.mock("@/lib/auth/restaurantOwner", () => ({ requireRestaurantOwner: jest.fn(async () => ({})), RestaurantOwnerAuthError: class extends Error {} }));
jest.mock("@/lib/database/sql", () => ({ query: jest.fn(), withAdvisoryLock: (_key: string, callback: () => Promise<unknown>) => callback() }));
jest.mock("@/lib/qr-table/asaas", () => ({ ...jest.requireActual("@/lib/qr-table/asaas"), asaasRequest: jest.fn() }));

const end = new Date(Date.now() + 3 * 86_400_000).toISOString();
const chargeDate = getCardRenewalChargeDate(end, "card");
const addon = { id: "addon-1", restaurant_id: "restaurant-1", product_key: "ia_plus", payment_provider: "asaas", asaas_subscription_id: "sub-1", price_cents: 4999, current_period_ends_at: end, status: "canceled", renewal_kind: "card" };
const subscription = { id: "sub-1", status: "INACTIVE", billingType: "CREDIT_CARD", cycle: "MONTHLY", value: 49.99 };
const paymentList = (data: unknown[]) => ({ data, hasMore: false });
const request = (method: "DELETE" | "PATCH", expectedChargeDate = chargeDate) => new Request("https://example.com/api/addons/subscription", { method, headers: { "content-type": "application/json" }, body: JSON.stringify({ restaurantId: addon.restaurant_id, addonId: addon.id, expectedChargeDate }) });
const provider = asaasRequest as jest.Mock;
const database = query as jest.Mock;

beforeEach(() => {
    jest.clearAllMocks();
    provider.mockReset();
    database.mockReset();
    database.mockResolvedValueOnce({ rows: [addon] }).mockResolvedValue({ rows: [{ status: "active", current_period_ends_at: end }] });
});

test("suspends the same subscription, deletes only unpaid invoices, and preserves paid access", async () => {
    const paid = { id: "paid", status: "CONFIRMED" };
    const pending = { id: "pending", status: "PENDING" };
    const overdue = { id: "overdue", status: "OVERDUE" };
    provider.mockResolvedValueOnce({ ...subscription, status: "ACTIVE" }).mockResolvedValueOnce(subscription)
        .mockResolvedValueOnce(paymentList([paid, pending, overdue]))
        .mockResolvedValueOnce(pending).mockResolvedValueOnce({ deleted: true })
        .mockResolvedValueOnce(overdue).mockResolvedValueOnce({ deleted: true })
        .mockResolvedValueOnce(paymentList([paid]));

    const response = await DELETE(request("DELETE"));
    expect(response.status).toBe(200);
    expect(provider).toHaveBeenCalledWith("/subscriptions/sub-1", { method: "PUT", body: JSON.stringify({ status: "INACTIVE" }) });
    expect(provider.mock.calls.filter(([, options]) => options?.method === "DELETE").map(([path]) => path)).toEqual(["/payments/pending", "/payments/overdue"]);
    expect(database).toHaveBeenCalledWith(expect.stringContaining("UPDATE public.restaurant_addon_payments"), [addon.id, ["pending", "overdue"]]);
    expect(database).toHaveBeenCalledWith(expect.stringContaining("public.imenu_plus_card_due_date"), [addon.id, "sub-1"]);
    expect((await response.json()).currentPeriodEndsAt).toBe(end);
});

test("a failed cancellation cleanup remains retryable and does not commit cancellation", async () => {
    const pending = { id: "pending", status: "PENDING" };
    provider.mockResolvedValueOnce(subscription).mockResolvedValueOnce(paymentList([pending]))
        .mockResolvedValueOnce(pending).mockResolvedValueOnce({ deleted: true }).mockResolvedValueOnce(paymentList([pending]));
    expect((await DELETE(request("DELETE"))).status).toBe(409);
    expect(database).toHaveBeenCalledTimes(1);
});

test("reactivation preserves the subscription ID and schedules the current access expiry without card data", async () => {
    provider.mockResolvedValueOnce(subscription).mockResolvedValueOnce(paymentList([])).mockResolvedValueOnce(paymentList([]))
        .mockResolvedValueOnce({ ...subscription, status: "ACTIVE", nextDueDate: chargeDate });
    const response = await PATCH(request("PATCH"));
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ ok: true, nextDueDate: chargeDate, active: true });
    expect(provider).toHaveBeenCalledWith("/subscriptions/sub-1", { method: "PUT", body: JSON.stringify({ status: "ACTIVE", nextDueDate: chargeDate }) });
    expect(database).toHaveBeenCalledWith(expect.stringContaining("public.imenu_plus_has_access"), [addon.id, "sub-1"]);
});

test("a provider-side successful reactivation can be recovered without another PUT", async () => {
    provider.mockResolvedValueOnce({ ...subscription, status: "ACTIVE", nextDueDate: chargeDate })
        .mockResolvedValueOnce(paymentList([{ id: "next", status: "PENDING", dueDate: chargeDate }]));
    expect((await PATCH(request("PATCH"))).status).toBe(200);
    expect(provider.mock.calls.every(([, options]) => !options?.method)).toBe(true);
});

test("an already generated first invoice verifies the requested date even if Asaas advanced nextDueDate", async () => {
    provider.mockResolvedValueOnce(subscription).mockResolvedValueOnce(paymentList([])).mockResolvedValueOnce(paymentList([]))
        .mockResolvedValueOnce({ ...subscription, status: "ACTIVE", nextDueDate: "2099-01-01" })
        .mockResolvedValueOnce(paymentList([{ id: "first", status: "PENDING", dueDate: chargeDate }]));
    expect((await PATCH(request("PATCH"))).status).toBe(200);
    expect(provider.mock.calls.filter(([, options]) => options?.method === "PUT")).toHaveLength(1);
});

test("a deleted legacy subscription returns the existing checkout fallback", async () => {
    provider.mockRejectedValueOnce(new AsaasApiError("not found", 404));
    const response = await PATCH(request("PATCH"));
    expect(response.status).toBe(409);
    expect(await response.json()).toMatchObject({ cardUnavailable: true });
    expect(database).toHaveBeenCalledTimes(1);
});

test("expired access starts billing today and stays pending until payment confirmation", async () => {
    database.mockReset();
    database.mockResolvedValueOnce({ rows: [{ ...addon, current_period_ends_at: "2020-01-01T00:00:00Z" }] }).mockResolvedValueOnce({ rows: [{ status: "pending" }] });
    const today = saoPauloDateKey(new Date());
    provider.mockResolvedValueOnce(subscription).mockResolvedValueOnce(paymentList([])).mockResolvedValueOnce(paymentList([])).mockResolvedValueOnce({ ...subscription, status: "ACTIVE", nextDueDate: today });
    const response = await PATCH(request("PATCH", today));
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ nextDueDate: today, active: false });
    expect(provider).toHaveBeenCalledWith("/subscriptions/sub-1", { method: "PUT", body: JSON.stringify({ status: "ACTIVE", nextDueDate: today }) });
});

test("an earlier charge already processing prevents reactivation", async () => {
    provider.mockResolvedValueOnce(subscription).mockResolvedValueOnce(paymentList([{ id: "processing", status: "AUTHORIZED" }]))
        .mockResolvedValueOnce(paymentList([{ id: "processing", status: "AUTHORIZED" }]));
    expect((await PATCH(request("PATCH"))).status).toBe(409);
    expect(provider.mock.calls.every(([, options]) => !options?.method)).toBe(true);
    expect(database).toHaveBeenCalledTimes(1);
});

test.each([true, false])("billing offers saved-card reactivation only for a recoverable subscription (%s)", async available => {
    database.mockReset();
    database.mockResolvedValueOnce({ rows: [addon] }).mockResolvedValueOnce({ rows: [] });
    if (available) provider.mockResolvedValueOnce(subscription);
    else provider.mockRejectedValueOnce(new AsaasApiError("not found", 404));
    const response = await getBilling(new Request(`https://example.com/api/addons/billing?restaurantId=${addon.restaurant_id}`));
    expect(response.status).toBe(200);
    const payload = await response.json();
    expect(payload.addons[0].addon.card_reactivation_available).toBe(available);
    expect(payload.addons[0].addon.asaas_subscription_id).toBeUndefined();
});
