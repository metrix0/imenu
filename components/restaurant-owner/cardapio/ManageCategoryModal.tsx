"use client";

import { useState, useEffect } from "react";
import { supabase } from "@/lib/database/supabaseClient";
import { validateCategorySchedule } from "@/lib/menu/categorySchedule";
import type { Category } from "@/lib/types/types";
import Modal from "@/components/ui/Modal";
import Input from "@/components/ui/Input";
import Button from "@/components/ui/Button";
import ConfirmModal from "@/components/ui/ConfirmModal";
import Card from "@/components/ui/Card";
import ConfigurationCard from "@/components/ui/ConfigurationCard";
import SaveStatus from "@/components/ui/SaveStatus";
import { useAutoSave } from "@/lib/utils/useAutoSave";
import AvailabilityScheduleEditor, { useAvailabilityScheduleEditor } from "./AvailabilityScheduleEditor";

interface ManageCategoryModalProps {
    isOpen: boolean;
    onClose: () => void;
    onSuccess: () => void;
    onPauseChanged: (id: string, paused: boolean) => void;
    restaurantId: string;
    categoryToEdit?: Pick<Category, "id" | "name" | "availability_schedule" | "is_paused"> | null;
}

export default function ManageCategoryModal({
    isOpen,
    onClose,
    onSuccess,
    onPauseChanged,
    restaurantId,
    categoryToEdit,
}: ManageCategoryModalProps) {
    const [name, setName] = useState("");
    const [paused, setPaused] = useState(false);
    const pauseSave = useAutoSave<boolean>(isOpen && categoryToEdit ? `${restaurantId}:${categoryToEdit.id}` : null, async value => {
        if (!categoryToEdit) return;
        const { data, error } = await supabase.from("categories").update({ is_paused: value })
            .eq("id", categoryToEdit.id).eq("restaurant_id", restaurantId).select("id, is_paused").single();
        if (error || !data) throw new Error("Não foi possível salvar a disponibilidade da categoria.");
        onPauseChanged(data.id, data.is_paused);
    });
    const pauseSaving = pauseSave.status === "saving";
    const [isLoading, setIsLoading] = useState(false);
    const [isDeleteModalOpen, setIsDeleteModalOpen] = useState(false);
    const scheduleEditor = useAvailabilityScheduleEditor(categoryToEdit?.availability_schedule);
    const { reset } = scheduleEditor;

    useEffect(() => {
        if (!isOpen) return;
        setName(categoryToEdit?.name || "");
        setPaused(categoryToEdit?.is_paused === true);
        reset(categoryToEdit?.availability_schedule);
    }, [isOpen, categoryToEdit, reset]);

    const handleSave = async () => {
        if (!name.trim() || pauseSaving) return;
        const schedule = scheduleEditor.schedule;
        const errorMessage = validateCategorySchedule(schedule);
        if (errorMessage) {
            scheduleEditor.showError(errorMessage);
            return;
        }

        setIsLoading(true);
        try {
            if (categoryToEdit) {
                const { error } = await supabase
                    .from("categories")
                    .update({ name: name.trim(), availability_schedule: schedule })
                    .eq("id", categoryToEdit.id);
                if (error) throw error;
            } else {
                const { count, error: countError } = await supabase
                    .from("categories")
                    .select("*", { count: "exact", head: true })
                    .eq("restaurant_id", restaurantId);
                if (countError) throw countError;
                const { error } = await supabase
                    .from("categories")
                    .insert({
                        name: name.trim(),
                        restaurant_id: restaurantId,
                        position: (count || 0) + 1,
                        availability_schedule: schedule,
                    });
                if (error) throw error;
            }
            onSuccess();
            onClose();
        } catch (error: any) {
            console.error("Erro ao salvar categoria:", error);
            alert(`Erro ao salvar categoria: ${error.message || "Erro desconhecido"}`);
        } finally {
            setIsLoading(false);
        }
    };

    const executeDelete = async () => {
        if (!categoryToEdit) return;
        setIsLoading(true);
        try {
            const { error } = await supabase.from("categories").delete().eq("id", categoryToEdit.id);
            if (error) throw error;
            onSuccess();
            setIsDeleteModalOpen(false);
            onClose();
        } catch (error) {
            console.error("Erro ao deletar:", error);
            alert("Não foi possível deletar (verifique se há itens vinculados).");
            setIsDeleteModalOpen(false);
        } finally {
            setIsLoading(false);
        }
    };

    return (
        <>
            {isOpen && <SaveStatus status={pauseSave.status} />}
            <Modal height={680} open={isOpen} onClose={() => { if (!pauseSaving) onClose(); }}>
                <div className="w-full space-y-5 p-6">
                    <h2 className="text-xl panel-type-xl font-semibold panel-weight-medium text-gray-900 panel-text-primary">
                        {categoryToEdit ? "Editar categoria" : "Adicionar categoria"}
                    </h2>

                    <Input
                        label="Nome da categoria"
                        placeholder="Ex: Bebidas, Lanches..."
                        value={name}
                        onChange={event => setName(event.target.value)}
                        autoFocus
                    />

                    {categoryToEdit && (
                        <Card className="!p-4 !shadow-none">
                            <ConfigurationCard embedded title="Categoria ativa" ariaLabel="Categoria ativa"
                                description="Ao pausar, todos os produtos da categoria ficam indisponíveis."
                                checked={!paused} disabled={isLoading || pauseSaving}
                                onChange={checked => { setPaused(!checked); pauseSave.schedule(!checked); }} />
                        </Card>
                    )}
                    {pauseSave.error && <p role="alert" className="text-sm panel-type-sm text-red-600">{pauseSave.error}</p>}
                    <AvailabilityScheduleEditor editor={scheduleEditor} subject="da categoria" />

                    <div className="flex flex-wrap justify-end gap-2 pt-2">
                        {categoryToEdit && (
                            <Button variant="secondary" onClick={() => setIsDeleteModalOpen(true)} disabled={isLoading || pauseSaving} className="mr-auto text-red-600">
                                Excluir
                            </Button>
                        )}
                        <Button variant="secondary" onClick={onClose} disabled={isLoading || pauseSaving}>Cancelar</Button>
                        <Button onClick={handleSave} loading={isLoading} disabled={isLoading || pauseSaving || !name.trim()}>Salvar</Button>
                    </div>
                </div>
            </Modal>
            <ConfirmModal
                open={isDeleteModalOpen}
                onClose={() => setIsDeleteModalOpen(false)}
                onConfirm={executeDelete}
                title="Excluir categoria"
                description={`Tem certeza que deseja excluir "${categoryToEdit?.name}"? Isso pode ocultar os itens que pertencem a ela.`}
                confirmLabel="Excluir categoria"
                isLoading={isLoading}
                variant="danger"
            />
        </>
    );
}
