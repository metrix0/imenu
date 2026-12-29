"use client";

import { useEffect, useId, useState } from "react";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import { icons } from "@/lib/utils/fontawesome";

export default function PickupOption({ address, checked, onChange }: {
    address: string;
    checked: boolean;
    onChange: (checked: boolean) => void;
}) {
    const id = useId();
    const addressId = `${id}-address`;
    const [copyFeedback, setCopyFeedback] = useState<{ success: boolean } | null>(null);

    useEffect(() => {
        if (!copyFeedback) return;
        const timeout = window.setTimeout(() => setCopyFeedback(null), 2000);
        return () => window.clearTimeout(timeout);
    }, [copyFeedback]);

    async function copyAddress() {
        try {
            await navigator.clipboard.writeText(address);
            setCopyFeedback({ success: true });
        } catch {
            setCopyFeedback({ success: false });
        }
    }

    const feedbackMessage = copyFeedback && (copyFeedback.success ? "Endereço copiado" : "Não foi possível copiar o endereço");
    const copyIcon = copyFeedback ? (copyFeedback.success ? icons.faCheck : icons.faTriangleExclamation) : icons.faCopy;

    return (
        <div data-ui="checkout-pickup" title={address || undefined} className="@container relative mb-3.5 flex min-h-11 items-center gap-3 2xl:mb-4">
            <input
                id={id}
                type="checkbox"
                checked={checked}
                onChange={(event) => onChange(event.target.checked)}
                aria-describedby={address ? addressId : undefined}
                className="peer sr-only"
            />
            <span
                aria-hidden="true"
                className={`flex size-5 shrink-0 items-center justify-center rounded-md border motion-safe:transition-colors peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-[var(--im-menu-action,#f14400)] ${checked ? "border-[var(--im-menu-action,#f14400)] bg-[var(--im-menu-action,#f14400)]" : "border-[var(--im-menu-border,#d1d5db)] bg-[var(--im-menu-surface,#fff)]"}`}
            >
                {checked && <FontAwesomeIcon icon={icons.faCheck} className="text-[11px] text-white" />}
            </span>
            <div className="min-w-0">
                <label htmlFor={id} className="block cursor-pointer text-sm leading-5 font-semibold after:absolute after:inset-0 @min-[23rem]:text-base 2xl:@min-[25rem]:text-lg 2xl:@min-[25rem]:leading-6">
                    Retirar no balcão
                </label>
                {address && (
                    <div className="flex items-center gap-0.5">
                        <span id={addressId} className="min-w-0 truncate text-sm text-[var(--im-menu-muted,#6b7280)] 2xl:text-base">
                            {address}
                        </span>
                        <button
                            type="button"
                            onClick={copyAddress}
                            aria-label="Copiar endereço"
                            title={feedbackMessage ?? "Copiar endereço"}
                            className={`relative z-10 inline-flex size-6 shrink-0 cursor-pointer items-center justify-center rounded-md text-xs hover:bg-[var(--im-menu-soft,#f3f4f6)] focus-visible:outline-2 focus-visible:outline-[var(--im-menu-action,#f14400)] ${copyFeedback?.success ? "text-[var(--im-menu-success-text,#166534)]" : "text-[var(--im-menu-muted,#6b7280)]"}`}
                        >
                            <FontAwesomeIcon icon={copyIcon} aria-hidden="true" />
                        </button>
                        <span role="status" className="sr-only">{feedbackMessage}</span>
                    </div>
                )}
            </div>
        </div>
    );
}
