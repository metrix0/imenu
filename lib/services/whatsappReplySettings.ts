// The non-AI bot keeps its original behavior for stores without preferences.
export const DEFAULT_WHATSAPP_REPLIES = {
    linkOnly: false,
    options: true,
    fallback: true,
    welcome: true,
    menu_link: true,
    delivery: true,
    payment: true,
    order_status_found: true,
    handoff: true,
    order_tracking: true,
    unsupported_media: true,
};

export type WhatsAppReplies = typeof DEFAULT_WHATSAPP_REPLIES;
const replyKeys = Object.keys(DEFAULT_WHATSAPP_REPLIES) as (keyof WhatsAppReplies)[];

export function readWhatsAppReplies(value: unknown): WhatsAppReplies {
    const replies = { ...DEFAULT_WHATSAPP_REPLIES };
    if (value && typeof value === "object" && !Array.isArray(value)) {
        for (const key of replyKeys) {
            const saved = (value as Record<string, unknown>)[key];
            if (typeof saved === "boolean") replies[key] = saved;
        }
    }
    return replies;
}

export function isWhatsAppReplies(value: unknown): value is WhatsAppReplies {
    return !!value && typeof value === "object" && !Array.isArray(value) &&
        Object.keys(value).length === replyKeys.length &&
        replyKeys.every(key => Object.hasOwn(value, key) && typeof (value as Record<string, unknown>)[key] === "boolean");
}

export function onlyWhatsAppMenuLink(replies: WhatsAppReplies): boolean {
    // Neither the options list nor its fallback can respond without enabled rows.
    return replies.linkOnly || !replyKeys.some(key =>
        key !== "linkOnly" && key !== "options" && key !== "fallback" && replies[key]);
}
