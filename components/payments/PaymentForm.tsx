"use client";

import { PanelIcon, iconVariants } from "@/components/ui/PanelIcon";
import { faCreditCard } from "@fortawesome/free-solid-svg-icons";
import { faPix } from "@fortawesome/free-brands-svg-icons";

import ChoiceCardGroup from "@/components/ui/ChoiceCardGroup";
import Input from "@/components/ui/Input";
import WarningBox from "@/components/ui/WarningBox";
import { CollapsibleChevron, CollapsibleContent, useCollapsible } from "@/components/ui/CollapsibleSection";
import { getCreditCardBillingDataError } from "@/lib/payments/types";
import type {
    CreditCardPaymentData,
    OnlinePaymentMethod,
} from "@/lib/payments/types";
import { CreditCard as LucideCreditCard, TriangleAlert as LucideTriangleAlert } from "lucide-react";

type PaymentFormProps = {
    method: OnlinePaymentMethod;
    card: CreditCardPaymentData;
    onMethodChange: (method: OnlinePaymentMethod) => void;
    onCardChange: (card: CreditCardPaymentData) => void;
    disabled?: boolean;
    error?: string | null;
    pixDescription?: string;
    cardDescription?: string;
    methodNotice?: string;
    pixOnly?: boolean;
    billingPrefilled?: boolean;
};

function formatCardNumber(value: string): string {
    return value
        .replace(/\D/g, "")
        .slice(0, 19)
        .replace(/(.{4})/g, "$1 ")
        .trim();
}

function formatExpiration(value: string): string {
    const digits = value.replace(/\D/g, "").slice(0, 6);
    if (digits.length <= 2) return digits;
    return `${digits.slice(0, 2)}/${digits.length === 6 ? digits.slice(4) : digits.slice(2, 4)}`;
}

function formatCpfCnpj(value: string): string {
    const digits = value.replace(/\D/g, "").slice(0, 14);
    if (digits.length <= 11) {
        return digits
            .replace(/^(\d{3})(\d)/, "$1.$2")
            .replace(/^(\d{3})\.(\d{3})(\d)/, "$1.$2.$3")
            .replace(/\.(\d{3})(\d)/, ".$1-$2");
    }
    return digits
        .replace(/^(\d{2})(\d)/, "$1.$2")
        .replace(/^(\d{2})\.(\d{3})(\d)/, "$1.$2.$3")
        .replace(/\.(\d{3})(\d)/, ".$1/$2")
        .replace(/(\d{4})(\d)/, "$1-$2");
}

function formatPostalCode(value: string): string {
    const digits = value.replace(/\D/g, "").slice(0, 8);
    return digits.length > 5
        ? `${digits.slice(0, 5)}-${digits.slice(5)}`
        : digits;
}

