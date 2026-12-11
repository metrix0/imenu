"use client";

import { useRef, useState } from "react";
import Button from "@/components/ui/Button";
import { Lock } from "lucide-react";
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
import { DEFAULT_MENU_BRAND_COLOR, normalizeMenuBrandColor } from "@/lib/menu/brandColor";
import type { StoreProfilePreview } from "./StoreProfileManager";

import MenuAppearanceControls, { type MenuAppearance } from "./MenuAppearanceControls";
import MenuPreview from "./MenuPreview";

type PlusAppearanceFeature = "dark_menu" | "menu_brand_color";

export default function MenuAppearanceCard({ restaurantId, initialColor, initialDarkMenu, profile, autosave }: {
    restaurantId: string;
    initialColor?: string | null;
    initialDarkMenu: boolean;
    profile: StoreProfilePreview;
    autosave?: { appearance: MenuAppearance; onChange: (appearance: MenuAppearance) => void };
}) {
    const restaurantPlus = useRestaurantPlus(restaurantId);
    const plus = autosave ? true : restaurantPlus;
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
    const appearance = autosave?.appearance ?? draft ?? baseline;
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
            <PanelSection id={autosave ? "onboarding-personalizar-cardapio" : "personalizar-cardapio"} label="Personalize seu cardápio" hideHeading>
                <Card>
                    <div className="grid items-start gap-5 md:grid-cols-[minmax(0,1fr)_minmax(0,0.85fr)] md:gap-6 lg:gap-8">
                        <ConfigurationCard embedded className="md:flex md:flex-col md:self-stretch" title="Personalize seu cardápio" plus={!autosave && plus === true ? true : undefined}
                            description="Veja como o tema e a cor de destaque aparecem para seus clientes.">
                            <div className="mt-6 flex flex-col gap-5 md:flex-1">
                                <MenuAppearanceControls appearance={appearance} onChange={autosave?.onChange ?? setDraft} saving={saving} showSwatchTitles={plus === true}>
                                    {!autosave && <div className="-mt-2 grid grid-cols-2 gap-2 md:mt-auto md:flex md:justify-start">
                                        <Button type="button" variant="secondary" disabled={!dirty || saving} onClick={discard}>Descartar</Button>
                                        <Tooltip text="Recurso exclusivo do iMenu Plus" disabled={plus !== false} parentClassName="flex min-w-0 md:inline-flex">
                                            <Button type="button" className="w-full md:w-auto" loading={saving} disabled={plus === null || (plus === true && !dirty)}
                                                rightIcon={plus === false ? <PanelIcon icon={Lock} /> : undefined} onClick={() => void saveAppearance()}>Aplicar</Button>
                                        </Tooltip>
                                    </div>}
                                </MenuAppearanceControls>
                            </div>
                        </ConfigurationCard>
                        <MenuPreview profile={profile} dark={darkSelected} color={selected} restaurantId={restaurantId} />
                    </div>
                </Card>
            </PanelSection>
            {!autosave && <SaveStatus status={saveStatus} />}
            {error && <Toast message={error} type="error" onClose={() => setError(null)} />}
            {!autosave && <IaPlusSalesModal open={salesFeature !== null} onClose={() => setSalesFeature(null)}
                restaurantId={restaurantId} contextFeature={salesFeature ?? "menu_brand_color"}
                contextMessage={salesFeature === "dark_menu"
                    ? "Com o iMenu Plus, ofereça seu cardápio com tema escuro."
                    : "Com o iMenu Plus, personalize o cardápio com as cores da sua marca."}
                onPaid={() => { setSalesFeature(null); return useSalesStore.getState().refreshPlus(restaurantId); }} />}
        </>
    );
}
