import type { WhatsAppInboxMessage } from "@/lib/services/whatsappInbox";
import { orderedInboxMessages } from "./inboxMessageHistory";

const message = (id: string, body = "Olá"): WhatsAppInboxMessage => ({
    id, body, actor: "customer", has_media: false, media_name: null, send_status: "sent",
    created_at: "2026-12-22T17:57:00Z",
});

test("repairs cached duplicates and orders IDs numerically without dropping separate equal-text DMs", () => {
    const incoming = [message("10"), message("7"), message("8"), message("9")];
    let history = [...incoming, ...incoming];
    for (let refresh = 0; refresh < 10; refresh++) {
        history = orderedInboxMessages([...history, ...incoming]);
    }
    expect(history.map(item => item.id)).toEqual(["7", "8", "9", "10"]);
    expect(history.map(item => item.body)).toEqual(["Olá", "Olá", "Olá", "Olá"]);
});

test("keeps the latest persisted version when paginated histories overlap", () => {
    const old = message("9007199254740992", "Original");
    const updated = { ...old, body: "Updated" };
    expect(orderedInboxMessages([message("9007199254740993"), old, updated])).toEqual([updated, message("9007199254740993")]);
});
