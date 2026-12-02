"use client";

import { faClock } from "@fortawesome/free-solid-svg-icons";
import { PanelIcon, iconVariants } from "@/components/ui/PanelIcon";
import { categoryScheduleDetails, categoryScheduleLabel, type CategorySchedule } from "@/lib/menu/categorySchedule";
import { Clock as LucideClock } from "lucide-react";

export default function AvailabilityScheduleLabel({
    schedule,
    className = "inline-flex",
    iconOnly = false,
}: {
    schedule?: CategorySchedule;
    className?: string;
    iconOnly?: boolean;
}) {
    const label = categoryScheduleLabel(schedule);
    if (!label) return null;

    return (
        <span
            className={`min-w-0 max-w-[220px] items-center gap-1.5 text-xs panel-type-xs text-gray-500 panel-text-secondary ${className}`}
            title={categoryScheduleDetails(schedule) ?? undefined}
        >
            <span className={iconOnly ? "sr-only" : "truncate"}>{label}</span>
            <PanelIcon icon={iconVariants(LucideClock, faClock)} className="shrink-0" style={{ width: "1em", height: "1em" }} aria-hidden="true" />
        </span>
    );
}
