"use client";

import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import Card from "@/components/ui/Card";
import {Check, LogIn, MessageCircle} from "lucide-react";
import Button from "@/components/ui/Button";
import SettingsToggle from "@/components/ui/SettingsToggle";
import DevDialog from "./DevDialog";
import SupportConversationDialog, { type ActiveSupportConversation, type SupportConversationTarget } from "./SupportConversationDialog";
import styles from "./dashboard.module.css";
import Badge from "@/components/ui/Badge";
import { formatPhone, getWhatsappUrl } from "@/lib/dev/supportView";
import Tooltip from "@/components/ui/Tooltip";
import Loader from "@/components/ui/Loader";
import { adoption, PlusAdoptionBadge, type PlusUsageRestaurant } from "./PlusAdoptionBadge";
import DevLoading from "./DevLoading";
import PagedTable, { type PageData } from "./PagedTable";
import dynamic from "next/dynamic";
const IaAssistantConversationsSection=dynamic(()=>import("./IaAssistantConversationsSection"),{ssr:false});
import { calculateOnePercentPayout } from "@/lib/services/payoutSafety";
import { normalizeCreationStep } from "@/lib/restaurantCreation";
import { devJson } from "@/lib/dev/client";
import { formatCurrencyFromCents, formatDateTime, accountAge } from "@/lib/dev/dashboardFormat";

export type Restaurant = { id: string; name: string; email?: string | null; phone?: string | null; store_phone?: string | null; owner_phone?: string | null; created_at?: string; plus_since?: string | null; has_paid?: boolean; plus?: boolean; gmv_cents?: number | string | null; payment_info?: string | null; payment_info_type?: string | null; url_slug?: string | null; creation_step?: number | null; first_time?: boolean | null; onboarding_completed_at?: string | null; city?: string | null; state?: string | null; pickup_enabled?: boolean | null; delivery_disabled?: boolean | null; preorder_only?: boolean | null; support_conversation_id?: string | null; support_phone?: string | null; support_mode?: "ai" | "human" | null; last_message?: string | null; last_message_at?: string | null };
type Payment = { id: string; amount_cents: number; status: string; created_at: string; product_key?: string; failure_reason?: string | null; billing_type?: string | null; last_order_at?: string | null };
type Details = { restaurant: Restaurant & { origin?: string | null }; metrics: { gmv_cents: number; orders: number; online_cents: number; monthly_gmv_cents: number }; analysis: { potential: { cents?: number; assumptions?: string; reason?: string; available?: boolean }; summary: string } | null };
const PIX_KEY_TYPE_LABELS: Record<string, string> = {
    CPF: "CPF", CNPJ: "CNPJ", EMAIL: "E-mail", PHONE: "Telefone", EVP: "Chave aleatória",
};
const empty = <T,>(): PageData<T> => ({rows:[],total:0,page:0,pageCount:1});
export function PhoneLink({ phone }: { phone?: string | null }) {
    const href = getWhatsappUrl(phone || "");
    return href
        ? <a href={href} target="_blank" rel="noopener noreferrer" title={formatPhone(phone || "")} className="inline-block max-w-full truncate whitespace-nowrap text-[#c43700] align-middle" onClick={e => e.stopPropagation()}>{formatPhone(phone || "")}</a>
        : <span>—</span>;
}

export function CustomerBadge({ restaurant: r }: { restaurant: Restaurant }) {
    return <span className="inline-flex items-center gap-2 whitespace-nowrap"><Badge className="whitespace-nowrap" variant={r.plus ? "brand" : "neutral"}>{r.plus ? "iMenu Plus" : r.has_paid ? "Pagante histórico" : "Gratuito"}</Badge>{r.plus && r.plus_since && <span className="text-xs panel-type-xs font-normal text-gray-500 panel-text-secondary">há {accountAge(r.plus_since)}</span>}</span>;
}

