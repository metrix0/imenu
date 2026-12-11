"use client";

import { useContext, useRef, useState, type CSSProperties } from "react";
import { PanelStoreOpenContext } from "@/app/painel/PanelLayoutBase";
import Button from "@/components/ui/Button";
import { ChevronRight, Lock, Search, ShoppingBag } from "lucide-react";
import Card from "@/components/ui/Card";
import ConfigurationCard from "@/components/ui/ConfigurationCard";
import { PanelIcon } from "@/components/ui/PanelIcon";
import PanelSection from "@/components/ui/PanelSection";
import SaveStatus, { type SaveState } from "@/components/ui/SaveStatus";
import Toast from "@/components/ui/Toast";
import Tooltip from "@/components/ui/Tooltip";
import IaPlusSalesModal from "@/components/restaurant-owner/ia-vendas/IaPlusSalesModal";
import { useRestaurantPlus } from "@/lib/stores/restaurant-owner/creationStore";
import { useSalesStore } from "@/lib/stores/restaurant-owner/iaVendasStore";
import { qrTableAuthenticatedFetch } from "@/lib/qr-table/clientApi";
import { DEFAULT_MENU_BRAND_COLOR, getMenuBrandTokens, normalizeMenuBrandColor } from "@/lib/menu/brandColor";
import { MENU_EXAMPLE_IMAGES } from "@/lib/menu/itemImages";
import type { StoreProfilePreview } from "./StoreProfileManager";

import MenuAppearanceControls from "./MenuAppearanceControls";

type PlusAppearanceFeature = "dark_menu" | "menu_brand_color";

const PREVIEW_ITEMS = [
    { category: "Pizzas", name: "Pizza de exemplo", description: "Molho de tomate e muçarela", price: "R$ 39,90", image: MENU_EXAMPLE_IMAGES.pizza },
];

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
    const baseline = plus === true ? saved : { color: DEFAULT_MENU_BRAND_COLOR, dark: false };
    const appearance = draft ?? baseline;
    const darkSelected = appearance.dark;
    const selected = appearance.color;
    const dirty = selected !== baseline.color || darkSelected !== baseline.dark;

    const discard = () => {
        setDraft(null);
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

    return (
        <>
            <PanelSection id="personalizar-cardapio" label="Personalize seu cardápio" hideHeading>
                <Card>
                    <div className="grid items-start gap-5 md:grid-cols-[minmax(0,1fr)_minmax(0,0.85fr)] md:gap-6 lg:gap-8">
                        <ConfigurationCard embedded className="md:flex md:flex-col md:self-stretch" title="Personalize seu cardápio" plus={plus === true ? true : undefined}
                            description="Veja como o tema e a cor de destaque aparecem para seus clientes.">
                            <div className="mt-6 flex flex-col gap-5 md:flex-1">
                                <MenuAppearanceControls appearance={appearance} onChange={setDraft} saving={saving} showSwatchTitles={plus === true}>
                                    <div className="-mt-2 grid grid-cols-2 gap-2 md:mt-auto md:flex md:justify-start">
                                        <Button type="button" variant="secondary" disabled={!dirty || saving} onClick={discard}>Descartar</Button>
                                        <Tooltip text="Recurso exclusivo do iMenu Plus" disabled={plus !== false} parentClassName="flex min-w-0 md:inline-flex">
                                            <Button type="button" className="w-full md:w-auto" loading={saving} disabled={plus === null || (plus === true && !dirty)}
                                                rightIcon={plus === false ? <PanelIcon icon={Lock} /> : undefined} onClick={() => void saveAppearance()}>Aplicar</Button>
                                        </Tooltip>
                                    </div>
                                </MenuAppearanceControls>
                            </div>
                        </ConfigurationCard>
                        <MenuPreview profile={profile} dark={darkSelected} color={selected} restaurantId={restaurantId} />
                    </div>
                </Card>
            </PanelSection>
            <SaveStatus status={saveStatus} />
            {error && <Toast message={error} type="error" onClose={() => setError(null)} />}
            <IaPlusSalesModal open={salesFeature !== null} onClose={() => setSalesFeature(null)}
                restaurantId={restaurantId} contextFeature={salesFeature ?? "menu_brand_color"}
                contextMessage={salesFeature === "dark_menu"
                    ? "Com o iMenu Plus, ofereça seu cardápio com tema escuro."
                    : "Com o iMenu Plus, personalize o cardápio com as cores da sua marca."}
                onPaid={() => { setSalesFeature(null); return useSalesStore.getState().refreshPlus(restaurantId); }} />
        </>
    );
}
