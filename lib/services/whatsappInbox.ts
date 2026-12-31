import { isRestaurantContactExcluded, normalizeWhatsAppBlacklistPhone, restaurantChatBlacklistSql, restaurantBlacklistMatchSql, updateWhatsAppBlacklist } from "./whatsappBlacklist";
import { query, withTransaction } from "@/lib/database/sql";
import { hasIMenuPlusAccess } from "@/lib/addons/access";
import { normalizeCustomerPhone } from "@/lib/services/crmRules";
import { instagramContactsSql, instagramListSql } from "./instagramInbox";
import {
    getWahaMessageMedia,
    resolveWahaChatPhone,
    sendWahaAttachment,
    sendWahaText,
    type WahaDownloadedMedia,
} from "@/lib/services/wahaClient";

export class WhatsAppInboxError extends Error {
    constructor(message: string, readonly status = 400) {
        super(message);
    }
}

export const WHATSAPP_INBOX_PAGE_SIZE = 40;
export const WHATSAPP_CONVERSATIONS_PAGE_SIZE = 30;
export const WHATSAPP_INBOX_MAX_OFFSET = 10000;

export type WhatsAppInboxConnectionState = "connected" | "disconnected" | "not_connected";

export type WhatsAppInboxMessage = {
    id: string;
    actor: "customer" | "automation" | "human";
    body: string;
    has_media: boolean;
    media_name: string | null;
    media_type?: string | null;
    send_status: "sent" | "unconfirmed";
    request_id?: string | null;
    created_at: string;
};

export type WhatsAppInboxContact = {
    chat_id: string;
    name: string | null;
    phone: string | null;
    human: boolean;
    blacklisted: boolean;
    unread: boolean;
    awaiting_handoff: boolean;
    last_at: string;
    last_message_id: string;
    last_message: string | null;
    has_media: boolean;
};

type Chat = { restaurantId: string; chatId: string };
type InboxEvent = Chat & {
    sessionName: string;
    providerId: string;
    actor: WhatsAppInboxMessage["actor"];
    customerName: string | null;
    body: string;
    hasMedia: boolean;
    mediaName: string | null;
};

export function isWhatsAppInboxChatId(chatId: string) {
    return /^\d{6,20}@(c\.us|lid)$/.test(chatId);
}

const phoneSql = "COALESCE(c.inbox_phone, public.crm_phone(c.handoff_phone), CASE WHEN c.chat_id LIKE '%@c.us' THEN public.crm_phone(split_part(c.chat_id, '@', 1)) END)";
const blacklistSql = `(${restaurantBlacklistMatchSql("c.restaurant_id", "c.inbox_phone", "c.chat_id")} OR ${restaurantBlacklistMatchSql("c.restaurant_id", "c.handoff_phone", "c.chat_id")})`;
const unreadSql = "COALESCE(inbound.id > COALESCE(c.inbox_read_through, 0), false)";
// WAHA echoes API sends before the human send can reconcile its provider ID.
// Temporarily defer newer automation echoes in that chat; never delete or guess their identity.
const visibleInboxMessageSql = `m.send_status <> 'pending' AND NOT (
        m.actor = 'automation' AND EXISTS (
            SELECT 1 FROM whatsapp_messages pending
            WHERE pending.restaurant_id = m.restaurant_id AND pending.chat_id = m.chat_id
              AND pending.session_name = m.session_name AND pending.actor = 'human'
              AND pending.send_status = 'pending' AND pending.id < m.id
              AND pending.created_at > NOW() - INTERVAL '90 seconds'
        )
    )`;
