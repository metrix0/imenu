"use client";

import Dropdown from "@/components/ui/Dropdown";
import Input from "@/components/ui/Input";
import type { FiscalTax } from "@/lib/nfce/sefaz";

const taxFields = [["ncm", "NCM"], ["cfop", "CFOP"]] as const;
const originOptions = [
    { value: "", label: "Selecione a origem" },
    { value: "0", label: "0 — Nacional" },
    { value: "1", label: "1 — Estrangeira (importação direta)" },
    { value: "2", label: "2 — Estrangeira (adquirida no Brasil)" },
    { value: "3", label: "3 — Nacional (conteúdo importado de 40% a 70%)" },
    { value: "4", label: "4 — Nacional (processo produtivo básico)" },
    { value: "5", label: "5 — Nacional (conteúdo importado até 40%)" },
    { value: "6", label: "6 — Estrangeira (sem similar nacional)" },
    { value: "7", label: "7 — Estrangeira (adquirida no Brasil, sem similar)" },
    { value: "8", label: "8 — Nacional (conteúdo importado superior a 70%)" },
];
const csosnOptions = [
    { value: "", label: "Selecione o CSOSN" },
    { value: "102", label: "102 — Sem permissão de crédito" },
    { value: "103", label: "103 — Isenção por faixa de receita" },
    { value: "300", label: "300 — Imune" },
    { value: "400", label: "400 — Não tributada" },
];

export default function FiscalTaxFields({ tax, setTax, includeCest = false }: {
    tax: FiscalTax;
    setTax: (field: keyof FiscalTax, value: string) => void;
    includeCest?: boolean;
}) {
    return (
        <div className="grid gap-4 sm:grid-cols-2">
            {taxFields.map(([key, label]) => (
                <Input key={key} label={label} inputMode="numeric" value={tax[key] ?? ""}
                    onChange={event => setTax(key, event.target.value)} />
            ))}
            <Dropdown custom label="CSOSN" value={tax.csosn ?? ""} options={csosnOptions}
                onChange={event => setTax("csosn", event.target.value)} />
            <Dropdown custom label="Origem" value={tax.origin ?? ""} options={originOptions}
                onChange={event => setTax("origin", event.target.value)} />
            {includeCest && <Input label="CEST (opcional)" inputMode="numeric" value={tax.cest ?? ""}
                onChange={event => setTax("cest", event.target.value)} />}
        </div>
    );
}
