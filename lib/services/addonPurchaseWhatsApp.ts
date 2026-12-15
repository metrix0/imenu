import { IA_PLUS, IA_PLUS_BENEFITS, IA_PLUS_BONUSES } from "@/lib/addons/products";
import { automationPhones, resolveAutomationRecipient } from "@/lib/services/automationRecipient";
import { query } from "@/lib/database/sql";
import {
    sendWahaText,
} from "@/lib/services/wahaClient";

type AddonPurchaseRow = {
    restaurant_id: string;
    product_key: "ia_plus" | "qr_code_mesa";
    owner_phone: string | null;
    store_whatsapp: string | null;
    successful_payments: number;
    current_payment_confirmed: boolean;
};

type SupportConnectionRow = {
    session_name: string;
};

const purchaseBenefitLabels: Record<string, string> = {
    marketing: "📢 Automações de Marketing WhatsApp",
    sales: "📈 Vendas IA: mais faturamento em 1 clique",
    assistant: "✨ Assistente IA para melhorar seu cardápio",
    whatsapp_ai: "🤖 Robô WhatsApp com IA para receber pedidos",
    nfce: "🧾 Emissão ilimitada de notas fiscais",
    conversas: "💬 Inbox Omnichannel",
    dark_menu: "🎨 Cardápio com Tema Escuro e Customização de Cores",
};

const purchaseBonusLabels: Record<string, string> = {
    automatic_upsell: "Upsells automáticos",
    menu_media: "Múltiplas fotos e vídeos no cardápio",
    order_notifications: "Atualizações de pedidos pelo WhatsApp",
    menu_pdf: "Cardápio em PDF",
    menu_watermark: "Remoção da marca d’água",
    exclusive_support: "Atendimento exclusivo",
};

// The catalog owns feature membership; these labels only adapt the welcome copy.
function formatPurchaseFeatures(
    features: readonly { id: string; title: string }[],
    labels: Record<string, string>
): string[] {
    const order = Object.keys(labels);
    const rank = (id: string) => order.indexOf(id) === -1 ? order.length : order.indexOf(id);
    return [...features]
        .sort((a, b) => rank(a.id) - rank(b.id))
        .map(({ id, title }) => labels[id] ?? title);
}

const ADDON_PURCHASE_MESSAGES: Record<AddonPurchaseRow["product_key"], string> = {
    ia_plus: [
        "Oi! Tudo bem? Sou a Ellen, do iMenu! 🍔",
        "",
        `Seja bem-vindo ao *${IA_PLUS.name}!* Muito obrigada pela confiança! 🧡`,
        "",
        "Agora você tem acesso a ferramentas exclusivas para automatizar seu restaurante e aumentar seu faturamento:",
        "",
        ...formatPurchaseFeatures(IA_PLUS_BENEFITS, purchaseBenefitLabels),
        "",
        `*E ainda ganha ${IA_PLUS_BONUSES.length} bônus:*`,
        "",
        ...IA_PLUS_BONUSES.map(({ id, title }) => `- ${purchaseBonusLabels[id] ?? title}`),
        "",
        "🚀 Como assinante Plus, você também pode solicitar novas funcionalidades e integrações diretamente por aqui, com entrega em até 3 dias úteis!",
        "",
        "Conte com a nossa equipe para aproveitar ao máximo seu plano e fazer seu restaurante crescer! 🧡",
    ].join("\n"),
    qr_code_mesa: [
        "Oi! Tudo bem? Sou a Ellen, do iMenu 🍔",
        "",
        "Vi que você acabou de adquirir o *iMenu QR Code*! Muito obrigado pela confiança! 💙",
        "",
        "Seu QR Code já está liberado e pronto para usar. Você pode imprimir e colocar nas mesas, balcão, embalagens ou onde preferir para levar seus clientes direto ao cardápio. 📲",
        "",
        "Se precisar de ajuda para configurar ou usar, pode chamar por aqui! 🚀",
    ].join("\n"),
};

