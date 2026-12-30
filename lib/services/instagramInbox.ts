import { query, withTransaction } from "@/lib/database/sql";
import { hasIMenuPlusAccess } from "@/lib/addons/access";
import {
    decryptInstagramToken, encryptInstagramToken, getInstagramParticipant, instagramChatId, instagramMessageIdentity,
    InstagramInboxError, isInstagramId, sendInstagramDirect, setInstagramSubscription,
} from "@/lib/api/instagram";
import type { WhatsAppInboxConnectionState, WhatsAppInboxContact, WhatsAppInboxMessage } from "./whatsappInbox";

type Chat = { restaurantId: string; chatId: string };
type Connection = { restaurant_id: string; account_id: string; username: string; encrypted_token: string; expires_at: string | null };

const currentConnection = "encrypted_token IS NOT NULL AND (expires_at IS NULL OR expires_at > NOW())";
const unreadSql = "COALESCE(inbound.id > c.read_through, false)";
export const instagramContactsSql = `
    SELECT c.chat_id, COALESCE(c.name, c.username, 'Instagram') AS name, NULL::text AS phone,
        true AS human, false AS blacklisted, ${unreadSql} AS unread, false AS awaiting_handoff,
        last.created_at AS last_at, last.id::text AS last_message_id, last.body AS last_message, last.has_media
    FROM instagram_conversations c
    JOIN LATERAL (
        SELECT id, created_at, body, has_media FROM instagram_messages
        WHERE restaurant_id = c.restaurant_id AND chat_id = c.chat_id AND send_status <> 'pending'
          AND created_at > NOW() - INTERVAL '60 days'
        ORDER BY id DESC LIMIT 1
    ) last ON true
    LEFT JOIN LATERAL (
        SELECT id FROM instagram_messages WHERE restaurant_id = c.restaurant_id AND chat_id = c.chat_id
          AND actor = 'customer' AND created_at > NOW() - INTERVAL '60 days'
        ORDER BY id DESC LIMIT 1
    ) inbound ON true
`;

export const instagramListSql = `${instagramContactsSql}
    WHERE c.restaurant_id = $1 AND (c.inbox_archived_through IS NULL OR last.id > c.inbox_archived_through)
      AND (NOT $2::boolean OR ${unreadSql})
      AND ($3 = '' OR COALESCE(c.name, '') ILIKE '%' || $3 || '%'
          OR COALESCE(c.username, '') ILIKE '%' || $3 || '%')`;

export async function getInstagramInboxConnection(restaurantId: string, chatId?: string) {
    const { rows: [connection] } = await query<{ connected: boolean; username: string }>(
        `SELECT (${currentConnection}) AS connected, username FROM instagram_connections
         WHERE restaurant_id = $1 AND ($2::text IS NULL OR account_id = split_part($2, ':', 2))`,
        [restaurantId, chatId ?? null],
    );
    if (!connection) return undefined;
    const connectionState: WhatsAppInboxConnectionState = connection.connected ? "connected" : "disconnected";
    return { ...connection, connectionState };
}

export async function connectInstagramInbox(restaurantId: string, account: { id: string; username: string; businessId: string }, token: string, expiresIn?: number) {
    await withTransaction(async client => {
        await client.query("SELECT pg_advisory_xact_lock(hashtextextended($1, 0))", ["instagram:" + restaurantId]);
        const { rows: [previous] } = await client.query<Connection & { connected: boolean }>(
            `SELECT *, (${currentConnection}) AS connected FROM instagram_connections WHERE restaurant_id = $1`, [restaurantId]);
        if (previous?.connected && previous.account_id !== account.id) {
            throw new InstagramInboxError("Desconecte a conta atual antes de conectar outra.", 409);
        }
        await client.query("DELETE FROM instagram_connections WHERE account_id = $1 AND restaurant_id <> $2 AND NOT (" + currentConnection + ")", [account.id, restaurantId]);
        const { rows: [other] } = await client.query(
            "SELECT restaurant_id FROM instagram_connections WHERE account_id = $1 AND restaurant_id <> $2", [account.id, restaurantId]);
        if (other) throw new InstagramInboxError("Esta conta do Instagram já está vinculada a outra loja.", 409);
        await client.query(
            `INSERT INTO instagram_connections (restaurant_id, account_id, username, business_id, encrypted_token, expires_at)
             VALUES ($1, $2, $3, $4, $5, $6)
             ON CONFLICT (restaurant_id) DO UPDATE SET account_id = EXCLUDED.account_id, username = EXCLUDED.username,
                 business_id = EXCLUDED.business_id, encrypted_token = EXCLUDED.encrypted_token, expires_at = EXCLUDED.expires_at`,
            [restaurantId, account.id, account.username, account.businessId, encryptInstagramToken(token),
                expiresIn && expiresIn > 0 ? new Date(Date.now() + expiresIn * 1000) : null]);
        await setInstagramSubscription(account.id, token, true);
    });
}

