import { renderToStaticMarkup } from "react-dom/server";
import React from "react";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import PlanosPage from "@/app/painel/planos/page";
import PanelAppearance from "@/components/ui/PanelAppearance";
import { IA_PLUS_BENEFITS, IA_PLUS_BONUSES } from "@/lib/addons/products";
import QrCodeMesaSettingsSection from "../QrCodeMesaSettingsSection";

jest.mock("next/navigation", () => ({
    usePathname: () => "/painel/planos",
    useParams: () => ({}),
}));
jest.mock("@/app/painel/planos/planos.css", () => ({}));
jest.mock("@/lib/stores/restaurant-owner/creationStore", () => ({
    useCreationStore: () => ({ restaurantId: "fixture", setRestaurantId: jest.fn() }),
}));
jest.mock("@/lib/database/supabaseClient", () => ({ supabase: {} }));
jest.mock("@/lib/qr-table/analytics", () => ({ captureQrTableEvent: jest.fn() }));
jest.mock("@/lib/qr-table/clientApi", () => ({ qrTableAuthenticatedFetch: jest.fn() }));
jest.mock("@/components/restaurant-owner/mesas/QrCodeMesaSalesModal", () => () => null);
jest.mock("@/components/restaurant-owner/mesas/QrCodeMesaCheckoutModal", () => () => null);
jest.mock("@/components/restaurant-owner/ia-vendas/IaPlusSalesModal", () => () => null);
jest.mock("@/components/ui/ConfirmModal", () => () => null);

const makeAddon = (productKey: string, overrides = {}) => ({
    id: productKey,
    restaurant_id: "fixture",
    product_key: productKey,
    status: "active",
    price_cents: productKey === "ia_plus" ? 4999 : 500,
    billing_cycle: "monthly",
    payment_provider: "asaas",
    payzu_payment_method: null,
    payzu_recurrence_id: null,
    payzu_payment_status: null,
    current_period_ends_at: "2026-11-07T12:00:00.000Z",
    ...overrides,
});
const payment = {
    id: "payment",
    amount_cents: 500,
    status: "CONFIRMED",
    billing_type: "PIX",
    due_date: "2026-10-07",
    paid_at: "2026-10-07T12:00:00.000Z",
    invoice_url: "https://example.com/invoice",
    created_at: "2026-10-07T12:00:00.000Z",
};
const fixtures = {
    empty: { addons: [] },
    active: { addons: [
        { addon: makeAddon("ia_plus"), active: true, payments: [payment] },
        { addon: makeAddon("qr_code_mesa", { payment_provider: "mercadopago" }), active: true, payments: [payment] },
    ] },
    mixed: { addons: [
        { addon: makeAddon("qr_code_mesa", { payment_provider: "payzu", payzu_payment_method: "PIX", status: "canceled" }), active: true, payments: [payment] },
    ] },
    prepaidPlus: { addons: [
        { addon: makeAddon("ia_plus", { status: "canceled", payment_provider: "mercadopago", current_period_ends_at: "2026-12-07T12:00:00.000Z" }), active: true, payments: [payment] },
    ] },
    canceledCardPlus: { addons: [
        { addon: makeAddon("ia_plus", { status: "canceled", payment_provider: "asaas", renewal_kind: "card" }), active: true, payments: [{ ...payment, billing_type: "CREDIT_CARD", amount_cents: 4999 }] },
    ] },
    expiredPlus: { addons: [
        { addon: makeAddon("ia_plus", { status: "canceled", payment_provider: "mercadopago", current_period_ends_at: "2026-10-07T12:00:00.000Z" }), active: false, payments: [payment] },
    ] },
};
afterEach(() => jest.restoreAllMocks());

function renderBilling(payload: typeof fixtures[keyof typeof fixtures], wholePage = false, coupon?: string, verified?: boolean) {
    const state = jest.spyOn(React, "useState");
    // SSR does not run the authenticated load effect; seed only its existing state.
    if (wholePage) {
        state.mockImplementationOnce(() => [false, jest.fn()] as never);
        state.mockImplementationOnce(() => [undefined, jest.fn()] as never);
    }
    state.mockImplementationOnce(() => [payload, jest.fn()] as never);
    state.mockImplementationOnce(() => [false, jest.fn()] as never);
    if (verified !== undefined) state.mockImplementationOnce(() => [{ key: "fixture:" + coupon, valid: verified }, jest.fn()] as never);
    return renderToStaticMarkup(<PanelAppearance>{wholePage ? <PlanosPage /> :
        <QrCodeMesaSettingsSection restaurantId="fixture" showHeader={false} presentation="plans" coupon={coupon} />}</PanelAppearance>);
}

