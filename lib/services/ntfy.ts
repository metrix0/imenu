import { recordDevAlert, type AlertTrigger, type DevAlertResult } from "@/lib/dev/health";

export async function sendNtfyNotification(input: {
    source: string;
    message: string;
    title?: string;
    severity?: string;
    trigger?: AlertTrigger;
    operation?: string;
    httpStatus?: number | null;
    incidentKey?: string;
    onResult?: (result: DevAlertResult) => void;
}): Promise<void> {
    if (!input.message.trim()) throw new Error("Mensagem de notificação vazia.");
    const { onResult, ...alert } = input;
    const result = await recordDevAlert({
        ...alert,
        title: input.title?.trim() || "iMenu",
        message: input.message.trim(),
        severity: input.severity || (/ALARM TRIGGER|TRIGGER ALARM/.test(input.title || "") ? "critical" : "notification"),
        notification: true,
    });
    if (result?.deliveryError) throw new Error(result.deliveryError);
    if (result) onResult?.(result);
}
