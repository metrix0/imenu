"use client";

import { useEffect, useRef, useState } from "react";
import Image from "next/image";
import Modal from "@/components/ui/Modal";
import Button from "@/components/ui/Button";
import Input from "@/components/ui/Input";
import { PanelIcon, WhatsAppButtonIcon } from "@/components/ui/PanelIcon";

import { Check as LucideCheck, Copy as LucideCopy, Link as LucideLink, QrCode as LucideQrCode } from "lucide-react";

interface ShareMenuModalProps {
    isOpen: boolean;
    onClose: () => void;
    restaurantId: string;
    restaurantSlug?: string;
    variant?: "share" | "welcome";
}

export function ShareMenuWhatsAppButton({ url, inline = false }: { url: string; inline?: boolean }) {
    const message = encodeURIComponent(`Confira nosso cardápio!\n${url}`);

    return (
        <Button
            type="button"
            variant="secondary"
            size="field"
            className={inline ? "col-span-3 shrink-0 whitespace-nowrap" : "mt-2 w-full"}
            leftIcon={<WhatsAppButtonIcon className={inline ? "max-lg:text-green-600" : "text-green-600"} />}
            onClick={() => window.open(`https://wa.me/?text=${message}`, "_blank", "noopener,noreferrer")}
        >
            {inline ? "WhatsApp" : "Compartilhar no WhatsApp"}
        </Button>
    );
}