const contactsSql = `
    SELECT c.chat_id, COALESCE(customer.name, c.customer_name) AS name, ${phoneSql} AS phone,
        ((c.mode = 'human' AND (c.human_until IS NULL OR c.human_until > NOW())) OR ${blacklistSql}) AS human,
        ${blacklistSql} AS blacklisted,
        ${unreadSql} AS unread,
        COALESCE(c.handoff_requested_at >= NOW() - INTERVAL '7 days'
            AND (c.last_owner_message_at IS NULL OR c.last_owner_message_at < c.handoff_requested_at), false) AS awaiting_handoff,
        COALESCE(last.created_at, c.last_inbound_at, c.last_owner_message_at, c.created_at) AS last_at,
        COALESCE(last.id, 0)::text AS last_message_id, last.body AS last_message, COALESCE(last.has_media, false) AS has_media
    FROM whatsapp_conversations c
    LEFT JOIN customers customer ON customer.restaurant_id = c.restaurant_id AND customer.phone = ${phoneSql}
    LEFT JOIN LATERAL (
        SELECT id, body, has_media, created_at FROM whatsapp_messages m
        WHERE m.restaurant_id = c.restaurant_id AND m.chat_id = c.chat_id AND ${visibleInboxMessageSql}
          AND created_at > NOW() - INTERVAL '60 days'
        ORDER BY id DESC LIMIT 1
    ) last ON true
    LEFT JOIN LATERAL (
        SELECT id FROM whatsapp_messages
        WHERE restaurant_id = c.restaurant_id AND chat_id = c.chat_id AND actor = 'customer'
          AND created_at > NOW() - INTERVAL '60 days'
        ORDER BY id DESC LIMIT 1
    ) inbound ON true
`;

export async function getWhatsAppInboxConnection(restaurantId: string) {
    const { rows: [connection] } = await query<{ session_name: string; desired_state: "connected" | "disconnected"; connected: boolean; previously_connected: boolean }>(
        `SELECT session_name, desired_state, desired_state = 'connected' AND status = 'WORKING' AS connected,
            last_connected_at IS NOT NULL AS previously_connected
         FROM whatsapp_connections WHERE restaurant_id = $1`,
        [restaurantId],
    );
    if (!connection) return undefined;
    const connectionState: WhatsAppInboxConnectionState = connection.connected
        ? "connected"
        : connection.previously_connected && connection.desired_state === "connected" ? "disconnected" : "not_connected";
    return { ...connection, connectionState };
}

export async function listWhatsAppInbox(restaurantId: string, search: string, unread: boolean, offset: number, limit = WHATSAPP_CONVERSATIONS_PAGE_SIZE, includeInstagram = false) {
    const term = search.trim().slice(0, 100).replace(/[\\%_]/g, "\\$&");
    const digits = /^[+()\d .-]+$/.test(search.trim()) ? search.replace(/\D/g, "").slice(0, 20) : "";
    const whatsappListSql = `${contactsSql}
        WHERE c.restaurant_id = $1 AND c.chat_id ~ '^[0-9]{6,20}@(c[.]us|lid)$'
          AND (c.inbox_archived_through IS NULL OR last.id > c.inbox_archived_through)
          AND (NOT $2::boolean OR ${unreadSql})
          AND ($3 = '' OR COALESCE(customer.name, c.customer_name, '') ILIKE '%' || $3 || '%'
               OR ($4 <> '' AND ${phoneSql} LIKE '%' || $4 || '%'))`;
    const listSql = includeInstagram
        ? `SELECT * FROM (${whatsappListSql} UNION ALL ${instagramListSql}) contacts ORDER BY last_at DESC, chat_id`
        : `${whatsappListSql} ORDER BY last_at DESC, c.chat_id`;
    const { rows } = await query<WhatsAppInboxContact>(
        `${listSql} LIMIT $6 OFFSET $5`,
        [restaurantId, unread, term, digits, offset, limit + 1],
    );
    return { conversations: rows.slice(0, limit), hasMore: rows.length > limit && offset + limit <= WHATSAPP_INBOX_MAX_OFFSET };
}

