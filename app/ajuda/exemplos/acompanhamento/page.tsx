import type { Metadata } from "next";
import "@fortawesome/fontawesome-svg-core/styles.css";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import { faWhatsapp } from "@fortawesome/free-brands-svg-icons";
import OrderTrackingDetails from "@/components/costumer/OrderTrackingDetails";
import { formatPrice } from "@/lib/utils/formatPrice";

const title = "Como o cliente acompanha o pedido | iMenu";
const description = "Veja um exemplo das mensagens no WhatsApp e da página de acompanhamento do pedido.";
export const metadata: Metadata = {
    title, description,
    robots: { index: false, follow: false },
    openGraph: { title, description },
    alternates: { canonical: "https://www.imenuapp.com.br/ajuda/exemplos/acompanhamento" },
};

// No order identifier, customer contact, payment credentials or live restaurant data.
const restaurantName = "Bistrô 184";
const order = {
    is_delivery: "entrega",
    payment_method: "pix-entrega",
    items: [
        { id: "prato", name: "Marmita fit", quantity: 1, total_cents: 2490 },
        { id: "suco", name: "Suco de laranja", quantity: 1, total_cents: 700 },
    ],
};
const total = formatPrice(order.items.reduce((sum, item) => sum + item.total_cents, 0));

export default function OrderTrackingExample() {
    return (
        <main className="mx-auto max-w-5xl px-4 py-8 sm:px-6 sm:py-12">
            <header className="mb-7">
                <p className="mb-2 text-sm font-medium text-dark-brand">Exemplo com pedido fictício</p>
                <h1 className="text-2xl font-bold sm:text-3xl">Como o cliente acompanha o pedido</h1>
            </header>
            <div className="grid items-start gap-8 lg:grid-cols-2 lg:gap-12">
                <section aria-labelledby="whatsapp">
                    <h2 id="whatsapp" className="text-lg font-semibold">No WhatsApp</h2>
                    <p className="mb-4 mt-1 text-sm leading-5 text-gray-600">
                        Quando o cliente envia a comanda iMenu, o Robô WhatsApp pode responder com o link do pedido.
                    </p>
                    <div className="overflow-hidden rounded-[10px] border border-[#d7e1db]">
                        <div className="flex items-center gap-2 bg-[#075e54] px-4 py-3 font-medium text-white">
                            <FontAwesomeIcon icon={faWhatsapp} className="text-xl" />{restaurantName}
                        </div>
                        <div className="flex flex-col gap-3 bg-[#efeae2] p-3 text-sm text-[#172321]"
                            style={{ backgroundImage: "radial-gradient(#dbd4c980 1px, transparent 1px)", backgroundSize: "18px 18px" }}>
                            <div className="max-w-[88%] self-end rounded-lg rounded-tr-none bg-[#d9fdd3] px-3 py-2 shadow-sm">
                                Comanda iMenu • Pedido #184
                            </div>
                            <div className="max-w-[88%] self-start rounded-lg rounded-tl-none bg-white px-3 py-2 shadow-sm">
                                Ótimo! Você pode acompanhar seu pedido por:<br />
                                <a className="font-medium text-[#087f6d] underline" href="#acompanhamento">Acompanhar pedido #184</a>
                            </div>
                            <div className="max-w-[88%] self-start rounded-lg rounded-tl-none bg-white px-3 py-2 shadow-sm">
                                Olá, Ana! 👋<br /><br />
                                Seu pedido <strong>#184</strong> no <strong>{restaurantName}</strong> foi aceito e está sendo preparado! 👨‍🍳
                                <p className="mt-3">Pedido #184</p>
                                {order.items.map(item => <p key={item.id}>{item.quantity}x {item.name}</p>)}
                                <p>Total: {total}</p>
                            </div>
                        </div>
                    </div>
                    <p className="mt-3 text-sm leading-5 text-gray-600">
                        Com o iMenu Plus, a loja pode ativar avisos de aceite, saída para entrega e pedido pronto para retirada.
                    </p>
                </section>
                <section id="acompanhamento" aria-labelledby="pagina" className="min-w-0 scroll-mt-6">
                    <h2 id="pagina" className="text-lg font-semibold">Na página de acompanhamento</h2>
                    <p className="mb-4 mt-1 text-sm leading-5 text-gray-600">
                        O cliente vê o status, os itens, o pagamento e, quando disponível, o horário estimado de entrega ou retirada.
                    </p>
                    <div className="flex flex-col rounded-xl border border-[#e2e5e9] bg-white px-3 pb-5 sm:px-5">
                        <OrderTrackingDetails order={order} status="preparing" eta="Hoje, 12:20 - 12:40"
                            restaurantName={restaurantName} totalDisplay={total} />
                    </div>
                </section>
            </div>
        </main>
    );
}
