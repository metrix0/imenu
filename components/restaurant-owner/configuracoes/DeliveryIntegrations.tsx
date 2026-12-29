"use client";

import ConfigurationCard from "@/components/ui/ConfigurationCard";

import { useEffect, useState } from "react";
import Image from "next/image";
import Card from "@/components/ui/Card";
import Badge from "@/components/ui/Badge";
import Input from "@/components/ui/Input";
import Button from "@/components/ui/Button";
import Dropdown from "@/components/ui/Dropdown";
import ListLoader from "@/components/ui/ListLoader";
import type { SaveState } from "@/components/ui/SaveStatus";
import { useAutoSave } from "@/lib/utils/useAutoSave";
import { qrTableAuthenticatedFetch } from "@/lib/qr-table/clientApi";
import type { DeliveryConfig } from "@/lib/delivery/providers";

const DAY_MS = 86_400_000;
const IFOOD_RELEASE_AT = Date.parse("2027-01-04T00:00:00-03:00");
const PARTNER_RELEASE_AT = IFOOD_RELEASE_AT + 10 * DAY_MS;
const UPCOMING_PARTNERS = [
    { title: "iFood", description: "Integração completa com iFood, incluindo motoboys.", logo: "/logos/ifood.svg", releaseAt: IFOOD_RELEASE_AT },
    { title: "99Food", description: "Integração completa com 99Food.", logo: "/logos/99food.png", releaseAt: PARTNER_RELEASE_AT },
    { title: "Keeta", description: "Integração completa com Keeta.", logo: "/logos/keeta.png", releaseAt: PARTNER_RELEASE_AT },
];

function releaseLabel(releaseAt: number, now: number) {
    const days = Math.ceil((releaseAt - now) / DAY_MS);
    if (days > 1) return `Disponível em ${days} dias`;
    if (days === 1) return "Disponível amanhã";
    return "Disponibilidade prevista para hoje";
}

