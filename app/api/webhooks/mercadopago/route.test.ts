import { POST } from "./route";
import { sendConfirmedMetaPixPurchase } from "@/lib/analytics/metaServer";
import { query, withTransaction } from "@/lib/database/sql";
import { getMercadoPagoPixPayment } from "@/lib/payments/mercadoPagoPix";
import { activateMercadoPagoQrTablePrepaid } from "@/lib/qr-table/mercadoPagoBilling";
import { notifyOrderReady } from "@/lib/push/server";

jest.mock("@/lib/analytics/metaServer", () => ({ sendConfirmedMetaPixPurchase: jest.fn() }));
jest.mock("@/lib/database/sql", () => ({ query: jest.fn(), withTransaction: jest.fn() }));
jest.mock("@/lib/payments/mercadoPagoPix", () => ({ getMercadoPagoPixPayment: jest.fn(), isMercadoPagoPixFailureStatus: jest.fn() }));
jest.mock("@/lib/qr-table/mercadoPagoBilling", () => ({ activateMercadoPagoQrTablePrepaid: jest.fn(), saveMercadoPagoQrTablePayment: jest.fn(), markMercadoPagoQrTablePaymentFailure: jest.fn() }));
jest.mock("@/lib/database/supabaseServerClient", () => ({ createSupabaseServerClient: jest.fn() }));
jest.mock("@/lib/push/server", () => ({ notifyOrderReady: jest.fn() }));
jest.mock("@/lib/delivery/integrations", () => ({ dispatchCourier: jest.fn() }));
jest.mock("@/lib/services/whatsappNotification", () => ({ notifyOrderStatusUpdate: jest.fn() }));
import { dispatchCourier } from "@/lib/delivery/integrations";
const id = "10000000-0000-4000-8000-000000000001";
const payment = { id: "123", amount: 20, status: "approved", paymentMethodId: "pix", externalReference: id, paidAt: "2026-09-30T12:00:00Z" };
const order = { id, status: "pending_online_payment", total_cents: 2000, payment_ref: "123", payment_method: "pix", restaurant_id: "restaurant1" };
const send = () => POST(new Request("https://example.com/api/webhooks/mercadopago", { method: "POST", body: JSON.stringify({ type: "payment", data: { id: "123" } }) }));
beforeEach(() => {
    jest.resetAllMocks();
    jest.spyOn(console, "error").mockImplementation(() => undefined);
    (getMercadoPagoPixPayment as jest.Mock).mockResolvedValue(payment);
    (query as jest.Mock).mockResolvedValue({ rows: [order] });
});
afterEach(() => jest.restoreAllMocks());
it.each([{ amount: 21 }, { id: "other" }, { paymentMethodId: "card" }])("ignores unverified payment details %j", async change => {
    (getMercadoPagoPixPayment as jest.Mock).mockResolvedValue({ ...payment, ...change });
    expect((await send()).status).toBe(200);
    expect(withTransaction).not.toHaveBeenCalled();
});
it("only confirms an existing pending automatic refund for the matched payment", async () => {
    jest.mocked(query).mockResolvedValue({ rows: [{ ...order, status: "canceled" }], rowCount: 1 });
    jest.mocked(getMercadoPagoPixPayment).mockResolvedValue({
        ...payment, status: "refunded", feeCents: null, qrCodeText: null, qrCodeBase64: null, qrCodeUrl: null,
    });
    const sql = jest.fn().mockResolvedValue({ rows: [], rowCount: 0 });
    jest.mocked(withTransaction).mockImplementation(callback => callback({ query: sql } as never));

    expect((await send()).status).toBe(200);
    expect(sql).toHaveBeenNthCalledWith(1, expect.stringContaining("FOR UPDATE"), [id]);
    expect(sql).toHaveBeenNthCalledWith(2, expect.stringContaining("pix_auto_refund_status = 'pending'"), [id, "123"]);
    expect(sql.mock.calls[1][0]).toContain("pix_auto_refund_status = 'confirmed'");
    expect(notifyOrderReady).not.toHaveBeenCalled();
});

