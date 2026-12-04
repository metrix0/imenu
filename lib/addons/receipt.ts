export type ReceiptPayment = {
    id: string;
    amount_cents: number;
    status: string;
    billing_type: string | null;
    paid_at: string | Date | null;
};

const CONFIRMED = new Set(["CONFIRMED", "COMPLETED", "APPROVED", "RECEIVED", "RECEIVED_IN_CASH"]);

export function canDownloadPlusReceipt(productKey: string, payment: ReceiptPayment): boolean {
    return productKey === "ia_plus"
        && CONFIRMED.has(payment.status.toUpperCase())
        && Number.isSafeInteger(payment.amount_cents)
        && payment.amount_cents > 0
        && Boolean(payment.id && payment.paid_at)
        && Number.isFinite(new Date(payment.paid_at ?? "").getTime());
}

export function receiptPaymentDate(value: NonNullable<ReceiptPayment["paid_at"]>): string {
    return new Intl.DateTimeFormat("pt-BR", {
        dateStyle: "short",
        timeZone: typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value) ? "UTC" : "America/Sao_Paulo",
    }).format(new Date(value));
}

export function receiptPaymentMethod(value: string | null): string {
    const labels: Record<string, string> = {
        PIX: "Pix", CREDIT_CARD: "Cartão de crédito", DEBIT_CARD: "Cartão de débito",
        BOLETO: "Boleto", CASH: "Dinheiro", TRANSFER: "Transferência", BANK_TRANSFER: "Transferência bancária", CARD: "Cartão",
    };
    return labels[(value ?? "").trim().toUpperCase()] || "Não informado";
}
