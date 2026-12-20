"use client";

import { useEffect, useState } from "react";
import { useAnchoredPopover } from "./useAnchoredPopover";
import { createPortal } from "react-dom";
import { CalendarDays, ChevronDown, ChevronLeft, ChevronRight } from "lucide-react";
import Button from "./Button";
import { DATE_FILTER_PRESETS, formatDate, formatRangeDate, parseDate, type DateRange, type DateFilterPreset } from "@/lib/utils/dateRange";
import { PanelIcon } from "@/components/ui/PanelIcon";

export default function DateRangePicker({ value, onChange, presets = DATE_FILTER_PRESETS, allowClear = false, allowFuture = false, allowOpenEnd = false, label = "Período", showLabel = true, emptyLabel = "Todo o período", singleDate = false, iconOnly = false, active = false, formatLabel, minDate }: {
    value: DateRange; onChange: (range: DateRange) => void; presets?: DateFilterPreset[]; allowClear?: boolean;
    allowFuture?: boolean; allowOpenEnd?: boolean; label?: string; showLabel?: boolean; emptyLabel?: string;
    singleDate?: boolean; iconOnly?: boolean; active?: boolean; formatLabel?: (range: DateRange) => string; minDate?: string;
}) {
    const [open, setOpen] = useState(false);
    const { mounted, trigger, popup, style, className, onTransitionEnd } = useAnchoredPopover(open, setOpen);
    const [draft, setDraft] = useState(value);
    const [selectingEnd, setSelectingEnd] = useState(false);
    const [hoverDate, setHoverDate] = useState("");
    const today = formatDate(new Date());
    const preferredDate = (allowFuture ? value.startDate || value.endDate : value.endDate) || today;
    const initialMonth = () => parseDate(minDate && preferredDate < minDate ? minDate : preferredDate);
    const [month, setMonth] = useState(initialMonth);
    const beforeMinimum = (date: string) => Boolean(minDate && date && date < minDate);
    const rangeBeforeMinimum = (range: DateRange) => beforeMinimum(range.startDate) || beforeMinimum(range.endDate);
    useEffect(() => {
        if (!mounted || !open || !allowFuture) return;
        const frame = requestAnimationFrame(() => popup.current?.querySelector<HTMLButtonElement>('.calendar-grid button[aria-pressed="true"]:not(:disabled), .calendar-grid button:not(:disabled)')?.focus());
        return () => cancelAnimationFrame(frame);
    }, [mounted, open, allowFuture, popup]);
    const toggle = () => { if (!open) { setDraft(value); setSelectingEnd(false); setHoverDate(""); setMonth(initialMonth()); } setOpen(!open); };
    const apply = (range: DateRange) => { if (rangeBeforeMinimum(range)) return; onChange(range); setOpen(false); trigger.current?.focus(); };
    const chooseDay = (date: string) => {
        if (beforeMinimum(date)) return;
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
                <span className="min-w-0 flex-1 truncate">{value.startDate && value.endDate ? selectedPreset || (formatLabel?.(value) ?? `${formatRangeDate(value.startDate)} — ${formatRangeDate(value.endDate)}`) : allowOpenEnd && value.startDate ? `A partir de ${formatRangeDate(value.startDate)}` : emptyLabel}</span>
                <PanelIcon icon={ChevronDown} iconSize={16} className={`shrink-0 text-gray-500 panel-text-secondary transition-transform duration-150 ${open ? "rotate-180" : ""}`} />
            </>}
        </button>
        {mounted && createPortal(<div ref={popup} style={style} className={className} role="dialog" aria-label="Escolher período" aria-hidden={!open} inert={!open}
            onTransitionEnd={onTransitionEnd}
            onKeyDown={event => { if (event.key === "Escape") { event.stopPropagation(); setOpen(false); trigger.current?.focus(); } }}>
            {popupPresets.length > 0 && <div className="grid grid-cols-2 gap-2 border-b border-gray-200 panel-border-standard p-4 md:p-3">
                {popupPresets.map(preset => <button key={preset.label} type="button" className="rounded-md panel-control-radius border panel-control-border border-gray-200 panel-border-standard px-3 py-2 md:py-1.5 text-left text-sm panel-type-sm hover:bg-gray-50" disabled={rangeBeforeMinimum(preset.getRange())} onClick={() => apply(preset.getRange())}>{preset.label}</button>)}
            </div>}
            <div className="p-4 md:p-3">
                <div className="mb-3 md:mb-2 flex items-center justify-between">
                    <button type="button" aria-label="Mês anterior" className="calendar-nav md:h-7! md:w-7!" disabled={beforeMinimum(formatDate(new Date(month.getFullYear(), month.getMonth(), 0)))} onClick={() => setMonth(new Date(month.getFullYear(), month.getMonth() - 1, 1))}><PanelIcon icon={ChevronLeft} iconSize={16} /></button>
                    <span className="font-medium capitalize">{month.toLocaleDateString("pt-BR", { month: "long", year: "numeric" })}</span>
                    <button type="button" aria-label="Próximo mês" className="calendar-nav md:h-7! md:w-7!" disabled={!allowFuture && month.getFullYear() === new Date().getFullYear() && month.getMonth() === new Date().getMonth()} onClick={() => setMonth(new Date(month.getFullYear(), month.getMonth() + 1, 1))}><PanelIcon icon={ChevronRight} iconSize={16} /></button>
                </div>
                <div className="grid grid-cols-7 text-center text-xs panel-type-xs text-gray-500 panel-text-secondary">{["D", "S", "T", "Q", "Q", "S", "S"].map((day, index) => <span key={index} className="py-2 md:py-1">{day}</span>)}</div>
                <div className="calendar-grid grid grid-cols-7" onMouseLeave={() => setHoverDate("")}>
                    {cells.map(date => {
                        const day = formatDate(date);
                        const beforeMin = beforeMinimum(day);
                        const disabled = beforeMin || (!allowFuture && day > today);
                        const selected = !beforeMin && (day === draft.startDate || day === previewEnd);
                        const between = !beforeMin && Boolean(rangeStart && day > rangeStart && day < rangeEnd);
                        return <button key={day} type="button" aria-label={date.toLocaleDateString("pt-BR", { day: "numeric", month: "long", year: "numeric" })} aria-pressed={selected}
                            className="md:h-8!" data-date={day} data-outside={date.getMonth() !== month.getMonth()} data-before-min={beforeMin || undefined} data-range={between} disabled={disabled}
                            onMouseEnter={() => !disabled && selectingEnd && setHoverDate(day)} onClick={() => chooseDay(day)}
                            onKeyDown={event => { const offset = ({ ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 } as Record<string, number>)[event.key]; if (offset) { event.preventDefault(); const next = new Date(date); next.setDate(next.getDate() + offset); popup.current?.querySelector<HTMLButtonElement>(`[data-date="${formatDate(next)}"]`)?.focus(); } }}>
                            {date.getDate()}
                        </button>;
                    })}
                </div>
                {allowOpenEnd && <button type="button" className="calendar-preset mt-3 w-full rounded-lg panel-radius-card border panel-control-border border-gray-200 panel-border-standard px-3 py-2 text-left" disabled={!draft.startDate} aria-pressed={Boolean(draft.startDate && !draft.endDate)} onClick={() => { setDraft({ ...draft, endDate: "" }); setSelectingEnd(false); setHoverDate(""); }}>Sem data final</button>}
                <div className="mt-4 md:mt-3 flex justify-end gap-2"><Button variant="secondary" onClick={() => { setOpen(false); trigger.current?.focus(); }}>Cancelar</Button><Button disabled={!draft.startDate || (!allowOpenEnd && !draft.endDate) || Boolean(draft.endDate && draft.endDate < draft.startDate) || rangeBeforeMinimum(draft) || (!allowFuture && (draft.endDate > today || draft.startDate > today))} onClick={() => apply(draft)}>Aplicar</Button></div>
            </div>
        </div>, document.body)}
    </div>;
}