type Failure = { order_id: string; display_id: string; state: string; error: string | null };
type Props = { restaurantId: string; onSaveState: (state: SaveState) => void };
export default function DeliveryIntegrations({ restaurantId, onSaveState }: Props) {
    const [config, setConfig] = useState<DeliveryConfig | null>(null);
    const [configured, setConfigured] = useState({ ifood: false, machine: false });
    const [available, setAvailable] = useState(false);
    const [error, setError] = useState("");
    const [failures, setFailures] = useState<Failure[]>([]);
    const [retrying, setRetrying] = useState("");
    const [loadVersion, setLoadVersion] = useState(0);
    const [now, setNow] = useState(Date.now);
    useEffect(() => {
        const refresh = () => setNow(Date.now());
        refresh();
        const timer = window.setInterval(refresh, 60_000);
        window.addEventListener("focus", refresh);
        document.addEventListener("visibilitychange", refresh);
        return () => {
            window.clearInterval(timer);
            window.removeEventListener("focus", refresh);
            document.removeEventListener("visibilitychange", refresh);
        };
    }, []);
    const autosave = useAutoSave<DeliveryConfig>(restaurantId, async value => {
        const response = await qrTableAuthenticatedFetch("/api/integrations/delivery", {
            method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ restaurantId, config: { machine: value.machine } }),
        });
        if (!response.ok) throw new Error((await response.json()).error || "Não foi possível salvar a integração.");
        setConfigured(previous => ({ ifood: previous.ifood || Boolean(value.ifood.clientSecret), machine: previous.machine || Boolean(value.machine.apiKey && value.machine.password) }));
    });
    useEffect(() => {
        onSaveState(autosave.status);
    }, [autosave.status, onSaveState]);
    useEffect(() => {
        let canceled = false;
        setConfig(null);
        setError("");
        void (async () => {
            try {
                const response = await qrTableAuthenticatedFetch(`/api/integrations/delivery?restaurantId=${encodeURIComponent(restaurantId)}`, { cache: "no-store" });
                const data = await response.json();
                if (!response.ok) throw new Error(data.error || "Não foi possível carregar as integrações.");
                if (!canceled) { setConfig(data.config); setConfigured(data.configured); setAvailable(data.available); setFailures(data.failures); }
            } catch (cause) { if (!canceled) setError(cause instanceof Error ? cause.message : "Não foi possível carregar as integrações."); }
        })();
        return () => { canceled = true; };
    }, [restaurantId, loadVersion]);
    function change(provider: "ifood" | "machine", field: string, value: string | boolean) {
        if (!config) return;
        const next = { ...config, [provider]: { ...config[provider], [field]: value } };
        setConfig(next);
        autosave.schedule(next);
    }
    const complete = {
        machine: Boolean(config?.machine.username.trim() && config.machine.companyId.trim() && config.machine.payment &&
            (config.machine.apiKey || configured.machine) && (config.machine.password || configured.machine)),
    };
    async function retry(id: string) {
        setRetrying(id);
        setError("");
        try {
            const response = await qrTableAuthenticatedFetch(`/api/orders/${id}/courier`, { method: "POST" });
            const data = await response.json();
            if (!response.ok) throw new Error(data.error);
            setFailures(previous => previous.filter(item => item.order_id !== id));
        } catch (cause) { setError(cause instanceof Error ? cause.message : "Falha ao solicitar o entregador."); }
        finally { setRetrying(""); }
    }
    return <Card className="mb-6 space-y-3 !p-3 sm:!p-4">
        <ConfigurationCard embedded title="Delivery e Parceiros" />
        {error && <div role="alert" className="space-y-2 text-sm panel-type-sm text-red-600"><p>{error}</p>{!config && <Button variant="secondary" onClick={() => setLoadVersion(value => value + 1)}>Tentar novamente</Button>}</div>}
        {!config && !error && <div className="py-6" role="status" aria-label="Carregando"><ListLoader lines={3} /></div>}
        {config && <>
            {UPCOMING_PARTNERS.map(({ title, description, logo, releaseAt }, index) => (
                <div key={title} className={`flex flex-col items-start gap-3 px-3 py-3 sm:flex-row sm:gap-4 sm:px-4 ${index > 0 ? "border-t border-gray-200 panel-border-standard pt-6" : ""}`}>
                    <ConfigurationCard
                        embedded
                        className="min-w-0 flex-1"
                        title={title}
                        description={description}
                        iconAlign="center"
                        icon={<Image src={logo} alt="" width={36} height={36} className="mr-1 h-9 w-9 rounded-md object-contain sm:mr-2" />}
                    />
                    <div className="flex h-9 shrink-0 items-center self-end sm:self-auto">
                        <Badge variant="neutral">{releaseLabel(releaseAt, now)}</Badge>
                    </div>
                </div>
            ))}
            <ConfigurationCard
                embedded
                collapse={{}}
                className="border-t border-gray-200 panel-border-standard px-3 pb-3 pt-6 sm:px-4"
                title="Machine (Chama Delivery)"
                description="Solicite um entregador automaticamente ao aceitar pedidos de entrega."
                iconAlign="center"
                contentClassName="!pt-4 sm:pl-[52px]"
                icon={<Image src="/logos/machine.svg" alt="" width={36} height={36} className="mr-1 h-9 w-9 object-contain sm:mr-2" />}
                configured={complete.machine}
                ariaLabel="Ativar integração Machine"
                checked={config.machine.enabled}
                disabled={!available}
                onChange={checked => change("machine", "enabled", checked)}
                footer={failures.map(failure => (
                    <div key={failure.order_id} role="alert" className="mt-4 flex flex-col gap-3 rounded-lg panel-radius-card border panel-control-border border-red-200 p-3 text-sm panel-type-sm sm:flex-row sm:items-center sm:justify-between">
                        <p>Pedido #{failure.display_id}: {failure.state === "failed" ? failure.error : "Confira a solicitação na Machine antes de solicitar outro entregador."}</p>
                        {failure.state === "failed" && <Button variant="secondary" loading={retrying === failure.order_id} disabled={Boolean(retrying)} onClick={() => void retry(failure.order_id)}>Tentar novamente</Button>}
                    </div>
                ))}
            >
                <p className="text-sm panel-type-sm text-gray-500 panel-text-secondary">Retirada, consumo no local e pedidos importados do iFood não acionam entregadores.</p>
                <Input disabled={!available} label="Chave API Machine" type="password" autoComplete="new-password" placeholder={configured.machine ? "Credencial salva" : "Informe a chave"} value={config.machine.apiKey} onChange={event => change("machine", "apiKey", event.target.value)} />
                <div className="grid gap-4 sm:grid-cols-2">
                    <Input disabled={!available} label="Usuário Machine" autoComplete="off" value={config.machine.username} onChange={event => change("machine", "username", event.target.value)} />
                    <Input disabled={!available} label="Senha Machine" type="password" autoComplete="new-password" placeholder={configured.machine ? "Credencial salva" : "Informe a senha"} value={config.machine.password} onChange={event => change("machine", "password", event.target.value)} />
                    <Input disabled={!available} label="ID da empresa na Machine" inputMode="numeric" value={config.machine.companyId} onChange={event => change("machine", "companyId", event.target.value)} />
                    <Input disabled={!available} label="ID da categoria (opcional)" inputMode="numeric" value={config.machine.categoryId} onChange={event => change("machine", "categoryId", event.target.value)} />
                </div>
                <Dropdown disabled={!available} label="Pagamento do serviço de entrega" value={config.machine.payment} options={[
                    { value: "", label: "Selecione" }, { value: "F", label: "Faturado" }, { value: "R", label: "Carteira de créditos" },
                    { value: "D", label: "Dinheiro" }, { value: "B", label: "Débito" }, { value: "C", label: "Crédito" }, { value: "X", label: "Pix" },
                ]} onChange={event => change("machine", "payment", event.target.value)} />
            </ConfigurationCard>
        </>}
    </Card>;
}

