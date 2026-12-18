"use client";

import type { ReactNode } from "react";
import { Filter } from "lucide-react";
import Badge from "@/components/ui/Badge";
import Button from "@/components/ui/Button";
import { CollapsibleContent, useCollapsible } from "@/components/ui/CollapsibleSection";
import { PanelIcon } from "@/components/ui/PanelIcon";
import TextButton from "@/components/ui/TextButton";

type FilterDisclosure = ReturnType<typeof useCollapsible>;

export function FilterButton({ disclosure, count, iconOnly = false, label = "Filtros", className = "" }: {
    disclosure: FilterDisclosure;
    count: number;
    iconOnly?: boolean;
    label?: string;
    className?: string;
}) {
    return (
        <Button
            {...disclosure.triggerProps}
            variant="secondary"
            size={iconOnly ? "default" : "field"}
            iconOnly={iconOnly}
            aria-label={count ? `${label} (${count})` : label}
            leftIcon={<PanelIcon icon={Filter} aria-hidden="true" />}
            className={`relative shrink-0 whitespace-nowrap ${className}`}
        >
            {!iconOnly && label}
            {count > 0 && (
                <Badge variant="recommended" aria-hidden="true" className={iconOnly ? "absolute -right-1 -top-1 h-4 min-w-4 justify-center !px-1" : "justify-center"}>
                    {count}
                </Badge>
            )}
        </Button>
    );
}

export function FilterPanel({ disclosure, count, onClear, children, className = "", contentClassName = "" }: {
    disclosure: FilterDisclosure;
    count: number;
    onClear: () => void;
    children: ReactNode;
    className?: string;
    contentClassName?: string;
}) {
    return (
        <CollapsibleContent id={disclosure.contentId} expanded={disclosure.expanded} className={className}>
            <div className={contentClassName}>
                {children}
                {count > 0 && (
                    <div className="mt-2 flex justify-end">
                        <TextButton className="min-h-6 whitespace-nowrap text-xs panel-type-xs font-medium" onClick={onClear}>
                            Limpar filtros
                        </TextButton>
                    </div>
                )}
            </div>
        </CollapsibleContent>
    );
}
