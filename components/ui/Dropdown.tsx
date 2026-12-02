"use client";
import * as React from "react";
import { createPortal } from "react-dom";
import { usePanelAppearance } from "./PanelAppearance";
import Input from "./Input";
import { PanelIcon, iconVariants } from "@/components/ui/PanelIcon";
import { faCheck, faChevronDown } from "@fortawesome/free-solid-svg-icons";
import { ChevronDown as LucideChevronDown, Check as LucideCheck } from "lucide-react";

export type DropdownOption = {
    value: string | number;
    label: string;
    disabled?: boolean;
};

type DropdownProps = React.SelectHTMLAttributes<HTMLSelectElement> & {
    label?: string;
    options?: DropdownOption[];
    actionMenu?: { label: string; icon?: React.ReactNode; onSelect: (value: string | number) => void };
    chevronClassName?: string;
    custom?: boolean;
    scrollToSelected?: boolean;
    search?: {
        placeholder: string;
        filter: (option: DropdownOption, query: string) => boolean;
    };
};

const LegacyDropdown = React.forwardRef<HTMLSelectElement, DropdownProps>(function LegacyDropdown(
    {
        label,
        options = [],
        className = "",
        chevronClassName,
        custom = false,
        ...props
    },
    ref
) {
    const [open, setOpen] = React.useState(false);
    const selectRef = React.useRef<HTMLSelectElement>(null);
    const rootRef = React.useRef<HTMLDivElement>(null);
    const triggerRef = React.useRef<HTMLButtonElement>(null);
    const listRef = React.useRef<HTMLDivElement>(null);
    const listId = React.useId();

    React.useEffect(() => {
        if (!custom || !open) return;
        const closeOutside = (event: PointerEvent) => {
            if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
        };
        document.addEventListener("pointerdown", closeOutside);
        return () => document.removeEventListener("pointerdown", closeOutside);
    }, [custom, open]);

    const focusOption = (index: number) => {
        const buttons = listRef.current?.querySelectorAll<HTMLButtonElement>('[role="option"]');
        if (buttons?.length) buttons[(index + buttons.length) % buttons.length]?.focus();
    };

    React.useImperativeHandle(ref, () => selectRef.current as HTMLSelectElement);

    const handleToggle = () => {
        setOpen((prev) => !prev);
        selectRef.current?.focus();
    };

    const isTablePicker =
        label === "Mesa" &&
        options.some(
            (option) => option.value === "" && option.label === "Selecione sua mesa"
        );

    if (isTablePicker || custom) {
        const selectedValue = props.value ?? props.defaultValue ?? (custom ? options[0]?.value : "") ?? "";
        const selectedOption = options.find(
            (option) => String(option.value) === String(selectedValue)
        );

        const handleSelect = (value: string | number) => {
            if (selectRef.current) {
                selectRef.current.value = String(value);
                selectRef.current.dispatchEvent(
                    new Event("change", { bubbles: true })
                );
            }
            setOpen(false);
            if (custom) triggerRef.current?.focus();
        };

        return (
            <div ref={rootRef} data-ui="field" className={`flex flex-col gap-1.5 ${custom ? "min-w-0" : ""}`}
                onBlur={custom ? (event) => {
                    if (!event.currentTarget.contains(event.relatedTarget as Node)) setOpen(false);
                } : undefined}
            >
                {label && (
                    <label data-ui="field-label" className="text-xs panel-type-xs font-medium leading-[18px] text-[var(--im-menu-text,#1d1d1d)]">
                        {label}
                    </label>
                )}

                <div className={`relative w-full ${open ? "z-[100]" : ""}`}>
                    <select
                        ref={selectRef}
                        className="sr-only"
                        tabIndex={-1}
                        {...props}
                    >
                        {options.map((option) => (
                            <option key={option.value} value={option.value}>
                                {option.label}
                            </option>
                        ))}
                    </select>

                    <button
                        data-ui="dropdown-trigger"
                        ref={triggerRef}
                        type="button"
                        aria-haspopup="listbox"
                        aria-expanded={open}
                        aria-controls={custom ? listId : undefined}
                        aria-label={custom ? props["aria-label"] || label : undefined}
                        disabled={custom ? props.disabled : undefined}
                        onKeyDown={custom ? (event) => {
                            if (["ArrowDown", "ArrowUp"].includes(event.key)) {
                                event.preventDefault();
                                setOpen(true);
                                const index = Math.max(0, options.findIndex(option => String(option.value) === String(selectedValue)));
                                requestAnimationFrame(() => focusOption(index));
                            } else if (event.key === "Escape") setOpen(false);
                        } : undefined}
                        onClick={() => setOpen((prev) => !prev)}
                        className={`flex min-h-11 w-full cursor-pointer items-center justify-between rounded-lg panel-radius-card border panel-control-border border-[var(--im-menu-border,#e2e5e9)] bg-[var(--im-menu-surface,#fff)] px-3 py-2.5 text-left text-sm panel-type-sm font-normal text-[var(--im-menu-text,#1d1d1d)] outline-none transition-colors hover:bg-[var(--im-menu-raised,#f7f8fa)] focus:border-[var(--im-menu-link,#d93d00)] disabled:cursor-not-allowed disabled:bg-[var(--im-menu-soft,#f1f3f5)] disabled:text-[var(--im-menu-muted,#626973)] ${custom ? className : ""}`}
                        style={{
                            backgroundColor: "var(--im-menu-soft, #ffffff)",
                            borderColor: "var(--im-menu-border, #e2e5e9)",
                            color: "var(--im-menu-text, #1d1d1d)",
                        }}
                    >
                        <span
                            style={{ color: selectedValue === "" ? "var(--im-menu-muted, #818994)" : "var(--im-menu-text, #1d1d1d)" }}
                            className={`truncate ${
                                selectedValue === ""
                                    ? "text-[var(--im-menu-muted,#818994)]"
                                    : "text-[var(--im-menu-text,#1d1d1d)]"
                            }`}
                        >
                            {selectedOption?.label || (custom ? "Selecione" : "Selecione sua mesa")}
                        </span>
                        <PanelIcon
                            icon={iconVariants(LucideChevronDown, faChevronDown)}
                            style={{ color: "var(--im-menu-muted, #626973)" }}
                            className={`ml-3 shrink-0 text-xs panel-type-xs text-[var(--im-menu-muted,#626973)] transition-transform duration-150 ${
                                open ? "rotate-180" : ""
                            }`}
                        />
                    </button>

                    <div
                        ref={listRef}
                        id={custom ? listId : undefined}
                        role="listbox"
                        aria-label={custom ? props["aria-label"] || label : undefined}
                        aria-hidden={custom ? !open : undefined}
                        inert={custom ? !open : undefined}
                        data-ui="dropdown-menu"
                        style={{ backgroundColor: "var(--im-menu-surface, #ffffff)", ...(open ? { borderColor: "var(--im-menu-border, #e2e5e9)" } : {}) }}
                        className={`absolute left-0 right-0 top-full z-[110] mt-1.5 origin-top overflow-hidden rounded-lg panel-radius-card border panel-control-border bg-[var(--im-menu-surface,#fff)] shadow-[0_6px_20px_#1d1d1d12] transition-all duration-150 ease-out ${
                            open
                                ? "max-h-64 translate-y-0 scale-y-100 border-[var(--im-menu-border,#e2e5e9)] opacity-100"
                                : "pointer-events-none max-h-0 -translate-y-1 scale-y-95 border-transparent opacity-0"
                        }`}
                    >
                        <div className="max-h-64 overflow-y-auto p-1.5">
                            {options.map((option, index) => {
                                const selected =
                                    String(option.value) === String(selectedValue);
                                const placeholder = option.value === "";

                                return (
                                    <button
                                        key={option.value}
                                        type="button"
                                        role="option"
                                        aria-selected={selected}
                                        style={{
                                            color: selected && !placeholder
                                                ? "var(--im-menu-link, #c43700)"
                                                : placeholder
                                                    ? "var(--im-menu-muted, #818994)"
                                                    : "var(--im-menu-text, #1d1d1d)",
                                            ...(selected && !placeholder
                                                ? { backgroundColor: "var(--im-menu-accent-soft, #fff1ea)" }
                                                : {}),
                                        }}
                                        onKeyDown={custom ? (event) => {
                                            if (["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key)) {
                                                event.preventDefault();
                                                focusOption(event.key === "Home" ? 0 : event.key === "End" ? options.length - 1 : index + (event.key === "ArrowDown" ? 1 : -1));
                                            } else if (event.key === "Escape") {
                                                event.preventDefault();
                                                setOpen(false);
                                                triggerRef.current?.focus();
                                            }
                                        } : undefined}
                                        onClick={() => handleSelect(option.value)}
                                        className={`flex min-h-10 w-full cursor-pointer items-center justify-between gap-3 rounded-[5px] px-2.5 py-[9px] text-left text-sm panel-type-sm font-normal transition-colors ${
                                            selected && !placeholder
                                                ? "bg-[var(--im-menu-accent-soft,#fff1ea)] text-[var(--im-menu-link,#c43700)]"
                                                : placeholder
                                                  ? "text-[var(--im-menu-muted,#818994)] hover:bg-[var(--im-menu-raised,#f1f3f5)]"
                                                  : "text-[var(--im-menu-text,#1d1d1d)] hover:bg-[var(--im-menu-raised,#f1f3f5)]"
                                        }`}
                                    >
                                        <span className="truncate">{option.label}</span>
                                        {selected && !placeholder && (
                                            <PanelIcon
                                                icon={iconVariants(LucideCheck, faCheck)}
                                                style={{ color: "var(--im-menu-link, #c43700)" }}
                                                className="shrink-0 text-xs panel-type-xs text-[var(--im-menu-link,#c43700)]"
                                            />
                                        )}
                                    </button>
                                );
                            })}
                        </div>
                    </div>
                </div>
            </div>
        );
    }

    return (
        <div data-ui="field" className="flex flex-col gap-1.5">
            {label && <label data-ui="field-label" className="text-xs panel-type-xs font-medium leading-[18px] text-[var(--im-menu-text,#1d1d1d)]">{label}</label>}

            <div
                className="relative inline-block w-full cursor-pointer"
                onClick={handleToggle}
            >
                <select
                    ref={selectRef}
                    className={`min-h-11 w-full cursor-pointer appearance-none rounded-lg panel-radius-card border panel-control-border border-[var(--im-menu-border,#e2e5e9)] bg-[var(--im-menu-surface,#fff)] px-3 py-2.5 pr-9 text-sm panel-type-sm text-[var(--im-menu-text,#1d1d1d)] outline-none transition-colors duration-150 hover:bg-[var(--im-menu-raised,#f7f8fa)] focus:border-[var(--im-menu-link,#d93d00)] disabled:cursor-not-allowed disabled:bg-[var(--im-menu-soft,#f1f3f5)] disabled:text-[var(--im-menu-muted,#626973)] ${className}`}
                    onBlur={() => setOpen(false)}
                    {...props}
                >
                    {options.map((o) => (
                        <option key={o.value} value={o.value}>
                            {o.label}
                        </option>
                    ))}
                </select>

                <PanelIcon
                    icon={iconVariants(LucideChevronDown, faChevronDown)}
                    className={`pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-sm panel-type-sm text-[var(--im-menu-muted,#626973)] transition-transform duration-150 ${
                        open ? "rotate-180" : ""
                    } ${chevronClassName || ""}`}
                />
            </div>
        </div>
    );
});

const Dropdown = React.forwardRef<HTMLSelectElement, DropdownProps>(function Dropdown({ scrollToSelected, search, actionMenu, ...props }, ref) {
    const panel = usePanelAppearance();
    if (!panel && !actionMenu && !props.options) {
        const { label, custom, chevronClassName, options, className = "", ...nativeProps } = props;
        return <select {...nativeProps} ref={ref} className={`min-h-11 w-full cursor-pointer rounded-lg panel-radius-card border panel-control-border border-[var(--im-menu-border,#e2e5e9)] bg-[var(--im-menu-surface,#fff)] px-3 py-2.5 text-sm panel-type-sm text-[var(--im-menu-text,#1d1d1d)] outline-none transition-colors hover:bg-[var(--im-menu-raised,#f7f8fa)] focus:border-[var(--im-menu-link,#d93d00)] disabled:cursor-not-allowed disabled:bg-[var(--im-menu-soft,#f1f3f5)] disabled:text-[var(--im-menu-muted,#626973)] ${className}`} />;
    }
    const options = props.options ?? React.Children.toArray(props.children).flatMap(child => {
        if (!React.isValidElement<React.ComponentProps<"option">>(child) || child.type !== "option") return [];
        const label = String(child.props.children ?? "");
        return [{ value: String(child.props.value ?? label), label, disabled: child.props.disabled }];
    });
    return panel || actionMenu
        ? <PanelDropdown {...props} options={options} scrollToSelected={scrollToSelected} search={search} actionMenu={actionMenu} ref={ref} />
        : <LegacyDropdown {...props} options={options} ref={ref} />;
});

const PanelDropdown = React.forwardRef<HTMLSelectElement, DropdownProps>(function PanelDropdown(
    { label, options = [], className = "", chevronClassName, custom, children, scrollToSelected, search, actionMenu, ...props }, ref
) {
    const id = React.useId();
    const selectRef = React.useRef<HTMLSelectElement>(null);
    const triggerRef = React.useRef<HTMLButtonElement>(null);
    const menuRef = React.useRef<HTMLDivElement>(null);
    const searchRef = React.useRef<HTMLInputElement>(null);
    const searchListRef = React.useRef<HTMLDivElement>(null);
    const [query, setQuery] = React.useState("");
    const [open, setOpen] = React.useState(false);
    const [uncontrolledValue, setUncontrolledValue] = React.useState(props.defaultValue ?? options[0]?.value ?? "");
    const [mounted, setMounted] = React.useState(false);
    const [active, setActive] = React.useState(false);
    React.useEffect(() => {
        if (open) {
            setMounted(true);
            let secondFrame = 0;
            const frame = requestAnimationFrame(() => { secondFrame = requestAnimationFrame(() => setActive(true)); });
            return () => { cancelAnimationFrame(frame); cancelAnimationFrame(secondFrame); };
        }
        setActive(false);
        setQuery("");
        const timer = window.setTimeout(() => setMounted(false), 200);
        return () => window.clearTimeout(timer);
    }, [open]);
    const [position, setPosition] = React.useState<React.CSSProperties>({});
    const value = props.value ?? uncontrolledValue;
    const selected = options.find(option => String(option.value) === String(value));
    const searchQuery = query.trim();
    const visibleOptions = search && searchQuery
        ? options.filter(option => search.filter(option, searchQuery))
        : options;
    const hasSearch = Boolean(search);
    React.useImperativeHandle(ref, () => selectRef.current as HTMLSelectElement);

    React.useLayoutEffect(() => {
        if (!open || !mounted || position.position !== "fixed") return;
        if (scrollToSelected) {
            const list = searchListRef.current ?? menuRef.current;
            const option = list?.querySelector<HTMLButtonElement>('[aria-selected="true"]');
            if (list && option) {
                list.scrollTop = option.offsetTop - (list.clientHeight - option.offsetHeight) / 2;
                if (!hasSearch) option.focus({ preventScroll: true });
            }
        }
        searchRef.current?.focus({ preventScroll: true });
    }, [open, mounted, position.position, scrollToSelected, hasSearch]);

    const focusOption = (index: number) => {
        const elements = menuRef.current?.querySelectorAll<HTMLButtonElement>('[role="option"]:not(:disabled), [role="menuitem"]:not(:disabled)');
        if (elements?.length) elements[(index + elements.length) % elements.length]?.focus();
    };

    React.useEffect(() => {
        if (!open) return;
        const updatePosition = () => {
            const rect = triggerRef.current?.getBoundingClientRect();
            if (!rect) return;
            const below = window.innerHeight - rect.bottom - 12;
            const above = rect.top - 12;
            const upwards = below < Math.min(264, options.length * 44 + 12) && above > below;
            setPosition({ position: "fixed", left: Math.max(8, Math.min(rect.left, window.innerWidth - rect.width - 8)), width: Math.min(rect.width, window.innerWidth - 16),
                top: upwards ? undefined : rect.bottom + 6, bottom: upwards ? window.innerHeight - rect.top + 6 : undefined,
                maxHeight: Math.max(44, Math.min(264, upwards ? above : below)) });
        };
        const closeOutside = (event: PointerEvent) => {
            if (!triggerRef.current?.contains(event.target as Node) && !menuRef.current?.contains(event.target as Node)) setOpen(false);
        };
        updatePosition();
        window.addEventListener("resize", updatePosition);
        window.addEventListener("scroll", updatePosition, true);
        document.addEventListener("pointerdown", closeOutside);
        return () => {
            window.removeEventListener("resize", updatePosition);
            window.removeEventListener("scroll", updatePosition, true);
            document.removeEventListener("pointerdown", closeOutside);
        };
    }, [open, options.length]);

    const closeOnBlur = (event: React.FocusEvent<HTMLElement>) => {
        if (event.relatedTarget && !triggerRef.current?.contains(event.relatedTarget) && !menuRef.current?.contains(event.relatedTarget)) setOpen(false);
    };
    const choose = (nextValue: string | number) => {
        if (actionMenu) {
            actionMenu.onSelect(nextValue);
        } else if (selectRef.current) {
            selectRef.current.value = String(nextValue);
            selectRef.current.dispatchEvent(new Event("change", { bubbles: true }));
        }
        setOpen(false);
        triggerRef.current?.focus();
    };

    const closeAndFocusTrigger = () => {
        setOpen(false);
        triggerRef.current?.focus();
    };

    const optionButtons = visibleOptions.map(option => {
        const optionSelected = !actionMenu && String(option.value) === String(value);
        return <button key={option.value} type="button" role={actionMenu ? "menuitem" : "option"}
            aria-selected={actionMenu ? undefined : optionSelected} disabled={option.disabled} tabIndex={search ? -1 : undefined}
            className={`flex min-h-10 w-full cursor-pointer items-center justify-between gap-3 rounded-[5px] px-2.5 py-[9px] text-left text-sm panel-type-sm hover:bg-[#f1f3f5] focus-visible:bg-[#f1f3f5] focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-45 ${optionSelected ? "bg-[#fff1ea] text-[#c43700]" : "text-[#1d1d1d]"}`}
            onClick={() => choose(option.value)}
            onKeyDown={event => {
                if (["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key)) {
                    event.preventDefault();
                    const buttons = Array.from(menuRef.current?.querySelectorAll('[role="option"]:not(:disabled), [role="menuitem"]:not(:disabled)') || []);
                    const index = buttons.indexOf(event.currentTarget);
                    focusOption(event.key === "Home" ? 0 : event.key === "End" ? -1 : index + (event.key === "ArrowDown" ? 1 : -1));
                }
            }}>
            <span>{option.label}</span>
            {optionSelected && <PanelIcon icon={iconVariants(LucideCheck, faCheck)} className="h-3.5 w-3.5" />}
        </button>;
    });

    return <div data-ui="field" className="panel-dropdown-field flex min-w-0 flex-col gap-1.5">
        {label && <label data-ui="field-label" htmlFor={`${id}-trigger`} className="block text-xs panel-type-xs font-medium leading-[18px] text-[#1d1d1d]">{label}</label>}
        {!actionMenu && <select {...props} ref={selectRef} className="sr-only" tabIndex={-1} aria-hidden="true"
            onChange={event => { setUncontrolledValue(event.target.value); props.onChange?.(event); }}
            onInvalid={event => { props.onInvalid?.(event); triggerRef.current?.focus(); }}>
            {options.map(option => <option key={option.value} value={option.value} disabled={option.disabled}>{option.label}</option>)}
        </select>}
        <button ref={triggerRef} id={`${id}-trigger`} type="button" data-ui="dropdown-trigger"
            aria-haspopup={actionMenu ? "menu" : search ? "dialog" : "listbox"} aria-expanded={open} aria-controls={open ? `${id}-popup` : undefined}
            aria-label={props["aria-label"] || label} aria-labelledby={props["aria-labelledby"]}
            aria-invalid={props["aria-invalid"]} disabled={props.disabled}
            className={`flex w-full cursor-pointer items-center justify-between gap-3 rounded-[8px] border panel-control-border border-[#e2e5e9] bg-white text-left text-[#1d1d1d] outline-none disabled:cursor-not-allowed disabled:bg-[#f1f3f5] disabled:opacity-[.55] ${className}`}
            style={{ height: 44, minHeight: 44, padding: "10px 12px", fontSize: 14, fontWeight: 400, transition: "border-color 160ms, background-color 160ms" }}
            onClick={() => setOpen(prev => !prev)} onBlur={closeOnBlur}
            onKeyDown={event => {
                if (["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key)) {
                    event.preventDefault(); setOpen(true);
                    if (!search && (!scrollToSelected || event.key === "Home" || event.key === "End")) {
                        requestAnimationFrame(() => focusOption(event.key === "End" || event.key === "ArrowUp" ? -1 : 0));
                    }
                } else if (event.key === "Escape" && open) { event.stopPropagation(); setOpen(false); }
            }}>
            {actionMenu ? <span className="flex min-w-0 items-center gap-2 whitespace-nowrap">{actionMenu.icon}{actionMenu.label}</span> : <span className="min-w-0 truncate">{selected?.label ?? "Selecione"}</span>}
            <PanelIcon
                icon={iconVariants(LucideChevronDown, faChevronDown)}
                className={`shrink-0 text-[#626973] ${open ? "rotate-180" : ""} ${chevronClassName || ""}`}
                style={{ width: 14, height: 14, transition: "transform 180ms ease, rotate 180ms ease" }}
            />
        </button>
        {mounted && createPortal(<div className={`panel-essencial panel-dropdown-portal z-[1000] overscroll-contain rounded-[8px] border panel-control-border border-[#e2e5e9] bg-white p-[5px] shadow-[0_6px_20px_#1d1d1d12] ${search ? "flex flex-col overflow-hidden" : "overflow-y-auto"} ${active ? "scale-100 opacity-100" : "pointer-events-none scale-[0.99] opacity-0"}`} style={{ ...position, transformOrigin: "top", transition: "opacity 200ms cubic-bezier(0.4, 0, 0.2, 1), transform 200ms cubic-bezier(0.4, 0, 0.2, 1)" }}
            data-state={active ? "open" : "closed"} aria-hidden={!open} inert={!open}
            ref={menuRef} id={`${id}-popup`} role={actionMenu ? "menu" : search ? "dialog" : "listbox"} aria-label={props["aria-label"] || label}
            data-ui="dropdown-menu" onBlur={closeOnBlur} onKeyDown={event => {
                if (event.key === "Escape") {
                    event.preventDefault();
                    event.stopPropagation();
                    closeAndFocusTrigger();
                }
            }}>
            {search ? <>
                <div className="shrink-0 pb-1">
                    <Input ref={searchRef} placeholder={search.placeholder} aria-label={search.placeholder}
                        aria-controls={`${id}-results`} autoComplete="off" spellCheck={false} value={query}
                        onChange={event => {
                            setQuery(event.target.value);
                            if (searchListRef.current) searchListRef.current.scrollTop = 0;
                        }}
                        onKeyDown={event => {
                            if (event.key === "ArrowDown" || event.key === "ArrowUp") {
                                event.preventDefault();
                                const selectedOption = !searchQuery && searchListRef.current?.querySelector<HTMLButtonElement>('[aria-selected="true"]:not(:disabled)');
                                if (selectedOption) selectedOption.focus();
                                else focusOption(event.key === "ArrowUp" ? -1 : 0);
                            } else if (event.key === "Enter") {
                                event.preventDefault();
                                const match = searchQuery && visibleOptions.find(option => !option.disabled);
                                if (match) choose(match.value);
                            }
                        }} />
                </div>
                <div ref={searchListRef} id={`${id}-results`} role="listbox" aria-label={props["aria-label"] || label}
                    className="relative min-h-0 overflow-y-auto overscroll-contain">
                    {optionButtons}
                </div>
                {visibleOptions.length === 0 && <p role="status" className="px-2.5 py-2 text-sm panel-type-sm text-[#626973]">Nenhuma opção encontrada</p>}
            </> : optionButtons}
        </div>, document.body)}
    </div>;
});

export default Dropdown;
