"use client";

import { getMenuItemImageUrl } from "@/lib/menu/itemImages";
import { PageHeader, PageSaveStatusProvider } from "@/components/ui/SaveStatus";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";

import { PanelIcon } from "@/components/ui/PanelIcon";
import { supabase } from "@/lib/database/supabaseClient";
import { useCreationStore } from "@/lib/stores/restaurant-owner/creationStore";
import Button from "@/components/ui/Button";
import { PageLoader } from "@/components/ui/Loader";
import Tabs from "@/components/ui/Tabs";
import { CollapsibleContent } from "@/components/ui/CollapsibleSection";
import styles from "./menuTabs.module.css";
import SettingsShortcut from "@/components/ui/SettingsShortcut";
import Toast from "@/components/ui/Toast";

import CardapioTab from "@/components/restaurant-owner/cardapio/tabs/CardapioTab";
import ComplementosTab from "@/components/restaurant-owner/cardapio/tabs/ComplementosTab";
import UpsellTab from "@/components/restaurant-owner/cardapio/tabs/UpsellTab";
import EstoqueTab from "@/components/restaurant-owner/cardapio/tabs/EstoqueTabs";
import PizzaSettingsSection from "@/components/restaurant-owner/configuracoes/PizzaSettingsSection";
import MenuOrderingSection from "@/components/restaurant-owner/configuracoes/MenuOrderingSection";
import MenuWatermarkSection from "@/components/restaurant-owner/cardapio/MenuWatermarkSection";
import MenuPublishingSettings from "@/components/restaurant-owner/cardapio/MenuPublishingSettings";

import ManageCategoryModal from "@/components/restaurant-owner/cardapio/ManageCategoryModal";
import ItemDetailsModal from "@/components/restaurant-owner/cardapio/ItemDetailsModal";
import ScanMenuModal from "@/components/restaurant-owner/ScanMenuImageModal";
import { MenuItemType } from "@/components/restaurant-owner/cardapio/MenuItemRow";
import type { Category } from "@/lib/types/types";
import type { ItemOrderChange } from "@/lib/menu/itemOrder";
import { ExternalLink as LucideExternalLink, Settings as LucideSettings, Palette as LucidePalette } from "lucide-react";

const TABS = [
    "Cardápio",
    "Complementos",
    "Upsells",
    "Estoque",
    "Configurações",
];

const descriptions = {
    Complementos: "Edite os grupos compartilhados por vários produtos de uma só vez. Dentro de cada grupo, selecione opções para alterar preços, ativar ou desativar em lote.",
    Estoque: "Cada pedido reduz o estoque dos itens controlados. Ao chegar a zero, o item fica indisponível.",
};

export default function MenuManagerPage() {
    return <PageSaveStatusProvider><MenuManagerContent /></PageSaveStatusProvider>;
}

