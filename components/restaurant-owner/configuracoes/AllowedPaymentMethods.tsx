"use client";

import { PanelIcon } from "@/components/ui/PanelIcon";
import { faPix } from "@fortawesome/free-brands-svg-icons";

import Card from "@/components/ui/Card";
import RecommendedBadge from "@/components/ui/RecommendedBadge";
import ConfigurationCard from "@/components/ui/ConfigurationCard";
import ConfirmModal from "@/components/ui/ConfirmModal";
import { useState } from "react";

import { CARD_AT_DELIVERY_LABELS, CARD_AT_DELIVERY_METHODS, normalizeAllowedPaymentMethods } from "@/lib/payments/deliveryMethods";
import { Banknote as LucideBanknote, CreditCard as LucideCreditCard } from "lucide-react";

export { DEFAULT_ALLOWED_PAYMENT_METHODS } from "@/lib/payments/deliveryMethods";

const PAYMENT_OPTIONS = [
    { value: "pix", label: "Pix (Online)", icon: faPix, recommended: true },
    { value: "credito-online", label: "Crédito (Online)", icon: LucideCreditCard },
    { value: "pix-entrega", label: "Pix (Na entrega)", icon: faPix },
    { value: "dinheiro", label: "Dinheiro", icon: LucideBanknote },
    ...CARD_AT_DELIVERY_METHODS.map(value => ({
        value,
        label: CARD_AT_DELIVERY_LABELS[value],
        icon: LucideCreditCard,
        recommended: false,
    })),
];

type Props = {
    value: string[];
    onChange: (value: string[]) => void;
    className?: string;
};

export default function AllowedPaymentMethods({
    value,
    onChange,
    className = "",
}: Props) {
    const [confirmPixDisableOpen, setConfirmPixDisableOpen] = useState(false);
    const [confirmCredit, setConfirmCredit] = useState(false);
    const selected = normalizeAllowedPaymentMethods(value);

    const toggle = (method: string) => {
        if (method === "credito-online" && !selected.includes(method)) {
            setConfirmCredit(true);
            return;
        }
        if (method === "pix" && selected.includes("pix")) {
            setConfirmPixDisableOpen(true);
            return;
        }

        const next = selected.includes(method)
            ? selected.filter((value) => value !== method)
            : [...selected, method];
        if (next.length) onChange(next);
    };

    const disablePix = () => {
        const next = selected.filter((value) => value !== "pix");
        if (next.length) onChange(next);
        setConfirmPixDisableOpen(false);
    };

    return (
        <Card className={`w-full ${className}`}>
            <h2 className="mb-2 text-xl panel-type-xl font-semibold panel-weight-medium">
                Formas de pagamento para clientes
            </h2>
            <p className="mb-5 text-sm panel-type-sm text-gray-500 panel-text-secondary">
                Escolha quais formas aparecem para o cliente no checkout.{" "}
                <strong>Pix (Online) tem taxa de processamento de 0,99%</strong>{" "}
                sobre o valor pago e os repasses são processados diariamente às 12:00.
            </p>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                {PAYMENT_OPTIONS.map((option) => {
                    const active = selected.includes(option.value);

                    return (
                        <ConfigurationCard compact
                            key={option.value}
                            title={option.label}
                            checked={active}
                            onChange={() => toggle(option.value)}
                            icon={<PanelIcon icon={option.icon} />}
                            titleBadge={
                                option.recommended ? (
                                    <RecommendedBadge infoText="Pagamentos são confirmados automaticamente e 34% dos usuários preferem pagar com Pix." />
                                ) : undefined
                            }
                        />
                    );
                })}
            </div>

            <ConfirmModal open={confirmCredit} onClose={() => setConfirmCredit(false)}
                onConfirm={() => { onChange([...new Set([...selected, "credito-online"])]); setConfirmCredit(false); }}
                title="Ativar crédito online?" confirmLabel="Ativar crédito" variant="primary"
                description="O iMenu cobra 5,1% por venda no crédito à vista. O Mercado Pago libera o valor na hora para o iMenu. Seu restaurante recebe no repasse diário, com a mesma margem de segurança do Pix." />
            <ConfirmModal
                open={confirmPixDisableOpen}
                onClose={() => setConfirmPixDisableOpen(false)}
                onConfirm={disablePix}
                title="Desativar Pix Online?"
                description="Os pagamentos com Pix Online são confirmados automaticamente e 34% dos usuários preferem pagar com Pix. Tem certeza de que deseja desativá-lo?"
                confirmLabel="Desativar Pix Online"
                cancelLabel="Manter ativado"
            />
        </Card>
    );
}
