// Shared mechanics; callers retain their own storage and business rules.
export const WHATSAPP_HISTORY_LIMIT = 30;
export const WHATSAPP_REPLY_DEBOUNCE_MS = 1_500;
export function waitForWhatsAppReplyWindow(): Promise<void> {
    return new Promise(resolve => setTimeout(resolve, WHATSAPP_REPLY_DEBOUNCE_MS));
}
export async function isLatestWhatsAppInbound(messageId: string, readLatest: () => Promise<string | null | undefined>): Promise<boolean> {
    return (await readLatest()) === messageId;
}
export function deduplicateWhatsAppReply(value: string): string {
    const text = value.trim();
    if (text.length < 20) return text;
    for (const separator of ["", "\n", "\n\n", " "]) {
        const size = (text.length - separator.length) / 2;
        if (!Number.isInteger(size) || size < 10) continue;
        const first = text.slice(0, size).trim();
        if (first === text.slice(size + separator.length).trim() && text.slice(size, size + separator.length) === separator) return first;
    }
    return text;
}
