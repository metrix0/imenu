"use client";

import { useEffect, useState } from "react";
import DataTable from "@/components/ui/DataTable";
import ListLoader from "@/components/ui/ListLoader";
import { devJson } from "@/lib/dev/client";
import { conversion, formatCount, formatRatio } from "@/lib/dev/dashboardFormat";
import type { PlusSetupReport } from "@/lib/dev/plusSetup";
import type { DateRange } from "@/lib/utils/dateRange";
import styles from "./dashboard.module.css";

function rate(total: number, base: number) {
    const value = conversion(total, base);
    return value === null ? "—" : formatRatio(value);
}

export default function PlusSetupSection({ range }: { range: DateRange }) {
    const query = new URLSearchParams({ ...range, section: "plus-setup" }).toString();
    const [data, setData] = useState<PlusSetupReport | null>(null);
    const [failed, setFailed] = useState(false);

    useEffect(() => {
        const controller = new AbortController();
        setData(null);
        setFailed(false);
        void devJson<PlusSetupReport>("/api/dev/quality-assurance?" + query, { signal: controller.signal })
            .then(result => { if (!controller.signal.aborted) setData(result); })
            .catch(() => { if (!controller.signal.aborted) setFailed(true); });
        return () => controller.abort();
    }, [query]);

    return <section id="plus-setup" className={styles.tableSection}>
        <h2>Configuração do iMenu Plus</h2>
        {failed ? <p role="alert" className="text-sm text-red-700">Não foi possível carregar os dados de configuração do Plus.</p>
            : !data ? <ListLoader lines={3} />
            : !data.opened ? <p className="text-sm text-gray-500">Nenhuma abertura registrada no período.</p>
            : <>
                <p className="mb-3 text-xs text-gray-500">Configurações abertas no período. Cada responsável conta uma vez por ação.</p>
                <dl className={`${styles.metricStrip} max-sm:!grid max-sm:grid-cols-2 max-sm:!gap-3 max-sm:[&>div]:!min-w-0 max-sm:[&>div]:!px-3`}>
                    <div><dt>Abriram</dt><dd>{formatCount(data.opened)}</dd><p>Responsáveis únicos</p></div>
                    <div><dt>Configurar agora</dt><dd>{formatCount(data.started)}</dd><p>{rate(data.started, data.opened)} de quem abriu</p></div>
                    <div><dt>Configurar depois</dt><dd>{formatCount(data.deferred)}</dd><p>{rate(data.deferred, data.opened)} de quem abriu</p></div>
                    <div><dt>Concluíram</dt><dd>{formatCount(data.completed)}</dd><p>{rate(data.completed, data.opened)} de quem abriu</p></div>
                </dl>
                <div className={`mt-4 ${styles.fitTable}`}>
                    <DataTable rows={data.steps} rowKey={row => row.id} columns={[
                        { key: "step", label: "Etapa", render: row => row.id === "phone" ? <>
                            {row.label}
                            <p className="mt-1 text-xs text-gray-500">{formatCount(data.changed)} trocaram · {formatCount(data.kept)} mantiveram</p>
                        </> : row.label },
                        { key: "reached", label: "Chegaram", render: row => formatCount(row.reached) },
                        { key: "closed", label: "Fecharam", render: row => formatCount(row.closed) },
                    ]} />
                </div>
                <p className="mt-2 text-xs text-gray-500">A etapa de WhatsApp só aparece quando os números são iguais. Fechamentos não incluem “Configurar depois”. A conclusão é o clique em “Aproveitar vantagens”.</p>
            </>}
    </section>;
}
