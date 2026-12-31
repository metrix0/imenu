"use client";

import { useEffect, useState } from "react";
import Button from "@/components/ui/Button";
import DataTable from "@/components/ui/DataTable";
import Input from "@/components/ui/Input";
import Modal from "@/components/ui/Modal";
import { crmRequest } from "@/lib/api/crm";
import { formatPhone } from "@/lib/dev/dashboardFormat";

type Blacklist = { contacts: { phone: string; created_at: string }[] };
const endpoint = "/api/whatsapp/inbox";

export default function WhatsAppBlacklistDialog({ restaurantId, open, onClose, onChange }: {
    restaurantId: string; open: boolean; onClose: () => void; onChange: () => void;
}) {
    const [data, setData] = useState<Blacklist | null>(null);
    const [phone, setPhone] = useState("");
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState("");

    useEffect(() => {
        if (!open) return;
        const controller = new AbortController();
        setData(null);
        setError("");
        setPhone("");
        void crmRequest(endpoint + "?section=blacklist", restaurantId, { signal: controller.signal })
            .then(value => { if (!controller.signal.aborted) setData(value); })
            .catch(caught => { if (!controller.signal.aborted) setError(caught instanceof Error ? caught.message : "Não foi possível carregar as automações pausadas."); });
        return () => controller.abort();
    }, [open, restaurantId]);

    async function update(action: "add_blacklist" | "remove_blacklist", value: string) {
        if (busy) return;
        setBusy(true);
        setError("");
        try {
            setData(await crmRequest(endpoint, restaurantId, { method: "POST", body: JSON.stringify({ action, phone: value }) }));
            if (action === "add_blacklist") setPhone("");
            onChange();
        } catch (caught) {
            setError(caught instanceof Error ? caught.message : "Não foi possível atualizar as automações pausadas.");
        } finally { setBusy(false); }
    }

    return <Modal open={open} onClose={() => { if (!busy) onClose(); }} height={480} fixedHeight className="max-w-lg" bodyClassName="!overflow-hidden" showCloseButton>
        <div className="flex h-full min-h-0 flex-col gap-4 p-5 sm:p-6">
            <div className="shrink-0">
                <h2 className="text-lg panel-type-lg font-semibold panel-text-primary">Automações pausadas</h2>
                <p className="mt-1 text-sm panel-text-secondary">Estes números não recebem respostas do robô, avisos automáticos de pedidos nem campanhas. A pausa não bloqueia contatos no WhatsApp.</p>
            </div>
            <form className="flex shrink-0 items-end gap-2" onSubmit={event => { event.preventDefault(); void update("add_blacklist", phone); }}>
                <div className="min-w-0 flex-1">
                    <Input label="Número de WhatsApp" type="tel" placeholder="(11) 99999-9999" value={phone} onChange={event => setPhone(event.target.value)} disabled={busy || !data} />
                </div>
                <Button type="submit" size="field" disabled={!phone.trim() || busy || !data}>Pausar</Button>
            </form>
            {error && <p role="alert" className="shrink-0 text-sm text-red-700">{error}</p>}
            <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
            <DataTable rows={data?.contacts ?? []} loading={!data && !error} rowKey={contact => contact.phone} emptyMessage="Nenhum número com automações pausadas." columns={[
                { key: "phone", label: "Número", render: contact => formatPhone(contact.phone) },
                { key: "actions", label: "", render: contact => <div className="flex justify-end"><Button variant="secondary" disabled={busy} onClick={() => void update("remove_blacklist", contact.phone)}>Retomar</Button></div> },
            ]} />
            </div>
        </div>
    </Modal>;
}
