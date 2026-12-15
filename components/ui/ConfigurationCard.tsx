"use client";

import { useId, type ReactNode } from "react";
import Badge from "@/components/ui/Badge";
import { iconVariants as badgeIconVariants } from "@/components/ui/PanelIcon";
import { faLock as faBadgeLock, faCheck as faBadgeCheck } from "@fortawesome/free-solid-svg-icons";
import { Lock as BadgeLockIcon, Check as BadgeCheckIcon } from "lucide-react";
import Card from "@/components/ui/Card";
import { CollapsibleChevron, CollapsibleContent, useCollapsible } from "@/components/ui/CollapsibleSection";
import Switch from "@/components/ui/Switch";
import Tooltip from "@/components/ui/Tooltip";

type Props = {
    title: string;
    titleSize?: "default" | "large";
    mobileTitle?: ReactNode;
    description?: ReactNode;
    icon?: ReactNode;
    iconAlign?: "start" | "center" | "title";
    contentClassName?: string;
    titleBadge?: ReactNode;
    plus?: boolean;
    configured?: boolean;
    configurationStatusLabel?: string;
    checked?: boolean;
    toggleState?: "mixed";
    onChange?: (checked: boolean) => void;
    disabled?: boolean;
    ariaLabel?: string;
    toggleTooltip?: string;
    collapse?: { open?: boolean; defaultOpen?: boolean; onOpenChange?: (open: boolean) => void; disabled?: boolean };
    children?: ReactNode;
    inlineContent?: ReactNode;
    footer?: ReactNode;
    className?: string;
    embedded?: boolean;
    compact?: boolean;
};

