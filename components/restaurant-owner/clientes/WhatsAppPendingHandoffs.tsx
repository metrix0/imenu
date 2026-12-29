"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import Button from "@/components/ui/Button";
import DataTable from "@/components/ui/DataTable";
import InitialsAvatar from "@/components/ui/InitialsAvatar";
import Pagination from "@/components/ui/Pagination";
import { WhatsAppButtonIcon } from "@/components/ui/PanelIcon";
import { formatPhone } from "@/components/restaurant-owner/WhatsAppConnectionPanel";
import { crmRequest } from "@/lib/api/crm";
import { useInboxRefresh } from "./WhatsAppInbox";

type PendingHandoff = {
    chat_id: string;
    customer_name: string | null;
    handoff_phone: string | null;
    handoff_requested_at: string;
};

const PAGE_SIZE = 10;
const dateFormat = new Intl.DateTimeFormat("pt-BR", {
    timeZone: "America/Sao_Paulo", dateStyle: "short", timeStyle: "short",
});

function getHandoffPhone(handoff: PendingHandoff): string {
    const digits = (handoff.handoff_phone || "").replace(/\D/g, "");
    const phone = digits.startsWith("55")
        ? digits
        : digits.length === 10 || digits.length === 11 ? "55" + digits : "";
    return /^55\d{10,11}$/.test(phone) ? phone : "";
}

export default function WhatsAppPendingHandoffs({ restaurantId }: { restaurantId: string }) {
    const router = useRouter();
    const { revision, refresh } = useInboxRefresh(restaurantId);
    const section = useRef<HTMLElement>(null);
    const [handoffs, setHandoffs] = useState<PendingHandoff[] | null>(null);
    const [connected, setConnected] = useState<boolean | null>(null);
    const [error, setError] = useState(false);
    const [page, setPage] = useState(0);

    useEffect(() => {
        const controller = new AbortController();
        crmRequest("/api/whatsapp/settings?handoffsOnly=1&pendingOnly=1", restaurantId, { signal: controller.signal })
            .then((data: { conversations: PendingHandoff[] }) => {
                if (controller.signal.aborted) return;
                setHandoffs(data.conversations);
                setError(false);
                setPage(current => Math.min(current, Math.max(0, Math.ceil(data.conversations.length / PAGE_SIZE) - 1)));
            })
            .catch(() => { if (!controller.signal.aborted) setError(true); });
        void crmRequest("/api/whatsapp/connection?statusOnly=1", restaurantId, { signal: controller.signal })
            .then((data: { connected: boolean }) => {
                if (!controller.signal.aborted) setConnected(data.connected);
            })
            .catch(() => {});
        return () => controller.abort();
    }, [restaurantId, revision]);

    const count = handoffs?.length;
    return (
        <section ref={section} aria-labelledby="pending-handoffs" className="mx-auto max-w-6xl space-y-4 px-4 py-6 sm:px-6">
            <div>
                <h2 id="pending-handoffs" className="text-lg panel-type-lg max-[360px]:!text-lg font-semibold panel-weight-medium text-gray-900 panel-text-primary">
                    Atendimentos pendentes{count !== undefined ? ` (${count})` : ""}
                </h2>
                <p className="mt-1 text-sm panel-type-sm text-gray-600 panel-text-secondary">Responda aos clientes que aguardam atendimento humano pelo WhatsApp.</p>
            </div>
            {error && <div className="flex flex-wrap items-center justify-between gap-2">
                <p role="alert" className="text-sm text-red-700">Não foi possível atualizar os atendimentos.</p>
                <Button variant="secondary" onClick={refresh}>Tentar novamente</Button>
            </div>}
            <DataTable
                rows={(handoffs ?? []).slice(page * PAGE_SIZE, (page + 1) * PAGE_SIZE)}
                loading={!handoffs && !error}
                emptyMessage={handoffs && connected !== false ? "Nenhum cliente aguardando atendimento no momento." : null}
                bodyNotice={connected === false ? (
                    <div className="flex flex-wrap items-center justify-center gap-x-4 gap-y-2 text-center">
                        <span className="panel-text-secondary">Seu WhatsApp não está conectado.</span>
                        <Button type="button" variant="primary" leftIcon={<WhatsAppButtonIcon />}
                            onClick={() => router.push("/painel/robo-whatsapp")}>
                            Conectar WhatsApp
                        </Button>
                    </div>
                ) : null}
                rowKey={handoff => handoff.chat_id}
                columns={[
                    {
                        key: "customer", label: "Cliente", render: handoff => {
                            const phone = getHandoffPhone(handoff);
                            const name = handoff.customer_name || "Cliente";
                            return <div className="flex min-w-0 items-center gap-2 sm:gap-3">
                                <InitialsAvatar name={name} colorKey={phone || handoff.chat_id} />
                                <div className="min-w-0 flex-1">
                                    <p className="break-words font-medium text-gray-900 panel-text-primary">{name}</p>
                                    <p className="mt-1 text-xs panel-type-xs text-gray-500 panel-text-secondary">{phone ? formatPhone(phone) : "Telefone indisponível"}</p>
                                    <p className="mt-1 text-xs panel-type-xs text-gray-500 panel-text-secondary sm:hidden">{dateFormat.format(new Date(handoff.handoff_requested_at))}</p>
                                </div>
                            </div>;
                        },
                    },
                    {
                        key: "requested", label: "Encaminhado", className: "hidden whitespace-nowrap sm:table-cell",
                        render: handoff => dateFormat.format(new Date(handoff.handoff_requested_at)),
                    },
                    {
                        key: "action", label: "Ação", className: "w-20 whitespace-nowrap text-right sm:w-44",
                        render: handoff => {
                            const phone = getHandoffPhone(handoff);
                            return <Button variant="secondary" disabled={!phone} aria-label="Abrir WhatsApp" title="Abrir WhatsApp"
                                onClick={() => { if (phone) window.open(`https://wa.me/${phone}`, "_blank", "noopener,noreferrer"); }}
                                leftIcon={<WhatsAppButtonIcon />}>
                                <span className="hidden sm:inline">Abrir WhatsApp</span>
                            </Button>;
                        },
                    },
                ]}
            />
            {count !== undefined && count > PAGE_SIZE &&
                <Pagination page={page} pageCount={Math.ceil(count / PAGE_SIZE)} onChange={next => {
                    setPage(next);
                    section.current?.scrollIntoView({ block: "start" });
                }} />}
        </section>
    );
}
