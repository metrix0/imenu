import { hasIMenuPlusAccess } from "@/lib/addons/access";
import { recordPlusFeatureTrials } from "@/lib/addons/featureTrials";
import { NextRequest, NextResponse } from "next/server";

import {
    RestaurantOwnerAuthError,
    requireRestaurantOwner,
} from "@/lib/auth/restaurantOwner";
import { query } from "@/lib/database/sql";
import { isWhatsAppReplies, type WhatsAppReplies } from "@/lib/services/whatsappReplySettings";
import { withWhatsAppPairingLock } from "@/lib/services/whatsappPairingCleanup";
import { applyWhatsAppPhoneNotifications, phoneNotificationsDisabledSql } from "@/lib/services/whatsappPhoneNotifications";
import {
    buildRestaurantTemplateVariables,
    getRestaurantTemplateData,
    getWhatsAppTemplateOverrides,
    getWhatsAppBotSettings,
    mergeWhatsAppTemplates,
} from "@/lib/services/whatsappMessageTemplates";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const VARIABLE_LABELS: Record<string, string> = {
    NOME_DO_RESTAURANTE: "Nome do restaurante",
    NOME_DO_CLIENTE: "Nome do cliente",
    HORARIOS_DE_ABERTURA: "Horários de abertura",
    LINK_DO_CARDAPIO: "Link do cardápio",
    PEDIDO_MINIMO: "Pedido mínimo",
    INFORMACOES_DE_ENTREGA: "Informações de entrega",
    FORMAS_DE_PAGAMENTO: "Formas de pagamento",
    NUMERO_DO_PEDIDO: "Número do pedido",
    STATUS_DO_PEDIDO: "Status do pedido",
    LINK_DE_ACOMPANHAMENTO: "Link de acompanhamento",
};

function getRestaurantId(request: NextRequest): string {
    return request.nextUrl.searchParams.get("restaurantId")?.trim() || "";
}

function jsonError(error: unknown) {
    if (error instanceof RestaurantOwnerAuthError) {
        return NextResponse.json(
            { error: error.message },
            { status: error.status }
        );
    }

    console.error("[WHATSAPP_SETTINGS]", error);
    return NextResponse.json(
        { error: "Não foi possível atualizar as configurações do robô." },
        { status: 500 }
    );
}

type HandoffConversation = {
    chat_id: string;
    customer_name: string | null;
    handoff_phone: string | null;
    handoff_requested_at: string;
    last_owner_message_at: string | null;
};

async function listHandoffs(restaurantId: string, pendingOnly = false): Promise<HandoffConversation[]> {
    const result = await query<HandoffConversation>(
        `SELECT chat_id, customer_name, handoff_phone, handoff_requested_at,
                last_owner_message_at
         FROM whatsapp_conversations
         WHERE restaurant_id = $1
           AND handoff_requested_at >= NOW() - INTERVAL '7 days'
           ${pendingOnly ? "AND (last_owner_message_at IS NULL OR last_owner_message_at < handoff_requested_at)" : ""}
         ORDER BY handoff_requested_at DESC
         ${pendingOnly ? "" : "LIMIT 50"}`,
        [restaurantId]
    );
    return result.rows;
}

export async function GET(request: NextRequest) {
    try {
        const restaurantId = getRestaurantId(request);
        if (!restaurantId) {
            return NextResponse.json(
                { error: "restaurantId is required" },
                { status: 400 }
            );
        }

        await requireRestaurantOwner(request, restaurantId);
        if (request.nextUrl.searchParams.get("handoffsOnly") === "1") {
            const pendingOnly = request.nextUrl.searchParams.get("pendingOnly") === "1";
            return NextResponse.json({ conversations: await listHandoffs(restaurantId, pendingOnly) });
        }
        const [restaurant, { templates, replies }, conversations] = await Promise.all([
            getRestaurantTemplateData(restaurantId),
            getWhatsAppBotSettings(restaurantId),
            listHandoffs(restaurantId),
        ]);

        if (!restaurant) {
            return NextResponse.json(
                { error: "Restaurante não encontrado." },
                { status: 404 }
            );
        }

        const [access, notificationSettings] = await Promise.all([
            hasIMenuPlusAccess(restaurantId),
            query<{enabled: boolean; ai_enabled: boolean; without_recent_interaction: boolean; ready_enabled: boolean; accepted_enabled: boolean; phone_notifications_disabled: boolean}>(
                `SELECT COALESCE(s.automations->>'order_notifications_enabled','false')='true' enabled,
                        COALESCE(s.automations->>'ai_enabled','false')='true' ai_enabled,
                        COALESCE(s.automations->>'order_notifications_without_recent_interaction','false')='true' without_recent_interaction,
                        COALESCE(s.automations->>'order_notifications_ready_enabled','true')='true' ready_enabled,
                        COALESCE(s.automations->>'order_notifications_accepted_enabled','false')='true' accepted_enabled,
                        ${phoneNotificationsDisabledSql} AS phone_notifications_disabled
                 FROM restaurants r LEFT JOIN whatsapp_bot_settings s ON s.restaurant_id=r.id
                 WHERE r.id=$1`, [restaurantId]),
        ]);
        const previewVariables = buildRestaurantTemplateVariables(restaurant);
        const variables = Object.entries(previewVariables).map(([key, value]) => ({
            key,
            label: VARIABLE_LABELS[key] || key,
            token: `{{${key}}}`,
            value,
        }));

        return NextResponse.json({
            orderNotificationsEnabled: notificationSettings.rows[0]?.enabled === true,
            aiEnabled: notificationSettings.rows[0]?.ai_enabled === true,
            orderNotificationsWithoutRecentInteraction: notificationSettings.rows[0]?.without_recent_interaction === true,
            orderNotificationsReadyEnabled: notificationSettings.rows[0]?.ready_enabled !== false,
            orderNotificationsAcceptedEnabled: notificationSettings.rows[0]?.accepted_enabled === true,
            phoneNotificationsDisabled: notificationSettings.rows[0]?.phone_notifications_disabled === true,
            plus: access,
            templates,
            replies,
            variables,
            conversations,
        });
    } catch (error) {
        return jsonError(error);
    }
}

