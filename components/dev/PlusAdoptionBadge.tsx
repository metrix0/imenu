"use client";

import { IA_PLUS_BENEFITS, IA_PLUS_BONUSES } from "@/lib/addons/products";
import { formatCount, formatDateTime } from "@/lib/dev/dashboardFormat";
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
    menuAppearance?: { darkTheme: boolean; customColor: boolean };
    firstTrials?: Partial<Record<Feature, string>>;
};
const usageUnits: Partial<Record<Feature, [singular: string, plural: string]>> = {
    marketing: ["mensagem de marketing enviada", "mensagens de marketing enviadas"],
    nfce: ["NFC-e autorizada", "NFC-e autorizadas"],
    assistant: ["mensagem enviada ao Assistente", "mensagens enviadas ao Assistente"],
    sales: ["interação", "interações"],
    whatsapp_ai: ["resposta da IA enviada em 48h", "respostas da IA enviadas em 48h"],
    menu_media: ["produto disponível com mídia extra", "produtos disponíveis com mídia extra"],
    order_notifications: ["notificação de pedido enviada", "notificações de pedidos enviadas"],
    conversas: ["mensagem manual enviada pelo Inbox", "mensagens manuais enviadas pelo Inbox"],
    menu_ordering: ["visita registrada com ordenação automática", "visitas registradas com ordenação automática"],
};

const settings = new Set<Feature>(["automatic_upsell", "dark_menu", "menu_watermark"]);
export const percent = (value: number | null) => value === null ? "—" : value.toLocaleString("pt-BR", { maximumFractionDigits: 1 }) + "%";
export function adoption(restaurant: PlusUsageRestaurant) {
    const applicable = features.filter(feature => restaurant.usage[feature.id] != null);
    const used = applicable.filter(feature => (restaurant.usage[feature.id] ?? 0) > 0);
    return { used: used.length, total: applicable.length, rate: applicable.length ? used.length / applicable.length * 100 : null };
}

export function PlusAdoptionBadge({ restaurant, showOnClick = false }: { restaurant: PlusUsageRestaurant; showOnClick?: boolean }) {
    const score = adoption(restaurant);
    const rows = features.flatMap(feature => {
        const count = restaurant.usage[feature.id];
        const firstTrial = restaurant.firstTrials?.[feature.id];
        if (count == null && !firstTrial && !(feature.id === "nfce" && count === null)) return [];
        const used = count != null && count > 0;
        // Enabled settings have no event count. Keep them after measured activity.
        const rank = used ? (settings.has(feature.id) ? 0 : count) : firstTrial ? -1 : count != null ? -2 : -3;
        return [{ ...feature, count, used, rank, firstTrial }];
    }).sort((a, b) => b.rank - a.rank);
    const sales = restaurant.salesEngagement;
    const appearance = restaurant.menuAppearance;

    return <Tooltip size="line" position="top" padding="px-3 py-2" showOnClick={showOnClick}
        tooltipClassName="w-[26rem] !z-[60] max-h-[calc(100dvh-1rem)] overflow-y-auto overscroll-contain motion-reduce:transition-none" text={
            <div className="text-left">
                <p className="border-b border-white/20 pb-1.5 font-semibold">
                    {score.used} de {score.total} recursos mensuráveis usados
                </p>
                <ul className="divide-y divide-white/10">
                    {rows.map(({ id, title, count, used, firstTrial }) => {
                        const units = usageUnits[id];
                        const status = used ? "Usado" : firstTrial ? "Já testado" : count === null ? "Sem emissor" : "Não usado";
                        return <li key={id} className="grid grid-cols-[minmax(0,1fr)_auto] gap-x-3 py-1">
                            <div>
                                <p className="font-medium">{title}</p>
                                {used && units && count != null && <p className="text-white/80">
                                    {formatCount(count)} {units[count === 1 ? 0 : 1]}
                                    {id === "sales" && (sales
                                        ? ` · ${formatCount(sales.views)} análises vistas · ${formatCount(sales.messages)} mensagens no Vendas IA · ${formatCount(sales.applied)} melhorias aplicadas`
                                        : " · análises vistas, mensagens no Vendas IA e melhorias aplicadas")}
                                </p>}
                                {id === "automatic_upsell" && used && <p className="text-white/80">Ativado na configuração</p>}
                                {id === "dark_menu" && <p className="text-white/80">
                                    Tema escuro {(appearance?.darkTheme ?? used) ? "ativado" : "desativado"}
                                    {appearance?.customColor && " · cor personalizada"}
                                </p>}
                                {id === "menu_watermark" && used && <p className="text-white/80">Marca d’água removida</p>}
                                {firstTrial && <p className="text-white/80">Primeiro teste registrado · {formatDateTime(firstTrial)}</p>}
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
