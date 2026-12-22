"use client";

import { useEffect, useState } from "react";
import Button from "@/components/ui/Button";
import ConfigurationCard from "@/components/ui/ConfigurationCard";
import SaveStatus from "@/components/ui/SaveStatus";
import IaPlusSalesModal from "@/components/restaurant-owner/ia-vendas/IaPlusSalesModal";
import { IA_PLUS_MENU_ORDERING } from "@/lib/addons/products";
import { qrTableAuthenticatedFetch } from "@/lib/qr-table/clientApi";
import { useCreationStore, useRestaurantPlus } from "@/lib/stores/restaurant-owner/creationStore";
import { useSalesStore } from "@/lib/stores/restaurant-owner/iaVendasStore";
import { useAutoSave } from "@/lib/utils/useAutoSave";
import type { Category } from "@/lib/types/types";

type Settings = { enabled: boolean; pinned: string[] };
type Data = Settings & { lift: number | null };

async function requestSettings(id: string, settings?: Settings) {
    const checkedAt = Date.now();
    const response = await qrTableAuthenticatedFetch(`/api/restaurants/${id}/menu-order`, {
        method: settings ? "PATCH" : "GET",
        body: settings ? JSON.stringify(settings) : undefined,
    });
    if (response.status === 403 && (await response.clone().json().catch(() => null))?.code === "PLUS_REQUIRED") {
        useCreationStore.getState().rememberPlus(id, false, checkedAt);
        void useSalesStore.getState().refreshPlus(id, true);
    }
    return response;
}

export default function MenuOrderingSection({ restaurantId, categories }: { restaurantId: string; categories: Category[] }) {
    const [data, setData] = useState<Data | null>(null);
    const [failed, setFailed] = useState(false);
    const [pending, setPending] = useState<boolean | null>(null);
    const plus = useRestaurantPlus(restaurantId);
    const [salesOpen, setSalesOpen] = useState(false);
    const save = useAutoSave<Settings>(plus === true ? restaurantId : null, async settings => {
        const response = await requestSettings(restaurantId, settings);
        if (response.status === 403 && (await response.clone().json().catch(() => null))?.code === "PLUS_REQUIRED") setSalesOpen(true);
        if (!response.ok) throw new Error("Não foi possível salvar a ordenação do cardápio.");
    });

    useEffect(() => {
        if (plus !== true) {
            setData(null);
            setPending(null);
            setFailed(false);
            return;
        }
        if (failed) return;
        let active = true;
        requestSettings(restaurantId).then(async response => {
            if (!response.ok) throw new Error("Não foi possível carregar a ordenação.");
            return response.json();
        })
            .then(value => { if (active) setData(value); })
            .catch(() => { if (active) setFailed(true); });
        return () => { active = false; };
    }, [restaurantId, failed, plus]);

    function change(enabled: boolean, pinned: string[]) {
        if (plus === false) {
            setSalesOpen(true);
            return;
        }
        if (plus !== true) return;
        if (!data) {
            setPending(enabled);
            return;
        }
        const validPins = pinned.filter(id => categories.some(category => category.id === id));
        setData({ ...data, enabled, pinned: validPins, lift: null });
        save.schedule({ enabled, pinned: validPins });
    }

    // Wait for the saved pins before applying an early switch click.
    useEffect(() => {
        if (plus !== true || !data || pending === null) return;
        setPending(null);
        change(pending, data.pinned);
    }, [data, pending, plus]);

    return <><ConfigurationCard
        title={IA_PLUS_MENU_ORDERING.title}
        mobileTitle={<span className="block text-balance">{IA_PLUS_MENU_ORDERING.title.replace("com IA", "com\u00a0IA")}</span>}
        plus={plus ?? undefined}
        description={<>
            {IA_PLUS_MENU_ORDERING.description}
            {plus === true && data?.enabled && data.lift !== null && <span className="mt-1 block font-medium text-green-700">
                +{data.lift.toLocaleString("pt-BR")}% em faturamento por visitante
            </span>}
        </>}
        checked={plus === true && (pending ?? data?.enabled ?? false)}
        disabled={plus === null || (plus === true && failed)}
        onChange={enabled => change(enabled, data?.pinned ?? [])}
        collapse={{}}
        toggleTooltip={plus === false ? "Disponível com iMenu Plus. Assine o plano para ativar a otimização automática do cardápio." : undefined}
        footer={<>
            {plus === true && failed && <div className="mt-3 space-y-2">
                <p role="alert" className="text-sm panel-type-sm text-red-700">Não foi possível carregar a ordenação.</p>
                <Button variant="secondary" onClick={() => setFailed(false)}>Tentar novamente</Button>
            </div>}
            <SaveStatus status={plus !== true ? "idle" : failed ? "error" : pending !== null ? "saving" : save.status} />
        </>}
    >
        {plus === false && <Button variant="secondary" onClick={() => setSalesOpen(true)}>Desbloquear otimização de cardápio</Button>}
        {plus === true && data && <fieldset>
            <legend className="font-medium">Fixar categorias</legend>
            <p className="mt-1 text-sm panel-type-sm text-gray-500 panel-text-secondary">
                {categories.length ? "As abas marcadas ficam na posição atual. A IA ainda ordena os produtos dentro delas." : "Cadastre as categorias no cardápio para começar."}
            </p>
            <div className="mt-3 grid gap-2 sm:grid-cols-2">
                {categories.map(category => <label key={category.id} className="flex min-w-0 cursor-pointer items-center gap-3 rounded-xl panel-radius-card border panel-control-border border-gray-200 panel-border-standard p-3">
                    <input type="checkbox" className="h-4 w-4 shrink-0 cursor-pointer accent-brand"
                        checked={data.pinned.includes(category.id)}
                        onChange={event => change(data.enabled, event.target.checked
                            ? [...data.pinned, category.id] : data.pinned.filter(id => id !== category.id))} />
                    <span className="min-w-0 [overflow-wrap:anywhere]">{category.name}</span>
                </label>)}
            </div>
        </fieldset>}
    </ConfigurationCard>
    <IaPlusSalesModal open={salesOpen} onClose={() => setSalesOpen(false)}
        restaurantId={restaurantId} contextFeature={IA_PLUS_MENU_ORDERING.id}
        contextMessage="Com o iMenu Plus, organize seu cardápio automaticamente para vender mais."
        onPaid={() => { setSalesOpen(false); return useSalesStore.getState().refreshPlus(restaurantId, true); }}
    />
    </>;
}