export async function findWhatsAppInboxChatForOrder(restaurantId: string, orderId: string) {
    const { rows: [result] } = await query<{ chat_id: string }>(
        `SELECT c.chat_id FROM orders o
         JOIN whatsapp_conversations c ON c.restaurant_id = o.restaurant_id
         WHERE o.id = $2 AND o.restaurant_id = $1
           AND (c.chat_id = o.whatsapp_chat_id OR (o.whatsapp_chat_id IS NULL AND ${phoneSql} = public.crm_phone(o.customer_phone)))
         ORDER BY (c.chat_id IS NOT DISTINCT FROM o.whatsapp_chat_id) DESC,
           GREATEST(c.last_inbound_at, c.last_owner_message_at, c.created_at) DESC
         LIMIT 1`,
        [restaurantId, orderId],
    );
    return result?.chat_id ?? null;
}

export async function findWhatsAppInboxChatForPhone(restaurantId: string, value: string) {
    const phone = normalizeCustomerPhone(value);
    if (!phone) throw new WhatsAppInboxError("Telefone inválido.");
    const { rows: [result] } = await query<{ chat_id: string }>(
        `SELECT c.chat_id FROM whatsapp_conversations c
         WHERE c.restaurant_id = $1 AND ${phoneSql} = $2
           AND c.chat_id ~ '^[0-9]{6,20}@(c[.]us|lid)$'
         ORDER BY GREATEST(c.last_inbound_at, c.last_owner_message_at, c.created_at) DESC, c.chat_id
         LIMIT 1`,
        [restaurantId, phone],
    );
    return result?.chat_id ?? null;
}

export async function getWhatsAppInboxThread({ restaurantId, chatId }: Chat, before: string | null) {
    const [contact, history] = await Promise.all([
        query<WhatsAppInboxContact>(
            `${contactsSql} WHERE c.restaurant_id = $1 AND c.chat_id = $2`, [restaurantId, chatId],
        ),
        query<WhatsAppInboxMessage>(
            `SELECT id::text, actor, body, has_media, media_name, media_type, send_status, created_at, request_id
             FROM whatsapp_messages m WHERE restaurant_id = $1 AND chat_id = $2
               AND ($3::bigint IS NULL OR m.id < $3) AND ${visibleInboxMessageSql}
               AND m.created_at > NOW() - INTERVAL '60 days'
             ORDER BY m.id DESC LIMIT ${WHATSAPP_INBOX_PAGE_SIZE + 1}`,
            [restaurantId, chatId, before],
        ),
    ]);
    return {
        conversation: contact.rows[0] ?? null,
        messages: history.rows.slice(0, WHATSAPP_INBOX_PAGE_SIZE).reverse(),
        hasOlder: history.rows.length > WHATSAPP_INBOX_PAGE_SIZE,
    };
}

export async function recordWhatsAppInboxMessage(event: InboxEvent) {
    if (!isWhatsAppInboxChatId(event.chatId) || (!event.body && !event.hasMedia)) return null;
    const phone = event.chatId.endsWith("@c.us") ? normalizeCustomerPhone(event.chatId.split("@")[0]) : null;
    return withTransaction(async (client) => {
        if (!(await hasIMenuPlusAccess(event.restaurantId, client))) return null;
        const { rows: [conversation] } = await client.query<{ inbox_phone: string | null }>(
            `INSERT INTO whatsapp_conversations (restaurant_id, chat_id, mode, inbox_phone, customer_name)
             VALUES ($1, $2, 'bot', $3, $4)
             ON CONFLICT (restaurant_id, chat_id) DO UPDATE SET
                inbox_phone = COALESCE(whatsapp_conversations.inbox_phone, EXCLUDED.inbox_phone),
                customer_name = COALESCE(EXCLUDED.customer_name, whatsapp_conversations.customer_name)
             RETURNING inbox_phone`,
            [event.restaurantId, event.chatId, phone, event.customerName?.slice(0, 200) || null],
        );
        const { rows: [message] } = await client.query<{ id: string }>(
            `INSERT INTO whatsapp_messages
                 (restaurant_id, chat_id, session_name, provider_message_id, actor, body, has_media, media_name)
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
             ON CONFLICT (restaurant_id, chat_id, provider_message_id) DO NOTHING
             RETURNING id::text`,
            [event.restaurantId, event.chatId, event.sessionName, event.providerId, event.actor,
                event.body.slice(0, 16384), event.hasMedia, event.mediaName?.slice(0, 255) || null],
        );
        return message ? { id: message.id, resolvePhone: !conversation.inbox_phone && event.chatId.endsWith("@lid") } : null;
    });
}

