"use client";

import { useEffect, useRef, useState } from "react";
import Image from "next/image";
import { ArrowLeft, Check, Minus, Plus, ShoppingBag } from "lucide-react";
import PublicWhatsAppDemo from "@/components/landing/PublicWhatsAppDemo";
import Button from "@/components/ui/Button";
import Card from "@/components/ui/Card";
import Modal from "@/components/ui/Modal";

const menu = [
    {
        name: "Pizza margherita",
        description: "Molho de tomate, muçarela e manjericão.",
        price: 39.90,
        image: "/images/menu-examples/pizza-de-exemplo.webp",
    },
    {
        name: "Coca-Cola 350 ml",
        description: "Refrigerante em lata.",
        price: 6.50,
        image: "/images/menu-examples/coca-cola-350ml.webp",
    },
];

const currency = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });

export function MenuDemo() {
    const [quantities, setQuantities] = useState([0, 0]);
    const [view, setView] = useState<"menu" | "bag" | "done">("menu");
    const heading = useRef<HTMLHeadingElement>(null);
    const hasChangedView = useRef(false);
    const totalItems = quantities.reduce((total, quantity) => total + quantity, 0);
    const total = menu.reduce((sum, item, index) => sum + item.price * quantities[index], 0);

    useEffect(() => {
        if (hasChangedView.current) heading.current?.focus({ preventScroll: true });
    }, [view]);

    function changeView(next: typeof view) {
        hasChangedView.current = true;
        setView(next);
    }

    function changeQuantity(index: number, amount: number) {
        setQuantities(current => current.map((quantity, itemIndex) =>
            itemIndex === index ? Math.max(0, quantity + amount) : quantity
        ));
    }

    return (
        <Card className="mx-auto w-full max-w-md scroll-mt-5 !rounded-2xl !p-4 shadow-[0_20px_55px_-36px_rgba(144,47,9,0.5)] sm:!p-5">
            <h2 id="cardapio-de-exemplo" ref={heading} tabIndex={-1} className="scroll-mt-5 text-xl font-extrabold focus-visible:outline-[#d93d00]">
                {view === "menu" ? "Cardápio de exemplo" : view === "bag" ? "Sua sacola" : "Pedido de teste simulado"}
            </h2>
            {view !== "done" && (
                <p className="mt-1 text-sm text-gray-600">
                    Experimente como cliente, sem enviar um pedido real.
                </p>
            )}

            {view === "menu" && (
                <ul className="my-4 space-y-2">
                    {menu.map((item, index) => (
                        <li key={item.name} className="flex items-center gap-3 rounded-xl bg-[#f7f8fa] p-2.5">
                            <Image src={item.image} alt="" width={64} height={64} sizes="64px" className="size-14 shrink-0 rounded-lg object-cover sm:size-16" />
                            <div className="min-w-0 flex-1">
                                <h3 className="text-sm font-bold sm:text-base">{item.name}</h3>
                                <p className="mt-0.5 text-xs leading-snug text-gray-600">{item.description}</p>
                                <p className="mt-1 text-sm font-semibold">{currency.format(item.price)}</p>
                            </div>
                            <Button
                                type="button"
                                variant="secondary"
                                iconOnly
                                aria-label={`Adicionar ${item.name}`}
                                leftIcon={<Plus aria-hidden="true" size={18} />}
                                className="size-11 shrink-0 !p-0"
                                onClick={() => changeQuantity(index, 1)}
                            />
                        </li>
                    ))}
                </ul>
            )}

            {view === "bag" && totalItems > 0 && (
                <ul className="my-4 space-y-2">
                    {menu.map((item, index) => quantities[index] > 0 && (
                        <li key={item.name} className="flex items-center justify-between gap-3 rounded-lg bg-[#f7f8fa] p-3 text-sm">
                            <div>
                                <p>{quantities[index]} × {item.name}</p>
                                <p className="font-semibold">{currency.format(item.price * quantities[index])}</p>
                            </div>
                            <Button
                                type="button"
                                variant="secondary"
                                iconOnly
                                aria-label={`Retirar uma unidade de ${item.name}`}
                                leftIcon={<Minus aria-hidden="true" size={18} />}
                                className="size-11 shrink-0 !p-0"
                                onClick={() => changeQuantity(index, -1)}
                            />
                        </li>
                    ))}
                </ul>
            )}
            {view === "bag" && totalItems === 0 && (
                <p className="my-4 rounded-lg bg-[#f7f8fa] p-3 text-sm text-gray-600">Sua sacola está vazia.</p>
            )}

            {view === "done" && (
                <div className="my-4 rounded-xl bg-green-50 p-3 text-sm text-green-900">
                    <Check aria-hidden="true" className="mr-2 inline-block align-text-bottom" size={17} />
                    Nenhum pedido foi enviado ao restaurante.
                </div>
            )}

            {view === "menu" && (
                <Button type="button" size="field" className="w-full !justify-between" disabled={totalItems === 0} onClick={() => changeView("bag")}>
                    <span className="inline-flex items-center gap-2">
                        <ShoppingBag aria-hidden="true" size={16} />
                        Ver sacola
                    </span>
                    <span aria-live="polite">{totalItems} · {currency.format(total)}</span>
                </Button>
            )}
            {view === "bag" && (
                <>
                    <p className="mb-3 flex justify-between gap-2 text-sm font-semibold" aria-live="polite">
                        <span>Total</span><span>{currency.format(total)}</span>
                    </p>
                    <div className="flex flex-wrap items-center justify-between gap-2">
                        <Button type="button" variant="secondary" leftIcon={<ArrowLeft aria-hidden="true" size={16} />} onClick={() => changeView("menu")}>
                            Voltar ao cardápio
                        </Button>
                        <Button type="button" disabled={totalItems === 0} onClick={() => changeView("done")}>
                            Simular pedido
                        </Button>
                    </div>
                </>
            )}
            {view === "done" && (
                <Button type="button" variant="secondary" onClick={() => { setQuantities([0, 0]); changeView("menu"); }}>
                    Testar novamente
                </Button>
            )}
        </Card>
    );
}

export function WhatsAppDemoButton() {
    const [open, setOpen] = useState(false);

    return (
        <>
            <Button type="button" size="field" variant="secondary" className="!px-5 !text-base" onClick={() => setOpen(true)}>
                Testar robô WhatsApp
            </Button>
            <Modal open={open} onClose={() => setOpen(false)} height={680} fixedHeight showCloseButton className="!max-w-lg" bodyClassName="flex min-h-0 flex-1 flex-col">
                <div className="flex h-full min-h-0 flex-col gap-4 p-4 sm:p-5">
                    <h2 className="pr-12 text-xl font-semibold">Testar robô WhatsApp</h2>
                    {open && <PublicWhatsAppDemo />}
                </div>
            </Modal>
        </>
    );
}
