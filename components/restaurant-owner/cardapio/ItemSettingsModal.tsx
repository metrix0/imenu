"use client";

import { useEffect, useRef, useState } from "react";
import Modal, { useModalExitSnapshot } from "@/components/ui/Modal";
import ConfirmModal from "@/components/ui/ConfirmModal";
import Button from "@/components/ui/Button";
import Badge from "@/components/ui/Badge";
import CollapsibleSection from "@/components/ui/CollapsibleSection";
import ListLoader from "@/components/ui/ListLoader";
import TextButton from "@/components/ui/TextButton";
import SettingsToggle from "@/components/ui/SettingsToggle";
import SaveStatus from "@/components/ui/SaveStatus";
import { PanelIcon, iconVariants } from "@/components/ui/PanelIcon";
import { icons } from "@/lib/utils/fontawesome";
import { supabase } from "@/lib/database/supabaseClient";
import { useAutoSave } from "@/lib/utils/useAutoSave";
import { useCreationStore, useRestaurantPlus } from "@/lib/stores/restaurant-owner/creationStore";
import { useSalesStore } from "@/lib/stores/restaurant-owner/iaVendasStore";
import IaPlusSalesModal from "@/components/restaurant-owner/ia-vendas/IaPlusSalesModal";
import FiscalTaxFields from "@/components/restaurant-owner/configuracoes/FiscalTaxFields";
import { nfceRequest } from "@/components/restaurant-owner/pedidos/NfceHistory";
import type { FiscalTax } from "@/lib/nfce/sefaz";
import type { MenuItemSettingsUpdate, MenuItemType } from "./MenuItemRow";
import ItemMediaSettings from "./ItemMediaSettings";
import AvailabilityScheduleEditor, { useAvailabilityScheduleEditor } from "./AvailabilityScheduleEditor";
import type { CategorySchedule } from "@/lib/menu/categorySchedule";
import { Check as LucideCheck, Link as LucideLink, Copy as LucideCopy } from "lucide-react";

type Availability = {
    available_for_delivery: boolean;
    available_for_salao: boolean;
    availability_schedule: CategorySchedule;
};

const emptyTax: FiscalTax = { ncm: "", cfop: "", csosn: "", origin: "", cest: "" };
type ItemTaxes = { defaultTax: FiscalTax; tax: FiscalTax | null };

