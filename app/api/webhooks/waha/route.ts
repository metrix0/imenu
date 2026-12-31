import { reportOfficialWahaFailure, reportWahaClientOutdated, resolveOfficialWahaFailure } from "@/lib/services/wahaAlerts";
import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import { after, NextRequest, NextResponse } from "next/server";
import type { PoolClient } from "pg";

import { createSupabaseServerClient } from "@/lib/database/supabaseServerClient";
import { query } from "@/lib/database/sql";
import { populateWhatsAppStorePhone } from "@/lib/services/whatsappStorePhone";
import {
    extractWahaPhone,
    getWahaQrCode,
    getWahaWebhookHmacKey,
    BLAST_WAHA_SESSION_NAME,
    SUPPORT_WAHA_SESSION_NAME,
    WAHA_WEBHOOK_RETRIES,
} from "@/lib/services/wahaClient";
import {
    isRecentWahaMessage,
    isAutomaticOwnerMessage,
    markOwnerTookOverConversation,
    processIncomingWhatsAppMessage,
    processWhatsAppMenuVoteFailed,
} from "@/lib/services/whatsappAutomation";
import {
    getSupportConnectionForSession,
    handleSupportSessionStatus,
    isSecondaryBlastRecipient,
    markSupportHumanTakeover,
    processSupportIncomingWhatsAppMessage,
} from "@/lib/services/supportWhatsApp";

import { pairingStartedAtForStatus, withWhatsAppPairingLock } from "@/lib/services/whatsappPairingCleanup";

import { enrichWhatsAppInboxMessage, recordWhatsAppInboxMessage } from "@/lib/services/whatsappInbox";
import { applyWhatsAppPhoneNotifications } from "@/lib/services/whatsappPhoneNotifications";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
// Includes the post-response status retries.
export const maxDuration = 300;

type WahaEvent = {
    id?: string;
    event?: string;
    session?: string;
    timestamp?: number | string;
    metadata?: Record<string, unknown> | null;
    me?: {
        id?: string | null;
        pushName?: string | null;
    } | null;
    payload?: Record<string, any> | null;
};

type ConnectionRow = {
    restaurant_id: string;
    session_name: string;
    desired_state: "connected" | "disconnected";
    status: string;
    status_data: unknown;
    phone: string | null;
    push_name: string | null;
    qr_code_data: string | null;
    qr_updated_at: string | null;
    last_error: string | null;
    pairing_started_at: string | null;
    last_restart_at: string | null;
    automatic_restart_attempts: number;
    last_connected_at: string | null;
    last_disconnected_at: string | null;
    last_event_at: string | null;
};

function parseConnectionRow(value: unknown): ConnectionRow {
    if (!value || typeof value !== "object") {
        throw new Error("Invalid WhatsApp connection response");
    }

    return value as ConnectionRow;
}

function verifyWebhook(rawBody: string, request: NextRequest): boolean {
    const received = request.headers.get("x-webhook-hmac")?.trim();
    const algorithm = request.headers
        .get("x-webhook-hmac-algorithm")
        ?.trim()
        .toLowerCase();

    if (!received || algorithm !== "sha512") return false;

    const expected = createHmac("sha512", getWahaWebhookHmacKey())
        .update(rawBody)
        .digest("hex");
    const receivedBuffer = Buffer.from(received, "utf8");
    const expectedBuffer = Buffer.from(expected, "utf8");

    return (
        receivedBuffer.length === expectedBuffer.length &&
        timingSafeEqual(receivedBuffer, expectedBuffer)
    );
}

function normalizeDirectChatId(candidate: unknown): string | null {
    const value = String(candidate || "");

    if (
        !value ||
        value === "status@broadcast" ||
        value.endsWith("@g.us") ||
        value.endsWith("@newsletter") ||
        value.endsWith("@broadcast")
    ) {
        return null;
    }

    return value.replace("@s.whatsapp.net", "@c.us");
}

function getCustomerChatId(payload: Record<string, any>): string | null {
    const candidate = payload.fromMe
        ? payload.to || payload.chatId || payload._data?.Info?.Chat || payload._data?.key?.remoteJid || payload.from
        : payload.from ||
          payload.chatId ||
          payload._data?.Info?.Chat ||
          payload._data?.key?.remoteJid;

    return normalizeDirectChatId(candidate);
}

