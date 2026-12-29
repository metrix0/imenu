"use client";

import { getMenuItemImageUrl } from "@/lib/menu/itemImages";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { supabase } from "@/lib/database/supabaseClient";
import { useCreationStore } from "@/lib/stores/restaurant-owner/creationStore";
import CreationFooter from "@/components/restaurant-owner/configuracoes/CreationFooter";
import Button from "@/components/ui/Button";
import { PageHeader } from "@/components/ui/SaveStatus";
import Toast from "@/components/ui/Toast";
import Loader from "@/components/ui/Loader";
import CardapioTab from "@/components/restaurant-owner/cardapio/tabs/CardapioTab";
import ManageCategoryModal from "@/components/restaurant-owner/cardapio/ManageCategoryModal";
import ItemDetailsModal from "@/components/restaurant-owner/cardapio/ItemDetailsModal";
import { MenuItemType } from "@/components/restaurant-owner/cardapio/MenuItemRow";
import { readGuestMenu } from "@/lib/menu/guestMenuDraft";
import ScanMenuModal, { type ScanMenuSource } from "@/components/restaurant-owner/ScanMenuImageModal";
import { PanelIcon } from "@/components/ui/PanelIcon";

import Badge from "@/components/ui/Badge";
import { Sparkles as LucideSparkles, Plus as LucidePlus } from "lucide-react";

import type { Category } from "@/lib/types/types";

