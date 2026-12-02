"use client";

import { useState } from "react";

import Button from "@/components/ui/Button";
import Card from "@/components/ui/Card";
import ConfirmModal from "@/components/ui/ConfirmModal";
import Toast from "@/components/ui/Toast";
import { supabase } from "@/lib/database/supabaseClient";

type Props = {
    restaurantId: string;
};

export default function ResetOrderCountSection({ restaurantId }: Props) {
    const [modalOpen, setModalOpen] = useState(false);
    const [isResetting, setIsResetting] = useState(false);
    const [toast, setToast] = useState<{
        message: string;
        type: "success" | "error";
    } | null>(null);

    const resetOrderCount = async () => {
        if (isResetting) return;

        setIsResetting(true);

        try {
            const {
                data: { session },
            } = await supabase.auth.getSession();

            if (!session?.access_token) {
                throw new Error("Sessão inválida ou expirada.");
            }

            const response = await fetch(
                `/api/restaurants/${restaurantId}/reset-order-count`,
                {
                    method: "POST",
                    headers: {
                        Authorization: `Bearer ${session.access_token}`,
                    },
                },
            );
            const data = await response.json().catch(() => null);

            if (!response.ok) {
                throw new Error(
                    data?.error || "Erro ao reiniciar a numeração dos pedidos.",
                );
            }

            setModalOpen(false);
            setToast({
                message: "Numeração reiniciada. O próximo pedido será #1.",
                type: "success",
            });
        } catch (error) {
            setToast({
                message:
                    error instanceof Error
                        ? error.message
                        : "Erro ao reiniciar a numeração dos pedidos.",
                type: "error",
            });
        } finally {
            setIsResetting(false);
        }
    };

    return (
        <>
            <ConfirmModal
                open={modalOpen}
                onClose={() => setModalOpen(false)}
                onConfirm={resetOrderCount}
                title="Reiniciar numeração dos pedidos?"
                description="Os pedidos existentes não serão apagados. O próximo pedido será #1."
                confirmLabel="Reiniciar numeração"
                isLoading={isResetting}
                variant="danger"
            />

            {toast && (
                <Toast
                    message={toast.message}
                    type={toast.type}
                    onClose={() => setToast(null)}
                />
            )}

            <Card className="border panel-control-border border-gray-200 panel-border-standard shadow-sm panel-surface-shadow">
                <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
                    <div>
                        <h3 className="mb-2 text-lg panel-type-lg font-semibold panel-weight-medium text-gray-900 panel-text-primary">
                            Reiniciar numeração dos pedidos
                        </h3>
                        <p className="text-sm panel-type-sm text-gray-500 panel-text-secondary">
                            Reinicie a numeração exibida nos pedidos. O próximo pedido será #1.
                        </p>
                    </div>
                    <Button
                        variant="secondary"
                        className="shrink-0 bg-white"
                        onClick={() => setModalOpen(true)}
                    >
                        Reiniciar numeração
                    </Button>
                </div>
            </Card>
        </>
    );
}
