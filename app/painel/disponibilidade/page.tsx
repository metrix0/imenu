"use client";

import { PageHeader } from "@/components/ui/SaveStatus";
import { useEffect, useState } from "react";
import { supabase } from "@/lib/database/supabaseClient";
import { readPanelHours, updatePanelHours } from "@/lib/stores/restaurant-owner/panelHoursCache";
import { useCreationStore } from "@/lib/stores/restaurant-owner/creationStore"; // Store Global
import { PageLoader } from "@/components/ui/Loader";
import SaveStatus from "@/components/ui/SaveStatus";
import WeeklyScheduleClick, { Availability } from "@/components/restaurant-owner/configuracoes/WeeklyScheduleClick";
import PreorderModeToggle from "@/components/restaurant-owner/configuracoes/PreorderModeToggle";
import ChoiceCardGroup from "@/components/ui/ChoiceCardGroup";
import Card from "@/components/ui/Card";

export default function DisponibilidadePage() {
    const { restaurantId, setRestaurantId } = useCreationStore();
    const [availability, setAvailability] = useState<Availability>({});
    const [preorderOnly, setPreorderOnly] = useState(false);
    const [allowFutureOrderScheduling, setAllowFutureOrderScheduling] = useState(false);
    const [isSavingOrderScheduling, setIsSavingOrderScheduling] = useState(false);
    const [schedulingSaveError, setSchedulingSaveError] = useState(false);
    const [openPreorderConfirmationSignal, setOpenPreorderConfirmationSignal] = useState(0);
    const [isLoading, setIsLoading] = useState(true);
    const [isSaving, setIsSaving] = useState(false);
    const [saveError, setSaveError] = useState(false);

    useEffect(() => {
    const handleBeforeUnload = (e: BeforeUnloadEvent) => {
        // Verifique aqui sua variável de estado (ex: isSaving, status === 'saving')
        if (isSaving) { 
            e.preventDefault();
            e.returnValue = ""; 
        }
    };

    window.addEventListener("beforeunload", handleBeforeUnload);
    return () => window.removeEventListener("beforeunload", handleBeforeUnload);
}, [isSaving]); // Adicione a variável de estado nas dependências

    useEffect(() => {
        let touchStart: { x: number; y: number } | null = null;

        const handleTouchStart = (event: TouchEvent) => {
            if (!window.matchMedia("(max-width: 767px)").matches) {
                touchStart = null;
                return;
            }

            const touch = event.touches[0];
            touchStart = { x: touch.clientX, y: touch.clientY };
        };

        const handleTouchEnd = (event: TouchEvent) => {
            const start = touchStart;
            touchStart = null;
            if (!start) return;

            const touch = event.changedTouches[0];
            const horizontalDistance = touch.clientX - start.x;
            const verticalDistance = Math.abs(touch.clientY - start.y);

            if (horizontalDistance >= 70 && verticalDistance < 50) {
                event.stopImmediatePropagation();
            }
        };

        document.addEventListener("touchstart", handleTouchStart, {
            capture: true,
            passive: true,
        });
        document.addEventListener("touchend", handleTouchEnd, {
            capture: true,
            passive: true,
        });

        return () => {
            document.removeEventListener("touchstart", handleTouchStart, true);
            document.removeEventListener("touchend", handleTouchEnd, true);
        };
    }, []);

    // 1. Carregar Dados Iniciais
    useEffect(() => {
        let active = true;
        const loadData = async () => {
            // Se já tem ID no store, podemos otimizar, mas ainda precisamos dos dados do banco (availability)
            // Diferente das outras que só precisavam do ID, aqui precisamos do JSON de disponibilidade.
            
            // Lógica unificada de busca
            let targetId = restaurantId;

            if (!targetId) {
                const { data: { session } } = await supabase.auth.getSession();
                if (!session) {
                    setIsLoading(false);
                    return;
                }
                // Busca ID via user se não tiver no store
                const { data: rest } = await supabase
                    .from("restaurants")
                    .select("id")
                    .eq("user_id", session.user.id)
                    .single();
                
                if (rest) {
                    targetId = rest.id;
                    setRestaurantId(rest.id);
                } else {
                    setIsLoading(false);
                    return;
                }
            }

            // Agora busca os dados específicos desta página
            if (targetId) {
                try {
                    const restaurant = await readPanelHours(targetId);
                    if (!active) return;
                    setAvailability(restaurant.availability_json || {});
                    setPreorderOnly(restaurant.preorder_only === true);
                    setAllowFutureOrderScheduling(restaurant.allow_future_order_scheduling === true);
                } catch (error) {
                    console.error("Erro ao carregar horários:", error);
                }
            }
            setIsLoading(false);
        };

        void loadData();
        return () => { active = false; };
    }, [restaurantId, setRestaurantId]);

    // 2. Handler de Atualização (Auto-Save via API)
    const handleScheduleChange = async (newVal: Availability) => {
        // Atualização Otimista
        setAvailability(newVal);
        
        if (!restaurantId) return;

        setIsSaving(true);
        setSaveError(false);
        try {
            // CORREÇÃO: Usando API Unificada
            const response = await fetch(`/api/restaurants/${restaurantId}`, {
                method: "PATCH",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ availability_json: newVal }),
            });

            if (!response.ok) {
                throw new Error("Erro na API");
            }
            updatePanelHours(restaurantId, { availability_json: newVal });
        } catch (error) {
            setSaveError(true);
            console.error("Erro ao salvar horários:", error);
            alert("Falha ao salvar alterações. Verifique sua conexão.");
        } finally {
            setTimeout(() => setIsSaving(false), 500);
        }
    };

    const saveOrderSchedulingMode = async (allowFuture: boolean) => {
        if (!restaurantId || isSavingOrderScheduling || preorderOnly) return;

        setIsSavingOrderScheduling(true);
        setSchedulingSaveError(false);
        try {
            const { error } = await supabase
                .from("restaurants")
                .update({ allow_future_order_scheduling: allowFuture })
                .eq("id", restaurantId);
            if (error) throw error;
            setAllowFutureOrderScheduling(allowFuture);
            updatePanelHours(restaurantId, { allow_future_order_scheduling: allowFuture });
        } catch (error) {
            setSchedulingSaveError(true);
            console.error("Erro ao salvar modo de agendamento:", error);
        } finally {
            setIsSavingOrderScheduling(false);
        }
    };

    if (isLoading) {
        return (
            <PageLoader label="Buscando horários" />
        );
    }

    if (!restaurantId) {
        return (
            <div className="p-8 text-center">
                <p className="text-red-500">Restaurante não encontrado.</p>
            </div>
        );
    }

    const orderSchedulingCard = (
        <Card className="mt-6 border panel-control-border border-gray-200 panel-border-standard shadow-sm panel-surface-shadow">
            <div className="mb-5">
                <h2 className="text-lg panel-type-lg font-medium text-gray-900 panel-text-primary">Agendamento de pedidos</h2>
                <p className="mt-2 text-sm panel-type-sm text-gray-500 panel-text-secondary">
                    Defina quando os clientes podem agendar pedidos, inclusive enquanto a loja estiver fechada.
                </p>
            </div>
            <ChoiceCardGroup
                value={allowFutureOrderScheduling ? "future" : "today"}
                disabled={isSavingOrderScheduling || preorderOnly}
                onChange={(value) => void saveOrderSchedulingMode(value === "future")}
                className="sm:grid-cols-2"
                options={[
                    { value: "today", label: "Dia atual", description: "Permite agendar apenas para horários disponíveis de hoje." },
                    { value: "future", label: "Dias futuros", description: "Permite agendar para hoje e dias futuros, escolhendo a data e o horário disponível." },
                ]}
            />
            {preorderOnly && <p className="mt-3 text-sm panel-type-sm text-gray-500 panel-text-secondary">Dias futuros está ativado automaticamente pelo modo Encomendas. Para alterar, desative o modo acima.</p>}
        </Card>
    );

    return (
        <div className="max-w-6xl min-[1800px]:max-w-[100rem] min-[1800px]:w-full mx-auto pb-20 px-4 sm:px-6 pt-8">
            <div className="mb-4 px-2 sm:mb-8">
                <PageHeader title="Horários de Funcionamento" description={<>
                            Defina quando sua loja estará aberta para receber pedidos. Trabalha só com encomendas?{" "}
                            <button
                                type="button"
                                onClick={() => {
                                    document.getElementById("preorder-mode")?.scrollIntoView({ behavior: "smooth", block: "center" });
                                    if (!preorderOnly) window.setTimeout(() => setOpenPreorderConfirmationSignal((value) => value + 1), 400);
                                }}
                                className="cursor-pointer font-medium text-brand panel-accent underline hover:underline"
                            >
                                Clique aqui
                            </button>
                        </>}>
                     <SaveStatus status={saveError || schedulingSaveError ? "error" : isSaving || isSavingOrderScheduling ? "saving" : "saved"} />
                 </PageHeader>
            </div>

            {!preorderOnly && <div role="region" aria-label="Horários da semana" className="bg-white border panel-control-border border-gray-200 panel-border-standard rounded-xl panel-radius-card p-5 sm:py-6 sm:pr-6">
                <WeeklyScheduleClick value={availability} onChange={handleScheduleChange} />
            </div>}
            {!preorderOnly && orderSchedulingCard}
            <div id="preorder-mode" className="mt-6 scroll-mt-24">
                <PreorderModeToggle restaurantId={restaurantId} enabled={preorderOnly} onChange={(enabled) => {
                    setPreorderOnly(enabled);
                    if (enabled) setAllowFutureOrderScheduling(true);
                    updatePanelHours(restaurantId, { preorder_only: enabled, ...(enabled ? { allow_future_order_scheduling: true } : {}) });
                }} openConfirmationSignal={openPreorderConfirmationSignal} />
            </div>
            {preorderOnly && orderSchedulingCard}
        </div>
    );
}
