"use client";

import { PageSaveHeader } from "@/components/ui/SaveStatus";
import { useEffect, useState } from "react";
import { supabase } from "@/lib/database/supabaseClient";
import { useCreationStore } from "@/lib/stores/restaurant-owner/creationStore";
import { PageLoader } from "@/components/ui/Loader";
import SaveStatus, { type SaveState } from "@/components/ui/SaveStatus";
import StoreSettings from "@/components/restaurant-owner/loja/StoreSettings";
import MenuAppearanceCard from "@/components/restaurant-owner/loja/MenuAppearanceCard";

export default function LojaPage() {
    const { restaurantId, setRestaurantId } = useCreationStore();
    const [isLoading, setIsLoading] = useState(true);
    const [restaurant, setRestaurant] = useState<any>(null);
    const [storeStatus, setStoreStatus] = useState<SaveState>("saved");

    useEffect(() => {
        const load = async () => {
            let targetId = restaurantId;

            if (!targetId) {
                const {
                    data: { session },
                } = await supabase.auth.getSession();
                if (!session) {
                    setIsLoading(false);
                    return;
                }

                const { data: rest } = await supabase
                    .from("restaurants")
                    .select("id")
                    .eq("user_id", session.user.id)
                    .single();
                if (!rest) {
                    setIsLoading(false);
                    return;
                }
                targetId = rest.id;
                setRestaurantId(rest.id);
            }

            const { data, error } = await supabase
                .from("restaurants")
                .select(
                    "id, name, description, logo_url, banner_url, payment_method, payment_info, payment_info_type, allowed_payment_methods, url_slug, custom_domain, store_whatsapp, dark_menu_enabled, menu_brand_color"
                )
                .eq("id", targetId)
                .single();

            if (!error && data) setRestaurant(data);
            setIsLoading(false);
        };

        void load();
    }, [restaurantId, setRestaurantId]);

    if (isLoading) {
        return (
            <PageLoader />
        );
    }

    if (!restaurant) {
        return (
            <div className="p-10 text-center text-red-500">
                Restaurante não encontrado.
            </div>
        );
    }

    return (
        <div className="mx-auto w-full max-w-6xl space-y-8 panel-section-spacing px-4 pb-20 pt-8 sm:px-6">
            <PageSaveHeader>
<div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <div>
                    <h1>Perfil da Loja</h1>
                    <p className="mt-1 text-sm panel-type-sm text-gray-500 panel-text-secondary">
                        Como seu restaurante aparece para os clientes.
                    </p>
                </div>
                <SaveStatus
                    status={storeStatus}
                    className="self-start sm:self-auto"
                />
            </div>
</PageSaveHeader>

            <StoreSettings
                restaurant={restaurant}
                onSaveStatusChange={setStoreStatus}
                renderMenuAppearance={profile => (
                    <MenuAppearanceCard
                        key={restaurant.id}
                        restaurantId={restaurant.id}
                        initialDarkMenu={restaurant.dark_menu_enabled === true}
                        initialColor={restaurant.menu_brand_color}
                        profile={profile}
                    />
                )}
            />
        </div>
    );
}
