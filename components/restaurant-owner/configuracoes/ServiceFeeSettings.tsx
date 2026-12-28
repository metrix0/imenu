"use client";

import { useState } from "react";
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
        setSettings(next);
        save.schedule(next);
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
            <div className="space-y-3 border-t border-gray-200 panel-border-standard pt-4">
                <h3 className="text-sm panel-type-sm font-medium panel-text-primary">Opções para o cliente</h3>
                <ul aria-label="Opções para o cliente" className="flex flex-wrap items-center gap-2 text-sm panel-type-sm panel-text-primary">
                    <li className="inline-flex min-h-8 items-center rounded-lg bg-gray-50 panel-bg-canvas px-3">Nenhum</li>
                    {settings.percentages.map(value => (
                        <li key={value} className="inline-flex min-h-8 items-center gap-1 rounded-lg bg-gray-50 panel-bg-canvas pl-3 pr-0.5">
                            {value.toLocaleString("pt-BR")}%
                            <TextButton aria-label={`Remover ${value.toLocaleString("pt-BR")}%`}
                                className="size-7 justify-center"
                                onClick={() => update({ ...settings, percentages: settings.percentages.filter(entry => entry !== value) })}>
                                <PanelIcon icon={X} iconSize={14} aria-hidden="true" />
                            </TextButton>
                        </li>
                    ))}
                </ul>
                {adding ? (
                    <form className="flex flex-wrap items-center gap-2" onSubmit={event => {
                        event.preventDefault();
                        if (!canAdd) return;
                        update({ ...settings, percentages: [...settings.percentages, percentage].sort((a, b) => a - b) });
                        closeRateEditor();
                    }}>
                        <div className="min-w-32 max-w-44 flex-1">
                            <Input aria-label="Nova opção" inputMode="decimal" placeholder="Exemplo 12,5%" autoFocus
                                value={draft} onChange={event => setDraft(event.target.value)} />
                        </div>
                        <Button type="submit" variant="secondary" size="field" disabled={!canAdd}>Adicionar</Button>
                        <TextButton className="min-h-11 px-2 text-sm panel-type-sm" onClick={closeRateEditor}>Cancelar</TextButton>
                    </form>
                ) : (
                    <TextButton className="min-h-8 text-sm panel-type-sm font-medium"
                        leftIcon={<PanelIcon icon={Plus} iconSize={16} aria-hidden="true" />}
                        onClick={() => setAdding(true)}>Adicionar opção</TextButton>
                )}
            </div>
        </div>
    </ConfigurationCard>;
}
