"use client";

import { useRouter } from "next/navigation";
import Image from "next/image";
import { ArrowRight, Check } from "lucide-react";
import Button from "@/components/ui/Button";
import Card from "@/components/ui/Card";
import CollapsibleSection from "@/components/ui/CollapsibleSection";
import { PanelIcon } from "@/components/ui/PanelIcon";
import { IA_PLUS_BENEFITS, IA_PLUS_BONUSES, IA_PLUS_PRICE_LABEL } from "@/lib/addons/products";

const FREE_PLAN_FEATURES = [
    "Cardápio digital completo",
    "Pedidos delivery ilimitados",
    "Robô WhatsApp",
    "QR Code Mesa e Painel Garçom",
    "Modo Vitrine",
    "Cupons e relatórios",
    "Assistente IA com uso gratuito limitado",
    "Pedidos agendados e encomendas",
    "Gestão de pedidos no balcão",
    "Impressão de pedidos",
    "Painel financeiro e fechamento de caixa",
    "Google Analytics e Pixel Meta",
] as const;

export default function LandingPlans({ revamp = false }: { revamp?: boolean }) {
    const router = useRouter();
    return (
        <section
            data-enter={revamp ? "" : undefined}
            id="planos"
            aria-labelledby="planos-heading"
            className={revamp ? "scroll-mt-8 bg-[var(--panel-background)] px-5 py-12 sm:px-8 lg:py-20" : "scroll-mt-8 bg-[var(--panel-background)] px-4 pt-24 pb-16 md:px-20 md:pt-16 md:pb-16 min-[1400px]:px-24 2xl:px-32"}
        >
            <div className="mx-auto max-w-6xl min-[1400px]:max-w-7xl">
                <div className="mb-10 text-center md:mb-12">
                    <p className="text-xs font-bold uppercase tracking-[0.2em] text-brand">
                        PLANOS
                    </p>
                    <h2 id="planos-heading" className="mt-3 text-4xl font-bold text-brand max-[359px]:text-3xl">
                        Comece grátis. <span className="text-text">Cresça com o Plus.</span>
                    </h2>
                    <p className="mx-auto mt-4 max-w-2xl text-base leading-7 text-[color:var(--panel-muted)] md:text-lg">
                        Compare o que está incluído em cada plano e escolha o ideal para seu restaurante.
                    </p>
                </div>

                <div className="grid items-start gap-5 lg:grid-cols-2 lg:gap-y-0 min-[1400px]:gap-x-7">
                    <Card role="article" className="flex min-w-0 flex-col overflow-hidden !p-0 lg:grid lg:row-span-2 lg:grid-rows-subgrid lg:gap-0 lg:self-stretch lg:!border-0 lg:!bg-transparent lg:overflow-visible">
                        <div className="flex flex-col border-b border-[var(--panel-border)] bg-white p-5 sm:p-6 lg:rounded-t-[10px] lg:border lg:border-[#e2e5e9] lg:border-b-[var(--panel-border)]">
                        <div className="flex items-center">
                            <h3 className="relative h-8 w-32">
                                <Image src="/logos/CombinationMarkLogo_Brand.png" alt="iMenu" fill sizes="128px" className="object-contain object-left" />
                            </h3>
                        </div>
                        <p className="mt-3 !text-lg font-semibold !leading-6 text-[color:var(--panel-text)] sm:!text-xl lg:min-h-12 xl:min-h-6">
                            Cardápio digital, gestão, WhatsApp e IA
                        </p>
                        <p className="mt-2 !text-sm !leading-5 text-[color:var(--panel-muted)] lg:min-h-15 xl:min-h-10">Grátis para sempre, sem limites e sem taxas</p>
                        <div className="mt-auto flex flex-wrap items-baseline gap-2 pt-4">
                            <strong className="!text-[28px] font-bold !leading-9 tracking-tight text-[color:var(--panel-text)]">Grátis</strong>
                        </div>
                        <Button variant={revamp ? "primary" : "secondary"} className="mt-3 w-full !min-h-10 !text-sm" onClick={() => router.push("/restaurante/registrar")} rightIcon={<PanelIcon icon={ArrowRight} iconSize={16} aria-hidden="true" />}>{revamp ? "Criar Cardápio Grátis" : "Criar meu cardápio grátis"}</Button>
                        </div>
                        <div className="p-5 sm:p-6 lg:self-start lg:rounded-b-[10px] lg:border lg:border-t-0 lg:border-[#e2e5e9] lg:bg-white">
                            <p className="mb-4 text-sm font-semibold text-[color:var(--panel-text)]">Incluído no iMenu</p>
                            <ul className={revamp ? "grid gap-x-5 gap-y-3 sm:grid-cols-2" : "grid gap-x-5 gap-y-2.5 sm:grid-cols-2 lg:grid-cols-1 xl:grid-cols-2"}>
                                {FREE_PLAN_FEATURES.map((title) => (
                                    <li key={title} className="flex items-start gap-2 text-sm leading-5 text-[color:var(--panel-text)]">
                                        <PanelIcon icon={Check} aria-hidden="true" className="mt-1 shrink-0 text-brand" />
                                        <span>{title}</span>
                                    </li>
                                ))}
                            </ul>
                        </div>
                    </Card>

                    <Card role="article" className="flex min-w-0 flex-col overflow-hidden !p-0 lg:grid lg:row-span-2 lg:grid-rows-subgrid lg:gap-0 lg:self-stretch lg:!border-0 lg:!bg-transparent lg:overflow-visible">
                        <div className="flex flex-col border-b border-[var(--panel-border)] bg-[linear-gradient(115deg,#fffaf6_0%,#fff1e8_54%,#ffdfca_100%)] p-5 sm:p-6 lg:rounded-t-[10px] lg:border lg:border-[#e2e5e9] lg:border-b-[var(--panel-border)]">
                        <div className="flex items-center">
                            <h3 className="relative h-8 w-32">
                                <Image src="/logos/PlusCombinationMarkLogo_Brand.png" alt="iMenu Plus" fill sizes="128px" className="object-contain object-left" />
                            </h3>
                        </div>
                        <p className="mt-3 !text-lg font-semibold !leading-6 text-[color:var(--panel-text)] sm:!text-xl lg:min-h-12 xl:min-h-6">
                            {revamp ? "Restaurantes Plus vendem, em média, " : "Restaurantes iMenu Plus vendem "}<strong className="font-bold text-[#c43700]"><span className="whitespace-nowrap">3 vezes</span> mais</strong>.
                        </p>
                        <p className="mt-2 !text-sm !leading-5 text-[color:var(--panel-muted)] lg:min-h-15 xl:min-h-10">Venda mais, conquiste clientes que voltam a comprar e economize tempo com automações e inteligência artificial.</p>
                        <div className="mt-auto flex items-baseline gap-2 pt-4">
                            <strong className="!text-[28px] font-bold !leading-9 tracking-tight text-[color:var(--panel-text)]">{IA_PLUS_PRICE_LABEL}</strong>
                            <span className="text-xs text-[color:var(--panel-muted)]">/mês</span>
                        </div>
                        <Button className="mt-3 w-full !min-h-10 !text-sm" onClick={() => router.push("/painel/planos?plus=1")} rightIcon={<PanelIcon icon={ArrowRight} iconSize={16} aria-hidden="true" />}>Quero iMenu Plus</Button>
                        </div>
                        <div className="p-5 sm:p-6 lg:self-start lg:rounded-b-[10px] lg:border lg:border-t-0 lg:border-[#e2e5e9] lg:bg-white">
                            <p className="mb-4 text-sm font-semibold text-[color:var(--panel-text)]">
                                {revamp ? "Tudo do iMenu grátis e mais" : "Tudo do iMenu, mais:"}
                            </p>
                            {revamp ? <PlanDetails items={IA_PLUS_BENEFITS} /> : <Benefits items={IA_PLUS_BENEFITS} />}
                            <Bonuses expandable={revamp} />
                        </div>
                    </Card>
                </div>
            </div>
        </section>
    );
}

