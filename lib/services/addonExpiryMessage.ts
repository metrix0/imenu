import { IA_PLUS, getIMenuPlusExpiryFeatures } from "@/lib/addons/products";

export type ReminderProducts = { pix: string[]; card: string[] };

export function buildExpiryMessage(products: ReminderProducts, usedFeatures: readonly string[] = []): string {
    const pix = products.pix.includes(IA_PLUS.key);
    const card = products.card.includes(IA_PLUS.key);
    if (!pix && !card) return "";

    const { benefits, bonuses } = getIMenuPlusExpiryFeatures();
    const paymentNotice = pix && card
        ? "A renovação via Pix ou cartão cancelado não será automática."
        : pix
            ? "A renovação via Pix não é automática."
            : "Sua assinatura no cartão foi cancelada e não será renovada automaticamente.";

    const used = new Set(usedFeatures);
    const featureLine = ({ id, title }: { id: string; title: string }) =>
        `• ${title}${used.has(id) ? " 🟢 *EM USO*" : ""}`;
    const opening = pix && !card
        ? `Olá! 👋 Seu *${IA_PLUS.name}* vence amanhã, e a renovação via Pix não é automática.`
        : `Olá! 👋 Seu *${IA_PLUS.name}* vence amanhã. ${paymentNotice}`;

    return [
        opening,
        "",
        "Ao não renovar, você perderá acesso a:",
        "",
        "*Recursos principais:*",
        ...benefits.map(featureLine),
        "",
        `*${bonuses.length} Bônus:*`,
        ...bonuses.map(featureLine),
        "",
        "👑 Lembre-se: com o atendimento exclusivo, você pode solicitar melhorias, integrações e novas funcionalidades!",
        "",
        "🧡 Continue aproveitando seus benefícios:",
        pix ? "https://imenuapp.com.br/painel/planos?checkout=renew" : "https://imenuapp.com.br/painel/planos",
        "",
        "Estamos à disposição!",
    ].join("\n");
}

export const CARD_RENEWAL_FAILURE_MESSAGE = [
    "Olá! Tudo bem? 😊",
    "",
    "O pagamento da renovação do seu *iMenu Plus* não foi concluído e seus benefícios estão temporariamente suspensos.",
    "",
    "Você pode regularizar o pagamento na aba iMenu Plus do seu painel:",
    "imenuapp.com.br/painel/planos",
    "",
    "Precisa de ajuda? Estamos à disposição!",
].join("\n");

export const CARD_RENEWAL_PENDING_MESSAGE = [
    "Olá! Tudo bem? 😊",
    "",
    "O pagamento da renovação do seu *iMenu Plus* ainda está pendente. Seus benefícios serão suspensos à meia-noite caso o pagamento não seja confirmado.",
    "",
    "Você pode regularizar o pagamento na aba iMenu Plus do seu painel:",
    "imenuapp.com.br/painel/planos",
    "",
    "Precisa de ajuda? Estamos à disposição!",
].join("\n");

export function buildCardRenewalGraceMessage(accessUntil: string | Date): string {
    const lastDay = new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit", year: "numeric" }).format(new Date((typeof accessUntil === "string" ? Date.parse(accessUntil) : accessUntil.getTime()) - 1));
    return [
        "Olá! Tudo bem? 😊", "",
        "O pagamento da renovação do seu *iMenu Plus* não foi concluído.",
        `Seus benefícios continuam disponíveis até o fim do dia *${lastDay}*. Após essa data, serão suspensos se o pagamento não for confirmado.`,
        "", "Você pode regularizar o pagamento na aba iMenu Plus do seu painel:",
        "imenuapp.com.br/painel/planos", "", "Precisa de ajuda? Estamos à disposição!",
    ].join("\n");
}