async function cacheWhatsAppInboxMedia(restaurantId: string, id: string, media: WahaDownloadedMedia) {
    await query(
        "UPDATE whatsapp_messages SET media_data = $3, media_type = $4, media_name = $5 WHERE restaurant_id = $1 AND id = $2 AND media_data IS NULL AND created_at > NOW() - INTERVAL '3 days'",
        [restaurantId, id, media.data, media.mimetype, media.filename.slice(0, 255)],
    );
}

export async function enrichWhatsAppInboxMessage(event: InboxEvent, saved: { id: string; resolvePhone: boolean }) {
    const work = [];
    if (saved.resolvePhone) {
        work.push((async () => {
            const phone = normalizeCustomerPhone(await resolveWahaChatPhone(event.sessionName, event.chatId));
            if (phone) await query(
                "UPDATE whatsapp_conversations SET inbox_phone = $3 WHERE restaurant_id = $1 AND chat_id = $2 AND inbox_phone IS NULL",
                [event.restaurantId, event.chatId, phone],
            );
        })());
    }
    if (event.hasMedia) {
        work.push((async () => {
            const media = await getWahaMessageMedia(event.sessionName, event.chatId, event.providerId);
            if (media) await cacheWhatsAppInboxMedia(event.restaurantId, saved.id, media);
        })());
    }
    const results = await Promise.allSettled(work);
    if (results.some((result) => result.status === "rejected")) {
        console.warn("[WHATSAPP_INBOX] Could not enrich a message", { restaurantId: event.restaurantId });
    }
}

export async function getWhatsAppInboxMedia(restaurantId: string, id: string, cachedOnly = false) {
    const { rows: [message] } = await query<{
        session_name: string; chat_id: string; provider_message_id: string | null;
        media_data: Buffer | null; media_type: string | null; media_name: string | null; current_session: string | null;
        expires_at: Date; expired: boolean;
    }>(
        `SELECT m.session_name, m.chat_id, m.provider_message_id,
                CASE WHEN m.created_at > NOW() - INTERVAL '3 days' THEN m.media_data END AS media_data,
                m.media_type, m.media_name, m.created_at + INTERVAL '3 days' AS expires_at,
                m.created_at <= NOW() - INTERVAL '3 days' AS expired, c.session_name AS current_session
         FROM whatsapp_messages m LEFT JOIN whatsapp_connections c ON c.restaurant_id = m.restaurant_id
         WHERE m.restaurant_id = $1 AND m.id = $2 AND m.has_media AND m.send_status <> 'pending'`,
        [restaurantId, id],
    );
    if (!message) return null;
    if (message.expired || message.expires_at.getTime() <= Date.now()) throw new WhatsAppInboxError("Anexo expirado.", 410);
    if (message.media_data) return {
        data: message.media_data, mimetype: message.media_type || "application/octet-stream", filename: message.media_name || "anexo",
    };
    if (cachedOnly || !message.provider_message_id || message.session_name !== message.current_session) return null;
    const media = await getWahaMessageMedia(message.session_name, message.chat_id, message.provider_message_id).catch(() => null);
    if (message.expires_at.getTime() <= Date.now()) throw new WhatsAppInboxError("Anexo expirado.", 410);
    if (media) await cacheWhatsAppInboxMedia(restaurantId, id, media);
    return media;
}

