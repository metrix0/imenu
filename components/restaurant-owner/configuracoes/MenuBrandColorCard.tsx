"use client";

import { useState } from "react";
import { Check, Plus, TriangleAlert } from "lucide-react";
import ConfigurationCard from "@/components/ui/ConfigurationCard";
import { PanelIcon } from "@/components/ui/PanelIcon";
import SaveStatus from "@/components/ui/SaveStatus";
import Modal from "@/components/ui/Modal";
import ConfirmModal from "@/components/ui/ConfirmModal";
import Button from "@/components/ui/Button";
import Input from "@/components/ui/Input";
import IaPlusSalesModal from "@/components/restaurant-owner/ia-vendas/IaPlusSalesModal";
import { useSalesStore } from "@/lib/stores/restaurant-owner/iaVendasStore";
import { useAutoSave } from "@/lib/utils/useAutoSave";
import { qrTableAuthenticatedFetch } from "@/lib/qr-table/clientApi";
import { DEFAULT_MENU_BRAND_COLOR, contrastRatio, normalizeMenuBrandColor, recommendMenuBrandColor } from "@/lib/menu/brandColor";

const COLORS = [
    { color: DEFAULT_MENU_BRAND_COLOR, label: "Padrão iMenu" },
    { color: "#b91c1c", label: "Vermelho" },
    { color: "#15803d", label: "Verde" },
    { color: "#2563eb", label: "Azul" },
    { color: "#7c3aed", label: "Roxo" },
    { color: "#be185d", label: "Rosa" },
    { color: "#111827", label: "Preto" },
];

const swatchClasses = "flex size-9 shrink-0 cursor-pointer items-center justify-center rounded-full transition-transform hover:scale-105 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand disabled:cursor-default sm:size-10";
const circleClasses = "flex size-8 items-center justify-center rounded-full border border-black/10 sm:size-9";

function Swatch({ color, selected }: { color: string; selected: boolean }) {
    return <span className={circleClasses} style={{ backgroundColor: color, color: contrastRatio(color, "#ffffff") >= 4.5 ? "#ffffff" : "#111827" }}>
        {selected && <PanelIcon icon={Check} iconSize={18} />}
    </span>;
}

