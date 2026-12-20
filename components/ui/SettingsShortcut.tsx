"use client";

import Card from "@/components/ui/Card";
import { PanelIcon, type PanelIconSource } from "@/components/ui/PanelIcon";
import { ChevronRight as LucideChevronRight } from "lucide-react";

export default function SettingsShortcut({ icon, title, description, action, onClick }: {
    icon: PanelIconSource;
    title: string;
    description: string;
    action: string;
    onClick: () => void;
}) {
    return (
        <Card className="!p-0 overflow-hidden">
            <button
                type="button"
                onClick={onClick}
                className="group flex w-full cursor-pointer items-center gap-4 px-5 py-4 text-left transition-colors hover:bg-gray-100"
            >
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-[8px] bg-gray-100 panel-bg-soft text-gray-700">
                    <PanelIcon icon={icon} />
                </span>
                <span className="min-w-0 flex-1">
                    <span className="block font-bold text-gray-900 panel-text-primary">
                        {title}
                    </span>
                    <span className="mt-0.5 block text-sm panel-type-sm text-gray-500 panel-text-secondary">
                        {description}
                    </span>
                </span>
                <span className="flex shrink-0 items-center gap-2 text-sm panel-type-sm font-medium text-[var(--panel-action,#d93d00)] transition-colors group-hover:text-[var(--panel-action-hover,#c43700)]">
                    <span className="hidden sm:inline">{action}</span>
                    <PanelIcon icon={LucideChevronRight} />
                </span>
            </button>
        </Card>
    );
}
