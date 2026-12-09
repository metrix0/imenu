"use client";

import { useEffect, useRef, useState, type CSSProperties } from "react";
import { createPortal } from "react-dom";
import { CalendarDays, ChevronDown, ChevronLeft, ChevronRight } from "lucide-react";
import Button from "./Button";
import { DATE_FILTER_PRESETS, formatDate, formatRangeDate, parseDate, type DateRange, type DateFilterPreset } from "@/lib/utils/dateRange";
import { PanelIcon } from "@/components/ui/PanelIcon";

export default function DateRangePicker({ value, onChange, presets = DATE_FILTER_PRESETS, allowClear = false, allowFuture = false, allowOpenEnd = false, label = "Período", showLabel = true, emptyLabel = "Todo o período", singleDate = false, iconOnly = false, active = false }: {
    value: DateRange; onChange: (range: DateRange) => void; presets?: DateFilterPreset[]; allowClear?: boolean;
    allowFuture?: boolean; allowOpenEnd?: boolean; label?: string; showLabel?: boolean; emptyLabel?: string;
    singleDate?: boolean; iconOnly?: boolean; active?: boolean;
}) {
    const [open, setOpen] = useState(false);
    const [mounted, setMounted] = useState(false);
    const [popupActive, setPopupActive] = useState(false);
    const [draft, setDraft] = useState(value);
    const [selectingEnd, setSelectingEnd] = useState(false);
    const [hoverDate, setHoverDate] = useState("");
    const [month, setMonth] = useState(() => parseDate((allowFuture ? value.startDate || value.endDate : value.endDate) || formatDate(new Date())));
    const [position, setPosition] = useState<CSSProperties>({});
    const trigger = useRef<HTMLButtonElement>(null);
    const popup = useRef<HTMLDivElement>(null);
    const today = formatDate(new Date());
    useEffect(() => {
        if (open) {
            setMounted(true);
            let secondFrame = 0;
            const frame = requestAnimationFrame(() => { secondFrame = requestAnimationFrame(() => setPopupActive(true)); });
            return () => { cancelAnimationFrame(frame); cancelAnimationFrame(secondFrame); };
        }
        setPopupActive(false);
        const timer = window.setTimeout(() => setMounted(false), 280);
        return () => window.clearTimeout(timer);
    }, [open]);
    useEffect(() => {
        if (!mounted || !open) return;
        const locate = () => {
            const rect = trigger.current?.getBoundingClientRect();
            const panel = popup.current;
            if (!rect || !panel) return;
            const margin = 12;
            const gap = 8;
            const width = Math.min(window.innerWidth >= 768 ? 320 : 360, window.innerWidth - margin * 2);
            // Measure the full calendar at its final width, even when already scroll-constrained.
            panel.style.width = `${width}px`;
            const naturalHeight = panel.scrollHeight + panel.offsetHeight - panel.clientHeight;
            const height = Math.min(naturalHeight, window.innerHeight - margin * 2);
            const below = Math.max(0, window.innerHeight - rect.bottom - gap - margin);
            const above = Math.max(0, rect.top - gap - margin);
            const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(value, max));
            let left = clamp(rect.left, margin, window.innerWidth - width - margin);
            let top: number;
            let maxHeight = height;

            if (below >= naturalHeight) {
                top = rect.bottom + gap;
            } else if (above >= naturalHeight) {
                top = rect.top - gap - height;
            } else if (rect.left - gap - margin >= width || window.innerWidth - rect.right - gap - margin >= width) {
                left = rect.left - gap - margin >= width ? rect.left - gap - width : rect.right + gap;
                top = clamp(rect.top, margin, window.innerHeight - height - margin);
            } else {
                // Narrow screens: preserve the trigger and scroll on the roomier vertical side.
                maxHeight = Math.min(height, Math.max(above, below));
                top = above > below ? rect.top - gap - maxHeight : rect.bottom + gap;
            }
            setPosition({ position: "fixed", width, left, top, maxHeight });
        };
        const outside = (event: PointerEvent) => { if (!trigger.current?.contains(event.target as Node) && !popup.current?.contains(event.target as Node)) setOpen(false); };
        locate(); window.addEventListener("resize", locate); window.addEventListener("scroll", locate, true); document.addEventListener("pointerdown", outside);
        const frame = requestAnimationFrame(() => { if (open && allowFuture) popup.current?.querySelector<HTMLButtonElement>('.calendar-grid button[aria-pressed="true"]:not(:disabled), .calendar-grid button:not(:disabled)')?.focus(); });
        return () => { cancelAnimationFrame(frame); window.removeEventListener("resize", locate); window.removeEventListener("scroll", locate, true); document.removeEventListener("pointerdown", outside); };
    }, [mounted, open, allowFuture]);
    const toggle = () => { if (!open) { setDraft(value); setSelectingEnd(false); setHoverDate(""); setMonth(parseDate((allowFuture ? value.startDate || value.endDate : value.endDate) || today)); } setOpen(!open); };
    const apply = (range: DateRange) => { onChange(range); setOpen(false); trigger.current?.focus(); };
    const chooseDay = (date: string) => {
        if (singleDate) { setDraft({ startDate: date, endDate: date }); setSelectingEnd(false); setHoverDate(""); return; }
        if (!selectingEnd) { setDraft({ startDate: date, endDate: date }); setSelectingEnd(true); }
        else { setDraft({ startDate: date < draft.startDate ? date : draft.startDate, endDate: date < draft.startDate ? draft.startDate : date }); setSelectingEnd(false); setHoverDate(""); }
    };
    const first = new Date(month.getFullYear(), month.getMonth(), 1);
    const cells = Array.from({ length: 42 }, (_, index) => new Date(month.getFullYear(), month.getMonth(), index - first.getDay() + 1));
    const previewEnd = selectingEnd && hoverDate ? hoverDate : draft.endDate;
    const rangeStart = draft.startDate < previewEnd ? draft.startDate : previewEnd;
    const rangeEnd = draft.startDate > previewEnd ? draft.startDate : previewEnd;
    const popupPresets = allowClear ? [...presets, { label: emptyLabel, getRange: () => ({ startDate: "", endDate: "" }) }] : presets;
    const selectedPreset = value.startDate && value.endDate
        ? presets.find(preset => {
            const range = preset.getRange();
            return range.startDate === value.startDate && range.endDate === value.endDate;
        })?.label
        : null;
    return <div data-ui="field" className={iconOnly ? "flex shrink-0" : "flex min-w-0 flex-col gap-1.5"}>
        <span data-ui="field-label" className={iconOnly || !showLabel ? "sr-only" : "block text-xs panel-type-xs font-medium leading-[18px] text-[#1d1d1d]"}>{label}</span>
        <button ref={trigger} type="button" data-ui="dropdown-trigger" aria-label={`Selecionar ${label.toLowerCase()}`} aria-haspopup="dialog" aria-expanded={open}
            aria-pressed={iconOnly ? active : undefined}
            className={iconOnly
                ? `flex h-8 w-8 cursor-pointer items-center justify-center rounded-md panel-control-radius text-gray-500 panel-text-secondary transition-colors hover:bg-gray-50 ${active ? "bg-[#f1f3f5] text-gray-900 panel-text-primary" : ""}`
                : "flex h-11 w-full cursor-pointer items-center gap-3 rounded-[8px] border panel-control-border border-[#e2e5e9] bg-white px-3 text-left text-sm panel-type-sm font-normal text-[#1d1d1d] outline-none transition-[border-color,background-color] duration-150 focus-visible:!outline-none"} onClick={toggle}>
            <PanelIcon icon={CalendarDays} iconSize={16} className={iconOnly ? "shrink-0" : "shrink-0 text-gray-500 panel-text-secondary"} />
            {!iconOnly && <>
                <span className="min-w-0 flex-1 truncate">{value.startDate && value.endDate ? selectedPreset || `${formatRangeDate(value.startDate)} — ${formatRangeDate(value.endDate)}` : allowOpenEnd && value.startDate ? `A partir de ${formatRangeDate(value.startDate)}` : emptyLabel}</span>
                <PanelIcon icon={ChevronDown} iconSize={16} className={`shrink-0 text-gray-500 panel-text-secondary transition-transform duration-150 ${open ? "rotate-180" : ""}`} />
            </>}
        </button>
        {mounted && createPortal(<div ref={popup} style={{ ...position, animation: "none", scrollbarWidth: "none", transformOrigin: "top", transition: open ? "opacity 180ms cubic-bezier(0.4, 0, 0.2, 1), scale 180ms cubic-bezier(0.4, 0, 0.2, 1)" : "opacity 180ms ease-out, scale 180ms ease-out" }} className={`panel-essencial panel-date-picker [&::-webkit-scrollbar]:hidden ${open && popupActive ? "scale-100 opacity-100" : "pointer-events-none scale-[0.985] opacity-0"}`} role="dialog" aria-label="Escolher período" aria-hidden={!open} inert={!open}
            onTransitionEnd={event => { if (!open && event.target === event.currentTarget && event.propertyName === "opacity") setMounted(false); }}
            onKeyDown={event => { if (event.key === "Escape") { event.stopPropagation(); setOpen(false); trigger.current?.focus(); } }}>
            {popupPresets.length > 0 && <div className="grid grid-cols-2 gap-2 border-b border-gray-200 panel-border-standard p-4 md:p-3">
                {popupPresets.map(preset => <button key={preset.label} type="button" className="rounded-md panel-control-radius border panel-control-border border-gray-200 panel-border-standard px-3 py-2 md:py-1.5 text-left text-sm panel-type-sm hover:bg-gray-50" onClick={() => apply(preset.getRange())}>{preset.label}</button>)}
            </div>}
            <div className="p-4 md:p-3">
                <div className="mb-3 md:mb-2 flex items-center justify-between">
                    <button type="button" aria-label="Mês anterior" className="calendar-nav md:h-7! md:w-7!" onClick={() => setMonth(new Date(month.getFullYear(), month.getMonth() - 1, 1))}><PanelIcon icon={ChevronLeft} iconSize={16} /></button>
                    <span className="font-medium capitalize">{month.toLocaleDateString("pt-BR", { month: "long", year: "numeric" })}</span>
                    <button type="button" aria-label="Próximo mês" className="calendar-nav md:h-7! md:w-7!" disabled={!allowFuture && month.getFullYear() === new Date().getFullYear() && month.getMonth() === new Date().getMonth()} onClick={() => setMonth(new Date(month.getFullYear(), month.getMonth() + 1, 1))}><PanelIcon icon={ChevronRight} iconSize={16} /></button>
                </div>
                <div className="grid grid-cols-7 text-center text-xs panel-type-xs text-gray-500 panel-text-secondary">{["D", "S", "T", "Q", "Q", "S", "S"].map((day, index) => <span key={index} className="py-2 md:py-1">{day}</span>)}</div>
                <div className="calendar-grid grid grid-cols-7" onMouseLeave={() => setHoverDate("")}>
                    {cells.map(date => { const day = formatDate(date); const selected = day === draft.startDate || day === previewEnd; const between = Boolean(rangeStart && day > rangeStart && day < rangeEnd);
                        return <button key={day} type="button" aria-label={date.toLocaleDateString("pt-BR", { day: "numeric", month: "long", year: "numeric" })} aria-pressed={selected}
                            className="md:h-8!" data-date={day} data-outside={date.getMonth() !== month.getMonth()} data-range={between} disabled={!allowFuture && day > today}
                            onMouseEnter={() => selectingEnd && setHoverDate(day)} onClick={() => chooseDay(day)}
                            onKeyDown={event => { const offset = ({ ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 } as Record<string, number>)[event.key]; if (offset) { event.preventDefault(); const next = new Date(date); next.setDate(next.getDate() + offset); popup.current?.querySelector<HTMLButtonElement>(`[data-date="${formatDate(next)}"]`)?.focus(); } }}>
                            {date.getDate()}
                        </button>;
                    })}
                </div>
                {allowOpenEnd && <button type="button" className="calendar-preset mt-3 w-full rounded-lg panel-radius-card border panel-control-border border-gray-200 panel-border-standard px-3 py-2 text-left" disabled={!draft.startDate} aria-pressed={Boolean(draft.startDate && !draft.endDate)} onClick={() => { setDraft({ ...draft, endDate: "" }); setSelectingEnd(false); setHoverDate(""); }}>Sem data final</button>}
                <div className="mt-4 md:mt-3 flex justify-end gap-2"><Button variant="secondary" onClick={() => { setOpen(false); trigger.current?.focus(); }}>Cancelar</Button><Button disabled={!draft.startDate || (!allowOpenEnd && !draft.endDate) || Boolean(draft.endDate && draft.endDate < draft.startDate) || (!allowFuture && (draft.endDate > today || draft.startDate > today))} onClick={() => apply(draft)}>Aplicar</Button></div>
            </div>
        </div>, document.body)}
    </div>;
}
