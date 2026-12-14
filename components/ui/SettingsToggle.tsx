"use client";

import { useId, type ReactNode } from "react";
import Switch from "@/components/ui/Switch";

type SettingsToggleProps = {
    label: string;
    checked: boolean;
    onChange: (checked: boolean) => void;
    description?: ReactNode;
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

export default function SettingsToggle({ label, checked, onChange, description, after, disabled, ariaLabel, aligned = false, className = "" }: SettingsToggleProps) {
    const id = useId();
    const descriptionId = `${id}-description`;

    return (
        <div data-ui="settings-toggle" className={`min-w-0 max-w-full ${description ? "items-start" : "items-center"} ${aligned ? "col-span-full grid grid-cols-subgrid" : "inline-flex w-fit gap-2"} ${className}`}>
            <div className={`min-w-0 ${aligned ? "col-start-1 pr-4" : ""}`}>
                <label htmlFor={id} className={`flex min-h-[22px] items-center break-words text-sm panel-type-sm font-normal text-gray-900 panel-text-primary ${disabled ? "cursor-not-allowed" : "cursor-pointer"}`}>
                    <span className="min-w-0 [overflow-wrap:anywhere]">{label}</span>
                </label>
                {description && <div id={descriptionId} className="mt-1 max-w-[52ch] break-words text-xs panel-type-xs font-normal text-gray-500 panel-text-secondary">{description}</div>}
            </div>
            <div className={`flex min-h-[22px] shrink-0 items-center gap-2 ${aligned ? "col-start-2" : ""} ${after ? "max-sm:flex-wrap" : ""}`}>
                <Switch id={id} aria-label={ariaLabel ?? label} aria-describedby={description ? descriptionId : undefined}
                    checked={checked} disabled={disabled} onClick={() => onChange(!checked)} />
                {after}
            </div>
        </div>
    );
}
