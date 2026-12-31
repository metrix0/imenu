"use client";

import { useState } from "react";
import { Download } from "lucide-react";
import IaPlusSalesModal from "@/components/restaurant-owner/ia-vendas/IaPlusSalesModal";
import Button from "@/components/ui/Button";
import DateRangePicker from "@/components/ui/DateRangePicker";
import Dropdown from "@/components/ui/Dropdown";
import Modal from "@/components/ui/Modal";
import { PanelIcon } from "@/components/ui/PanelIcon";
import Tooltip from "@/components/ui/Tooltip";
import { supabase } from "@/lib/database/supabaseClient";
import { useRestaurantPlus } from "@/lib/stores/restaurant-owner/creationStore";
import { useSalesStore } from "@/lib/stores/restaurant-owner/iaVendasStore";
import type { DateRange } from "@/lib/utils/dateRange";

const statuses = [
    { value: "all", label: "Todas as situações" },
    { value: "done", label: "Concluídos" },
    { value: "canceled", label: "Cancelados" },
];

export default function OrdersExportButton({ restaurantId, currentRange, variant = "primary" }: {
    restaurantId: string;
    currentRange: DateRange;
    variant?: "primary" | "secondary";
}) {
    const plus = useRestaurantPlus(restaurantId);
    const [open, setOpen] = useState(false);
    const [upgradeRequired, setUpgradeRequired] = useState(false);
    const [range, setRange] = useState(currentRange);
    const [status, setStatus] = useState("all");
    const [includeItems, setIncludeItems] = useState(true);
    const [includeCustomer, setIncludeCustomer] = useState(false);
    const [downloading, setDownloading] = useState(false);
    const [error, setError] = useState("");
    const showOffer = plus === false || upgradeRequired;

    const openExport = () => {
        setRange(currentRange);
        setStatus("all");
        setIncludeItems(true);
        setIncludeCustomer(false);
        setUpgradeRequired(false);
        setError("");
        setOpen(true);
    };

    const download = async () => {
        setDownloading(true);
        setError("");
        try {
            const { data: { session } } = await supabase.auth.getSession();
            if (!session?.access_token) throw new Error("Sua sessão expirou. Entre novamente.");

            const params = new URLSearchParams({ from: range.startDate, to: range.endDate, status });
            if (includeItems) params.set("items", "1");
            if (includeCustomer) params.set("customer", "1");
            const response = await fetch(`/api/restaurants/${restaurantId}/analytics/export-orders?${params}`, {
                headers: { Authorization: `Bearer ${session.access_token}` },
                cache: "no-store",
            });
            if (!response.ok) {
                const result = await response.json().catch(() => null);
                if (response.status === 403 && result?.code === "PLUS_REQUIRED") {
                    setUpgradeRequired(true);
                    void useSalesStore.getState().refreshPlus(restaurantId, true);
                    return;
                }
                throw new Error(result?.error || "Não foi possível baixar a planilha.");
            }

            const url = URL.createObjectURL(await response.blob());
            const link = document.createElement("a");
            link.href = url;
            link.download = response.headers.get("Content-Disposition")?.match(/filename="([^"]+)"/)?.[1] || "pedidos.xlsx";
            link.click();
            window.setTimeout(() => URL.revokeObjectURL(url), 1000);
        } catch (caught) {
            setError(caught instanceof Error ? caught.message : "Não foi possível baixar a planilha.");
        } finally {
            setDownloading(false);
        }
    };

    return <>
        <Tooltip text="Recurso exclusivo do iMenu Plus" disabled={plus !== false} parentClassName="inline-flex">
            <Button variant={variant} leftIcon={<PanelIcon icon={Download} />} disabled={plus === null} onClick={openExport}>
                Baixar planilha
            </Button>
        </Tooltip>
        {showOffer ? (
            <IaPlusSalesModal open={open} onClose={() => setOpen(false)} restaurantId={restaurantId}
                contextFeature="orders_export"
                contextMessage="Com o iMenu Plus, baixe uma planilha Excel com os pedidos da sua loja."
                onPaid={() => {
                    setOpen(false);
                    return useSalesStore.getState().refreshPlus(restaurantId, true);
                }} />
        ) : (
            <Modal open={open} onClose={() => { if (!downloading) setOpen(false); }} height={460} className="!max-w-lg" showCloseButton>
                <form className="w-full space-y-5 p-5 sm:p-6" onSubmit={event => { event.preventDefault(); void download(); }}>
                    <div className="pr-8">
                        <h2 className="text-xl panel-type-xl font-bold panel-weight-medium text-gray-900 panel-text-primary">Baixar planilha</h2>
                        <p className="mt-1 text-sm panel-type-sm text-gray-500 panel-text-secondary">Exporte os pedidos em Excel (.xlsx).</p>
                    </div>
                    <fieldset disabled={downloading} className="space-y-5">
                        <div className="grid gap-3 sm:grid-cols-[3fr_2fr]">
                            <DateRangePicker value={range} onChange={value => { setRange(value); setError(""); }} />
                            <Dropdown label="Situação" aria-label="Situação" value={status} options={statuses}
                                onChange={event => { setStatus(event.target.value); setError(""); }} disabled={downloading} />
                        </div>
                        <fieldset className="space-y-2">
                            <legend className="mb-2 text-xs panel-type-xs font-medium text-gray-900 panel-text-primary">Incluir na planilha</legend>
                            <label className="flex w-fit cursor-pointer items-center gap-2.5 text-sm panel-type-sm text-gray-900 panel-text-primary">
                                <input type="checkbox" className="size-4 accent-brand" checked={includeItems}
                                    onChange={event => { setIncludeItems(event.target.checked); setError(""); }} />
                                Itens dos pedidos e códigos fiscais
                            </label>
                            <label className="flex w-fit cursor-pointer items-center gap-2.5 text-sm panel-type-sm text-gray-900 panel-text-primary">
                                <input type="checkbox" className="size-4 accent-brand" checked={includeCustomer}
                                    onChange={event => { setIncludeCustomer(event.target.checked); setError(""); }} />
                                Nome e telefone dos clientes
                            </label>
                        </fieldset>
                    </fieldset>
                    {error && <p className="text-sm panel-type-sm text-red-700" role="alert">{error}</p>}
                    <div className="flex flex-wrap justify-end gap-2">
                        <Button variant="secondary" disabled={downloading} onClick={() => setOpen(false)}>Cancelar</Button>
                        <Button type="submit" leftIcon={<PanelIcon icon={Download} />} className="w-36 shrink-0 whitespace-nowrap" loading={downloading}>Baixar Excel</Button>
                    </div>
                </form>
            </Modal>
        )}
    </>;
}