// Shared configuration header, using the Modo Vitrine typography for features.
export default function ConfigurationCard({
    title, titleSize = "default", mobileTitle, description, icon, iconAlign = "start", contentClassName = "", titleBadge, plus, configured, configurationStatusLabel, checked, toggleState, onChange,
    disabled, ariaLabel, toggleTooltip, collapse, children, inlineContent, footer, className = "", embedded = false, compact = false,
}: Props) {
    const id = useId();
    const disclosure = useCollapsible(collapse);
    const titleId = `${id}-title`;
    const descriptionId = `${id}-description`;
    const showConfigurationStatus = configured !== undefined && checked !== false;
    const reserveConfigurationStatus = Boolean(collapse && configured !== undefined);
    const groupMobileBadges = reserveConfigurationStatus && plus !== undefined && !compact;
    const spaceWrappedPlusBadge = plus !== undefined && !groupMobileBadges && !titleBadge;
    const titleText = <span id={titleId} role={compact ? undefined : "heading"} aria-level={compact ? undefined : 3}
        className={compact ? "!text-[14px] !leading-[20px] font-medium text-gray-900 panel-text-primary" : titleSize === "large" ? "!text-[20px] !leading-[28px] !font-semibold text-gray-900 panel-text-primary" : "!text-[16px] !leading-[24px] !font-bold text-gray-900 panel-text-primary"}>{mobileTitle ? <><span className="sm:hidden">{mobileTitle}</span><span className="hidden sm:inline">{title}</span></> : title}</span>;
    const heading = <>
        <span className="min-w-0 flex-1">
            <span className={plus !== undefined ? `block sm:flex sm:flex-wrap sm:items-center sm:gap-x-2 sm:gap-y-1 ${spaceWrappedPlusBadge ? "max-sm:flex max-sm:flex-wrap max-sm:items-center max-sm:gap-x-2 max-sm:gap-y-1" : ""}` : "flex flex-wrap items-center gap-x-2 gap-y-1"}>
                {titleText}
                {plus !== undefined && <>{" "}<Badge variant={plus ? "success" : "orange"} icon={plus ? badgeIconVariants(BadgeCheckIcon, faBadgeCheck) : badgeIconVariants(BadgeLockIcon, faBadgeLock)} className={`ml-1 whitespace-nowrap sm:ml-0 ${groupMobileBadges ? "max-sm:hidden" : ""} ${spaceWrappedPlusBadge ? "max-sm:ml-0" : ""}`}>{plus ? "Plano ativo" : "Incluso no iMenu Plus"}</Badge></>}
                {titleBadge}
            </span>
        </span>
    </>;
    const toggle = checked !== undefined && onChange ? (
        <Switch checked={toggleState ?? (collapse && checked && configured === false ? "mixed" : checked)} disabled={disabled} aria-label={ariaLabel ?? title}
            aria-describedby={description ? descriptionId : undefined}
            onClick={() => {
                onChange(!checked);
                if (!checked && collapse && !collapse.disabled && plus !== false) disclosure.setExpanded(true);
            }} />
    ) : null;
    const hasInlineContent = inlineContent !== undefined;
    const headerContent = <>
        <div className={`flex min-w-0 justify-between gap-2 sm:gap-3 ${compact ? "items-center" : "items-start"} ${hasInlineContent ? "min-h-9" : ""}`}>
            <div className={`flex min-w-0 flex-1 items-start ${iconAlign === "title" ? "gap-3" : "gap-2"}`}>
                {icon && <span className={`flex shrink-0 items-center justify-center ${iconAlign === "center" ? "self-center" : iconAlign === "title" ? "h-6 w-5" : "mt-0.5"} ${compact ? checked ? "text-brand panel-accent" : "text-gray-500 panel-text-secondary" : ""}`}>{icon}</span>}
                <div className="min-w-0 flex-1">
                    {collapse ? <button {...disclosure.triggerProps} disabled={collapse.disabled}
                        aria-labelledby={titleId} aria-describedby={description ? descriptionId : undefined}
                        className="flex w-full min-w-0 cursor-pointer items-start gap-2 text-left disabled:cursor-default">{heading}</button>
                        : <div className="flex min-w-0 items-start gap-2">{heading}</div>}
                    {groupMobileBadges && <div className="mt-px flex flex-wrap items-center gap-x-2 gap-y-1 sm:hidden">
                        <Badge variant={plus ? "success" : "orange"} icon={plus ? badgeIconVariants(BadgeCheckIcon, faBadgeCheck) : badgeIconVariants(BadgeLockIcon, faBadgeLock)} className="whitespace-nowrap">{plus ? "Plano ativo" : "Incluso no iMenu Plus"}</Badge>
                        <span className={showConfigurationStatus ? "" : "invisible"} aria-hidden={!showConfigurationStatus}>
                            <span className="grid justify-items-start">
                                <Badge aria-hidden="true" variant="warning" className="invisible col-start-1 row-start-1">Não configurado</Badge>
                                <Badge variant={configured ? "success" : "warning"} className="col-start-1 row-start-1">{configurationStatusLabel ?? (configured ? "Ativo" : "Não configurado")}</Badge>
                            </span>
                        </span>
                    </div>}
                    {description && <div id={descriptionId} className={`min-w-0 break-words ${compact ? "mt-0.5 !text-[12px] !leading-[18px]" : "mt-1 !text-[14px] !leading-[20px]"} text-gray-500 panel-text-secondary`}>{description}</div>}
                </div>
            </div>
            {(toggle || collapse || configured !== undefined) && (
                <div className={collapse ? "flex shrink-0 flex-col items-end gap-1 sm:flex-row sm:items-center sm:gap-3" : "flex shrink-0 items-center gap-2 sm:gap-3"}>
                    {(toggle || collapse) && <div className={`flex h-9 items-center gap-2 ${groupMobileBadges ? "max-sm:h-6" : ""}`}>
                        {toggleTooltip && toggle ? <Tooltip text={toggleTooltip} parentClassName="!block">{toggle}</Tooltip> : toggle}
                        {collapse && <button {...disclosure.triggerProps} disabled={collapse.disabled}
                            aria-label={`${disclosure.expanded ? "Recolher" : "Expandir"} ${title}`}
                            className="flex h-9 w-9 cursor-pointer items-center justify-center rounded-lg panel-radius-card text-gray-500 panel-text-secondary hover:bg-gray-50 disabled:cursor-not-allowed disabled:opacity-50">
                            <CollapsibleChevron expanded={disclosure.expanded} />
                        </button>}
                    </div>}
                    {(showConfigurationStatus || reserveConfigurationStatus) && (
                        <span className={collapse ? `sm:order-first ${showConfigurationStatus ? "" : "invisible sm:hidden"} ${groupMobileBadges ? "max-sm:hidden" : ""}` : "order-first"}
                            aria-hidden={!showConfigurationStatus}>
                            {reserveConfigurationStatus ? (
                                <span className="grid justify-items-end">
                                    <Badge aria-hidden="true" variant="warning" className="invisible col-start-1 row-start-1 sm:hidden">Não configurado</Badge>
                                    <Badge variant={configured ? "success" : "warning"} className="col-start-1 row-start-1">{configurationStatusLabel ?? (configured ? "Ativo" : "Não configurado")}</Badge>
                                </span>
                            ) : <Badge variant={configured ? "success" : "warning"}>{configurationStatusLabel ?? (configured ? "Ativo" : "Não configurado")}</Badge>}
                        </span>
                    )}
                </div>
            )}
        </div>
    </>;
    const content = <>
        {hasInlineContent ? (
            <div className="min-w-0 lg:grid lg:grid-cols-[minmax(0,1fr)_auto] lg:gap-x-3">
                {headerContent}
                <div className="mt-3 min-w-0 max-w-full lg:col-start-2 lg:row-start-1 lg:mt-0 lg:self-center lg:justify-self-end">{inlineContent}</div>
            </div>
        ) : headerContent}
        {collapse ? <CollapsibleContent id={disclosure.contentId} expanded={disclosure.expanded} className="[overflow-anchor:none]">
            <div className={`min-w-0 space-y-3 pt-3 ${contentClassName}`}>{children}</div>
        </CollapsibleContent> : children}
        {footer}
    </>;
    return embedded
        ? <section data-configuration-card="" aria-labelledby={titleId} className={`min-w-0 ${className}`}>{content}</section>
        : <Card data-configuration-card="" aria-labelledby={titleId} className={`min-w-0 ${compact ? "!p-3" : ""} ${className}`}>{content}</Card>;
}
