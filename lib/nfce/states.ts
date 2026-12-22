// The first two digits of the IBGE municipality code identify the issuing UF.
export const fiscalStates = {
    "11": "RO", "12": "AC", "13": "AM", "14": "RR", "15": "PA", "16": "AP", "17": "TO",
    "21": "MA", "22": "PI", "23": "CE", "24": "RN", "25": "PB", "26": "PE", "27": "AL", "28": "SE", "29": "BA",
    "31": "MG", "32": "ES", "33": "RJ", "35": "SP", "41": "PR", "42": "SC", "43": "RS",
    "50": "MS", "51": "MT", "52": "GO", "53": "DF",
} as const;
export type FiscalState = typeof fiscalStates[keyof typeof fiscalStates];

export function fiscalState(cityCode: string): FiscalState | undefined {
    if (!/^\d{7}$/.test(cityCode)) return undefined;
    return fiscalStates[cityCode.slice(0, 2) as keyof typeof fiscalStates];
}

const registrationLengths: Record<FiscalState, number[]> = {
    AC: [13], AL: [9], AM: [9], AP: [9], BA: [8, 9], CE: [9], DF: [13], ES: [9], GO: [9],
    MA: [9], MG: [13], MS: [9], MT: [11], PA: [9], PB: [9], PE: [9, 14], PI: [9], PR: [10],
    RJ: [8], RN: [9, 10], RO: [9, 14], RR: [9], RS: [10], SC: [9], SE: [9], SP: [12], TO: [9, 11],
};

// Check form completeness only. SEFAZ validates the registration itself.
export function completeRegistration(cityCode: string, ie: string) {
    const uf = fiscalState(cityCode);
    return !!uf && /^\d+$/.test(ie) && registrationLengths[uf].includes(ie.length);
}
