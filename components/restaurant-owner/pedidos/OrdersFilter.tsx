"use client";

import { Search } from "lucide-react";
import Input from "@/components/ui/Input";
import Dropdown from "@/components/ui/Dropdown";
import DateRangePicker from "@/components/ui/DateRangePicker";
import { getDateRangeForDays, type DateRange, type DateFilterPreset } from "@/lib/utils/dateRange";
import { PanelIcon } from "@/components/ui/PanelIcon";
import { useCollapsible } from "@/components/ui/CollapsibleSection";
import { FilterButton, FilterPanel } from "@/components/ui/FilterControls";
import { EMPTY_HISTORY_FILTERS, type OrderHistoryFilters } from "@/lib/utils/orderSearch";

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
    filters: OrderHistoryFilters;
    onFiltersChange: (filters: OrderHistoryFilters) => void;
}

export default function OrdersFilter({ search, onSearchChange, range, onRangeChange, filters, onFiltersChange }: OrdersFilterProps) {
    const disclosure = useCollapsible();
    const count = Object.values(filters).filter(Boolean).length;

    return <div>
        <div className="panel-history-filters">
            <Input label="Buscar pedido" placeholder="Número, cliente ou endereço" icon={<PanelIcon icon={Search} />} value={search} onChange={event => onSearchChange(event.target.value)} />
            <DateRangePicker value={range} onChange={onRangeChange} presets={HISTORY_DATE_PRESETS} allowClear />
            <FilterButton disclosure={disclosure} count={count} className="px-2 sm:px-3.5" />
        </div>
        <FilterPanel disclosure={disclosure} count={count} onClear={() => onFiltersChange(EMPTY_HISTORY_FILTERS)} contentClassName="pt-3">
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-4">
                <div className="col-span-2 min-w-0 sm:col-span-1">
                    <Dropdown label="Situação" value={filters.status} onChange={event => onFiltersChange({ ...filters, status: event.target.value })} options={[
                        { value: "", label: "Todas as situações" },
                        { value: "pending_physical_payment", label: "Pendente (Pgt. Entrega)" },
                        { value: "paid", label: "Pendente (Pago)" },
                        { value: "preparing", label: "Preparando" },
                        { value: "delivering", label: "Em Rota" },
                        { value: "done", label: "Concluído" },
                        { value: "canceled", label: "Cancelado" },
                    ]} />
                </div>
                <Dropdown label="Forma de pagamento" value={filters.paymentMethod} onChange={event => onFiltersChange({ ...filters, paymentMethod: event.target.value as OrderHistoryFilters["paymentMethod"] })} options={[
                    { value: "", label: "Todas" },
                    { value: "pix", label: "Pix" },
                    { value: "dinheiro", label: "Dinheiro" },
                    { value: "cartao", label: "Cartão" },
                ]} />
                <Dropdown label="Tipo de pedido" value={filters.orderType} onChange={event => onFiltersChange({ ...filters, orderType: event.target.value as OrderHistoryFilters["orderType"] })} options={[
                    { value: "", label: "Todos" },
                    { value: "entrega", label: "Entrega" },
                    { value: "retirada", label: "Retirada" },
                    { value: "balcao", label: "Balcão" },
                    { value: "mesa", label: "Mesa" },
                ]} />
            </div>
        </FilterPanel>
    </div>;
}
