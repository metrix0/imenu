// Store and responsible phone numbers use local Brazilian digits in restaurants.
export function normalizeContactPhone(value: unknown): string | null {
    let digits = String(value ?? "").replace(/\D/g, "");
    if (/^0055\d{10,11}$/.test(digits)) digits = digits.slice(4);
    else if (/^55\d{10,11}$/.test(digits)) digits = digits.slice(2);
    return /^\d{10,11}$/.test(digits) ? digits : null;
}

export function effectiveOwnerPhone(restaurantPhone: unknown, accountPhone: unknown): string | null {
    return normalizeContactPhone(restaurantPhone) || normalizeContactPhone(accountPhone);
}

export type ContactPhones = { storeWhatsapp: string | null; ownerPhone: string | null };

export function ownerPhoneIssue(contact: ContactPhones): "missing" | "same" | null {
    const store = normalizeContactPhone(contact.storeWhatsapp);
    if (!store) return null;
    const owner = normalizeContactPhone(contact.ownerPhone);
    return !owner ? "missing" : store === owner ? "same" : null;
}

export function connectedWhatsAppPhone(meId: unknown): string | null {
    // A LID is not a telephone number; do not publish it as the store contact.
    const match = String(meId ?? "").match(/^\+?(55\d{10,11})(?::\d+)?(?:@(?:c\.us|s\.whatsapp\.net))?$/i);
    return match ? normalizeContactPhone(match[1]) : null;
}

export function formatContactPhone(value: string | null): string {
    const digits = normalizeContactPhone(value) || String(value ?? "").replace(/\D/g, "").slice(0, 11);
    if (!digits) return "";
    if (digits.length <= 2) return `(${digits}`;
    if (digits.length <= 7) return `(${digits.slice(0, 2)}) ${digits.slice(2)}`;
    const cut = digits.length === 10 ? 6 : 7;
    return `(${digits.slice(0, 2)}) ${digits.slice(2, cut)}-${digits.slice(cut)}`;
}