function firstNonEmptyString(values: unknown[]): string {
    for (const value of values) {
        if (typeof value === "string" && value.trim()) return value.trim();
    }
    return "";
}

function extractIncomingBody(payload: Record<string, any>): string {
    return firstNonEmptyString([
        payload.selectedRowId,
        payload.selectedRowID,
        payload.listResponse?.singleSelectReply?.selectedRowId,
        payload.listResponse?.singleSelectReply?.selectedRowID,
        payload.listResponseMessage?.singleSelectReply?.selectedRowId,
        payload.listResponseMessage?.singleSelectReply?.selectedRowID,
        payload._data?.selectedRowId,
        payload._data?.selectedRowID,
        payload._data?.listResponse?.singleSelectReply?.selectedRowId,
        payload._data?.listResponse?.singleSelectReply?.selectedRowID,
        payload._data?.listResponseMessage?.singleSelectReply?.selectedRowId,
        payload._data?.listResponseMessage?.singleSelectReply?.selectedRowID,
        payload._data?.message?.listResponseMessage?.singleSelectReply
            ?.selectedRowId,
        payload._data?.message?.listResponseMessage?.singleSelectReply
            ?.selectedRowID,
        payload._data?.Message?.ListResponseMessage?.SingleSelectReply
            ?.SelectedRowID,
        payload._data?.Message?.ListResponseMessage?.SingleSelectReply
            ?.SelectedRowId,
        payload.body,
    ]);
}

function extractSelectedRowId(payload: Record<string, any>): string {
    return firstNonEmptyString([
        payload.selectedRowId,
        payload.selectedRowID,
        payload.listResponse?.singleSelectReply?.selectedRowId,
        payload.listResponse?.singleSelectReply?.selectedRowID,
        payload._data?.selectedRowId,
        payload._data?.selectedRowID,
        payload._data?.Info?.SelectedRowID,
    ]);
}

function extractCustomerName(payload: Record<string, any>): string | null {
    const name = firstNonEmptyString([
        payload.notifyName,
        payload.pushName,
        payload.senderName,
        payload._data?.notifyName,
        payload._data?.pushName,
        payload._data?.Info?.PushName,
        payload._data?.info?.pushName,
    ]);

    return name || null;
}

function getStableMessageId(event: WahaEvent, rawBody: string): string {
    const payload = event.payload || {};
    const candidate = firstNonEmptyString([
        payload.id,
        payload._data?.id,
        payload._data?.key?.id,
        payload._data?.Info?.ID,
        payload._data?.info?.id,
        event.id,
    ]);

    return candidate || createHash("sha256").update(rawBody).digest("hex");
}

function isGeneratedOrderMessage(body: string): boolean {
    const lines = body
        .split(/\r?\n/)
        .map((line) => line.trim())
        .filter(Boolean);

    return (
        /^🧾\s*\*?PEDIDO\s+#.+\*?$/i.test(lines[0] || "") &&
        lines.some((line) => /^🕐\s*Hora:/i.test(line)) &&
        lines.some((line) => /^📦\s*Tipo:/i.test(line))
    );
}

const MAX_EVENT_ATTEMPTS = 1 + WAHA_WEBHOOK_RETRIES;
const STATUS_RETRY_DELAYS_MS = [5_000, 10_000, 20_000, 40_000, 80_000];
// Older official sessions may still deliver only three times.
const SUPPORT_LID_WEBHOOK_ATTEMPTS = 3;
class UnresolvedSupportLidError extends Error {}
// Never reclaim a request still running in this process, even after the lease.
const EVENT_LEASE_SECONDS = 90;
const activeEvents = new Set<string>();

type EventClaim = { attempt: number | null; busy: boolean };
type OutboundGuard = { prefix: string; restaurantId?: string; chatId?: string };

