import { renderToStaticMarkup } from "react-dom/server";
import { faCoins, faCrown } from "@fortawesome/free-solid-svg-icons";
import PaymentCheckout, { type PaymentCheckoutProduct } from "@/components/payments/PaymentCheckout";

const product: PaymentCheckoutProduct = {
  name: "Créditos do Assistente IA",
  periodLabel: "Compra única",
  detail: "1.000.000 entrada + 60.000 saída",
  priceLabel: "R$ 1,64",
  icon: faCoins,
  pixDescription: "Pagamento único",
  cardDescription: "",
  pixNotice: "Os créditos serão adicionados após a confirmação do Pix.",
  cardNotice: "",
  pixConfirmationDescription: "Créditos liberados após confirmação.",
  cardConfirmationDescription: "",
};

const handlers = {
  onClose: () => {},
  startPayment: async () => ({
    active: false, paymentMethod: "pix" as const,
    paymentStatus: "pending", qrCodeText: "mock-pix",
  }),
  reconcilePayment: async () => ({ active: false, paymentStatus: "pending" }),
};

test("shared checkout displays the exact-cent AI recharge with Pix as its only payment option", () => {
  const html = renderToStaticMarkup(
    <PaymentCheckout product={product} pixOnly {...handlers} />,
  );
  expect(html).toContain("Finalizar assinatura");
  expect(html).toContain("Créditos do Assistente IA");
  expect(html).toContain("R$ 1,64");
  expect(html).toContain("Pagar R$ 1,64");
  expect(html).toContain("Pagamento único");
  expect((html.match(/data-ui="choice"/g) || [])).toHaveLength(1);
});

test("the same checkout still supports both Pix and card for recurring Plus billing", () => {
  const plus = { ...product, name: "iMenu Plus", priceLabel: "R$ 49,99", periodLabel: "Mensal", icon: faCrown };
  const html = renderToStaticMarkup(
    <PaymentCheckout product={plus} {...handlers} />,
  );
  expect(html).toContain("iMenu Plus");
  expect(html).toContain("Pagar R$ 49,99");
  expect((html.match(/data-ui="choice"/g) || [])).toHaveLength(2);
  expect(html).toContain("Cartão de crédito");
  expect(html).not.toContain("Indicação:");
});

test("renewal can initialize the card option, while Pix-only checkouts stay on Pix", () => {
  const selectedChoice = (html: string) => html.match(/<button[^>]*data-ui="choice"[^>]*aria-pressed="true"[^>]*>[\s\S]*?<\/button>/)?.[0];
  const cardRenewal = renderToStaticMarkup(<PaymentCheckout product={product} initialPaymentMethod="credit_card" {...handlers} />);
  expect(selectedChoice(cardRenewal)).toContain("Cartão de crédito");
  const pixRenewal = renderToStaticMarkup(<PaymentCheckout product={product} initialPaymentMethod="pix" {...handlers} />);
  expect(selectedChoice(pixRenewal)).toContain("Pix");
  const pixOnly = renderToStaticMarkup(<PaymentCheckout product={product} initialPaymentMethod="credit_card" pixOnly {...handlers} />);
  expect(selectedChoice(pixOnly)).toContain("Pix");
});

test("referral confirmation is independent from the coupon and price", () => {
  const html = renderToStaticMarkup(<PaymentCheckout product={product} referralCode="partner-a" promoLabel="Cupom (-50%)" originalPriceLabel="R$ 3,28" {...handlers} />);
  expect(html).toContain("Indicação:");
  expect(html).toContain("partner-a");
  expect(html).toContain("Cupom (-50%)");
  expect(html).toContain("Pagar R$ 1,64");
});

test("an early renewal Pix notice appears once, under the payment options", () => {
  const notice = "Renovação antecipada: os 30 dias serão adicionados ao seu período atual, sem perder nenhum dia de acesso.";
  const html = renderToStaticMarkup(<PaymentCheckout product={{ ...product, pixNotice: notice, pixNoticeUnderPayment: true }} {...handlers} />);
  expect(html.indexOf(notice)).toBeGreaterThan(html.indexOf("Cartão de crédito"));
  expect(html.indexOf(notice)).toBeLessThan(html.indexOf("Seu pedido"));
  expect(html.split(notice)).toHaveLength(2);

  const regular = renderToStaticMarkup(<PaymentCheckout product={product} {...handlers} />);
  expect(regular.indexOf(product.pixNotice)).toBeGreaterThan(regular.indexOf("Seu pedido"));
});

test("a scheduled card renewal explains the next charge under the payment options", () => {
  const notice = "Sua próxima cobrança será em 23/12/2026, sem perder nenhum dia de acesso.";
  const html = renderToStaticMarkup(<PaymentCheckout product={product} initialPaymentMethod="credit_card" scheduledCardChargeDate="2026-12-23" {...handlers} />);
  expect(html.indexOf(notice)).toBeGreaterThan(html.indexOf("Cartão de crédito"));
  expect(html.indexOf(notice)).toBeLessThan(html.indexOf("Seu pedido"));
  expect(html).toContain("Agendar renovação");

  const pix = renderToStaticMarkup(<PaymentCheckout product={product} initialPaymentMethod="pix" scheduledCardChargeDate="2026-12-23" {...handlers} />);
  expect(pix).not.toContain(notice);
  expect(pix).toContain("Pagar R$ 1,64");
});
