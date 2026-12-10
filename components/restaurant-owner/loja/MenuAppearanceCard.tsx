"use client";

import { useContext, useId, useRef, useState, type CSSProperties, type PointerEvent } from "react";
import { createPortal } from "react-dom";
import { useAnchoredPopover } from "@/components/ui/useAnchoredPopover";
import { PanelStoreOpenContext } from "@/app/painel/PanelLayoutBase";
import Button from "@/components/ui/Button";
import Input from "@/components/ui/Input";
import { Check, ChevronRight, Lock, Plus, Search, ShoppingBag, TriangleAlert } from "lucide-react";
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
import { qrTableAuthenticatedFetch } from "@/lib/qr-table/clientApi";
import { DEFAULT_MENU_BRAND_COLOR, MENU_BRAND_COLOR_PRESETS, contrastRatio, getMenuBrandTokens, normalizeMenuBrandColor, recommendMenuBrandColor } from "@/lib/menu/brandColor";
import { MENU_EXAMPLE_IMAGES } from "@/lib/menu/itemImages";
import type { StoreProfilePreview } from "./StoreProfileManager";

const COLORS = MENU_BRAND_COLOR_PRESETS;

const THEMES = [
    { dark: false, label: "Claro", color: "#ffffff" },
    { dark: true, label: "Escuro", color: "#181818" },
];

type PlusAppearanceFeature = "dark_menu" | "menu_brand_color";

const PREVIEW_ITEMS = [
    { category: "Pizzas", name: "Pizza de exemplo", description: "Molho de tomate e muçarela", price: "R$ 39,90", image: MENU_EXAMPLE_IMAGES.pizza },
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
                    <span className="border-b-2 border-[var(--im-menu-action,#f14400)] px-1 py-1.5 font-semibold">Pizzas</span>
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
                <div className="mx-3 mb-3 flex items-center justify-center gap-2 rounded-lg bg-[var(--im-menu-action,#f14400)] px-3 py-2 text-[11px] font-semibold leading-4 text-white">
                    <PanelIcon icon={ShoppingBag} iconSize={14} aria-hidden="true" />
                    Ver sacola
                </div>
            </div>
        </figure>
    );
}

type Hsv = [number, number, number];

function hexToHsv(hex: string): Hsv {
    const [r, g, b] = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255);
    const max = Math.max(r, g, b), min = Math.min(r, g, b), delta = max - min;
    const hue = !delta ? 0 : max === r ? ((g - b) / delta + 6) % 6 : max === g ? (b - r) / delta + 2 : (r - g) / delta + 4;
    return [hue * 60, max ? delta / max * 100 : 0, max * 100];
}

function hsvToHex([h, s, v]: Hsv): string {
    const chroma = v / 100 * s / 100, x = chroma * (1 - Math.abs((h / 60) % 2 - 1));
    const m = v / 100 - chroma;
    const rgb = h < 60 ? [chroma, x, 0] : h < 120 ? [x, chroma, 0] : h < 180 ? [0, chroma, x] : h < 240 ? [0, x, chroma] : h < 300 ? [x, 0, chroma] : [chroma, 0, x];
    return "#" + rgb.map(c => Math.round((c + m) * 255).toString(16).padStart(2, "0")).join("");
}