async function claimEvent(eventId: string, guard?: OutboundGuard): Promise<EventClaim> {
    const result = await query<{ attempt_count: number }>(
        `
            INSERT INTO whatsapp_webhook_events (
                event_id,
                status,
                attempt_count,
                updated_at
            )
            VALUES ($1, 'processing', 1, NOW())
            ON CONFLICT (event_id)
            DO UPDATE SET
                status = 'processing',
                attempt_count = whatsapp_webhook_events.attempt_count + 1,
                last_error = NULL,
                updated_at = NOW()
            WHERE whatsapp_webhook_events.attempt_count < $2
              AND (
                  whatsapp_webhook_events.status = 'failed'
                  OR (whatsapp_webhook_events.status = 'processing'
                      AND whatsapp_webhook_events.updated_at < NOW() - make_interval(secs => $3::int))
              )
              -- Once an outbound send was claimed, its outcome may be ambiguous.
              -- Do not replay the inbound message and risk a second response.
              AND (
                  $4::text IS NULL OR CASE WHEN $5::uuid IS NOT NULL THEN
                      NOT EXISTS (
                          SELECT 1 FROM whatsapp_outbound_messages o
                          WHERE o.restaurant_id = $5::uuid AND o.chat_id = $6::text
                            AND o.created_at >= whatsapp_webhook_events.received_at
                            AND starts_with(o.dedupe_key, $4::text)
                      )
                  ELSE
                      NOT EXISTS (
                          SELECT 1 FROM support_messages i
                          JOIN support_messages o ON o.conversation_id = i.conversation_id
                          WHERE i.provider_message_id = $7::text
                            AND o.direction = 'outbound'
                            AND o.created_at >= whatsapp_webhook_events.received_at
                            AND starts_with(o.dedupe_key, $4::text)
                      )
                  END
              )
            RETURNING attempt_count
        `,
        [eventId, MAX_EVENT_ATTEMPTS, EVENT_LEASE_SECONDS,
            guard?.prefix ?? null, guard?.restaurantId ?? null, guard?.chatId ?? null,
            guard && !guard.restaurantId ? guard.prefix.slice(0, -1) : null]
    );

    if (Math.random() < 0.02) {
        void query(
            `DELETE FROM whatsapp_webhook_events
             WHERE received_at < NOW() - INTERVAL '7 days'`
        ).catch((error) =>
            console.warn("[WAHA_WEBHOOK] Failed to clean old event claims:", error)
        );
    }

    if (result.rowCount > 0) {
        return { attempt: result.rows[0].attempt_count, busy: false };
    }

    const existing = await query<{ status: string; attempt_count: number; active: boolean }>(
        `SELECT status, attempt_count,
                updated_at >= NOW() - make_interval(secs => $2::int) AS active
         FROM whatsapp_webhook_events WHERE event_id = $1`,
        [eventId, EVENT_LEASE_SECONDS]
    );
    const row = existing.rows[0];
    if (row?.status === "processing" && row.active) {
        return { attempt: null, busy: true };
    }
    if (row?.status === "processing") {
        // A stale claim that could not be reclaimed (attempt limit or outbound
        // guard) is terminal. Keep it visible to the existing failure monitor.
        await query(
            `UPDATE whatsapp_webhook_events
             SET status = 'failed', last_error = 'Retry limit or unsafe replay', updated_at = NOW()
             WHERE event_id = $1 AND attempt_count = $2 AND status = 'processing'
               AND updated_at < NOW() - make_interval(secs => $3::int)`,
            [eventId, row.attempt_count, EVENT_LEASE_SECONDS]
        );
    }
    return { attempt: null, busy: false };
}

async function finishEvent(
    eventId: string,
    attempt: number,
    status: "processed" | "failed",
    error?: unknown
): Promise<void> {
    await query(
        `
            UPDATE whatsapp_webhook_events
            SET status = $2,
                processed_at = CASE WHEN $2 = 'processed' THEN NOW() ELSE processed_at END,
                last_error = $3,
                updated_at = NOW()
            WHERE event_id = $1 AND attempt_count = $4 AND status = 'processing'
        `,
        [
            eventId,
            status,
            status === "failed"
                ? error instanceof Error
                    ? error.message.slice(0, 500)
                    : "Falha desconhecida"
                : null,
            attempt,
        ]
    );
}

async function retryStatusWrite(save: () => Promise<void>) {
    let lastError: unknown;
    for (const delay of STATUS_RETRY_DELAYS_MS) {
        await new Promise(resolve => setTimeout(resolve, delay));
        try {
            await save();
            return;
        } catch (error) {
            lastError = error;
        }
    }
    console.error("[WAHA_WEBHOOK] Failed to finish event:", lastError);
}

