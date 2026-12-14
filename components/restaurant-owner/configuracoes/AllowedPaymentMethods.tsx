"use client";

import { PanelIcon } from "@/components/ui/PanelIcon";
import { faPix } from "@fortawesome/free-brands-svg-icons";

import Card from "@/components/ui/Card";
import Badge from "@/components/ui/Badge";
import ConfigurationCard from "@/components/ui/ConfigurationCard";
import ConfirmModal from "@/components/ui/ConfirmModal";
import { useState } from "react";

import { CARD_AT_DELIVERY_LABELS, CARD_AT_DELIVERY_METHODS, normalizeAllowedPaymentMethods } from "@/lib/payments/deliveryMethods";
import { Banknote as LucideBanknote, CreditCard as LucideCreditCard, Star as BadgeStarIcon } from "lucide-react";

export { DEFAULT_ALLOWED_PAYMENT_METHODS } from "@/lib/payments/deliveryMethods";

const PAYMENT_OPTIONS = [
    { value: "pix", label: "Pix (Online)", icon: faPix, recommended: true },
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
    const selected = normalizeAllowedPaymentMethods(value);

    const toggle = (method: string) => {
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
            <ConfigurationCard
                embedded
                className="mb-5"
                title="Formas de pagamento para clientes"
                description={<>
                    Escolha quais formas aparecem para o cliente no checkout.{" "}
                    <strong>Pix (Online) tem taxa de processamento de 0,99%</strong>{" "}
                    sobre o valor pago e os repasses são processados diariamente às 12:00. As outras formas não possuem taxas nem comissões.
                </>}
            />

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
                                    <Badge variant="recommended" infoText="Pagamentos são confirmados automaticamente e 34% dos usuários preferem pagar com Pix." infoLabel="Mais informações sobre a recomendação">Recomendado<PanelIcon icon={BadgeStarIcon} className="shrink-0" aria-hidden="true" /></Badge>
                                ) : undefined
                            }
                        />
                    );
                })}
            </div>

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
