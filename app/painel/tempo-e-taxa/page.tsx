"use client";

import { PageSaveHeader } from "@/components/ui/SaveStatus";
import { useEffect, useState } from "react";
import { supabase } from "@/lib/database/supabaseClient";
import { useCreationStore } from "@/lib/stores/restaurant-owner/creationStore";
import DeliveryRules from "@/components/restaurant-owner/configuracoes/TempoeTaxa";
import AddressForm, { saveRestaurantAddress } from "@/components/restaurant-owner/configuracoes/AddressForm";
import Button from "@/components/ui/Button";
import ConfigurationCard from "@/components/ui/ConfigurationCard";
import { CollapsibleContent, useCollapsible } from "@/components/ui/CollapsibleSection";
import ConfirmModal from "@/components/ui/ConfirmModal";
import { PageLoader } from "@/components/ui/Loader";
import { AddressData } from "@/lib/types/types";

export default function PainelTempoETaxaPage() {
    const { restaurantId, setRestaurantId } = useCreationStore();
    const [isLoading, setIsLoading] = useState(true);
    const [address, setAddress] = useState<Partial<AddressData>>({});
    const addressEditor = useCollapsible();
    const [addressFormMounted, setAddressFormMounted] = useState(false);
    const editingAddress = addressEditor.expanded;
    const [savingAddress, setSavingAddress] = useState(false);
    const [smallCityModeEnabled, setSmallCityModeEnabled] = useState(false);
    const [deliveryRulesRevision, setDeliveryRulesRevision] = useState(0);
    const [deliveryDisabled, setDeliveryDisabled] = useState(false);
    const [confirmDisableOpen, setConfirmDisableOpen] = useState(false);
    const [savingDeliveryDisabled, setSavingDeliveryDisabled] = useState(false);
    const [deliveryError, setDeliveryError] = useState<string | null>(null);

    useEffect(() => {
        const load = async () => {
            let id = restaurantId;

            if (!id) {
                console.log("➡️ Painel Tempo e Taxa: Buscando restaurante...");
                const { data: { session } } = await supabase.auth.getSession();

                if (!session?.user) {
                    console.log("❌ Sem usuário logado");
                    setIsLoading(false);
                    return;
                }

                const { data: restaurant } = await supabase
                    .from("restaurants")
                    .select("id")
                    .eq("user_id", session.user.id)
                    .single();

                if (!restaurant) {
                    console.log("❌ Restaurante não encontrado.");
                    setIsLoading(false);
                    return;
                }

                id = restaurant.id;
                setRestaurantId(restaurant.id);
                console.log("✅ Restaurante encontrado:", restaurant.id);
            }

            const { data: restaurantData } = await supabase
                .from("restaurants")
                .select("address,latitude,longitude,delivery_disabled,small_city_mode_enabled")
                .eq("id", id)
                .single();

            if (restaurantData) {
                setDeliveryDisabled(restaurantData.delivery_disabled === true);
                setSmallCityModeEnabled(restaurantData.small_city_mode_enabled === true);
                setAddress({
                    ...(restaurantData.address || {}),
                    latitude: restaurantData.latitude,
                    longitude: restaurantData.longitude,
                });
            }

            setIsLoading(false);
        };

        void load();
    }, [restaurantId, setRestaurantId]);

    const saveAddress = async (data: AddressData) => {
        if (!restaurantId) return;

        setSavingAddress(true);

        try {
            await saveRestaurantAddress(restaurantId, data);
            setAddress(data);
        } catch (caught) {
            const message = "Não foi possível salvar o endereço. Tente novamente.";
            alert(message);
            throw caught instanceof Error ? caught : new Error(message);
        } finally {
            setSavingAddress(false);
        }
    };

    const toggleDeliveryDisabled = async () => {
        if (!restaurantId || savingDeliveryDisabled) return;
        const nextValue = !deliveryDisabled;
        setSavingDeliveryDisabled(true);
        setDeliveryError(null);
        try {
            const response = await fetch(`/api/restaurants/${restaurantId}`, {
                method: "PATCH",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ delivery_disabled: nextValue }),
            });
            if (!response.ok) throw new Error();
            setDeliveryDisabled(nextValue);
            setConfirmDisableOpen(false);
        } catch {
            setDeliveryError("Não foi possível atualizar as entregas. Tente novamente.");
        } finally {
            setSavingDeliveryDisabled(false);
        }
    };

    if (isLoading) {
        return <PageLoader />;
    }

    if (!restaurantId) {
        return <div className="p-8 text-center text-gray-500 panel-text-secondary">Restaurante não encontrado.</div>;
    }

    const addressLine = [
        address.street,
        address.number,
        address.neighborhood,
        address.city,
        address.state,
    ].filter(Boolean).join(", ");

    return (
        <div className="mx-auto max-w-6xl px-4 pb-20 pt-8 sm:px-6 [&_h2>div.relative]:ml-2 [&_.panel-neighborhood-fields_button]:!text-red">
            <PageSaveHeader>
<div className="mb-8 flex flex-col gap-1">
                <h1 className="text-3xl panel-type-3xl font-bold panel-weight-medium text-gray-900 panel-text-primary">Configurações de Entrega</h1>
                <p className="mt-1 text-gray-500 panel-text-secondary 2xl:text-lg">Defina suas faixas de entrega e o valor mínimo de pedido.</p>
            </div>
</PageSaveHeader>

            <DeliveryRules
                key={`${restaurantId}:${deliveryRulesRevision}`}
                restaurantId={restaurantId}
                isNew={false}
            />

            <section className="mx-auto mt-10 max-w-2xl 2xl:max-w-3xl">
                <ConfigurationCard
                    title="Endereço do restaurante"
                    description={<>
                        {!editingAddress && <span className="block">{addressLine || "Endereço não cadastrado."}</span>}
                        <span className={editingAddress ? "block" : "mt-1 block"}>Este endereço é usado como origem para as regras de entrega.</span>
                    </>}
                    inlineContent={!editingAddress ? (
                        <Button
                            {...addressEditor.triggerProps}
                            variant="secondary"
                            onClick={() => {
                                setAddressFormMounted(true);
                                addressEditor.setExpanded(true);
                            }}
                            className="w-full sm:w-auto"
                        >
                            Alterar endereço
                        </Button>
                    ) : undefined}
                >
                    <CollapsibleContent id={addressEditor.contentId} expanded={editingAddress}>
                        {addressFormMounted && (
                        <div className="mt-4">
                            <AddressForm
                                embedded
                                restaurantId={restaurantId}
                                smallCityModeEnabled={smallCityModeEnabled}
                                onSmallCityModeActivated={() => {
                                    setSmallCityModeEnabled(true);
                                    setDeliveryRulesRevision(revision => revision + 1);
                                }}
                                initialData={address}
                                onSubmit={saveAddress}
                                isLoading={savingAddress}
                                onDone={() => addressEditor.setExpanded(false)}
                            />
                        </div>
                        )}
                    </CollapsibleContent>
                </ConfigurationCard>
            </section>

            <section className="mx-auto mt-10 max-w-2xl 2xl:max-w-3xl">
                <ConfigurationCard
                    title="Desativar entregas"
                    description="Quando ativado, o cardápio aceita apenas pedidos para retirada no restaurante."
                    ariaLabel="Desativar entregas"
                    checked={deliveryDisabled}
                    disabled={savingDeliveryDisabled}
                    onChange={(checked) => {
                        if (checked) setConfirmDisableOpen(true);
                        else void toggleDeliveryDisabled();
                    }}
                />
                {deliveryError && <p role="alert" className="mt-3 text-sm panel-type-sm text-red-600">{deliveryError}</p>}
            </section>
            <ConfirmModal
                open={confirmDisableOpen}
                onClose={() => { if (!savingDeliveryDisabled) setConfirmDisableOpen(false); }}
                onConfirm={() => void toggleDeliveryDisabled()}
                title="Desativar entregas?"
                description="Ao confirmar, o cardápio aceitará apenas pedidos para retirada. Os clientes não poderão escolher entrega. Suas configurações de entrega serão preservadas para quando quiser reativá-las."
                confirmLabel="Desativar entregas"
                cancelLabel="Cancelar"
                isLoading={savingDeliveryDisabled}
                variant="danger"
            />
        </div>
    );
}