function PaymentHistory({ id, kind }: { id: string; kind: "payments" | "payouts" }) {
    const [page, setPage] = useState(0);
    const [data, setData] = useState(empty<Payment>);
    const [error, setError] = useState("");
    const [loading, setLoading] = useState(true);
    useEffect(() => {
        const controller = new AbortController(); setLoading(true);
        void devJson<PageData<Payment>>(`/api/dev/restaurants?mode=crm&restaurant_id=${id}&section=${kind}&page=${page}`, { signal: controller.signal })
            .then(setData).catch(e => { if (!controller.signal.aborted) setError(e.message); }).finally(() => { if (!controller.signal.aborted) setLoading(false); });
        return () => controller.abort();
    }, [id, kind, page]);
    return <div>{error && <p role="alert">{error}</p>}<PagedTable pageSize={10} data={data} onPage={setPage} loading={loading} rowKey={r => r.id} columns={[
        { key: "date", label: "Data", render: r => formatDateTime(r.created_at) },
        ...(kind === "payouts" ? [{
            key: "last_order", label: "Último pedido do repasse",
            render: (r: Payment) => formatDateTime(r.last_order_at ?? null),
        }] : []),
        { key: "amount", label: "Valor", render: r => formatCurrencyFromCents(r.amount_cents) },
        ...(kind === "payments" ? [{key:"type",label:"Tipo",render:(r:Payment)=>({PIX:"Pix",CREDIT_CARD:"Cartão de crédito",DEBIT_CARD:"Cartão de débito",BOLETO:"Boleto",UNDEFINED:"Não informado"} as Record<string,string>)[r.billing_type || ""] || r.billing_type || "—"}] : []),
        { key: "status", label: "Status", render: r => <Tooltip text={r.failure_reason || ""} showOnClick><span>{r.status}</span></Tooltip> },
    ]} /></div>;
}

function RestaurantActions({ restaurant }: { restaurant: Restaurant }) {
    const { openConversation } = useDevProfile();
    const [error, setError] = useState("");
    const [entering, setEntering] = useState(false);

    async function enter() {
        const target = window.open("", "_blank");
        if (!target) { setError("Permita pop-ups para abrir o restaurante."); return; }
        target.opener = null; setEntering(true);
        try {
            const origin = window.location.origin;
            const targetOrigin = origin === "https://preview.imenuapp.com.br" ? "https://imenuapp.com.br" : origin.startsWith("https://imenuapp.com.br") || origin === "https://www.imenuapp.com.br" ? "https://preview.imenuapp.com.br" : origin;
            const result = await devJson<{ action_link: string }>("/api/dev/restaurants", { method: "POST", body: JSON.stringify({ restaurantId: restaurant.id, targetOrigin }) });
            target.location.replace(result.action_link);
        } catch (e) { target.close(); setError((e as Error).message); } finally { setEntering(false); }
    }
    return <div className="min-w-0">
        <div className="flex flex-wrap items-center gap-2 md:flex-nowrap">
            <IaAssistantConversationsSection restaurant={{ restaurantId: restaurant.id, restaurantName: restaurant.name }} />
            <Button variant="secondary" leftIcon={<MessageCircle size={16} aria-hidden="true" />} onClick={() => openConversation(restaurant.support_conversation_id ? { id: restaurant.support_conversation_id, mode: restaurant.support_mode === "human" ? "human" : "ai", restaurant_name: restaurant.name, phone: restaurant.support_phone ?? null } : null, restaurant.name)}>Abrir conversa</Button>
            <Button leftIcon={<LogIn size={16} aria-hidden="true" />} loading={entering} onClick={() => void enter()}>Entrar no restaurante</Button>
        </div>
        {error && <div role="alert" className="mt-2 text-sm panel-type-sm text-red-700">{error}</div>}
    </div>;
}

function RestaurantPlusAdoption({ restaurant }: { restaurant: Restaurant }) {
    const hasPlusHistory = Boolean(restaurant.plus || restaurant.plus_since || restaurant.has_paid);
    const [usage, setUsage] = useState<PlusUsageRestaurant | null>(null);
    const [loading, setLoading] = useState(hasPlusHistory);
    const [error, setError] = useState(false);
    useEffect(() => {
        if (!hasPlusHistory) return;
        const controller = new AbortController();
        setLoading(true);
        setError(false);
        void devJson<{ restaurants: PlusUsageRestaurant[] }>(`/api/dev/quality-assurance/plus-usage?restaurant_id=${encodeURIComponent(restaurant.id)}`, { signal: controller.signal })
            .then(result => { if (!controller.signal.aborted) setUsage(result.restaurants[0] ?? null); })
            .catch(() => { if (!controller.signal.aborted) setError(true); })
            .finally(() => { if (!controller.signal.aborted) setLoading(false); });
        return () => controller.abort();
    }, [restaurant.id, restaurant.plus, hasPlusHistory]);
    const score = usage && adoption(usage);
    return <div className="shrink-0">
        <p className="mb-2 text-xs panel-type-xs text-gray-500 panel-text-secondary">Adoção iMenu Plus</p>
        <div className="flex items-center gap-2 text-sm panel-type-sm">
            {!hasPlusHistory ? <span>—</span> : loading ? <span role="status" aria-label="Carregando"><Loader className="!h-4 !w-4 !border-2" /></span> : error ? <span role="alert" className="text-red-700">Indisponível</span> : usage && score ? <><PlusAdoptionBadge restaurant={usage} showOnClick /><span className="tabular-nums">{score.used} / {score.total} recursos</span></> : <span>—</span>}
        </div>
    </div>;
}

