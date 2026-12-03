import { reportOfficialWahaFailure, resolveOfficialWahaFailure } from "./wahaAlerts";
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