export async function PUT(request: NextRequest) {
    try {
        const restaurantId = getRestaurantId(request);
        if (!restaurantId) {
            return NextResponse.json(
                { error: "restaurantId is required" },
                { status: 400 }
            );
        }

        await requireRestaurantOwner(request, restaurantId);
        const body = await request.json();
        const overrides = getWhatsAppTemplateOverrides(body?.templates);
        if (!overrides) {
            return NextResponse.json(
                { error: "Revise as mensagens antes de salvar." },
                { status: 400 }
            );
        }

        // Empty overrides restore the defaults without deleting automation settings.
        await query(
            `
                INSERT INTO whatsapp_bot_settings (
                    restaurant_id,
                    message_templates,
                    updated_at
                )
                VALUES ($1, $2::jsonb, NOW())
                ON CONFLICT (restaurant_id)
                DO UPDATE SET
                    message_templates = EXCLUDED.message_templates,
                    updated_at = NOW()
            `,
            [restaurantId, JSON.stringify(overrides)]
        );
        return NextResponse.json({
            ok: true,
            templates: mergeWhatsAppTemplates(overrides),
        });
    } catch (error) {
        return jsonError(error);
    }
}

export async function PATCH(request: NextRequest) {
    try {
        const restaurantId = getRestaurantId(request);
        if (!restaurantId) {
            return NextResponse.json(
                { error: "restaurantId is required" },
                { status: 400 }
            );
        }

        await requireRestaurantOwner(request, restaurantId);
        const body = await request.json();
        const plusSettings = typeof body?.orderNotificationsEnabled === "boolean" || typeof body?.aiEnabled === "boolean" || typeof body?.orderNotificationsWithoutRecentInteraction === "boolean" || typeof body?.orderNotificationsReadyEnabled === "boolean" || typeof body?.orderNotificationsAcceptedEnabled === "boolean";
        const phoneSetting = typeof body?.phoneNotificationsDisabled === "boolean";
        const replySetting = body?.replies !== undefined;
        if (replySetting && !isWhatsAppReplies(body.replies)) {
            return NextResponse.json({ error: "Revise as respostas automáticas." }, { status: 400 });
        }
        if (plusSettings || phoneSetting || replySetting) {
            if (plusSettings && !(await hasIMenuPlusAccess(restaurantId))) return NextResponse.json({error:"Recurso exclusivo do iMenu Plus."},{status:402});
            const settings: Record<string, boolean | WhatsAppReplies> = {};
            if (replySetting) settings.bot_replies = body.replies;
            if (typeof body.orderNotificationsEnabled === "boolean") settings.order_notifications_enabled = body.orderNotificationsEnabled;
            if (typeof body.aiEnabled === "boolean") settings.ai_enabled = body.aiEnabled;
            if (typeof body.orderNotificationsWithoutRecentInteraction === "boolean") settings.order_notifications_without_recent_interaction = body.orderNotificationsWithoutRecentInteraction;
            if (typeof body.orderNotificationsReadyEnabled === "boolean") settings.order_notifications_ready_enabled = body.orderNotificationsReadyEnabled;
            if (typeof body.orderNotificationsAcceptedEnabled === "boolean") settings.order_notifications_accepted_enabled = body.orderNotificationsAcceptedEnabled;
            if (phoneSetting) settings.phone_notifications_disabled = body.phoneNotificationsDisabled;
            const sql = `INSERT INTO whatsapp_bot_settings (restaurant_id,message_templates,automations,updated_at)
                VALUES ($1,'{}'::jsonb,$2::jsonb,NOW())
                ON CONFLICT (restaurant_id) DO UPDATE SET automations=COALESCE(whatsapp_bot_settings.automations,'{}'::jsonb) ||
                EXCLUDED.automations,updated_at=NOW()`;
            const params = [restaurantId, JSON.stringify(settings)];
            if (phoneSetting) {
                await withWhatsAppPairingLock(restaurantId, async (client) => {
                    await client.query(sql, params);
                    await applyWhatsAppPhoneNotifications(restaurantId, client);
                });
            } else await query(sql, params);
            if (settings.ai_enabled === true) await recordPlusFeatureTrials(restaurantId, ["whatsapp_ai"]);
            return NextResponse.json({ok:true});
        }
        const chatId = typeof body?.chatId === "string" ? body.chatId.trim() : "";
        if (!chatId) {
            return NextResponse.json(
                { error: "Conversa inválida." },
                { status: 400 }
            );
        }

        const result = await query(
            `
                UPDATE whatsapp_conversations
                SET mode = 'bot', human_until = NULL, updated_at = NOW()
                WHERE restaurant_id = $1
                  AND chat_id = $2
                  AND mode = 'human'
                RETURNING chat_id
            `,
            [restaurantId, chatId]
        );

        if (!result.rowCount) {
            return NextResponse.json(
                { error: "Conversa não encontrada." },
                { status: 404 }
            );
        }

        console.info("[WHATSAPP_AUTOMATION] bot_resumed", { restaurantId });
        return NextResponse.json({ ok: true });
    } catch (error) {
        return jsonError(error);
    }
}

