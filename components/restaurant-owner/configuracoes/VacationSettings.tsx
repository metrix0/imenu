"use client";

import { useState } from "react";
import { Palmtree } from "lucide-react";
import Button from "@/components/ui/Button";
import Card from "@/components/ui/Card";
import ConfigurationCard from "@/components/ui/ConfigurationCard";
import ConfirmModal from "@/components/ui/ConfirmModal";
import DateRangePicker from "@/components/ui/DateRangePicker";
import { PanelIcon } from "@/components/ui/PanelIcon";
import Toast from "@/components/ui/Toast";
import { qrTableAuthenticatedFetch } from "@/lib/qr-table/clientApi";
import { formatVacationDate, isStoreOnVacation, parseVacationPeriod, type VacationPeriod } from "@/lib/menu/storeHoursOverride";
import { getOrderScheduleDate } from "@/lib/menu/orderAvailability";
import { updatePanelHours } from "@/lib/stores/restaurant-owner/panelHoursCache";

const EMPTY_PERIOD = { startDate: "", endDate: "" };

export default function VacationSettings({ restaurantId, period, onChange }: {
    restaurantId: string;
    period?: VacationPeriod | null;
    onChange: (period: VacationPeriod | null) => void;
}) {
    const today = getOrderScheduleDate(new Date());
    const configured = parseVacationPeriod(period);
    const current = configured && configured.endDate >= today ? configured : null;
    const active = isStoreOnVacation(current, today);
    const [modalOpen, setModalOpen] = useState(false);
    const [draft, setDraft] = useState<VacationPeriod>(EMPTY_PERIOD);
    const [saving, setSaving] = useState(false);
    const [toast, setToast] = useState<{ message: string; type: "success" | "error" } | null>(null);
    const selectedPeriod = parseVacationPeriod(draft);

    const save = async (nextPeriod: VacationPeriod | null) => {
        if (saving) return;
        setSaving(true);
        try {
            const response = await qrTableAuthenticatedFetch(`/api/restaurants/${restaurantId}/vacation`, {
                method: "PATCH",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ period: nextPeriod }),
            });
            const data = await response.json().catch(() => null);
            if (!response.ok) throw new Error(data?.error || "Não foi possível atualizar as férias da loja.");
            const saved = parseVacationPeriod(data?.vacation_period);
            onChange(saved);
            updatePanelHours(restaurantId, { vacation_period: saved });
            setModalOpen(false);
            setToast({ message: saved ? "Período de férias salvo." : "Férias canceladas.", type: "success" });
        } catch (error) {
            setToast({ message: error instanceof Error ? error.message : "Erro ao atualizar férias.", type: "error" });
        } finally {
            setSaving(false);
        }
    };

    return <>
        <Card id="tirar-ferias" className="border panel-control-border border-gray-200 panel-border-standard scroll-mt-6">
            <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
                <ConfigurationCard embedded title={active ? "Em férias" : current ? "Férias programadas" : "Tirar férias"}
                    description={current
                        ? `De ${formatVacationDate(current.startDate)} a ${formatVacationDate(current.endDate)}. A loja reabre automaticamente após o período.`
                        : "Programe o fechamento temporário da loja. Seu cardápio continuará visível, exibindo a data de retorno."} />
                <Button variant="secondary" className="shrink-0 !border-pink-200 bg-white text-pink-700 hover:bg-pink-50 hover:!border-pink-300 sm:min-w-36"
                    leftIcon={<PanelIcon icon={Palmtree} />} onClick={() => { setDraft(current ?? EMPTY_PERIOD); setModalOpen(true); }}>
                    {current ? "Gerenciar férias" : "Tirar férias"}
                </Button>
            </div>
        </Card>
        <ConfirmModal open={modalOpen} onClose={() => { if (!saving) setModalOpen(false); }}
            title={current ? "Gerenciar férias" : "Tirar férias"} icon={Palmtree} variant="primary"
            description="Escolha o primeiro e o último dia de férias. A loja volta a seguir os horários cadastrados automaticamente. Os pedidos já recebidos serão preservados."
            content={<DateRangePicker label="Período de férias" value={draft} onChange={setDraft} allowFuture minDate={today} presets={[]} emptyLabel="Selecione o período"
                formatLabel={range => `${formatVacationDate(range.startDate)} — ${formatVacationDate(range.endDate)}`} />}
            confirmLabel={current ? "Salvar período" : "Programar férias"}
            confirmDisabled={!selectedPeriod || selectedPeriod.endDate < today}
            isLoading={saving} onConfirm={() => { if (selectedPeriod) void save(selectedPeriod); }} cancelLabel="Voltar"
            extraAction={current ? { label: active ? "Encerrar férias" : "Cancelar férias", onClick: () => void save(null) } : undefined} />
        {toast && <Toast eventKey={toast} message={toast.message} type={toast.type} onClose={() => setToast(null)} />}
    </>;
}