export async function disconnectInstagramInbox(restaurantId: string) {
    await withTransaction(async client => {
        await client.query("SELECT pg_advisory_xact_lock(hashtextextended($1, 0))", ["instagram:" + restaurantId]);
        const { rows: [connection] } = await client.query<{ account_id: string; encrypted_token: string | null }>(
            "SELECT * FROM instagram_connections WHERE restaurant_id = $1", [restaurantId]);
        if (!connection) return;
        if (connection.encrypted_token) {
            try {
                await setInstagramSubscription(connection.account_id, decryptInstagramToken(connection.encrypted_token), false);
            } catch (error) {
                if (!(error instanceof InstagramInboxError && error.status === 401)) throw error;
            }
        }
        await client.query("DELETE FROM instagram_connections WHERE restaurant_id = $1", [restaurantId]);
    });
}

export async function getInstagramInboxThread({ restaurantId, chatId }: Chat, before: string | null) {
    const [contact, history] = await Promise.all([
        query<WhatsAppInboxContact>(`${instagramContactsSql} WHERE c.restaurant_id = $1 AND c.chat_id = $2`, [restaurantId, chatId]),
        query<WhatsAppInboxMessage>(
            `SELECT id::text, actor, body, has_media, media_name, media_type, send_status, created_at, request_id
             FROM instagram_messages WHERE restaurant_id = $1 AND chat_id = $2 AND ($3::bigint IS NULL OR id < $3)
               AND (send_status <> 'pending' OR created_at < NOW() - INTERVAL '90 seconds')
               AND created_at > NOW() - INTERVAL '60 days'
             ORDER BY instagram_messages.id DESC LIMIT 41`, [restaurantId, chatId, before]),
    ]);
    return { conversation: contact.rows[0] ?? null, messages: history.rows.slice(0, 40).reverse().map(message =>
        ({ ...message, send_status: message.send_status === "sent" ? "sent" as const : "unconfirmed" as const })), hasOlder: history.rows.length > 40 };
}

export async function markInstagramInboxRead({ restaurantId, chatId }: Chat, through: string) {
    await query(
        `UPDATE instagram_conversations SET read_through = GREATEST(read_through, $3::bigint)
         WHERE restaurant_id = $1 AND chat_id = $2 AND EXISTS (
             SELECT 1 FROM instagram_messages WHERE restaurant_id = $1 AND chat_id = $2 AND id = $3)`,
        [restaurantId, chatId, through]);
}

export async function cleanupInstagramInbox() {
    await query(`DELETE FROM instagram_media WHERE message_id IN (
        SELECT id FROM instagram_messages WHERE created_at <= NOW() - INTERVAL '3 days')`);
    await query("DELETE FROM instagram_messages WHERE created_at <= NOW() - INTERVAL '60 days'");
    await query(`DELETE FROM instagram_conversations c WHERE NOT EXISTS (
        SELECT 1 FROM instagram_messages m WHERE m.restaurant_id = c.restaurant_id AND m.chat_id = c.chat_id)`);
}

function attachmentUrl(value: unknown) {
    if (typeof value !== "string") return null;
    try {
        const url = new URL(value);
        if (url.protocol === "https:" && !url.username && !url.password && !url.port &&
            /(^|\.)(fbcdn\.net|cdninstagram\.com|fbsbx\.com|instagram\.com)$/.test(url.hostname)) return url.href;
    } catch { /* Invalid URL. */ }
    return null;
}

async function cacheInstagramMedia(restaurantId: string, id: string, url: string) {
    try {
        const response = await fetch(url, { redirect: "error", signal: AbortSignal.timeout(12000), cache: "no-store" });
        if (!response.ok || !response.body || Number(response.headers.get("content-length")) > 8 * 1024 * 1024) return;
        const reader = response.body.getReader();
        const chunks: Uint8Array[] = [];
        let size = 0;
        try {
            while (true) {
                const { done, value } = await reader.read();
                if (done) break;
                size += value.length;
                if (size > 8 * 1024 * 1024) return;
                chunks.push(value);
            }
        } finally { await reader.cancel().catch(() => {}); }
        const mime = (response.headers.get("content-type") || "application/octet-stream").split(";")[0].trim().toLowerCase();
        await query(
            `UPDATE instagram_media SET data = $3, mime = $4 WHERE restaurant_id = $1 AND message_id = $2
             AND EXISTS (SELECT 1 FROM instagram_messages WHERE id = $2 AND created_at > NOW() - INTERVAL '3 days')`,
            [restaurantId, id, Buffer.concat(chunks), mime]);
        await query("UPDATE instagram_messages SET media_type = $3 WHERE restaurant_id = $1 AND id = $2", [restaurantId, id, mime]);
    } catch { /* Keep the attachment available for a later download attempt. */ }
}

