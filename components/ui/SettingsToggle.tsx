"use client";

import { useId, type ReactNode } from "react";
import Switch from "@/components/ui/Switch";

type SettingsToggleProps = {
    label: string;
    checked: boolean;
    onChange: (checked: boolean) => void;
    description?: ReactNode;
    descriptionClassName?: string;
    after?: ReactNode;
    disabled?: boolean;
    ariaLabel?: string;
    aligned?: boolean;
    className?: string;
};

// Subgrid keeps the switch column intrinsic to the widest text block, even
// across nested settings cards. The final track holds unused available space.
export function SettingsToggleGroup({ children, className = "", cardInset = false }: {
    children: ReactNode;
    className?: string;
    cardInset?: boolean;
}) {
    return (
        <div data-ui="settings-toggle-group" className={`grid min-w-0 gap-y-3 [&>*]:col-span-full ${cardInset ? "grid-cols-[minmax(0,max-content)_max-content_minmax(1.25rem,1fr)]" : "grid-cols-[minmax(0,max-content)_max-content_minmax(0,1fr)]"} ${className}`}>
            {children}
        </div>
    );
}

export default function SettingsToggle({ label, checked, onChange, description, descriptionClassName = "", after, disabled, ariaLabel, aligned = false, className = "" }: SettingsToggleProps) {
    const id = useId();
    const descriptionId = `${id}-description`;

    const useGroupAlignment = aligned && !description;
    const titleExtras = description ? after : undefined;
    const switchExtras = description ? undefined : after;

    return (
        <div data-ui="settings-toggle" className={`min-w-0 max-w-full items-center ${description ? "col-span-full flex w-full justify-between gap-2" : useGroupAlignment ? "col-span-full grid grid-cols-subgrid" : "inline-flex w-fit gap-2"} ${className}`}>
            <div className={`min-w-0 ${description ? "flex-1" : useGroupAlignment ? "col-start-1 pr-4" : ""}`}>
                <div className={titleExtras ? "flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1" : undefined}>
                    <label htmlFor={id} className={`flex min-h-[22px] min-w-0 items-center break-words text-sm panel-type-sm font-normal text-gray-900 panel-text-primary ${disabled ? "cursor-not-allowed" : "cursor-pointer"}`}>
                        <span className="min-w-0 [overflow-wrap:anywhere]">{label}</span>
                    </label>
                    {titleExtras}
                </div>
                {description && <div id={descriptionId} className={`mt-1 min-w-0 break-words [overflow-wrap:anywhere] text-xs panel-type-xs font-normal text-gray-500 panel-text-secondary ${descriptionClassName}`}>{description}</div>}
            </div>
            <div className={`flex min-h-[22px] shrink-0 items-center gap-2 ${useGroupAlignment ? "col-start-2" : ""} ${switchExtras ? "max-sm:flex-wrap" : ""}`}>
                <Switch id={id} aria-label={ariaLabel ?? label} aria-describedby={description ? descriptionId : undefined}
                    checked={checked} disabled={disabled} onClick={() => onChange(!checked)} />
                {switchExtras}
            </div>
        </div>
    );
}
