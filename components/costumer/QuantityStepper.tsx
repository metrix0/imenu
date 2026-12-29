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
    className = "",
}: QuantityStepperProps) {
    const collapsed = collapseAtZero && quantity === 0;

    return (
        <div className={`flex shrink-0 items-center text-[15px] 2xl:text-lg ${collapsed ? "" : "min-w-28 justify-between rounded-xl border border-[var(--im-menu-border,#e5e7eb)]"} ${className}`}>
            {!collapsed && (
                <>
                    <button type="button" className={stepButtonClass} aria-label={decreaseLabel} disabled={decreaseDisabled} onClick={onDecrease}>
                        <FontAwesomeIcon icon={removeOnDecrease ? icons.faTrash : icons.faMinus} />
                    </button>
                    <span className="min-w-5 text-center tabular-nums">{quantity}</span>
                </>
            )}
            <button
                type="button"
                className={collapsed
                    ? "flex size-11 shrink-0 cursor-pointer items-center justify-center rounded-full border border-[var(--im-menu-border,#d1d5db)] bg-[var(--im-menu-soft,#f3f4f6)] text-xs text-[var(--im-menu-muted,#6b7280)] disabled:cursor-default disabled:opacity-40 2xl:text-lg"
                    : stepButtonClass}
                aria-label={increaseLabel}
                disabled={increaseDisabled}
                onClick={onIncrease}
            >
                <FontAwesomeIcon icon={icons.faPlus} />
            </button>
        </div>
    );
}
