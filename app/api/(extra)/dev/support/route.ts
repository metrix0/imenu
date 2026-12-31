import { SUPPORT_CONVERSATION_BLACKLISTED_SQL, getSupportBlacklist, addSupportBlacklistPhone, removeSupportBlacklistPhone, normalizeSupportBlacklistPhone, isSupportContactExcluded } from "@/lib/services/supportExclusions";
import { devPage } from "@/lib/dev/pagination";
import { getBlastMediaError } from "@/lib/dev/supportBulk";
import { getBlastHistory, getDailyBlastSends } from "@/lib/dev/blastHistory";
import { SUPPORT_HANDOFF_PROMPT_MESSAGES } from "@/lib/services/supportHandoff";
import { NextResponse } from "next/server";
import { randomUUID } from "node:crypto";
import sharp from "sharp";
import { authorize } from "@/lib/dev/authorize";

import { query } from "@/lib/database/sql";
import { createSupabaseServerClient } from "@/lib/database/supabaseServerClient";
import { releaseExpiredSupportHandoffs } from "@/lib/services/supportWhatsApp";
import {
    createSupportBlast, listSupportBlasts, getSupportBlastRecipients,
    setSupportBlastStatus, hasRecentGroupBlast, type BlastRecipientInput,
} from "@/lib/services/supportBlast";
import {
    BLAST_WAHA_SESSION_NAME,
    checkWahaPhoneExists,
    ensureWahaBlastSession,
    ensureWahaSupportSession,
    extractWahaPhone,
    getWahaQrCode,
    getWahaSession,
    logoutWahaSession,
    isWahaHttpErrorStatus,
    restartWahaSession,
    sendWahaText,
    type WahaSession,
} from "@/lib/services/wahaClient";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const BULK_SEND_RETRY_DELAY_MS = 1_000;

function sleep(ms: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, ms));
}

type ConnectionAction =
    | "connect"
    | "reconnect"
    | "refresh_qr"
    | "disconnect";

type SupportConnection = {
    id: string;
    session_name: string;
    desired_state: "connected" | "disconnected";
    status: string;
    status_data: unknown;
    phone: string | null;
    push_name: string | null;
    qr_code_data: string | null;
    qr_updated_at: string | null;
    last_connected_at: string | null;
    last_disconnected_at: string | null;
    last_restart_at: string | null;
    last_event_at: string | null;
    last_error: string | null;
    bot_enabled: boolean;
    updated_at: string;
};

async function authorizeDevRequest(request: Request): Promise<
    | { ok: true }
    | { ok: false; response: NextResponse }
> {
    const response = await authorize(request);
    return response ? { ok: false, response } : { ok: true };
}

async function readConnection(
    connectionId = "default"
): Promise<SupportConnection> {
    const result = await query<SupportConnection>(
        "SELECT * FROM support_whatsapp_connection WHERE id = $1 LIMIT 1",
        [connectionId]
    );
    const connection = result.rows[0];
    if (!connection) {
        throw new Error("WhatsApp connection row is missing: " + connectionId);
    }
    return connection;
}

async function updateFromWahaSession(
    session: WahaSession,
    connectionId = "default"
): Promise<SupportConnection> {
    const status = session.status || "STARTING";
    const phone = extractWahaPhone(session.me?.id);
    const qrCode =
        status === "SCAN_QR_CODE"
            ? await getWahaQrCode(session.name)
            : null;

    await query(
        "UPDATE support_whatsapp_connection SET desired_state = 'connected', status = $1, status_data = NULL, phone = COALESCE($2, phone), push_name = COALESCE($3, push_name), qr_code_data = $4, qr_updated_at = CASE WHEN $4::text IS NULL THEN NULL ELSE NOW() END, last_connected_at = CASE WHEN $1 = 'WORKING' THEN NOW() ELSE last_connected_at END, last_disconnected_at = CASE WHEN $1 IN ('FAILED','STOPPED') THEN NOW() ELSE last_disconnected_at END, last_event_at = NOW(), last_error = NULL, updated_at = NOW() WHERE id = $5",
        [
            status,
            phone,
            session.me?.pushName?.trim() || null,
            qrCode,
            connectionId,
        ]
    );

    return readConnection(connectionId);
}