function CustomColorPicker({ initial, onCancel, onChoose }: { initial: string; onCancel: () => void; onChoose: (color: string) => void }) {
    const [hex, setHex] = useState(initial);
    const [hsv, setHsv] = useState<Hsv>(() => hexToHsv(initial));
    const valid = /^#[0-9a-f]{6}$/i.test(hex);
    const clamp = (value: number) => Math.max(0, Math.min(100, value));
    const change = (next: Hsv) => { setHsv(next); setHex(hsvToHex(next)); };
    const pick = (event: PointerEvent<HTMLDivElement>) => {
        const rect = event.currentTarget.getBoundingClientRect();
        change([hsv[0], clamp((event.clientX - rect.left) / rect.width * 100), clamp((1 - (event.clientY - rect.top) / rect.height) * 100)]);
    };
    return (
        <div className="space-y-3 p-3">
            <div role="group" aria-label="Saturação e brilho" aria-description="Use as setas para ajustar a saturação e o brilho." tabIndex={0}
                className="relative aspect-square w-full touch-none cursor-crosshair rounded-lg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
                style={{ background: `linear-gradient(to top, #000, transparent), linear-gradient(to right, #fff, hsl(${hsv[0]} 100% 50%))` }}
                onPointerDown={event => { if (event.button !== 0) return; event.currentTarget.setPointerCapture(event.pointerId); pick(event); }}
                onPointerMove={event => { if (event.currentTarget.hasPointerCapture(event.pointerId)) pick(event); }}
                onKeyDown={event => {
                    const step = event.shiftKey ? 10 : 1;
                    const delta = ({ ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, step], ArrowDown: [0, -step] } as Record<string, number[]>)[event.key];
                    if (!delta) return;
                    event.preventDefault();
                    change([hsv[0], clamp(hsv[1] + delta[0]), clamp(hsv[2] + delta[1])]);
                }}>
                <span aria-hidden="true" className="pointer-events-none absolute size-4 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white shadow-[0_0_0_1px_#0006]" style={{ left: `${hsv[1]}%`, top: `${100 - hsv[2]}%`, backgroundColor: hsvToHex(hsv) }} />
            </div>
            <input aria-label="Tom" type="range" min={0} max={360} value={hsv[0]}
                className="block h-4 w-full cursor-pointer appearance-none rounded-full focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand [&::-webkit-slider-thumb]:size-4 [&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:rounded-full [&::-webkit-slider-thumb]:border-2 [&::-webkit-slider-thumb]:border-white [&::-webkit-slider-thumb]:bg-gray-800 [&::-webkit-slider-thumb]:shadow [&::-moz-range-thumb]:size-4 [&::-moz-range-thumb]:rounded-full [&::-moz-range-thumb]:border-2 [&::-moz-range-thumb]:border-white [&::-moz-range-thumb]:bg-gray-800"
                style={{ background: "linear-gradient(to right, #f00, #ff0, #0f0, #0ff, #00f, #f0f, #f00)" }}
                onChange={event => change([Number(event.target.value), hsv[1], hsv[2]])} />
            <div className="flex items-end gap-2">
                <span aria-hidden="true" className="size-11 shrink-0 rounded-lg border border-black/10" style={{ backgroundColor: valid ? hex : hsvToHex(hsv) }} />
                <div className="min-w-0 flex-1">
                    <Input label="Cor HEX" value={hex.toUpperCase()} maxLength={7} spellCheck={false} aria-invalid={!valid}
                        onChange={event => {
                            const value = event.target.value;
                            setHex(value);
                            if (/^#[0-9a-f]{6}$/i.test(value)) setHsv(hexToHsv(value));
                        }} />
                </div>
            </div>
            <div className="flex justify-end gap-2">
                <Button type="button" variant="secondary" onClick={onCancel}>Cancelar</Button>
                <Button type="button" disabled={!valid} onClick={() => onChoose(hex)}>Selecionar</Button>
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
    const [saved, setSaved] = useState(() => ({
        color: normalizeMenuBrandColor(initialColor) ?? DEFAULT_MENU_BRAND_COLOR,
        dark: initialDarkMenu,
    }));
    const [draft, setDraft] = useState<typeof saved | null>(null);
    const [saveStatus, setSaveStatus] = useState<SaveState>("idle");
    const saving = saveStatus === "saving";
    const savingRef = useRef(false);
    const [error, setError] = useState<string | null>(null);
    const [salesFeature, setSalesFeature] = useState<PlusAppearanceFeature | null>(null);
    const [warning, setWarning] = useState<{ chosen: string; recommended: string } | null>(null);
    const [pickerOpen, setPickerOpen] = useState(false);
    const pickerId = useId();
    const [pickerSession, setPickerSession] = useState(0);
    const picker = useAnchoredPopover(pickerOpen, setPickerOpen, 260, 260);
    const closePicker = () => { setPickerOpen(false); picker.trigger.current?.focus(); };
    const baseline = plus === true ? saved : { color: DEFAULT_MENU_BRAND_COLOR, dark: false };
    const appearance = draft ?? baseline;
    const darkSelected = appearance.dark;
    const selected = appearance.color;
    const dirty = selected !== baseline.color || darkSelected !== baseline.dark;

    const discard = () => {
        setDraft(null);
        setWarning(null);
        setPickerOpen(false);
        setError(null);
        if (saveStatus === "error") setSaveStatus("saved");
    };

    const saveAppearance = async () => {
        if (savingRef.current || plus === null) return;
        if (!plus) {
            setSalesFeature(darkSelected && selected === DEFAULT_MENU_BRAND_COLOR ? "dark_menu" : "menu_brand_color");
            return;
        }
        if (!dirty) return;
        savingRef.current = true;
        setPickerOpen(false);
        setError(null);
        setSaveStatus("saving");
        const patch = async (path: string, body: object, feature: PlusAppearanceFeature) => {
            const response = await qrTableAuthenticatedFetch(path, {
                method: "PATCH",
                body: JSON.stringify({ restaurantId, ...body }),
            });
            if (!response.ok) {
                if (response.status === 403) {
                    void useSalesStore.getState().refreshPlus(restaurantId);
                    setSalesFeature(feature);
                }
                const result = await response.json().catch(() => null);
                throw new Error(result?.error || "Não foi possível salvar o cardápio.");
            }
            return response.json();
        };
        try {
            if (selected !== saved.color) {
                const result = await patch("/api/menu/brand-color", { color: selected }, "menu_brand_color");
                const confirmed = normalizeMenuBrandColor(result.color) ?? DEFAULT_MENU_BRAND_COLOR;
                if (confirmed !== selected) throw new Error("Não foi possível confirmar a cor salva.");
                setSaved(previous => ({ ...previous, color: confirmed }));
            }
            if (darkSelected !== saved.dark) {
                const result = await patch("/api/menu/dark-theme", { enabled: darkSelected }, "dark_menu");
                if (result.enabled !== darkSelected) throw new Error("Não foi possível confirmar o tema salvo.");
                setSaved(previous => ({ ...previous, dark: result.enabled }));
            }
            setDraft(null);
            setSaveStatus("saved");
        } catch (caught) {
            setError(caught instanceof Error ? caught.message : "Não foi possível salvar o cardápio.");
            setSaveStatus("error");
        } finally {
            savingRef.current = false;
        }
    };

    const customColor = COLORS.some(option => option.color === selected) ? null : selected;
    const apply = (value: string) => {
        setWarning(null);
        setDraft({ ...appearance, color: value });
    };
    const choose = (value: string) => {
        const next = value.toLowerCase();
        if (next === selected) return;
        const recommended = recommendMenuBrandColor(next);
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
        <div className="relative">
            <div className="flex flex-wrap items-center gap-x-1 gap-y-5 pb-4 sm:gap-x-2">
                {COLORS.map(option => (
                    <button key={option.color} type="button"
                        onClick={() => { setPickerOpen(false); choose(option.color); }}
                        disabled={saving}
                        aria-label={option.label}
                        aria-pressed={selected === option.color}
                        title={plus === true ? option.label : undefined}
                        className={swatchClasses}>
                        <Swatch color={option.color} selected={selected === option.color} />
                        {option.color === DEFAULT_MENU_BRAND_COLOR && <span aria-hidden="true" className="absolute left-1/2 top-full -translate-x-1/2 pt-0.5 text-[10px] leading-3 text-gray-500 panel-text-secondary">Padrão</span>}
                    </button>
                ))}
                <button ref={picker.trigger} type="button" className={`${swatchClasses} group`} disabled={saving}
                    aria-label={pickerLabel} title={plus === true ? pickerLabel : undefined} aria-expanded={pickerOpen}
                    aria-haspopup="dialog" aria-controls={pickerOpen ? pickerId : undefined}
                    onClick={() => {
                        if (!pickerOpen) setPickerSession(value => value + 1);
                        setPickerOpen(!pickerOpen);
                    }}
                    onKeyDown={event => { if (event.key === "Escape" && pickerOpen) { event.stopPropagation(); closePicker(); } }}>
                    {pickerSwatch}
                </button>
            </div>
            {picker.mounted && createPortal(
                <div id={pickerId} ref={picker.popup} style={picker.style} className={picker.className}
                    role="dialog" aria-label="Escolher cor personalizada" aria-hidden={!pickerOpen} inert={!pickerOpen}
                    onTransitionEnd={picker.onTransitionEnd}
                    onKeyDown={event => { if (event.key === "Escape") { event.stopPropagation(); closePicker(); } }}>
                    <CustomColorPicker key={pickerSession} initial={selected} onCancel={closePicker}
                        onChoose={value => { closePicker(); choose(value); }} />
                </div>, document.body)}
        </div>
    );

    return (
        <>
            <PanelSection id="personalizar-cardapio" label="Personalize seu cardápio" hideHeading>
                <Card className="!p-3 sm:!p-4">
                    <div className="grid items-start gap-5 md:grid-cols-[minmax(0,1fr)_minmax(0,0.85fr)] md:gap-6 lg:gap-8">
                        <ConfigurationCard embedded className="md:flex md:flex-col md:self-stretch" title="Personalize seu cardápio" plus={plus === true ? true : undefined}
                            description="Veja como o tema e a cor de destaque aparecem para seus clientes.">
                            <div className="mt-6 flex flex-col gap-5 md:flex-1">
                                <div className="min-w-0" role="group" aria-labelledby="menu-theme-label">
                                    <div className="mb-2 flex items-center gap-x-2 sm:gap-x-3">
                                        <span id="menu-theme-label" className="shrink-0 text-sm panel-type-sm font-medium text-gray-900 panel-text-primary">Tema do cardápio</span>
                                        <a href="https://www.imenuapp.com.br/pizzaria-la-grucia-dark" target="_blank" rel="noopener noreferrer"
                                            className="min-w-0 text-[11px] leading-4 font-medium text-brand panel-accent underline-offset-2 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand sm:text-xs">
                                            Ver cardápio exemplo de tema Escuro
                                        </a>
                                    </div>
                                    <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
                                        {THEMES.map(option => (
                                                <button key={option.label} type="button" className={`${swatchClasses} inline-flex items-center gap-2 pr-2 text-sm panel-type-sm text-gray-700 panel-text-primary`}
                                                    aria-pressed={darkSelected === option.dark}
                                                    disabled={saving}
                                                    onClick={() => setDraft({ ...appearance, dark: option.dark })}>
                                                    <Swatch color={option.color} selected={darkSelected === option.dark} />
                                                    <span className="text-left">
                                                        <span className="block">{option.label}</span>
                                                        {!option.dark && <span className="block text-[10px] leading-3 text-gray-500 panel-text-secondary">Padrão</span>}
                                                    </span>
                                                </button>
                                        ))}
                                    </div>
                                </div>
                                <fieldset className="min-w-0">
                                    <legend className="mb-2 text-sm panel-type-sm font-medium text-gray-900 panel-text-primary">Cor de destaque</legend>
                                    {palette}
                                </fieldset>
                                <div className="-mt-2 grid grid-cols-2 gap-2 md:mt-auto md:flex md:justify-start">
                                    <Button type="button" variant="secondary" disabled={!dirty || saving} onClick={discard}>Descartar</Button>
                                    <Tooltip text="Recurso exclusivo do iMenu Plus" disabled={plus !== false} parentClassName="flex min-w-0 md:inline-flex">
                                        <Button type="button" className="w-full md:w-auto" loading={saving} disabled={plus === null || (plus === true && !dirty)}
                                            rightIcon={plus === false ? <PanelIcon icon={Lock} /> : undefined} onClick={() => void saveAppearance()}>Aplicar</Button>
                                    </Tooltip>
                                </div>
                            </div>
                        </ConfigurationCard>
                        <MenuPreview profile={profile} dark={darkSelected} color={selected} restaurantId={restaurantId} />
                    </div>
                </Card>
            </PanelSection>
            <SaveStatus status={saveStatus} />
            {error && <Toast message={error} type="error" onClose={() => setError(null)} />}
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
                cancelLabel="Manter minha cor"
                onCancel={() => { if (warning) apply(warning.chosen); }}
                inlineActions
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
