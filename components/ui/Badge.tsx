"use client";

import * as React from "react";
import { PanelIcon, type PanelIconSource } from "./PanelIcon";
import Tooltip from "./Tooltip";
import { Info as LucideInfo } from "lucide-react";

export type BadgeVariant =
    | "brand"
    | "neutral"
    | "success"
    | "warning"
    | "recommended"
    | "notRecommended"
    | "info"
    | "danger"
    | "orange"
    | "purple"
    | "pink";

export type BadgeMode = "default" | "pill";

type BadgeProps = React.HTMLAttributes<HTMLSpanElement> & {
    icon?: PanelIconSource;
    infoText?: string;
    infoLabel?: string;
    variant?: BadgeVariant;
    mode?: BadgeMode;
    uppercase?: boolean;
};

const variants: Record<BadgeVariant, string> = {
    brand: "bg-white !text-brand ring-brand/25",
    neutral: "bg-gray-50 panel-bg-canvas !text-gray-600 ring-gray-200",
    success: "bg-green-50 !text-green-700 ring-green-200",
    warning: "bg-yellow-50 !text-yellow-700 ring-yellow-200",
    recommended: "bg-[#fff1ea] !text-[#c43700]",
    notRecommended: "bg-[#fff4d6] !text-[#946200]",
    info: "bg-blue-50 !text-blue-700 ring-blue-200",
    danger: "bg-red-50 !text-red-700 ring-red-200",
    orange: "bg-orange-50 !text-orange-800 ring-orange-200",
    purple: "bg-purple-50 !text-purple-700 ring-purple-200",
    pink: "bg-[light-dark(var(--color-pink-50),#40243a)] !text-[color:light-dark(var(--color-pink-700),#f9a8d4)] ring-[color:light-dark(var(--color-pink-200),#75425f)]",
};

const modes: Record<BadgeMode, string> = {
    default:
        "inline-flex shrink-0 items-center gap-1 align-middle rounded-full px-2 py-1 !text-[11px] leading-none font-medium panel-weight-medium",
    pill: "inline-flex shrink-0 items-center justify-center gap-1 align-middle rounded-full min-h-[13px] px-1.5 py-0.5 !text-[9px] leading-none font-medium panel-weight-medium tracking-wide",
};

export default function Badge({
    children,
    icon,
    infoText,
    infoLabel = "Mais informações",
    variant = "brand",
    mode = "default",
    uppercase,
    className = "",
    ...props
}: BadgeProps) {
    const shouldUppercase = uppercase ?? (mode === "pill");
    const recommendation = variant === "recommended" || variant === "notRecommended";
    const badgeIcon = icon && <PanelIcon icon={icon} className="shrink-0" aria-hidden="true" />;

    return (
        <span
            data-ui="badge"
            data-variant={variant}
            data-mode={mode}
            className={`${modes[mode]} ${recommendation ? "ring-0" : "ring-1 ring-inset"} ${shouldUppercase ? "uppercase" : ""} ${variants[variant]} ${className}`}
            {...props}
        >
            {!recommendation && badgeIcon}
            {mode === "pill" && shouldUppercase ? (
                <span style={{top: 1}} className="relative ![font-size:inherit]">{children}</span>
            ) : children}
            {recommendation && badgeIcon}
            {infoText && (
                <Tooltip text={infoText} size="medium" showOnClick parentClassName="inline-flex shrink-0 items-center leading-none">
                    <button type="button" aria-label={infoLabel} className="relative inline-flex h-[1em] w-[1em] items-center justify-center text-inherit after:absolute after:-inset-1 after:content-['']">
                        <PanelIcon icon={LucideInfo} aria-hidden="true" />
                    </button>
                </Tooltip>
            )}
        </span>
    );
}