async function refreshConnection(
    connectionId: "default" | "blast"
): Promise<SupportConnection> {
    let connection = await readConnection(connectionId);

    if (connection.desired_state !== "connected") return connection;

    try {
        // Dashboard status reads must never reconfigure the shared WAHA session.
        let session = await getWahaSession(connection.session_name);

        if (session?.status === "STARTING" && connectionId === "blast") {
            await sleep(700);
            session =
                (await getWahaSession(connection.session_name)) || session;
        }

        if (!session) connection={...connection,status:"STOPPED",last_error:"Sessão não encontrada."};
        if (session && process.env.IMENU_SUPPORT_PUBLIC_URL?.trim().replace(/\/+$/, "") === "https://www.imenuapp.com.br") {
            connection = await updateFromWahaSession(session, connectionId);
        } else if(session) {
            connection={...connection,status:session.status,phone:session.me?.id?.split("@")[0]||connection.phone,push_name:session.me?.pushName||connection.push_name,last_error:null};
        }
    } catch (error) {
        connection={...connection,status:"UNKNOWN",last_error:"Não foi possível verificar a sessão."};
        console.warn(
            "[DEV_SUPPORT] WAHA status check unavailable:",
            connection.session_name,
            error
        );
    }

    return connection;
}

async function getDashboardData(params = new URLSearchParams()) {
    const live = params.get("live") === "1";
    const supportPage = devPage(params, "support_page");
    const handoffPage = devPage(params, "handoff_page");
    const possiblePage = devPage(params, "possible_page");
    // Match sent historical offers, even after the temporary handoff flag expires.
    const contactKey = (alias: "c" | "h") => `COALESCE(CASE WHEN ${alias}.phone ~ '^55[0-9]{2}[6-9][0-9]{7}$' THEN substr(${alias}.phone,1,4) || '9' || substr(${alias}.phone,5) ELSE NULLIF(${alias}.phone,'') END, regexp_replace(regexp_replace(lower(${alias}.chat_id), '^imenu-blast:', ''), '@s[.]whatsapp[.]net$', '@c.us'))`;
    const handoffSelect = (possible = false) => `SELECT c.id, c.phone, c.customer_name, c.restaurant_id, r.name AS restaurant_name, COALESCE(NULLIF(u.raw_user_meta_data->>'phone',''),r.phone) AS owner_phone, r.store_whatsapp AS store_phone, EXISTS(SELECT 1 FROM restaurant_addons a WHERE a.restaurant_id=r.id AND a.product_key='ia_plus' AND public.imenu_plus_has_access(a, NOW())) AS plus, c.mode, c.updated_at,
                    CASE WHEN starts_with(c.chat_id, $1) THEN 'blast' ELSE 'support' END AS origin,
                    c.human_started_at, c.last_human_reply_at, c.ai_paused_until, COALESCE(last_msg.direction='outbound' AND last_msg.model IS NULL AND (last_msg.dedupe_key IS NULL OR last_msg.dedupe_key LIKE 'support:human:%' OR last_msg.dedupe_key LIKE 'support:draft:%'),false) AS attended, last_msg.body AS last_message${possible ? ", EXTRACT(EPOCH FROM p.prompted_at)::text AS possible_handoff_offer" : ""} FROM support_conversations c LEFT JOIN restaurants r ON r.id = c.restaurant_id LEFT JOIN auth.users u ON u.id=r.user_id LEFT JOIN LATERAL (SELECT body,direction,model,dedupe_key FROM support_messages sm WHERE sm.conversation_id=c.id AND (sm.direction='inbound' OR sm.send_status='sent') ORDER BY sm.created_at DESC,sm.id DESC LIMIT 1) last_msg ON TRUE`;
    const possibleHandoffCte = `WITH offered AS (
                SELECT conversation_id, MAX(created_at) AS prompted_at FROM support_messages
                WHERE direction='outbound' AND send_status='sent' AND body=ANY($2::text[]) GROUP BY conversation_id
            ), latest_candidates AS (
                SELECT DISTINCT ON (${contactKey("c")}) c.id, offered.prompted_at
                FROM offered JOIN support_conversations c ON c.id=offered.conversation_id
                WHERE c.mode='ai' AND NOT ${SUPPORT_CONVERSATION_BLACKLISTED_SQL}
                  AND NOT EXISTS (SELECT 1 FROM support_conversations h
                      WHERE h.mode='human' AND ${contactKey("h")} = ${contactKey("c")})
                ORDER BY ${contactKey("c")}, offered.prompted_at DESC, c.id DESC
            ), candidates AS (
                SELECT p.id, p.prompted_at FROM latest_candidates p
                JOIN support_conversations c ON c.id=p.id
                WHERE (c.possible_handoff_dismissed_at IS NULL OR p.prompted_at > c.possible_handoff_dismissed_at)
                  AND NOT EXISTS (
                    SELECT 1 FROM support_conversations h
                    JOIN support_messages reply ON reply.conversation_id=h.id
                    WHERE ${contactKey("h")} = ${contactKey("c")}
                      AND reply.direction='outbound' AND reply.send_status='sent'
                      AND reply.model IS NULL
                      AND (reply.dedupe_key IS NULL OR reply.dedupe_key LIKE 'support:human:%' OR reply.dedupe_key LIKE 'support:draft:%')
                      AND reply.created_at > p.prompted_at
                )
            )`;
    const knowledgePage = devPage(params, "knowledge_page");
    if (!live && process.env.IMENU_SUPPORT_PUBLIC_URL?.trim().replace(/\/+$/, "") === "https://www.imenuapp.com.br") await releaseExpiredSupportHandoffs();

    const [connection, blastConnection] = live ? [null, null] : await Promise.all([
        refreshConnection("default"),
        refreshConnection("blast"),
    ]);

    const [stats, knowledge, conversations, handedOff, possibleHandoffs] = await Promise.all([
        query<{
            conversations_today: number;
            ai_replies_today: number;
            human_conversations: number;
            knowledge_entries: number;
            total_conversations: number;
        }>(
            `SELECT (SELECT COUNT(*)::int FROM support_conversations c WHERE c.created_at >= CURRENT_DATE) AS conversations_today, (SELECT COUNT(*)::int FROM support_messages m JOIN support_conversations c ON c.id=m.conversation_id WHERE m.direction = 'outbound' AND m.model IS NOT NULL AND m.created_at >= CURRENT_DATE) AS ai_replies_today, (SELECT COUNT(*)::int FROM support_conversations c WHERE c.mode = 'human' AND NOT ${SUPPORT_CONVERSATION_BLACKLISTED_SQL}) AS human_conversations, (SELECT COUNT(*)::int FROM support_knowledge WHERE enabled = true) AS knowledge_entries, (SELECT COUNT(*)::int FROM support_knowledge) AS total_knowledge, (SELECT COUNT(*)::int FROM support_conversations c) AS total_conversations`
        ),
        live ? null : query<{
            id: string;
            title: string;
            content: string;
            enabled: boolean;
            updated_at: string;
        }>(
            `SELECT id, title, content, enabled, updated_at FROM support_knowledge ORDER BY title ASC LIMIT 25 OFFSET ${knowledgePage * 25}`
        ),
        query<{
            id: string;
            phone: string | null;
            customer_name: string | null;
            restaurant_id: string | null;
            restaurant_name: string | null;
            mode: "ai" | "human";
            updated_at: string;
            last_message: string | null;
        }>(
            `SELECT c.id, c.phone, c.customer_name, c.restaurant_id, r.name AS restaurant_name, EXISTS(SELECT 1 FROM restaurant_addons a WHERE a.restaurant_id=r.id AND a.product_key='ia_plus' AND public.imenu_plus_has_access(a, NOW())) AS plus, c.mode, c.updated_at, (SELECT sm.body FROM support_messages sm WHERE sm.conversation_id = c.id ORDER BY sm.created_at DESC LIMIT 1) AS last_message FROM support_conversations c LEFT JOIN restaurants r ON r.id = c.restaurant_id ORDER BY c.updated_at DESC LIMIT 25 OFFSET ${supportPage * 25}`
        ),
        query<{
            id: string;
            phone: string | null;
            customer_name: string | null;
            restaurant_id: string | null;
            restaurant_name: string | null;
            mode: "ai" | "human";
            updated_at: string;
            origin: "blast" | "support";
            human_started_at: string | null;
            last_human_reply_at: string | null;
            ai_paused_until: string | null;
            last_message: string | null;
        }>(
            `${handoffSelect()} WHERE c.mode = 'human' AND NOT ${SUPPORT_CONVERSATION_BLACKLISTED_SQL} ORDER BY plus DESC, attended ASC, COALESCE(c.last_human_reply_at, c.human_started_at, c.updated_at) DESC, c.id DESC LIMIT 25 OFFSET ${handoffPage * 25}`,
            [BLAST_WAHA_SESSION_NAME + ":"]
        ),
        query<{ total: number; rows: import("@/lib/dev/supportTypes").DashboardData["handedOff"] }>(
            `${possibleHandoffCte}
            SELECT (SELECT COUNT(*)::int FROM candidates) AS total,
                COALESCE((SELECT json_agg(page) FROM (
                    ${handoffSelect(true)} JOIN candidates p ON p.id=c.id
                    ORDER BY plus DESC, p.prompted_at DESC, c.id DESC
                    LIMIT 25 OFFSET ${possiblePage * 25}
                ) page), '[]'::json) AS rows`,
            [BLAST_WAHA_SESSION_NAME + ":", SUPPORT_HANDOFF_PROMPT_MESSAGES]
        ),
    ]);

    const conversationData = {
        stats: stats.rows[0], conversations: conversations.rows, handedOff: handedOff.rows,
        possibleHandoffs: possibleHandoffs.rows[0].rows, possibleHandoffTotal: possibleHandoffs.rows[0].total,
    };
    // Polling only reads conversation data; no provider calls, handoff release or metrics scan.
    if (live) return conversationData;

    // Ignore imported history and unusually long waits, but keep their impact visible to the dashboard.
    const responseTimes = await query(`WITH replies AS (
        SELECT reply.conversation_id,reply.model,reply.dedupe_key,EXTRACT(EPOCH FROM reply.created_at-inbound.created_at) seconds
        FROM support_messages reply JOIN support_conversations c ON c.id=reply.conversation_id
        JOIN LATERAL(SELECT m.created_at FROM support_messages m WHERE m.conversation_id=reply.conversation_id
            AND m.direction='inbound' AND m.created_at<reply.created_at ORDER BY m.created_at DESC LIMIT 1) inbound ON TRUE
        WHERE reply.direction='outbound' AND reply.send_status='sent' AND reply.created_at>NOW()-INTERVAL '30 days'
          AND c.chat_id NOT LIKE 'imenu-blast:%'
          AND COALESCE(reply.dedupe_key,'') NOT LIKE 'support:blast%'
          AND NOT EXISTS(SELECT 1 FROM support_messages previous WHERE previous.conversation_id=reply.conversation_id
              AND previous.direction='outbound' AND previous.send_status='sent' AND previous.created_at>inbound.created_at AND previous.created_at<reply.created_at)
    ), classified AS (
        SELECT conversation_id, seconds,
            (model IS NOT NULL OR dedupe_key IS NOT NULL) AS is_bot,
            (COALESCE(dedupe_key,'') LIKE 'support:backfill:%' OR seconds > 120) AS is_outlier
        FROM replies
    ) SELECT AVG(seconds) FILTER(WHERE is_bot AND NOT is_outlier)::float8 bot_seconds,
        AVG(seconds) FILTER(WHERE NOT is_bot)::float8 human_seconds,
        COUNT(DISTINCT conversation_id) FILTER(WHERE is_bot AND is_outlier)::int excluded_conversations,
        COUNT(*) FILTER(WHERE is_bot AND is_outlier)::int excluded_responses,
        AVG(seconds) FILTER(WHERE is_bot AND is_outlier)::float8 excluded_avg_seconds FROM classified`);
    return {
        responseTimes: responseTimes.rows[0],
        connection,
        blastConnection,
        knowledge: knowledge?.rows ?? [],
        ...conversationData,
    };
}

