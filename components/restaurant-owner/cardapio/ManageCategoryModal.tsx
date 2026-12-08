"use client";

import { useState, useEffect, useRef } from "react";
import { supabase } from "@/lib/database/supabaseClient";
import { validateCategorySchedule, type CategorySchedule } from "@/lib/menu/categorySchedule";
import type { Category } from "@/lib/types/types";
import Modal from "@/components/ui/Modal";
import Input from "@/components/ui/Input";
import Button from "@/components/ui/Button";
import ConfirmModal from "@/components/ui/ConfirmModal";
import Switch from "@/components/ui/Switch";
import SaveStatus from "@/components/ui/SaveStatus";
import { useAutoSave } from "@/lib/utils/useAutoSave";
import AvailabilityScheduleEditor, { useAvailabilityScheduleEditor } from "./AvailabilityScheduleEditor";

type CategorySettings = { name: string; is_paused: boolean; availability_schedule: CategorySchedule };

interface ManageCategoryModalProps {
    isOpen: boolean;
    onClose: () => void;
    onSuccess: () => void;
    onCategoryChanged: (id: string, changes: CategorySettings) => void;
    restaurantId: string;
    categoryToEdit?: Pick<Category, "id" | "name" | "availability_schedule" | "is_paused"> | null;
}

export default function ManageCategoryModal({
    isOpen,
    onClose,
    onSuccess,
    onCategoryChanged,
    restaurantId,
    categoryToEdit,
}: ManageCategoryModalProps) {
    const [name, setName] = useState("");
    const [paused, setPaused] = useState(false);
    const draft = useRef<CategorySettings>({ name: "", is_paused: false, availability_schedule: null });
    const save = useAutoSave<CategorySettings>(isOpen && categoryToEdit ? `${restaurantId}:${categoryToEdit.id}` : null, async value => {
        if (!categoryToEdit) return;
        const { data, error } = await supabase.from("categories").update(value)
            .eq("id", categoryToEdit.id).eq("restaurant_id", restaurantId)
            .select("id, name, is_paused, availability_schedule").single();
        if (error || !data) throw new Error("Não foi possível salvar a categoria.");
        onCategoryChanged(data.id, { name: data.name, is_paused: data.is_paused, availability_schedule: data.availability_schedule });
    });
    const saving = save.status === "saving";
    const [isLoading, setIsLoading] = useState(false);
    const [isDeleteModalOpen, setIsDeleteModalOpen] = useState(false);
    const updateSettings = (changes: Partial<CategorySettings>) => {
        draft.current = { ...draft.current, ...changes };
        save.schedule(draft.current);
    };
    const scheduleEditor = useAvailabilityScheduleEditor(categoryToEdit?.availability_schedule,
        categoryToEdit ? schedule => updateSettings({ availability_schedule: schedule }) : undefined);
    const { reset } = scheduleEditor;

    useEffect(() => {
        if (!isOpen) return;
        draft.current = { name: categoryToEdit?.name || "", is_paused: categoryToEdit?.is_paused === true, availability_schedule: categoryToEdit?.availability_schedule ?? null };
        setName(draft.current.name);
        setPaused(categoryToEdit?.is_paused === true);
        reset(categoryToEdit?.availability_schedule);
    }, [isOpen, categoryToEdit, reset]);

    const handleSave = async () => {
        if (!name.trim() || categoryToEdit) return;
        const schedule = scheduleEditor.schedule;
        const errorMessage = validateCategorySchedule(schedule);
        if (errorMessage) {
            scheduleEditor.showError(errorMessage);
            return;
        }

        setIsLoading(true);
        try {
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
            {isOpen && categoryToEdit && <SaveStatus status={!name.trim() || scheduleEditor.scheduleError ? "error" : save.status} />}
            <Modal height={680} open={isOpen} onClose={() => { if (!saving && !isLoading && !isDeleteModalOpen) onClose(); }} className="!overflow-hidden" bodyClassName="flex min-h-0 flex-col !overflow-hidden">
                <div className="min-h-0 w-full flex-1 space-y-5 overflow-y-auto p-6">
                    <div className="flex items-center gap-3 pr-10">
                        <h2 className="!pr-0 text-xl panel-type-xl font-semibold panel-weight-medium text-gray-900 panel-text-primary">
                            {categoryToEdit ? "Editar categoria" : "Adicionar categoria"}
                        </h2>
                        {categoryToEdit && (
                            <Switch checked={!paused} disabled={isLoading || saving}
                                aria-label="Categoria ativa" title={paused ? "Reativar categoria" : "Pausar categoria"}
                                onClick={() => { setPaused(!paused); updateSettings({ is_paused: !paused }); }} />
                        )}
                    </div>

                    <Input
                        label="Nome da categoria"
                        placeholder="Ex: Bebidas, Lanches..."
                        value={name}
                        onChange={event => {
                            const value = event.target.value;
                            setName(value);
                            if (categoryToEdit && value.trim()) updateSettings({ name: value.trim() });
                        }}
                        autoFocus
                    />

                    {categoryToEdit && !name.trim() && <p role="alert" className="text-sm panel-type-sm text-red-600">Informe o nome da categoria.</p>}
                    {save.error && <p role="alert" className="text-sm panel-type-sm text-red-600">{save.error}</p>}
                    <AvailabilityScheduleEditor editor={scheduleEditor} subject="da categoria" />

                </div>
                <div className="flex shrink-0 flex-wrap justify-end gap-2 border-t border-gray-200 panel-border-standard px-6 py-4">
                        {categoryToEdit && (
                            <Button variant="secondary" onClick={() => setIsDeleteModalOpen(true)} disabled={isLoading || saving} className="mr-auto text-red-600">
                                Excluir
                            </Button>
                        )}
                        <Button variant={categoryToEdit ? "primary" : "secondary"} onClick={onClose} disabled={isLoading || saving}>{categoryToEdit ? "Concluir" : "Cancelar"}</Button>
                        {!categoryToEdit && <Button onClick={handleSave} loading={isLoading} disabled={isLoading || !name.trim()}>Salvar</Button>}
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
