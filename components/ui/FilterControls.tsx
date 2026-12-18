"use client";

import type { ReactNode } from "react";
import { Filter, X } from "lucide-react";
import Badge from "@/components/ui/Badge";
import Button from "@/components/ui/Button";
import { CollapsibleChevron, CollapsibleContent, useCollapsible } from "@/components/ui/CollapsibleSection";
import { PanelIcon } from "@/components/ui/PanelIcon";
import TextButton from "@/components/ui/TextButton";
import styles from "./FilterControls.module.css";

type FilterDisclosure = ReturnType<typeof useCollapsible>;

export function FilterButton({ disclosure, count, onClear, iconOnly = false, label = "Filtros", className = "" }: {
    disclosure: FilterDisclosure;
    count: number;
    onClear: () => void;
    iconOnly?: boolean;
    label?: string;
    className?: string;
}) {
    const touchCount = iconOnly ? (
        <span aria-hidden="true" data-filter-count className={`${styles.touchCount} w-4 items-center justify-center text-xs font-medium tabular-nums text-[var(--panel-accent-text,#c43700)]`}>
            {count}
        </span>
    ) : (
        <Badge variant="recommended" aria-hidden="true" data-filter-count data-empty={count === 0} className={`${styles.touchCount} !size-4 justify-center !p-0`}>
            {count}
        </Badge>
    );

    return (
        <div className={`${styles.control} relative inline-flex shrink-0 ${className}`}>
            <Button
                {...disclosure.triggerProps}
                variant="secondary"
                size={iconOnly ? "default" : "field"}
                iconOnly={iconOnly}
                aria-label={count ? `${label} (${count})` : label}
                leftIcon={<PanelIcon icon={Filter} aria-hidden="true" />}
                className={`${styles.trigger} ${iconOnly ? "" : "whitespace-nowrap px-2 sm:px-3.5"}`}
            >
                {iconOnly ? count > 0 && touchCount : (
                    <>
                        <span className="inline-flex items-center gap-1">{label}{touchCount}</span>
                        <span aria-hidden="true" className="inline-flex size-5 shrink-0 items-center justify-center">
                            {count === 0 && <CollapsibleChevron expanded={disclosure.expanded} size="sm" />}
                        </span>
                    </>
                )}
            </Button>
            {count > 0 && (
                <TextButton
                    unstyled
                    aria-label="Limpar filtros"
                    title="Limpar filtros"
                    onClick={event => {
                        const trigger = event.currentTarget.previousElementSibling;
                        onClear();
                        if (trigger instanceof HTMLButtonElement) trigger.focus();
                    }}
                    className={`absolute z-10 flex cursor-pointer items-center justify-center rounded-md focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-brand ${iconOnly ? `${styles.iconClear} -right-1 -top-1 size-6` : "inset-y-0 right-0 w-9 sm:w-12"}`}
                >
                    <Badge variant="recommended" aria-hidden="true" className="!size-5 justify-center !p-0">
                        <span className={styles.count}>{count}</span>
                        <span className={`${styles.clearIcon} items-center`}>
                            <PanelIcon icon={X} iconSize={12} />
                        </span>
                    </Badge>
                </TextButton>
            )}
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
