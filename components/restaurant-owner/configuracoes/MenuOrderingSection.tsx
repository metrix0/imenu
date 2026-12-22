"use client";

import { useEffect, useState } from "react";
import Button from "@/components/ui/Button";
import ConfigurationCard from "@/components/ui/ConfigurationCard";
import SaveStatus from "@/components/ui/SaveStatus";
import { qrTableAuthenticatedFetch } from "@/lib/qr-table/clientApi";
import { useAutoSave } from "@/lib/utils/useAutoSave";

type Settings = { enabled: boolean; pinned: string[] };
type Data = Settings & { categories: { id: string; name: string }[]; lift: number | null };

async function requestSettings(id: string, settings?: Settings) {
    const response = await qrTableAuthenticatedFetch(`/api/restaurants/${id}/menu-order`, {
        method: settings ? "PATCH" : "GET",
        body: settings ? JSON.stringify(settings) : undefined,
    });
    if (!response.ok) throw new Error("Não foi possível acessar a ordenação do cardápio.");
    return response;
}

export default function MenuOrderingSection({ restaurantId }: { restaurantId: string }) {
    const [data, setData] = useState<Data | null>(null);
    const [failed, setFailed] = useState(false);
    const [pending, setPending] = useState<boolean | null>(null);
    const save = useAutoSave<Settings>(restaurantId, settings => requestSettings(restaurantId, settings));

    useEffect(() => {
        if (failed) return;
        let active = true;
        requestSettings(restaurantId).then(response => response.json())
            .then(value => { if (active) setData(value); })
            .catch(() => { if (active) setFailed(true); });
        return () => { active = false; };
    }, [restaurantId, failed]);

    function change(enabled: boolean, pinned: string[]) {
        if (!data) {
            setPending(enabled);
            return;
        }
        setData({ ...data, enabled, pinned, lift: null });
        save.schedule({ enabled, pinned });
    }

    // Wait for the saved pins before applying an early switch click.
    useEffect(() => {
        if (!data || pending === null) return;
        setPending(null);
        change(pending, data.pinned);
    }, [data, pending]);

    return <ConfigurationCard
        title="Ordenação automática com IA"
        mobileTitle={<span className="block text-balance">Ordenação automática com&nbsp;IA</span>}
        description={<>
            A IA ajusta a ordem das categorias e dos produtos com base nas vendas e no horário.
            {data?.enabled && data.lift !== null && <span className="mt-1 block font-medium text-green-700">
                +{data.lift.toLocaleString("pt-BR")}% em faturamento por visitante
            </span>}
        </>}
        checked={pending ?? data?.enabled ?? false}
        disabled={failed}
        onChange={enabled => change(enabled, data?.pinned ?? [])}
        collapse={{}}
        footer={<>
            {failed && <div className="mt-3 space-y-2">
                <p role="alert" className="text-sm panel-type-sm text-red-700">Não foi possível carregar a ordenação.</p>
                <Button variant="secondary" onClick={() => setFailed(false)}>Tentar novamente</Button>
            </div>}
            <SaveStatus status={failed ? "error" : pending !== null ? "saving" : save.status} />
        </>}
    >
        {data && <fieldset>
            <legend className="font-medium">Fixar categorias</legend>
            <p className="mt-1 text-sm panel-type-sm text-gray-500 panel-text-secondary">
                {data.categories.length ? "As abas marcadas ficam na posição atual. A IA ainda ordena os produtos dentro delas." : "Cadastre as categorias no cardápio para começar."}
            </p>
            <div className="mt-3 grid gap-2 sm:grid-cols-2">
                {data.categories.map(category => <label key={category.id} className="flex min-w-0 cursor-pointer items-center gap-3 rounded-xl panel-radius-card border panel-control-border border-gray-200 panel-border-standard p-3">
                    <input type="checkbox" className="h-4 w-4 shrink-0 cursor-pointer accent-brand"
                        checked={data.pinned.includes(category.id)}
                        onChange={event => change(data.enabled, event.target.checked
                            ? [...data.pinned, category.id] : data.pinned.filter(id => id !== category.id))} />
                    <span className="min-w-0 [overflow-wrap:anywhere]">{category.name}</span>
                </label>)}
            </div>
        </fieldset>}
    </ConfigurationCard>;
}
