"use client";

import { useContext, useEffect, useId, useRef, useState, type CSSProperties } from "react";
import { PanelStoreOpenContext } from "@/app/painel/PanelLayoutBase";
import Button from "@/components/ui/Button";
import Input from "@/components/ui/Input";
import { Check, ChevronRight, Plus, Search, ShoppingBag, TriangleAlert } from "lucide-react";
import Card from "@/components/ui/Card";
import ConfigurationCard from "@/components/ui/ConfigurationCard";
import { PanelIcon } from "@/components/ui/PanelIcon";
import PanelSection from "@/components/ui/PanelSection";
import SaveStatus, { type SaveState } from "@/components/ui/SaveStatus";
import ConfirmModal from "@/components/ui/ConfirmModal";
import Toast from "@/components/ui/Toast";
import Tooltip from "@/components/ui/Tooltip";
import IaPlusSalesModal from "@/components/restaurant-owner/ia-vendas/IaPlusSalesModal";
import { useRestaurantPlus } from "@/lib/stores/restaurant-owner/creationStore";
import { useSalesStore } from "@/lib/stores/restaurant-owner/iaVendasStore";
import { useAutoSave } from "@/lib/utils/useAutoSave";
import { qrTableAuthenticatedFetch } from "@/lib/qr-table/clientApi";
import { DEFAULT_MENU_BRAND_COLOR, contrastRatio, getMenuBrandTokens, normalizeMenuBrandColor, recommendMenuBrandColor } from "@/lib/menu/brandColor";
import { MENU_EXAMPLE_IMAGES } from "@/lib/menu/itemImages";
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

const PREVIEW_ITEMS = [
    { category: "Pizzas", name: "Pizza de exemplo", description: "Molho de tomate e muçarela", price: "R$ 39,90", image: MENU_EXAMPLE_IMAGES.pizza },
    { category: "Bebidas", name: "Refrigerante 350 ml", description: "Lata gelada", price: "R$ 6,00", image: MENU_EXAMPLE_IMAGES.cola },
];

const swatchClasses = "relative inline-flex shrink-0 cursor-pointer items-center rounded-full outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand disabled:cursor-default";
const circleClasses = "flex size-9 shrink-0 items-center justify-center rounded-full border border-black/15";

function Swatch({ color, selected }: { color: string; selected: boolean }) {
    return (
        <span aria-hidden="true" className={circleClasses} style={{
            backgroundColor: color,
            backgroundImage: `linear-gradient(145deg, color-mix(in srgb, ${color} 66%, white), ${color} 58%, color-mix(in srgb, ${color} 82%, black))`,
            color: contrastRatio(color, "#ffffff") >= 4.5 ? "#ffffff" : "#111827",
        }}>
            <PanelIcon icon={Check} iconSize={18} className={selected ? "" : "invisible"} />
        </span>
    );
}

