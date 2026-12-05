"use client";

import { Search } from "lucide-react";
import Input from "@/components/ui/Input";
import Dropdown from "@/components/ui/Dropdown";
import DateRangePicker from "@/components/ui/DateRangePicker";
import { getDateRangeForDays, type DateRange, type DateFilterPreset } from "@/lib/utils/dateRange";
import { PanelIcon } from "@/components/ui/PanelIcon";

const HISTORY_DATE_PRESETS: DateFilterPreset[] = [
    { label: "Hoje", getRange: () => getDateRangeForDays(1) },
    { label: "Ontem", getRange: () => {
        const yesterday = getDateRangeForDays(2).startDate;
        return { startDate: yesterday, endDate: yesterday };
    } },
    { label: "7 dias", getRange: () => getDateRangeForDays(7) },
];

interface OrdersFilterProps {
    search: string;
    onSearchChange: (value: string) => void;
    range: DateRange;
    onRangeChange: (range: DateRange) => void;
    selectedStatus: string;
    onStatusChange: (value: string) => void;
}

export default function OrdersFilter({ search, onSearchChange, range, onRangeChange, selectedStatus, onStatusChange }: OrdersFilterProps) {
    return <div className="panel-history-filters">
        <Input label="Buscar pedido" placeholder="Número, cliente ou endereço" icon={<PanelIcon icon={Search} />} value={search} onChange={event => onSearchChange(event.target.value)} />
        <Dropdown label="Situação" value={selectedStatus} onChange={event => onStatusChange(event.target.value)} options={[
            { value: "todas", label: "Todas as situações" },
            { value: "pending_online_payment", label: "À Pagar" },
            { value: "pending_physical_payment", label: "Pendente (Pgt. Entrega)" },
            { value: "paid", label: "Pendente (Pago)" },
            { value: "preparing", label: "Preparando" },
            { value: "delivering", label: "Em Rota" },
            { value: "done", label: "Concluído" },
            { value: "canceled", label: "Cancelado" },
        ]} />
        <DateRangePicker value={range} onChange={onRangeChange} presets={HISTORY_DATE_PRESETS} allowClear />
    </div>;
}
