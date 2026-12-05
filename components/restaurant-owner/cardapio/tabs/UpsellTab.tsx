"use client";

import { menuImageVariantUrl } from "@/lib/menu/itemImages";

import ScrollLoading from "@/components/ui/ScrollLoading";
import { useEffect, useRef, useState, useMemo } from "react";
import { supabase } from "@/lib/database/supabaseClient";
import { MenuItemType } from "@/components/restaurant-owner/cardapio/MenuItemRow";
import Badge from "@/components/ui/Badge";
import { faLock as faBadgeLock, faCheck as faBadgeCheck } from "@fortawesome/free-solid-svg-icons";
import Modal from "@/components/ui/Modal";
import Input from "@/components/ui/Input";
import { PanelIcon, iconVariants as badgeIconVariants } from "@/components/ui/PanelIcon";

import ListLoader from "@/components/ui/ListLoader";
import Switch from "@/components/ui/Switch";
import Card from "@/components/ui/Card";
import SaveStatus from "@/components/ui/SaveStatus";
import Tooltip from "@/components/ui/Tooltip";
import IaPlusSalesModal from "@/components/restaurant-owner/ia-vendas/IaPlusSalesModal";
import { useRestaurantPlus } from "@/lib/stores/restaurant-owner/creationStore";
import { useSalesStore } from "@/lib/stores/restaurant-owner/iaVendasStore";
import { Trash2 as LucideTrash2, Plus as LucidePlus, Lock as BadgeLockIcon, Check as BadgeCheckIcon } from "lucide-react";

type Props = {
    restaurantId: string;
    items: MenuItemType[];
};

