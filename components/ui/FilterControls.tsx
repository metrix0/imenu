"use client";

import { useEffect, useRef, type ReactNode } from "react";
import { Filter, X } from "lucide-react";
import Badge from "@/components/ui/Badge";
import TextButton from "@/components/ui/TextButton";
import Button from "@/components/ui/Button";
import { CollapsibleContent, useCollapsible } from "@/components/ui/CollapsibleSection";
import { PanelIcon } from "@/components/ui/PanelIcon";
import styles from "./FilterControls.module.css";

type FilterDisclosure = ReturnType<typeof useCollapsible>;

const selectionRings = {
    warning: "after:outline-yellow-500",
    info: "after:outline-blue-400",
    purple: "after:outline-purple-400",
    danger: "after:outline-red-400",
};

export function StatusFilter({ label, name, variant, selected, mobile, disabled, onClick, children }: {
    label: string;
    name: string;
    variant: keyof typeof selectionRings;
    selected: boolean;
    mobile: boolean;
    disabled?: boolean;
    onClick: () => void;
    children: ReactNode;
}) {
    return (
        <TextButton unstyled aria-label={label} aria-pressed={selected} disabled={disabled} onClick={onClick}
            className={`group inline-flex shrink-0 cursor-pointer items-center justify-center rounded-full focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand disabled:cursor-not-allowed disabled:opacity-45 ${mobile ? "min-h-10" : "min-h-[26px]"}`}>
            <Badge variant={variant} className={`relative h-[26px] ${mobile ? "!px-2 max-[350px]:[&&]:text-[11px]!" : "!px-2.5"} [&&]:text-[12px]! gap-1 whitespace-nowrap tabular-nums transition-[background-color,filter] duration-120 motion-reduce:transition-none group-enabled:group-hover:brightness-[0.985] after:pointer-events-none after:absolute after:inset-0 after:rounded-full after:outline-2 after:outline-offset-2 ${selectionRings[variant]} after:transition-opacity after:duration-200 after:ease-out motion-reduce:after:transition-none ${selected ? "after:opacity-100" : "after:opacity-0"}`}>
                <span>{name}</span>
                <span aria-hidden="true" className="size-[3px] shrink-0 rounded-full bg-current" />
                {children}
            </Badge>
        </TextButton>
    );
}

export function FilterButton({ disclosure, count, onClear, iconOnly = false, label = "Filtros", className = "" }: {
    disclosure: FilterDisclosure;
    count: number;
    onClear: () => void;
    iconOnly?: boolean;
    label?: string;
    className?: string;
}) {
    const lastCount = useRef(count);
    useEffect(() => {
        if (count > 0) lastCount.current = count;
    }, [count]);

    const countBadge = (
        <span className={styles.slot} data-active={count > 0} data-icon-only={iconOnly} aria-hidden="true">
            <Badge variant="recommended" className={`${styles.badge} !size-5 justify-center !p-0`}>
                <span className={styles.count}>{count || lastCount.current}</span>
                <span className={styles.clearIcon}>
                    <PanelIcon icon={X} iconSize={12} />
                </span>
            </Badge>
        </span>
    );

    return (
        <div className={`relative inline-flex shrink-0 ${className}`}>
            <Button
                {...disclosure.triggerProps}
                onClick={() => {
                    if (count > 0) {
                        onClear();
                        disclosure.setExpanded(false);
                    } else {
                        disclosure.setExpanded(!disclosure.expanded);
                    }
                }}
                variant="secondary"
                size={iconOnly ? "default" : "field"}
                iconOnly={iconOnly}
                aria-label={count ? `${label} (${count}) — Limpar filtros` : label}
                title={count > 0 ? "Limpar filtros" : undefined}
                leftIcon={<PanelIcon icon={Filter} aria-hidden="true" />}
                className={`${styles.trigger} relative ${iconOnly ? "" : "whitespace-nowrap px-2 sm:px-3.5"}`}
            >
                {!iconOnly && label}
                {countBadge}
            </Button>
        </div>
    );
}

export function FilterPanel({ disclosure, children, className = "", contentClassName = "" }: {
    disclosure: FilterDisclosure;
    children: ReactNode;
    className?: string;
    contentClassName?: string;
}) {
    return (
        <CollapsibleContent id={disclosure.contentId} expanded={disclosure.expanded} className={className}>
            <div className={contentClassName}>
                {children}
            </div>
        </CollapsibleContent>
    );
}