export default function ItemSettingsModal({ item, restaurantId, open, onClose, onUpdated, onOpenComplements, onDuplicate }: {
    item: MenuItemType;
    restaurantId: string;
    open: boolean;
    onClose: () => void;
    onUpdated: (item: MenuItemSettingsUpdate) => void;
    onOpenComplements?: () => void;
    onDuplicate?: () => void;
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
    const [plusFeature, setPlusFeature] = useState<"nfce" | "menu_media">("menu_media");
    const [plusSalesOpen, setPlusSalesOpen] = useState(false);
    const plusSalesPresent = useModalExitSnapshot(plusSalesOpen, plusSalesOpen);
    const [copied, setCopied] = useState(false);
    const [copyError, setCopyError] = useState("");
    const [taxOpen, setTaxOpen] = useState(false);
    const [taxData, setTaxData] = useState<ItemTaxes | null>(null);
    const savedTaxes = useRef<ItemTaxes | null>(null);
    const [discardTax, setDiscardTax] = useState(false);
    const [taxError, setTaxError] = useState("");
    const tax = taxData?.tax ?? taxData?.defaultTax ?? emptyTax;
    useEffect(() => {
        if (!taxOpen || !plusActive || taxData) return;
        const controller = new AbortController();
        setTaxError("");
        void nfceRequest(restaurantId, { action: "item-tax", item: item.id }, { signal: controller.signal })
            .then(response => response.json())
            .then(data => {
                if (controller.signal.aborted) return;
                savedTaxes.current = data;
                setTaxData(data);
            })
            .catch(error => { if (!controller.signal.aborted) setTaxError(error.message); });
        return () => controller.abort();
    }, [taxOpen, plusActive, restaurantId, item.id, taxData]);
    const saveTax = useAutoSave<FiscalTax | null>(`${restaurantId}:${item.id}`, async tax => {
        const response = await nfceRequest(restaurantId, { action: "item-tax", item: item.id }, {
            method: "POST", headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ tax, previous: savedTaxes.current }),
        });
        const saved: ItemTaxes = await response.json();
        savedTaxes.current = saved;
        // Keep typing responsive while a previous write is in flight.
        setTaxData(current => current?.tax === tax ? saved : current);
    });
    const updateTax = (tax: FiscalTax | null) => {
        if (!taxData || !plusActive) return;
        setTaxData({ ...taxData, tax });
        saveTax.schedule(tax);
    };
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

    const isBusy = mediaBusy || save.status === "saving" || saveTax.status === "saving";
    const requestClose = () => {
        if (isBusy || plusSalesOpen || (discardTax && saveTax.error)) return;
        if (saveTax.error) setDiscardTax(true);
        else onClose();
    };

    return <>
        <SaveStatus status={scheduleEditor.scheduleError && save.status !== "saving" ? "error" : save.status} />
        <SaveStatus status={saveTax.status} />
        <Modal height={680} open={open} onClose={requestClose} className="!overflow-hidden" bodyClassName="flex min-h-0 flex-col !overflow-hidden" showCloseButton>
            <div className="min-h-0 flex-1 space-y-5 overflow-y-auto p-6 [scrollbar-gutter:stable]">
                <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2 pr-10">
                    <div className="min-w-0 flex-[1_1_7.5rem] md:flex md:flex-wrap md:items-baseline md:gap-x-2 md:gap-y-1">
                        <h2 className="md:!pr-0 text-xl panel-type-xl font-semibold panel-weight-medium text-gray-900 panel-text-primary">Configurações<span className="max-[375px]:hidden"> do item</span></h2>
                        <p className="mt-1 min-w-0 break-words text-sm panel-type-sm text-gray-500 panel-text-secondary md:mt-0">{item.name}</p>
                    </div>
                </div>
                {onDuplicate && <div>
                    <Button variant="secondary" disabled={isBusy || plusSalesOpen || !!saveTax.error} onClick={() => { onClose(); onDuplicate(); }} leftIcon={<PanelIcon icon={iconVariants(LucideCopy, icons.faCopy)} />}>Duplicar item</Button>
                </div>}
                <ItemMediaSettings item={item} restaurantId={restaurantId} onUpdated={onUpdated} onBusyChange={setMediaBusy}
                    plusActive={plusActive} onOpenPlus={() => { setPlusFeature("menu_media"); setPlusSalesOpen(true); }} />
                <section className="space-y-2">
                    <h3 className="text-sm panel-type-sm font-medium text-gray-900 panel-text-primary">Disponibilidade</h3>
                    <div className="flex flex-wrap items-center gap-x-6 gap-y-3">
                        <SettingsToggle label="Disponível para delivery" checked={availability.available_for_delivery}
                            onChange={(checked) => updateAvailability({ available_for_delivery: checked })} />
                        <SettingsToggle label="Disponível para salão" checked={availability.available_for_salao}
                            onChange={(checked) => updateAvailability({ available_for_salao: checked })} />
                    </div>
                    <AvailabilityScheduleEditor editor={scheduleEditor} subject="do item" />
                </section>
                {save.error && <p role="alert" className="text-sm panel-type-sm text-red-600">{save.error}</p>}
                <CollapsibleSection title="Códigos fiscais" inlineChevron compactHeader chevronSize="md"
                    titleBadge={plusActive === false ? <Badge variant="orange">iMenu Plus</Badge> : undefined}
                    open={taxOpen && plusActive === true}
                    onOpenChange={expanded => {
                        if (plusActive === false) {
                            setPlusFeature("nfce");
                            setPlusSalesOpen(true);
                        } else setTaxOpen(expanded);
                    }}>
                    {taxError ? <p role="alert" className="text-sm panel-type-sm text-red-600">{taxError}</p>
                        : <div className="relative" aria-busy={!taxData}>
                            {!taxData && <div className="absolute inset-0"><ListLoader lines={5} /></div>}
                            <fieldset disabled={!taxData || !plusActive} className="min-w-0 space-y-3 disabled:invisible">
                                <FiscalTaxFields includeCest tax={tax}
                                    setTax={(field, value) => updateTax({ ...tax, [field]: value })} />
                                <TextButton disabled={!taxData?.tax} onClick={() => updateTax(null)}
                                    className="text-sm panel-type-sm enabled:text-brand disabled:opacity-100">
                                    {taxData?.tax ? "Restaurar padrão da loja" : "Padrão da loja"}
                                </TextButton>
                            </fieldset>
                        </div>}
                </CollapsibleSection>
                {saveTax.error && <p role="alert" className="text-sm panel-type-sm text-red-600">{saveTax.error}</p>}
                <p className="text-sm panel-type-sm text-gray-500 panel-text-secondary">
                    Quer adicionar opções ao produto?{" "}
                    <button type="button" disabled={isBusy || !!saveTax.error} onClick={() => { onClose(); onOpenComplements?.(); }} className="cursor-pointer font-medium text-brand panel-accent hover:underline disabled:opacity-50">Acesse Complementos.</button>
                </p>
            </div>
            <div className="shrink-0 border-t border-gray-200 panel-border-standard px-6 py-4">
                {copyError && <p role="alert" className="mb-2 text-sm panel-type-sm text-red-600">{copyError}</p>}
                <div className="flex flex-wrap items-center justify-between gap-2">
                    <Button variant="secondary" onClick={() => void copyLink()} className="shrink-0 gap-2 whitespace-nowrap" leftIcon={<PanelIcon icon={copied ? iconVariants(LucideCheck, icons.faCheck) : iconVariants(LucideLink, icons.faLink)} />}>
                        {copied ? "Link copiado" : <span>Copiar link<span className="max-[375px]:hidden"> do item</span></span>}
                    </Button>
                    <Button onClick={requestClose} disabled={isBusy || plusSalesOpen || !!saveTax.error}>Concluir</Button>
                </div>
            </div>
        </Modal>
        <ConfirmModal open={discardTax && !!saveTax.error} onClose={() => setDiscardTax(false)}
            title="Descartar alterações fiscais?" description="Os códigos fiscais deste item não foram salvos."
            cancelLabel="Continuar editando" confirmLabel="Descartar" onConfirm={() => {
                setDiscardTax(false);
                saveTax.reset();
                setTaxData(savedTaxes.current);
                onClose();
            }} />
        {plusSalesPresent && <IaPlusSalesModal
            open={plusSalesOpen}
            onClose={() => setPlusSalesOpen(false)}
            restaurantId={restaurantId}
            contextFeature={plusFeature}
            contextMessage={plusFeature === "nfce" ? "Com o iMenu Plus, configure os códigos fiscais de cada item e exporte os dados em Excel."
                : "Com o iMenu Plus, você pode adicionar mais de uma foto e um vídeo aos itens do cardápio."}
            onPaid={async () => {
                setPlusSalesOpen(false);
                await useSalesStore.getState().refreshPlus(restaurantId);
            }}
        />}
    </>;
}
