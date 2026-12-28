"use client";

import type { ComponentProps, CSSProperties } from "react";

import { faCalendarDays, faChair, faClock } from "@fortawesome/free-solid-svg-icons";
import Badge, { type BadgeVariant } from "@/components/ui/Badge";
import { PanelIcon, iconVariants, type PanelIconSource } from "@/components/ui/PanelIcon";
import type { OrderStatus } from "../OrderCard";
import { Armchair as LucideArmchair, CalendarDays as LucideCalendarDays, Clock as LucideClock } from "lucide-react";

type BadgePresentation = {
    variant: BadgeVariant;
    label?: string;
    icon?: PanelIconSource;
};

const presets = {
    pending: { variant: "warning", label: "Pendente" },
    preparing: { variant: "info", label: "Preparando" },
    inTransit: { variant: "purple", label: "Em Rota" },
    ready: { variant: "success", label: "Pronto" },
    completed: { variant: "success", label: "Concluído" },
    canceled: { variant: "danger", label: "Cancelado" },
    refunded: { variant: "neutral", label: "Reembolsado" },
    payment: { variant: "neutral" },
    ifood: { variant: "danger", label: "iFood" },
    paymentConfirmed: { variant: "success" },
    table: { variant: "brand", icon: iconVariants(LucideArmchair, faChair) },
    count: { variant: "neutral" },
    scheduled: { variant: "success", icon: iconVariants(LucideCalendarDays, faCalendarDays) },
    elapsed: { variant: "danger", icon: iconVariants(LucideClock, faClock) },
} satisfies Record<string, BadgePresentation>;

const statusPresets = {
    pending_online_payment: "pending",
    pending_physical_payment: "pending",
    paid: "pending",
    preparing: "preparing",
    delivering: "inTransit",
    done: "completed",
    canceled: "canceled",
} satisfies Record<OrderStatus, keyof typeof presets>;

type BadgeKind = "refunded" | "ifood" | "payment" | "paymentConfirmed" | "table" | "count" | "scheduled" | "elapsed";

function elapsedBadgeStyle(minutes: number): CSSProperties {
    const age = Math.min(60, Math.max(0, minutes));
    const [from, to, progress] = age <= 30
        ? ["green", "yellow", age / 30] as const
        : age <= 45
            ? ["yellow", "orange", (age - 30) / 15] as const
            : ["orange", "red", (age - 45) / 15] as const;
    const mix = (shade: number, endShade = shade) =>
        `color-mix(in oklab, var(--color-${from}-${shade}) ${(1 - progress) * 100}%, var(--color-${to}-${endShade}))`;

    return {
        backgroundColor: mix(50),
        "--tw-ring-color": mix(200),
        "--elapsed-badge-text": mix(from === "orange" ? 800 : 700, to === "orange" ? 800 : 700),
    } as CSSProperties;
}

type OrderBadgeProps = Omit<ComponentProps<typeof Badge>, "variant" | "preset"> & { elapsedMinutes?: number } & (
    | { status: OrderStatus; readyOnSite?: boolean; kind?: never }
    | { kind: BadgeKind; status?: never; readyOnSite?: never }
);

export default function OrderBadge({ status, readyOnSite, kind, children, className, elapsedMinutes, style, ...props }: OrderBadgeProps) {
    const statusPreset = status === "delivering" && readyOnSite ? "ready" : status && statusPresets[status];
    const { variant, label, icon }: BadgePresentation = presets[kind ?? statusPreset ?? "payment"];

    const hasAge = kind === "elapsed" && elapsedMinutes !== undefined && Number.isFinite(elapsedMinutes);
    const badgeClass = hasAge ? `${className ?? ""} [&&]:text-[color:var(--elapsed-badge-text)]!` : className;

    return (
        <Badge {...props} variant={variant} className={icon ? `gap-1.5 ${badgeClass ?? ""}` : badgeClass} style={hasAge ? { ...style, ...elapsedBadgeStyle(elapsedMinutes) } : style}>
            {icon && <PanelIcon icon={icon} aria-hidden="true" />}
            {children ?? label ?? status}
        </Badge>
    );
}