// Match the displayed message for individual archives so a racing message stays visible.
// Bulk archives use the same visibility rules across every page, independent of filters.
export async function archiveInbox(restaurantId: string, includeInstagram: boolean, target?: { chatId: string; through: string }) {
    const channels = includeInstagram ? ["whatsapp", "instagram"] : ["whatsapp"];
    await withTransaction(async client => {
        for (const channel of channels) {
            const instagram = channel === "instagram";
            if (target && target.chatId.startsWith("ig:") !== instagram) continue;
            const contacts = instagram ? instagramContactsSql : contactsSql;
            const result = await client.query(
                `UPDATE ${channel}_conversations dest SET inbox_archived_through = src.last_message_id::bigint
                 FROM (${contacts} WHERE c.restaurant_id = $1
                     ${instagram ? "" : "AND c.chat_id ~ '^[0-9]{6,20}@(c[.]us|lid)$'"}
                     ${target ? "AND c.chat_id = $2" : ""}) src
                 WHERE dest.restaurant_id = $1 AND dest.chat_id = src.chat_id
                   ${target ? "AND src.last_message_id = $3" : ""}
                   AND COALESCE(dest.inbox_archived_through, -1) < src.last_message_id::bigint`,
                target ? [restaurantId, target.chatId, target.through] : [restaurantId],
            );
            if (target && !result.rowCount) throw new WhatsAppInboxError("A conversa mudou. Confira a última mensagem.", 409);
        }
    });
}

export async function markWhatsAppInboxRead({ restaurantId, chatId }: Chat, through: string) {
    await query(
        `UPDATE whatsapp_conversations c SET inbox_read_through = m.id
         FROM whatsapp_messages m WHERE c.restaurant_id = $1 AND c.chat_id = $2
           AND m.restaurant_id = c.restaurant_id AND m.chat_id = c.chat_id AND m.id = $3
           AND m.send_status <> 'pending' AND m.id > COALESCE(c.inbox_read_through, 0)`,
        [restaurantId, chatId, through],
    );
}

export async function setWhatsAppInboxHuman({ restaurantId, chatId }: Chat, human: boolean) {
    if (!human && await isRestaurantContactExcluded(restaurantId, chatId)) throw new WhatsAppInboxError("Retome as automações deste número antes de devolver a conversa ao robô.", 409);
    const result = await query(
        `UPDATE whatsapp_conversations SET mode = $3, human_until = NULL, updated_at = NOW()
         WHERE restaurant_id = $1 AND chat_id = $2 AND ($3 = 'human' OR mode = 'human')`,
        [restaurantId, chatId, human ? "human" : "bot"],
    );
    if (!result.rowCount && human) throw new WhatsAppInboxError("Conversa não encontrada.", 404);
}

export async function setWhatsAppInboxBlacklist(restaurantId: string, blocked: boolean, input: { phone?: unknown; chatId?: unknown }) {
    let phone: string | null = null;
    if (typeof input.chatId === "string" && isWhatsAppInboxChatId(input.chatId)) {
        const chatId = input.chatId;
        const { rows: [contact] } = await query<{ phone: string | null }>(
            `SELECT ${phoneSql} AS phone FROM whatsapp_conversations c WHERE c.restaurant_id=$1 AND c.chat_id=$2`, [restaurantId, chatId]
        );
        if (!contact) throw new WhatsAppInboxError("Conversa não encontrada.", 404);
        phone = normalizeWhatsAppBlacklistPhone(contact.phone || "");
        if (!phone) {
            const connection = await getWhatsAppInboxConnection(restaurantId);
            if (connection?.connected) phone = normalizeWhatsAppBlacklistPhone(await resolveWahaChatPhone(connection.session_name, chatId) || "");
            if (phone) await query("UPDATE whatsapp_conversations SET inbox_phone=$3 WHERE restaurant_id=$1 AND chat_id=$2", [restaurantId, chatId, phone]);
        }
    } else if (typeof input.phone === "string") {
        phone = normalizeWhatsAppBlacklistPhone(input.phone);
    }
    if (!phone) throw new WhatsAppInboxError("Informe um número de WhatsApp válido com DDD.");
    return updateWhatsAppBlacklist(restaurantId, phone, blocked);
}

