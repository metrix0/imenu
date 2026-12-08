export type Alert = { id: string; source: string; title: string; message: string; severity: string;
    phone_notified: boolean|null; alarm_triggered: boolean|null; delivery_error:string|null;
    trigger_type:"notification"|"alarm"|"blast"|"none"|null; operation:string|null; http_status:number|null;
    occurrences:number; last_seen_at:string|null; resolved_at:string|null; created_at: string };

const MONITOR_EVENTS: Record<string, { operation: string; describe: (count: number) => string }> = {
    owner_push_missing_event: { operation: "Notificação de pedidos", describe: n => `${n} pedidos não tiveram registro de envio de notificação ao restaurante.` },
    printer_recent_failures: { operation: "Impressão de pedidos", describe: n => `${n} impressões falharam na última hora.` },
    printer_local_failures: { operation: "Impressão de pedidos", describe: n => `${n} impressões falharam por erro local da impressora de um restaurante.` },
    wa_webhooks_stuck: { operation: "Webhooks do WhatsApp", describe: n => `${n} webhooks do WhatsApp ficaram presos em processamento.` },
    wa_webhooks_failed: { operation: "Webhooks do WhatsApp", describe: n => `${n} webhooks do WhatsApp falharam na última hora.` },
    wa_outbound_failed: { operation: "Envio de WhatsApp", describe: n => `${n} mensagens de WhatsApp falharam no envio na última hora.` },
    billing_webhooks_stuck: { operation: "Webhooks de pagamentos", describe: n => `${n} webhooks de pagamentos ficaram sem processamento.` },
    payout_failed_today: { operation: "Repasses", describe: n => `${n} execuções de repasse falharam nas últimas 24 horas.` },
};

function isMonitorRecovery(alert: Alert) {
    return alert.source === "vps-monitor" && alert.title === "iMenu: recovered";
}

export function alertStatus(alert: Alert) {
    return alert.resolved_at || isMonitorRecovery(alert) ? "Resolvido" : alert.trigger_type ? "Em aberto" : "Histórico";
}

export function presentAlert(alert: Alert) {
    const message = alert.message.trim();
    if (isMonitorRecovery(alert)) {
        const keys = message.split(/\r?\n/).map(line => line.trim()).filter(Boolean);
        const operations = keys.map(key => {
            if (key === "cron_failed:daily-payout") return "Execução diária de repasses";
            if (key === "cron_failed:reconcile-payouts") return "Conciliação de repasses";
            const metric = MONITOR_EVENTS[key.replace(/^operation:/, "")];
            return metric?.operation || key;
        });
        return {
            headline: "Monitor VPS · Problemas resolvidos",
            explanation: operations.map(operation => operation + " · alerta encerrado").join("\n") || "O monitor informou a recuperação.",
            operation: alert.operation || (operations.length === 1 ? operations[0] : null),
            technical: true,
        };
    }
    if (alert.source === "vps-monitor") {
        const lines = message.split(/\r?\n/).map(line => line.trim()).filter(line => line && line !== "TRIGGER ALARM");
        const issues = lines.map(line => {
            if (/^cron_failed:reconcile-payouts(?:\s+\(\d+\))?$/.test(line)) {
                return { text: "Falha na conciliação de repasses", operation: "Conciliação de repasses" };
            }
            const match = /^operation:([a-z_]+)(?:\s+\((\d+)\))?$/.exec(line);
            const metric = match ? MONITOR_EVENTS[match[1]] : undefined;
            return { text: metric ? metric.describe(Number(match?.[2] || 1)) : line, operation: metric?.operation };
        });
        if (issues.length && issues.some(issue => issue.operation)) {
            return {
                headline: issues.length === 1 ? issues[0].text : `${issues.length} problemas identificados pelo monitor do VPS`,
                explanation: issues.length === 1
                    ? issues[0].operation === "Conciliação de repasses"
                        ? "A rotina de conciliação não foi concluída. Isso não significa que os repasses falharam."
                        : /^operation:printer_local_failures(?:\s+\(\d+\))?$/.test(lines[0])
                            ? "Falhas de comunicação com o dispositivo de impressão de um único restaurante. Não indicam indisponibilidade geral do iMenu."
                            : "O número de itens afetados é diferente de “Ocorrências”, que conta os registros repetidos deste alerta."
                    : issues.map(issue => issue.text).join("\n"),
                operation: alert.operation || (issues.length === 1 ? issues[0].operation : null),
                technical: true,
            };
        }
    }
    if (alert.source === "gemini" && alert.operation?.includes("fallback OpenAI")) {
        const http = /^Gemini HTTP (\d{3})/i.exec(message);
        return {
            headline: "Importação de cardápio usou OpenAI",
            explanation: http
                ? `O Gemini retornou HTTP ${http[1]}. A importação usou a OpenAI como alternativa.`
                : `A importação usou a OpenAI como alternativa ao Gemini. Motivo: ${message || "não informado"}.`,
            operation: alert.operation,
            technical: true,
        };
    }
    if (alert.title === "Falha na aplicação" && message.startsWith("Rota: ")) {
        return {
            headline: `Falha na aplicação · ${message.slice(6).trim()}`,
            explanation: "Foi registrada uma falha nessa rota. O alerta não informa a causa técnica.",
            operation: alert.operation,
            technical: true,
        };
    }
    return { headline: alert.title, explanation: message || "Sem detalhes adicionais.", operation: alert.operation, technical: false };
}

