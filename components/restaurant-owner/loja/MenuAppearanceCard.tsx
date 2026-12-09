"use client";

import { useState, type CSSProperties } from "react";
import { Check, Plus, ShoppingBag, TriangleAlert } from "lucide-react";
import ConfigurationCard from "@/components/ui/ConfigurationCard";
import { PanelIcon } from "@/components/ui/PanelIcon";
import PanelSection from "@/components/ui/PanelSection";
import SaveStatus, { type SaveState } from "@/components/ui/SaveStatus";
import Modal from "@/components/ui/Modal";
import ConfirmModal from "@/components/ui/ConfirmModal";
import Button from "@/components/ui/Button";
import Input from "@/components/ui/Input";
import Toast from "@/components/ui/Toast";
import Tooltip from "@/components/ui/Tooltip";
import IaPlusSalesModal from "@/components/restaurant-owner/ia-vendas/IaPlusSalesModal";
import { useRestaurantPlus } from "@/lib/stores/restaurant-owner/creationStore";
import { useSalesStore } from "@/lib/stores/restaurant-owner/iaVendasStore";
import { useAutoSave } from "@/lib/utils/useAutoSave";
import { qrTableAuthenticatedFetch } from "@/lib/qr-table/clientApi";
import { DEFAULT_MENU_BRAND_COLOR, contrastRatio, getMenuBrandTokens, normalizeMenuBrandColor, recommendMenuBrandColor } from "@/lib/menu/brandColor";
import type { StoreProfilePreview } from "./StoreProfileManager";

const COLORS = [
    { color: DEFAULT_MENU_BRAND_COLOR, label: "Laranja (padrão)" },
    { color: "#b91c1c", label: "Vermelho" },
    { color: "#15803d", label: "Verde" },
    { color: "#2563eb", label: "Azul" },
    { color: "#7c3aed", label: "Roxo" },
    { color: "#be185d", label: "Rosa" },
    { color: "#111827", label: "Preto" },
];

const THEMES = [
    { dark: false, label: "Claro", color: "#ffffff" },
    { dark: true, label: "Escuro", color: "#181818" },
];

type PlusAppearanceFeature = "dark_menu" | "menu_brand_color";

const swatchClasses = "group shrink-0 cursor-pointer rounded-full focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand disabled:cursor-default";
const circleClasses = "flex size-9 shrink-0 items-center justify-center rounded-full border border-black/15 transition-transform group-hover:scale-105 group-disabled:scale-100";

function Swatch({ color, selected }: { color: string; selected: boolean }) {
    return (
        <span aria-hidden="true" className={circleClasses} style={{
            backgroundColor: color,
            backgroundImage: `linear-gradient(145deg, color-mix(in srgb, ${color} 66%, white), ${color} 58%, color-mix(in srgb, ${color} 82%, black))`,
            color: contrastRatio(color, "#ffffff") >= 4.5 ? "#ffffff" : "#111827",
        }}>
            {selected && <PanelIcon icon={Check} iconSize={18} />}
        </span>
    );
}

function MenuPreview({ profile, dark, color }: { profile: StoreProfilePreview; dark: boolean; color: string }) {
    return (
        <figure className="w-full max-w-sm md:justify-self-center">
            <figcaption className="mb-2 text-sm panel-type-sm font-medium text-gray-900 panel-text-primary">Prévia do cardápio</figcaption>
            <div className={`${dark ? "imenu-menu-theme-dark" : ""} overflow-hidden rounded-[10px] border border-[var(--im-menu-border,#e2e5e9)] bg-[var(--im-menu-bg,#fff)] text-[var(--im-menu-text,#111827)]`}
                style={getMenuBrandTokens(color, dark) as CSSProperties}>
                <div className="relative h-16 overflow-hidden">
                    <img src={profile.bannerUrl || "/placeholders/banner.webp"} alt="" className="size-full object-cover" />
                    <div className="absolute inset-0 bg-gradient-to-t from-black/30 to-transparent" />
                </div>
                <div className="relative mx-3 -mt-3 rounded-xl border border-[var(--im-menu-border,#e5e7eb)] bg-[var(--im-menu-surface,#fff)] px-3 pb-2.5 pt-2">
                    <div className="flex min-w-0 items-center gap-2.5">
                        {profile.logoUrl && <img src={profile.logoUrl} alt="" className="size-8 shrink-0 rounded-full border border-[var(--im-menu-border,#e5e7eb)] object-cover" />}
                        <p className="truncate text-sm font-semibold">{profile.name.trim() || "Sua loja"}</p>
                    </div>
                    <div aria-hidden="true" className="mt-2 flex gap-2 border-t border-[var(--im-menu-border,#e5e7eb)] pt-2">
                        <span className="h-1.5 w-14 rounded-full bg-[var(--im-menu-action,#f14400)]" />
                        <span className="h-1.5 w-9 rounded-full bg-[var(--im-menu-border,#e5e7eb)]" />
                    </div>
                </div>
                <div className="m-3 flex items-center justify-center gap-2 rounded-lg bg-[var(--im-menu-action,#f14400)] px-3 py-1.5 text-xs font-semibold text-white">
                    <PanelIcon icon={ShoppingBag} iconSize={14} aria-hidden="true" />
                    Ver sacola
                </div>
            </div>
        </figure>
    );
}

