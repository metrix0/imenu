import { query } from "@/lib/database/sql";
import { activateMercadoPagoQrTablePrepaid, markMercadoPagoQrTablePaymentFailure } from "./mercadoPagoBilling";
import { sendAddonPurchaseWhatsApp } from "@/lib/services/addonPurchaseWhatsApp";

jest.mock("@/lib/database/sql", () => ({ query: jest.fn() }));
jest.mock("@/lib/services/addonPurchaseWhatsApp", () => ({
    sendAddonPurchaseWhatsApp: jest.fn(),
}));

beforeEach(() => {
    jest.clearAllMocks();
    (query as jest.Mock).mockResolvedValue({ rows: [] });
});

it("expires QR Mesa access immediately for refunded or canceled Mercado Pago payments", async () => {
    await markMercadoPagoQrTablePaymentFailure({
        addonId: "10000000-0000-4000-8000-000000000001",
        paymentId: "123",
        status: "refunded",
        expireAccess: true,
    });

    const [sql, values] = (query as jest.Mock).mock.calls[0];
    expect(String(sql)).toMatch(/WHEN\s+\$4\s+AND\s+\([\s\S]*?\) THEN NOW\(\)/);
    expect(String(sql)).toContain("product_key <> 'ia_plus'");
    expect(String(sql)).not.toContain("current_period_ends_at <= NOW()");
    expect(values[3]).toBe(true);
});

it.each(["canceled", "cancelled"])("protects previously paid Plus access when an unpaid Pix renewal is %s", async (status) => {
    await markMercadoPagoQrTablePaymentFailure({
        addonId: "10000000-0000-4000-8000-000000000001",
        paymentId: "123",
        status,
        expireAccess: true,
    });

    const [sql, values] = (query as jest.Mock).mock.calls[0];
    expect(String(sql)).toContain("OR $3 NOT IN ('CANCELED', 'CANCELLED')");
    expect(String(sql)).toContain("OR UPPER(COALESCE(mercadopago_order_status, '')) = 'APPROVED'");
    expect(String(sql)).toContain("ELSE current_period_ends_at");
    expect(String(sql)).toContain("AND mercadopago_order_id = $2");
    expect(values).toEqual(["10000000-0000-4000-8000-000000000001", "123", status.toUpperCase(), true]);
});

const activationInput = {
    addonId: "10000000-0000-4000-8000-000000000001",
    paymentId: "123",
    status: "approved",
    paidAt: "2026-10-17T16:43:34.000Z",
};

it("does not send a welcome when the already-approved Pix payment is rechecked", async () => {
    (query as jest.Mock).mockResolvedValue({ rows: [], rowCount: 0 });

    await activateMercadoPagoQrTablePrepaid(activationInput);

    const [sql] = (query as jest.Mock).mock.calls[0];
    expect(sql).toContain("AND mercadopago_order_id = $2");
    expect(sql).toContain("UPPER(COALESCE(mercadopago_order_status, '')) <> 'APPROVED'");
    expect(sendAddonPurchaseWhatsApp).not.toHaveBeenCalled();
});

it("welcomes only the request that newly approves a Pix payment, not later reconciliations", async () => {
    (query as jest.Mock)
        .mockResolvedValueOnce({ rows: [], rowCount: 1 })
        .mockResolvedValueOnce({ rows: [], rowCount: 0 });

    await activateMercadoPagoQrTablePrepaid(activationInput);
    await activateMercadoPagoQrTablePrepaid(activationInput);

    expect(sendAddonPurchaseWhatsApp).toHaveBeenCalledTimes(1);
    expect(sendAddonPurchaseWhatsApp).toHaveBeenCalledWith({
        addonId: activationInput.addonId,
        paymentId: activationInput.paymentId,
    });
});