async function getConnection(
    sessionName: string,
    supabase: ReturnType<typeof createSupabaseServerClient>
): Promise<ConnectionRow | null> {
    const { data, error } = await supabase
        .from("whatsapp_connections")
        .select(
            "restaurant_id,session_name,desired_state,status,status_data,phone,push_name,qr_code_data,qr_updated_at,last_error,last_restart_at,automatic_restart_attempts,last_connected_at,last_disconnected_at,last_event_at,pairing_started_at"
        )
        .eq("session_name", sessionName)
        .maybeSingle();

    if (error) throw error;
    return data ? parseConnectionRow(data) : null;
}

function getSourceEventTime(event: WahaEvent): number | null {
    const raw = event.timestamp ?? event.payload?.timestamp;
    const numeric = Number(raw);
    if (!Number.isFinite(numeric)) return null;

    return numeric < 10_000_000_000 ? numeric * 1000 : numeric;
}

async function updateSessionStatus({
    event,
    connection,
    supabase,
    client,
}: {
    event: WahaEvent;
    connection: ConnectionRow;
    supabase: ReturnType<typeof createSupabaseServerClient>;
    client: PoolClient;
}) {
    const payload = event.payload || {};
    const status = String(payload.status || "FAILED");
    const sourceEventTime = getSourceEventTime(event);

    // WAHA retries can deliver an older QR/status event after a newer WORKING
    // event. Do not let that regress the UI back to QR mode.
    if (sourceEventTime && connection.last_event_at) {
        const lastEventTime = new Date(connection.last_event_at).getTime();
        if (Number.isFinite(lastEventTime) && sourceEventTime + 5_000 < lastEventTime) {
            return;
        }
    }

    const now = new Date().toISOString();
    const update: Record<string, unknown> = {
        status,
        status_data: payload.data || null,
        last_event_at: now,
        updated_at: now,
        pairing_started_at: pairingStartedAtForStatus(
            status, connection.pairing_started_at, now
        ),
    };

    if (event.me?.id) update.phone = extractWahaPhone(event.me.id);
    if (event.me?.pushName) update.push_name = event.me.pushName;

    if (status === "SCAN_QR_CODE") {
        const qrCode = await getWahaQrCode(connection.session_name);
        update.qr_code_data = qrCode;
        update.qr_updated_at = qrCode ? now : null;
        update.last_error = null;
    } else {
        update.qr_code_data = null;
        update.qr_updated_at = null;

        if (status === "WORKING") {
            update.last_connected_at = now;
            update.last_error = null;
            update.automatic_restart_attempts = 0;
        } else if (status === "FAILED" || status === "STOPPED") {
            // Retain the beginning of this failure episode across automatic retries.
            update.last_disconnected_at =
                !connection.last_disconnected_at ||
                (connection.last_connected_at && Date.parse(connection.last_connected_at) >= Date.parse(connection.last_disconnected_at)) ||
                (connection.pairing_started_at && Date.parse(connection.pairing_started_at) > Date.parse(connection.last_disconnected_at))
                    ? now : connection.last_disconnected_at;
            update.last_error =
                status === "FAILED"
                    ? "A sessão não conseguiu se reconectar."
                    : null;
        }
    }

    // WAHA can repeat an unchanged session status. Preserve transitions, updated
    // QR codes, contact details and reconnection, without writing duplicate rows.
    const hasMeaningfulChange =
        connection.status !== status ||
        (update.pairing_started_at !== undefined &&
            connection.pairing_started_at !== update.pairing_started_at) ||
        JSON.stringify(connection.status_data ?? null) !== JSON.stringify(update.status_data) ||
        (update.phone !== undefined && connection.phone !== update.phone) ||
        (update.push_name !== undefined && connection.push_name !== update.push_name) ||
        connection.qr_code_data !== update.qr_code_data ||
        (update.qr_updated_at === null && connection.qr_updated_at !== null) ||
        (update.last_error !== undefined && connection.last_error !== update.last_error) ||
        (status === "WORKING" && (connection.last_connected_at === null || connection.automatic_restart_attempts !== 0)) ||
        ((status === "FAILED" || status === "STOPPED") && connection.last_disconnected_at === null);

    if (status === "WORKING" && (connection.status !== "WORKING" || (update.phone && connection.phone !== update.phone))) {
        await populateWhatsAppStorePhone(connection.restaurant_id, event.me?.id).catch(error => console.warn("[WHATSAPP_STORE_PHONE]", error));
    }

    if (hasMeaningfulChange) {
        const { error } = await supabase
            .from("whatsapp_connections")
            .update(update)
            .eq("restaurant_id", connection.restaurant_id);

        if (error) throw error;
    }

    if (status === "WORKING") {
        await applyWhatsAppPhoneNotifications(connection.restaurant_id, client)
            .catch(error => console.warn("[WHATSAPP_PHONE_NOTIFICATIONS]", error));
    }

    // Scheduled recovery owns retries; duplicate webhooks cannot accelerate backoff.
}

