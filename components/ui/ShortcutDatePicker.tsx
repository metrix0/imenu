"use client";
import { useSyncExternalStore } from "react";
import DateRangePicker from "./DateRangePicker";
import { DATE_FILTER_PRESETS, type DateRange, type DateFilterPreset } from "@/lib/utils/dateRange";
const mobileQuery = "(max-width: 639px)", narrowQuery = "(max-width: 359px)";
const subscribe = (notify: () => void) => {
 const media = [window.matchMedia(mobileQuery), window.matchMedia(narrowQuery)];
 media.forEach(query => query.addEventListener("change", notify));
 return () => media.forEach(query => query.removeEventListener("change", notify));
};
const viewport = () => window.matchMedia(narrowQuery).matches ? "narrow" : window.matchMedia(mobileQuery).matches ? "mobile" : "desktop";
const serverSnapshot = () => "desktop";
export default function ShortcutDatePicker({value,onChange,presets=DATE_FILTER_PRESETS,singleDate=false,compactOnMobile=false}:{value:DateRange;onChange:(range:DateRange)=>void;presets?:DateFilterPreset[];singleDate?:boolean;compactOnMobile?:boolean}) {
 const screen = useSyncExternalStore(subscribe,viewport,serverSnapshot);
 const compact = compactOnMobile && screen !== "desktop";
 const visiblePresets = compact ? presets.filter(p => p.label === "7 dias" || (screen !== "narrow" && p.label === "30 dias")) : presets;
 const selected=visiblePresets.find(p=>{const r=p.getRange();return r.startDate===value.startDate&&r.endDate===value.endDate;});
 return <div className={`inline-flex max-w-full flex-wrap items-center gap-1 rounded-lg panel-radius-card border panel-control-border border-[#e2e5e9] bg-white px-1 ${compactOnMobile ? "py-[5px] md:py-[3px]" : "py-1"}`}>
 {visiblePresets.map(p=><button key={p.label} type="button" onClick={()=>onChange(p.getRange())} aria-pressed={selected===p} className={`cursor-pointer rounded-md panel-control-radius ${compact?"px-1.5":"px-3"} py-2 text-xs panel-type-xs whitespace-nowrap ${selected===p?"bg-[#f1f3f5] font-semibold panel-weight-medium text-gray-900 panel-text-primary":"font-medium text-gray-500 panel-text-secondary hover:bg-gray-50"}`}>{p.label}</button>)}
 <DateRangePicker label={singleDate?"Data":"Período"} value={value} onChange={onChange} presets={compact?presets:[]} singleDate={singleDate} iconOnly active={!selected}/>
 </div>;
}
