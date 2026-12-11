"use client";

import { PageHeader } from "@/components/ui/SaveStatus";
import { useState } from "react";
import AnalyticsDashboard from "@/components/restaurant-owner/exibicoes/AnalyticsDashboard";
import ShortcutDatePicker from "@/components/ui/ShortcutDatePicker";
import { getDateRangeForDays } from "@/lib/utils/dateRange";
import { PageLoader } from "@/components/ui/Loader";
import { useCreationStore } from "@/lib/stores/restaurant-owner/creationStore";
import OrdersExportButton from "./OrdersExportButton";

export default function AnalyticsPageContent() {
    const { restaurantId } = useCreationStore();
    const [range, setRange] = useState(() => getDateRangeForDays(7));
    const { startDate, endDate } = range;
    if (!restaurantId) {
        return <PageLoader />;
    }

    return (
        <div className="mx-auto max-w-7xl space-y-6 pb-20">
            <PageHeader
                title="Analytics"
                description="Vendas e comportamento dos clientes."
                rowClassName="flex flex-col gap-3 lg:flex-row lg:flex-wrap lg:items-center lg:justify-between lg:gap-4"
                titleContainerClassName="panel-page-heading mb-0! min-w-0"
                actionsClassName="flex flex-wrap items-center gap-2 sm:gap-3 lg:justify-end"
                actions={<>
                    <OrdersExportButton key={restaurantId} restaurantId={restaurantId} currentRange={range} />
                    <ShortcutDatePicker value={range} onChange={setRange} compactOnMobile />
                </>}
            />
            <AnalyticsDashboard restaurantId={restaurantId} startDate={startDate} endDate={endDate} />
        </div>
    );
}
