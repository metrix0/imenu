"use client";

import { ChevronLeft, X } from "lucide-react";
import { PanelIcon } from "@/components/ui/PanelIcon";
import TextButton from "@/components/ui/TextButton";
import { icons } from "@/lib/utils/fontawesome";

const panelControl = "inline-flex size-10 shrink-0 cursor-pointer items-center justify-center rounded-lg panel-radius-card text-[#626973] transition-colors hover:bg-[#f1f3f5] hover:text-[#1d1d1d] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#d93d00] focus-visible:ring-offset-2";

export default function ModalCloseButton({ onClose, label = "Fechar modal", inline = false, ...aria }: {
    onClose: () => void;
    label?: string;
    inline?: boolean;
} & Pick<React.AriaAttributes, "aria-controls" | "aria-expanded">) {
    return (
        <button type="button" data-ui="modal-close" aria-label={label} {...aria} onClick={onClose}
            className={`${panelControl} ${inline ? "" : "absolute right-3 top-3 z-40 bg-white md:right-4 md:top-4"}`}>
            <PanelIcon icon={X} iconSize={18} aria-hidden="true" />
        </button>
    );
}

export function PanelBackButton({ onBack, label = "Voltar", iconOnly, className = "" }: {
    onBack: () => void;
    label?: string;
    iconOnly?: boolean;
    className?: string;
}) {
    const icon = <PanelIcon icon={ChevronLeft} iconSize={18} aria-hidden="true" />;
    if (iconOnly) {
        return <button type="button" aria-label={label} onClick={onBack} className={`${panelControl} ${className}`}>{icon}</button>;
    }
    return (
        <TextButton onClick={onBack} leftIcon={icon} className={`text-sm panel-type-sm font-medium ${className}`}>
            {label}
        </TextButton>
    );
}

const menuPosition = {
    dialog: "sticky top-2.5 z-30 -mb-13.5 ml-auto mr-2.5 mt-2.5",
    photo: "absolute left-4 top-6 z-40 bg-white/95 shadow-sm",
    start: "absolute left-1.5 md:left-2.5",
    end: "absolute right-2.5 max-md:hidden",
};

/** A sheet collapses down on mobile. A nested step always goes back to the left. */
export function MenuModalButton({ label = "Fechar", onClick, position = "dialog", back = false }: {
    label?: string;
    onClick: () => void;
    position?: keyof typeof menuPosition;
    back?: boolean;
}) {
    const start = position === "start";
    const photo = position === "photo";
    return (
        <button
            type="button"
            aria-label={back ? "Voltar" : label}
            onClick={onClick}
            className={`${menuPosition[position]} ${start && !back ? "md:hidden" : ""} grid size-11 shrink-0 cursor-pointer place-items-center rounded-full pointer-events-auto focus:outline-none focus-visible:ring-2 focus-visible:ring-current focus-visible:ring-offset-2 ${photo ? "text-[#374151] hover:text-[#030712]" : "text-[var(--im-menu-text-soft,#374151)] hover:text-[var(--im-menu-text,#030712)]"}`}
        >
            {!start && <PanelIcon icon={icons.faTimes} className={photo ? "text-lg !hidden md:!block" : "text-lg"} aria-hidden="true" />}
            {(start || photo) && (
                <PanelIcon icon={icons.faChevronDown} aria-hidden="true"
                    className={`text-base motion-safe:transition-transform motion-safe:duration-200 ${photo ? "md:!hidden" : ""} ${back ? "rotate-90" : ""}`} />
            )}
        </button>
    );
}
