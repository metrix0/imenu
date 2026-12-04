"use client";

import { PanelIcon } from "@/components/ui/PanelIcon";

import Image from "next/image";
import Link from "next/link";
import type { MouseEvent, ReactNode } from "react";
import Badge from "@/components/ui/Badge";
import Button from "@/components/ui/Button";
import Tooltip from "@/components/ui/Tooltip";
import { Sparkles, type LucideIcon, Info as LucideInfo, Check as LucideCheck, ArrowRight as LucideArrowRight, Lock as LucideLock } from "lucide-react";


type ProductCardContent = {
    presentation?: "default" | "plans";
    actionLabel?: string;
    name: string;
    logo: string;
    description: ReactNode;
    priceLabel: string;
    originalPriceLabel?: string;
    priceSuffix?: string;
    features: readonly string[];
    featureDetails?: readonly { title: string; description: string; icon?: LucideIcon }[];
    bonuses?: readonly string[];
    bonusDetails?: readonly { title: string; description: string; icon?: LucideIcon }[];
};
type MenuProductCardProps = ProductCardContent & (
    | { variant: "included"; learnMoreLink: { href: string; label: string } }
    | { variant: "addon"; selected?: boolean; active?: boolean; onToggle?: () => void; onLearnMore: () => void; exclusiveSupport?: boolean; cardClickable?: boolean }
);