it("retries lookup failures instead of acknowledging them", async () => {
    (getMercadoPagoPixPayment as jest.Mock).mockRejectedValue(new Error("offline"));
    expect((await send()).status).toBe(500);
});
it("confirms order and print job in one transaction before notifying", async () => {
    const sql = jest.fn()
        .mockResolvedValueOnce({ rows: [order], rowCount: 1 })
        .mockResolvedValueOnce({ rows: [{ id }], rowCount: 1 })
        .mockResolvedValueOnce({ rows: [{ id: "print1" }], rowCount: 1 })
        .mockResolvedValueOnce({ rows: [], rowCount: 0 });
    (withTransaction as jest.Mock).mockImplementation(callback => callback({ query: sql }));
    expect((await send()).status).toBe(200);
    expect(sql.mock.calls[0][0]).toContain("FOR UPDATE");
    expect(sql.mock.calls[2][0]).toContain("INSERT INTO public.print_jobs");
    expect(notifyOrderReady).toHaveBeenCalledWith(id);
});
it("does not resend the owner notification for an already processed approved webhook", async () => {
    const paidOrder = { ...order, status: "paid" };
    const sql = jest.fn()
        .mockResolvedValueOnce({ rows: [paidOrder], rowCount: 1 })
        .mockResolvedValueOnce({ rows: [], rowCount: 0 })
        .mockResolvedValueOnce({ rows: [], rowCount: 0 });
    (withTransaction as jest.Mock).mockImplementation(callback => callback({ query: sql }));
    expect((await send()).status).toBe(200);
    expect(notifyOrderReady).not.toHaveBeenCalled();
});
it("returns retryable failure if transactional print enqueue fails", async () => {
    (withTransaction as jest.Mock).mockRejectedValue(new Error("print insert failed"));
    expect((await send()).status).toBe(500);
    expect(notifyOrderReady).not.toHaveBeenCalled();
});
it("activates QR Mesa without prematurely marking it approved", async () => {
    (getMercadoPagoPixPayment as jest.Mock).mockResolvedValue({ ...payment, amount: 5, externalReference: `qr-table:${id}:renewal` });
    (query as jest.Mock).mockResolvedValue({ rows: [{ id, payment_provider: "mercadopago", mercadopago_order_id: "123" }] });
    expect((await send()).status).toBe(200);
    expect(activateMercadoPagoQrTablePrepaid).toHaveBeenCalledWith(expect.objectContaining({ addonId: id, paymentId: "123" }));
    expect(query).toHaveBeenCalledTimes(1);
});

it("acknowledges a stale QR Mesa webhook after the addon switched providers", async () => {
    (getMercadoPagoPixPayment as jest.Mock).mockResolvedValue({
        ...payment,
        amount: 5,
        externalReference: `qr-table:${id}:stale`,
    });
    (query as jest.Mock).mockResolvedValue({
        rows: [
            {
                id,
                payment_provider: "asaas",
                mercadopago_order_id: "123",
            },
        ],
    });

    expect((await send()).status).toBe(200);
    expect(activateMercadoPagoQrTablePrepaid).not.toHaveBeenCalled();
});

it("keeps the QR Mesa creation race retryable until the payment reference is saved", async () => {
    (getMercadoPagoPixPayment as jest.Mock).mockResolvedValue({
        ...payment,
        amount: 5,
        externalReference: `qr-table:${id}:race`,
    });
    (query as jest.Mock).mockResolvedValue({
        rows: [
            {
                id,
                payment_provider: null,
                mercadopago_order_id: null,
            },
        ],
    });

    expect((await send()).status).toBe(500);
    expect(activateMercadoPagoQrTablePrepaid).not.toHaveBeenCalled();
});

