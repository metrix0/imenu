"use client";

import { useContext, type CSSProperties } from "react";
import { PanelStoreOpenContext } from "@/app/painel/PanelLayoutBase";
import { ChevronRight, Search, ShoppingBag } from "lucide-react";
import { PanelIcon } from "@/components/ui/PanelIcon";
import { getMenuBrandTokens } from "@/lib/menu/brandColor";
import { MENU_EXAMPLE_IMAGES } from "@/lib/menu/itemImages";
import type { StoreProfilePreview } from "./StoreProfileManager";

const PREVIEW_ITEMS = [
    { category: "Pizzas", name: "Pizza de exemplo", description: "Molho de tomate e muçarela", price: "R$ 39,90", image: MENU_EXAMPLE_IMAGES.pizza },
];

export default function MenuPreview({ profile, dark, color, restaurantId }: { profile: StoreProfilePreview; dark: boolean; color: string; restaurantId: string }) {
    const status = useContext(PanelStoreOpenContext);
    const isOpen = status?.restaurantId === restaurantId ? status.isOpen : null;
    return (
        <figure className="w-full max-w-[220px] self-center justify-self-center">
            <figcaption className="mb-2 text-center text-sm panel-type-sm font-medium text-gray-900 panel-text-primary">Prévia do cardápio</figcaption>
            <div className={`${dark ? "imenu-menu-theme-dark" : ""} flex min-h-[300px] flex-col overflow-hidden rounded-[18px] border border-gray-200 bg-[var(--im-menu-bg,#fff)] text-[var(--im-menu-text,#111827)]`}
                style={getMenuBrandTokens(color, dark) as CSSProperties}>
                <div className="relative h-[76px] shrink-0 overflow-hidden">
                    <img src={profile.bannerUrl || "/placeholders/banner.webp"} alt="" className="size-full object-cover" />
                    <div className="absolute inset-0 bg-gradient-to-t from-black/35 to-transparent" />
                    <span className="absolute right-2.5 top-2 flex size-5 items-center justify-center rounded-full bg-black/55 text-white">
                        <PanelIcon icon={Search} iconSize={12} aria-hidden="true" />
                    </span>
                </div>
                <div className="relative mx-3 -mt-3 flex items-center gap-2 rounded-xl border border-[var(--im-menu-border,#e5e7eb)] bg-[var(--im-menu-surface,#fff)] p-2.5">
                    {profile.logoUrl && <img src={profile.logoUrl} alt="" className="size-8 shrink-0 rounded-full border border-[var(--im-menu-border,#e5e7eb)] object-cover" />}
                    <div className="min-w-0 flex-1">
                        <p className="truncate text-xs font-semibold leading-5">{profile.name.trim() || "Sua loja"}</p>
                        <p className={`min-h-4 text-[10px] font-medium leading-4 ${isOpen ? "text-[var(--im-menu-success-text,#15803d)]" : "text-[var(--im-menu-error-text,#b91c1c)]"}`}>
                            {isOpen === null ? null : isOpen ? "Aberto" : "Fechado"}
                        </p>
                    </div>
                    <PanelIcon icon={ChevronRight} iconSize={12} className="shrink-0 text-[var(--im-menu-subtle,#6b7280)]" aria-hidden="true" />
                </div>
                <div className="mx-3 mt-2 flex gap-3 border-b border-[var(--im-menu-border,#e5e7eb)] text-[11px] leading-4" aria-hidden="true">
                    <span className="border-b-2 border-[color:var(--im-menu-action-border,var(--im-menu-action,#f14400))] px-1 py-1.5 font-semibold">Pizzas</span>
                </div>
                <div className="flex flex-1 flex-col gap-2 px-3 py-3" aria-label="Produtos de exemplo">
                    {PREVIEW_ITEMS.map(item => (
                        <div key={item.category}>
                            <p className="mb-1.5 text-xs font-semibold leading-4">{item.category}</p>
                            <div className="flex items-center gap-2 rounded-lg border border-[var(--im-menu-border,#e5e7eb)] bg-[var(--im-menu-surface,#fff)] p-2.5">
                                <div className="min-w-0 flex-1">
                                    <p className="text-[11px] font-semibold leading-4">{item.name}</p>
                                    <p className="text-[10px] leading-[14px] text-[var(--im-menu-muted,#4b5563)]">{item.description}</p>
                                    <p className="mt-1 text-[11px] font-semibold leading-4">{item.price}</p>
                                </div>
                                <img src={item.image} alt="" className="size-12 shrink-0 rounded-md object-cover" />
                            </div>
                        </div>
                    ))}
                </div>
                <div className="mx-3 mb-3 flex items-center justify-center gap-2 rounded-lg bg-[var(--im-menu-action,#f14400)] px-3 py-2 text-[11px] font-semibold leading-4 text-[color:var(--im-menu-action-text,#fff)] imenu-menu-action-fill">
                    <PanelIcon icon={ShoppingBag} iconSize={14} aria-hidden="true" />
                    Ver sacola
                </div>
            </div>
        </figure>
    );
}

