"use client";

import * as React from "react";
import { X } from "lucide-react";
import { usePanelAppearance } from "./PanelAppearance";
import { PanelIcon } from "./PanelIcon";

type InputProps = Omit<
    React.InputHTMLAttributes<HTMLInputElement>,
    "size"
> & {
    label?: string;
    labelAction?: React.ReactNode;
    icon?: React.ReactNode | string;
    iconPosition?: "left" | "right";
    numeric?: boolean;
    float?: boolean;
    locked?: boolean;
    inline?: boolean;
    onClear?: () => void;
};

export const publicFieldClasses = {
    wrapper: "flex flex-col gap-1 2xl:gap-2",
    label: "text-sm panel-type-sm font-medium md:text-xs 2xl:text-base",
    control: "w-full border panel-control-border border-[var(--im-menu-border,#d1d5db)] rounded-md panel-control-radius px-3 py-3 text-[var(--im-menu-text,#1d1d1d)] focus:border-[var(--im-menu-link,#f14400)] focus:outline-none focus:ring-0 2xl:text-lg",
};

const Input = React.forwardRef<HTMLInputElement, InputProps>(
    (
        {
            label,
            labelAction,
            icon,
            iconPosition = "left",
            numeric = false,
            float = false,
            className: providedClassName = "",
            locked = false,
            inline = false,
            onClear,
            defaultValue: providedDefaultValue,
            value,
            onInput,
            onKeyDown,
            type = "text",
            inputMode,
            ...inputProps
        },
        ref
    ) => {
        const panel = usePanelAppearance();
        const generatedId = React.useId();
        const inputId = inputProps.id ?? generatedId;
        const withIcon = Boolean(icon);
        const isLeft = iconPosition === "left";
        const clearable = Boolean(onClear) && !inline;
        const showClear = clearable && String(value ?? "").length > 0 && !inputProps.disabled && !inputProps.readOnly && !locked;
        const iconPadding = withIcon && isLeft ? "pl-10" : "";
        const rightPadding = clearable ? withIcon && !isLeft ? "pr-20" : "pr-11" : withIcon && !isLeft ? "pr-10" : "";
        const clearAppearance = clearable ? "[&::-webkit-search-cancel-button]:hidden" : "";

        const formatToFloat = (raw: string) => {
            let digits = raw.replace(/\D/g, "");

            if (digits.length === 0) return "0,00";
            if (digits.length === 1) digits = `00${digits}`;
            if (digits.length === 2) digits = `0${digits}`;

            const intPart = digits.slice(0, digits.length - 2);
            const decPart = digits.slice(digits.length - 2);

            return `${intPart},${decPart}`;
        };

        const handleInput = (
            event: React.FormEvent<HTMLInputElement>
        ) => {
            if (float) {
                event.currentTarget.value = formatToFloat(
                    event.currentTarget.value
                );
            }

            onInput?.(event);
        };

        const handleKeyDown = (
            event: React.KeyboardEvent<HTMLInputElement>
        ) => {
            if (numeric || float) {
                const key = event.key;
                const allowedKeys = [
                    "Backspace",
                    "Delete",
                    "Tab",
                    "ArrowLeft",
                    "ArrowRight",
                    "Home",
                    "End",
                ];

                if (
                    !allowedKeys.includes(key) &&
                    !/^[0-9]$/.test(key)
                ) {
                    event.preventDefault();
                }
            }

            onKeyDown?.(event);
        };

        const defaultValue =
            float &&
            (providedDefaultValue === undefined ||
                providedDefaultValue === null ||
                providedDefaultValue === "" ||
                providedDefaultValue === "0" ||
                providedDefaultValue === 0)
                ? "0,00"
                : providedDefaultValue;

        const isControlled =
            value !== undefined && value !== null;

        const className = inputProps.readOnly
            ? `${providedClassName} select-none`
            : providedClassName;
        const readOnlyInteractionProps: React.InputHTMLAttributes<HTMLInputElement> | undefined =
            inputProps.readOnly ? {
                tabIndex: -1,
                autoFocus: false,
                onPointerDown: (event) => {
                    event.preventDefault();
                    inputProps.onPointerDown?.(event);
                },
                onFocus: (event) => event.currentTarget.blur(),
            } : undefined;

        if (inline) {
            return <input {...inputProps} {...readOnlyInteractionProps} data-ui="input" ref={ref} type={type}
                inputMode={numeric || float ? "numeric" : inputMode}
                onKeyDown={handleKeyDown} onInput={handleInput}
                {...(isControlled ? { value } : { defaultValue })}
                className={panel
                    ? `min-h-11 !rounded-[8px] border-[#e2e5e9] bg-white !py-[11px] text-sm panel-type-sm leading-5 text-[#1d1d1d] outline-none shadow-none transition-[border-color,background-color,color] focus-visible:!border-[#d93d00] focus-visible:!outline-none ${type === "date" ? "focus-visible:!outline-none" : ""} ${className}`
                    : className} />;
        }

        const wrapperClassName = panel
            ? "flex min-w-0 flex-col gap-1.5"
            : publicFieldClasses.wrapper;
        const labelClassName = panel
            ? "text-xs panel-type-xs font-medium leading-[18px] text-[#1d1d1d]"
            : publicFieldClasses.label;
        const inputClassName = panel
            ? `min-h-11 w-full rounded-[8px] border panel-control-border border-[#e2e5e9] px-3 py-[11px] text-sm panel-type-sm leading-5 text-[#1d1d1d] outline-none shadow-none transition-[border-color,background-color,color] focus-visible:!border-[#d93d00] focus-visible:!outline-none placeholder:text-[#818994] disabled:cursor-not-allowed disabled:bg-[#f1f3f5] disabled:text-[#626973] aria-[invalid=true]:border-[#be2626]
                ${iconPadding} ${rightPadding} ${clearAppearance}
                ${className}
                ${locked ? "cursor-not-allowed bg-[#f1f3f5] text-[#626973]" : "bg-white"}`
            : `${publicFieldClasses.control}
                ${iconPadding} ${rightPadding} ${clearAppearance}
                ${className}
                ${locked ? "bg-[var(--im-menu-soft,#f3f4f6)] cursor-not-allowed text-[var(--im-menu-muted,#6b7280)]" : "bg-[var(--im-menu-soft,#fff)]"}`;

        const fieldLabel = label && (
            <label
                data-ui="field-label"
                htmlFor={inputId}
                className={labelClassName}
                onClick={inputProps.readOnly ? (event) => event.preventDefault() : undefined}
            >
                {label}
            </label>
        );

        return (
            <div data-ui="field" className={wrapperClassName}>
                {labelAction ? (
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                        {fieldLabel}
                        {labelAction}
                    </div>
                ) : fieldLabel}

                <div className="relative">
                    {withIcon && (
                        <span
                            data-ui="icon-slot"
                            className={`absolute top-1/2 flex -translate-y-1/2 items-center text-[var(--im-menu-muted,#6b7280)] ${
                                isLeft ? "left-3" : clearable ? "right-12" : "right-3"
                            }`}
                        >
                            {icon}
                        </span>
                    )}

                    <input
                        data-ui="input"
                        {...inputProps}
                        {...readOnlyInteractionProps}
                        id={inputId}
                        ref={ref}
                        type={type}
                        inputMode={
                            numeric || float
                                ? "numeric"
                                : inputMode
                        }
                        onKeyDown={handleKeyDown}
                        onInput={handleInput}
                        {...(isControlled
                            ? { value }
                            : { defaultValue })}
                        className={inputClassName}
                    />
                    {clearable && (
                        <button
                            type="button"
                            aria-label="Limpar busca"
                            aria-hidden={!showClear}
                            disabled={!showClear}
                            className={`absolute right-1 top-1/2 flex size-9 -translate-y-1/2 items-center justify-center rounded-md text-[var(--im-menu-muted,#6b7280)] transition-[opacity,scale,color] duration-200 ease-out hover:text-[var(--im-menu-link,#f14400)] focus-visible:outline-2 focus-visible:outline-[var(--im-menu-link,#f14400)] motion-reduce:transition-none ${showClear ? "cursor-pointer opacity-100 scale-100" : "pointer-events-none opacity-0 scale-75"}`}
                            onPointerDown={event => event.preventDefault()}
                            onClick={onClear}
                        >
                            <PanelIcon icon={X} iconSize={18} aria-hidden="true" />
                        </button>
                    )}
                </div>
            </div>
        );
    }
);

Input.displayName = "Input";

export default Input;
