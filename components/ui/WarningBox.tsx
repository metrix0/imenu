"use client";

import { PanelIcon, type PanelIconSource } from "@/components/ui/PanelIcon";

type WarningBoxProps = React.HTMLAttributes<HTMLDivElement> & {
    icon: PanelIconSource;
    children: React.ReactNode;
    variant?: "warning" | "danger";
};

const variants = {
    warning: "border-[color:color-mix(in_srgb,var(--im-menu-warning-text,#7b4d00)_15%,transparent)] bg-[var(--im-menu-warning-bg,#fff8eb)] text-[var(--im-menu-warning-text,#7b4d00)]",
    danger: "border-[color:color-mix(in_srgb,var(--im-menu-error-text,#b91c1c)_15%,transparent)] bg-[var(--im-menu-error-bg,#fef2f2)] text-[var(--im-menu-error-text,#b91c1c)]",
};

export default function WarningBox({ icon, children, variant = "warning", className = "", ...props }: WarningBoxProps) {
    return (
        <div
            data-ui="warning"
            data-variant={variant}
            className={`p-[14px] border ${variants[variant]} flex gap-[10px] rounded-[8px] items-center text-[13px] ${className}`}
            {...props}
        >
            <span className="contents max-md:flex max-md:shrink-0 max-md:self-stretch max-md:items-center max-md:max-h-[calc(1em+16px)] text-lg panel-type-lg">
                <PanelIcon icon={icon} className="text-lg panel-type-lg" />
            </span>
            <div>{children}</div>
        </div>
    );
}