function RestaurantDetails({ restaurant: initialRestaurant, onLoaded }: { restaurant: Restaurant; onLoaded:(restaurant:Restaurant)=>void }) {
    const [data, setData] = useState<Details | null>(null);
    const restaurant=data?.restaurant || initialRestaurant;
    const pixKey = restaurant.payment_info?.trim();
    const pixKeyType = restaurant.payment_info_type?.trim();
    const completedSteps = restaurant.first_time === false || restaurant.onboarding_completed_at
        ? (restaurant.creation_step === 5 ? 5 : 4)
        : normalizeCreationStep(restaurant.creation_step) - 1;
    const [due, setDue] = useState<number | null>(null);
    const [error, setError] = useState("");
    const [pendingMode, setPendingMode] = useState<"ai" | "human" | null>(null);
    const [modeError, setModeError] = useState("");
    async function changeSupportMode(human: boolean) {
        const id = data?.restaurant.support_conversation_id;
        if (!id || pendingMode) return;
        const mode = human ? "human" : "ai";
        setPendingMode(mode);
        setModeError("");
        try {
            await devJson("/api/dev/support", {
                method: "POST", body: JSON.stringify({ action: "set_conversation_mode", id, mode, modeOnly: true }),
            });
            setData(current => current?.restaurant.support_conversation_id === id
                ? { ...current, restaurant: { ...current.restaurant, support_mode: mode } } : current);
        } catch (caught) {
            setModeError(caught instanceof Error ? caught.message : "Não foi possível alterar o atendimento.");
        } finally {
            setPendingMode(null);
        }
    }
    useEffect(() => {
        let active = true;
        void devJson<Details>(`/api/dev/restaurants?mode=crm&restaurant_id=${restaurant.id}`)
            .then(result => { if (active) {setData(result);if(result.restaurant)onLoaded(result.restaurant);} })
            .catch(e => { if (active) setError(e.message); });
        return () => { active = false; };
    }, [restaurant.id, onLoaded]);
    useEffect(() => {
        let active = true;
        void devJson<{ payables: { restaurantId: string; grossCents: number; payzuFeeCents: number }[] }>("/api/dev/payout")
            .then(result => {
                const row = result.payables.find(r => r.restaurantId === restaurant.id);
                if (active) setDue(calculateOnePercentPayout(row?.grossCents || 0, row?.payzuFeeCents || 0).netCents);
            }).catch(e => { if (active) setError(e.message); });
        return () => { active = false; };
    }, [restaurant.id]);
    if(!data&&!error&&!initialRestaurant.created_at)return <DevLoading/>;
    return <div className="space-y-6">
        <dl className={`${styles.crmDetails} ${styles.crmContacts}`}>
            <div><dt>E-mail</dt><dd title={restaurant.email || undefined}>{restaurant.email || "—"}</dd></div>
            <div><dt>Celular loja</dt><dd><PhoneLink phone={restaurant.store_phone} /></dd></div>
            <div><dt>Celular dono</dt><dd><PhoneLink phone={restaurant.owner_phone || restaurant.phone} /></dd></div>
            <div><dt>Conta há</dt><dd>{accountAge(restaurant.created_at)}</dd></div>
            <div><dt>Origem</dt><dd>{data?.restaurant?.origin || "—"}</dd></div>
        </dl>
        {error && <p role="alert" className="text-sm panel-type-sm text-red-700">{error}</p>}
        <section className={styles.crmDetailBlock}>
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                <h3 className="!mb-0">Visão geral</h3>
                {restaurant.support_conversation_id && <SettingsToggle label="Atendimento humano"
                    checked={(pendingMode ?? restaurant.support_mode) === "human"}
                    disabled={!data || !!pendingMode} onChange={human => void changeSupportMode(human)} />}
            </div>
            {modeError && <p role="alert" className="mb-3 text-sm panel-type-sm text-red-700">{modeError}</p>}
            {!data ? <div className="flex min-h-32 items-center justify-center"><DevLoading /></div> : <>
                <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
                    {([["GMV", formatCurrencyFromCents(data.metrics.gmv_cents)], ["GMV online", formatCurrencyFromCents(data.metrics.online_cents)], ["GMV do mês", formatCurrencyFromCents(data.metrics.monthly_gmv_cents)], ["A repassar", due === null ? "—" : formatCurrencyFromCents(due)]] as const).map(([label, value]) => <Card key={label} className="min-w-0"><p className="text-xs panel-type-xs text-gray-500 panel-text-secondary">{label}</p><p className="mt-2 break-words text-lg panel-type-lg font-semibold panel-weight-medium tabular-nums xl:text-xl">{value}</p></Card>)}
                </div>
                <p className="mt-5 text-sm panel-type-sm leading-6"><span className="font-medium">Potencial Vendas IA</span>{" · "}{data.analysis?.potential?.available && data.analysis.potential.cents != null ? formatCurrencyFromCents(data.analysis.potential.cents) : "Sem estimativa disponível"}{(data.analysis?.potential?.assumptions || data.analysis?.potential?.reason || data.analysis?.summary) && <span className="text-gray-500 panel-text-secondary">{" · "}{data.analysis?.potential?.assumptions || data.analysis?.potential?.reason || data.analysis?.summary}</span>}</p>
                <div className="mt-5 space-y-4">
                    <dl className={styles.crmDetails}>
                        <div><dt>Data de criação</dt><dd>{formatDateTime(restaurant.created_at || null)}</dd></div>
                        <div><dt>Cidade / UF</dt><dd title={[restaurant.city,restaurant.state].filter(Boolean).join(" / ")}>{[restaurant.city,restaurant.state].filter(Boolean).join(" / ") || "—"}</dd></div>
                        <div><dt>Cardápio</dt><dd>{restaurant.url_slug ? <a className={styles.profileLink} href={`/${restaurant.url_slug}`} target="_blank" rel="noopener noreferrer" title={`/${restaurant.url_slug}`}>/{restaurant.url_slug}</a> : "—"}</dd></div>
                        <div>
                            <dt>Chave PIX</dt>
                            <dd className="text-gray-500 panel-text-secondary">{pixKey
                                ? (pixKeyType && PIX_KEY_TYPE_LABELS[pixKeyType]) || "Tipo não cadastrado"
                                : "Não cadastrada"}</dd>
                            {pixKey && <dd><span className="block break-all whitespace-normal">{pixKey}</span></dd>}
                        </div>
                    </dl>
                    <div className="flex flex-wrap items-start justify-between gap-x-8 gap-y-4">
                        <div><p className="mb-2 text-xs panel-type-xs text-gray-500 panel-text-secondary">Etapas do cadastro · {completedSteps}/5</p><div className="flex flex-wrap gap-2" aria-label="Etapas do cadastro">{["Cardápio","Disponibilidade","Loja","Localização","iMenu Plus (opcional)"].map((step,index)=><Badge key={step} variant={index < completedSteps ? "success" : "neutral"}>{index < completedSteps && <Check size={12} aria-hidden="true" className="mr-1" />}{step}</Badge>)}</div></div>
                        <RestaurantPlusAdoption restaurant={restaurant} />
                    </div>
                </div>
            </>}
        </section>
        <section className={styles.crmDetailBlock}><h3>Repasses</h3><PaymentHistory id={restaurant.id} kind="payouts" /></section>
        <section className={styles.crmDetailBlock}><h3>Pagamentos</h3><PaymentHistory id={restaurant.id} kind="payments" /></section>
    </div>;
}