test("plans separate discovery from billing without selection checkboxes", () => {
    const html = renderBilling(fixtures.empty);
    expect(html).toContain("plans-included");
    expect(html).toContain("plans-products");
    expect(html).not.toContain("Planos disponíveis");
    expect(html).toContain('id="suas-assinaturas"');
    expect(html).toContain("Nenhum plano adicional contratado.");
    expect(html).not.toContain("aria-pressed");
    expect(html).not.toContain("Selecionar iMenu");
    expect(html.match(/Quero iMenu Plus/g)).toHaveLength(1);
    expect(html).toContain("Restaurantes iMenu Plus vendem, em média, <strong>3 vezes mais</strong>.");
    expect(html).toContain('aria-label="Bônus do iMenu Plus"');
    expect(html).toContain(`+${IA_PLUS_BONUSES.length} Bônus no Plus`);
    expect(html).toContain('class="plans-product plans-plus"');
    const plusCard = html.slice(html.indexOf('class="plans-product plans-plus"'));
    const bonusHeading = plusCard.indexOf('aria-label="Bônus do iMenu Plus"');
    for (const benefit of IA_PLUS_BENEFITS) {
        expect(plusCard.slice(0, bonusHeading)).toContain(benefit.title);
        expect(plusCard.slice(bonusHeading)).not.toContain(benefit.title);
    }
    expect(plusCard.slice(0, bonusHeading)).toContain("Notas Fiscais");
    expect(plusCard).toMatch(/class="plans-plus-status"[\s\S]*?>Disponível<\/span>/);
    expect(plusCard).toMatch(/class="plans-plus-status"[\s\S]*?>Disponível<\/span>[\s\S]*?class="plans-plus-price"[\s\S]*?R\$/);
    expect(plusCard).not.toContain("Cancele quando quiser");
    expect(plusCard.indexOf('class="plans-plus-price"')).toBeGreaterThan(plusCard.indexOf('class="plans-plus-status"'));
    expect(plusCard).toMatch(/class="plans-plus-footer"[\s\S]*?Quero iMenu Plus/);
    expect(plusCard.indexOf('class="plans-plus-footer"')).toBeLessThan(plusCard.indexOf('class="plans-plus-body"'));
    expect(plusCard.slice(plusCard.indexOf('class="plans-plus-footer"'))).not.toContain('class="plans-plus-price"');
});

test("active plans keep recurring cancellation and prepaid renewal with permanently visible history", () => {
    const html = renderBilling(fixtures.active);
    expect(html.match(/data-active="true"/g)).toHaveLength(1);
    expect(html.match(/Conhecer meu plano/g)).toHaveLength(1);
    expect(html.match(/Descadastrar do plano/g)).toHaveLength(1);
    expect(html).not.toContain(">Renovar<");
    expect(html.match(/class="plans-payment-history"/g)).toHaveLength(1);
    expect(html).toMatch(/<h4[^>]*>Histórico de pagamentos<\/h4>/);
    expect(html).not.toMatch(/<button[^>]*>[^<]*Histórico de pagamentos/);
    expect(html).not.toContain("plans-payment-history-trigger");
    expect(html.match(/class="plans-subscription-card"/g)).toHaveLength(1);
    expect(html).not.toContain("iMenu QR Code Mesa");
    expect(html).toContain("plans-subscription-identity");
    expect(html).toContain("https://example.com/invoice");
    expect(html).toContain("Confirmado");
    expect(html).toContain("07/11/2026");
});

test("PROMOQR shows the discounted first-month price with no purchase history", () => {
    jest.spyOn(Date, "now").mockReturnValue(Date.parse("2026-11-13T12:00:00-03:00"));
    const html = renderBilling(fixtures.empty, false, "PROMOQR");
    const plusCard = html.slice(html.indexOf('class="plans-product plans-plus"'));
    expect(plusCard).toContain("25,00");
    expect(plusCard).toContain("49,99");
    expect(plusCard).toContain("line-through");
    expect(plusCard).toContain("1º mês");
    expect(renderBilling(fixtures.empty)).not.toContain("25,00");
    expect(renderBilling(fixtures.active, false, "PROMOQR")).toContain("O cupom PROMOQR é válido até 27/11/2026</div>");
});

test("prepaid Pix valid for the paid period displays an active Plus badge", () => {
    const html = renderBilling(fixtures.prepaidPlus);
    expect(html).toMatch(/iMenu Plus<\/h3><span data-ui="badge" data-variant="success"[^>]*>Ativo<\/span>/);
    expect(html).toContain("07/12/2026");
    expect(html).toContain(">Renovar<");
    expect(html).not.toMatch(/data-ui="badge"[^>]*>Cancelado<\/span>/);
});

test("a paid canceled card can renew while its access remains active", () => {
    const html = renderBilling(fixtures.canceledCardPlus);
    expect(html).toContain(">Renovar<");
    expect(html).not.toContain("Descadastrar do plano");
    expect(html).toMatch(/iMenu Plus<\/h3><span data-ui="badge" data-variant="warning"[^>]*>Renovação cancelada<\/span>/);
    expect(html).toMatch(/class="plans-plus-status"[\s\S]*?>Ativo<\/span>/);
    expect(html).toContain("Valor da renovação");
});