function getProviderId(value: unknown) {
    if (!value || typeof value !== "object" || !("id" in value)) return null;
    return typeof value.id === "string" && value.id ? value.id : null;
}

export async function sendWhatsAppInboxMessage({ restaurantId, chatId }: Chat, requestId: string, body: string, file?: File) {
    const connection = await getWhatsAppInboxConnection(restaurantId);
    if (!connection?.connected) throw new WhatsAppInboxError("O WhatsApp está desconectado.", 409);
    const media = file && {
        data: Buffer.from(await file.arrayBuffer()),
        mimetype: file.type || "application/octet-stream",
        filename: file.name.slice(0, 255),
    };
    const pending = await withTransaction(async (client) => {
        const { rows: [chat] } = await client.query<{ human: boolean }>(
            `SELECT (mode = 'human' AND (human_until IS NULL OR human_until > NOW())) OR ${restaurantChatBlacklistSql("$1", "$2::text")} AS human
             FROM whatsapp_conversations WHERE restaurant_id = $1 AND chat_id = $2 FOR UPDATE`,
            [restaurantId, chatId],
        );
        if (!chat?.human) throw new WhatsAppInboxError("Assuma a conversa para enviar mensagens.", 409);
        const { rows: [message] } = await client.query<{ id: string }>(
            `INSERT INTO whatsapp_messages
                (restaurant_id, chat_id, session_name, request_id, actor, body, has_media, media_name, media_type, media_data, send_status)
             VALUES ($1, $2, $3, $4, 'human', $5, $6, $7, $8, $9, 'pending')
             ON CONFLICT (restaurant_id, request_id) DO NOTHING RETURNING id::text`,
            [restaurantId, chatId, connection.session_name, requestId, body, Boolean(media),
                media?.filename ?? null, media?.mimetype ?? null, media?.data ?? null],
        );
        return message;
    });
    if (!pending) {
        const { rows: [existing] } = await query<{ send_status: string }>(
            "SELECT send_status FROM whatsapp_messages WHERE restaurant_id = $1 AND chat_id = $2 AND request_id = $3",
            [restaurantId, chatId, requestId],
        );
        if (existing?.send_status === "sent") return;
        throw new WhatsAppInboxError("O envio ainda não foi confirmado. Confira o histórico antes de tentar novamente.", 409);
    }
    try {
        const result = media
            ? await sendWahaAttachment(connection.session_name, chatId, media, body)
            : await sendWahaText(connection.session_name, chatId, body);
        const providerId = getProviderId(result);
        await withTransaction(async (client) => {
            await client.query(
                "SELECT chat_id FROM whatsapp_conversations WHERE restaurant_id = $1 AND chat_id = $2 FOR UPDATE",
                [restaurantId, chatId],
            );
            if (providerId) await client.query(
                `DELETE FROM whatsapp_messages WHERE restaurant_id = $1 AND chat_id = $2
                   AND provider_message_id = $3 AND actor = 'automation'`,
                [restaurantId, chatId, providerId],
            );
            await client.query(
                `UPDATE whatsapp_messages SET provider_message_id = $4, send_status = 'sent'
                 WHERE restaurant_id = $1 AND chat_id = $2 AND id = $3`,
                [restaurantId, chatId, pending.id, providerId],
            );
            await client.query(
                "UPDATE whatsapp_conversations SET last_owner_message_at = NOW(), updated_at = NOW() WHERE restaurant_id = $1 AND chat_id = $2",
                [restaurantId, chatId],
            );
        });
    } catch {
        await query("UPDATE whatsapp_messages SET send_status = 'unconfirmed' WHERE id = $1 AND send_status = 'pending'", [pending.id]);
        throw new WhatsAppInboxError("O envio não foi confirmado. Confira a conversa antes de tentar novamente.", 502);
    }
}