export async function POST(request: NextRequest) {
    const rawBody = await request.text();
    let claimedEventId: string | null = null;
    let claimedAttempt: number | null = null;
    let activeEventId: string | null = null;
    let processingCompleted = false;
    let receivingSession: string | null = null;

    const saveClaimStatus = async (status: "processed" | "failed", error?: unknown) => {
        const eventId = claimedEventId;
        const attempt = claimedAttempt;
        if (!eventId || attempt === null) return;

        const save = () => finishEvent(eventId, attempt, status, error);
        try {
            await save();
        } catch (writeError) {
            console.warn("[WAHA_WEBHOOK] Retrying event status after response:", writeError);
            // Keep completed work protected from replay. Failed work can be
            // reclaimed by WAHA, so every delayed write targets its original attempt.
            if (status === "processed") {
                after(() => retryStatusWrite(save).finally(() => activeEvents.delete(eventId)));
                activeEventId = null;
            } else {
                after(() => retryStatusWrite(save));
            }
        }
    };

    const completeClaim = async () => {
        processingCompleted = true;
        await saveClaimStatus("processed");
    };

    try {
        if (!verifyWebhook(rawBody, request)) {
            return NextResponse.json({ error: "Invalid signature" }, { status: 401 });
        }

        const event = JSON.parse(rawBody) as WahaEvent;
        const sessionName = String(event.session || "");
        const eventName = String(event.event || "");
        const payload = event.payload || {};
        const isPollEvent = eventName === "poll.vote" || eventName === "poll.vote.failed";
        const sentAt = isPollEvent ? payload.vote?.timestamp :
            payload.timestamp ?? payload._data?.Info?.Timestamp ?? payload._data?.info?.timestamp;

        const claimMessage = async (eventId: string, guard?: OutboundGuard): Promise<NextResponse | null> => {
            if (!isRecentWahaMessage(sentAt)) {
                return NextResponse.json({ ok: true, ignored: "stale_message" });
            }
            if (activeEvents.has(eventId)) {
                return NextResponse.json({ ok: false, processing: true }, { status: 503 });
            }
            activeEvents.add(eventId);
            activeEventId = eventId;
            const claim = await claimEvent(eventId, guard);
            if (claim.attempt === null) {
                return claim.busy
                    ? NextResponse.json({ ok: false, processing: true }, { status: 503 })
                    : NextResponse.json({ ok: true, duplicate: true });
            }
            claimedEventId = eventId;
            claimedAttempt = claim.attempt;
            if (!isRecentWahaMessage(sentAt)) {
                await completeClaim();
                return NextResponse.json({ ok: true, ignored: "stale_message" });
            }
            return null;
        };

        if (eventName === "session.status" && payload.data?.reason?.event === "ClientOutdated") {
            await reportWahaClientOutdated();
        }

        // Reconnecting WAHA sessions can replay old messages as fresh webhooks.
        // Use the original message timestamp, never the webhook delivery time.
        if (
            (eventName === "message" && payload.fromMe !== true) ||
            (eventName === "message.any" && payload.fromMe === true && payload.source !== "api")
        ) {
            if (!isRecentWahaMessage(sentAt)) {
                console.warn("[WAHA_WEBHOOK] stale_message_ignored", { sessionName, eventName });
                return NextResponse.json({ ok: true, ignored: "stale_message" });
            }
        }

        if (!sessionName || !eventName) {
            return NextResponse.json({ ok: true });
        }

        if (
            sessionName === SUPPORT_WAHA_SESSION_NAME ||
            sessionName === BLAST_WAHA_SESSION_NAME
        ) {
            const isBlastSession =
                sessionName === BLAST_WAHA_SESSION_NAME;
            if (eventName === "message" && payload.fromMe !== true) receivingSession = sessionName;
            const supportConnection =
                await getSupportConnectionForSession(sessionName);
            if (!supportConnection) {
                return NextResponse.json({ ok: true, ignored: "unknown_support_session" });
            }

            if (supportConnection.desired_state !== "connected") {
                return NextResponse.json({ ok: true, ignored: "disconnected_support_session" });
            }

            if (eventName === "session.status") {
                await handleSupportSessionStatus({
                    connection: supportConnection,
                    status: String(payload.status || "FAILED"),
                    statusData: payload.data || null,
                    meId: event.me?.id,
                    pushName: event.me?.pushName,
                    sourceEventTime: getSourceEventTime(event),
                });
                return NextResponse.json({ ok: true });
            }

            const supportChatId = getCustomerChatId(payload);
            if (!supportChatId) {
                return NextResponse.json({ ok: true, ignored: "unsupported_chat" });
            }

            if (eventName === "message.any") {
                if (payload.fromMe !== true || payload.source === "api") {
                    return NextResponse.json({ ok: true });
                }

                if (
                    isBlastSession &&
                    !(await isSecondaryBlastRecipient({
                        sessionName,
                        chatId: supportChatId,
                    }))
                ) {
                    return NextResponse.json({
                        ok: true,
                        ignored: "non_blast_recipient",
                    });
                }

                const messageId = getStableMessageId(event, rawBody);
                const duplicate = await claimMessage("support-owner:" + sessionName + ":" + messageId);
                if (duplicate) return duplicate;

                await markSupportHumanTakeover({
                    sessionName,
                    chatId: supportChatId,
                    body: extractIncomingBody(payload),
                });
                await completeClaim();
                return NextResponse.json({ ok: true });
            }

            if (eventName === "message" && payload.fromMe !== true) {
                if (
                    isBlastSession &&
                    !(await isSecondaryBlastRecipient({
                        sessionName,
                        chatId: supportChatId,
                    }))
                ) {
                    return NextResponse.json({
                        ok: true,
                        ignored: "non_blast_recipient",
                    });
                }

                const messageId = getStableMessageId(event, rawBody);
                const scopedMessageId = isBlastSession ? sessionName + ":" + messageId : messageId;
                const duplicate = await claimMessage("support-inbound:" + sessionName + ":" + messageId, {
                    prefix: scopedMessageId + ":",
                });
                if (duplicate) return duplicate;

                const result = await processSupportIncomingWhatsAppMessage({
                    sessionName,
                    chatId: supportChatId,
                    body: extractIncomingBody(payload),
                    hasMedia: payload.hasMedia === true,
                    messageId,
                    customerName: extractCustomerName(payload),
                    botEnabled: supportConnection.bot_enabled,
                });
                if (result === "unresolved_lid") {
                    throw new UnresolvedSupportLidError("Não foi possível identificar o telefone do remetente após as tentativas.");
                }
                await completeClaim();
                await resolveOfficialWahaFailure(sessionName, "inbound");
            }

            return NextResponse.json({ ok: true });
        }
        const supabase = createSupabaseServerClient();
        const connection = await getConnection(sessionName, supabase);
        if (!connection) {
            return NextResponse.json({ ok: true, ignored: "unknown_session" });
        }

        if (connection.desired_state !== "connected") {
            return NextResponse.json({ ok: true, ignored: "disconnected_session" });
        }

        if (eventName === "session.status") {
            await withWhatsAppPairingLock(connection.restaurant_id, async (client) => {
                const current = await getConnection(sessionName, supabase);
                if (current?.desired_state === "connected") {
                    await updateSessionStatus({ event, connection: current, supabase, client });
                }
            });
            return NextResponse.json({ ok: true });
        }

        // GOWS can expose @bot identities as @c.us in the normalized webhook.
        // Inspect the original JIDs before starting any restaurant automation.
        if ([
            payload.from,
            payload.to,
            payload.chatId,
            payload._data?.Info?.Chat,
            payload._data?.Info?.Sender,
            payload._data?.key?.remoteJid,
        ].some(value => typeof value === "string" && value.endsWith("@bot"))) {
            return NextResponse.json({ ok: true, ignored: "unsupported_chat" });
        }

        let pollSelection: { chatId: string; messageId: string; title: string; rowId: string } | null = null;
        if (isPollEvent) {
            const vote = payload.vote;
            const poll = payload.poll;
            const voterChatId = normalizeDirectChatId(vote?.from);
            if (poll?.fromMe !== true || vote?.fromMe === true || !voterChatId ||
                !/@(?:lid|c\.us)$/.test(voterChatId) ||
                normalizeDirectChatId(poll.to) !== voterChatId ||
                typeof poll.id !== "string" || !poll.id) {
                return NextResponse.json({ ok: true, ignored: "external_poll" });
            }
            if (!isRecentWahaMessage(sentAt)) {
                return NextResponse.json({ ok: true, ignored: "stale_message" });
            }
            const tracked = await query<{
                chat_id: string;
                provider_message_id: string;
                rows: Array<{ title: string; rowId: string }>;
            }>(`SELECT chat_id, provider_message_id, context->'menu_poll_rows' AS rows
                FROM whatsapp_outbound_messages
                WHERE restaurant_id=$1 AND status='sent' AND context ? 'menu_poll_rows'
                  AND created_at > NOW() - INTERVAL '48 hours'
                  AND (provider_message_id=$2 OR (chat_id=$3 AND split_part($2,'_',3) <> ''
                    AND split_part(provider_message_id,'_',3)=split_part($2,'_',3)))
                LIMIT 1`, [connection.restaurant_id, poll.id, voterChatId]);
            const menu = tracked.rows[0];
            if (!menu || !Array.isArray(menu.rows)) {
                // A fast vote can arrive before WAHA's send response has been recorded.
                const pending = await query(`SELECT 1 FROM whatsapp_outbound_messages
                    WHERE restaurant_id=$1 AND chat_id=$2 AND status='sending'
                      AND context ? 'menu_poll_rows' AND created_at > NOW() - INTERVAL '1 minute'
                    LIMIT 1`, [connection.restaurant_id, voterChatId]);
                if (pending.rowCount > 0) {
                    return NextResponse.json({ ok: false, processing: true }, { status: 503 });
                }
                return NextResponse.json({ ok: true, ignored: "unknown_poll" });
            }

            if (eventName === "poll.vote.failed") {
                const messageId = `legacy-menu:${menu.provider_message_id}`;
                const duplicate = await claimMessage(`poll-failed:${sessionName}:${menu.provider_message_id}`, {
                    prefix: messageId + ":", restaurantId: connection.restaurant_id, chatId: menu.chat_id,
                });
                if (duplicate) return duplicate;
                await processWhatsAppMenuVoteFailed({ restaurantId: connection.restaurant_id,
                    sessionName, chatId: menu.chat_id, messageId,
                    reviewId: menu.rows.find(row => row.rowId.startsWith("order_confirm:"))?.rowId.split(":")[1],
                });
                await completeClaim();
                return NextResponse.json({ ok: true });
            }

            const options = vote.selectedOptions;
            const selected = Array.isArray(options) && options.length === 1 &&
                menu.rows.find(row => row.title === options[0]);
            if (!selected) return NextResponse.json({ ok: true, ignored: "invalid_poll_selection" });
            // A single poll represents one menu action, even if a user changes their vote.
            pollSelection = { chatId: menu.chat_id, messageId: `poll-selection:${menu.provider_message_id}`,
                title: selected.title, rowId: selected.rowId };
        }

        const chatId = pollSelection?.chatId ?? getCustomerChatId(payload);
        if (!chatId) {
            return NextResponse.json({ ok: true, ignored: "unsupported_chat" });
        }

        async function captureMessage(actor: "customer" | "human" | "automation", messageId: string, body: string) {
            const input = {
                restaurantId: connection!.restaurant_id,
                sessionName,
                chatId: chatId!,
                providerId: messageId,
                actor,
                customerName: actor === "customer" ? extractCustomerName(payload) : null,
                body: typeof payload.body === "string" && payload.body.trim() ? payload.body.trim() : body,
                hasMedia: payload.hasMedia === true,
                mediaName: typeof payload.media?.filename === "string" ? payload.media.filename : null,
            };
            try {
                const saved = await recordWhatsAppInboxMessage(input);
                if (saved && (saved.resolvePhone || input.hasMedia)) {
                    after(() => enrichWhatsAppInboxMessage(input, saved));
                }
            } catch (error) {
                // Keep the robot's existing processing available independently of the inbox.
                console.error("[WHATSAPP_INBOX] Failed to record message", { restaurantId: input.restaurantId, error });
            }
        }

        if (eventName === "message.any" && payload.fromMe === true) {
            const messageId = getStableMessageId(event, rawBody);
            if (payload.source === "api") {
                if (isRecentWahaMessage(sentAt)) await captureMessage("automation", messageId, extractIncomingBody(payload));
                return NextResponse.json({ ok: true });
            }

            const duplicate = await claimMessage(`owner:${sessionName}:${messageId}`);
            if (duplicate) return duplicate;

            const body = extractIncomingBody(payload);
            if (payload.source === "app" && payload.hasMedia !== true &&
                await isAutomaticOwnerMessage(connection.restaurant_id, chatId, body)) {
                await captureMessage("automation", messageId, body);
                await completeClaim();
                return NextResponse.json({ ok: true, ignored: "automatic_owner_message" });
            }
            await markOwnerTookOverConversation({
                restaurantId: connection.restaurant_id,
                chatId,
            });
            await captureMessage("human", messageId, body);
            await completeClaim();
            return NextResponse.json({ ok: true });
        }

        if ((eventName === "message" && payload.fromMe !== true) || pollSelection) {
            const selectedRowId = pollSelection?.rowId ?? extractSelectedRowId(payload);
            const messageBody = pollSelection?.title ?? extractIncomingBody(payload);
            const incomingBody = selectedRowId === "menu" ? "menu_link" : selectedRowId || messageBody;
            const messageId = pollSelection?.messageId ?? getStableMessageId(event, rawBody);
            if (isGeneratedOrderMessage(incomingBody)) {
                await captureMessage("customer", messageId, messageBody);
                await query(`INSERT INTO whatsapp_conversations (restaurant_id,chat_id,mode,last_inbound_at,updated_at)
                    VALUES ($1,$2,'bot',NOW(),NOW()) ON CONFLICT (restaurant_id,chat_id)
                    DO UPDATE SET last_inbound_at=NOW(),updated_at=NOW()`, [connection.restaurant_id,chatId]);
                return NextResponse.json({ ok: true, ignored: "order_message" });
            }

            const duplicate = await claimMessage(`inbound:${sessionName}:${messageId}`, {
                prefix: messageId + ":", restaurantId: connection.restaurant_id, chatId,
            });
            if (duplicate) return duplicate;

            await captureMessage("customer", messageId, messageBody || selectedRowId);
            await processIncomingWhatsAppMessage({
                restaurantId: connection.restaurant_id,
                sessionName,
                chatId,
                body: incomingBody,
                hasMedia: payload.hasMedia === true,
                messageId,
                customerName: extractCustomerName(payload),
            });
            await completeClaim();
        }

        return NextResponse.json({ ok: true });
    } catch (error) {
        console.error("[WAHA_WEBHOOK]", error);
        if (!processingCompleted) await saveClaimStatus("failed", error);
        const unresolvedLid = error instanceof UnresolvedSupportLidError;
        if (receivingSession && (!unresolvedLid || (claimedAttempt !== null && claimedAttempt >= SUPPORT_LID_WEBHOOK_ATTEMPTS))) {
            try {
                await reportOfficialWahaFailure(receivingSession, "inbound", unresolvedLid
                    ? "O iMenu não conseguiu identificar o telefone do remetente após as tentativas de recebimento."
                    : "O iMenu recebeu o webhook, mas falhou ao processar a mensagem.");
            } catch (alertError) {
                console.error("[WAHA_WEBHOOK] Failed to report inbound failure:", alertError);
            }
        }
        if (processingCompleted || (claimedAttempt !== null && claimedAttempt >= MAX_EVENT_ATTEMPTS)) {
            return NextResponse.json({ ok: false, processing_error: true, retry_stopped: true });
        }

        return NextResponse.json({ ok: false, processing_error: true }, { status: 503 });
    } finally {
        if (activeEventId) activeEvents.delete(activeEventId);
    }
}
