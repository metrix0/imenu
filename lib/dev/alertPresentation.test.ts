import { alertStatus, presentAlert, type Alert } from "./alertPresentation";

const recovery: Alert = {
    id: "1003", source: "vps-monitor", title: "iMenu: recovered",
    message: "cron_failed:daily-payout\noperation:payout_failed_today",
    severity: "info", phone_notified: true, alarm_triggered: false,
    delivery_error: null, trigger_type: "notification", operation: null,
    http_status: null, occurrences: 1, last_seen_at: "2026-12-02T14:44:22Z",
    resolved_at: null, created_at: "2026-12-02T14:44:22Z",
};

test("the recorded payout recovery is not presented as a new failure", () => {
    expect(presentAlert(recovery)).toMatchObject({
        headline: "Monitor VPS · Problemas resolvidos",
        explanation: "Execução diária de repasses · alerta encerrado\nRepasses · alerta encerrado",
        technical: true,
    });
    expect(alertStatus(recovery)).toBe("Resolvido");
});

test("real VPS failures retain their original failure presentation", () => {
    const failure: Alert = { ...recovery, title: "TRIGGER ALARM · iMenu: critical alert",
        severity: "critical", trigger_type: "alarm", message: "TRIGGER ALARM\ncron_failed:daily-payout (1)\noperation:payout_failed_today (1)" };
    expect(presentAlert(failure).headline).toBe("2 problemas identificados pelo monitor do VPS");
    expect(alertStatus(failure)).toBe("Em aberto");
    expect(alertStatus({ ...failure, resolved_at: recovery.created_at })).toBe("Resolvido");
});

test("recovery of a single cron and unknown monitor keys remain distinguishable", () => {
    expect(presentAlert({ ...recovery, message: "cron_failed:reconcile-payouts" }).explanation).toBe("Conciliação de repasses · alerta encerrado");
    expect(presentAlert({ ...recovery, message: "host:application-health" }).explanation).toBe("host:application-health · alerta encerrado");
});

test("other alert sources and historical statuses retain existing semantics", () => {
    const other: Alert = { ...recovery, source: "other", message: "Original message" };
    expect(presentAlert(other).headline).toBe(other.title);
    expect(alertStatus(other)).toBe("Em aberto");
    expect(alertStatus({ ...other, trigger_type: null })).toBe("Histórico");
});


test("reconciliation failure is distinct from payout failure", () => {
    const failure: Alert = { ...recovery, title: "TRIGGER ALARM · iMenu: critical alert",
        severity: "critical", trigger_type: "alarm", message: "TRIGGER ALARM\ncron_failed:reconcile-payouts (1)" };
    expect(presentAlert(failure)).toMatchObject({
        headline: "Falha na conciliação de repasses",
        operation: "Conciliação de repasses",
        explanation: "A rotina de conciliação não foi concluída. Isso não significa que os repasses falharam.",
    });
    expect(presentAlert({ ...failure, message: failure.message + "\noperation:payout_failed_today (1)" }).headline)
        .toBe("2 problemas identificados pelo monitor do VPS");
});
