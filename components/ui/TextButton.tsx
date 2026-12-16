"use client";

import type { ButtonHTMLAttributes, ReactNode } from "react";

type TextButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & { leftIcon?: ReactNode };

export default function TextButton({ children, leftIcon, className = "", type = "button", ...props }: TextButtonProps) {
    return (
        <button type={type} data-ui="text-button"
            className={`inline-flex cursor-pointer items-center gap-1.5 rounded text-xs font-medium leading-4 text-[var(--panel-muted)] transition-colors enabled:hover:text-[var(--panel-text)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand disabled:cursor-not-allowed disabled:opacity-40 ${className}`}
            {...props}>
            {leftIcon && <span className="inline-flex shrink-0 items-center justify-center">{leftIcon}</span>}
            {children}
        </button>
    );
}
