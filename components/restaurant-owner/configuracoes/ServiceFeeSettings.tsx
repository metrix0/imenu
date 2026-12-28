"use client";

import { useCallback, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { Plus, X } from "lucide-react";
import Button from "@/components/ui/Button";
import ConfigurationCard from "@/components/ui/ConfigurationCard";
import Input from "@/components/ui/Input";
import { PanelIcon } from "@/components/ui/PanelIcon";
import SaveStatus from "@/components/ui/SaveStatus";
import SettingsToggle from "@/components/ui/SettingsToggle";
import TextButton from "@/components/ui/TextButton";
import { supabase } from "@/lib/database/supabaseClient";
import {
    isServiceFeePercentage, readServiceFeeConfiguration, SERVICE_FEE_CHANNELS,
    type ServiceFeeConfiguration as Settings,
} from "@/lib/menu/serviceFee";
import { useAutoSave } from "@/lib/utils/useAutoSave";

export default function ServiceFeeSettings({ restaurantId, initialValue }: { restaurantId: string; initialValue: unknown }) {
    const [settings, setSettings] = useState(() => readServiceFeeConfiguration(initialValue));
    const latestSettings = useRef(settings);
    const optionAnimations = useRef<Animation[]>([]);
    const [expanded, setExpanded] = useState(false);
    const [adding, setAdding] = useState(false);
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
    const focusRateInput = useCallback((input: HTMLInputElement | null) => {
        if (!input) return;
        input.focus({ preventScroll: true });
        if (!window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
            input.closest("form")?.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 160, easing: "ease-out" });
        }
    }, []);
    const removeRate = (value: number, chip: HTMLLIElement | null) => {
        const remove = () => {
            const current = latestSettings.current;
            update({ ...current, percentages: current.percentages.filter(entry => entry !== value) });
        };
        const list = chip?.parentElement;
        if (!chip || !list || window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
            remove();
            return;
        }
        chip.inert = true;
        const exit = chip.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 120, easing: "ease-out", fill: "forwards" });
        exit.onfinish = () => {
            if (!chip.isConnected) return;
            const beforeHeight = list.getBoundingClientRect().height;
            const beforePositions = Array.from(list.children, item => ({ item, bounds: item.getBoundingClientRect() }));
            for (const animation of optionAnimations.current) animation.cancel();
            flushSync(remove);
            const afterHeight = list.getBoundingClientRect().height;
            const timing = { duration: 180, easing: "ease-in-out" };
            optionAnimations.current = [];
            for (const { item, bounds } of beforePositions) {
                if (item === chip) continue;
                const after = item.getBoundingClientRect();
                const x = bounds.x - after.x;
                const y = bounds.y - after.y;
                if (x || y) optionAnimations.current.push(item.animate([
                    { transform: "translate(" + x + "px, " + y + "px)" }, { transform: "none" },
                ], timing));
            }
            if (beforeHeight !== afterHeight) optionAnimations.current.push(list.animate([
                { height: beforeHeight + "px" }, { height: afterHeight + "px" },
            ], timing));
        };
    };
    const enteredRate = draft.trim().replace(/\s*%$/, "");
    const percentage = Number(enteredRate.replace(",", "."));
    const canAdd = /^\d+(?:[.,]\d{1,2})?$/.test(enteredRate) &&
        isServiceFeePercentage(percentage) && !settings.percentages.includes(percentage);
    const closeRateEditor = () => {
        setAdding(false);
        setDraft("");
    };

    return <ConfigurationCard title="Taxa de serviço"
        description="Ofereça percentuais opcionais nos cardápios selecionados."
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
                <h3 className="text-sm panel-type-sm font-medium panel-text-primary">Opções para o cliente</h3>
                <ul aria-label="Opções para o cliente" className="mt-3 flex flex-wrap content-start items-center gap-2 text-sm panel-type-sm panel-text-primary">
                    <li className="inline-flex min-h-8 items-center rounded-lg bg-gray-50 panel-bg-canvas px-3">Nenhum</li>
                    {settings.percentages.map(value => (
                        <li key={value} className="inline-flex min-h-8 items-center gap-1 rounded-lg bg-gray-50 panel-bg-canvas pl-3 pr-0.5">
                            {value.toLocaleString("pt-BR")}%
                            <TextButton aria-label={`Remover ${value.toLocaleString("pt-BR")}%`}
                                className="size-7 justify-center"
                                onClick={event => removeRate(value, event.currentTarget.closest("li"))}>
                                <PanelIcon icon={X} iconSize={14} aria-hidden="true" />
                            </TextButton>
                        </li>
                    ))}
                </ul>
                <div className="mt-3 flex min-h-11 items-center">
                    {adding ? (
                        <form className="flex min-h-11 w-full items-center gap-2" onSubmit={event => {
                            event.preventDefault();
                            if (!canAdd) return;
                            update({ ...settings, percentages: [...settings.percentages, percentage].sort((a, b) => a - b) });
                            closeRateEditor();
                        }}>
                            <div className="min-w-0 max-w-44 flex-1">
                                <Input aria-label="Nova opção" inputMode="decimal" placeholder="Ex. 12,5%" ref={focusRateInput}
                                    value={draft} onChange={event => setDraft(event.target.value)} />
                            </div>
                            <Button type="submit" variant="secondary" size="field" className="shrink-0" disabled={!canAdd}>Adicionar</Button>
                            <TextButton className="min-h-11 shrink-0 px-2 text-sm panel-type-sm" onClick={closeRateEditor}>Cancelar</TextButton>
                        </form>
                    ) : (
                        <TextButton className="min-h-11 text-sm panel-type-sm font-medium"
                            leftIcon={<PanelIcon icon={Plus} iconSize={16} aria-hidden="true" />}
                            onClick={() => setAdding(true)}>Adicionar opção</TextButton>
                    )}
                </div>
            </div>
        </div>
    </ConfigurationCard>;
}