type ProfileContextValue = {
    openProfile: (restaurant: Restaurant) => void;
    openConversation: (conversation: SupportConversationTarget | null, description?: string, onSent?: () => void) => void;
};
const ProfileContext=createContext<ProfileContextValue|null>(null);
export function useDevProfile(){const context=useContext(ProfileContext);if(!context)throw new Error("DevProfileProvider missing");return context;}
export default function DevProfileProvider({children}:{children:ReactNode}){
 const [selected,setSelected]=useState<Restaurant|null>(null);
 const [activeConversation,setActiveConversation]=useState<ActiveSupportConversation|null>(null);
 const openConversation: ProfileContextValue["openConversation"] = (conversation, description, onSent) => {
  setSelected(null);
  setActiveConversation({conversation,description,onSent});
 };
 return <ProfileContext.Provider value={{openProfile:setSelected,openConversation}}>
  {children}
  <DevDialog wide title={selected?.name||"Restaurante"} description={selected?.plus !== undefined ? <CustomerBadge restaurant={selected}/> : undefined} headerActions={selected ? <RestaurantActions key={selected.id} restaurant={selected} /> : undefined} open={Boolean(selected)} onClose={()=>setSelected(null)}>{selected&&<RestaurantDetails key={selected.id} restaurant={selected} onLoaded={setSelected}/>}</DevDialog>
  <SupportConversationDialog active={activeConversation} onClose={()=>setActiveConversation(null)} />
 </ProfileContext.Provider>;
}