export default function MenuAppearanceCard({ restaurantId, initialColor, initialDarkMenu, profile }: {
    restaurantId: string;
    initialColor?: string | null;
    initialDarkMenu: boolean;
    profile: StoreProfilePreview;
}) {
    const plus = useRestaurantPlus(restaurantId);
    const [color, setColor] = useState(() => normalizeMenuBrandColor(initialColor) ?? DEFAULT_MENU_BRAND_COLOR);
    const [darkMenu, setDarkMenu] = useState(initialDarkMenu);
    const [themeStatus, setThemeStatus] = useState<SaveState>("idle");
    const [themeError, setThemeError] = useState<string | null>(null);
    const [salesFeature, setSalesFeature] = useState<PlusAppearanceFeature | null>(null);
    const [pickerOpen, setPickerOpen] = useState(false);
    const [draft, setDraft] = useState(color);
    const [warning, setWarning] = useState<{ chosen: string; recommended: string } | null>(null);
    const darkSelected = darkMenu && plus === true;
    const selected = plus === true ? color : DEFAULT_MENU_BRAND_COLOR;

    const saveTheme = async (enabled: boolean) => {
        if (themeStatus === "saving" || plus === null || enabled === darkSelected) return;
        if (!plus) {
            setSalesFeature("dark_menu");
            return;
        }

        setThemeStatus("saving");
        try {
            const response = await qrTableAuthenticatedFetch("/api/menu/dark-theme", {
                method: "PATCH",
                body: JSON.stringify({ restaurantId, enabled }),
            });
            const result = await response.json() as { enabled?: boolean; error?: string };
            if (!response.ok) {
                if (response.status === 403) {
                    void useSalesStore.getState().refreshPlus(restaurantId);
                    setSalesFeature("dark_menu");
                }
                throw new Error(result.error || "Não foi possível salvar o tema.");
            }
            setDarkMenu(result.enabled === true);
            setThemeStatus("saved");
        } catch (error) {
            setThemeStatus("error");
            setThemeError(error instanceof Error ? error.message : "Erro ao salvar o tema escuro.");
        }
    };

    const save = useAutoSave<string>(restaurantId, async value => {
        const response = await qrTableAuthenticatedFetch("/api/menu/brand-color", {
            method: "PATCH",
            body: JSON.stringify({ restaurantId, color: value }),
        });
        if (!response.ok) {
            if (response.status === 403) {
                void useSalesStore.getState().refreshPlus(restaurantId);
                setSalesFeature("menu_brand_color");
            }
            const result = await response.json().catch(() => null);
            throw new Error(result?.error || "Não foi possível salvar a cor.");
        }
    });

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
            setSalesFeature("menu_brand_color");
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
            setSalesFeature("menu_brand_color");
            return;
        }
        setDraft(selected);
        setPickerOpen(true);
    };

    const palette = (
        <div className="flex flex-wrap items-center gap-1 sm:gap-2">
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
                    <span aria-hidden="true" className={`${circleClasses} border-dashed border-gray-300 panel-border-standard bg-gradient-to-br from-white to-gray-100 text-gray-500 group-hover:border-brand group-hover:text-brand`}>
                        <PanelIcon icon={Plus} />
                    </span>
                )}
            </button>
        </div>
    );

    return (
        <>
            <PanelSection id="personalizar-cardapio" label="Personalize seu cardápio" hideHeading>
                <ConfigurationCard title="Personalize seu cardápio" plus={plus ?? undefined}>
                    <div className="mt-4 grid gap-5 md:grid-cols-2 md:items-start md:gap-6 lg:gap-8">
                        <div className="min-w-0 space-y-4">
                            <fieldset className="min-w-0">
                                <legend className="mb-2 text-sm panel-type-sm font-medium text-gray-900 panel-text-primary">Tema do cardápio</legend>
                                <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
                                    {THEMES.map(option => (
                                        <Tooltip key={option.label} text={option.dark && plus === false ? "Disponível com iMenu Plus. Assine o plano para ativar o tema escuro." : ""}>
                                            <button type="button" className={`${swatchClasses} inline-flex items-center gap-2 pr-2 text-sm panel-type-sm text-gray-700 panel-text-primary`}
                                                aria-pressed={darkSelected === option.dark}
                                                disabled={plus === null || themeStatus === "saving"}
                                                onClick={() => void saveTheme(option.dark)}>
                                                <Swatch color={option.color} selected={darkSelected === option.dark} />
                                                {option.label}
                                            </button>
                                        </Tooltip>
                                    ))}
                                </div>
                            </fieldset>
                            <fieldset className="min-w-0">
                                <legend className="mb-2 text-sm panel-type-sm font-medium text-gray-900 panel-text-primary">Cor de destaque</legend>
                                {palette}
                            </fieldset>
                            <div className="space-y-1 text-xs panel-type-xs text-gray-500 panel-text-secondary">
                                <p>O tema claro (branco) e o destaque laranja são o padrão.</p>
                                <a href="https://www.imenuapp.com.br/pizzaria-la-grucia-dark" target="_blank" rel="noopener noreferrer"
                                    className="inline-block font-medium text-brand panel-accent underline-offset-2 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand">
                                    Ver exemplo de tema escuro
                                </a>
                            </div>
                        </div>
                        <MenuPreview profile={profile} dark={darkSelected} color={selected} />
                    </div>
                </ConfigurationCard>
            </PanelSection>
            <SaveStatus status={themeStatus} />
            <SaveStatus status={save.status} />
            {themeError && <Toast message={themeError} type="error" onClose={() => setThemeError(null)} />}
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
            <IaPlusSalesModal open={salesFeature !== null} onClose={() => setSalesFeature(null)}
                restaurantId={restaurantId} contextFeature={salesFeature ?? "menu_brand_color"}
                contextMessage={salesFeature === "dark_menu"
                    ? "Com o iMenu Plus, ofereça seu cardápio com tema escuro."
                    : "Com o iMenu Plus, personalize o cardápio com as cores da sua marca."}
                onPaid={() => { setSalesFeature(null); return useSalesStore.getState().refreshPlus(restaurantId); }} />
        </>
    );
}
