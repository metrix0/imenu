"use client";

import { useState } from "react";
import Modal, { useModalExitSnapshot } from "@/components/ui/Modal";
import Button from "@/components/ui/Button";
import Card from "@/components/ui/Card";
import ConfigurationCard from "@/components/ui/ConfigurationCard";
import SaveStatus from "@/components/ui/SaveStatus";
import { PanelIcon, iconVariants } from "@/components/ui/PanelIcon";
import { icons } from "@/lib/utils/fontawesome";
import { supabase } from "@/lib/database/supabaseClient";
import { useAutoSave } from "@/lib/utils/useAutoSave";
import { useCreationStore, useRestaurantPlus } from "@/lib/stores/restaurant-owner/creationStore";
import { useSalesStore } from "@/lib/stores/restaurant-owner/iaVendasStore";
import IaPlusSalesModal from "@/components/restaurant-owner/ia-vendas/IaPlusSalesModal";
import type { MenuItemSettingsUpdate, MenuItemType } from "./MenuItemRow";
import ItemMediaSettings from "./ItemMediaSettings";
import AvailabilityScheduleEditor, { useAvailabilityScheduleEditor } from "./AvailabilityScheduleEditor";
import type { CategorySchedule } from "@/lib/menu/categorySchedule";
import { Check as LucideCheck, Link as LucideLink } from "lucide-react";

type Availability = {
    available_for_delivery: boolean;
    available_for_salao: boolean;
    availability_schedule: CategorySchedule;
};

