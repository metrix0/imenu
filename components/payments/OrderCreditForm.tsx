"use client";

import Script from "next/script";
import { useEffect, useId, useState } from "react";

type CardData = {
    token: string;
    payment_method_id: string;
    issuer_id?: string;
    payer: { email: string; identification?: { type: string; number: string } };
};
type Controller = { getFormData(): Promise<CardData>; unmount(): void };
type MercadoPagoSdk = new (key: string, options: { locale: string }) => {
    bricks(): { create(type: string, id: string, settings: object): Promise<Controller> };
};

let activeForm: Controller | undefined;
export async function readOrderCreditCard() {
    if (!activeForm) throw new Error("Aguarde o formulário do cartão.");
    return activeForm.getFormData();
}

export default function OrderCreditForm({ amount }: { amount: number }) {
    const id = "credit-" + useId().replace(/[^a-zA-Z0-9-]/g, "");
    const [ready, setReady] = useState(false);
    const [failed, setFailed] = useState(false);
    useEffect(() => {
        if (!ready || amount <= 0) return;
        let disposed = false;
        let controller: Controller | undefined;
        async function mount() {
            const response = await fetch("/api/checkout/card-config");
            if (!response.ok) throw new Error();
            const { publicKey } = await response.json();
            if (disposed) return;
            const SDK = (window as unknown as { MercadoPago: MercadoPagoSdk }).MercadoPago;
            controller = await new SDK(publicKey, { locale: "pt-BR" }).bricks().create("cardPayment", id, {
                initialization: { amount },
                customization: { paymentMethods: { minInstallments: 1, maxInstallments: 1, types: { included: ["credit_card"] } },
                    visual: { hidePaymentButton: true, hideFormTitle: true } },
                callbacks: { onReady() {}, onSubmit: async () => {}, onError: () => {} },
            });
            if (disposed) controller.unmount();
            else activeForm = controller;
        }
        setFailed(false);
        void mount().catch(() => { if (!disposed) setFailed(true); });
        return () => {
            disposed = true;
            if (activeForm === controller) activeForm = undefined;
            controller?.unmount();
        };
    }, [amount, id, ready]);
    return <>
        <Script src="https://sdk.mercadopago.com/js/v2" onReady={() => setReady(true)} onError={() => setFailed(true)} />
        <div id={id} />
        {failed && <p role="alert">Não foi possível carregar o formulário do cartão. Atualize a página ou escolha outra forma de pagamento.</p>}
    </>;
}
