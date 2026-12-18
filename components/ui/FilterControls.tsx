"use client";

import { useEffect, useRef, type ReactNode } from "react";
import { Filter, X } from "lucide-react";
import Badge from "@/components/ui/Badge";
import Button from "@/components/ui/Button";
import { CollapsibleContent, useCollapsible } from "@/components/ui/CollapsibleSection";
import { PanelIcon } from "@/components/ui/PanelIcon";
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
