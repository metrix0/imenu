export const SUPPORT_HANDOFF_PROMPT_MESSAGES = [
    "O suporte técnico especial pode levar algumas horas. Gostaria de continuar?",
    "Estamos fora do horário comercial. O atendimento do suporte técnico especial pode levar algumas horas. Gostaria de continuar?",
] as const;

export function supportHandoffPrompt(now = new Date()): string {
    const hour = Number(new Intl.DateTimeFormat("en-US", {
        timeZone: "America/Sao_Paulo", hour: "numeric", hourCycle: "h23",
    }).format(now));
    // Human support business hours are 09:00–18:00 every day.
    return hour >= 9 && hour < 18
        ? SUPPORT_HANDOFF_PROMPT_MESSAGES[0]
        : SUPPORT_HANDOFF_PROMPT_MESSAGES[1];
}
