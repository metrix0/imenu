"use client";

import { useState } from "react";
import Input from "@/components/ui/Input";
import { formatCurrency, ResultItem, ToolPanel } from "@/components/common/restaurant-tools/ToolUi";

export default function MenuCostCalculator() {
    const [value, setValue] = useState("100");
    const orders = Number(value);
    const valid = /^\d{1,6}$/.test(value);
    const goomerExtra = Math.max(0, orders - 30) * 139;
    const goomerBasic = 9990;
    const anota = orders <= 150 ? 9999 : orders <= 250 ? 19999 : 29999;

    return (
        <div className="mt-10">
            <ToolPanel title="Quanto custa o cardápio por mês?">
                <div className="grid items-stretch gap-3 sm:grid-cols-2 lg:grid-cols-3">
                    <div className="flex flex-col justify-center sm:pr-3">
                        <Input
                            label="Pedidos por mês"
                            value={value}
                            onChange={event => setValue(event.currentTarget.value)}
                            inputMode="numeric"
                            aria-invalid={!valid}
                        />
                    </div>
                    <div role="status" aria-atomic="true" className="contents">
                        <ResultItem label="iMenu" value={valid ? formatCurrency(0) : "—"} description="Pedidos ilimitados" highlight />
                        <ResultItem label="WhatsApp Business" value={valid ? formatCurrency(0) : "—"} description="Catálogo no app" />
                        <ResultItem
                            label="Goomer"
                            value={valid ? formatCurrency(Math.min(goomerExtra, goomerBasic) / 100) : "—"}
                            description={valid && goomerExtra > goomerBasic ? "Plano Básico mensal" : "R$ 1,39 por excedente"}
                        />
                        <ResultItem
                            label="MenuDino"
                            value={!valid ? "—" : orders <= 30 ? formatCurrency(0) : "Plano pago"}
                            description="Até 30 pedidos grátis"
                        />
                        <ResultItem label="Anota AI" value={valid ? formatCurrency(anota / 100) : "—"} description="Mensalidade após o teste" />
                    </div>
                </div>
            </ToolPanel>
        </div>
    );
}