test("prepaid Plus separates renewal price from a cancelled, unpaid Pix charge", () => {
    const html = renderBilling({ addons: [{
        addon: makeAddon("ia_plus", { status: "canceled", payment_provider: "mercadopago", price_cents: 0, current_period_ends_at: "2026-12-05T02:59:59Z" }),
        active: true,
        payments: [{ ...payment, amount_cents: 4999, status: "CANCELLED", billing_type: "PIX", paid_at: null as unknown as string, due_date: "2026-10-16" }],
    }] });
    expect(html).toContain("Valor da renovação");
    expect(html).toContain("49,99");
    expect(html).not.toContain("0,00 por período");
    expect(html).toContain("04/12/2026 às 23:59");
    expect(html).not.toContain("16/10/2026 às");
    expect(html).toContain("16/10/2026");
    expect(html).not.toContain("1 cobrança");
    expect(html).toMatch(/data-variant="neutral"[^>]*>Cancelado<\/span>/);
    expect(html).not.toContain("CANCELLED");
    expect(html).toMatch(/data-variant="success"[^>]*>Ativo<\/span>/);
});

test("expired prepaid Pix displays expired, not active, on Plus", () => {
    const html = renderBilling(fixtures.expiredPlus);
    expect(html).toMatch(/iMenu Plus<\/h3><span data-ui="badge" data-variant="neutral"[^>]*>Expirado<\/span>/);
    expect(html).not.toMatch(/data-ui="badge"[^>]*>Ativo<\/span>/);
});

test("QR-only legacy billing records are never shown as a paid subscription", () => {
    const html = renderBilling(fixtures.mixed);
    expect(html).not.toContain('data-active="true"');
    expect(html).not.toContain("iMenu QR Code Mesa");
    expect(html).not.toContain("Histórico de pagamentos");
    expect(html).toContain("Nenhum plano adicional contratado.");
    expect(html).not.toContain(">Renovar<");
    expect(html).not.toContain("Descadastrar do plano");
});

test.each(Object.entries(fixtures))("render the actual plans page for visual QA: %s", (name, payload) => {
    const html = renderBilling(payload, true);
    expect(html).toContain("Planos iMenu");
    expect(html).not.toContain("FEITO PARA O SEU RESTAURANTE");
    expect(html).toContain(">Sua assinatura</h2>");
    expect(html).not.toContain("Acompanhe o acesso, as renovações e os pagamentos dos seus planos.");
    expect(html).not.toContain("Disponível no seu painel");
    expect(html).toMatch(/<h3>iMenu<\/h3><span data-ui="badge"[^>]*>Grátis para sempre, sem limites<\/span>/);
    expect(html).toContain("Atendimento exclusivo");
    expect(html).toContain("Atualizações de pedidos pelo WhatsApp");
    expect(html).toContain("QR Code Mesa");
    expect(html).toContain("Upsells automáticos");
    expect(html).toContain("Download Cardápio em PDF");
    expect(html).not.toContain("Modo vitrine");
    expect(html).not.toContain("Já gratuitos em qualquer plano");
    expect(html).not.toContain("QR Code nas mesas");
    expect(html).not.toContain("Painel Garçom");
    expect(html).toContain("plans-plus-header");
    expect(html).toContain("plans-plus-bonus-grid");
    expect(html).toContain("plans-plus-footer");
    expect(html).toContain("plans-plus-feature-icon");
    expect(html).toContain("plans-plus-bonus-icon");
    expect(html).not.toContain("Cardápio digital nas mesas com QR Code, sem cobrança.");
    expect(html.match(/class="plans-included"/g)).toHaveLength(1);
    expect(html).toContain("PlusCombinationMarkLogo_Brand.png");
    if (process.env.PLANS_VISUAL_DIR) {
        mkdirSync(process.env.PLANS_VISUAL_DIR, { recursive: true });
        writeFileSync(join(process.env.PLANS_VISUAL_DIR, name + ".html"), html);
    }
});

test("verified support coupon displays the signed discount and invalid coupons do not", () => {
    const coupon = "SUPPORT-20-1798747200-" + "A".repeat(64);
    const valid = renderBilling(fixtures.empty, false, coupon, true);
    expect(valid).toContain("Cupom aplicado!");
    expect(valid).toContain("39,99");
    expect(valid).toContain("20% de desconto");
    expect(renderBilling(fixtures.empty, false, coupon, false)).toContain("Este cupom não está disponível para seu restaurante.");
    expect(renderBilling(fixtures.empty, false, coupon, false)).not.toContain("39,99");
    expect(renderBilling(fixtures.active, false, coupon, true)).not.toContain("Cupom aplicado!");
});


test("confirmed Plus receipts remain downloadable after expiry, never for unpaid or refunded charges", () => {
    const html = renderBilling({ addons: [{
        ...fixtures.expiredPlus.addons[0],
        payments: [
            payment,
            { ...payment, id: "pending", status: "PENDING" },
            { ...payment, id: "refunded", status: "REFUNDED" },
            { ...payment, id: "missing-date", paid_at: null as unknown as string },
        ],
    }] });
    expect(html.match(/Baixar recibo/g)).toHaveLength(1);
    expect(html).toMatch(/<button[^>]*aria-busy="false"[^>]*>[\s\S]*?Baixar recibo<\/button>/);
    expect(html).not.toContain("4 cobranças");
    expect(html).toContain("https://example.com/invoice");
});
