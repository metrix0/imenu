import { POST } from "./route";
import { query } from "@/lib/database/sql";
import { sendNtfyNotification } from "@/lib/services/ntfy";

jest.mock("@/lib/database/sql", () => ({ query: jest.fn() }));
jest.mock("@/lib/services/ntfy", () => ({ sendNtfyNotification: jest.fn() }));

const originalSecret = process.env.CRON_SECRET;

beforeEach(() => {
    jest.clearAllMocks();
    process.env.CRON_SECRET = "test-secret";
    (query as jest.Mock).mockResolvedValue({ rowCount: 1 });
    (sendNtfyNotification as jest.Mock).mockImplementation(async input => {
        input.onResult({ phoneNotified: input.trigger !== "none", deliveryError: null });
    });
});

afterAll(() => {
    if (originalSecret === undefined) delete process.env.CRON_SECRET;
    else process.env.CRON_SECRET = originalSecret;
});

function notify(message: string, source = "vps-monitor") {
    return POST(new Request("https://example.com/api/notify", {
        method: "POST",
        headers: { authorization: "Bearer test-secret" },
        body: JSON.stringify({
            source,
            title: "TRIGGER ALARM · iMenu: critical alert",
            message,
        }),
    }));
}

test("acknowledges the delayed daily payout alarm without sending another phone alert", async () => {
    const response = await notify("TRIGGER ALARM\ncron_failed:daily-payout (1)\noperation:payout_failed_today (1)");

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ success: false, skipped: true });
    expect(sendNtfyNotification).not.toHaveBeenCalled();
});

test("keeps other alarms from the same monitor notification", async () => {
    await notify("TRIGGER ALARM\ncron_failed:daily-payout (1)\ncron_failed:reconcile-payouts (1)");

    expect(sendNtfyNotification).toHaveBeenCalledWith(expect.objectContaining({
        title: "TRIGGER ALARM · iMenu: falha na conciliação de repasses",
        message: "TRIGGER ALARM\ncron_failed:reconcile-payouts (1)",
    }));
});

test("keeps alerts from other sources", async () => {
    const message = "cron_failed:daily-payout (1)";
    await notify(message, "another-source");

    expect(sendNtfyNotification).toHaveBeenCalledWith(expect.objectContaining({ message }));
});

test("keeps the monitor alarm when the payout job did not record an outcome", async () => {
    (query as jest.Mock).mockResolvedValue({ rowCount: 0 });
    const message = "TRIGGER ALARM\ncron_failed:daily-payout (1)";

    await notify(message);

    expect(sendNtfyNotification).toHaveBeenCalledWith(expect.objectContaining({ message }));
});


test("labels a reconciliation-only alarm without suppressing it", async () => {
    const message = "TRIGGER ALARM\ncron_failed:reconcile-payouts (1)";
    await notify(message);
    expect(query).not.toHaveBeenCalled();
    expect(sendNtfyNotification).toHaveBeenCalledWith(expect.objectContaining({
        title: "TRIGGER ALARM · iMenu: falha na conciliação de repasses",
        message,
    }));
});


test("VPS recovery is stored without a phone trigger", async () => {
    const response = await POST(new Request("https://example.com/api/notify", {
        method: "POST",
        headers: { authorization: "Bearer test-secret" },
        body: JSON.stringify({
            source: "vps-monitor", title: "iMenu: recovered", severity: "info",
            message: "operation:printer_recent_failures", trigger: "notification",
        }),
    }));
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ success: false, skipped: true });
    expect(sendNtfyNotification).toHaveBeenCalledWith(expect.objectContaining({
        source: "vps-monitor", title: "iMenu: recovered", trigger: "none",
    }));
});

test("host monitor receives explicit suppression acknowledgement", async () => {
    (sendNtfyNotification as jest.Mock).mockImplementationOnce(async input => {
        input.onResult({ phoneNotified: false, deliveryError: null, maintenanceSuppressed: true });
    });
    const response = await notify("TRIGGER ALARM\nhost:container:imenu-kinghost-waha (1)");
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ success: false, skipped: true, maintenanceSuppressed: true });
});

test("overnight suppression keeps alerts pending on monitors that only read the HTTP status", async () => {
    (sendNtfyNotification as jest.Mock).mockImplementationOnce(async input => {
        input.onResult({ phoneNotified: false, deliveryError: null, maintenanceSuppressed: true, overnightSuppressed: true });
    });
    const response = await notify("host:disk-over-80-percent (1)");
    expect(response.status).toBe(503);
    expect(response.headers.get("Retry-After")).toBe("60");
    expect(await response.json()).toEqual({ success: false, skipped: true, maintenanceSuppressed: true });
});


test("reports success only when ntfy accepts publication", async () => {
    const response = await notify("TRIGGER ALARM\nhost:container:imenu-kinghost-waha (1)");
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ success: true });
});

test("reports a deduplicated alarm as skipped, not published", async () => {
    (sendNtfyNotification as jest.Mock).mockImplementationOnce(async input => {
        input.onResult({ phoneNotified: false, deliveryError: null });
    });
    const response = await notify("TRIGGER ALARM\nhost:container:imenu-kinghost-waha (1)");
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ success: false, skipped: true });
});

test("reports publication failure with HTTP 500", async () => {
    (sendNtfyNotification as jest.Mock).mockRejectedValueOnce(new Error("ntfy HTTP 503"));
    const response = await notify("TRIGGER ALARM\nhost:container:imenu-kinghost-waha (1)");
    expect(response.status).toBe(500);
    expect(await response.json()).toEqual({ error: "ntfy HTTP 503" });
});