function MenuManagerContent() {
    const router = useRouter();
    const { restaurantId, restaurantSlug, setRestaurantId, setRestaurantSlug } = useCreationStore();

    const [activeTab, setActiveTab] = useState("Cardápio");
    const [settingsVisited, setSettingsVisited] = useState(false);
    const [stockVisited, setStockVisited] = useState(false);
    const [isLoading, setIsLoading] = useState(true);
    const [categories, setCategories] = useState<Category[]>([]);
    const [items, setItems] = useState<MenuItemType[]>([]);
    const [toast, setToast] = useState<{
        message: string;
        type?: "success" | "error" | "info";
    } | null>(null);

    const [isCatModalOpen, setIsCatModalOpen] = useState(false);
    const [categoryToEdit, setCategoryToEdit] = useState<Category | null>(null);
    const [isItemDetailsOpen, setIsItemDetailsOpen] = useState(false);
    const [itemToEditDetails, setItemToEditDetails] =
        useState<MenuItemType | null>(null);
    const [aiModalOpen, setAiModalOpen] = useState(false);

    useEffect(() => {
        const syncSettingsTab = () => {
            if (window.location.hash === "#configuracoes") {
                setSettingsVisited(true);
                setActiveTab("Configurações");
            } else {
                setActiveTab(current => current === "Configurações" ? "Cardápio" : current);
            }
        };
        syncSettingsTab();
        window.addEventListener("hashchange", syncSettingsTab);
        return () => window.removeEventListener("hashchange", syncSettingsTab);
    }, []);

    const changeTab = (tab: string) => {
        setActiveTab(tab);
        if (tab === "Estoque") setStockVisited(true);
        if (tab === "Configurações") {
            setSettingsVisited(true);
            window.history.replaceState(window.history.state, "", "#configuracoes");
        } else if (window.location.hash === "#configuracoes") {
            window.history.replaceState(window.history.state, "", window.location.pathname + window.location.search);
        }
    };

    const loadMenuData = async (id: string, initialLoad = false) => {
        if (initialLoad) setIsLoading(true);

        try {
            const [catsRes, itemsRes] = await Promise.all([
                supabase
                    .from("categories")
                    .select("*")
                    .eq("restaurant_id", id)
                    .order("position", { ascending: true }),
                supabase
                    .from("items")
                    .select("*")
                    .eq("restaurant_id", id)
                    .order("position", { ascending: true }),
            ]);

            if (catsRes.error) throw catsRes.error;
            if (itemsRes.error) throw itemsRes.error;

            setCategories(catsRes.data || []);

            const itemsWithUrls = (itemsRes.data || []).map((item: any) => {
                const publicUrl = getMenuItemImageUrl(supabase, item.image_path);

                return { ...item, image_url: publicUrl };
            });

            setItems(itemsWithUrls as MenuItemType[]);
        } catch (error) {
            console.error("Erro ao carregar cardápio:", error);
            setToast({ message: "Erro ao carregar dados.", type: "error" });
        } finally {
            setIsLoading(false);
        }
    };

    useEffect(() => {
        let active = true;
        const init = async () => {
            if (restaurantId) {
                // The panel already stores the restaurant slug. Only recover it
                // when opening with an incomplete cache, before showing the header.
                if (!useCreationStore.getState().restaurantSlug) {
                    const { data } = await supabase
                        .from("restaurants")
                        .select("url_slug")
                        .eq("id", restaurantId)
                        .single();

                    if (!active || useCreationStore.getState().restaurantId !== restaurantId) return;
                    setRestaurantSlug(data?.url_slug ?? null);
                }
                if (active) void loadMenuData(restaurantId, true);
                return;
            }

            const {
                data: { session },
            } = await supabase.auth.getSession();

            if (!session) {
                setIsLoading(false);
                return;
            }

            const { data: restaurant } = await supabase
                .from("restaurants")
                .select("id, url_slug")
                .eq("user_id", session.user.id)
                .single();

            if (!active) return;
            if (restaurant) {
                setRestaurantId(restaurant.id);
                setRestaurantSlug(restaurant.url_slug);
            } else {
                setIsLoading(false);
            }
        };

        void init();
        return () => { active = false; };
    }, [restaurantId, setRestaurantId, setRestaurantSlug]);

    const openScanner = () => setAiModalOpen(true);

    const handleNewCategory = () => {
        setCategoryToEdit(null);
        setIsCatModalOpen(true);
    };

    const handleEditCategory = (category: Category) => {
        setCategoryToEdit(category);
        setIsCatModalOpen(true);
    };

    const handleOpenItemDetails = (item: MenuItemType) => {
        setItemToEditDetails(item);
        setIsItemDetailsOpen(true);
    };

    const handleAddNewProduct = () => {
        if (categories.length === 0) {
            setToast({
                message: "Crie uma categoria antes de adicionar produtos.",
                type: "info",
            });
            changeTab("Cardápio");
            return;
        }

        changeTab("Cardápio");
        setToast({
            message: "Adicione o produto na categoria desejada.",
            type: "info",
        });
    };

    const handleItemUpdated = (updatedItem: MenuItemType) => {
        setItems((current) =>
            current.map((item) =>
                item.id === updatedItem.id ? { ...item, ...updatedItem } : item
            )
        );
    };

    const handleStockUpdated = (
        itemId: string,
        updates: {
            stock_enabled?: boolean;
            stock_quantity?: number | null;
            is_available?: boolean;
        }
    ) => {
        setItems((current) =>
            current.map((item) =>
                item.id === itemId ? { ...item, ...updates } : item
            )
        );
    };

    if (isLoading) {
        return (
            <PageLoader />
        );
    }

    if (!restaurantId) {
        return (
            <div className="flex flex-col items-center justify-center min-h-[50vh] text-gray-500 panel-text-secondary">
                <p>Restaurante não encontrado.</p>
            </div>
        );
    }

    return (
        <div className="mx-auto w-full min-w-0 max-w-full overflow-x-clip px-4 pb-32 pt-8 space-y-4 md:max-w-6xl 2xl:max-w-8xl">

            <PageHeader
                title={<span key={activeTab} className={styles.title}>{activeTab}</span>}
                actions={restaurantSlug && (
                    <Button
                        type="button"
                        variant="primary"
                        aria-label="Abrir cardápio"
                        className="shrink-0 whitespace-nowrap max-[380px]:!w-11 max-[380px]:!px-0"
                        rightIcon={<PanelIcon icon={LucideExternalLink} aria-hidden="true" />}
                        onClick={() => window.open(`/${encodeURIComponent(restaurantSlug)}`, "_blank", "noopener,noreferrer")}
                    >
                        <span className="max-[380px]:hidden">Abrir cardápio</span>
                    </Button>
                )}
            >
                {Object.entries(descriptions).map(([tab, description]) => (
                    <CollapsibleContent key={tab} id={`menu-description-${tab}`} expanded={activeTab === tab}>
                        <p className="pt-1 text-sm panel-type-sm text-gray-500 panel-text-secondary">{description}</p>
                    </CollapsibleContent>
                ))}
            </PageHeader>

            <div className="max-w-full overflow-hidden">
                <Tabs
                    tabs={TABS}
                    active={activeTab}
                    onChange={changeTab}
                    className="!gap-1 justify-between sm:!gap-5 sm:justify-start !border-b-0 shadow-[inset_0_-1px_0_var(--im-menu-border,#e2e5e9)]"
                    childClassName="min-h-11 max-[359px]:!text-[12px]"
                    renderLabel={tab => tab === "Configurações" ? <>
                        <span className="flex w-10 items-center justify-center sm:hidden"><PanelIcon icon={LucideSettings} iconSize={18} /></span>
                        <span className="hidden sm:inline">{tab}</span>
                    </> : tab}
                />
            </div>

            <div className={`${styles.content} min-w-0 max-w-full overflow-x-clip`}>
                {activeTab === "Cardápio" && (
                    <CardapioTab
                        categories={categories}
                        items={items}
                        restaurantId={restaurantId}
                        onRefresh={() => loadMenuData(restaurantId)}
                        onItemUpdated={handleItemUpdated}
                        onItemsReordered={(changes: ItemOrderChange[]) => setItems(current => {
                            const byId = new Map(changes.map(change => [change.id, change]));
                            return current.map(item => ({ ...item, ...byId.get(item.id) }));
                        })}
                        onOrderError={() => setToast({ message: "Não foi possível mover o item. Confira a ordem e tente novamente.", type: "error" })}
                        onEditCategory={handleEditCategory}
                        onOpenItemDetails={handleOpenItemDetails}
                        onNewCategory={handleNewCategory}
                        onAIScanMenu={openScanner}
                        onOpenSettings={() => changeTab("Configurações")}
                    />
                )}

                {activeTab === "Complementos" && (
                    <ComplementosTab restaurantId={restaurantId} />
                )}

                {activeTab === "Upsells" && (
                    <UpsellTab restaurantId={restaurantId} items={items} />
                )}

                {stockVisited && (
                    <div hidden={activeTab !== "Estoque"}>
                        <EstoqueTab
                            key={restaurantId}
                            items={items}
                            categories={categories}
                            restaurantId={restaurantId}
                            onStockUpdated={handleStockUpdated}
                            onToast={(
                                message: string,
                                type: "success" | "error" | "info" = "info"
                            ) => setToast({ message, type })}
                        />
                    </div>
                )}

                {/* Keep the editors mounted after their first visit so pending saves can finish between tabs. */}
                {settingsVisited && (
                    <div hidden={activeTab !== "Configurações"} className="space-y-4">
                        <MenuOrderingSection key={`menu-order-${restaurantId}`} restaurantId={restaurantId} categories={categories} active={activeTab === "Configurações"} />
                        <PizzaSettingsSection key={restaurantId} restaurantId={restaurantId} categories={categories} />
                        <MenuWatermarkSection key={`watermark-${restaurantId}`} restaurantId={restaurantId} />
                        <MenuPublishingSettings key={`publishing-${restaurantId}`} restaurantId={restaurantId}
                            restaurantSlug={restaurantSlug ?? null} active={activeTab === "Configurações"} />
                        <SettingsShortcut
                            icon={LucidePalette}
                            title="Personalize seu cardápio"
                            description="Escolha o tema e a cor de destaque."
                            action="Personalizar"
                            onClick={() => router.push("/painel/loja#personalizar-cardapio")}
                        />
                    </div>
                )}
            </div>

            <ManageCategoryModal
                isOpen={isCatModalOpen}
                onClose={() => setIsCatModalOpen(false)}
                onSuccess={() => loadMenuData(restaurantId)}
                restaurantId={restaurantId}
                categoryToEdit={categoryToEdit}
                onCategoryChanged={(id, changes) => setCategories(current => current.map(category => category.id === id ? { ...category, ...changes } : category))}
            />

            <ItemDetailsModal
                isOpen={isItemDetailsOpen}
                onClose={() => setIsItemDetailsOpen(false)}
                item={itemToEditDetails}
                restaurantId={restaurantId}
                onOpenBulkComplements={() => {
                    setIsItemDetailsOpen(false);
                    changeTab("Complementos");
                }}
            />

            <ScanMenuModal
                open={aiModalOpen}
                onClose={() => setAiModalOpen(false)}
                restaurantId={restaurantId}
                existingCategories={categories}
                onRefresh={() => loadMenuData(restaurantId)}
            />

            {toast && (
                <Toast
                    eventKey={toast}
                    message={toast.message}
                    type={toast.type}
                    onClose={() => setToast(null)}
                />
            )}
        </div>
    );
}
