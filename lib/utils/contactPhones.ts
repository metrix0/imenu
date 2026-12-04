export function localContactPhone(value: unknown): string {
    let digits = String(value ?? "").replace(/\D/g, "");
    if (/^55\d{10,11}$/.test(digits)) digits = digits.slice(2);
    return /^\d{10,11}$/.test(digits) ? digits : "";
}

export function matchingContactPhones(store: unknown, owner: unknown): boolean {
    const phone = localContactPhone(store);
    return Boolean(phone && phone === localContactPhone(owner));
}

// WAHA LIDs and other non-phone identifiers must not become public store numbers.
export function connectedContactPhone(meId: unknown): string {
    const match = String(meId ?? "").match(/^\+?(55\d{10,11})(?::\d+)?(?:@(?:c\.us|s\.whatsapp\.net))?$/i);
    return match ? localContactPhone(match[1]) : "";
}
