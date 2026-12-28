import Dropdown from "@/components/ui/Dropdown";
import { serviceFeeCents } from "@/lib/menu/serviceFee";
import { formatPrice } from "@/lib/utils/formatPrice";

export default function ServiceFeeSelect({ options, value, onChange, baseCents, required }: {
    options: number[];
    value: number;
    onChange: (percentage: number) => void;
    baseCents: number;
    required: boolean;
}) {
    if (!options.length) return null;
    const label = required ? "Taxa de serviço (obrigatória)" : "Taxa de serviço (opcional)";

    return <div className="mt-4">
        <Dropdown
            label={label}
            aria-label={label}
            aria-required={required || undefined}
            value={String(value)}
            onChange={event => onChange(Number(event.target.value))}
            options={[
                required
                    ? { value: "0", label: "Selecione uma opção", disabled: true }
                    : { value: "0", label: "Nenhum" },
                ...options.map(percentage => ({
                    value: String(percentage),
                    label: `${percentage.toLocaleString("pt-BR")}% (+${formatPrice(serviceFeeCents(baseCents, percentage))})`,
                })),
            ]}
        />
    </div>;
}
