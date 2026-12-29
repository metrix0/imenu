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
    onboardingCompletedAt: string | null;
    gmvCents: number;
    previousGmvCents: number;
    activationBlast?: SentPlusActivationBlast | null;
    usage: Partial<Record<Feature, number | null>>;
    ready?: Partial<Record<Feature, boolean>>;
    salesEngagement?: { views: number; messages: number; applied: number };
};
const usageUnits: Partial<Record<Feature, [singular: string, plural: string]>> = {
    marketing: ["mensagem de marketing enviada", "mensagens de marketing enviadas"],
    nfce: ["NFC-e autorizada", "NFC-e autorizadas"],
    assistant: ["mensagem enviada ao Assistente", "mensagens enviadas ao Assistente"],
    sales: ["interação", "interações"],
    whatsapp_ai: ["resposta da IA enviada em 48h", "respostas da IA enviadas em 48h"],
    menu_media: ["produto disponível com mídia extra", "produtos disponíveis com mídia extra"],
    order_notifications: ["notificação de pedido enviada", "notificações de pedidos enviadas"],
};

const settings = new Set<Feature>(["automatic_upsell", "dark_menu"]);
export const percent = (value: number | null) => value === null ? "—" : value.toLocaleString("pt-BR", { maximumFractionDigits: 1 }) + "%";
export function adoption(restaurant: PlusUsageRestaurant) {
    const applicable = features.filter(feature => restaurant.usage[feature.id] != null);
    const used = applicable.filter(feature => (restaurant.usage[feature.id] ?? 0) > 0);
    return { used: used.length, total: applicable.length, rate: applicable.length ? used.length / applicable.length * 100 : null };
}

export function PlusAdoptionBadge({ restaurant, showOnClick = false }: { restaurant: PlusUsageRestaurant; showOnClick?: boolean }) {
    const score = adoption(restaurant);
    const rows = features.map(feature => {
        const count = restaurant.usage[feature.id];
        const used = count != null && count > 0;
        // Enabled settings have no event count. Keep them after measured activity.
        const rank = count == null ? -2 : !used ? -1 : settings.has(feature.id) ? 0 : count;
        return { ...feature, count, used, rank };
    }).sort((a, b) => b.rank - a.rank);
    const sales = restaurant.salesEngagement;

    return <Tooltip size="line" position="top" padding="px-3 py-2" showOnClick={showOnClick}
        tooltipClassName="w-[26rem] !z-[60] max-h-[calc(100dvh-1rem)] overflow-y-auto overscroll-contain motion-reduce:transition-none" text={
            <div className="text-left">
                <p className="border-b border-white/20 pb-1.5 font-semibold">
                    {score.used} de {score.total} recursos mensuráveis usados
                </p>
                <ul className="divide-y divide-white/10">
                    {rows.map(({ id, title, count, used }) => {
                        const units = usageUnits[id];
                        const status = used ? "Usado" : count != null ? "Não usado" : id === "nfce" ? "Sem emissor" : "Sem medição";
                        return <li key={id} className="grid grid-cols-[minmax(0,1fr)_auto] gap-x-3 py-1">
                            <div>
                                <p className="font-medium">{title}</p>
                                {used && units && count != null && <p className="text-white/80">
                                    {formatCount(count)} {units[count === 1 ? 0 : 1]}
                                    {id === "sales" && (sales
                                        ? ` · ${formatCount(sales.views)} análises vistas · ${formatCount(sales.messages)} mensagens · ${formatCount(sales.applied)} melhorias aplicadas`
                                        : " · análises vistas, mensagens e melhorias aplicadas")}
                                </p>}
                                {id === "automatic_upsell" && used && <p className="text-white/80">Ativado na configuração</p>}
                                {id === "dark_menu" && count != null && <p className="text-white/80">
                                    Tema escuro {used ? "ativado" : "desativado"} · cores sem medição
                                </p>}
                            </div>
                            <span className={used ? "whitespace-nowrap font-medium text-emerald-200" : "whitespace-nowrap text-white/80"}>{status}</span>
                        </li>;
                    })}
                </ul>
            </div>
        }>
        <Badge variant={score.rate !== null && score.rate < 30 ? "danger" : "neutral"}>{percent(score.rate)}</Badge>
    </Tooltip>;
}
