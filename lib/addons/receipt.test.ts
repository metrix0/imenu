import { canDownloadPlusReceipt, receiptPaymentDate, receiptPaymentMethod } from "./receipt";
import { renderPlusReceiptHtml } from "./receiptPdf";

const payment = { id: "payment-1", amount_cents: 2500, status: "APPROVED", billing_type: "PIX", paid_at: new Date("2026-12-04T02:00:00Z") };
const assets = { logo: "", regular: "", bold: "" };

test("uses historical amount, Pix and São Paulo date without inventing discounts", () => {
    const html = renderPlusReceiptHtml({ payment, restaurantName: "Café & <Bistrô>" }, assets);
    expect(html).toContain("25,00");
    expect(html).not.toContain("49,99");
    expect(html).not.toContain("Desconto aplicado");
    expect(html).toContain("03/12/2026");
    expect(html).toContain(">Pix<");
    expect(html).toContain("Café &amp; &lt;Bistrô&gt;");
    expect(html).not.toContain("Não substitui nota fiscal");
    expect(html).not.toContain("Recibo de pagamento.");
    expect(html).toContain("<footer><div><strong>iMenu</strong>");
});
test("supports credit card and date-only records", () => {
    expect(receiptPaymentMethod("CREDIT_CARD")).toBe("Cartão de crédito");
    expect(receiptPaymentDate("2026-12-04")).toBe("04/12/2026");
});
test.each([null, "", "invalid"])("requires an actual paid date: %s", paid_at => {
    expect(canDownloadPlusReceipt("ia_plus", { ...payment, paid_at })).toBe(false);
});
test("rejects legacy QR and zero payments", () => {
    expect(canDownloadPlusReceipt("qr_code_mesa", payment)).toBe(false);
    expect(canDownloadPlusReceipt("ia_plus", { ...payment, amount_cents: 0 })).toBe(false);
});
