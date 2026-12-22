import type { WhatsAppInboxMessage } from "@/lib/services/whatsappInbox";

export function orderedInboxMessages(messages: WhatsAppInboxMessage[]): WhatsAppInboxMessage[] {
    const unique = new Map(messages.map(message => [message.id, message]));
    return Array.from(unique.values()).sort((a, b) => {
        const aId = BigInt(a.id);
        const bId = BigInt(b.id);
        return aId < bId ? -1 : aId > bId ? 1 : 0;
    });
}