function Benefits({ items }: { items: ReadonlyArray<(typeof IA_PLUS_BENEFITS)[number]> }) {
    return (
        <ul className="grid gap-2.5">
            {items.map((benefit) => {
                const Icon = benefit.icon;
                return (
                    <li key={benefit.title} className="flex min-w-0 items-start gap-3 border-b border-[var(--panel-border)] pb-3 last:border-b-0 last:pb-0">
                        <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-brand/10 text-[#c43700]"><PanelIcon icon={Icon} iconSize={18} aria-hidden="true" /></span>
                        <div>
                            <strong className="text-sm font-semibold text-[color:var(--panel-text)]">{benefit.title}</strong>
                            <p className="mt-0.5 !text-xs !leading-5 text-[color:var(--panel-muted)]">{benefit.description}</p>
                        </div>
                    </li>
                );
            })}
        </ul>
    );
}

type PlanItem = (typeof IA_PLUS_BENEFITS)[number] | (typeof IA_PLUS_BONUSES)[number];

function PlanDetails({ items }: { items: readonly PlanItem[] }) {
    return <div className="grid items-start gap-x-4 gap-y-2 sm:grid-cols-2">
        {items.map(item => (
            <CollapsibleSection key={item.id} title={item.title} compactHeader chevronSize="sm"
                icon={<PanelIcon icon={item.icon} iconSize={18} className="text-brand" />}
                titleClassName="text-sm font-medium leading-5"
                className="[&>div:first-child]:gap-1 [&_button]:gap-2 [&_button>span:first-child]:w-5">
                <p className="pb-1 text-sm leading-5 text-[color:var(--panel-muted)] sm:-ml-6">{item.description}</p>
            </CollapsibleSection>
        ))}
    </div>;
}

function Bonuses({ expandable = false }: { expandable?: boolean }) {
    return (
        <div className="mt-5 rounded-[10px] bg-[var(--panel-background)] p-4">
            <p className="mb-3 text-sm font-semibold text-[color:var(--panel-text)]">+{IA_PLUS_BONUSES.length} Bônus no Plus</p>
            {expandable ? <PlanDetails items={IA_PLUS_BONUSES} /> : <ul className="grid gap-x-5 gap-y-3 sm:grid-cols-2">
                {IA_PLUS_BONUSES.map((bonus) => {
                    const Icon = bonus.icon;
                    return (
                        <li key={bonus.title} className="flex items-start gap-2.5 text-xs leading-5 text-[color:var(--panel-text)]">
                            <PanelIcon icon={Icon} iconSize={17} aria-hidden="true" className="mt-0.5 shrink-0 text-brand" />
                            <span>{bonus.title}</span>
                        </li>
                    );
                })}
            </ul>}
        </div>
    );
}
