"use client";

import { Rocket } from "lucide-react";

import PanelTabCard from "@/components/restaurant-owner/ia-vendas/PanelTabCard";
import { PanelIcon } from "@/components/ui/PanelIcon";

export default function SalesAnalysisSuggestionCard() {
  return (
    <aside
      aria-label="Análise completa do cardápio"
      className="mt-4 max-w-xl rounded-xl panel-radius-card border panel-control-border border-brand/20 bg-brand/5 p-4"
    >
      <div className="flex items-start gap-3">
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg panel-radius-card bg-white text-brand panel-accent shadow-sm panel-surface-shadow">
          <PanelIcon icon={Rocket} iconSize={17} aria-hidden="true" />
        </span>
        <div className="min-w-0">
          <h3 className="text-sm panel-type-sm font-semibold panel-weight-medium text-gray-900 panel-text-primary">
            Análise completa do seu cardápio
          </h3>
          <p className="mt-1 text-sm panel-type-sm leading-6 text-gray-600 panel-text-secondary">
            O Vendas IA cruza seu cardápio com pedidos e procura oportunidades em preços, imagens, combos, produtos e muito mais.
          </p>
        </div>
      </div>
      <PanelTabCard tab="vendas-ia" />
    </aside>
  );
}
