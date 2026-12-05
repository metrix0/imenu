"use client";

import { PanelIcon, type PanelIconSource } from "@/components/ui/PanelIcon";

type WarningBoxProps = React.HTMLAttributes<HTMLDivElement> & {
    icon: PanelIconSource;
    children: React.ReactNode;
};

export default function WarningBox({ icon, children, className = "", ...props }: WarningBoxProps) {
    return (
        <div
            data-ui="warning"
            className={`p-[14px] border border-[color:color-mix(in_srgb,var(--im-menu-warning-text,#7b4d00)_15%,transparent)] bg-[var(--im-menu-warning-bg,#fff8eb)] text-[var(--im-menu-warning-text,#7b4d00)] flex gap-[10px] rounded-[8px] items-center text-[13px] ${className}`}
            {...props}
        >
            <PanelIcon icon={icon} className="text-lg panel-type-lg" />
            <div>{children}</div>
        </div>
    );
}
