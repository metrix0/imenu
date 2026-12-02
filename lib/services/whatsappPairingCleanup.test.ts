jest.mock("@/lib/database/sql", () => ({ query: jest.fn(), withTransaction: jest.fn() }));
jest.mock("@/lib/services/wahaClient", () => ({ getWahaSession: jest.fn(), restartWahaSession: jest.fn(), stopWahaSession: jest.fn() }));
import { query, withTransaction } from "@/lib/database/sql";
import { getWahaSession, restartWahaSession } from "@/lib/services/wahaClient";
import { recoverFailedWhatsAppSessions, isWahaRecoveryDue, shouldAutomaticallyRestartWahaSession, shouldCleanupStaleWhatsAppConnection } from "./whatsappPairingCleanup";

describe("WAHA automatic restart backoff", () => {
    const now = Date.parse("2026-10-23T20:00:00Z");

    test("requires a failure timestamp before the first restart", () => {
        expect(shouldAutomaticallyRestartWahaSession(null, 0, now)).toBe(false);
    });
    test.each([[0, 30], [1, 120], [2, 600], [3, 600], [100, 600]])(
        "waits for cooldown after %i prior restarts", (attempts, seconds) => {
            expect(shouldAutomaticallyRestartWahaSession(new Date(now - seconds * 1000 + 1), attempts, now)).toBe(false);
            expect(shouldAutomaticallyRestartWahaSession(new Date(now - seconds * 1000), attempts, now)).toBe(true);
        }
    );
    test("rejects an invalid timestamp", () => {
        expect(shouldAutomaticallyRestartWahaSession("invalid", 3, now)).toBe(false);
    });
});

describe("WAHA stale session cleanup eligibility", () => {
    const now = Date.parse("2026-10-29T12:00:00Z");
    const stale = new Date(now - 6 * 86400_000).toISOString();
    const recent = new Date(now - 60_000).toISOString();
    const base = {
        restaurant_id: "test", session_name: "test",
        desired_state: "connected", status: "FAILED",
        pairing_started_at: null, last_disconnected_at: stale,
        updated_at: stale,
    };
    test("uses last disconnect time for previously working failed sessions", () => {
        expect(shouldCleanupStaleWhatsAppConnection(base, now)).toBe(true);
    });
    test("never cleans a working session", () => {
        expect(shouldCleanupStaleWhatsAppConnection({ ...base, status: "WORKING" }, now)).toBe(false);
    });
    test("preserves recent failures and active pairing", () => {
        expect(shouldCleanupStaleWhatsAppConnection({ ...base, last_disconnected_at: recent }, now)).toBe(false);
        expect(shouldCleanupStaleWhatsAppConnection({ ...base, pairing_started_at: recent }, now)).toBe(false);
    });
    test("reconciles disconnected sessions only after settling", () => {
        expect(shouldCleanupStaleWhatsAppConnection({ ...base, desired_state: "disconnected", status: "STOPPED", updated_at: stale }, now)).toBe(true);
        expect(shouldCleanupStaleWhatsAppConnection({ ...base, desired_state: "disconnected", status: "STOPPED", updated_at: recent }, now)).toBe(false);
    });
});

