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
            <ToolPanel
                title="Quanto custa o cardápio por mês?"
                description="Simule pedidos de delivery em um mês, sem descontos anuais, períodos de teste, taxas de pagamento ou frete."
            >
                <div className="grid items-stretch gap-3 sm:grid-cols-2 lg:grid-cols-3">
                    <div className="flex flex-col justify-center sm:pr-3">
                        <Input
                            label="Pedidos por mês"
                            value={value}
                            onChange={event => setValue(event.currentTarget.value)}
                            inputMode="numeric"
                            aria-invalid={!valid}
                            aria-describedby="limite-pedidos"
                        />
                        <p id="limite-pedidos" className={`mt-2 text-sm ${valid ? "text-gray-600" : "text-red-700"}`}>
                            Use de 1 a 6 dígitos.
                        </p>
                    </div>
                    <div role="status" aria-atomic="true" className="contents">
                        <ResultItem label="iMenu" value={valid ? formatCurrency(0) : "—"} description="Pedidos ilimitados" highlight />
                        <ResultItem
                            label="Simpliza"
                            value={!valid ? "—" : orders <= 150 ? formatCurrency(0) : "Plano pago"}
                            description="Até 150 vendas grátis"
                        />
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
                <p className="mt-4 text-sm leading-6 text-gray-600">
                    Com 100 pedidos na Goomer, os 70 excedentes a R$ 1,39 custam R$ 97,30.
                    Mostramos o menor custo entre esse plano e o Básico de R$ 99,90 por mês.
                    No Simpliza e no MenuDino, consulte o plano pago se ultrapassar o limite grátis.
                </p>
            </ToolPanel>
        </div>
    );
}
