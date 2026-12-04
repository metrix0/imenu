import { readFile } from "node:fs/promises";
import { join } from "node:path";
import puppeteer from "puppeteer";
import { canDownloadPlusReceipt, receiptPaymentDate, receiptPaymentMethod, type ReceiptPayment } from "./receipt";

type ReceiptInput = { payment: ReceiptPayment; restaurantName: string };
type Assets = { logo: string; regular: string; bold: string };

const escapeHtml = (value: string) => value.replace(/[&<>"']/g, char => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
}[char] || char));

export function renderPlusReceiptHtml({ payment, restaurantName }: ReceiptInput, assets: Assets): string {
    if (!canDownloadPlusReceipt("ia_plus", payment)) throw new Error("Pagamento sem recibo disponível.");
    const amount = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" }).format(payment.amount_cents / 100);
    const detail = (label: string, value: string, wide = false) =>
        `<div${wide ? ' class="wide"' : ""}><dt>${escapeHtml(label)}</dt><dd${wide ? ' class="reference"' : ""}>${escapeHtml(value)}</dd></div>`;
    return `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src data:; font-src data:">
<title>Recibo de pagamento | iMenu Plus</title><style>
@font-face{font-family:iFood;src:url('data:font/ttf;base64,${assets.regular}');font-weight:400}
@font-face{font-family:iFood;src:url('data:font/ttf;base64,${assets.bold}');font-weight:700}
:root{--brand:#f14400;--action:#d93d00;--ink:#1d1d1d;--muted:#626973;--line:#e2e5e9;--canvas:#f7f8fa}
*{box-sizing:border-box}body{margin:0;background:white;color:var(--ink);font:14px/1.5 iFood,Arial,sans-serif;-webkit-font-smoothing:antialiased}
@page{size:A4;margin:18mm}
.receipt{background:white;border-top:4px solid var(--brand);padding:26px 0 0;max-width:175mm;margin:0 auto;break-inside:avoid;print-color-adjust:exact;-webkit-print-color-adjust:exact}
.receipt header{display:flex;align-items:center;justify-content:space-between;gap:14px;margin-bottom:34px}
.brand img{width:132px;height:auto;display:block}
.document-label{font-size:12px;color:var(--muted);text-align:right}.document-label strong{display:block;color:var(--ink);font-size:13px}
.receipt h1{font-size:26px;letter-spacing:-.65px;line-height:1.15;margin:0 0 7px;font-weight:700}.subtitle{color:var(--muted);margin:0;font-size:14px}
.total{margin:25px 0 27px;padding:19px 20px;background:var(--canvas);border:1px solid var(--line);border-radius:8px;display:flex;align-items:center;justify-content:space-between;gap:12px}
.total small{display:block;color:var(--muted);font-size:12px;margin-bottom:3px}.total strong{font-size:34px;font-weight:700;line-height:1.1;letter-spacing:-1.2px;white-space:nowrap}
.status{display:flex;align-items:center;gap:5px;color:#187443;font-size:12px;font-weight:700;white-space:nowrap}.status svg{width:16px;height:16px;flex:none}
.section-title{font-size:11px;font-weight:700;letter-spacing:.85px;color:var(--muted);text-transform:uppercase;margin:0 0 9px}
.details{margin:0;display:grid;grid-template-columns:1fr 1fr;gap:16px 22px;padding:0 0 23px;border-bottom:1px solid var(--line)}
.details dt{font-size:12px;color:var(--muted);margin:0 0 3px}.details dd{margin:0;font-size:14px;font-weight:700;overflow-wrap:anywhere}
.details .wide{grid-column:1/-1}.details .reference{font-weight:400;font-size:12px;font-family:ui-monospace,Consolas,monospace;color:var(--muted)}
.items{margin:21px 0 0}.row{display:flex;justify-content:space-between;gap:12px;padding:9px 0;font-size:14px}.row .value{white-space:nowrap;text-align:right;font-variant-numeric:tabular-nums}
.row.final{border-top:1px solid var(--line);font-weight:700;margin-top:5px;padding-top:13px;font-size:15px}
.receipt footer{border-top:1px solid var(--line);margin-top:24px;padding-top:17px;display:flex;justify-content:space-between;gap:16px;font-size:11px;color:var(--muted)}
.receipt footer strong{display:block;font-size:12px;color:var(--ink);margin-bottom:2px}.receipt footer a{color:var(--action);text-decoration:none}
</style></head><body><article class="receipt">
<header><div class="brand"><img alt="iMenu Plus" src="data:image/png;base64,${assets.logo}"></div><div class="document-label"><strong>Recibo de pagamento</strong>Assinatura mensal</div></header>
<h1>Recibo de pagamento</h1><p class="subtitle">Assinatura mensal iMenu Plus</p>
<div class="total"><div><small>Valor pago</small><strong>${escapeHtml(amount)}</strong></div><span class="status"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><circle cx="12" cy="12" r="9"/><path d="m8 12 2.5 2.5L16 9" stroke-linecap="round" stroke-linejoin="round"/></svg>Pagamento confirmado</span></div>
<h2 class="section-title">Dados do pagamento</h2><dl class="details">
${detail("Estabelecimento", restaurantName)}${detail("Data do pagamento", receiptPaymentDate(payment.paid_at!))}${detail("Forma de pagamento", receiptPaymentMethod(payment.billing_type))}${detail("Identificador do pagamento", payment.id, true)}
</dl><section class="items"><h2 class="section-title">Descrição</h2><div class="row"><span>iMenu Plus · assinatura mensal</span><span class="value">${escapeHtml(amount)}</span></div><div class="row final"><span>Total pago</span><span class="value">${escapeHtml(amount)}</span></div></section>
<footer><div><strong>iMenu</strong><a href="https://imenuapp.com.br">imenuapp.com.br</a></div><div>Recibo de pagamento.<br>Não substitui nota fiscal.</div></footer>
</article></body></html>`;
}

async function loadAssets(): Promise<Assets> {
    const root = join(process.cwd(), "public");
    const [logo, regular, bold] = await Promise.all([
        readFile(join(root, "logos", "PlusCombinationMarkLogo_Brand.png")),
        readFile(join(root, "fonts", "iFoodRCTextos-Regular.ttf")),
        readFile(join(root, "fonts", "iFoodRCTextos-Bold.ttf")),
    ]);
    return { logo: logo.toString("base64"), regular: regular.toString("base64"), bold: bold.toString("base64") };
}

export async function buildPlusReceiptPdf(input: ReceiptInput): Promise<Uint8Array> {
    const html = renderPlusReceiptHtml(input, await loadAssets());
    const browser = await puppeteer.launch({
        headless: true,
        args: ["--no-sandbox", "--disable-setuid-sandbox", "--disable-dev-shm-usage"],
        timeout: 15000,
    });
    try {
        const page = await browser.newPage();
        await page.setContent(html, { waitUntil: "load", timeout: 10000 });
        return await page.pdf({ format: "A4", preferCSSPageSize: true, printBackground: true, timeout: 15000 });
    } finally {
        await browser.close();
    }
}