export default function CriarCardapioPage() {
    const router = useRouter();
    const { restaurantId } = useCreationStore();
    const [loading, setLoading] = useState(true);
    const [saving, setSaving] = useState(false);
    const [toast, setToast] = useState<{
        message: string;
        type: "success" | "error";
    } | null>(null);
    const [categories, setCategories] = useState<Category[]>([]);
    const [items, setItems] = useState<MenuItemType[]>([]);
    const [catOpen, setCatOpen] = useState(false);
    const [catEdit, setCatEdit] = useState<Category | null>(null);
    const [itemOpen, setItemOpen] = useState(false);
    const [itemEdit, setItemEdit] = useState<MenuItemType | null>(null);
    const [aiOpen, setAiOpen] = useState(false);
    const [source, setSource] = useState<ScanMenuSource>();

    useEffect(() => {
        if (!restaurantId || loading) return;
        const draft = readGuestMenu();
        if (draft) {
            setSource({ draft });
            setAiOpen(true);
        }
    }, [loading, restaurantId]);

    const load = async () => {
        if (!restaurantId) return router.replace("/restaurante/login");

        try {
            const [{ data: cats }, { data: rawItems }] = await Promise.all([
                supabase
                    .from("categories")
                    .select("*")
                    .eq("restaurant_id", restaurantId)
                    .order("position"),
                supabase
                    .from("items")
                    .select("*")
                    .eq("restaurant_id", restaurantId)
                    .order("position"),
            ]);

            setCategories(cats || []);
            setItems(
                (rawItems || []).map((item: any) => ({
                    ...item,
                    image_url: getMenuItemImageUrl(supabase, item.image_path),
                }))
            );
        } catch (caught) {
            setToast({
                message:
                    caught instanceof Error
                        ? caught.message
                        : "Não foi possível carregar o cardápio.",
                type: "error",
            });
        } finally {
            setLoading(false);
        }
    };

    useEffect(() => {
        void load();
    }, [restaurantId]);

    const openScanner = () => {
        setSource(undefined);
        setAiOpen(true);
    };

    const continueOnboarding = async () => {
        if (!restaurantId) return;
        setSaving(true);

        try {
            const response = await fetch(`/api/restaurants/${restaurantId}`, {
                method: "PATCH",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ creation_step: 2 }),
            });
            const payload = await response.json();
            if (!response.ok) {
                throw new Error(payload?.error || "Erro ao salvar.");
            }
            router.push("/restaurante/criar/disponibilidade");
        } catch (caught) {
            setToast({
                message:
                    caught instanceof Error
                        ? caught.message
                        : "Não foi possível continuar.",
                type: "error",
            });
            setSaving(false);
        }
    };

    if (loading) {
        return (
            <main className="flex min-h-[60vh] items-center justify-center">
                <Loader />
            </main>
        );
    }

    if (!restaurantId) return null;

    return (
        <main className="flex flex-col items-center px-4 pb-32 pt-4 sm:px-6">
            <div className="mt-4 w-full max-w-4xl 2xl:max-w-6xl">
                <div className="mb-8">
                    <p className="mb-2 text-xs panel-type-xs font-bold panel-weight-medium uppercase tracking-[0.18em] text-brand panel-accent">
                        Etapa 1/4
                    </p>
                    <PageHeader title="Cardápio" description="Adicione seus primeiros produtos." />
                </div>

                <div className="mb-6">
                    <div className="grid gap-4 sm:grid-cols-2">
                        <button
                            type="button"
                            onClick={openScanner}
                            className="group relative flex w-full min-h-48 cursor-pointer flex-col items-start overflow-hidden rounded-2xl panel-radius-card border panel-control-border border-[#7653ff]/35 bg-gradient-to-br from-[#815dff] via-[#6A3AFF] to-[#4d25cc] p-6 text-left text-white shadow-none transition-all duration-200 motion-safe:hover:-translate-y-1 hover:border-[#4d25cc] hover:shadow-[0_18px_38px_rgba(106,58,255,0.30)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#6A3AFF]/35"
                        >
                            <span className="pointer-events-none absolute -right-12 -top-12 h-36 w-36 rounded-full bg-white/10 transition-transform duration-300 group-hover:scale-110" />
                            <span className="pointer-events-none absolute -bottom-16 right-10 h-32 w-32 rounded-full bg-black/10" />
                            <span className="relative mb-5 flex h-12 w-12 items-center justify-center rounded-xl panel-radius-card border panel-control-border border-white/15 bg-white/15 text-xl panel-type-xl shadow-sm panel-surface-shadow backdrop-blur-sm transition-transform duration-200 group-hover:scale-110">
                                <PanelIcon icon={LucideSparkles} />
                            </span>
                            <span className="relative inline-flex items-center gap-2 text-lg panel-type-lg font-semibold panel-weight-medium">
                                Scanear Cardápio com IA
                            </span>
                            <span className="relative mt-1 max-w-sm text-sm panel-type-sm leading-5 text-white/80">
                                <span className="flex flex-nowrap items-center gap-1.5 whitespace-nowrap">
                                    <span>Envie</span>
                                    {["Fotos", "Imagens", "PDF", "Links"].map((format) => (
                                        <Badge key={format} variant="brand" className="!px-1.5">{format}</Badge>
                                    ))}
                                </span>
                                <span className="mt-1 block">
                                    e deixe a IA criar produtos e categorias para você.
                                </span>
                            </span>
                            <span className="relative mt-auto pt-5 text-sm panel-type-sm font-semibold panel-weight-medium text-white/95 transition-transform duration-200 group-hover:translate-x-1">
                                Criar com IA →
                            </span>
                        </button>

                        <button
                            type="button"
                            onClick={() => {
                                setCatEdit(null);
                                setCatOpen(true);
                            }}
                            className="group flex min-h-48 cursor-pointer flex-col items-start rounded-2xl panel-radius-card border panel-control-border border-gray-200 panel-border-standard bg-white p-6 text-left shadow-none transition-all duration-200 motion-safe:hover:-translate-y-1 hover:border-brand/40 hover:shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand/20"
                        >
                            <span className="mb-5 flex h-12 w-12 items-center justify-center rounded-xl panel-radius-card bg-brand/10 text-lg panel-type-lg text-brand panel-accent transition-transform duration-200 group-hover:scale-110">
                                <PanelIcon icon={LucidePlus} />
                            </span>
                            <span className="text-lg panel-type-lg font-semibold panel-weight-medium text-gray-900 panel-text-primary">
                                Adicionar manualmente
                            </span>
                            <span className="mt-1 text-sm panel-type-sm leading-5 text-gray-500 panel-text-secondary">
                                Comece criando uma categoria e adicione seus produtos manualmente.
                            </span>
                        </button>
                    </div>
                </div>

                <div className="min-w-0">
                    <CardapioTab
                        categories={categories}
                        items={items}
                        restaurantId={restaurantId}
                        onRefresh={load}
                        onItemUpdated={(updatedItem) =>
                            setItems((current) =>
                                current.map((item) =>
                                    item.id === updatedItem.id
                                        ? { ...item, ...updatedItem }
                                        : item
                                )
                            )
                        }
                        onItemsReordered={(changes) => setItems(current => {
                            const byId = new Map(changes.map(change => [change.id, change]));
                            return current.map(item => ({ ...item, ...byId.get(item.id) }));
                        })}
                        onOrderError={() => setToast({ message: "Não foi possível mover o item. Confira a ordem e tente novamente.", type: "error" })}
                        onEditCategory={(category) => {
                            setCatEdit(category);
                            setCatOpen(true);
                        }}
                        onOpenItemDetails={(item) => {
                            setItemEdit(item);
                            setItemOpen(true);
                        }}
                        onNewCategory={() => {
                            setCatEdit(null);
                            setCatOpen(true);
                        }}
                        onAIScanMenu={openScanner}
                    />
                </div>
            </div>

            <CreationFooter>
                <div className="mx-auto flex max-w-4xl 2xl:max-w-6xl items-center justify-between">
                    <button
                        onClick={() => router.back()}
                        className="cursor-pointer text-[13px] font-medium text-brand panel-accent"
                    >
                        Voltar
                    </button>
                    <div className="flex items-center gap-3">
                        <button
                            type="button"
                            onClick={continueOnboarding}
                            disabled={saving}
                            className="cursor-pointer text-[13px] font-medium text-gray-500 panel-text-secondary transition-colors hover:text-brand disabled:cursor-not-allowed disabled:opacity-50"
                        >
                            Pular
                        </button>
                        <Button
                            onClick={continueOnboarding}
                            loading={saving}
                            className="px-8"
                        >
                            Continuar
                        </Button>
                    </div>
                </div>
            </CreationFooter>

            <ManageCategoryModal
                isOpen={catOpen}
                onClose={() => setCatOpen(false)}
                onSuccess={load}
                restaurantId={restaurantId}
                categoryToEdit={catEdit}
                onCategoryChanged={(id, changes) => setCategories(current => current.map(category => category.id === id ? { ...category, ...changes } : category))}
            />
            <ItemDetailsModal
                isOpen={itemOpen}
                onClose={() => setItemOpen(false)}
                item={itemEdit}
                restaurantId={restaurantId}
            />
            <ScanMenuModal
                key={source ? "draft" : "upload"}
                initialSource={source}
                open={aiOpen}
                onClose={() => setAiOpen(false)}
                restaurantId={restaurantId}
                existingCategories={categories}
                onRefresh={load}
            />
            {toast && (
                <Toast
                    eventKey={toast}
                    message={toast.message}
                    type={toast.type}
                    onClose={() => setToast(null)}
                />
            )}
        </main>
    );
}
