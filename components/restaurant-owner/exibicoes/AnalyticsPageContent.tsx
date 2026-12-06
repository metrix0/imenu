"use client";

import { PageHeader } from "@/components/ui/SaveStatus";
import { useState } from "react";
import AnalyticsDashboard from "@/components/restaurant-owner/exibicoes/AnalyticsDashboard";
import ConsumerPipelineDashboard from "@/components/restaurant-owner/exibicoes/ConsumerPipelineDashboard";
import ShortcutDatePicker from "@/components/ui/ShortcutDatePicker";
import { getDateRangeForDays } from "@/lib/utils/dateRange";
import { PageLoader } from "@/components/ui/Loader";
import { useCreationStore } from "@/lib/stores/restaurant-owner/creationStore";

export default function AnalyticsPageContent() {
    const { restaurantId } = useCreationStore();
    const [range, setRange] = useState(() => getDateRangeForDays(7));
    const { startDate, endDate } = range;
    if (!restaurantId) {
        return <PageLoader />;
    }

    return (
        <div className="mx-auto max-w-7xl space-y-6 pb-20">
            <PageHeader>
<div className="flex flex-col gap-3 lg:flex-row lg:flex-wrap lg:items-center lg:justify-between lg:gap-4">
                <div className="panel-page-heading mb-0!">
                    <h1>Analytics</h1>
                    <p className="mt-1 text-sm panel-type-sm text-gray-500 panel-text-secondary">Vendas e comportamento dos clientes.</p>
                </div>
                <div className="flex flex-wrap items-center gap-3 lg:justify-end">
                    <ShortcutDatePicker value={range} onChange={setRange} />
                </div>
            </div>
</PageHeader>
            <AnalyticsDashboard restaurantId={restaurantId} startDate={startDate} endDate={endDate} />
            <section aria-label="Comportamento dos clientes" className="pt-2">
                <div className="mb-4">
                    <h2>Comportamento dos clientes</h2>
                </div>
                <ConsumerPipelineDashboard restaurantId={restaurantId} startDate={startDate} endDate={endDate} />
            </section>
        </div>
    );
}
