"use client";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { supabase } from "@/lib/database/supabaseClient";
import { useCreationStore } from "@/lib/stores/restaurant-owner/creationStore";
import WeeklyScheduleClick, { Availability, TimeSlot } from "@/components/restaurant-owner/configuracoes/WeeklyScheduleClick";
import Button from "@/components/ui/Button";
import Card from "@/components/ui/Card";
import { PanelIcon } from "@/components/ui/PanelIcon";
import { Star } from "lucide-react";
import { PageHeader, PageSaveStatusProvider } from "@/components/ui/SaveStatus";
import Loader from "@/components/ui/Loader";
import PreorderModeToggle from "@/components/restaurant-owner/configuracoes/PreorderModeToggle";

export default function DisponibilidadePage() {
    return <PageSaveStatusProvider><DisponibilidadeContent /></PageSaveStatusProvider>;
}

function DisponibilidadeContent() {
    const router = useRouter(); const { setRestaurantId } = useCreationStore();
    const [availability, setAvailability] = useState<Availability>({}); const [id, setId] = useState<string | null>(null); const [loading, setLoading] = useState(true); const [preorderOnly, setPreorderOnly] = useState(false); const [openPreorderConfirmationSignal, setOpenPreorderConfirmationSignal] = useState(0); const [saving, setSaving] = useState(false); const [skipping, setSkipping] = useState(false);
    useEffect(() => { void (async () => { const { data: { session } } = await supabase.auth.getSession(); if (!session) return router.replace("/restaurante/login"); const { data } = await supabase.from("restaurants").select("id,availability_json,preorder_only").eq("user_id", session.user.id).single(); if (data) { setId(data.id); setRestaurantId(data.id); setAvailability((data.availability_json as Availability) || {}); setPreorderOnly(data.preorder_only === true); } setLoading(false); })(); }, []);
    const recommended = () => { const slots: TimeSlot[] = [{ open: "11:00", close: "15:00" }, { open: "18:00", close: "23:00" }]; setAvailability(Object.fromEntries(["0","1","2","3","4","5","6"].map((key) => [key, slots.map((slot) => ({ ...slot }))]))); };
    const save = async () => { if (!id) return; setSaving(true); try { const response = await fetch(`/api/restaurants/${id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ availability_json: availability, creation_step: 3 }) }); if (!response.ok) throw new Error(); router.push("/restaurante/criar/loja"); } catch { alert("Erro ao salvar horários."); } finally { setSaving(false); } };
    const skip = async () => { if (!id) return; setSkipping(true); try { const response = await fetch(`/api/restaurants/${id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ creation_step: 3 }) }); if (!response.ok) throw new Error(); router.push("/restaurante/criar/loja"); } catch { alert("Erro ao continuar."); } finally { setSkipping(false); } };
    if (loading) return <main className="flex min-h-[50vh] items-center justify-center"><Loader /></main>;
    return <div className="flex flex-col"><div className="mx-auto w-full max-w-6xl flex-1 overflow-x-hidden px-4 pb-32 pt-8 sm:px-6"><div className="mb-8"><p className="mb-2 text-xs panel-type-xs font-bold panel-weight-medium uppercase tracking-[0.18em] text-brand panel-accent">Etapa 2/4</p><PageHeader title="Horário de Funcionamento" description={<>Defina quando sua loja estará aberta. Trabalha só com encomendas?{" "}<button type="button" className="cursor-pointer font-medium text-brand panel-accent underline hover:underline" onClick={() => { document.getElementById("preorder-mode")?.scrollIntoView({ behavior: "smooth", block: "center" }); if (!preorderOnly) window.setTimeout(() => setOpenPreorderConfirmationSignal((value) => value + 1), 400); }}>Clique aqui</button></>} actions={!preorderOnly && <Button type="button" variant="secondary" leftIcon={<PanelIcon icon={Star} />} onClick={recommended}>Usar horários recomendados</Button>} /></div>{!preorderOnly && <Card role="region" aria-label="Horários da semana" className="sm:py-6 sm:pr-6"><WeeklyScheduleClick value={availability} onChange={setAvailability} /></Card>}<div id="preorder-mode" className="mt-6 scroll-mt-24"><PreorderModeToggle restaurantId={id} enabled={preorderOnly} onChange={setPreorderOnly} openConfirmationSignal={openPreorderConfirmationSignal} /></div></div><div className="fixed inset-x-0 bottom-0 z-40 border-t border-gray-200 panel-border-standard bg-white p-4"><div className="mx-auto flex max-w-4xl 2xl:max-w-6xl items-center justify-between"><button onClick={() => router.back()} className="cursor-pointer text-[13px] font-medium text-brand panel-accent">Voltar</button><div className="flex items-center gap-3"><button type="button" onClick={skip} disabled={saving || skipping} className="cursor-pointer text-[13px] font-medium text-gray-500 panel-text-secondary transition-colors hover:text-brand disabled:cursor-not-allowed disabled:opacity-50">{skipping ? "Pulando..." : "Pular"}</button><Button onClick={save} loading={saving} disabled={skipping} className="px-8">Continuar</Button></div></div></div></div>;
}
