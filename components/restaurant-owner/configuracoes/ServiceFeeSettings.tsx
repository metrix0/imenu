"use client";

import { useEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { Info, Plus, X } from "lucide-react";
import Badge from "@/components/ui/Badge";
import Button from "@/components/ui/Button";
import { CollapsibleContent, useCollapsible } from "@/components/ui/CollapsibleSection";
import ConfigurationCard from "@/components/ui/ConfigurationCard";
import Dropdown from "@/components/ui/Dropdown";
import Input from "@/components/ui/Input";
import { PanelIcon } from "@/components/ui/PanelIcon";
import SaveStatus from "@/components/ui/SaveStatus";
import SettingsToggle from "@/components/ui/SettingsToggle";
import TextButton from "@/components/ui/TextButton";
import Tooltip from "@/components/ui/Tooltip";
import { supabase } from "@/lib/database/supabaseClient";
import {
    isServiceFeePercentage, readServiceFeeConfiguration, SERVICE_FEE_CHANNELS,
    type ServiceFeeConfiguration as Settings,
} from "@/lib/menu/serviceFee";
import { useAutoSave } from "@/lib/utils/useAutoSave";

export default function ServiceFeeSettings({ restaurantId, initialValue }: { restaurantId: string; initialValue: unknown }) {
    const [settings, setSettings] = useState(() => readServiceFeeConfiguration(initialValue));
    const latestSettings = useRef(settings);
    const optionList = useRef<HTMLUListElement>(null);
    const noneOption = useRef<HTMLLIElement>(null);
    const optionAnimations = useRef<Animation[]>([]);
    const [expanded, setExpanded] = useState(false);
    const editor = useCollapsible();
    const editorTrigger = useRef<HTMLButtonElement>(null);
    const rateInput = useRef<HTMLInputElement>(null);
    const [draft, setDraft] = useState("");
    const save = useAutoSave<Settings>(restaurantId, async value => {
        const { error } = await supabase.from("restaurants")
            .update({ service_fee_settings: value })
            .eq("id", restaurantId)
            .select("id")
            .single();
        if (error) throw new Error(error.message);
    });
    const update = (next: Settings) => {
        latestSettings.current = next;
        setSettings(next);
        save.schedule(next);
    };
    useEffect(() => {
        if (editor.expanded) rateInput.current?.focus({ preventScroll: true });
        else editorTrigger.current?.focus({ preventScroll: true });
    }, [editor.expanded]);
    const animateOptions = (change: () => void) => {
        const list = optionList.current;
        if (!list || window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
            change();
            return;
        }
        const beforeHeight = list.getBoundingClientRect().height;
        const beforePositions = new Map(Array.from(list.children, item => [item, item.getBoundingClientRect()] as const));
        for (const animation of optionAnimations.current) animation.cancel();
        optionAnimations.current = [];
        flushSync(change);
        const afterHeight = list.getBoundingClientRect().height;
        const timing = { duration: 180, easing: "ease-in-out" };
        const items = Array.from(list.children, item => ({ item, bounds: item.getBoundingClientRect() }));
        const wraps = items.some(({ item, bounds }) => {
            const before = beforePositions.get(item);
            return before && Math.abs(before.y - bounds.y) > 8;
        });
        const shiftsInline = !wraps && items.some(({ item, bounds }) => {
            const before = beforePositions.get(item);
            return before && before.x !== bounds.x;
        });
        if (beforeHeight !== afterHeight) optionAnimations.current.push(list.animate([
            { height: `${beforeHeight}px`, overflowY: "clip", overflowX: "clip" },
            { height: `${afterHeight}px`, overflowY: "clip", overflowX: "clip" },
        ], timing));
        for (const { item, bounds } of items) {
            const before = beforePositions.get(item);
            if (!before) {
                const enterTiming: KeyframeAnimationOptions = shiftsInline
                    ? { duration: 100, delay: timing.duration, easing: "ease-out", fill: "backwards" }
                    : timing;
                optionAnimations.current.push(item.animate([{ opacity: 0 }, { opacity: 1 }], enterTiming));
                continue;
            }
            const x = before.x - bounds.x;
            const y = before.y - bounds.y;
            if (wraps && (x || y)) {
                optionAnimations.current.push(item.animate([{ opacity: 0 }, { opacity: 1 }], timing));
            } else if (x) {
                optionAnimations.current.push(item.animate([{ transform: `translateX(${x}px)` }, { transform: "none" }], timing));
            }
        }
    };
    const exitOption = (chip: HTMLLIElement | null, change: () => void) => {
        if (!chip || window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
            animateOptions(change);
            return;
        }
        if (chip.inert) return;
        chip.inert = true;
        const exit = chip.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 120, easing: "ease-out", fill: "forwards" });
        exit.onfinish = () => {
            if (chip.isConnected) animateOptions(change);
        };
    };
    const removeRate = (value: number, chip: HTMLLIElement | null) => {
        exitOption(chip, () => {
            const current = latestSettings.current;
            const percentages = current.percentages.filter(entry => entry !== value);
            update({
                ...current,
                percentages,
                required: current.required && percentages.length > 0,
                defaultPercentage: current.defaultPercentage === value ? 0 : current.defaultPercentage,
            });
        });
    };
    const toggleRequired = (required: boolean) => {
        const change = () => {
            const current = latestSettings.current;
            update({ ...current, required: required && current.percentages.length > 0 });
        };
        if (required) exitOption(noneOption.current, change);
        else animateOptions(change);
    };
    const enteredRate = draft.trim().replace(/\s*%$/, "");
    const percentage = Number(enteredRate.replace(",", "."));
    const canAdd = /^\d+(?:[.,]\d{1,2})?$/.test(enteredRate) &&
        isServiceFeePercentage(percentage) && !settings.percentages.includes(percentage);
    const closeRateEditor = () => {
        editor.setExpanded(false);
    };

    return <ConfigurationCard title="Taxa de serviço"
        description="Configure a taxa de serviço nos cardápios selecionados."
        checked={settings.enabled}
        onChange={enabled => {
            update({ ...settings, enabled });
            setExpanded(enabled);
        }}
        ariaLabel="Ativar taxa de serviço"
        collapse={{ open: expanded, onOpenChange: setExpanded }}
        footer={<SaveStatus status={save.status} />}>
        <div>
            <div className="flex flex-wrap items-center gap-x-6 gap-y-4 py-4">
                {SERVICE_FEE_CHANNELS.map(({ value, label }) => (
                    <SettingsToggle key={value} label={label} checked={settings.channels.includes(value)}
                        onChange={checked => update({
                            ...settings,
                            channels: checked ? [...settings.channels, value] : settings.channels.filter(channel => channel !== value),
                        })} />
                ))}
            </div>
            <div className="pt-4">
                <p role="heading" aria-level={3} className="font-medium panel-text-primary">Opções para o cliente</p>
                <ul ref={optionList} aria-label="Opções para o cliente" className="mt-3 flex flex-wrap items-start gap-2 text-sm panel-type-sm panel-text-primary">
                    {!settings.required && <li ref={noneOption} className="inline-flex min-h-11 items-center rounded-lg bg-gray-50 panel-bg-canvas px-3 md:min-h-10">Nenhuma</li>}
                    {settings.percentages.map(value => (
                        <li key={value} className="inline-flex min-h-11 items-center gap-1 rounded-lg bg-gray-50 panel-bg-canvas pl-3 pr-0.5 md:min-h-10">
                            {value.toLocaleString("pt-BR")}%
                            <TextButton aria-label={`Remover ${value.toLocaleString("pt-BR")}%`}
                                className="size-7 justify-center"
                                onClick={event => removeRate(value, event.currentTarget.closest("li"))}>
                                <PanelIcon icon={X} iconSize={14} aria-hidden="true" />
                            </TextButton>
                        </li>
                    ))}
                    <li key="add-option" role="presentation" className="grid flex-auto grid-cols-[minmax(0,1fr)]">
                        <div inert={editor.expanded} aria-hidden={editor.expanded}
                            className={`col-start-1 row-start-1 self-start justify-self-start ${editor.expanded ? "opacity-0" : "opacity-100 motion-safe:transition-opacity motion-safe:delay-75 motion-safe:duration-100"}`}>
                            <Button {...editor.triggerProps} variant="secondary" leftIcon={<PanelIcon icon={Plus} aria-hidden="true" />}
                                onClick={event => {
                                    editorTrigger.current = event.currentTarget;
                                    setDraft("");
                                    editor.setExpanded(true);
                                }}>Adicionar opção</Button>
                        </div>
                        <CollapsibleContent id={editor.contentId} expanded={editor.expanded}
                            className="@container col-start-1 row-start-1 w-0 min-w-full !grid-rows-[1fr]">
                            <form className="flex items-start gap-2 @max-[230px]:gap-1" onSubmit={event => {
                                event.preventDefault();
                                if (!canAdd) return;
                                animateOptions(() => {
                                    const current = latestSettings.current;
                                    update({ ...current, percentages: [...current.percentages, percentage].sort((a, b) => a - b) });
                                });
                                closeRateEditor();
                            }}>
                                <div className="min-w-0 max-w-44 flex-1">
                                    <Input aria-label="Nova opção" inputMode="decimal" placeholder="10" ref={rateInput}
                                        className="md:!min-h-10 md:!py-[9px] @max-[230px]:!px-1.5" value={draft} onChange={event => setDraft(event.target.value)} />
                                </div>
                                <Button type="submit" variant="primary" size="field" className="shrink-0 md:!min-h-10 md:!py-[9px] @max-[230px]:!px-2" disabled={!canAdd}>Adicionar</Button>
                                <TextButton aria-label="Cancelar" onClick={closeRateEditor}
                                    className="min-h-11 shrink-0 justify-center px-2 text-sm panel-type-sm md:min-h-10 @max-[230px]:w-7 @max-[230px]:px-0">
                                    <span className="@max-[230px]:hidden">Cancelar</span>
                                    <span className="hidden @max-[230px]:inline-flex"><PanelIcon icon={X} aria-hidden="true" /></span>
                                </TextButton>
                            </form>
                        </CollapsibleContent>
                    </li>
                </ul>
                <div className="mt-4 max-w-60">
                    <Dropdown label="Opção padrão para o cliente" value={settings.defaultPercentage}
                        disabled={!settings.percentages.length}
                        options={[
                            { value: 0, label: settings.required ? "Sem pré-seleção" : "Nenhuma" },
                            ...settings.percentages.map(value => ({ value, label: `${value.toLocaleString("pt-BR")}%` })),
                        ]}
                        onChange={event => update({ ...latestSettings.current, defaultPercentage: Number(event.target.value) })} />
                </div>
                <div className="mt-4">
                    <SettingsToggle label="Tornar taxa obrigatória" checked={settings.required}
                        disabled={!settings.percentages.length} onChange={toggleRequired}
                        after={
                            <Tooltip text="O Procon orienta que a taxa de serviço é facultativa. Ao ativar, o cliente fica sem a opção Nenhuma nos cardápios selecionados."
                                size="medium" showOnClick parentClassName="!flex items-center leading-none">
                                <button type="button" aria-label="Por que tornar a taxa obrigatória não é recomendado?"
                                    className="inline-flex shrink-0 cursor-help rounded-full focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand">
                                    <Badge variant="notRecommended" mode="pill" uppercase={false} className="gap-1">
                                        Não recomendado
                                        <PanelIcon icon={Info} aria-hidden="true" />
                                    </Badge>
                                </button>
                            </Tooltip>
                        } />
                </div>
            </div>
        </div>
    </ConfigurationCard>;
}
