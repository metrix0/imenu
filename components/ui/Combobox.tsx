"use client";

import { useId, useLayoutEffect, useRef, useState, type ComponentProps, type ReactNode } from "react";
import Input from "./Input";
import { useModalExitSnapshot } from "./Modal";
import { usePanelAppearance } from "./PanelAppearance";

type ComboboxProps<T> = Pick<ComponentProps<typeof Input>,
    "label" | "placeholder" | "autoComplete" | "icon" | "className" | "disabled"
> & {
    value: string;
    onChange: (text: string) => void;
    onSelect: (option: T) => void;
    options: readonly T[];
    optionKey: (option: T) => string;
    renderOption: (option: T) => ReactNode;
    isSelected?: (option: T) => boolean;
    listLabel: string;
    onOpenChange?: (open: boolean) => void;
    openOnFocus?: boolean;
    clearable?: boolean;
    footer?: ReactNode;
};

// The caller supplies matching options, whether filtered locally or fetched.
// Typing never commits a suggestion until the user explicitly chooses one.
export default function Combobox<T>({
    value, onChange, onSelect, options, optionKey, renderOption, isSelected, listLabel,
    onOpenChange, openOnFocus = true, clearable, footer, ...field
}: ComboboxProps<T>) {
    const panel = usePanelAppearance();
    const listId = useId();
    const wrapper = useRef<HTMLDivElement>(null);
    const menu = useRef<HTMLDivElement>(null);
    const [upwards, setUpwards] = useState(false);
    const input = useRef<HTMLInputElement>(null);
    const list = useRef<HTMLDivElement>(null);
    const [open, setOpen] = useState(false);
    const [highlight, setHighlight] = useState<string | null>(null);
    const visible = open && !field.disabled && options.length > 0;
    const active = visible && highlight !== null ? options.findIndex(item => optionKey(item) === highlight) : -1;
    const shown = useModalExitSnapshot(visible, visible ? { options, footer } : null);

    // A checkout sheet can clip the menu well before the viewport edge.
    useLayoutEffect(() => {
        const container = wrapper.current;
        const scroller = menu.current;
        if (!visible || !container || !scroller) return;
        const viewport = window.visualViewport;
        const position = () => {
            const rect = container.getBoundingClientRect();
            let top = viewport?.offsetTop ?? 0;
            let bottom = top + (viewport?.height ?? window.innerHeight);
            for (let parent = container.parentElement; parent; parent = parent.parentElement) {
                if (getComputedStyle(parent).overflowY === "visible") continue;
                const bounds = parent.getBoundingClientRect();
                top = Math.max(top, bounds.top);
                bottom = Math.min(bottom, bounds.bottom);
            }
            const below = bottom - rect.bottom - 12;
            const above = rect.top - top - 12;
            const flip = below < Math.min(256, scroller.scrollHeight) && above > below;
            setUpwards(flip);
            scroller.style.maxHeight = `${Math.max(44, Math.min(256, flip ? above : below))}px`;
        };
        position();
        window.addEventListener("resize", position);
        viewport?.addEventListener("resize", position);
        return () => {
            window.removeEventListener("resize", position);
            viewport?.removeEventListener("resize", position);
        };
    }, [visible, options.length]);

    function toggle(next: boolean) {
        setHighlight(null);
        if (open === next) return;
        setOpen(next);
        onOpenChange?.(next);
    }

    function edit(text: string) {
        onChange(text);
        toggle(true);
    }

    function choose(option: T) {
        onSelect(option);
        toggle(false);
    }

    return (
        <div ref={wrapper} className={`relative min-w-0 ${visible ? "z-[100]" : ""}`}
            onBlur={event => {
                if (!event.currentTarget.contains(event.relatedTarget)) toggle(false);
            }}
            onKeyDown={event => {
                if (event.key === "Escape" && open && !event.nativeEvent.isComposing) {
                    event.stopPropagation();
                    event.preventDefault();
                    input.current?.focus();
                    toggle(false);
                }
            }}>
            <Input {...field} ref={input} value={value} role="combobox" aria-autocomplete="list"
                aria-expanded={visible} aria-controls={listId}
                aria-activedescendant={active >= 0 ? `${listId}-${active}` : undefined}
                onFocus={() => { if (openOnFocus) toggle(true); }}
                onClick={() => { if (openOnFocus) toggle(true); }}
                onChange={event => edit(event.target.value)}
                onClear={clearable ? () => { edit(""); input.current?.focus(); } : undefined}
                onKeyDown={event => {
                    if (event.nativeEvent.isComposing) return;
                    if (event.key === "Enter" && active >= 0) {
                        event.preventDefault();
                        choose(options[active]);
                    }
                    if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
                    event.preventDefault();
                    if (!open) toggle(true);
                    if (!options.length) return;
                    const next = event.key === "ArrowDown" ? (active + 1) % options.length
                        : active <= 0 ? options.length - 1 : active - 1;
                    setHighlight(optionKey(options[next]));
                    list.current?.children[next]?.scrollIntoView({ block: "nearest" });
                }}
            />
            <div data-ui="dropdown-menu" aria-hidden={!visible} inert={!visible}
                className={`absolute inset-x-0 z-[110] border shadow-lg
                    ${upwards ? "bottom-full mb-2 origin-bottom" : "top-full mt-2 origin-top"}
                    ${shown ? "" : "invisible"} transition-[opacity,translate,scale] ease-out motion-reduce:transition-none
                    ${panel ? "rounded-lg border-[#e2e5e9] bg-white" : "rounded-xl border-[var(--im-menu-border,#e5e7eb)] bg-[var(--im-menu-surface,#fff)]"}
                    ${visible ? "translate-y-0 scale-100 opacity-100 duration-200" : "pointer-events-none -translate-y-1 scale-[0.98] opacity-0 duration-150"}`}>
                <div ref={menu} className="thin-scrollbar max-h-64 overflow-y-auto overscroll-contain p-1.5">
                    <div ref={list} id={listId} role="listbox" aria-label={listLabel}>
                        {shown?.options.map((option, index) => {
                            const selected = !!isSelected?.(option);
                            return <button key={optionKey(option)} type="button" id={`${listId}-${index}`}
                                role="option" aria-selected={selected} tabIndex={-1}
                                onMouseDown={event => event.preventDefault()}
                                onClick={() => choose(option)}
                                className={`flex w-full cursor-pointer flex-wrap items-center justify-between gap-x-3 rounded-lg px-3 py-2.5 text-left text-sm
                                    transition-colors duration-150 motion-reduce:transition-none ${panel ? "" : "font-medium 2xl:text-base"}
                                    ${active === index || selected
                                        ? panel ? "bg-[#fff1ea] text-[#c43700]" : "bg-[var(--im-menu-accent-soft,#f144000d)] text-[var(--im-menu-link,#f14400)]"
                                        : panel ? "text-[#1d1d1d] hover:bg-[#f5f5f5]" : "text-[var(--im-menu-text-soft,#374151)] hover:bg-[var(--im-menu-raised,#f9fafb)]"}`}>
                                {renderOption(option)}
                            </button>;
                        })}
                    </div>
                    {shown?.footer}
                </div>
            </div>
        </div>
    );
}