function MenuPreview({ profile, dark, color, restaurantId }: { profile: StoreProfilePreview; dark: boolean; color: string; restaurantId: string }) {
    const status = useContext(PanelStoreOpenContext);
    const isOpen = status?.restaurantId === restaurantId ? status.isOpen : null;
    return (
        <figure className="w-full max-w-60 self-center justify-self-center">
            <figcaption className="mb-2 text-center text-sm panel-type-sm font-medium text-gray-900 panel-text-primary">Prévia do cardápio</figcaption>
            <div className={`${dark ? "imenu-menu-theme-dark" : ""} flex min-h-[25rem] flex-col overflow-hidden rounded-[22px] border border-gray-200 bg-[var(--im-menu-bg,#fff)] text-[var(--im-menu-text,#111827)]`}
                style={getMenuBrandTokens(color, dark) as CSSProperties}>
                <div className="relative h-[5.375rem] shrink-0 overflow-hidden">
                    <img src={profile.bannerUrl || "/placeholders/banner.webp"} alt="" className="size-full object-cover" />
                    <div className="absolute inset-0 bg-gradient-to-t from-black/35 to-transparent" />
                    <span className="absolute right-3 top-3 flex size-6 items-center justify-center rounded-full bg-black/55 text-white">
                        <PanelIcon icon={Search} iconSize={12} aria-hidden="true" />
                    </span>
                </div>
                <div className="relative mx-3 -mt-4 flex items-center gap-2 rounded-xl border border-[var(--im-menu-border,#e5e7eb)] bg-[var(--im-menu-surface,#fff)] p-2.5">
                    {profile.logoUrl && <img src={profile.logoUrl} alt="" className="size-8 shrink-0 rounded-full border border-[var(--im-menu-border,#e5e7eb)] object-cover" />}
                    <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-semibold leading-5">{profile.name.trim() || "Sua loja"}</p>
                        <p className={`min-h-4 text-[10px] font-medium leading-4 ${isOpen ? "text-[var(--im-menu-success-text,#15803d)]" : "text-[var(--im-menu-error-text,#b91c1c)]"}`}>
                            {isOpen === null ? null : isOpen ? "Aberto" : "Fechado"}
                        </p>
                    </div>
                    <PanelIcon icon={ChevronRight} iconSize={12} className="shrink-0 text-[var(--im-menu-subtle,#6b7280)]" aria-hidden="true" />
                </div>
                <div className="mx-3 mt-2 flex gap-3 border-b border-[var(--im-menu-border,#e5e7eb)] text-[11px] leading-4" aria-hidden="true">
                    <span className="border-b-2 border-[var(--im-menu-action,#f14400)] px-1 py-1.5 font-semibold">Pizzas</span>
                    <span className="px-1 py-1.5 text-[var(--im-menu-muted,#4b5563)]">Bebidas</span>
                </div>
                <div className="flex flex-1 flex-col justify-evenly gap-2 px-3 py-2" aria-label="Produtos de exemplo">
                    {PREVIEW_ITEMS.map(item => (
                        <div key={item.category}>
                            <p className="mb-1 text-xs font-semibold leading-4">{item.category}</p>
                            <div className="flex items-center gap-2 rounded-lg border border-[var(--im-menu-border,#e5e7eb)] bg-[var(--im-menu-surface,#fff)] p-2">
                                <div className="min-w-0 flex-1">
                                    <p className="truncate text-[11px] font-semibold leading-4">{item.name}</p>
                                    <p className="truncate text-[10px] leading-4 text-[var(--im-menu-muted,#4b5563)]">{item.description}</p>
                                    <p className="mt-0.5 text-[11px] font-semibold leading-4">{item.price}</p>
                                </div>
                                <img src={item.image} alt="" className="size-12 shrink-0 rounded-md object-cover" />
                            </div>
                        </div>
                    ))}
                </div>
                <div className="mx-3 mb-3 flex items-center justify-center gap-2 rounded-lg bg-[var(--im-menu-action,#f14400)] px-3 py-2 text-[11px] font-semibold leading-4 text-white">
                    <PanelIcon icon={ShoppingBag} iconSize={14} aria-hidden="true" />
                    Ver sacola
                </div>
            </div>
        </figure>
    );
}

type Hsl = [number, number, number];

function hexToHsl(hex: string): Hsl {
    const [r, g, b] = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255);
    const max = Math.max(r, g, b), min = Math.min(r, g, b);
    const delta = max - min, light = (max + min) / 2;
    const hue = !delta ? 0 : max === r ? ((g - b) / delta + 6) % 6 : max === g ? (b - r) / delta + 2 : (r - g) / delta + 4;
    return [Math.round(hue * 60), delta ? Math.round(delta / (1 - Math.abs(2 * light - 1)) * 100) : 0, Math.round(light * 100)];
}

function hslToHex([h, s, l]: Hsl): string {
    const light = l / 100, a = s / 100 * Math.min(light, 1 - light);
    const channel = (n: number) => {
        const k = (n + h / 30) % 12;
        return Math.round(255 * (light - a * Math.max(-1, Math.min(k - 3, 9 - k, 1)))).toString(16).padStart(2, "0");
    };
    return "#" + channel(0) + channel(8) + channel(4);
}

