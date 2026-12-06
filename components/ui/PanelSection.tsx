"use client";

import { useEffect, type ReactNode } from "react";
import { PanelIcon, type PanelIconSource } from "@/components/ui/PanelIcon";

export default function PanelSection({ id, label, icon, hideHeading = false, children }: {
    id: string;
    label: string;
    icon?: PanelIconSource;
    hideHeading?: boolean;
    children: ReactNode;
}) {
    useEffect(() => {
        if (window.location.hash !== `#${id}`) return;
        const frame = window.requestAnimationFrame(() => {
            document.getElementById(id)?.scrollIntoView({ block: "start" });
        });
        return () => window.cancelAnimationFrame(frame);
    }, [id]);

    return (
        <section id={id} aria-labelledby={hideHeading ? undefined : `${id}-heading`} aria-label={hideHeading ? label : undefined} className="scroll-mt-20 space-y-4">
            {!hideHeading && (
                <h2 id={`${id}-heading`} className="flex items-center gap-2.5 text-xl panel-type-xl font-semibold panel-weight-medium text-gray-900 panel-text-primary">
                    {icon && (
                        <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[#fff1ea] text-sm panel-type-sm text-[#c43700]" aria-hidden="true">
                            <PanelIcon icon={icon} />
                        </span>
                    )}
                    {label}
                </h2>
            )}
            {children}
        </section>
    );
}