export default function ItemSettingsModal({ item, restaurantId, open, onClose, onUpdated, onOpenComplements }: {
    item: MenuItemType;
    restaurantId: string;
    open: boolean;
    onClose: () => void;
    onUpdated: (item: MenuItemSettingsUpdate) => void;
    onOpenComplements?: () => void;
}) {
    const restaurantSlug = useCreationStore(state => state.restaurantSlug);
    const setRestaurantSlug = useCreationStore(state => state.setRestaurantSlug);
    const [availability, setAvailability] = useState<Availability>({
        available_for_delivery: item.available_for_delivery !== false,
        available_for_salao: item.available_for_salao !== false,
        availability_schedule: item.availability_schedule ?? null,
    });
    const [mediaBusy, setMediaBusy] = useState(false);
    const plusActive = useRestaurantPlus(restaurantId);
    const [plusSalesOpen, setPlusSalesOpen] = useState(false);
    const plusSalesPresent = useModalExitSnapshot(plusSalesOpen, plusSalesOpen);
    const [copied, setCopied] = useState(false);
    const [copyError, setCopyError] = useState("");
    const save = useAutoSave<Availability>(`${restaurantId}:${item.id}`, async value => {
        const { data, error } = await supabase.from("items").update(value)
            .eq("id", item.id).eq("restaurant_id", restaurantId)
            .select("available_for_delivery, available_for_salao, availability_schedule").single();
        if (error || !data) throw new Error("Não foi possível salvar a disponibilidade.");
        onUpdated({ id: item.id, ...data });
    });
    const updateAvailability = (change: Partial<Availability>) => {
        const next = { ...availability, ...change };
        setAvailability(next);
        save.schedule(next);
    };
    const scheduleEditor = useAvailabilityScheduleEditor(item.availability_schedule, schedule => {
        updateAvailability({ availability_schedule: schedule });
    });
    const copyLink = async () => {
        setCopyError("");
        try {
            let slug = restaurantSlug;
            if (!slug) {
                const { data, error } = await supabase.from("restaurants").select("url_slug").eq("id", restaurantId).single();
                if (error || !data?.url_slug) throw new Error("Não foi possível copiar o link.");
                slug = String(data.url_slug);
                setRestaurantSlug(slug);
            }
            await navigator.clipboard.writeText(`imenuapp.com.br/${slug}/?p=${item.id}`);
            setCopied(true);
            window.setTimeout(() => setCopied(false), 2000);
        } catch {
            setCopyError("Não foi possível copiar o link.");
        }
    };

    const isBusy = mediaBusy || save.status === "saving";

    return <>
        <SaveStatus status={scheduleEditor.scheduleError && save.status !== "saving" ? "error" : save.status} />
        <Modal height={680} open={open} onClose={() => { if (!isBusy && !plusSalesOpen) onClose(); }} className="!overflow-hidden" bodyClassName="flex min-h-0 flex-col !overflow-hidden" showCloseButton>
            <div className="min-h-0 flex-1 space-y-5 overflow-y-auto p-6 [scrollbar-gutter:stable]">
                <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2 pr-10">
                    <div className="min-w-0 flex-[1_1_7.5rem] md:flex md:flex-wrap md:items-baseline md:gap-x-2 md:gap-y-1">
                        <h2 className="md:!pr-0 text-xl panel-type-xl font-semibold panel-weight-medium text-gray-900 panel-text-primary">Configurações do item</h2>
                        <p className="mt-1 min-w-0 break-words text-sm panel-type-sm text-gray-500 panel-text-secondary md:mt-0">{item.name}</p>
                    </div>
                </div>
                <ItemMediaSettings item={item} restaurantId={restaurantId} onUpdated={onUpdated} onBusyChange={setMediaBusy}
                    plusActive={plusActive} onOpenPlus={() => setPlusSalesOpen(true)} />
                <section className="space-y-2">
                    <h3 className="text-sm panel-type-sm font-medium text-gray-900 panel-text-primary">Disponibilidade</h3>
                    <div className="grid gap-2 md:grid-cols-2">
                        <Card className="min-w-0 !p-3">
                            <ConfigurationCard embedded compact
                                title="Disponível para delivery"
                                ariaLabel="Disponível para delivery"
                                checked={availability.available_for_delivery}
                                onChange={(checked) => updateAvailability({ available_for_delivery: checked })}
                                className="text-sm panel-type-sm"
                            />
                        </Card>
                        <Card className="min-w-0 !p-3">
                            <ConfigurationCard embedded compact
                                title="Disponível para salão"
                                ariaLabel="Disponível para salão"
                                checked={availability.available_for_salao}
                                onChange={(checked) => updateAvailability({ available_for_salao: checked })}
                                className="text-sm panel-type-sm"
                            />
                        </Card>
                    </div>
                    <AvailabilityScheduleEditor editor={scheduleEditor} subject="do item" />
                </section>
                {save.error && <p role="alert" className="text-sm panel-type-sm text-red-600">{save.error}</p>}
                <p className="text-sm panel-type-sm text-gray-500 panel-text-secondary">
                    Quer adicionar opções ao produto?{" "}
                    <button type="button" disabled={isBusy} onClick={() => { onClose(); onOpenComplements?.(); }} className="cursor-pointer font-medium text-brand panel-accent hover:underline disabled:opacity-50">Acesse Complementos.</button>
                </p>
            </div>
            <div className="shrink-0 border-t border-gray-200 panel-border-standard px-6 py-4">
                {copyError && <p role="alert" className="mb-2 text-sm panel-type-sm text-red-600">{copyError}</p>}
                <div className="flex flex-wrap items-center justify-between gap-2">
                    <Button variant="secondary" onClick={() => void copyLink()} className="shrink-0 gap-2 whitespace-nowrap" leftIcon={<PanelIcon icon={copied ? iconVariants(LucideCheck, icons.faCheck) : iconVariants(LucideLink, icons.faLink)} />}>
                        {copied ? "Link copiado" : "Copiar link do item"}
                    </Button>
                    <Button onClick={onClose} disabled={isBusy || plusSalesOpen}>Concluir</Button>
                </div>
            </div>
        </Modal>
        {plusSalesPresent && <IaPlusSalesModal
            open={plusSalesOpen}
            onClose={() => setPlusSalesOpen(false)}
            restaurantId={restaurantId}
            contextFeature="menu_media"
            contextMessage="Com o iMenu Plus, você pode adicionar mais de uma foto e um vídeo aos itens do cardápio."
            onPaid={async () => {
                setPlusSalesOpen(false);
                await useSalesStore.getState().refreshPlus(restaurantId);
            }}
        />}
    </>;
}