export default function MenuProductCard(props: MenuProductCardProps) {
    const included = props.variant === "included";
    const active = props.variant === "addon" && props.active === true;
    const selected = props.variant === "addon" && (props.selected === true || active);
    const cardClickable = props.variant === "addon" && props.cardClickable !== false;
    const handleAction = () => {
        if (props.variant !== "addon" || active) return;
        if (props.onToggle) props.onToggle();
        else props.onLearnMore();
    };
    const stopAndHandleAction = (event: MouseEvent<HTMLButtonElement>) => {
        event.stopPropagation();
        handleAction();
    };
    const stopAndLearnMore = (event: MouseEvent<HTMLButtonElement>) => {
        event.stopPropagation();
        if (props.variant === "addon") props.onLearnMore();
    };

    const supportBadge = props.variant === "addon" && props.exclusiveSupport && (
        <div className="ml-2 inline-block align-middle" onClick={(event) => event.stopPropagation()}>
            <Tooltip text="Durante sua assinatura do iMenu Plus, solicite integrações e novas funcionalidades para serem adicionadas em até 3 dias úteis." size="medium" showOnClick>
                <Badge className="cursor-help gap-1.5 whitespace-nowrap">
                    BÔNUS: Atendimento Exclusivo
                    <PanelIcon icon={LucideInfo} className="text-[10px]" />
                </Badge>
            </Tooltip>
        </div>
    );

    if (props.presentation === "plans") {
        if (props.variant === "included") {
            return (
                <article className="plans-included" aria-label={props.name}>
                    <div className="plans-included-copy">
                        <div className="relative h-8 w-28">
                            <Image src={props.logo} alt={props.name} fill sizes="112px" className="object-contain object-left" />
                        </div>
                        <div>
                            <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
                                <h3>{props.name}</h3>
                                <Badge>{props.priceLabel}</Badge>
                            </div>
                            <p className="mt-1 text-sm panel-type-sm text-gray-500 panel-text-secondary">{props.description}</p>
                            <ul className="mt-3 flex flex-wrap gap-x-4 gap-y-2 text-xs panel-type-xs text-gray-600 panel-text-secondary">
                                {props.features.map((feature) => (
                                    <li key={feature} className="flex items-center gap-1.5">
                                        <PanelIcon icon={LucideCheck} className="text-brand panel-accent" />
                                        {feature}
                                    </li>
                                ))}
                            </ul>
                        </div>
                    </div>
                    <div className="plans-included-status">
                        <Badge variant="success">Incluído na sua conta</Badge>
                        <Link href={props.learnMoreLink.href} target="_blank" rel="noreferrer" className="inline-flex items-center gap-2 text-xs panel-type-xs text-gray-500 panel-text-secondary hover:text-brand">
                            {props.learnMoreLink.label}
                            <PanelIcon icon={LucideArrowRight} />
                        </Link>
                    </div>
                </article>
            );
        }

        const planFeatures: NonNullable<ProductCardContent["featureDetails"]> = props.featureDetails ?? props.features.map((title) => ({ title, description: "" }));
        const planBonuses: NonNullable<ProductCardContent["bonusDetails"]> = props.bonusDetails ?? props.bonuses?.map((title) => ({ title, description: "" })) ?? [];

        return (
            <article className="plans-product plans-plus" data-active={active} aria-label={props.name}>
                <div className="plans-plus-header">
                    <div className="plans-plus-identity">
                        <div className="plans-plus-logo">
                            <Image src={props.logo} alt={props.name} fill sizes="96px" className="object-contain object-left" />
                        </div>
                        <div className="plans-plus-intro">
                            <div className="plans-plus-title">
                                <h3>{props.name}</h3>
                            </div>
                            <p className="plans-product-description">{props.description}</p>
                        </div>
                    </div>
                    <div className="plans-plus-status">
                        <Badge variant={active ? "success" : "neutral"}>{active ? "Ativo" : "Disponível"}</Badge>
                        <div className="plans-plus-price">
                            {props.originalPriceLabel && <span className="line-through">{props.originalPriceLabel}</span>}
                            <div>
                                <strong>{props.priceLabel}</strong>
                                <span>{props.priceSuffix ?? "/mês"}</span>
                            </div>
                        </div>
                        <div className="plans-plus-footer">
                            <Button type="button" variant={active ? "secondary" : "primary"} onClick={stopAndLearnMore} className="plans-plus-cta">
                                {props.actionLabel ?? (active ? "Conhecer meu plano" : "Quero iMenu Plus")}
                                <PanelIcon icon={LucideArrowRight} aria-hidden="true" />
                            </Button>
                        </div>
                    </div>
                </div>

                <div className="plans-plus-body">
                    <section className="plans-plus-main" aria-label="Recursos do iMenu Plus">
                        <ul className="plans-plus-feature-list">
                            {planFeatures.map((feature) => {
                                const FeatureIcon = feature.icon ?? Sparkles;
                                return (
                                    <li key={feature.title}>
                                        <FeatureIcon className="plans-plus-feature-icon" size={22} strokeWidth={1.9} aria-hidden="true" />
                                        <div>
                                            <strong>{feature.title}</strong>
                                            {feature.description && <p>{feature.description}</p>}
                                        </div>
                                    </li>
                                );
                            })}
                        </ul>
                    </section>
                    <section className="plans-plus-extras" aria-label="Bônus do iMenu Plus">
                        <div className="plans-plus-section-heading">
                            <h4>+{planBonuses.length} Bônus no Plus</h4>
                        </div>
                        <ul className="plans-plus-bonus-grid">
                            {planBonuses.map((bonus) => {
                                const BonusIcon = bonus.icon ?? Sparkles;
                                return (
                                    <li key={bonus.title} title={bonus.description || undefined}>
                                        <BonusIcon className="plans-plus-bonus-icon" size={21} strokeWidth={1.85} aria-hidden="true" />
                                        <span>{bonus.title}</span>
                                    </li>
                                );
                            })}
                        </ul>
                    </section>
                </div>
            </article>
        );
    }

    return (
        <div
            onClick={cardClickable ? handleAction : undefined}
            data-selected={included ? undefined : selected}
            className={included
                ? "relative flex min-h-[320px] flex-col overflow-hidden rounded-2xl panel-radius-card border panel-control-border border-brand bg-white p-6 shadow-sm panel-surface-shadow ring-2 ring-brand/10"
                : `relative flex min-h-[320px] flex-col overflow-hidden rounded-2xl panel-radius-card border panel-control-border p-6 shadow-sm panel-surface-shadow transition-all duration-200 ${
                    selected
                        ? "border-brand bg-[#fff1ea] ring-2 ring-brand/10"
                        : cardClickable
                            ? "cursor-pointer border-orange-200 bg-white hover:-translate-y-0.5 hover:border-brand/50 hover:shadow-md"
                            : "border-orange-200 bg-white"
                } ${cardClickable && !active && selected ? "cursor-pointer" : ""}`}
        >
            {props.variant === "included" ? (
                <span className="absolute right-4 top-4 inline-flex items-center gap-1.5 rounded-full bg-gray-100 panel-bg-soft px-2.5 py-1 text-xs panel-type-xs font-semibold panel-weight-medium text-gray-600 panel-text-secondary">
                    <PanelIcon icon={LucideLock} />
                    <span className="sm:hidden">Grátis</span>
                    <span className="hidden sm:inline">Obrigatório Grátis</span>
                </span>
            ) : (
                <button
                    type="button"
                    aria-label={active ? `${props.name} ativo` : !props.onToggle ? `Conhecer ${props.name}` : selected ? `Remover ${props.name}` : `Selecionar ${props.name}`}
                    aria-pressed={props.onToggle ? selected : undefined}
                    disabled={active}
                    onClick={stopAndHandleAction}
                    className={`absolute right-4 top-4 flex h-7 w-7 items-center justify-center rounded-lg panel-radius-card border panel-control-border transition-all ${
                        selected ? "border-brand bg-brand panel-primary-action text-white shadow-sm panel-surface-shadow" : "cursor-pointer border-brand/30 bg-white text-transparent hover:border-brand"
                    } ${active ? "cursor-default" : "cursor-pointer"}`}
                >
                    <PanelIcon icon={LucideCheck} className="text-xs panel-type-xs" />
                </button>
            )}

            <div className={included ? "relative h-12 w-40" : "relative h-12 w-40 max-w-[75%]"}>
                <Image src={props.logo} alt={props.name} fill sizes="160px" className="object-contain object-left" />
            </div>
            <h3 className="mt-6 text-xl panel-type-xl font-bold panel-weight-medium text-gray-900 panel-text-primary">{props.name}</h3>
            {included ? (
                <p className="mt-2 text-sm panel-type-sm leading-relaxed text-gray-600 panel-text-secondary">{props.description}</p>
            ) : (
                <div className="mt-2 text-sm panel-type-sm leading-relaxed text-gray-600 panel-text-secondary">
                    {props.description}
                    {supportBadge}
                </div>
            )}

            {included ? (
                <p className="mt-5 text-sm panel-type-sm font-bold panel-weight-medium text-brand panel-accent">{props.priceLabel}</p>
            ) : (
                <div className="mt-5 flex items-end gap-1 text-gray-900 panel-text-primary">
                    <span className="text-2xl panel-type-2xl font-bold panel-weight-medium">{props.priceLabel}</span>
                    <span className="pb-0.5 text-xs panel-type-xs text-gray-500 panel-text-secondary">{props.priceSuffix ?? "/mês"}</span>
                </div>
            )}
            <ul className={included ? "mt-3 flex flex-wrap gap-x-4 gap-y-2 text-sm panel-type-sm text-gray-700" : "mt-4 flex min-w-0 flex-wrap gap-x-4 gap-y-2 text-sm panel-type-sm text-gray-700"}>
                {props.features.map((feature) => (
                    <li key={feature} className={included ? "flex items-center gap-2" : "flex min-w-0 items-center gap-1.5"}>
                        <PanelIcon icon={LucideCheck} className={included ? "text-xs panel-type-xs text-brand panel-accent" : "shrink-0 text-xs panel-type-xs text-brand panel-accent"} />
                        {included ? feature : <span title={feature}>{feature}</span>}
                    </li>
                ))}
            </ul>

            {props.bonuses?.length ? <div className="mt-4"><h4 className="text-sm panel-type-sm font-semibold panel-weight-medium text-gray-900 panel-text-primary"><Badge>Bônus</Badge></h4><ul className="mt-2 space-y-2 text-sm panel-type-sm text-gray-600 panel-text-secondary">{props.bonuses.map((bonus) => <li key={bonus} className="flex items-center gap-2"><PanelIcon icon={LucideCheck} className="text-xs panel-type-xs text-brand panel-accent" /><span>{bonus}</span></li>)}</ul></div> : null}
            <div className="mt-auto flex flex-col gap-4 pt-7">
                {props.variant === "included" ? <>
                    <div className="flex items-center gap-2 text-sm panel-type-sm font-semibold panel-weight-medium text-brand panel-accent">
                        <span className="flex h-5 w-5 items-center justify-center rounded-full bg-brand panel-primary-action text-[10px] text-white"><PanelIcon icon={LucideCheck} /></span>
                        Incluído na sua conta
                    </div>
                    <Link href={props.learnMoreLink.href} target="_blank" rel="noreferrer" className="inline-flex w-fit cursor-pointer items-center gap-2 text-sm panel-type-sm font-semibold panel-weight-medium text-gray-700 transition-colors hover:text-brand">
                        {props.learnMoreLink.label}
                        <PanelIcon icon={LucideArrowRight} className="text-xs panel-type-xs" />
                    </Link>
                </> : <>
                    {active && <div className="flex items-center gap-2 text-sm panel-type-sm font-semibold panel-weight-medium text-green-700">
                        <span className="flex h-5 w-5 items-center justify-center rounded-full bg-green-600 text-[10px] text-white"><PanelIcon icon={LucideCheck} /></span>
                        Sistema ativo
                    </div>}
                    <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                        <button type="button" onClick={stopAndLearnMore} className="w-fit cursor-pointer text-left text-sm panel-type-sm font-semibold panel-weight-medium text-gray-700 transition-colors hover:text-brand xl:whitespace-nowrap">
                            Ver tudo que o sistema faz
                        </button>
                        {!active && <button type="button" onClick={stopAndHandleAction} className="inline-flex cursor-pointer items-center justify-center gap-2 rounded-lg panel-radius-card bg-brand panel-primary-action px-4 py-2.5 text-sm panel-type-sm font-semibold panel-weight-medium text-white transition-colors hover:bg-dark-brand xl:whitespace-nowrap">
                            {selected ? "Selecionado" : props.onToggle ? "Adicionar ao meu iMenu" : "Saiba mais"}
                            <PanelIcon icon={selected ? LucideCheck : LucideArrowRight} className="text-xs panel-type-xs" />
                        </button>}
                    </div>
                </>}
            </div>
        </div>
    );
}
