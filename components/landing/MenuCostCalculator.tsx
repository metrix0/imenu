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
    const goomerPlan = !valid || orders <= 30
        ? "Até 30 pedidos grátis"
        : goomerExtra > goomerBasic ? "Plano Básico mensal" : `${orders - 30} × R$ 1,39`;
    const anota = orders <= 150 ? 9999 : orders <= 250 ? 19999 : 29999;

    return (
        <div id="simulador" className="mt-10 scroll-mt-6">
            <ToolPanel title="Quanto custa o cardápio digital por mês?">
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
                        <ResultItem label="Saipos" value={valid ? formatCurrency(240.79) : "—"} description="Preço inicial do sistema" />
                        <ResultItem
                            label="Goomer"
                            value={valid ? formatCurrency(Math.min(goomerExtra, goomerBasic) / 100) : "—"}
                            description={goomerPlan}
                        />
                        <ResultItem
                            label="MenuDino"
                            value={valid ? formatCurrency(orders <= 30 ? 0 : 249.90) : "—"}
                            description={valid && orders > 30 ? "Consumer Profissional" : "Até 30 pedidos grátis"}
                        />
                        <ResultItem label="Anota AI" value={valid ? formatCurrency(anota / 100) : "—"} description="Mensalidade após o teste" />
                    </div>
                </div>
            </ToolPanel>
        </div>
    );
}
