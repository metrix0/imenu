import { query } from "@/lib/database/sql";
import { normalizeAutomationPhone } from "@/lib/services/automationRecipient";

export const INVALID_BLAST_PHONE_COOLDOWN_DAYS = 15;
export const INVALID_BLAST_PHONE_ERROR = "Número não existe no WhatsApp.";

export async function getRecentInvalidBlastPhones(): Promise<Set<string>> {
    const { rows } = await query<{ phone: string }>(`
        SELECT DISTINCT recipient.phone
        FROM support_blast_recipients recipient
        WHERE recipient.status = 'failed' AND recipient.error = $1
          AND recipient.attempted_at >= NOW() - ($2::int * INTERVAL '1 day')
    `, [INVALID_BLAST_PHONE_ERROR, INVALID_BLAST_PHONE_COOLDOWN_DAYS]);
    return new Set(rows.map(row => normalizeAutomationPhone(row.phone)).filter((phone): phone is string => phone !== null));
}