describe("scheduled WAHA recovery", () => {
    const now = Date.parse("2026-12-01T20:00:00Z");
    const base = { restaurant_id: "restaurant", session_name: "imenu-restaurant", desired_state: "connected",
        status: "FAILED", pairing_started_at: null, last_disconnected_at: new Date(now-600_000),
        last_restart_at: null as Date | null, automatic_restart_attempts: 0, updated_at: new Date(now-600_000) };
    beforeEach(() => { jest.resetAllMocks(); jest.useFakeTimers().setSystemTime(now); });
    afterEach(() => { jest.useRealTimers(); });
    function setup(row = base, locked = true) {
        (query as jest.Mock).mockResolvedValue({ rows: [{ restaurant_id: row.restaurant_id }] });
        const client = { query: jest.fn(async (sql: string) => ({ rows:
            sql.includes("pg_try_advisory") ? [{locked}] :
            sql.includes("SELECT restaurant_id,session_name") ? [row] : [] })) };
        (withTransaction as jest.Mock).mockImplementation(fn => fn(client));
        return client;
    }
    test("progressive delays use failure time first and restart time thereafter", () => {
        expect(isWahaRecoveryDue({...base,last_disconnected_at:new Date(now-29_999)},now)).toBe(false);
        expect(isWahaRecoveryDue({...base,last_disconnected_at:new Date(now-30_000)},now)).toBe(true);
        expect(isWahaRecoveryDue({...base,automatic_restart_attempts:1,last_restart_at:new Date(now-119_999)},now)).toBe(false);
        expect(isWahaRecoveryDue({...base,automatic_restart_attempts:1,last_restart_at:new Date(now-120_000)},now)).toBe(true);
        expect(isWahaRecoveryDue({...base,automatic_restart_attempts:2,last_restart_at:new Date(now-599_999)},now)).toBe(false);
        expect(isWahaRecoveryDue({...base,automatic_restart_attempts:3,last_restart_at:new Date(now-600_000)},now)).toBe(true);
    });
    test("restarts a due live FAILED session once without another webhook", async () => {
        const client = setup();
        (getWahaSession as jest.Mock).mockResolvedValue({status:"FAILED"});
        (restartWahaSession as jest.Mock).mockResolvedValue({status:"STARTING"});
        expect(await recoverFailedWhatsAppSessions()).toMatchObject({restarted:1,errors:0});
        expect(restartWahaSession).toHaveBeenCalledTimes(1);
        expect(restartWahaSession).toHaveBeenCalledWith(base.session_name);
        expect(client.query).toHaveBeenCalledWith(expect.stringContaining("automatic_restart_attempts+1"),[base.restaurant_id]);
    });
    test("reconciles a live working session without restarting", async () => {
        const client=setup();
        (getWahaSession as jest.Mock).mockResolvedValue({status:"WORKING"});
        expect(await recoverFailedWhatsAppSessions()).toMatchObject({reconciled:1});
        expect(restartWahaSession).not.toHaveBeenCalled();
        expect(client.query).toHaveBeenCalledWith(expect.stringContaining("automatic_restart_attempts=0"),[base.restaurant_id]);
    });
    test.each(["SCAN_QR_CODE","STARTING","PASSKEY_REQUIRED","PASSKEY_CONFIRMATION_REQUIRED",null])("never restarts live state %s", async status => {
        setup();
        (getWahaSession as jest.Mock).mockResolvedValue(status ? {status} : null);
        expect(await recoverFailedWhatsAppSessions()).toMatchObject({skipped:1});
        expect(restartWahaSession).not.toHaveBeenCalled();
    });
    test("does not restart disconnected, expired or locked rows", async () => {
        setup({...base,desired_state:"disconnected"});
        expect(await recoverFailedWhatsAppSessions()).toMatchObject({skipped:1});
        setup({...base,last_disconnected_at:new Date(now-6*86400_000)});
        expect(await recoverFailedWhatsAppSessions()).toMatchObject({skipped:1});
        setup(base,false);
        expect(await recoverFailedWhatsAppSessions()).toMatchObject({skipped:1});
        expect(getWahaSession).not.toHaveBeenCalled();
        expect(restartWahaSession).not.toHaveBeenCalled();
    });
    test("keeps backoff when restart fails", async () => {
        const client=setup();
        (getWahaSession as jest.Mock).mockResolvedValue({status:"FAILED"});
        (restartWahaSession as jest.Mock).mockRejectedValue(new Error("timeout"));
        expect(await recoverFailedWhatsAppSessions()).toMatchObject({errors:1});
        expect(client.query).toHaveBeenCalledWith(expect.stringContaining("automatic_restart_attempts+1"),[base.restaurant_id]);
        expect(client.query).toHaveBeenCalledWith(expect.stringContaining("A reconexão automática falhou"),[base.restaurant_id,"FAILED"]);
    });
});
