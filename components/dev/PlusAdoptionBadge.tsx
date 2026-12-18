"use client";

import { IA_PLUS_BENEFITS, IA_PLUS_BONUSES } from "@/lib/addons/products";
import { formatCount } from "@/lib/dev/dashboardFormat";
import Badge from "@/components/ui/Badge";
import Tooltip from "@/components/ui/Tooltip";
import type { SentPlusActivationBlast } from "@/lib/dev/plusActivationBlast";

export const features = [...IA_PLUS_BENEFITS, ...IA_PLUS_BONUSES];
export type Feature = typeof features[number]["id"];
export type PlusUsageRestaurant = {
    id: string;
    name: string;
    activatedAt: string | null;
    gmvCents: number;
    previousGmvCents: number;
    activationBlast?: SentPlusActivationBlast | null;
    usage: Partial<Record<Feature, number | null>>;
    ready?: Partial<Record<Feature, boolean>>;
    salesEngagement?: { views: number; messages: number; applied: number };
};
const settings = new Set<Feature>(["automatic_upsell", "dark_menu"]);
export const percent = (value: number | null) => value === null ? "—" : value.toLocaleString("pt-BR", { maximumFractionDigits: 1 }) + "%";
export function adoption(restaurant: PlusUsageRestaurant) {
    const applicable = features.filter(feature => restaurant.usage[feature.id] != null);
    const used = applicable.filter(feature => (restaurant.usage[feature.id] ?? 0) > 0);
    return { used: used.length, total: applicable.length, rate: applicable.length ? used.length / applicable.length * 100 : null };
}

export function PlusAdoptionBadge({ restaurant, showOnClick = false }: { restaurant: PlusUsageRestaurant; showOnClick?: boolean }) {
    const row = { ...restaurant, ...adoption(restaurant) };
    return <Tooltip size="line" position="top" showOnClick={showOnClick} tooltipClassName="w-max !z-[60]" text={
        row.used > 0 ? <ul className="space-y-1 text-left">
            {features.filter(feature => (row.usage[feature.id] ?? 0) > 0).map(feature => <li key={feature.id}>{feature.title}{settings.has(feature.id) ? "" : " · " + formatCount(row.usage[feature.id] ?? 0)}</li>)}
        </ul> : "Nenhum recurso utilizado"
    }><Badge variant={row.rate !== null && row.rate < 30 ? "danger" : "neutral"}>{percent(row.rate)}</Badge></Tooltip>;
}