export default function UpsellTab({ restaurantId, items }: Props) {
    const [selected, setSelected] = useState<MenuItemType[]>([]);
    const [open, setOpen] = useState(false);
    const [search, setSearch] = useState("");
    const [dragIndex, setDragIndex] = useState<number | null>(null);
    const bufferRef = useRef<NodeJS.Timeout | null>(null);
    const [loading, setLoading] = useState(true);
    const [automaticEnabled, setAutomaticEnabled] = useState(false);
    const [automaticLoading, setAutomaticLoading] = useState(true);
    const [automaticSaving, setAutomaticSaving] = useState(false);
    const [automaticError, setAutomaticError] = useState<string | null>(null);
    const plusActive = useRestaurantPlus(restaurantId);
    const [plusModalOpen, setPlusModalOpen] = useState(false);

    useEffect(() => {
        const load = async () => {
            setLoading(true);

            const { data } = await supabase
                .from("upsell")
                .select("item_id, position")
                .eq("restaurant_id", restaurantId)
                .order("position", { ascending: true });

            if (data) {
                const ordered = data
                    .map(u => items.find(i => i.id === u.item_id))
                    .filter(Boolean) as MenuItemType[];

                setSelected(ordered);
            }

            setLoading(false);
        };

        load();
    }, [restaurantId, items]);

    // Load upsells (ORDERED)
    useEffect(() => {
        const load = async () => {
            const { data } = await supabase
                .from("upsell")
                .select("item_id, position")
                .eq("restaurant_id", restaurantId)
                .order("position", { ascending: true });

            if (!data) return;

            const ordered = data
                .map(u => items.find(i => i.id === u.item_id))
                .filter(Boolean) as MenuItemType[];

            setSelected(ordered);
        };

        load();
    }, [restaurantId, items]);

    useEffect(() => {
        let active = true;
        setAutomaticLoading(true);
        setAutomaticError(null);
        supabase.from("automatic_upsell").select("enabled")
            .eq("restaurant_id", restaurantId).maybeSingle()
            .then(({ data, error }) => {
                if (!active) return;
                if (error) setAutomaticError("Não foi possível carregar o Upsell Automático.");
                else setAutomaticEnabled(Boolean(data?.enabled));
                setAutomaticLoading(false);
            });
        return () => { active = false; };
    }, [restaurantId]);

    const toggleAutomatic = async () => {
        if (plusActive === false) {
            setPlusModalOpen(true);
            return;
        }
        if (plusActive === null) return;
        if (automaticSaving || automaticLoading) return;
        const next = !automaticEnabled;
        setAutomaticSaving(true);
        setAutomaticError(null);
        const { error } = await supabase.from("automatic_upsell").upsert(
            { restaurant_id: restaurantId, enabled: next },
            { onConflict: "restaurant_id" }
        );
        if (error) {
            if (error.code === "42501") {
                void useSalesStore.getState().refreshPlus(restaurantId);
                setPlusModalOpen(true);
            }
            setAutomaticError("Não foi possível salvar. Tente novamente.");
        }
        else setAutomaticEnabled(next);
        setAutomaticSaving(false);
    };

    // Buffered sync WITH POSITION
    const sync = (next: MenuItemType[]) => {
        setSelected(next);

        if (bufferRef.current) clearTimeout(bufferRef.current);

        bufferRef.current = setTimeout(async () => {
            await supabase.from("upsell").delete().eq("restaurant_id", restaurantId);

            if (next.length) {
                await supabase.from("upsell").insert(
                    next.map((i, index) => ({
                        restaurant_id: restaurantId,
                        item_id: i.id,
                        position: index
                    }))
                );
            }
        }, 500);
    };

    const addItem = (item: MenuItemType) => {
        if (selected.length >= 5) return;
        if (selected.some(i => i.id === item.id)) return;

        sync([...selected, item]);
        setOpen(false);
        setSearch("");
    };

    const removeItem = (id: string) => {
        sync(selected.filter(i => i.id !== id));
    };

    // Drag reorder
    const onDragStart = (index: number) => {
        setDragIndex(index);
    };

    const onDragOver = (index: number) => {
        if (dragIndex === null || dragIndex === index) return;

        const next = [...selected];
        const [moved] = next.splice(dragIndex, 1);
        next.splice(index, 0, moved);

        setDragIndex(index);
        sync(next);
    };

    const filteredItems = useMemo(() => {
        const q = search.toLowerCase();
        return items.filter(
            i =>
                !selected.some(s => s.id === i.id) &&
                i.name.toLowerCase().includes(q)
        );
    }, [items, selected, search]);

    return (
        <div className="space-y-6">
            <Card className="border panel-control-border border-gray-200 panel-border-standard shadow-sm panel-surface-shadow">
                <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
                    <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                            <h2 className="text-xl panel-type-xl font-medium text-gray-900 panel-text-primary">Upsell Automático</h2>
                            {plusActive !== null && (
                                <Badge variant={plusActive ? "success" : "orange"} icon={plusActive ? badgeIconVariants(BadgeCheckIcon, faBadgeCheck) : badgeIconVariants(BadgeLockIcon, faBadgeLock)}>{plusActive ? "Plano ativo" : "Incluso no iMenu Plus"}</Badge>
                            )}
                        </div>
                        <p id="automatic-upsell-description" className="mt-2 text-sm panel-type-sm text-gray-500 panel-text-secondary">
                            Analisa periodicamente os itens e categorias mais comprados juntos para sugerir produtos relacionados ao carrinho.
                            Sem histórico suficiente, mantém as sugestões manuais abaixo.
                        </p>
                        {automaticError && <p className="mt-2 text-xs panel-type-xs text-red-600" role="alert">{automaticError}</p>}
                    </div>
                    <div className="flex shrink-0 items-start gap-3">
                        <SaveStatus status={automaticError ? "error" : automaticSaving ? "saving" : "saved"} />
                        <Tooltip text={plusActive === false ? "Disponível com iMenu Plus. Assine o plano para desbloquear o Upsell Automático." : ""} parentClassName="!block">
                            <Switch
                                checked={plusActive === true && automaticEnabled}
                                aria-label="Upsell Automático"
                                aria-describedby="automatic-upsell-description"
                                disabled={automaticLoading || automaticSaving || plusActive === null}
                                onClick={toggleAutomatic}
                            />
                        </Tooltip>
                    </div>
                </div>
            </Card>
            <div>
                <h2 className="text-xl panel-type-xl font-semibold panel-weight-medium">
                    Upsells {selected.length}/5
                </h2>
                <p className="text-sm panel-type-sm text-gray-600 panel-text-secondary mt-1">
                    Estes itens ficarão em destaque no Carrinho, em "Adicione também".{" "}
                    <b>Recomendação: Bebidas e sobremesas</b>
                </p>
            </div>

            {loading && (
                <ListLoader lines={4}/>
            )}
            {
                !loading && (
                    <>
                        {/* Selected items */}
                        <div className="flex gap-3 flex-wrap">
                            {selected.map((item, index) => (
                                <div
                                    key={item.id}
                                    draggable
                                    onDragStart={() => onDragStart(index)}
                                    onDragOver={e => {
                                        e.preventDefault();
                                        onDragOver(index);
                                    }}
                                    className="relative border panel-control-border border-gray-200 panel-border-standard shadow-sm panel-surface-shadow rounded-xl panel-radius-card cursor-move overflow-hidden pb-4 aspect-square w-40"
                                >
                                    {/* Delete (NO DRAG) */}
                                    <button
                                        onClick={e => {
                                            e.stopPropagation();
                                            removeItem(item.id);
                                        }}
                                        className="absolute top-2 cursor-pointer right-2 z-10 bg-white/90 rounded-full w-7 h-7 flex items-center justify-center shadow cursor-pointer"
                                    >
                                        <PanelIcon
                                            icon={LucideTrash2}
                                            className="text-gray-600 panel-text-secondary text-xs panel-type-xs"
                                        />
                                    </button>

                                    <img
                                        src={menuImageVariantUrl(item.image_url, 480) || "/placeholders/item.png"}
                                        onError={event => { const fallback = item.image_url; if (fallback && menuImageVariantUrl(fallback, 480) !== fallback && event.currentTarget.getAttribute("src") !== fallback) event.currentTarget.src = fallback; }}
                                        alt={item.name}
                                        className={`w-full h-[86%] object-cover rounded-t-xl panel-radius-top mb-2 pointer-events-none ${
                                            item.is_available === false ? "grayscale" : ""
                                        }`}
                                    />

                                    {item.is_available === false && (
                                        <div className="absolute inset-0 bg-gradient-to-b from-black/16 to-transparent flex items-center justify-center">
            <span className="text-white text-xs panel-type-xs font-semibold panel-weight-medium uppercase tracking-wide bg-black/60 px-2 py-1 rounded">
                ITEM DESATIVADO
            </span>
                                        </div>
                                    )}

                                    <div className="h-[14%] flex justify-start items-center pointer-events-none">
                                        <p className="text-sm panel-type-sm font-medium pl-3 pr-4 truncate">
                                            {item.name}
                                        </p>
                                    </div>
                                </div>
                            ))}

                            {selected.length < 5 && (
                                <button
                                    onClick={() => setOpen(true)}
                                    className="border-2 border-dashed rounded-xl panel-radius-card w-40 aspect-square flex items-center justify-center text-gray-400 hover:text-gray-500 duration-100 text-xl panel-type-xl cursor-pointer hover:bg-gray-50"
                                >
                                    <PanelIcon icon={LucidePlus} />
                                </button>
                            )}
                        </div>

                    </>
                )
            }

            <IaPlusSalesModal
                open={plusModalOpen}
                onClose={() => setPlusModalOpen(false)}
                restaurantId={restaurantId}
                contextFeature="automatic_upsell"
                contextMessage="Para ativar o Upsell Automático e recomendar produtos com base nas compras, assine o iMenu Plus."
                onPaid={() => { setPlusModalOpen(false); void useSalesStore.getState().refreshPlus(restaurantId); }}
            />

            {/* Modal */}
            <Modal height={660} open={open} onClose={() => setOpen(false)}>
                <div className="p-6 space-y-4 h-[70vh]">
                    <h3 className="text-lg panel-type-lg font-semibold panel-weight-medium">Adicionar Upsell</h3>

                    <Input
                        value={search}
                        onChange={e => setSearch(e.target.value)}
                        placeholder="Buscar produto..."
                        className="w-full border panel-control-border rounded-lg panel-radius-card px-3 py-2 text-sm panel-type-sm"
                    />

                    <div className="grid px-4 grid-cols-2 sm:grid-cols-3 gap-3 max-h-[58vh] overflow-y-auto">
                        <ScrollLoading key={JSON.stringify([restaurantId, open, search])} total={filteredItems.length} batchSize={30}>{limit => filteredItems.slice(0, limit).map(item => (
                            <button
                                key={item.id}
                                onClick={() => addItem(item)}
                                className="border panel-control-border border-gray-200 panel-border-standard shadow-sm panel-surface-shadow rounded-xl panel-radius-card cursor-pointer overflow-hidden pb-4 aspect-square text-left hover:bg-gray-50"
                            >
                                <img
                                    src={menuImageVariantUrl(item.image_url, 480) || "/placeholders/item.png"}
                                    onError={event => { const fallback = item.image_url; if (fallback && menuImageVariantUrl(fallback, 480) !== fallback && event.currentTarget.getAttribute("src") !== fallback) event.currentTarget.src = fallback; }}
                                    alt={item.name}
                                    className="w-full h-[86%] object-cover rounded-t-xl panel-radius-top mb-2"
                                />

                                <div className="h-[14%] flex justify-start items-center">
                                    <p className="text-sm panel-type-sm font-medium pl-3 pr-4 truncate">
                                        {item.name}
                                    </p>
                                </div>
                            </button>
                        ))}</ScrollLoading>

                        {filteredItems.length === 0 && (
                            <p className="col-span-full text-sm panel-type-sm text-gray-400 text-center py-6">
                                Nenhum item encontrado
                            </p>
                        )}
                    </div>
                </div>
            </Modal>
        </div>
    );
}
