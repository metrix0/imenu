import { buildMobileReceiptPdf, layoutMobileReceipt, DEFAULT_MOBILE_PRINT, parseMobilePrintSettings, SAMPLE_RECEIPT } from "../mobileReceipt";

function pdfText(bytes: Uint8Array) { return Buffer.from(bytes).toString("ascii"); }
function contentText(pdf: string) {
    return [...pdf.matchAll(/<([0-9a-f]+)> Tj/g)].map(match => Buffer.from(match[1], "hex").toString("latin1")).join("\n");
}

describe("mobile receipt PDF", () => {
    it("defaults to disabled and normalizes untrusted settings", () => {
        expect(parseMobilePrintSettings(null)).toEqual(DEFAULT_MOBILE_PRINT);
        expect(parseMobilePrintSettings({ enabled: "true", paper: 80, showTotals: false })).toMatchObject({ enabled: false, paper: "58", showTotals: false });
        const legacy = parseMobilePrintSettings({ itemSize: "normal", orderSize: "normal", totalSize: "normal", spacing: "compact", showOrderNumber: false, showOrderTime: false, showSubitems: false, showObservations: false });
        expect(legacy).toEqual(DEFAULT_MOBILE_PRINT);
    });
    it.each([["58", "164.41"], ["80", "226.77"], ["a4", "595.28"]] as const)("generates valid %s paper with correct PDF offsets", (paper, width) => {
        const pdf = pdfText(buildMobileReceiptPdf(SAMPLE_RECEIPT, { ...DEFAULT_MOBILE_PRINT, paper }));
        expect(pdf).toContain("/MediaBox [0 0 " + width);
        expect(pdf).toMatch(/^%PDF-1\.4/);
        const offset = Number(pdf.match(/startxref\n(\d+)/)?.[1]);
        expect(pdf.slice(offset, offset + 4)).toBe("xref");
        const xrefs = pdf.slice(offset).matchAll(/(\d{10}) 00000 n /g);
        let i = 1;
        for (const entry of xrefs) { expect(pdf.slice(Number(entry[1]))).toMatch(new RegExp("^" + i++ + " 0 obj")); }
        expect(i).toBeGreaterThan(5);
        expect(contentText(pdf)).toContain("Sem cebola");
        expect(contentText(pdf)).toContain("R$ 46,00");
    });
    it("preserves receipt data and conditional fields", () => {
        const settings = { ...DEFAULT_MOBILE_PRINT, showCustomerName: false, showItemPrices: false, showTotals: false, showPayment: false };
        const text = contentText(pdfText(buildMobileReceiptPdf(SAMPLE_RECEIPT, settings)));
        expect(text).not.toContain("Maria");
        expect(text).toContain("Bacon");
        expect(text).toContain("Sem cebola");
        expect(text).toContain("PEDIDO #42");
        expect(text).not.toContain("R$");
        expect(text).toContain("X-Burger");
    });
    it("normalizes layout settings and retains existing choices", () => {
        const settings = parseMobilePrintSettings({
            title: "ENTREGA", paper: "80", showItemPrices: false,
            layout: { sections: ["footer", "unknown", "items", "footer"], spacing: "compact", itemSize: "extra", orderSize: "huge" },
        });
        expect(settings).toMatchObject({
            title: "ENTREGA", paper: "80", showItemPrices: false,
            layout: { spacing: "compact", itemSize: "extra", orderSize: "extra" },
        });
        expect(settings.layout.sections).toEqual(["footer", "items", "orderNumber", "customerName", "customerPhone", "address", "totals", "payment", "orderTime"]);
        expect(parseMobilePrintSettings(JSON.parse(JSON.stringify(settings)))).toEqual(settings);
    });
    it("prints with a legacy settings snapshot already cached in the browser", () => {
        const { layout: _layout, ...legacy } = DEFAULT_MOBILE_PRINT;
        const text = contentText(pdfText(buildMobileReceiptPdf(SAMPLE_RECEIPT, { ...legacy, title: "BALCÃO" })));
        expect(text).toContain("BALCÃO");
        expect(text).toContain("PEDIDO #42");
    });
    it("applies the custom order, spacing and sizes to both preview and PDF", () => {
        const settings = parseMobilePrintSettings({
            footer: "Volte sempre", paper: "80",
            layout: { sections: ["footer", "items", "customerName"], spacing: "compact", itemSize: "extra", showSubitems: false, showObservations: false, showOrderTime: false },
        });
        const preview = layoutMobileReceipt(SAMPLE_RECEIPT, settings)[0];
        const normal = layoutMobileReceipt(SAMPLE_RECEIPT, { ...DEFAULT_MOBILE_PRINT, paper: "80" })[0];
        expect(preview.lines.find(line => line.text.includes("X-Burger"))?.size).toBeGreaterThan(normal.lines.find(line => line.text.includes("X-Burger"))!.size);
        expect(preview.height).toBeLessThan(layoutMobileReceipt(SAMPLE_RECEIPT, {
            ...settings, layout: { ...settings.layout, spacing: "spacious" },
        })[0].height);
        const text = contentText(pdfText(buildMobileReceiptPdf(SAMPLE_RECEIPT, settings)));
        expect(text).toEqual(preview.lines.filter(line => line.text).map(line => line.text).join("\n"));
        expect(text).toMatch(/Volte sempre[\s\S]*X-Burger[\s\S]*Maria/);
        expect(text).not.toMatch(/Bacon|Sem cebola|26\/09\/2026/);
    });
    it("shares the preview layout with the PDF and scales all text together", () => {
        const normal = layoutMobileReceipt(SAMPLE_RECEIPT, DEFAULT_MOBILE_PRINT)[0];
        const settings = { ...DEFAULT_MOBILE_PRINT, textSize: "large" as const, title: "TESTE" };
        const large = layoutMobileReceipt(SAMPLE_RECEIPT, settings)[0];
        expect(large.lines.find(line => line.text === "TESTE")?.size).toBeGreaterThan(normal.lines[0].size);
        const pdf = pdfText(buildMobileReceiptPdf(SAMPLE_RECEIPT, settings));
        expect(contentText(pdf)).toContain("TESTE");
        expect(pdf).toContain(`/MediaBox [0 0 ${large.width.toFixed(2)} ${large.height.toFixed(2)}]`);
    });
    it("handles table, pickup and scheduled delivery correctly", () => {
        const table = { ...SAMPLE_RECEIPT, order: { ...SAMPLE_RECEIPT.order, is_delivery: "mesa", table_name_snapshot: "Mesa 5" } };
        const text = contentText(pdfText(buildMobileReceiptPdf(table, DEFAULT_MOBILE_PRINT)));
        expect(text).toContain("Mesa 5");
        expect(text).not.toContain("Rua Exemplo");
        expect(text).not.toContain("Pix");
        const scheduled = { ...SAMPLE_RECEIPT, order: { ...SAMPLE_RECEIPT.order, is_delivery: "retirada", scheduled_for: "2026-09-26T15:30:00Z", customer_name: "João" } };
        const hideNumber = parseMobilePrintSettings({ layout: { showOrderNumber: false } });
        const pickup = contentText(pdfText(buildMobileReceiptPdf(scheduled, hideNumber)));
        expect(pickup).toContain("AGENDADO");
        expect(pickup).not.toContain("PEDIDO #42");
        expect(pickup).toContain("RETIRADA:");
        expect(pickup).toContain("João");
        expect(pickup).not.toContain("Rua Exemplo");
    });
    it("wraps long names and observations and splits long receipts", () => {
        const item = { ...SAMPLE_RECEIPT.items[0], name: "A".repeat(200), observation: "Observação ".repeat(100) };
        const pdf = pdfText(buildMobileReceiptPdf({ ...SAMPLE_RECEIPT, items: Array.from({ length: 20 }, () => item) }, DEFAULT_MOBILE_PRINT));
        expect(Number(pdf.match(/\/Count (\d+)/)?.[1])).toBeGreaterThan(1);
        expect(contentText(pdf)).toContain("Observação");
    });
});
