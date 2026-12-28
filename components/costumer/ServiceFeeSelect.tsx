import { useId } from "react";
import { serviceFeeCents } from "@/lib/menu/serviceFee";
import { formatPrice } from "@/lib/utils/formatPrice";

export default function ServiceFeeSelect({ options, value, onChange, baseCents, required }: {
    options: number[];
    value: number;
    onChange: (percentage: number) => void;
    baseCents: number;
    required: boolean;
}) {
    const groupId = useId();
    if (!options.length) return null;
    const label = required ? "Taxa de serviço (obrigatória)" : "Taxa de serviço";
    const percentages = required ? options : [0, ...options];
    const maxAmount = serviceFeeCents(baseCents, Math.max(...options));
    const amount = serviceFeeCents(baseCents, value);

    return <div className="@container">
        <div role="radiogroup" aria-labelledby={groupId} aria-required={required || undefined}
            className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-x-3 text-[15px] @min-[420px]:grid-cols-[auto_minmax(0,1fr)_auto] 2xl:text-lg">
            <span id={groupId} className="col-start-1 row-start-1 flex min-h-9 items-center">{label}</span>
            <div className="col-span-2 row-start-2 flex min-w-0 flex-wrap gap-1.5 @min-[420px]:col-span-1 @min-[420px]:col-start-2 @min-[420px]:row-start-1">
                {percentages.map(percentage => <label key={percentage} className="relative cursor-pointer">
                    <input type="radio" name={groupId} value={percentage} checked={value === percentage}
                        onChange={() => onChange(percentage)} className="peer sr-only" />
                    <span className="inline-flex min-h-9 min-w-9 select-none items-center justify-center rounded-lg bg-[var(--im-menu-soft,#f3f4f6)] px-2.5 text-sm font-medium text-[var(--im-menu-text,#1d1d1d)] peer-checked:bg-[color-mix(in_srgb,var(--im-menu-action,#f14400)_24%,var(--im-menu-surface,#fff))] peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-[var(--im-menu-link,#c43700)]">
                        {percentage === 0 ? "Nenhum" : `${percentage.toLocaleString("pt-BR")}%`}
                    </span>
                </label>)}
            </div>
            <span className="col-start-2 row-start-1 grid min-h-9 items-center justify-items-end whitespace-nowrap tabular-nums @min-[420px]:col-start-3">
                <span aria-hidden="true" className="invisible col-start-1 row-start-1">{formatPrice(maxAmount)}</span>
                <span aria-live="polite" className="col-start-1 row-start-1">{required && value === 0 ? "—" : formatPrice(amount)}</span>
            </span>
        </div>
    </div>;
}
