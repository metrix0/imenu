"use client";

import { useState } from "react";
import { X } from "lucide-react";
import Button from "@/components/ui/Button";
import ConfigurationCard from "@/components/ui/ConfigurationCard";
import Input from "@/components/ui/Input";
import { PanelIcon } from "@/components/ui/PanelIcon";
import SaveStatus from "@/components/ui/SaveStatus";
import { supabase } from "@/lib/database/supabaseClient";
import {
    isServiceFeePercentage, readServiceFeeConfiguration, SERVICE_FEE_CHANNELS,
    type ServiceFeeConfiguration as Settings,
} from "@/lib/menu/serviceFee";
import { useAutoSave } from "@/lib/utils/useAutoSave";

export default function ServiceFeeSettings({ restaurantId, initialValue }: { restaurantId: string; initialValue: unknown }) {
    const [settings, setSettings] = useState(() => readServiceFeeConfiguration(initialValue));
    const [expanded, setExpanded] = useState(false);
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
        setSettings(next);
        save.schedule(next);
    };
    const percentage = Number(draft.trim().replace(",", "."));
    const canAdd = /^\d+(?:[.,]\d{1,2})?$/.test(draft.trim()) &&
        isServiceFeePercentage(percentage) && !settings.percentages.includes(percentage);

    return <ConfigurationCard title="Taxa de serviço"
        description="Ofereça percentuais opcionais nos cardápios selecionados."
        checked={settings.enabled}
        onChange={enabled => {
            update({ ...settings, enabled });
            if (!enabled) setExpanded(false);
        }}
        collapse={{ open: expanded, onOpenChange: setExpanded }}
        footer={<SaveStatus status={save.status} />}>
        <div className="space-y-4">
            <fieldset>
                <legend className="mb-2 text-sm font-medium panel-text-primary">Cardápios</legend>
                <div className="flex flex-wrap gap-x-5 gap-y-1">
                    {SERVICE_FEE_CHANNELS.map(({ value, label }) => (
                        <label key={value} className="inline-flex min-h-8 cursor-pointer items-center gap-2 text-sm panel-text-primary">
                            <input type="checkbox" className="size-4 cursor-pointer accent-brand"
                                checked={settings.channels.includes(value)}
                                onChange={event => update({
                                    ...settings,
                                    channels: event.target.checked
                                        ? [...settings.channels, value]
                                        : settings.channels.filter(channel => channel !== value),
                                })} />
                            {label}
                        </label>
                    ))}
                </div>
            </fieldset>
            <form className="flex items-end gap-2" onSubmit={event => {
                event.preventDefault();
                if (!canAdd) return;
                update({ ...settings, percentages: [...settings.percentages, percentage].sort((a, b) => a - b) });
                setDraft("");
            }}>
                <div className="min-w-0 max-w-44 flex-1">
                    <Input label="Percentual (%)" inputMode="decimal" value={draft}
                        onChange={event => setDraft(event.target.value)} />
                </div>
                <Button type="submit" variant="secondary" size="field" disabled={!canAdd}>Adicionar</Button>
            </form>
            {settings.percentages.length > 0 && <div aria-label="Opções exibidas" className="flex flex-wrap items-center gap-2 text-sm panel-text-primary">
                {settings.percentages.map(value => (
                    <span key={value} className="inline-flex items-center gap-1 rounded-lg border panel-border-standard py-0.5 pl-3 pr-0.5">
                        {value.toLocaleString("pt-BR")}%
                        <button type="button" aria-label={`Remover ${value.toLocaleString("pt-BR")}%`}
                            className="grid size-7 cursor-pointer place-items-center rounded-md hover:bg-gray-100 panel-text-secondary"
                            onClick={() => update({ ...settings, percentages: settings.percentages.filter(entry => entry !== value) })}>
                            <PanelIcon icon={X} iconSize={14} aria-hidden="true" />
                        </button>
                    </span>
                ))}
            </div>}
        </div>
    </ConfigurationCard>;
}