export default function MenuBrandColorCard({ restaurantId, initialColor, plus, darkMenu = false }: {
    restaurantId: string;
    initialColor?: string | null;
    plus: boolean | null;
    darkMenu?: boolean;
}) {
    const [color, setColor] = useState(() => normalizeMenuBrandColor(initialColor) ?? DEFAULT_MENU_BRAND_COLOR);
    const [salesOpen, setSalesOpen] = useState(false);
    const [pickerOpen, setPickerOpen] = useState(false);
    const [draft, setDraft] = useState(color);
    const [warning, setWarning] = useState<{ chosen: string; recommended: string } | null>(null);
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
    const customColor = COLORS.some(option => option.color === selected) ? null : selected;
    const validDraft = /^#[0-9a-f]{6}$/i.test(draft);
    const apply = (value: string) => {
        setWarning(null);
        if (plus !== true || (value === color && save.status !== "error")) return;
        setColor(value);
        save.schedule(value);
    };
    const choose = (value: string) => {
        if (plus === null) return;
        if (!plus) {
            setSalesOpen(true);
            return;
        }
        const next = value.toLowerCase();
        if (next === color) {
            if (save.status === "error") apply(next);
            return;
        }
        const recommended = recommendMenuBrandColor(next, darkMenu);
        if (recommended) setWarning({ chosen: next, recommended });
        else apply(next);
    };
    const openPicker = () => {
        if (plus === null) return;
        if (!plus) {
            setSalesOpen(true);
            return;
        }
        setDraft(selected);
        setPickerOpen(true);
    };

    const palette = (
        <div className="flex flex-wrap items-center gap-1" role="group" aria-label="Cores do cardápio">
            {COLORS.map(option => (
                <button key={option.color} type="button"
                    onClick={() => choose(option.color)}
                    disabled={plus === null}
                    aria-label={option.label}
                    aria-pressed={selected === option.color}
                    title={option.label}
                    className={swatchClasses}>
                    <Swatch color={option.color} selected={selected === option.color} />
                </button>
            ))}
            <button type="button" className={swatchClasses} disabled={plus === null}
                aria-label={customColor ? "Editar cor personalizada" : "Escolher outra cor"}
                aria-pressed={Boolean(customColor)}
                title={customColor ? "Editar cor personalizada" : "Escolher outra cor"}
                onClick={openPicker}>
                {customColor ? <Swatch color={customColor} selected /> : (
                    <span className="flex size-8 items-center justify-center rounded-full border border-dashed border-gray-300 panel-border-standard text-gray-500 panel-text-secondary hover:border-brand hover:text-brand sm:size-9">
                        <PanelIcon icon={Plus} />
                    </span>
                )}
            </button>
        </div>
    );

    return (
        <>
            <ConfigurationCard
                title="Cores do cardápio"
                plus={plus ?? undefined}
                description="Personalize a cor de destaque do seu cardápio."
                inlineContent={palette}
                footer={<SaveStatus status={save.status} />}
            />
            <Modal open={pickerOpen} onClose={() => setPickerOpen(false)} height={320} className="max-w-sm">
                <div className="space-y-4 p-4 sm:p-6">
                    <h3 className="text-lg panel-type-lg font-bold text-gray-900 panel-text-primary">Cor personalizada</h3>
                    <div className="flex items-end gap-3">
                        <label className="flex shrink-0 flex-col gap-2 text-sm font-medium text-gray-900 panel-text-primary">
                            Cor
                            <input type="color" value={validDraft ? draft : selected}
                                onChange={event => setDraft(event.target.value)}
                                className="h-11 w-16 cursor-pointer rounded-lg border border-gray-200 bg-white p-1"
                                aria-label="Selecionar cor personalizada" />
                        </label>
                        <div className="min-w-0 flex-1">
                            <Input label="HEX" value={draft} onChange={event => setDraft(event.target.value)} maxLength={7} spellCheck={false} aria-invalid={!validDraft} />
                        </div>
                    </div>
                    <div className="flex justify-end gap-2">
                        <Button variant="secondary" onClick={() => setPickerOpen(false)}>Cancelar</Button>
                        <Button disabled={!validDraft} onClick={() => { setPickerOpen(false); choose(draft); }}>Usar cor</Button>
                    </div>
                </div>
            </Modal>
            <ConfirmModal
                open={warning !== null}
                onClose={() => setWarning(null)}
                title="Cor com pouco contraste"
                icon={TriangleAlert}
                variant="primary"
                description="Essa cor pode dificultar a leitura do cardápio. Recomendamos um tom próximo com melhor contraste."
                content={warning && <div className="grid grid-cols-2 gap-3">
                    {[{ label: "Sua cor", value: warning.chosen }, { label: "Recomendada", value: warning.recommended }].map(option => (
                        <div key={option.label} className="flex min-w-0 flex-col items-center gap-2 rounded-lg border border-gray-200 p-3">
                            <span className="h-9 w-full rounded-md border border-black/10" style={{ backgroundColor: option.value }} />
                            <span className="text-xs font-medium text-gray-700">{option.label}</span>
                            <span className="font-mono text-xs text-gray-500">{option.value.toUpperCase()}</span>
                        </div>
                    ))}
                </div>}
                confirmLabel="Usar cor recomendada"
                onConfirm={() => { if (warning) apply(warning.recommended); }}
                extraAction={{ label: "Manter minha cor", onClick: () => { if (warning) apply(warning.chosen); } }}
            />
            <IaPlusSalesModal open={salesOpen} onClose={() => setSalesOpen(false)}
                restaurantId={restaurantId} contextFeature="menu_brand_color"
                contextMessage="Com o iMenu Plus, personalize o cardápio com as cores da sua marca."
                onPaid={() => { setSalesOpen(false); return useSalesStore.getState().refreshPlus(restaurantId); }} />
        </>
    );
}
