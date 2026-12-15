import { reportOfficialWahaFailure, resolveOfficialWahaFailure, retryOfficialWahaConnection, resetOfficialWahaRestartBudget } from "./wahaAlerts";
import { getWahaSession, restartWahaSession } from "@/lib/services/wahaClient";
jest.mock("@/lib/services/wahaClient", () => ({ getWahaSession: jest.fn(), restartWahaSession: jest.fn() }));
import { recordDevAlert, resolveDevIncident, isProductionAlertRuntime } from "@/lib/dev/health";
import { query } from "@/lib/database/sql";

jest.mock("@/lib/dev/health", () => ({
    recordDevAlert: jest.fn(), resolveDevIncident: jest.fn(), isProductionAlertRuntime: jest.fn(),
}), { virtual: true });
jest.mock("@/lib/database/sql", () => ({
    query: jest.fn(), withAdvisoryLock: jest.fn((_key, callback) => callback()),
}), { virtual: true });

const states = new Map<string, string>();
const fail = (session = "imenu-support") => reportOfficialWahaFailure(session, "outbound", "timeout");
const success = (session = "imenu-support") => resolveOfficialWahaFailure(session, "outbound");

beforeEach(() => {
    jest.clearAllMocks();
    states.clear();
    (isProductionAlertRuntime as jest.Mock).mockReturnValue(true);
    (query as jest.Mock).mockImplementation(async (sql: string, [key]: string[]) => {
        if (sql.startsWith("DELETE")) { states.delete(key); return { rows: [] }; }
        const state = states.has(key) ? "failed" : "degraded";
        states.set(key, state);
        return { rows: [{ state }] };
    });
});

test("only a second consecutive outbound failure triggers an alarm", async () => {
    await fail();
    expect(recordDevAlert).not.toHaveBeenCalled();
    await fail();
    expect(recordDevAlert).toHaveBeenCalledWith(expect.objectContaining({
        trigger: "alarm", incidentKey: "waha:outbound:imenu-support",
    }));
});

test("successful send resets the streak and resolves the incident", async () => {
    await fail();
    await success();
    expect(resolveDevIncident).toHaveBeenCalledWith("waha:outbound:imenu-support");
    await fail();
    expect(recordDevAlert).not.toHaveBeenCalled();
    await fail();
    expect(recordDevAlert).toHaveBeenCalledTimes(1);
});

test("Support and Blast have separate streaks", async () => {
    await fail();
    await fail("imenu-blast");
    expect(recordDevAlert).not.toHaveBeenCalled();
    await fail("imenu-blast");
    expect(recordDevAlert).toHaveBeenCalledWith(expect.objectContaining({ incidentKey: "waha:outbound:imenu-blast" }));
});

test("connection and inbound alerts retain the existing behavior", async () => {
    await reportOfficialWahaFailure("imenu-support", "connection", "offline");
    await reportOfficialWahaFailure("imenu-support", "inbound", "failed");
    expect(recordDevAlert).toHaveBeenCalledTimes(2);
    expect(query).not.toHaveBeenCalled();
});

test("preview does not persist streaks or alarm", async () => {
    (isProductionAlertRuntime as jest.Mock).mockReturnValue(false);
    await fail();
    await fail();
    await success();
    expect(query).not.toHaveBeenCalled();
    expect(recordDevAlert).not.toHaveBeenCalled();
});


test("official recovery claims a shared budget before restarting and stops when claim is denied", async () => {
    (getWahaSession as jest.Mock).mockResolvedValue({name:"imenu-support",status:"STARTING"});
    (query as jest.Mock).mockResolvedValueOnce({rows:[{id:"support"}]})
        .mockResolvedValueOnce({rows:[{id:"support"}]}).mockResolvedValueOnce({rows:[]});
    await retryOfficialWahaConnection("imenu-support", "STARTING");
    await retryOfficialWahaConnection("imenu-support", "STARTING");
    await retryOfficialWahaConnection("imenu-support", "STARTING");
    expect(restartWahaSession).toHaveBeenCalledTimes(2);
    expect(query).toHaveBeenCalledWith(expect.stringContaining("dev_integration_status.detail='1'"),
        ["imenu-support","waha:restart-budget:imenu-support",expect.any(Date),"STARTING"]);
    expect(query).toHaveBeenCalledWith(expect.stringContaining("INTERVAL '3 minutes'"), expect.any(Array));
});

test("official recovery does not restart after a live status change or when not eligible", async () => {
    (getWahaSession as jest.Mock).mockResolvedValueOnce({name:"imenu-support",status:"WORKING"})
        .mockResolvedValueOnce({name:"imenu-blast",status:"STARTING"});
    (query as jest.Mock).mockResolvedValueOnce({rows:[]});
    await retryOfficialWahaConnection("imenu-support", "STARTING");
    await retryOfficialWahaConnection("imenu-blast", "STARTING");
    expect(query).toHaveBeenCalledTimes(1);
    expect(query).toHaveBeenCalledWith(expect.stringContaining("desired_state='connected'"),
        ["imenu-blast","waha:restart-budget:imenu-blast",expect.any(Date),"STARTING"]);
    expect(restartWahaSession).not.toHaveBeenCalled();
});

test("confirmed recovery resets only the matching official budget", async () => {
    const observedAt = new Date();
    await resetOfficialWahaRestartBudget("imenu-blast", observedAt);
    expect(query).toHaveBeenCalledWith(expect.stringContaining("checked_at <= $2"),
        ["waha:restart-budget:imenu-blast",observedAt]);
});
