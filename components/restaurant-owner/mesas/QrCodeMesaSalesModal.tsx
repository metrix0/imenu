"use client";

import { useState } from "react";
import Image from "next/image";
import { PanelIcon } from "@/components/ui/PanelIcon";

import { faWhatsapp } from "@fortawesome/free-brands-svg-icons";
import Modal from "@/components/ui/Modal";
import Button from "@/components/ui/Button";
import { qrTableAuthenticatedFetch } from "@/lib/qr-table/clientApi";
import type { QrTableSource } from "@/lib/qr-table/types";
import { QrCode as LucideQrCode, ConciergeBell as LucideConciergeBell, Users as LucideUsers } from "lucide-react";

const BENEFITS = [
    { icon: LucideQrCode, title: "Mesas ilimitadas", description: "Crie mesas e QR Codes ilimitados gratuitamente." },
    { icon: LucideConciergeBell, title: "Painel do Garçom", description: "Acompanhe e registre pedidos de cada mesa." },
    { icon: LucideUsers, title: "Acompanhamento de pedidos", description: "O cliente acompanha os pedidos pelo próprio cardápio." },
] as const;

export default function QrCodeMesaSalesModal({
    open, onClose, restaurantId, source, active = false, onPaid,
}: {
    open: boolean;
    onClose: () => void;
    restaurantId: string;
    source: QrTableSource;
    active?: boolean;
    onPaid?: () => void | Promise<void>;
}) {
    const [activating, setActivating] = useState(false);
    const [error, setError] = useState("");
    const activate = async () => {
        if (activating) return;
        setActivating(true);
        setError("");
        try {
            const response = await qrTableAuthenticatedFetch("/api/qr-table/activate", {
                method: "POST", body: JSON.stringify({ restaurantId, source }),
            });
            if (!response.ok) {
                const payload = (await response.json()) as { error?: string };
                throw new Error(payload.error || "Não foi possível ativar o QR Code.");
            }
            await onPaid?.();
            onClose();
        } catch (error) {
            setError(error instanceof Error ? error.message : "Não foi possível ativar o QR Code.");
        } finally {
            setActivating(false);
        }
    };

    return <Modal fixedHeight height={640} open={open} onClose={onClose} className="max-w-4xl" showCloseButton bodyClassName="flex flex-col !overflow-hidden">
        <div className="min-h-0 flex-1 overflow-y-auto px-6 py-7 sm:px-8">
            <div className="relative h-12 w-56 max-w-full">
                <Image src="/logos/QRCODECombinationMarkLogo_Brand.png" alt="iMenu QR Code Mesa" fill sizes="224px" className="object-contain object-left" />
            </div>
            <p className="mt-6 text-xs panel-type-xs font-bold panel-weight-medium uppercase tracking-[0.16em] text-brand panel-accent">Pedidos direto pela mesa</p>
            <h2 className="mt-3 text-2xl panel-type-2xl font-bold panel-weight-medium text-gray-900 panel-text-primary">iMenu QR Code Mesa</h2>
            <p className="mt-2 max-w-2xl text-sm panel-type-sm leading-relaxed text-gray-600 panel-text-secondary">Receba pedidos identificados por mesa, direto no painel e na impressão. Gratuito para todos os restaurantes.</p>
            <p className="mt-5 inline-flex rounded-xl panel-radius-card border panel-control-border border-brand/20 bg-brand/5 px-4 py-3 text-lg panel-type-lg font-bold panel-weight-medium text-brand panel-accent">Grátis para sempre, sem limites</p>
            <div className="mt-6 grid gap-3 md:grid-cols-3">
                {BENEFITS.map((benefit) => (
                    <div key={benefit.title} className="rounded-xl panel-radius-card border panel-control-border border-orange-100 bg-gradient-to-br from-white to-orange-50/70 p-4">
                        <PanelIcon icon={benefit.icon} className="text-lg panel-type-lg text-brand panel-accent" />
                        <h3 className="mt-3 font-semibold panel-weight-medium text-gray-900 panel-text-primary">{benefit.title}</h3>
                        <p className="mt-1 text-sm panel-type-sm leading-relaxed text-gray-500 panel-text-secondary">{benefit.description}</p>
                    </div>
                ))}
            </div>
            {error ? <p role="alert" className="mt-4 text-sm panel-type-sm text-red-600">{error}</p> : null}
        </div>
        <div className="flex shrink-0 items-center justify-end gap-3 border-t border-gray-100 panel-border-standard bg-white px-6 py-4 sm:px-8">
            <a href="https://wa.me/5519997235394?text=Ol%C3%A1%2C%20tenho%20uma%20d%C3%BAvida%20sobre%20o%20iMenu%20QR%20Code%20Mesa." target="_blank" rel="noopener noreferrer" className="mr-auto hidden items-center gap-2 text-sm panel-type-sm text-gray-600 panel-text-secondary hover:text-brand sm:inline-flex"><PanelIcon icon={faWhatsapp} /> Fale conosco</a>
            <Button type="button" variant="secondary" onClick={onClose}>Fechar</Button>
            {!active && <Button type="button" onClick={() => void activate()} loading={activating}>Ativar gratuitamente</Button>}
        </div>
    </Modal>;
}
