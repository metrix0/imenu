import { query } from "@/lib/database/sql";
import type { WahaDownloadedMedia } from "@/lib/services/wahaClient";

export type RetainedSupportMedia = WahaDownloadedMedia & { originalBody: string };

export async function retainSupportMedia(conversationId: string, providerMessageId: string, media: WahaDownloadedMedia, originalBody: string) {
    await query(`INSERT INTO support_message_media (message_id, data, mimetype, filename, original_body, expires_at)
        SELECT id, $3, $4, $5, $6, created_at + INTERVAL '24 hours' FROM support_messages
        WHERE conversation_id=$1 AND provider_message_id=$2 AND direction='inbound'
          AND created_at > NOW() - INTERVAL '24 hours'
        ON CONFLICT (message_id) DO NOTHING`,
        [conversationId, providerMessageId, media.data, media.mimetype, media.filename.slice(0, 255), originalBody]);
}

export async function loadSupportMedia(messageId: string): Promise<RetainedSupportMedia | null> {
    const result = await query<RetainedSupportMedia>(
        `SELECT data,mimetype,filename,original_body AS "originalBody" FROM support_message_media
         WHERE message_id=$1 AND expires_at>NOW()`, [messageId]);
    return result.rows[0] ?? null;
}

export async function cleanupExpiredSupportMedia() {
    const media = await query("DELETE FROM support_message_media WHERE expires_at <= NOW()");
    await query("DELETE FROM support_ai_generation_contexts WHERE expires_at <= NOW()");
    return media.rowCount;
}
