"use client";

import type { ButtonHTMLAttributes, ReactNode } from "react";

type TextButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & { leftIcon?: ReactNode; iconOnly?: boolean; /** Preserve specialized call-site styling without applying the default appearance. */ unstyled?: boolean };

export default function TextButton({ children, leftIcon, iconOnly = false, unstyled = false, className = "", type = "button", ...props }: TextButtonProps) {
    return (
        <button type={type} data-ui="text-button" data-icon-only={iconOnly || undefined}
            className={unstyled ? className : `inline-flex cursor-pointer items-center gap-1.5 text-[var(--panel-muted)] transition-colors enabled:hover:text-[var(--panel-text)] focus-visible:outline-2 disabled:cursor-not-allowed ${iconOnly ? "size-11 shrink-0 justify-center rounded-[8px] border border-transparent bg-transparent md:size-10 focus:outline-none focus-visible:outline-[#626973] focus-visible:outline-offset-[3px] disabled:opacity-[0.48]" : "rounded focus-visible:outline-offset-2 focus-visible:outline-brand disabled:opacity-40"} ${className}`}
            {...props}>
            {leftIcon && <span className="inline-flex shrink-0 items-center justify-center">{leftIcon}</span>}
            {children}
        </button>
    );
}
