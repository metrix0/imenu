"use client";

import { useState } from "react";
import { PanelIcon } from "@/components/ui/PanelIcon";

import Dropdown from "@/components/ui/Dropdown";
import Input from "@/components/ui/Input";
import Tooltip from "@/components/ui/Tooltip";

import { inferPixKeyType } from "@/lib/payments/pixKeyType";
import { Info as LucideInfo } from "lucide-react";

export { inferPixKeyType, type PixKeyType } from "@/lib/payments/pixKeyType";

const PIX_KEY_TYPE_OPTIONS = [
    { value: "AUTO", label: "Detectar automaticamente" },
    { value: "CPF", label: "CPF" },
    { value: "CNPJ", label: "CNPJ" },
    { value: "EMAIL", label: "E-mail" },
    { value: "PHONE", label: "Telefone" },
    { value: "EVP", label: "Chave aleatória" },
];

type PixPayoutFieldsProps = {
    paymentInfo: string;
    paymentInfoType: string;
    onPaymentInfoChange: (value: string) => void;
    onPaymentInfoTypeChange: (value: string) => void;
    onValidationChange?: (invalid: boolean) => void;
    onSave: (fields: Record<string, unknown>) => Promise<unknown> | unknown;
};

export default function PixPayoutFields({
    paymentInfo,
    paymentInfoType,
    onPaymentInfoChange,
    onPaymentInfoTypeChange,
    onValidationChange,
    onSave,
}: PixPayoutFieldsProps) {
    const [autoDetectionFailed, setAutoDetectionFailed] = useState(false);
    const updateAutoDetectionFailed = (failed: boolean) => {
        setAutoDetectionFailed(failed);
        onValidationChange?.(failed);
    };

    const handlePaymentInfoBlur = async () => {
        if (paymentInfoType === "AUTO" && paymentInfo.trim()) {
            const detectedType = inferPixKeyType(paymentInfo);
            if (detectedType) {
                updateAutoDetectionFailed(false);
                onPaymentInfoTypeChange(detectedType);
                await onSave({
                    payment_info: paymentInfo,
                    payment_info_type: detectedType,
                });
                return;
            }

            updateAutoDetectionFailed(true);
            await onSave({
                payment_info: paymentInfo,
                payment_info_type: null,
            });
            return;
        }

        await onSave({ payment_info: paymentInfo });
    };

    const handlePaymentInfoTypeChange = (nextType: string) => {
        if (nextType === "AUTO" && paymentInfo.trim()) {
            const detectedType = inferPixKeyType(paymentInfo);
            if (detectedType) {
                updateAutoDetectionFailed(false);
                onPaymentInfoTypeChange(detectedType);
                void onSave({ payment_info_type: detectedType });
            } else {
                onPaymentInfoTypeChange("AUTO");
                updateAutoDetectionFailed(true);
                void onSave({ payment_info_type: null });
            }
            return;
        }

        updateAutoDetectionFailed(false);
        onPaymentInfoTypeChange(nextType);
        void onSave({
            payment_info_type:
                nextType === "AUTO" || !nextType ? null : nextType,
        });
    };

    return (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <div data-ui="field" className="relative flex min-w-0 flex-col gap-1.5">
                <div
                    data-ui="field-label"
                    className="text-xs panel-type-xs font-medium leading-[18px]"
                >
                    Tipo da chave PIX
                </div>
                <Dropdown
                    aria-label="Tipo da chave PIX"
                    aria-invalid={autoDetectionFailed || undefined}
                    options={PIX_KEY_TYPE_OPTIONS}
                    value={paymentInfoType}
                    className={
                        autoDetectionFailed
                            ? "!border-red-400 focus:!border-red-500"
                            : ""
                    }
                    onChange={(event) =>
                        handlePaymentInfoTypeChange(event.target.value)
                    }
                />
                {autoDetectionFailed && (
                    <p className="absolute left-0 top-full mt-1 text-xs panel-type-xs font-medium leading-4 text-red-600">
                        Defina o tipo da chave PIX acima.
                    </p>
                )}
            </div>

            <div data-ui="field" className="flex min-w-0 flex-col gap-1.5">
                <div
                    data-ui="field-label"
                    className="flex items-center gap-1.5 text-xs panel-type-xs font-medium leading-[18px]"
                    style={{ display: "flex" }}
                >
                    <span>Chave Pix para Repasses diários às 12:00</span>
                    <Tooltip
                        text="Esta chave é usada somente para os repasses de pagamentos feitos via Pix Online. Os repasses são processados diariamente às 12:00."
                        size="medium"
                        showOnClick
                        parentClassName="shrink-0 leading-none"
                    >
                        <button
                            type="button"
                            aria-label="Mais informações sobre os repasses Pix"
                            className="inline-flex h-4 w-4 items-center justify-center text-gray-500 panel-text-secondary transition-colors hover:text-gray-700"
                        >
                            <PanelIcon
                                icon={LucideInfo}
                                className="text-[13px]"
                            />
                        </button>
                    </Tooltip>
                </div>
                <Input
                    placeholder="Ex: 123456789"
                    value={paymentInfo}
                    onChange={(event) => {
                        if (autoDetectionFailed) updateAutoDetectionFailed(false);
                        onPaymentInfoChange(event.target.value);
                    }}
                    onBlur={() => void handlePaymentInfoBlur()}
                />
            </div>
        </div>
    );
}