export async function sendAddonPurchaseWhatsApp(input: {
    addonId: string;
    paymentId: string;
}): Promise<void> {
    const dedupeKey = `support:addon-purchase:${input.addonId}`;
    let claimed = false;

    try {
        const addonResult = await query<AddonPurchaseRow>(
            `
                SELECT
                    addon.restaurant_id,
                    addon.product_key,
                    owner.raw_user_meta_data->>'phone' AS owner_phone,
                    restaurant.store_whatsapp,
                    (
                        SELECT COUNT(*)::int
                        FROM public.restaurant_addon_payments AS payment
                        WHERE payment.addon_id = addon.id
                          AND (
                                payment.paid_at IS NOT NULL
                                OR UPPER(COALESCE(payment.status, '')) IN (
                                    'APPROVED',
                                    'CONFIRMED',
                                    'RECEIVED',
                                    'COMPLETED'
                                )
                              )
                    ) AS successful_payments,
                    EXISTS (
                        SELECT 1
                        FROM public.restaurant_addon_payments AS payment
                        WHERE payment.addon_id = addon.id
                          AND payment.asaas_payment_id = $2
                          AND (
                                payment.paid_at IS NOT NULL
                                OR UPPER(COALESCE(payment.status, '')) IN (
                                    'APPROVED',
                                    'CONFIRMED',
                                    'RECEIVED',
                                    'COMPLETED'
                                )
                              )
                    ) AS current_payment_confirmed
                FROM public.restaurant_addons AS addon
                JOIN public.restaurants AS restaurant
                  ON restaurant.id = addon.restaurant_id
                LEFT JOIN auth.users AS owner
                  ON owner.id = restaurant.user_id
                WHERE addon.id = $1
                  AND addon.product_key = 'ia_plus'
                LIMIT 1
            `,
            [input.addonId, input.paymentId]
        );

        const addon = addonResult.rows[0];
        if (
            !addon ||
            !addon.current_payment_confirmed ||
            Number(addon.successful_payments) !== 1
        ) {
            return;
        }
        const contact = { owner_phone: addon.owner_phone, store_phone: addon.store_whatsapp };
        const phones = automationPhones(contact);
        if (!phones.length) {
            console.warn("[ADDON_PURCHASE_WHATSAPP] Telefone não encontrado:", {
                addonId: input.addonId,
            });
            return;
        }

        const chatId = phones[0] + "@c.us";
        const claim = await query(
            `
                INSERT INTO public.whatsapp_outbound_messages (
                    dedupe_key,
                    restaurant_id,
                    chat_id,
                    message_type,
                    status,
                    updated_at,
                    context
                )
                VALUES ($1, $2, $3, 'text', 'sending', NOW(), jsonb_build_object('message', $4::text))
                ON CONFLICT (dedupe_key) DO NOTHING
                RETURNING dedupe_key
            `,
            [dedupeKey, addon.restaurant_id, chatId, ADDON_PURCHASE_MESSAGES[addon.product_key]]
        );

        if (claim.rowCount === 0) return;
        claimed = true;

        const support = await query<SupportConnectionRow>(
            "SELECT session_name FROM public.support_whatsapp_connection WHERE id = 'default' AND desired_state = 'connected' AND status = 'WORKING' LIMIT 1"
        );
        const sessionName = support.rows[0]?.session_name;
        if (!sessionName) {
            throw new Error("WhatsApp principal não está conectado.");
        }

        const resolvedChatId = (await resolveAutomationRecipient(sessionName, contact))?.chatId;
        if (!resolvedChatId) {
            throw new Error("Número não existe no WhatsApp.");
        }
        await sendWahaText(
            sessionName,
            resolvedChatId,
            ADDON_PURCHASE_MESSAGES[addon.product_key]
        );

        await query(
            "UPDATE public.whatsapp_outbound_messages SET chat_id = $2, status = 'sent', last_error = NULL, updated_at = NOW() WHERE dedupe_key = $1",
            [dedupeKey, resolvedChatId]
        );
    } catch (error) {
        const message =
            error instanceof Error ? error.message.slice(0, 500) : "Falha ao enviar pelo WAHA";

        if (claimed) {
            await query(
                "UPDATE public.whatsapp_outbound_messages SET status = 'failed', last_error = $2, updated_at = NOW() WHERE dedupe_key = $1",
                [dedupeKey, message]
            ).catch(() => undefined);
        }

        console.error("[ADDON_PURCHASE_WHATSAPP] Falha no envio:", error);
    }
}
