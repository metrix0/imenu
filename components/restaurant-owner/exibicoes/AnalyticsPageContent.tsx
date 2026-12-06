"use client";

import { PageHeader } from "@/components/ui/SaveStatus";
import { useEffect, useState } from "react";
import { isLocalAnalyticsDemo } from "@/lib/analytics/demo";
import AnalyticsDashboard from "@/components/restaurant-owner/exibicoes/AnalyticsDashboard";
import ConsumerPipelineDashboard from "@/components/restaurant-owner/exibicoes/ConsumerPipelineDashboard";
import DateFilterBar, { getCurrentMonthRange, getDateRangeForDays, type DateFilterPreset } from "@/components/restaurant-owner/exibicoes/DateFilterBar";
import { PageLoader } from "@/components/ui/Loader";
import { useCreationStore } from "@/lib/stores/restaurant-owner/creationStore";

const ANALYTICS_DATE_PRESETS: DateFilterPreset[] = [
    { label: "Hoje", getRange: () => getDateRangeForDays(1) },
    { label: "Ontem", getRange: () => {
        const yesterday = getDateRangeForDays(2).startDate;
        return { startDate: yesterday, endDate: yesterday };
    } },
    { label: "Mês atual", getRange: getCurrentMonthRange },
    { label: "30 dias", getRange: () => getDateRangeForDays(30) },
];

export default function AnalyticsPageContent() {
    const { restaurantId } = useCreationStore();
    const initialRange = getDateRangeForDays(7);
    const [startDate, setStartDate] = useState(initialRange.startDate);
    const [endDate, setEndDate] = useState(initialRange.endDate);
    const [demo, setDemo] = useState(false);
    useEffect(() => { setDemo(isLocalAnalyticsDemo()); }, []);
    if (!restaurantId) {
        return <PageLoader />;
    }

    return (
        <div className="mx-auto max-w-7xl space-y-6 pb-20">
            <PageHeader>
<div className="flex flex-col gap-3 lg:flex-row lg:flex-wrap lg:items-center lg:justify-between lg:gap-4">
                <div className="panel-page-heading mb-0!">
                    <h1>Analytics</h1>
                    <p className="mt-1 text-sm panel-type-sm text-gray-500 panel-text-secondary">Entenda vendas, pedidos e comportamento dos seus clientes.</p>
                </div>
                <div className="flex flex-wrap items-center justify-end gap-3">
                    <div className="w-full sm:w-[385px] [&_[data-ui=field-label]]:sr-only">
                        <DateFilterBar startDate={startDate} endDate={endDate} onStartDateChange={setStartDate} onEndDateChange={setEndDate} showPresets presets={ANALYTICS_DATE_PRESETS} />
                    </div>
                </div>
            </div>
</PageHeader>
            {demo && <p role="status" className="rounded-lg border border-gray-200 bg-white px-4 py-3 text-sm panel-type-sm text-gray-600 panel-text-secondary">Demonstração local · Dados fictícios. <a className="font-medium text-brand underline" href="/painel/analytics">Voltar aos dados reais</a></p>}
            <AnalyticsDashboard restaurantId={restaurantId} startDate={startDate} endDate={endDate} />
            <section aria-label="Funil e origens de acesso" className="pt-2">
                <div className="mb-4">
                    <h2>Funil e origens de acesso</h2>
                    <p className="mt-1 text-sm panel-type-sm text-gray-500 panel-text-secondary">Acompanhe as etapas até o pedido e descubra de onde vêm os consumidores.</p>
                </div>
                <ConsumerPipelineDashboard restaurantId={restaurantId} startDate={startDate} endDate={endDate} />
            </section>
        </div>
    );
}
