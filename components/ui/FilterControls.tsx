"use client";

import type { ReactNode } from "react";
import { Filter, X } from "lucide-react";
import Badge from "@/components/ui/Badge";
import Button from "@/components/ui/Button";
import { CollapsibleContent, useCollapsible } from "@/components/ui/CollapsibleSection";
import { PanelIcon } from "@/components/ui/PanelIcon";
import TextButton from "@/components/ui/TextButton";

type FilterDisclosure = ReturnType<typeof useCollapsible>;

export function FilterButton({ disclosure, count, onClear, iconOnly = false, label = "Filtros", className = "" }: {
    disclosure: FilterDisclosure;
    count: number;
    onClear: () => void;
    iconOnly?: boolean;
    label?: string;
    className?: string;
}) {
    return (
        <div className={`relative inline-flex shrink-0 ${className}`}>
            <Button
                {...disclosure.triggerProps}
                variant="secondary"
                size={iconOnly ? "default" : "field"}
                iconOnly={iconOnly}
                aria-label={count ? `${label} (${count})` : label}
                leftIcon={<PanelIcon icon={Filter} aria-hidden="true" />}
                className={iconOnly ? "" : "whitespace-nowrap px-2 sm:px-3.5"}
            >
                {!iconOnly && label}
                {!iconOnly && count > 0 && <span aria-hidden="true" className="size-5 shrink-0" />}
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
                    className={`group absolute z-10 flex cursor-pointer items-center justify-center rounded-md focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-brand ${iconOnly ? "-right-1 -top-1 size-6" : "inset-y-0 right-0 w-9 sm:w-12"}`}
                >
                    <Badge variant="recommended" aria-hidden="true" className="!size-5 justify-center !p-0">
                        <span className="group-hover:hidden group-focus-visible:hidden group-active:hidden">{count}</span>
                        <span className="hidden items-center group-hover:inline-flex group-focus-visible:inline-flex group-active:inline-flex">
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
