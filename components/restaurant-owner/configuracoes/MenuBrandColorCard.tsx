"use client";

import { useState } from "react";
import { Plus } from "lucide-react";
import ConfigurationCard from "@/components/ui/ConfigurationCard";
import { PanelIcon } from "@/components/ui/PanelIcon";
import SaveStatus from "@/components/ui/SaveStatus";
import IaPlusSalesModal from "@/components/restaurant-owner/ia-vendas/IaPlusSalesModal";
import { useSalesStore } from "@/lib/stores/restaurant-owner/iaVendasStore";
import { useAutoSave } from "@/lib/utils/useAutoSave";
import { qrTableAuthenticatedFetch } from "@/lib/qr-table/clientApi";
import { DEFAULT_MENU_BRAND_COLOR, normalizeMenuBrandColor } from "@/lib/menu/brandColor";

const COLORS = [
    { color: DEFAULT_MENU_BRAND_COLOR, label: "Padrão iMenu" },
    { color: "#b91c1c", label: "Vermelho" },
    { color: "#15803d", label: "Verde" },
    { color: "#2563eb", label: "Azul" },
    { color: "#7c3aed", label: "Roxo" },
    { color: "#be185d", label: "Rosa" },
    { color: "#111827", label: "Preto" },
];

export default function MenuBrandColorCard({ restaurantId, initialColor, plus }: {
    restaurantId: string;
    initialColor?: string | null;
    plus: boolean | null;
}) {
    const [color, setColor] = useState(() => normalizeMenuBrandColor(initialColor) ?? DEFAULT_MENU_BRAND_COLOR);
    const [salesOpen, setSalesOpen] = useState(false);
    const save = useAutoSave<string>(restaurantId, async value => {
        const response = await qrTableAuthenticatedFetch("/api/menu/brand-color", {
            method: "PATCH",
            body: JSON.stringify({ restaurantId, color: value }),
        });
        if (!response.ok) {
            if (response.status === 403) {
                void useSalesStore.getState().refreshPlus(restaurantId);
                setSalesOpen(true);
            }
            const result = await response.json().catch(() => null);
            throw new Error(result?.error || "Não foi possível salvar a cor.");
        }
    });

    const selected = plus === true ? color : DEFAULT_MENU_BRAND_COLOR;
    const colors = COLORS.some(option => option.color === selected)
        ? COLORS : [...COLORS, { color: selected, label: "Cor personalizada" }];
    const choose = (value: string) => {
        if (plus === null) return;
        if (!plus) {
            setSalesOpen(true);
            return;
        }
        const next = value.toLowerCase();
        if (next === color && save.status !== "error") return;
        setColor(next);
        save.schedule(next);
    };

    const customClasses = "relative flex h-10 w-10 shrink-0 cursor-pointer items-center justify-center overflow-hidden rounded-full border-2 border-dashed border-gray-300 panel-border-standard bg-white text-gray-500 panel-text-secondary transition hover:border-brand hover:text-brand focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-brand";
    return (
        <ConfigurationCard
            title="Cores do cardápio"
            plus={plus ?? undefined}
            description="Personalize a cor de destaque do seu cardápio."
            footer={<SaveStatus status={save.status} />}
        >
            <div className="mt-3 flex flex-wrap items-center gap-3" role="group" aria-label="Cores do cardápio">
                {colors.map(option => (
                    <button key={option.color} type="button"
                        onClick={() => choose(option.color)}
                        disabled={plus === null}
                        aria-label={option.label}
                        aria-pressed={selected === option.color}
                        title={option.label}
                        className={`h-10 w-10 shrink-0 cursor-pointer rounded-full border-4 shadow-sm panel-surface-shadow transition hover:scale-105 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand disabled:cursor-default ${selected === option.color ? "border-gray-900" : "border-white"}`}
                        style={{ backgroundColor: option.color }}
                    />
                ))}
                {plus === true ? (
                    <label className={customClasses} title="Escolher outra cor">
                        <PanelIcon icon={Plus} />
                        <input type="color" value={selected}
                            onChange={event => choose(event.target.value)}
                            className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
                            aria-label="Escolher outra cor" />
                    </label>
                ) : (
                    <button type="button" className={customClasses} disabled={plus === null}
                        aria-label="Escolher outra cor" onClick={() => setSalesOpen(true)}>
                        <PanelIcon icon={Plus} />
                    </button>
                )}
            </div>
            <IaPlusSalesModal open={salesOpen} onClose={() => setSalesOpen(false)}
                restaurantId={restaurantId} contextFeature="menu_brand_color"
                contextMessage="Com o iMenu Plus, personalize o cardápio com as cores da sua marca."
                onPaid={() => { setSalesOpen(false); return useSalesStore.getState().refreshPlus(restaurantId); }} />
        </ConfigurationCard>
    );
}