export async function getInstagramInboxMedia(restaurantId: string, id: string) {
    const get = () => query<{ data: Buffer | null; mime: string | null; source_url: string; media_name: string; expired: boolean }>(
        `SELECT a.data, a.mime, a.source_url, m.media_name, m.created_at <= NOW() - INTERVAL '3 days' AS expired
         FROM instagram_media a JOIN instagram_messages m ON m.id = a.message_id AND m.restaurant_id = a.restaurant_id
         WHERE a.restaurant_id = $1 AND a.message_id = $2`, [restaurantId, id]);
    let media = (await get()).rows[0];
    if (!media) return null;
    if (media.expired) throw new InstagramInboxError("Anexo expirado.", 410);
    if (!media.data && attachmentUrl(media.source_url)) {
        await cacheInstagramMedia(restaurantId, id, media.source_url);
        media = (await get()).rows[0];
    }
    return media?.data ? { data: media.data, mimetype: media.mime || "application/octet-stream", filename: media.media_name || "anexo" } : null;
}

type MessagingEvent = {
    sender?: { id?: string }; recipient?: { id?: string }; timestamp?: number;
    message?: { mid?: string; text?: string; is_echo?: boolean; is_deleted?: boolean; attachments?: { type?: string; payload?: { url?: string } }[] };
};

export async function recordInstagramInboxEvent(accountId: string, event: MessagingEvent, after: (work: () => Promise<void>) => void) {
    const message = event.message;
    const sender = event.sender?.id;
    const recipient = event.recipient?.id;
    if (!message?.mid || typeof message.mid !== "string" || message.mid.length > 500 || !isInstagramId(sender) || !isInstagramId(recipient)) return;
    const echo = sender === accountId;
    if ((!echo && recipient !== accountId) || (echo && recipient === accountId)) return;
    const participant = echo ? recipient : sender;
    const chatId = instagramChatId(accountId, participant);
    const { rows: [connection] } = await query<Connection>(
        `SELECT * FROM instagram_connections WHERE account_id = $1 AND ${currentConnection}`, [accountId]);
    if (!connection || !(await hasIMenuPlusAccess(connection.restaurant_id))) return;
    const identity = instagramMessageIdentity(message.mid);
    if (message.is_deleted) {
        await query(`DELETE FROM instagram_messages WHERE restaurant_id = $1 AND chat_id = $2
            AND (provider_message_id = ANY($3::text[]) OR EXISTS (
                SELECT 1 FROM unnest($3::text[]) AS alias
                WHERE left(provider_message_id, length(alias) + 12) = alias || ':attachment:'))`,
            [connection.restaurant_id, chatId, identity.aliases]);
        return;
    }
    const text = typeof message.text === "string" ? message.text.slice(0, 16384) : "";
    const attachments = Array.isArray(message.attachments) ? message.attachments : [];
    if (!text && !attachments.length) return;
    const parts = attachments.length ? attachments.map((attachment, index) => {
        const url = attachmentUrl(attachment?.payload?.url);
        const mediaName = attachment?.type === "image" ? "Imagem" : attachment?.type === "audio" ? "Áudio" : attachment?.type === "video" ? "Vídeo" : "Anexo";
        const suffix = index ? ":attachment:" + index : "";
        return { providerId: identity.canonical + suffix, aliases: identity.aliases.map(id => id + suffix),
            body: (index ? "" : text) || (url ? "" : mediaName), url, mediaName };
    }) : [{ providerId: identity.canonical, aliases: identity.aliases, body: text, url: null, mediaName: null }];
    const restaurantId = connection.restaurant_id;
    const saved = await withTransaction(async client => {
        await client.query("SELECT pg_advisory_xact_lock(hashtextextended($1, 0))", ["instagram-message:" + identity.canonical]);
        const { rows: [active] } = await client.query("SELECT restaurant_id FROM instagram_connections WHERE restaurant_id = $1 AND account_id = $2 AND " + currentConnection + " FOR SHARE", [restaurantId, accountId]);
        if (!active) return [];
        await client.query(
            `INSERT INTO instagram_conversations (restaurant_id, chat_id, account_id, participant_id)
             VALUES ($1, $2, $3, $4) ON CONFLICT DO NOTHING`, [restaurantId, chatId, accountId, participant]);
        const result: { id: string; url: string | null }[] = [];
        const createdAt = typeof event.timestamp === "number" && Number.isFinite(event.timestamp) && event.timestamp > 0 && event.timestamp <= Date.now() + 60_000 ? new Date(event.timestamp) : new Date();
        for (const part of parts) {
            const { rows: [row] } = await client.query<{ id: string }>(
                `INSERT INTO instagram_messages (restaurant_id, chat_id, provider_message_id, actor, body, has_media, media_name, created_at)
                 SELECT $1, $2, $3, $4, $5, $6, $7, $8
                 WHERE NOT EXISTS (
                     SELECT 1 FROM instagram_messages WHERE restaurant_id = $1 AND chat_id = $2 AND provider_message_id = ANY($9::text[])
                 )
                 ON CONFLICT (restaurant_id, chat_id, provider_message_id) DO NOTHING RETURNING id::text`,
                [restaurantId, chatId, part.providerId, echo ? "human" : "customer", part.body, Boolean(part.url), part.url ? part.mediaName : null, createdAt, part.aliases]);
            if (!row) continue;
            if (part.url) await client.query("INSERT INTO instagram_media (restaurant_id, message_id, source_url) VALUES ($1, $2, $3)", [restaurantId, row.id, part.url]);
            result.push({ id: row.id, url: part.url });
        }
        return result;
    });
    if (!saved.length) return;
    after(async () => { await Promise.allSettled([
        (async () => {
            const { rows: [contact] } = await query<{ username: string | null }>("SELECT username FROM instagram_conversations WHERE restaurant_id = $1 AND chat_id = $2", [restaurantId, chatId]);
            if (contact?.username) return;
            const profile = await getInstagramParticipant(decryptInstagramToken(connection.encrypted_token), participant);
            await query("UPDATE instagram_conversations SET name = $3, username = $4 WHERE restaurant_id = $1 AND chat_id = $2",
                [restaurantId, chatId, profile.name?.slice(0, 200) || null, profile.username?.slice(0, 200) || null]);
        })(),
        ...saved.map(media => media.url ? cacheInstagramMedia(restaurantId, media.id, media.url) : Promise.resolve()),
    ]); });
}

