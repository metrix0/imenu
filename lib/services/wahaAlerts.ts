export const SUPPORT_WAHA_SESSION_NAME = "imenu-support";
export const BLAST_WAHA_SESSION_NAME = "imenu-blast";

export const OFFICIAL_WAHA_SESSIONS = [SUPPORT_WAHA_SESSION_NAME, BLAST_WAHA_SESSION_NAME] as const;
type Failure = "connection" | "inbound" | "outbound";

function incidentKey(session: string, failure: Failure): string {
    return failure === "connection" ? `waha:session:${session}` : `waha:${failure}:${session}`;
}

// Keep the outbound streak separate from the scheduled connection/API probes.
async function updateOutboundStreak(session: string, operation: string, failed: boolean, onAlarm: () => Promise<unknown>) {
    const { isProductionAlertRuntime, resolveDevIncident } = await import("@/lib/dev/health");
    if (!isProductionAlertRuntime()) return;
    const { query, withAdvisoryLock } = await import("@/lib/database/sql");
    const key = incidentKey(session, "outbound");
    const source = `waha:health:outbound:${session}`;
    try {
        await withAdvisoryLock(key, async () => {
            if (!failed) {
                await query("DELETE FROM public.dev_integration_status WHERE source=$1", [source]);
                await resolveDevIncident(key);
                return;
            }
            const { rows } = await query<{ state: string }>(
                `INSERT INTO public.dev_integration_status (source, ok, checked_at, check_kind, state, operation)
                 VALUES ($1, false, NOW(), 'traffic', 'degraded', $2)
                 ON CONFLICT (source) DO UPDATE SET
                     ok = false, checked_at = NOW(),
                     state = CASE WHEN dev_integration_status.state IN ('degraded', 'failed')
                         THEN 'failed' ELSE 'degraded' END
                 RETURNING state`,
                [source, operation]
            );
            if (rows[0]?.state === "failed") await onAlarm();
        });
    } catch (error) {
        // Monitoring must not change a send's result or alarm on an unknown streak.
        console.error("[WAHA_OUTBOUND_HEALTH]", error instanceof Error ? error.name : "unknown");
    }
}

export async function reportOfficialWahaFailure(session: string, failure: Failure, message: string) {
    const label = session === SUPPORT_WAHA_SESSION_NAME ? "Suporte" : session === BLAST_WAHA_SESSION_NAME ? "Blast" : null;
    if (!label) return;
    const { recordDevAlert } = await import("@/lib/dev/health");
    const operation = { connection: "Conexão", inbound: "Recebimento", outbound: "Envio" }[failure];
    const alarm = () => recordDevAlert({
        source: "waha",
        severity: "critical",
        trigger: "alarm",
        title: `ALARM TRIGGER · WhatsApp ${label}: falha de ${operation.toLowerCase()}`,
        message,
        operation: `${operation} WhatsApp ${label}`,
        incidentKey: incidentKey(session, failure),
    });
    if (failure === "outbound") return updateOutboundStreak(session, `${operation} WhatsApp ${label}`, true, alarm);
    return alarm();
}

export async function resolveOfficialWahaFailure(session: string, failure: Failure) {
    if (session !== SUPPORT_WAHA_SESSION_NAME && session !== BLAST_WAHA_SESSION_NAME) return;
    if (failure === "outbound") return updateOutboundStreak(session, "", false, async () => {});
    const { resolveDevIncident } = await import("@/lib/dev/health");
    return resolveDevIncident(incidentKey(session, failure));
}

export async function reportWahaClientOutdated() {
    const { recordDevAlert } = await import("@/lib/dev/health");
    return recordDevAlert({
        source: "waha",
        severity: "critical",
        trigger: "alarm",
        title: "ALARM TRIGGER · Cliente WAHA desatualizado",
        message: "O WhatsApp rejeitou a versão do cliente do WAHA (405 Client outdated). Confira a versão e a reconexão das sessões.",
        operation: "Compatibilidade WAHA",
        incidentKey: `waha:client-outdated:${new Date().toISOString().slice(0, 10)}`,
        httpStatus: 405,
    });
}


// A single persistent budget per official session, shared by the status webhook
// and the health cron. Claim before the provider call, even if that call fails.
const restartBudgetSource = (session: string) => "waha:restart-budget:" + session;

export async function resetOfficialWahaRestartBudget(session: string, observedAt: Date) {
    if (!OFFICIAL_WAHA_SESSIONS.some(name => name === session)) return;
    const { query } = await import("@/lib/database/sql");
    await query("DELETE FROM public.dev_integration_status WHERE source=$1 AND checked_at <= $2", [restartBudgetSource(session), observedAt]);
}

export async function retryOfficialWahaConnection(session: string, expected: "STARTING" | "FAILED" | "STOPPED") {
    if (!OFFICIAL_WAHA_SESSIONS.some(name => name === session)) return;
    const { query } = await import("@/lib/database/sql");
    const { getWahaSession, restartWahaSession } = await import("@/lib/services/wahaClient");
    try {
        const observedAt = new Date();
        const live = await getWahaSession(session, 5000);
        if (live?.name !== session || live.status !== expected) return;
        // Row lock + atomic upsert protect against overlapping cron/webhook calls.
        // A WORKING event after the previous claim begins a new outage budget.
        const { rows } = await query<{ id: string }>(
            `WITH eligible AS (
                SELECT id,last_connected_at FROM public.support_whatsapp_connection
                WHERE session_name=$1 AND desired_state='connected'
                  AND (last_connected_at IS NULL OR last_connected_at <= $3)
                  AND (last_restart_at IS NULL OR last_restart_at <= NOW() -
                       CASE WHEN $4='STARTING' THEN INTERVAL '3 minutes' ELSE INTERVAL '1 minute' END)
                FOR UPDATE
            ), claimed AS (
                INSERT INTO public.dev_integration_status (source,ok,checked_at,check_kind,state,operation,detail)
                SELECT $2,false,NOW(),'probe','degraded','Reconexão WAHA','1' FROM eligible
                ON CONFLICT (source) DO UPDATE SET
                    checked_at=NOW(),
                    detail=CASE WHEN EXISTS (SELECT 1 FROM eligible WHERE last_connected_at > dev_integration_status.checked_at)
                                THEN '1' ELSE '2' END
                WHERE EXISTS (SELECT 1 FROM eligible WHERE last_connected_at > dev_integration_status.checked_at)
                   OR (dev_integration_status.detail='1' AND dev_integration_status.checked_at <= NOW()-INTERVAL '3 minutes')
                RETURNING source
            )
            UPDATE public.support_whatsapp_connection c
            SET status='STARTING',last_restart_at=NOW(),updated_at=NOW()
            FROM eligible,claimed WHERE c.id=eligible.id RETURNING c.id`,
            [session, restartBudgetSource(session), observedAt, expected]
        );
        if (rows.length) await restartWahaSession(session);
    } catch (error) {
        console.warn("[WAHA_OFFICIAL_RECOVERY] Automatic restart failed:", error instanceof Error ? error.name : "unknown");
    }
}
