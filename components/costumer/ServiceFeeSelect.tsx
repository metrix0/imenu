import Dropdown from "@/components/ui/Dropdown";
import { serviceFeeCents } from "@/lib/menu/serviceFee";
import { formatPrice } from "@/lib/utils/formatPrice";

export default function ServiceFeeSelect({ options, value, onChange, baseCents }: {
    options: number[];
    value: number;
    onChange: (percentage: number) => void;
    baseCents: number;
}) {
    if (!options.length) return null;

    return <div className="mt-4">
        <Dropdown
            label="Taxa de serviço (opcional)"
            aria-label="Taxa de serviço (opcional)"
            value={String(value)}
            onChange={event => onChange(Number(event.target.value))}
            options={[
                { value: "0", label: "Nenhum" },
                ...options.map(percentage => ({
                    value: String(percentage),
                    label: `${percentage.toLocaleString("pt-BR")}% (+${formatPrice(serviceFeeCents(baseCents, percentage))})`,
                })),
            ]}
        />
    </div>;
}