export default function ShareMenuModal({
    isOpen,
    onClose,
    restaurantId,
    restaurantSlug,
    variant = "share",
}: ShareMenuModalProps) {
    const [copied, setCopied] = useState(false);
    const [showQr, setShowQr] = useState(false);
    const welcomeLinkRef = useRef<HTMLInputElement>(null);
    const isWelcome = variant === "welcome";

    const identifier = restaurantSlug || restaurantId;
    const origin = typeof window !== "undefined" ? window.location.origin : "";
    const menuUrl = `${origin}/${identifier}`;

    useEffect(() => {
        if (!isWelcome || !isOpen) return;

        const frame = window.requestAnimationFrame(() => {
            if (welcomeLinkRef.current) {
                welcomeLinkRef.current.scrollLeft = welcomeLinkRef.current.scrollWidth;
            }
        });

        return () => window.cancelAnimationFrame(frame);
    }, [isOpen, isWelcome, menuUrl]);

    const handleCopy = () => {
        navigator.clipboard.writeText(menuUrl);
        setCopied(true);
        setTimeout(() => setCopied(false), 2000);
    };

    const qrCodeUrl = `https://api.qrserver.com/v1/create-qr-code/?size=200x200&data=${encodeURIComponent(menuUrl)}&format=svg`;

    const handleClose = () => {
        setShowQr(false);
        onClose();
    };

    const handleOrder = () => {
        window.open(menuUrl, "_blank", "noopener,noreferrer");
        handleClose();
    };

    if (isWelcome) {
        return (
            <Modal
                height="100dvh"
                open={isOpen}
                onClose={handleClose}
                className="max-w-md"
            >
                <div className="flex flex-col items-center p-6 text-center sm:p-7">
                    <div className="mb-4 flex h-14 w-14 items-center justify-center rounded-full bg-brand/10 text-brand panel-accent">
                        <Image src="/images/party_popper_emoji.png" alt="" width={42} height={42} className="h-[42px] w-[42px] object-contain" />
                    </div>

                    <h3 className="mb-2 text-2xl panel-type-2xl font-bold panel-weight-medium text-gray-900 panel-text-primary">
                        Seu cardápio está no ar!
                    </h3>
                    <p className="mb-6 max-w-sm text-sm panel-type-sm leading-6 text-gray-500 panel-text-secondary">
                        Veja como seus clientes vão pedir. Abra o cardápio e faça seu primeiro pedido.
                    </p>

                    <Button type="button" onClick={handleOrder} className="w-full">
                        Testar meu cardápio
                    </Button>
                    <Button
                        type="button"
                        onClick={handleClose}
                        className="mt-2 w-full"
                        variant="secondary"
                    >
                        Ir para o painel
                    </Button>

                    <div className="mt-6 w-full pt-5 text-left">
                        <p className="mb-2 text-xs panel-type-xs font-semibold panel-weight-medium text-gray-500 panel-text-secondary">
                            Link do seu cardápio
                        </p>
                        <div className="flex w-full gap-2">
                            <div className="min-w-0 flex-1">
                                <Input
                                    ref={welcomeLinkRef}
                                    readOnly
                                    value={menuUrl}
                                    className="bg-white text-xs panel-type-xs text-gray-700"
                                />
                            </div>
                            <Button
                                type="button"
                                onClick={handleCopy}
                                className="shrink-0 px-3"
                                variant="secondary"
                                size="field"
                                title="Copiar link"
                             leftIcon={<PanelIcon
                                    icon={copied ? LucideCheck : LucideCopy} />}>

                                {copied ? "Copiado!" : "Copiar"}
                            </Button>
                        </div>
                        <ShareMenuWhatsAppButton url={menuUrl} />
                    </div>
                </div>
            </Modal>
        );
    }

    return (
        <Modal height={showQr ? 710 : 500} open={isOpen} onClose={handleClose} className="max-w-sm">
            <div className="p-6 text-center flex flex-col items-center">
                <div className="w-12 h-12 bg-brand/10 text-brand panel-accent rounded-full flex items-center justify-center mb-4">
                    <PanelIcon icon={LucideLink} className="text-xl panel-type-xl" />
                </div>

                <h3 className="text-xl panel-type-xl font-bold panel-weight-medium text-gray-900 panel-text-primary mb-2">Compartilhar Cardápio Delivery</h3>
                <p className="text-gray-500 panel-text-secondary text-sm panel-type-sm mb-6">
                    Envie este link para seus clientes ou peça para eles escanearem o código.
                </p>

                <div className="w-full flex gap-2">
                    <div className="min-w-0 flex-1">
                        <Input
                            readOnly
                            value={menuUrl}
                            className="text-xs panel-type-xs text-gray-600 panel-text-secondary bg-gray-50 panel-bg-canvas text-center"
                        />
                    </div>
                    <Button size="field" onClick={handleCopy} className="px-3" variant="secondary" title="Copiar Link" aria-label="Copiar Link" iconOnly leftIcon={<PanelIcon icon={copied ? LucideCheck : LucideCopy} />}>

                    </Button>
                </div>
                <ShareMenuWhatsAppButton url={menuUrl} />

                <button
                    onClick={() => setShowQr(!showQr)}
                    className="mt-4 cursor-pointer text-brand panel-accent text-sm panel-type-sm font-medium mb-6 hover:underline flex items-center gap-2"
                >
                    <PanelIcon icon={LucideQrCode} />
                    {showQr ? "Ocultar QR Code" : "Gerar QR Code"}
                </button>

                <div
                    className={`overflow-hidden transition-all duration-300 ease-in-out w-full flex justify-center ${
                        showQr ? "max-h-60 opacity-100 mb-6" : "max-h-0 opacity-0 mb-0"
                    }`}
                >
                    <div className="p-2 border panel-control-border border-gray-200 panel-border-standard rounded-lg panel-radius-card bg-white shadow-sm panel-surface-shadow">
                        <img
                            src={qrCodeUrl}
                            alt="QR Code do Cardápio"
                            width={180}
                            height={180}
                            className="block"
                        />
                    </div>
                </div>

                <Button type="button" onClick={handleOrder} className="w-full">
                    Abrir cardápio
                </Button>
                <Button type="button" onClick={handleClose} className="mt-2 w-full" variant="secondary">
                    Fechar
                </Button>
            </div>
        </Modal>
    );
}
