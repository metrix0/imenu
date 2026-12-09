"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { supabase } from "@/lib/database/supabaseClient";
import { useCreationStore } from "@/lib/stores/restaurant-owner/creationStore";
import DeliveryRules, {
    DeliveryRulesRef,
} from "@/components/restaurant-owner/configuracoes/TempoeTaxa";
import AddressForm from "@/components/restaurant-owner/configuracoes/AddressForm";
import Card from "@/components/ui/Card";
import Button from "@/components/ui/Button";
import { PageHeader } from "@/components/ui/SaveStatus";
import Loader from "@/components/ui/Loader";
import Toast from "@/components/ui/Toast";
import Tooltip from "@/components/ui/Tooltip";
import { AddressData } from "@/lib/types/types";

const hasCompleteAddress = (address: Partial<AddressData>) =>
    [
        address.cep,
        address.state,
        address.city,
        address.neighborhood,
        address.street,
        address.number,
    ].every((value) => String(value || "").trim());

export default function LocalizacaoPage() {
    const router = useRouter();
    const { setRestaurantId } = useCreationStore();
    const [restaurantId, setId] = useState<string | null>(null);
    const [address, setAddress] = useState<Partial<AddressData>>({});
    const [editingAddress, setEditingAddress] = useState(false);
    const [savingAddress, setSavingAddress] = useState(false);
    const [smallCityModeEnabled, setSmallCityModeEnabled] = useState(false);
    const [deliveryRulesRevision, setDeliveryRulesRevision] = useState(0);
    const [loading, setLoading] = useState(true);
    const [saving, setSaving] = useState(false);
    const [skipping, setSkipping] = useState(false);
    const [toast, setToast] = useState<{
        message: string;
        type: "success" | "error";
    } | null>(null);
    const rulesRef = useRef<DeliveryRulesRef>(null);

    useEffect(() => {
        void (async () => {
            const {
                data: { session },
            } = await supabase.auth.getSession();
            if (!session) {
                router.replace("/restaurante/login");
                return;
            }

            const { data: restaurant, error } = await supabase
                .from("restaurants")
                .select("id,address,latitude,longitude,small_city_mode_enabled")
                .eq("user_id", session.user.id)
                .single();

            if (error || !restaurant) {
                setToast({
                    message: "Restaurante não encontrado.",
                    type: "error",
                });
                setLoading(false);
                return;
            }

            const initialAddress = {
                ...(restaurant.address || {}),
                latitude: restaurant.latitude,
                longitude: restaurant.longitude,
            } as Partial<AddressData>;

            setId(restaurant.id);
            setRestaurantId(restaurant.id);
            setAddress(initialAddress);
            setSmallCityModeEnabled(restaurant.small_city_mode_enabled === true);
            setEditingAddress(!hasCompleteAddress(initialAddress));
            setLoading(false);
        })();
    }, [router, setRestaurantId]);

    const saveAddress = async (data: AddressData) => {
        if (!restaurantId) return;

        setSavingAddress(true);

        try {
            const response = await fetch(`/api/restaurants/${restaurantId}`, {
                method: "PATCH",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                    address: data,
                    latitude: data.latitude,
                    longitude: data.longitude,
                }),
            });

            if (!response.ok) throw new Error();

            setAddress(data);
        } catch (caught) {
            const message = "Não foi possível salvar o endereço. Tente novamente.";
            setToast({
                message,
                type: "error",
            });
            throw caught instanceof Error ? caught : new Error(message);
        } finally {
            setSavingAddress(false);
        }
    };

    const addressLine = [
        address.street,
        address.number,
        address.neighborhood,
        address.city,
        address.state,
    ]
        .filter(Boolean)
        .join(", ");
    const addressComplete = hasCompleteAddress(address);
    const addressBlocked = !addressComplete || editingAddress;

    const finish = async () => {
        if (!restaurantId || !rulesRef.current || addressBlocked) return;

        setSaving(true);
        try {
            await rulesRef.current.save();
            const response = await fetch(`/api/restaurants/${restaurantId}`, {
                method: "PATCH",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                    creation_step: 5,
                }),
            });
            const payload = await response.json();
            if (!response.ok) {
                throw new Error(payload?.error || "Erro ao finalizar cadastro.");
            }

            const menuIdentifier = String(payload?.url_slug || restaurantId);
            router.push(
                `/restaurante/criar/plus?menu=${encodeURIComponent(menuIdentifier)}`
            );
        } catch (caught) {
            setToast({
                message:
                    caught instanceof Error
                        ? caught.message
                        : "Não foi possível salvar as configurações.",
                type: "error",
            });
            setSaving(false);
        }
    };

    const skipOnboardingStep = async () => {
        if (!restaurantId) return;

        setSkipping(true);
        try {
            const response = await fetch(`/api/restaurants/${restaurantId}`, {
                method: "PATCH",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                    creation_step: 5,
                    use_default_delivery_ranges: true,
                }),
            });
            const payload = await response.json();
            if (!response.ok) {
                throw new Error(payload?.error || "Erro ao finalizar cadastro.");
            }

            const menuIdentifier = String(payload?.url_slug || restaurantId);
            router.push(
                `/restaurante/criar/plus?menu=${encodeURIComponent(menuIdentifier)}`
            );
        } catch (caught) {
            setToast({
                message:
                    caught instanceof Error
                        ? caught.message
                        : "Não foi possível continuar.",
                type: "error",
            });
            setSkipping(false);
        }
    };

    if (loading) {
        return (
            <main className="flex min-h-[50vh] items-center justify-center">
                <Loader />
            </main>
        );
    }

    if (!restaurantId) return null;

    return (
        <main className="flex flex-col items-center px-4 pb-32 pt-4 sm:px-6 [&_h2>div.relative]:ml-2">
            <div className="mt-4 w-full max-w-4xl 2xl:max-w-6xl">
                <div className="mb-8">
                    <p className="mb-2 text-xs panel-type-xs font-bold panel-weight-medium uppercase tracking-[0.18em] text-brand panel-accent">
                        Etapa 4/4
                    </p>
                    <PageHeader title="Configurações de Entrega" description="Defina suas faixas de entrega e o valor mínimo de pedido." />
                </div>

                <DeliveryRules
                    key={`${restaurantId}:${deliveryRulesRevision}`}
                    ref={rulesRef}
                    restaurantId={restaurantId}
                    isNew={false}
                    hideMinimumOrder
                    fullWidth
                />

                <section className="mt-10 border-t border-gray-200 panel-border-standard pt-8">
                    <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
                        <div>
                            <h2 className="text-xl panel-type-xl font-semibold panel-weight-medium text-gray-900 panel-text-primary">
                                Endereço do restaurante
                            </h2>
                            <p className="mt-1 text-sm panel-type-sm text-gray-500 panel-text-secondary">
                                Este endereço é usado como origem para as regras de entrega.
                            </p>
                        </div>

                        {!editingAddress && (
                            <Button
                                type="button"
                                onClick={() => setEditingAddress(true)}
                                className="w-full sm:w-auto"
                            >
                                Alterar endereço
                            </Button>
                        )}
                    </div>

                    {!editingAddress ? (
                        <div className="mt-5 rounded-md panel-control-radius border panel-control-border border-gray-200 panel-border-standard bg-gray-50 panel-bg-canvas px-4 py-3 text-sm panel-type-sm text-gray-700">
                            {addressLine || "Endereço não cadastrado."}
                        </div>
                    ) : (
                        <Card className="mt-6 !p-4 sm:!p-6">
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
                                onDone={() => setEditingAddress(false)}
                            />
                        </Card>
                    )}
                </section>
            </div>

            <div className="fixed inset-x-0 bottom-0 z-40 border-t border-gray-200 panel-border-standard bg-white p-4">
                <div className="mx-auto flex max-w-4xl 2xl:max-w-6xl items-center justify-between">
                    <button
                        onClick={() => router.push("/restaurante/criar/loja")}
                        className="cursor-pointer text-[13px] font-medium text-brand panel-accent"
                    >
                        Voltar
                    </button>
                    <div className="flex items-center gap-3">
                        <button
                            type="button"
                            onClick={skipOnboardingStep}
                            disabled={saving || skipping}
                            className="cursor-pointer text-[13px] font-medium text-gray-500 panel-text-secondary transition-colors hover:text-brand disabled:cursor-not-allowed disabled:opacity-50"
                        >
                            {skipping ? "Pulando..." : "Pular"}
                        </button>
                        <Tooltip
                            text={
                                !addressComplete
                                    ? "Preencha o endereço do restaurante"
                                    : editingAddress
                                      ? "Conclua a edição do endereço"
                                      : ""
                            }
                        >
                            <Button
                                onClick={finish}
                                loading={saving}
                                disabled={addressBlocked || saving || skipping}
                                className="px-8"
                            >
                                Continuar
                            </Button>
                        </Tooltip>
                    </div>
                </div>
            </div>

            {toast && (
                <Toast
                    message={toast.message}
                    type={toast.type}
                    onClose={() => setToast(null)}
                />
            )}
        </main>
    );
}
