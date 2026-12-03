"use client";

import { FontAwesomeIcon, type FontAwesomeIconProps } from "@fortawesome/react-fontawesome";
import type { IconDefinition } from "@fortawesome/fontawesome-svg-core";
import { createLucideIcon, type LucideIcon } from "lucide-react";
import { usePanelAppearance } from "./PanelAppearance";

export const MotorRacingHelmet = createLucideIcon("MotorRacingHelmet", [
    ["path", { d: "M22 12.2a10 10 0 1 0-19.4 3.2c.2.5.8 1.1 1.3 1.3l13.2 5.1c.5.2 1.2 0 1.6-.3l2.6-2.6c.4-.4.7-1.2.7-1.7Z", key: "helmet-shell" }],
    ["path", { d: "m21.8 18-10.5-4a2 2.06 0 0 1 .7-4h9.8", key: "helmet-visor" }],
]);

// Explicit choices for shared public/panel components; no Font Awesome name lookup.
export type PanelIconSource = LucideIcon | IconDefinition | { panel: LucideIcon; legacy: IconDefinition };
export function iconVariants(panel: LucideIcon, legacy: IconDefinition): PanelIconSource {
    return { panel, legacy };
}

type PanelIconProps = Omit<FontAwesomeIconProps, "icon"> & { icon: PanelIconSource };
export function PanelIcon(props: PanelIconProps) {
    const panel = usePanelAppearance();
    const { icon, className = "", size, spin, pulse, title, style, ...rest } = props;
    const selected = "panel" in icon ? (panel ? icon.panel : icon.legacy) : icon;
    if ("iconName" in selected) return <FontAwesomeIcon {...props} icon={selected} />;
    const Icon = selected;

    const { mask: _mask, transform: _transform, symbol: _symbol, ...svgProps } = rest;

    return (
        <Icon
            {...svgProps}
            className={`panel-icon ${spin || pulse ? "animate-spin" : ""} ${className}`}
            size="1em"
            strokeWidth={1.75}
            style={{ ...(size === "2x" ? { fontSize: "2em" } : {}), ...style }}
            aria-hidden={title || props["aria-label"] ? undefined : true}
            aria-label={props["aria-label"] || title}
            role={title || props["aria-label"] ? "img" : undefined}
        />
    );
}
