import { checkWahaPhoneExists } from "@/lib/services/wahaClient";
import { isSupportContactExcluded } from "@/lib/services/supportExclusions";

export function normalizeAutomationPhone(value: unknown): string | null {
    const raw = String(value ?? "").trim();
    let digits = raw.replace(/\D/g, "");
    const international = raw.startsWith("+") || digits.startsWith("0055");
    if (digits.startsWith("0055")) digits = digits.slice(2);
    if (digits.startsWith("055") && digits.length >= 13) digits = digits.slice(1);

    // Validate the subscriber number as well as its length, including local DDD 55.
    const national = /^[1-9]\d(?:[2-9]\d{7}|9\d{8})$/;
    if (digits.startsWith("55") && national.test(digits.slice(2))) {
        return digits;
    }
    if (!international && national.test(digits)) {
        return `55${digits}`;
    }
    return null;
}

export type AutomationContact = { owner_phone?: string | null; store_phone?: string | null };

export function automationPhones(contact: AutomationContact | null | undefined, coolingDown?: ReadonlySet<string>): string[] {
    return [...new Set([contact?.owner_phone, contact?.store_phone]
        .map(normalizeAutomationPhone).filter((phone): phone is string => phone !== null && !coolingDown?.has(phone)))];
}

// A negative existence result is the only reason to try another valid number.
// Transport errors and blacklist exclusions are not permission to bypass the owner.
export async function resolveAutomationRecipient(session: string, contact: AutomationContact, coolingDown?: ReadonlySet<string>) {
    for (const phone of automationPhones(contact)) {
        if (await isSupportContactExcluded({ phone })) throw new Error("Contato bloqueado.");
        if (coolingDown?.has(phone)) continue;
        const result = await checkWahaPhoneExists(session, phone);
        if (!result.numberExists) continue;
        const chatId = result.chatId || phone + "@c.us";
        if (await isSupportContactExcluded({ phone, chatId })) throw new Error("Contato bloqueado.");
        return { phone, chatId };
    }
    return null;
}