export async function sendInstagramInboxMessage({ restaurantId, chatId }: Chat, requestId: string, body: string) {
    const { rows: [connection] } = await query<Connection & { participant_id: string }>(
        `SELECT a.*, c.participant_id FROM instagram_connections a JOIN instagram_conversations c
           ON c.restaurant_id = a.restaurant_id AND c.account_id = a.account_id
         WHERE a.restaurant_id = $1 AND c.chat_id = $2 AND a.encrypted_token IS NOT NULL
           AND (a.expires_at IS NULL OR a.expires_at > NOW())`, [restaurantId, chatId]);
    if (!connection) throw new InstagramInboxError("O Instagram está desconectado.", 409);
    const { rows: [pending] } = await query<{ id: string }>(
        `INSERT INTO instagram_messages (restaurant_id, chat_id, request_id, actor, body, send_status)
         VALUES ($1, $2, $3, 'human', $4, 'pending') ON CONFLICT (restaurant_id, request_id) DO NOTHING RETURNING id::text`,
        [restaurantId, chatId, requestId, body]);
    if (!pending) {
        const { rows: [existing] } = await query<{ send_status: string }>(
            "SELECT send_status FROM instagram_messages WHERE restaurant_id = $1 AND chat_id = $2 AND request_id = $3",
            [restaurantId, chatId, requestId]);
        if (existing?.send_status === "sent") return;
        throw new InstagramInboxError("O envio não foi confirmado. Confira a conversa antes de tentar novamente.", 409);
    }
    try {
        const providerId = await sendInstagramDirect(decryptInstagramToken(connection.encrypted_token), connection.account_id, connection.participant_id, body);
        const identity = instagramMessageIdentity(providerId);
        await withTransaction(async client => {
            await client.query("SELECT pg_advisory_xact_lock(hashtextextended($1, 0))", ["instagram-message:" + identity.canonical]);
            await client.query(`DELETE FROM instagram_messages
                WHERE restaurant_id = $1 AND chat_id = $2 AND provider_message_id = ANY($3::text[])
                  AND id <> $4 AND request_id IS NULL AND actor = 'human'`, [restaurantId, chatId, identity.aliases, pending.id]);
            await client.query("UPDATE instagram_messages SET provider_message_id = $2, send_status = 'sent' WHERE id = $1", [pending.id, identity.canonical]);
        });
    } catch (error) {
        await query("UPDATE instagram_messages SET send_status = 'unconfirmed' WHERE id = $1", [pending.id]);
        if (error instanceof InstagramInboxError && error.status === 401) {
            await query("UPDATE instagram_connections SET encrypted_token = NULL WHERE restaurant_id = $1 AND encrypted_token = $2", [restaurantId, connection.encrypted_token]);
        }
        throw error;
    }
}
