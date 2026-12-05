"use client";

import PageBadge, { type PageBadgeVariant } from "@/components/ui/PageBadge";
import { PANEL_TABS, type PanelTabKey } from "@/lib/ia-vendas/panelTabs";
import { House as LucideHouse, Package as LucidePackage, Utensils as LucideUtensils, Sparkles as LucideSparkles, Armchair as LucideArmchair, Banknote as LucideBanknote, ChartNoAxesCombined as LucideChartNoAxesCombined, Store as LucideStore, Rocket as LucideRocket, Percent as LucidePercent, Clock as LucideClock, Truck as LucideTruck, Gift as LucideGift, Smartphone as LucideSmartphone, Bot as LucideBot, Megaphone as LucideMegaphone, Printer as LucidePrinter, Puzzle as LucidePuzzle, Settings as LucideSettings } from "lucide-react";
import { type PanelIconSource } from "@/components/ui/PanelIcon";

const PANEL_TAB_ICONS: Record<PanelTabKey, PanelIconSource> = {
  pedidos: LucideHouse,
  historico: LucidePackage,
  cardapio: LucideUtensils,
  "assistente-ia": LucideSparkles,
  mesas: LucideArmchair,
  repasses: LucideBanknote,
  analytics: LucideChartNoAxesCombined,
  loja: LucideStore,
  "vendas-ia": LucideRocket,
  promocoes: LucidePercent,
  horarios: LucideClock,
  "taxa-e-tempo": LucideTruck,
  fidelidade: LucideGift,
  aplicativo: LucideSmartphone,
  "robo-whatsapp": LucideBot,
  marketing: LucideMegaphone,
  impressora: LucidePrinter,
  integracoes: LucidePuzzle,
  configuracoes: LucideSettings,
};

export default function PanelTabCard({
  tab,
  inline = false,
  variant = "default",
  sectionId,
}: {
  tab: PanelTabKey;
  inline?: boolean;
  variant?: PageBadgeVariant;
  sectionId?: string;
}) {
  const item = PANEL_TABS[tab];

  return (
    <PageBadge
      href={sectionId ? `${item.href}#${encodeURIComponent(sectionId)}` : item.href}
      icon={PANEL_TAB_ICONS[tab]}
      size={inline ? "inline" : "button"}
      variant={variant}
      newTab
      aria-label={`Abrir aba ${item.label}`}
    >
      {item.label}
    </PageBadge>
  );
}