export async function GET(request: Request) {
    try {
        const authorization = await authorizeDevRequest(request);
        if (!authorization.ok) return authorization.response;

        const searchParams = new URL(request.url).searchParams;
        if (searchParams.get("section") === "blacklist") return NextResponse.json(await getSupportBlacklist(), { headers: { "Cache-Control": "no-store" } });
        if (searchParams.get("section") === "blasts") return NextResponse.json(await getBlastHistory(searchParams));
        if (searchParams.get("section") === "blast-sends") return NextResponse.json(await getDailyBlastSends());
        if (searchParams.get("blast_history") === "1") {
            return NextResponse.json({ campaigns: await listSupportBlasts() });
        }
        const blastId = searchParams.get("blast_id");
        if (blastId && /^[0-9a-f-]{36}$/i.test(blastId)) {
            return NextResponse.json({ recipients: await getSupportBlastRecipients(blastId) });
        }

        return NextResponse.json(await getDashboardData(searchParams), {
            headers: { "Cache-Control": "no-store" },
        });
    } catch (error) {
        console.error("[DEV_SUPPORT] GET failed:", error);
        return NextResponse.json(
            {
                error:
                    error instanceof Error
                        ? error.message
                        : "Não foi possível carregar o suporte.",
            },
            { status: 500 }
        );
    }
}