it.each([
    [49.99, "ia-plus", true],
    [5, "ia-plus", false],
    [49.99, "qr-table", false],
])("iMenu Plus Pix validates amount %s and reference %s before granting access", async (amount, prefix, activates) => {
    (getMercadoPagoPixPayment as jest.Mock).mockResolvedValue({ ...payment, amount, externalReference: `${prefix}:${id}:cycle` });
    (query as jest.Mock).mockResolvedValue({ rows: [{ id, product_key: "ia_plus", payment_provider: "mercadopago", mercadopago_order_id: "123" }] });
    expect((await send()).status).toBe(200);
    expect(activateMercadoPagoQrTablePrepaid).toHaveBeenCalledTimes(activates ? 1 : 0);
});

it.each([490,500])("reconciles a historical QR payment of %i cents after QR becomes free",async(price_cents)=>{
 (getMercadoPagoPixPayment as jest.Mock).mockResolvedValue({...payment,amount:price_cents/100,externalReference:`qr-table:${id}:legacy`});
 (query as jest.Mock).mockResolvedValue({rows:[{id,product_key:"qr_code_mesa",price_cents,payment_provider:"mercadopago",mercadopago_order_id:"123"}]});
 expect((await send()).status).toBe(200);
 expect(activateMercadoPagoQrTablePrepaid).toHaveBeenCalledWith(expect.objectContaining({addonId:id,paymentId:"123"}));
});

it("sends the Pix conversion after the approved payment transaction", async () => {
    const trackedOrder = { ...order, meta_capi_enabled: true };
    jest.mocked(query).mockResolvedValue({ rows: [trackedOrder] } as never);
    const sql = jest.fn()
        .mockResolvedValueOnce({ rows: [trackedOrder], rowCount: 1 })
        .mockResolvedValueOnce({ rows: [{ id }], rowCount: 1 })
        .mockResolvedValueOnce({ rows: [], rowCount: 0 }) // print job already exists
        .mockResolvedValueOnce({ rows: [], rowCount: 0 }); // auto-accept disabled
    jest.mocked(withTransaction).mockImplementation(async callback => {
        const result = await callback({ query: sql } as never);
        expect(sendConfirmedMetaPixPurchase).not.toHaveBeenCalled();
        return result;
    });
    expect((await send()).status).toBe(200);
    expect(sql).toHaveBeenCalledTimes(4);
    expect(sql.mock.calls[3][0]).toContain("r.auto_accept_orders IS TRUE");
    expect(sql.mock.calls[3][1]).toEqual([id, "paid"]);
    expect(dispatchCourier).not.toHaveBeenCalled();
    expect(sendConfirmedMetaPixPurchase).toHaveBeenCalledWith(id, order.restaurant_id, payment.paidAt);
});

it("does not count an online order that has not been paid", async () => {
    jest.mocked(query).mockResolvedValue({ rows: [{ ...order, status: "canceled", meta_capi_enabled: true }] } as never);
    jest.mocked(getMercadoPagoPixPayment).mockResolvedValue({ ...payment, status: "pending" } as never);
    expect((await send()).status).toBe(200);
    expect(sendConfirmedMetaPixPurchase).not.toHaveBeenCalled();
});

it("auto-accepts only the newly confirmed Pix payment and dispatches once", async () => {
    const sql = jest.fn()
        .mockResolvedValueOnce({ rows: [order], rowCount: 1 })
        .mockResolvedValueOnce({ rows: [{ id }], rowCount: 1 })
        .mockResolvedValueOnce({ rows: [{ id: "print1" }], rowCount: 1 })
        .mockResolvedValueOnce({ rows: [{ id }], rowCount: 1 });
    (withTransaction as jest.Mock).mockImplementation(callback => callback({ query: sql }));
    expect((await send()).status).toBe(200);
    expect(sql.mock.calls[3][0]).toContain("r.auto_accept_orders IS TRUE");
    expect(sql.mock.calls[3][1]).toEqual([id, "paid"]);
    expect(dispatchCourier).toHaveBeenCalledTimes(1);
    expect(dispatchCourier).toHaveBeenCalledWith(id);
    sql.mockReset().mockResolvedValueOnce({ rows: [{ ...order, status: "preparing", payment_paid_at: payment.paidAt }], rowCount: 1 });
    expect((await send()).status).toBe(200);
    expect(dispatchCourier).toHaveBeenCalledTimes(1);
});
