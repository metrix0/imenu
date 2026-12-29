"use client";

import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import { icons } from "@/lib/utils/fontawesome";

type QuantityStepperProps = {
    quantity: number;
    onDecrease: () => void;
    onIncrease: () => void;
    decreaseDisabled?: boolean;
    increaseDisabled?: boolean;
    decreaseLabel?: string;
    increaseLabel?: string;
    collapseAtZero?: boolean;
    removeOnDecrease?: boolean;
    compact?: boolean;
    className?: string;
};

const stepButtonClass = "flex size-11 shrink-0 cursor-pointer items-center justify-center rounded-xl text-[var(--im-menu-link,#f14400)] disabled:cursor-default disabled:text-[var(--im-menu-subtle,#9ca3af)]";

export default function QuantityStepper({
    quantity,
    onDecrease,
    onIncrease,
    decreaseDisabled,
    increaseDisabled,
    decreaseLabel = "Diminuir quantidade",
    increaseLabel = "Aumentar quantidade",
    collapseAtZero,
    removeOnDecrease,
    compact = false,
    className = "",
}: QuantityStepperProps) {
    const collapsed = collapseAtZero && quantity === 0;

    // Keep the plus target and the label column fixed while the outline opens to the left.
    const frame = collapseAtZero
        ? "relative h-11 w-28 text-sm 2xl:text-lg"
        : `border border-[var(--im-menu-border,#e5e7eb)] ${compact
            ? "h-9 min-w-24 rounded-[10px] text-sm"
            : "min-w-28 rounded-xl text-[15px] 2xl:text-lg"}`;
    const buttonClass = compact
        ? `${stepButtonClass} text-[13px] first:-ml-[5px] last:-mr-[5px]`
        : stepButtonClass;
    const reveal = collapseAtZero
        ? `motion-safe:transition-[opacity,translate] motion-safe:duration-100 motion-safe:ease-out ${collapsed ? "pointer-events-none translate-x-2 opacity-0" : "motion-safe:delay-100 opacity-100"}`
        : "";

    return (
        <div className={`flex shrink-0 items-center justify-between ${frame} ${className}`}>
            {collapseAtZero && (
                <span
                    aria-hidden="true"
                    className={`pointer-events-none absolute inset-y-0 right-0 border motion-safe:transition-[width,border-radius,border-color,background-color] motion-safe:duration-200 motion-safe:ease-out ${collapsed
                        ? "w-11 rounded-[22px] motion-safe:delay-75 border-[var(--im-menu-border,#d1d5db)] bg-[var(--im-menu-soft,#f3f4f6)]"
                        : "w-full rounded-xl border-[var(--im-menu-border,#e5e7eb)]"}`}
                />
            )}
            <button
                type="button"
                className={`${buttonClass} ${reveal}`}
                aria-label={decreaseLabel}
                aria-hidden={collapsed}
                disabled={collapsed || decreaseDisabled}
                onClick={onDecrease}
            >
                <FontAwesomeIcon icon={removeOnDecrease ? icons.faTrash : icons.faMinus} />
            </button>
            <span aria-hidden={collapsed} className={`text-center tabular-nums ${compact ? "min-w-4" : "min-w-5"} ${reveal}`}>
                {collapsed ? 1 : quantity}
            </span>
            <button
                type="button"
                className={`${buttonClass} ${collapseAtZero ? "relative motion-safe:transition-colors motion-safe:duration-200" : ""} ${collapsed ? "!rounded-full !text-[var(--im-menu-muted,#6b7280)] disabled:opacity-40" : ""}`}
                aria-label={increaseLabel}
                disabled={increaseDisabled}
                onClick={onIncrease}
            >
                <FontAwesomeIcon icon={icons.faPlus} />
            </button>
        </div>
    );
}