export default function PaymentForm({
    method,
    card,
    onMethodChange,
    onCardChange,
    disabled = false,
    error,
    pixDescription = "Pagamento via Pix",
    cardDescription = "Pagamento com cartão de crédito",
    methodNotice,
    pixOnly = false,
    billingPrefilled = false,
}: PaymentFormProps) {
    const updateCard = (
        field: keyof CreditCardPaymentData,
        value: string
    ) => {
        onCardChange({ ...card, [field]: value });
    };
    const cardDisabled = disabled || method !== "credit_card";
    const details = useCollapsible();
    const canCollapseBilling = billingPrefilled && !getCreditCardBillingDataError(card);

    return (
        <div>
            <ChoiceCardGroup
                value={method}
                disabled={disabled}
                aria-label="Forma de pagamento"
                className={pixOnly ? "" : "sm:grid-cols-2"}
                onChange={onMethodChange}
                options={[
                    {
                        value: "pix",
                        label: (
                            <span className="inline-flex items-center gap-2">
                                <PanelIcon icon={faPix} />
                                Pix
                            </span>
                        ),
                        description: pixDescription,
                    },
                    ...(!pixOnly ? [{
                        value: "credit_card" as const,
                        label: (
                            <span className="inline-flex items-center gap-2">
                                <PanelIcon icon={iconVariants(LucideCreditCard, faCreditCard)} />
                                Cartão de crédito
                            </span>
                        ),
                        description: cardDescription,
                    }] : []),
                ]}
            />

            {methodNotice && (
                <p className="mt-4 text-xs panel-type-xs leading-relaxed text-gray-500 panel-text-secondary">
                    {methodNotice}
                </p>
            )}

            <div
                aria-hidden={method !== "credit_card"}
                className={`grid transition-[grid-template-rows,opacity,margin] duration-200 ease-out ${
                    method === "credit_card"
                        ? "mt-5 grid-rows-[1fr] opacity-100"
                        : "mt-0 grid-rows-[0fr] opacity-0"
                }`}
            >
                <div className="min-h-0 overflow-hidden">
                <div className="grid gap-3 sm:grid-cols-2">
                    <div className="sm:col-span-2">
                        <Input
                            label="Número do cartão"
                            name="cc-number"
                            value={card.number}
                            inputMode="numeric"
                            autoComplete="cc-number"
                            disabled={cardDisabled}
                            onChange={(event) =>
                                updateCard(
                                    "number",
                                    formatCardNumber(event.target.value)
                                )
                            }
                        />
                    </div>
                    <div className="sm:col-span-2">
                        <Input
                            label="Nome no cartão"
                            name="cc-name"
                            value={card.holderName}
                            autoComplete="cc-name"
                            disabled={cardDisabled}
                            onChange={(event) =>
                                updateCard(
                                    "holderName",
                                    event.target.value.toUpperCase()
                                )
                            }
                        />
                    </div>
                    <Input
                        label="Validade"
                        name="cc-exp"
                        placeholder="MM/AA"
                        value={card.expiry}
                        inputMode="numeric"
                        autoComplete="cc-exp"
                        disabled={cardDisabled}
                        onChange={(event) =>
                            updateCard(
                                "expiry",
                                formatExpiration(event.target.value)
                            )
                        }
                    />
                    <Input
                        label="CVV"
                        name="cc-csc"
                        value={card.ccv}
                        inputMode="numeric"
                        autoComplete="cc-csc"
                        maxLength={4}
                        disabled={cardDisabled}
                        onChange={(event) =>
                            updateCard(
                                "ccv",
                                event.target.value.replace(/\D/g, "")
                            )
                        }
                    />
                    <div className="sm:col-span-2">
                        <Input
                            label="CPF/CNPJ"
                            name="cpfCnpj"
                            value={card.cpfCnpj}
                            inputMode="numeric"
                            autoComplete="off"
                            disabled={cardDisabled}
                            onChange={(event) =>
                                updateCard(
                                    "cpfCnpj",
                                    formatCpfCnpj(event.target.value)
                                )
                            }
                        />
                    </div>
                    <div className="sm:col-span-2">
                        {canCollapseBilling && (
                            <button
                                {...details.triggerProps}
                                disabled={cardDisabled}
                                className="flex w-full cursor-pointer items-center justify-between gap-2 py-2 text-left text-sm panel-type-sm font-medium text-gray-700 panel-text-secondary disabled:cursor-not-allowed"
                            >
                                Dados de cobrança
                                <CollapsibleChevron expanded={details.expanded} size="md" />
                            </button>
                        )}
                        <CollapsibleContent id={details.contentId} expanded={!canCollapseBilling || details.expanded}>
                            <div className={`grid gap-3 sm:grid-cols-2 ${canCollapseBilling ? "pt-2" : ""}`}>
                            <div className="sm:col-span-2">
                                <Input
                                    label="E-mail"
                                    name="email"
                                    type="email"
                                    value={card.email}
                                    autoComplete="email"
                                    disabled={cardDisabled}
                                    onChange={(event) =>
                                        updateCard("email", event.target.value)
                                    }
                                />
                            </div>
                            <Input
                                label="CEP"
                                name="postal-code"
                                value={card.postalCode}
                                inputMode="numeric"
                                autoComplete="billing postal-code"
                                disabled={cardDisabled}
                                onChange={(event) =>
                                    updateCard(
                                        "postalCode",
                                        formatPostalCode(event.target.value)
                                    )
                                }
                            />
                            <Input
                                label="Número"
                                name="address-number"
                                value={card.addressNumber}
                                autoComplete="billing address-line2"
                                disabled={cardDisabled}
                                onChange={(event) =>
                                    updateCard("addressNumber", event.target.value)
                                }
                            />
                            <div className="sm:col-span-2">
                                <Input
                                    label="Complemento (opcional)"
                                    name="address-complement"
                                    value={card.addressComplement ?? ""}
                                    autoComplete="billing address-line3"
                                    disabled={cardDisabled}
                                    onChange={(event) =>
                                        updateCard(
                                            "addressComplement",
                                            event.target.value
                                        )
                                    }
                                />
                            </div>
                            </div>
                        </CollapsibleContent>
                    </div>
                </div>
                </div>
            </div>

            {error && (
                <WarningBox variant="danger" icon={LucideTriangleAlert} role="alert" data-checkout-error className="mt-5 md:hidden">
                    {error}
                </WarningBox>
            )}
        </div>
    );
}