function CustomColorPicker({ initial, onCancel, onChoose }: { initial: string; onCancel: () => void; onChoose: (color: string) => void }) {
    const [hex, setHex] = useState(initial);
    const [hsl, setHsl] = useState<Hsl>(() => hexToHsl(initial));
    const valid = /^#[0-9a-f]{6}$/i.test(hex);
    const tracks = [
        "linear-gradient(to right, #f00, #ff0, #0f0, #0ff, #00f, #f0f, #f00)",
        `linear-gradient(to right, hsl(${hsl[0]} 0% ${hsl[2]}%), hsl(${hsl[0]} 100% ${hsl[2]}%))`,
        `linear-gradient(to right, black, hsl(${hsl[0]} ${hsl[1]}% 50%), white)`,
    ];
    return (
        <div className="relative z-20 mt-1 w-72 max-w-full space-y-3 md:absolute md:left-0 md:top-full rounded-[10px] border border-gray-200 bg-white p-3 shadow-lg">
            {["Tom", "Saturação", "Luminosidade"].map((label, i) => (
                <label key={label} className="block text-xs font-medium text-gray-700 panel-text-primary">
                    {label}
                    <input type="range" min={0} max={i === 0 ? 360 : 100} value={hsl[i]}
                        className="mt-1 block h-5 w-full cursor-pointer appearance-none rounded-full focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand [&::-webkit-slider-thumb]:size-4 [&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:rounded-full [&::-webkit-slider-thumb]:border-2 [&::-webkit-slider-thumb]:border-white [&::-webkit-slider-thumb]:bg-gray-800 [&::-webkit-slider-thumb]:shadow [&::-moz-range-thumb]:size-4 [&::-moz-range-thumb]:rounded-full [&::-moz-range-thumb]:border-2 [&::-moz-range-thumb]:border-white [&::-moz-range-thumb]:bg-gray-800"
                        style={{ background: tracks[i] }}
                        onChange={event => {
                            const next: Hsl = [...hsl];
                            next[i] = Number(event.target.value);
                            setHsl(next);
                            setHex(hslToHex(next));
                        }} />
                </label>
            ))}
            <div className="flex items-end gap-2">
                <span aria-hidden="true" className="size-11 shrink-0 rounded-lg border border-black/10" style={{ backgroundColor: valid ? hex : hslToHex(hsl) }} />
                <div className="min-w-0 flex-1">
                    <Input label="Cor HEX" value={hex.toUpperCase()} maxLength={7} spellCheck={false} aria-invalid={!valid}
                        onChange={event => {
                            const value = event.target.value;
                            setHex(value);
                            if (/^#[0-9a-f]{6}$/i.test(value)) setHsl(hexToHsl(value));
                        }} />
                </div>
            </div>
            <div className="flex justify-end gap-2">
                <Button type="button" variant="secondary" onClick={onCancel}>Cancelar</Button>
                <Button type="button" disabled={!valid} onClick={() => onChoose(hex)}>Aplicar</Button>
            </div>
        </div>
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
    const [warning, setWarning] = useState<{ chosen: string; recommended: string } | null>(null);
    const [pickerOpen, setPickerOpen] = useState(false);
    const pickerId = useId();
    const paletteRef = useRef<HTMLDivElement>(null);
    const pickerTrigger = useRef<HTMLButtonElement>(null);
    const closePicker = () => { setPickerOpen(false); pickerTrigger.current?.focus(); };
    useEffect(() => {
        if (!pickerOpen) return;
        const dismiss = (event: PointerEvent) => {
            if (!paletteRef.current?.contains(event.target as Node)) setPickerOpen(false);
        };
        document.addEventListener("pointerdown", dismiss);
        return () => document.removeEventListener("pointerdown", dismiss);
    }, [pickerOpen]);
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
    const pickerLabel = customColor ? "Editar cor personalizada" : "Escolher outra cor";
    const pickerSwatch = customColor ? <Swatch color={customColor} selected /> : (
        <span aria-hidden="true" className="flex size-9 shrink-0 items-center justify-center rounded-full border border-dashed border-gray-400 bg-white text-gray-500 transition-colors group-hover:border-brand group-hover:text-brand">
            <PanelIcon icon={Plus} />
        </span>
    );

    const palette = (
        <div ref={paletteRef} className="relative" onBlur={event => {
            if (event.relatedTarget && !event.currentTarget.contains(event.relatedTarget)) setPickerOpen(false);
        }} onKeyDown={event => {
            if (event.key === "Escape" && pickerOpen) { event.stopPropagation(); closePicker(); }
        }}>
            <div className="flex flex-wrap items-center gap-x-1 gap-y-5 pb-4 sm:gap-x-2">
                {COLORS.map(option => (
                    <button key={option.color} type="button"
                        onClick={() => { setPickerOpen(false); choose(option.color); }}
                        disabled={plus === null}
                        aria-label={option.label}
                        aria-pressed={selected === option.color}
                        title={option.label}
                        className={swatchClasses}>
                        <Swatch color={option.color} selected={selected === option.color} />
                        {option.color === DEFAULT_MENU_BRAND_COLOR && <span aria-hidden="true" className="absolute left-1/2 top-full -translate-x-1/2 pt-0.5 text-[10px] leading-3 text-gray-500 panel-text-secondary">Padrão</span>}
                    </button>
                ))}
                <button ref={pickerTrigger} type="button" className={`${swatchClasses} group`} disabled={plus === null}
                    aria-label={pickerLabel} title={pickerLabel} aria-expanded={plus === true ? pickerOpen : undefined}
                    aria-controls={pickerOpen ? pickerId : undefined}
                    onClick={() => plus === true ? setPickerOpen(open => !open) : setSalesFeature("menu_brand_color")}>
                    {pickerSwatch}
                </button>
            </div>
            {pickerOpen && plus === true && <div id={pickerId}>
                <CustomColorPicker initial={selected} onCancel={closePicker}
                    onChoose={value => { closePicker(); choose(value); }} />
            </div>}
        </div>
    );

    return (
        <>
            <PanelSection id="personalizar-cardapio" label="Personalize seu cardápio" hideHeading>
                <Card className="!p-3 sm:!p-4">
                    <div className="grid items-start gap-5 md:grid-cols-[minmax(0,1fr)_minmax(0,0.85fr)] md:gap-6 lg:gap-8">
                        <ConfigurationCard embedded title="Personalize seu cardápio" plus={plus ?? undefined}
                            className="md:flex md:flex-col md:self-stretch"
                            description="Veja como o tema e a cor de destaque aparecem para seus clientes.">
                            <div className="mt-5 space-y-5 md:my-auto md:py-4">
                                <div className="min-w-0" role="group" aria-labelledby="menu-theme-label">
                                    <div className="mb-2 flex items-baseline gap-x-2 sm:gap-x-3">
                                        <span id="menu-theme-label" className="shrink-0 text-sm panel-type-sm font-medium text-gray-900 panel-text-primary">Tema do cardápio</span>
                                        <a href="https://www.imenuapp.com.br/pizzaria-la-grucia-dark" target="_blank" rel="noopener noreferrer"
                                            className="min-w-0 text-[11px] leading-4 font-medium text-brand panel-accent underline-offset-2 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand sm:text-xs">
                                            Ver cardápio exemplo de tema Escuro
                                        </a>
                                    </div>
                                    <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
                                        {THEMES.map(option => (
                                            <Tooltip key={option.label} text={option.dark && plus === false ? "Disponível com iMenu Plus. Assine o plano para ativar o tema escuro." : ""}>
                                                <button type="button" className={`${swatchClasses} inline-flex items-center gap-2 pr-2 text-sm panel-type-sm text-gray-700 panel-text-primary`}
                                                    aria-pressed={darkSelected === option.dark}
                                                    disabled={plus === null || themeStatus === "saving"}
                                                    onClick={() => void saveTheme(option.dark)}>
                                                    <Swatch color={option.color} selected={darkSelected === option.dark} />
                                                    <span className="text-left">
                                                        <span className="block">{option.label}</span>
                                                        {!option.dark && <span className="block text-[10px] leading-3 text-gray-500 panel-text-secondary">Padrão</span>}
                                                    </span>
                                                </button>
                                            </Tooltip>
                                        ))}
                                    </div>
                                </div>
                                <fieldset className="min-w-0">
                                    <legend className="mb-2 text-sm panel-type-sm font-medium text-gray-900 panel-text-primary">Cor de destaque</legend>
                                    {palette}
                                </fieldset>
                            </div>
                        </ConfigurationCard>
                        <MenuPreview profile={profile} dark={darkSelected} color={selected} restaurantId={restaurantId} />
                    </div>
                </Card>
            </PanelSection>
            <SaveStatus status={themeStatus} />
            <SaveStatus status={save.status} />
            {themeError && <Toast message={themeError} type="error" onClose={() => setThemeError(null)} />}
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
