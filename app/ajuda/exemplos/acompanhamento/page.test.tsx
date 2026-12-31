import { renderToStaticMarkup } from "react-dom/server";
import OrderTrackingDetails from "@/components/costumer/OrderTrackingDetails";
import OrderTrackingExample, { metadata } from "./page";

jest.mock("@fortawesome/fontawesome-svg-core/styles.css", () => ({}));

test("renders a fictional WhatsApp conversation and the tracking view without a real order", () => {
    const fetchSpy = jest.spyOn(global, "fetch").mockRejectedValue(new Error("Unexpected request"));
    try {
        const html = renderToStaticMarkup(<OrderTrackingExample />);
        expect(html).toContain("pedido fictício");
        expect(html).toContain("Robô WhatsApp");
        expect(html).toContain("iMenu Plus");
        expect(html).toContain("foi aceito e está sendo preparado");
        expect(html).toContain('href="#acompanhamento"');
        expect(html).toContain('id="acompanhamento"');
        expect(html).toContain("Preparando pedido");
        expect(html).toContain("Previsão de entrega");
        expect(html).toContain("Pix na entrega");
        expect(html.match(/31,90/g)).toHaveLength(2);
        expect(html).not.toMatch(/wa\.me|\/api\/|<script|QR Code Pix|<form|<button/);
        expect(fetchSpy).not.toHaveBeenCalled();
        expect(metadata.robots).toMatchObject({ index: false });
    } finally {
        fetchSpy.mockRestore();
    }
});

test.each([
    ["entrega", "delivering", "Pedido a caminho", "Pagamento na entrega"],
    ["retirada", "delivering", "Pedido pronto para retirada", "Pagamento na retirada"],
    ["mesa", "done", "Pedido concluído", "Total"],
    ["balcao", "delivering", "Pedido pronto no balcão", "Pagamento no balcão"],
])("keeps the shared %s tracking UI and live-only slots", (delivery, status, expectedStatus, payment) => {
    const html = renderToStaticMarkup(
        <OrderTrackingDetails order={{ is_delivery: delivery, payment_method: "dinheiro" }}
            status={status} eta="Hoje" restaurantName="Loja" totalDisplay="R$ 12,00"
            promotionSummary={<span>Promoção</span>}>
            <span>Controles de pagamento</span>
        </OrderTrackingDetails>
    );
    expect(html).toContain(expectedStatus);
    expect(html).toContain(payment);
    expect(html).toContain("Promoção");
    expect(html).toContain("Controles de pagamento");
    expect(html.indexOf("Controles de pagamento")).toBeLessThan(html.indexOf("Itens do Pedido"));
});
