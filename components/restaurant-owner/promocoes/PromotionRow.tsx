"use client";

import { getMenuItemImageUrl } from "@/lib/menu/itemImages";
import { useEffect, useState } from "react";
import { BadgeX } from "lucide-react";
import { Item, Promotion } from "@/lib/types/types";
import Dropdown from "@/components/ui/Dropdown";
import Input from "@/components/ui/Input";
import Button from "@/components/ui/Button";
import DateRangePicker from "@/components/ui/DateRangePicker";
import { supabase } from "@/lib/database/supabaseClient";
import { PanelIcon } from "@/components/ui/PanelIcon";

export default function PromotionRow({ item, checked, onToggle, onChange }: {
    item: Item; checked: boolean; onToggle: () => void; onChange: (promo: Promotion) => void;
}) {
    const [type, setType] = useState<"percent" | "fixed">(item.promotion?.type ?? "percent");
    const [value, setValue] = useState(item.promotion ? (item.promotion.type === "fixed" ? item.promotion.value / 100 : item.promotion.value) : 0);
    const [startsAt, setStartsAt] = useState<string | null>(item.promotion?.starts_at ?? null);
    const [endsAt, setEndsAt] = useState<string | null>(item.promotion?.ends_at ?? null);

    useEffect(() => {
        const promo = item.promotion;
        setType(promo?.type ?? "percent");
        setValue(promo ? (promo.type === "fixed" ? promo.value / 100 : promo.value) : 0);
        setStartsAt(promo?.starts_at ?? null);
        setEndsAt(promo?.ends_at ?? null);
    }, [item.promotion]);

    const safeValue = Math.min(Math.max(value, 0), type === "percent" ? 100 : item.price_cents / 100);
    const finalPrice = item.price_cents - (type === "percent" ? Math.round(item.price_cents * safeValue / 100) : Math.round(safeValue * 100));
    const hasPromo = value > 0;
    const formatBRL = (cents: number) => (cents / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
    const imageUrl = getMenuItemImageUrl(supabase, item.image_path) || "/placeholders/item.png";
    const now = new Date();
    const status = !hasPromo ? "Sem desconto" : startsAt && new Date(startsAt) > now ? "Programada" : endsAt && new Date(endsAt) < now ? "Encerrada" : "Ativa";

    const commit = (nextType = type, nextStart = startsAt, nextEnd = endsAt) => {
        if (value <= 0) return;
        const nextValue = Math.min(Math.max(value, 0), nextType === "percent" ? 100 : item.price_cents / 100);
        onChange({
            item_id: item.id, type: nextType,
            value: nextType === "percent" ? Math.round(nextValue) : Math.round(nextValue * 100),
            starts_at: nextStart ?? new Date().toISOString(),
            ends_at: nextEnd ?? "3000-01-01T00:00:00.000Z",
        } as Promotion);
    };

    return (
        <div className={`panel-promotion-row grid gap-4 border-b border-gray-200 panel-border-standard px-5 py-4 last:border-b-0 lg:grid-cols-[minmax(220px,0.75fr)_minmax(0,1.75fr)] lg:items-center ${checked ? "bg-brand/5" : "hover:bg-gray-50"}`}>
            <div className="flex min-w-0 items-center gap-3">
                <input type="checkbox" checked={checked} onChange={onToggle} aria-label={`Selecionar ${item.name}`} className="h-5 w-5 shrink-0 cursor-pointer rounded border panel-control-border border-gray-200/70 accent-brand opacity-[0.35] checked:opacity-100" />
                <img src={imageUrl} alt="" width={48} height={48} className="h-12 w-12 shrink-0 rounded-lg panel-radius-card border panel-control-border border-gray-200 panel-border-standard object-cover" />
                <div className="min-w-0">
                    <p className="break-words font-medium text-gray-900 panel-text-primary">{item.name}</p>
                    <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-sm panel-type-sm tabular-nums">
                        <span className={hasPromo ? "text-gray-400 line-through" : "text-gray-500 panel-text-secondary"}>{formatBRL(item.price_cents)}</span>
                        {hasPromo && <span className="font-medium text-green-800">{formatBRL(finalPrice)}</span>}
                        <span className={`rounded-full px-2 py-0.5 text-xs panel-type-xs ${status === "Ativa" ? "bg-green-50 text-green-800" : status === "Programada" ? "bg-amber-50 text-amber-800" : "bg-gray-100 panel-bg-soft text-gray-500 panel-text-secondary"}`}>{status}</span>
                    </div>
                </div>
            </div>
            <div className="grid min-w-0 grid-cols-2 items-end gap-3 sm:grid-cols-[minmax(120px,1fr)_100px_minmax(0,2fr)] xl:grid-cols-[minmax(120px,1fr)_100px_minmax(0,2fr)_auto]">
                <Dropdown label="Desconto" aria-label={`Tipo de desconto de ${item.name}`} value={type}
                    options={[{ label: "Percentual", value: "percent" }, { label: "Valor fixo", value: "fixed" }]}
                    onChange={event => { const next = event.target.value as "fixed" | "percent"; setType(next); commit(next); }} />
                <Input label={type === "percent" ? "Valor (%)" : "Valor (R$)"} aria-label={`Desconto de ${item.name}`}
                    type="number" inputMode="decimal" min={0} max={type === "percent" ? 100 : item.price_cents / 100} step={type === "percent" ? 1 : 0.01}
                    value={value} onChange={event => setValue(Number(event.target.value || 0))} onBlur={() => commit()} />
                <div className="col-span-2 sm:col-span-1">
                    <DateRangePicker label="Validade" presets={[]} allowFuture allowOpenEnd allowClear emptyLabel="Sem data final"
                        value={{ startDate: startsAt?.slice(0, 10) ?? "", endDate: endsAt?.startsWith("3000-") ? "" : endsAt?.slice(0, 10) ?? "" }}
                        onChange={range => { const start = range.startDate || null; const end = range.endDate || null; setStartsAt(start); setEndsAt(end); commit(type, start, end); }} />
                </div>
                <Button variant="secondary" size="field" disabled={!item.promotion} aria-label={`Remover promoção de ${item.name}`} title="Remove apenas a promoção; o produto continua no cardápio"
                    className="col-span-2 justify-self-end gap-2 whitespace-nowrap text-gray-600 panel-text-secondary sm:col-span-3 xl:col-span-1 xl:justify-self-auto"
                    onClick={() => onChange({ active: false } as Promotion)} leftIcon={<PanelIcon icon={BadgeX} />}>Remover promoção</Button>
            </div>
        </div>
    );
}
