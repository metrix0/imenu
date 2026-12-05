"use client";

import Link, { type LinkProps } from "next/link";
import { ArrowUpRight } from "lucide-react";
import type { ReactNode } from "react";

import { PanelIcon, type PanelIconSource } from "@/components/ui/PanelIcon";

export type PageBadgeVariant = "default" | "subtle";

type PageBadgeProps = {
    href: LinkProps["href"];
    icon: PanelIconSource;
    children: ReactNode;
    size?: "inline" | "button";
    variant?: PageBadgeVariant;
    newTab?: boolean;
    className?: string;
    "aria-label"?: string;
};

// Shared navigation badge used by panel links, including Assistente IA.
export default function PageBadge({
    href,
    icon,
    children,
    size = "inline",
    variant = "default",
    newTab = false,
    className = "",
    "aria-label": ariaLabel,
}: PageBadgeProps) {
    const inline = size === "inline";
    const subtle = inline && variant === "subtle";
    return (
        <Link
            data-ui={inline ? undefined : "button"}
            href={href}
            target={newTab ? "_blank" : undefined}
            rel={newTab ? "noopener noreferrer" : undefined}
            aria-label={ariaLabel}
            className={`inline-flex cursor-pointer items-center justify-center font-medium no-underline transition-[background-color,border-color,color] duration-150 focus-visible:outline-2 focus-visible:outline-offset-[3px] ${inline
                ? subtle
                    ? "gap-1 rounded-[6px] border panel-control-border px-1.5 py-0.5 align-middle text-xs panel-type-xs leading-[18px] whitespace-nowrap"
                    : "gap-1 rounded-[6px] border panel-control-border px-2 py-0.5 align-baseline text-xs panel-type-xs leading-5"
                : "mt-3 min-h-10 gap-2 rounded-[8px] border panel-control-border px-[14px] py-[9px] text-[13px] leading-5"
            } ${inline && variant === "default"
                ? "border-brand/20 bg-brand/5 text-brand panel-accent hover:bg-brand/10 focus-visible:outline-brand [[data-ui=warning]_&]:border-current/25 [[data-ui=warning]_&]:bg-transparent [[data-ui=warning]_&]:text-inherit! [[data-ui=warning]_&]:hover:bg-current/10 [[data-ui=warning]_&]:focus-visible:outline-current"
                : subtle
                    ? "border-[#e2e5e9] bg-[#f7f8fa] text-[#626973] hover:bg-[#f1f3f5] hover:text-[#1d1d1d] focus-visible:outline-[#626973]"
                    : "border-[#e2e5e9] bg-white text-[#1d1d1d] hover:bg-[#f1f3f5] focus-visible:outline-[#626973]"
            } ${className}`}
        >
            <PanelIcon icon={icon} iconSize={subtle ? 14 : undefined} className={subtle ? "shrink-0" : "text-base panel-type-base"} aria-hidden="true" />
            {children}
            <PanelIcon icon={ArrowUpRight} iconSize={subtle ? 11 : inline ? 12 : 14} aria-hidden="true" />
        </Link>
    );
}