export async function POST(request: Request) {
    let action = "";
    let connectionId: "default" | "blast" = "default";

    try {
        const authorization = await authorizeDevRequest(request);
        if (!authorization.ok) return authorization.response;
        if (!(process.env.IMENU_SUPPORT_PUBLIC_URL?.trim().replace(/\/+$/, "") === "https://www.imenuapp.com.br")) {
            return NextResponse.json({ error: "Ações de suporte disponíveis apenas na produção." }, { status: 403 });
        }

        const form = request.headers.get("content-type")?.startsWith("multipart/form-data")
            ? await request.formData() : null;
        const mediaPart = form?.get("media") ?? form?.get("image");
        const mediaFile = mediaPart instanceof File ? mediaPart : null;
        const body = form ? {
            action: form.get("action"),
            connection: form.get("connection"),
            message: form.get("message"),
            dailyLimit: form.get("dailyLimit") === "null" ? null : Number(form.get("dailyLimit")),
            skipRecent: form.get("skipRecent") !== "false",
            recipients: JSON.parse(String(form.get("recipients") || "[]")),
        } as Record<string, unknown> : (await request.json()) as Record<string, unknown>;
        action = String(body.action || "");
        const connectionTarget =
            body.connection === "blast" ? "blast" : "support";
        connectionId =
            connectionTarget === "blast" ? "blast" : "default";

        if (action === "add_blacklist" || action === "remove_blacklist") {
            const phone = normalizeSupportBlacklistPhone(String(body.phone || ""));
            if (!phone) return NextResponse.json({ error: "Informe um número de WhatsApp válido." }, { status: 400 });
            if (action === "add_blacklist") await addSupportBlacklistPhone(phone);
            else await removeSupportBlacklistPhone(phone);
            return NextResponse.json(await getSupportBlacklist());
        }

        if (action === "create_blast") {
            if (body.dailyLimit === null && !mediaFile) {
                return NextResponse.json(
                    { error: "Envios sem cadência devem ser feitos com a aba aberta." },
                    { status: 400 }
                );
            }
            const recipients = Array.isArray(body.recipients)
                ? body.recipients as BlastRecipientInput[] : [];
            const cadence = body.dailyLimit === null ? null : Number(body.dailyLimit);
            const campaignId = randomUUID();
            let mediaPath: string | null = null;
            const storage = mediaFile ? createSupabaseServerClient().storage.from("support-blast-media") : null;
            try {
                if (mediaFile && storage) {
                    const validationError = getBlastMediaError(mediaFile);
                    if (validationError) throw new Error(validationError);

                    const source = Buffer.from(await mediaFile.arrayBuffer());
                    const isVideo = mediaFile.type === "video/mp4";
                    const contentType = isVideo ? "video/mp4" : "image/jpeg";
                    const media = isVideo ? source : await sharp(source, {
                        limitInputPixels: 40_000_000,
                    }).rotate().resize(1200, 1200, {
                        fit: "inside", withoutEnlargement: true,
                    }).flatten({ background: "#ffffff" }).jpeg({ quality: 82 }).toBuffer();
                    if (!isVideo && media.length > 2 * 1024 * 1024) {
                        throw new Error("Imagem muito grande após otimização.");
                    }
                    mediaPath = `campaigns/${campaignId}.${isVideo ? "mp4" : "jpg"}`;
                    const { error: uploadError } = await storage.upload(mediaPath, media, {
                        contentType, upsert: false,
                    });
                    if (uploadError) throw uploadError;
                }
                const id = await createSupportBlast({
                    sender: connectionTarget === "blast" ? "blast" : "support",
                    message: String(body.message || ""),
                    dailyLimit: cadence,
                    skipRecent: body.skipRecent !== false,
                    recipients,
                    campaignId,
                    imagePath: mediaPath,
                });
                return NextResponse.json({ ok: true, id });
            } catch (error) {
                if (mediaPath && storage) {
                    try {
                        await storage.remove([mediaPath]);
                    } catch (cleanupError) {
                        console.warn("[SUPPORT_BLAST] media_cleanup_failed:", cleanupError);
                    }
                }
                return NextResponse.json(
                    { error: error instanceof Error ? error.message : "Falha ao criar envio." },
                    { status: 400 }
                );
            }
        }

        if (action === "set_blast_status") {
            const id = String(body.id || "");
            const nextStatus = String(body.nextStatus || "");
            if (!/^[0-9a-f-]{36}$/i.test(id) ||
                !["pause", "resume", "cancel"].includes(nextStatus)) {
                return NextResponse.json({ error: "Ação inválida." }, { status: 400 });
            }
            try {
                await setSupportBlastStatus(id, nextStatus as "pause" | "resume" | "cancel");
                return NextResponse.json({ ok: true });
            } catch (error) {
                return NextResponse.json(
                    { error: error instanceof Error ? error.message : "Ação indisponível." },
                    { status: 400 }
                );
            }
        }

        if (
            ["connect", "reconnect", "refresh_qr", "disconnect"].includes(
                action
            )
        ) {
            const connectionAction = action as ConnectionAction;
            const current = await readConnection(connectionId);

            if (connectionAction === "disconnect") {
                await query(
                    "UPDATE support_whatsapp_connection SET desired_state = 'disconnected', status = 'STOPPED', qr_code_data = NULL, qr_updated_at = NULL, last_disconnected_at = NOW(), last_error = NULL, updated_at = NOW() WHERE id = $1",
                    [connectionId]
                );

                try {
                    await logoutWahaSession(current.session_name);
                } catch (error) {
                    console.warn(
                        "[DEV_SUPPORT] WAHA logout returned an error:",
                        error
                    );
                }

                return NextResponse.json(await getDashboardData());
            }

            await query(
                "UPDATE support_whatsapp_connection SET desired_state = 'connected', status = 'STARTING', qr_code_data = NULL, qr_updated_at = NULL, last_restart_at = CASE WHEN $1 IN ('reconnect','refresh_qr') THEN NOW() ELSE last_restart_at END, last_error = NULL, updated_at = NOW() WHERE id = $2",
                [connectionAction, connectionId]
            );

            if (connectionAction === "refresh_qr") {
                try {
                    await logoutWahaSession(current.session_name);
                } catch (error) {
                    console.warn(
                        "[DEV_SUPPORT] Old support session was already absent:",
                        error
                    );
                }
            }

            const ensureSession =
                connectionTarget === "blast"
                    ? ensureWahaBlastSession
                    : ensureWahaSupportSession;

            let session: WahaSession;
            if (connectionAction === "reconnect") {
                const existing = await getWahaSession(current.session_name);
                session = existing
                    ? await restartWahaSession(current.session_name)
                    : await ensureSession(current.session_name);
            } else {
                session = await ensureSession(current.session_name);
            }

            if (session.status === "STARTING") {
                await new Promise((resolve) => setTimeout(resolve, 700));
                session =
                    (await getWahaSession(current.session_name)) || session;
            }

            await updateFromWahaSession(session, connectionId);
            return NextResponse.json(await getDashboardData());
        }

        if (action === "send_bulk_message") {
            const batchId = String(body.batchId || "").trim();
            const rawPhone = String(body.phone || "").trim();
            const message = String(body.message || "").trim();
            const skipRecent = body.skipRecent !== false;
            const sender = body.sender === "support" ? "support" : "blast";
            const senderConnectionId =
                sender === "support" ? "default" : "blast";
            let phone = rawPhone.replace(/\D/g, "");

            if (phone.startsWith("0055")) phone = phone.slice(2);
            if (phone.startsWith("055") && phone.length >= 13) {
                phone = phone.slice(1);
            }
            if (!phone.startsWith("55") && (phone.length === 10 || phone.length === 11)) {
                phone = "55" + phone;
            }

            if (!batchId || !message || !/^55\d{10,11}$/.test(phone)) {
                return NextResponse.json(
                    { error: "Número, mensagem ou lote inválido." },
                    { status: 400 }
                );
            }

            if (await isSupportContactExcluded({ phone })) return NextResponse.json({ ok: true, skippedBlacklisted: true });
            const localPhone = phone.slice(2);
            const recipients = await query<{
                restaurant_id: string;
            }>(
                `
                    SELECT DISTINCT r.id AS restaurant_id
                    FROM restaurants r
                    LEFT JOIN auth.users u ON u.id = r.user_id
                    WHERE regexp_replace(COALESCE(u.raw_user_meta_data->>'phone', ''), '[^0-9]', '', 'g') = ANY($1::text[])
                       OR regexp_replace(COALESCE(r.phone, ''), '[^0-9]', '', 'g') = ANY($1::text[])
                       OR regexp_replace(COALESCE(r.store_whatsapp, ''), '[^0-9]', '', 'g') = ANY($1::text[])
                    ORDER BY r.id
                `,
                [[phone, localPhone]]
            );

            const connection = await refreshConnection(senderConnectionId);
            if (
                connection.desired_state !== "connected" ||
                connection.status !== "WORKING"
            ) {
                return NextResponse.json(
                    {
                        error:
                            sender === "support"
                                ? "WhatsApp de suporte não está conectado."
                                : "WhatsApp Blast não está conectado.",
                    },
                    { status: 503 }
                );
            }

            const restaurantIds = recipients.rows.map(
                (recipient) => recipient.restaurant_id
            );
            const restaurantId = restaurantIds[0] || null;
            const chatId = phone + "@c.us";

            if (skipRecent && await hasRecentGroupBlast("manual", phone, restaurantIds)) {
                return NextResponse.json({ ok: true, skippedRecent: true });
            }

            const dedupeKey =
                "support:bulk:" +
                sender +
                ":" +
                batchId +
                ":" +
                (restaurantId || "phone:" + phone);

            const claim = await query(
                "INSERT INTO whatsapp_outbound_messages (dedupe_key, restaurant_id, chat_id, message_type, status, updated_at) VALUES ($1, $2, $3, 'text', 'sending', NOW()) ON CONFLICT (dedupe_key) DO NOTHING RETURNING dedupe_key",
                [dedupeKey, restaurantId, chatId]
            );

            if (claim.rowCount === 0) {
                return NextResponse.json({ ok: true, duplicate: true });
            }
            await query("UPDATE whatsapp_outbound_messages SET context=$2::jsonb WHERE dedupe_key=$1", [dedupeKey, JSON.stringify({ message, sender })]);

            try {
                const contact = await checkWahaPhoneExists(
                    connection.session_name,
                    phone
                );

                if (!contact.numberExists) {
                    await query(
                        "UPDATE whatsapp_outbound_messages SET status = 'failed', last_error = 'Número não existe no WhatsApp.', updated_at = NOW() WHERE dedupe_key = $1",
                        [dedupeKey]
                    );
                    return NextResponse.json(
                        { error: "Número não existe no WhatsApp." },
                        { status: 404 }
                    );
                }

                const resolvedChatId = contact.chatId || chatId;
                if (await isSupportContactExcluded({ phone, chatId: resolvedChatId })) {
                    await query("UPDATE whatsapp_outbound_messages SET status = 'failed', last_error = 'Contato bloqueado.', updated_at = NOW() WHERE dedupe_key = $1", [dedupeKey]);
                    return NextResponse.json({ ok: true, skippedBlacklisted: true });
                }

                try {
                    await sendWahaText(
                        connection.session_name,
                        resolvedChatId,
                        message
                    );
                } catch (firstSendError) {
                    if (!isWahaHttpErrorStatus(firstSendError, 500)) {
                        throw firstSendError;
                    }

                    await sleep(BULK_SEND_RETRY_DELAY_MS);
                    if (await isSupportContactExcluded({ phone, chatId: resolvedChatId })) throw new Error("Contato bloqueado.");
                    await sendWahaText(
                        connection.session_name,
                        resolvedChatId,
                        message
                    );
                }

                await query(
                    "UPDATE whatsapp_outbound_messages SET chat_id = $2, status = 'sent', last_error = NULL, updated_at = NOW() WHERE dedupe_key = $1",
                    [dedupeKey, resolvedChatId]
                );
                return NextResponse.json({ ok: true });
            } catch (sendError) {
                await query(
                    "UPDATE whatsapp_outbound_messages SET status = 'failed', last_error = $2, updated_at = NOW() WHERE dedupe_key = $1",
                    [
                        dedupeKey,
                        sendError instanceof Error
                            ? sendError.message.slice(0, 500)
                            : "WAHA send failed",
                    ]
                );
                throw sendError;
            }
        }

        if (action === "set_bot_enabled") {
            await query(
                "UPDATE support_whatsapp_connection SET bot_enabled = $1, updated_at = NOW() WHERE id = $2",
                [body.enabled === true, connectionId]
            );
            return NextResponse.json(await getDashboardData());
        }

        if (action === "save_knowledge") {
            const id = String(body.id || "").trim();
            const title = String(body.title || "").trim();
            const content = String(body.content || "").trim();

            if (!title || !content) {
                return NextResponse.json(
                    { error: "Título e conteúdo são obrigatórios." },
                    { status: 400 }
                );
            }

            if (id) {
                await query(
                    "UPDATE support_knowledge SET title = $2, content = $3, enabled = true, updated_at = NOW() WHERE id = $1",
                    [id, title, content]
                );
            } else {
                await query(
                    "INSERT INTO support_knowledge (title, content, enabled) VALUES ($1, $2, true) ON CONFLICT (title) DO UPDATE SET content = EXCLUDED.content, enabled = true, updated_at = NOW()",
                    [title, content]
                );
            }

            return NextResponse.json(await getDashboardData());
        }

        if (action === "delete_knowledge") {
            await query(
                "DELETE FROM support_knowledge WHERE id = $1",
                [String(body.id || "")]
            );
            return NextResponse.json(await getDashboardData());
        }

        if (action === "dismiss_possible_handoff") {
            const { id, offer } = body;
            if (typeof id !== "string" || !/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(id) || typeof offer !== "string") {
                return NextResponse.json({ error: "Atendimento inválido." }, { status: 400 });
            }

            const result = await query(
                `WITH offered AS (
                    SELECT MAX(created_at) AS prompted_at FROM support_messages
                    WHERE conversation_id = $1 AND direction = 'outbound' AND send_status = 'sent' AND body = ANY($2::text[])
                 )
                 UPDATE support_conversations c SET possible_handoff_dismissed_at = GREATEST(c.possible_handoff_dismissed_at, offered.prompted_at)
                 FROM offered
                 WHERE c.id = $1 AND c.mode = 'ai' AND EXTRACT(EPOCH FROM offered.prompted_at)::text = $3`,
                [id, SUPPORT_HANDOFF_PROMPT_MESSAGES, offer]
            );
            if (!result.rowCount) {
                return NextResponse.json({ error: "O atendimento mudou. Atualize a lista." }, { status: 409 });
            }
            return NextResponse.json({ ok: true });
        }

        if (action === "set_conversation_mode") {
            const mode = String(body.mode || "");
            if (!["ai", "human"].includes(mode)) {
                return NextResponse.json(
                    { error: "Modo inválido." },
                    { status: 400 }
                );
            }

            const id = String(body.id || "");
            if (mode === "human" && body.lockForDay === true) {
                const result = await query(
                    `UPDATE support_conversations
                     SET ai_paused_until = GREATEST(ai_paused_until, NOW() + INTERVAL '24 hours'), updated_at = NOW()
                     WHERE id = $1 AND mode = 'human'`,
                    [id]
                );
                if (!result.rowCount) {
                    return NextResponse.json({ error: "A conversa não está mais em atendimento humano. Atualize a lista." }, { status: 409 });
                }
                return NextResponse.json(await getDashboardData());
            }

            const result = await query(
                mode === "human"
                    ? "UPDATE support_conversations SET mode = 'human', followup_state = NULL, human_started_at = NOW(), last_human_reply_at = NULL, updated_at = NOW() WHERE id = $1 AND mode <> 'human'"
                    : "UPDATE support_conversations SET mode = 'ai', followup_state = NULL, human_started_at = NULL, last_human_reply_at = NULL, ai_paused_until = NULL, handoff_prompted_at = NULL, updated_at = NOW() WHERE id = $1",
                [id]
            );
            if (body.modeOnly === true) {
                if (!result.rowCount) {
                    const current = await query("SELECT 1 FROM support_conversations WHERE id=$1 AND mode=$2", [id, mode]);
                    if (!current.rowCount) return NextResponse.json({ error: "Conversa indisponível." }, { status: 409 });
                }
                return NextResponse.json({ ok: true, mode });
            }
            return NextResponse.json(await getDashboardData());
        }

        return NextResponse.json(
            { error: "Ação inválida." },
            { status: 400 }
        );
    } catch (error) {
        console.error("[DEV_SUPPORT] POST failed:", error);

        if (
            ["connect", "reconnect", "refresh_qr"].includes(action)
        ) {
            try {
                await query(
                    "UPDATE support_whatsapp_connection SET status = 'FAILED', last_error = $1, updated_at = NOW() WHERE id = $2",
                    [
                        error instanceof Error
                            ? error.message.slice(0, 500)
                            : "Falha ao conectar o WhatsApp.",
                        connectionId,
                    ]
                );
            } catch {
                // Keep the original error.
            }
        }

        return NextResponse.json(
            {
                error:
                    error instanceof Error
                        ? error.message
                        : "Não foi possível atualizar o suporte.",
            },
            { status: 500 }
        );
    }
}
