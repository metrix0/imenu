import { isRestaurantContactExcluded, restaurantChatBlacklistSql } from "@/lib/services/whatsappBlacklist";
import { isHumanHandoffActive } from "@/lib/services/whatsappHandoff";
import { isLatestWhatsAppInbound, waitForWhatsAppReplyWindow, WHATSAPP_HISTORY_LIMIT } from "@/lib/services/whatsappConversationEngine";
import { WHATSAPP_AI_FAILURE, retryWhatsAppInternalStep, WhatsAppInternalStepError } from "@/lib/services/whatsappAiRuntime";
import { describeOpenAiFailure } from "@/lib/services/openAiAlerts";
import { recordAiRequestFailure } from "@/lib/dev/health";
import { hasIMenuPlusAccess } from "@/lib/addons/access";
import { isAutomatedWhatsAppText, isAutomatedRestaurantWhatsAppText } from "@/lib/services/whatsappLoopProtection";
import { handleOrderNotificationReply } from "@/lib/services/whatsappNotification";
import { getCrmReply } from "@/lib/services/crmAutomations";
import { isCrmOptOut, normalizeCrmCommand } from "@/lib/services/crmRules";
import { DEFAULT_WHATSAPP_REPLIES, onlyWhatsAppMenuLink, type WhatsAppReplies } from "@/lib/services/whatsappReplySettings";
import { query, withAdvisoryLock, withTransaction } from "@/lib/database/sql";
import { sendOwnerPush } from "@/lib/push/server";
import {
    buildDeliveryDetails,
    buildRestaurantTemplateVariables,
    DEFAULT_WHATSAPP_MESSAGE_TEMPLATES,
    getRestaurantTemplateData,
    getWhatsAppBotSettings,
    renderWhatsAppTemplate,
    type WhatsAppMessageTemplates,
    type WhatsAppTemplateVariables,
} from "@/lib/services/whatsappMessageTemplates";
import {
    sendWahaList,
    sendWahaPoll,
    sendWahaText,
    isWahaHttpErrorStatus,
    isWahaListRejected473,
    findWahaSentTextSince,
    getWahaRecentTextHistory,
    resolveWahaChatPhone,
    startWahaTyping,
    stopWahaTyping,
    WahaPollVotesUnavailableError,
    type WahaListRow,
    type WahaTextHistoryMessage,
} from "@/lib/services/wahaClient";

type ConversationRow = {
    mode: "bot" | "human" | "storm";
    human_until: string | null;
    last_inbound_at: string | null;
    customer_name: string | null;
};

type OrderStatusRow = {
    id: string;
    display_id: number | null;
    status: string;
    is_delivery: boolean | string | null;
    customer_name: string | null;
    created_at: string;
    delivery_eta: string | Date | null;
};

type BotFlow =
    | "menu_link"
    | "order_status"
    | "delivery"
    | "payment"
    | "handoff";

type ConversationState = "human" | "storm" | "welcome" | "continue";

type PreparedConversation = {
    state: ConversationState;
    customerName: string | null;
};

const HUMAN_HANDOFF_MINUTES = 30;
const BOT_SESSION_MINUTES = 30;
const CHAT_SEND_LIMIT_PER_MINUTE = 10;
const RESTAURANT_SEND_LIMIT_PER_5_MINUTES = 100;
const FALLBACK_COOLDOWN_SECONDS = 30;
const FALLBACK_SUSPEND_COUNT_5_MINUTES = 3;
const LIST_FAILURE_LIMIT_5_MINUTES = 3;
const STORM_QUIET_SECONDS = 60;
const INBOUND_MAX_AGE_MS = 5 * 60_000;
const INBOUND_FUTURE_SKEW_MS = 2 * 60_000;

export function isRecentWahaMessage(timestamp: unknown, now = Date.now()): boolean {
    if (typeof timestamp !== "number" && (typeof timestamp !== "string" || !timestamp.trim())) return false;
    const numeric = Number(timestamp);
    if (!Number.isFinite(numeric) || numeric <= 0) return false;
    const millis = numeric < 10_000_000_000 ? numeric * 1000 : numeric;
    return millis >= now - INBOUND_MAX_AGE_MS && millis <= now + INBOUND_FUTURE_SKEW_MS;
}
const ORDER_PHONE_REQUEST_TEXT = "Não encontrei um pedido pelo número deste WhatsApp. Envie o telefone com DDD usado no pedido (ex.: 11999999999).";
const ORDER_PHONE_RETRY_TEXT = "Não encontrei um pedido recente para esse telefone. Envie outro telefone com DDD ou escolha *Falar com atendente*.";
const ORDER_PHONE_RETRY_ONLY = "Não encontrei um pedido recente para esse telefone. Envie outro telefone com DDD.";
const ORDER_PHONE_RETRY_TYPED = "Não encontrei um pedido recente para esse telefone. Envie outro telefone com DDD ou digite *atendente*.";
const ORDER_PHONE_PROMPTS = [ORDER_PHONE_REQUEST_TEXT, ORDER_PHONE_RETRY_TEXT, ORDER_PHONE_RETRY_ONLY, ORDER_PHONE_RETRY_TYPED];
function orderPhoneRetry(replies: WhatsAppReplies) {
    if (!replies.handoff) return ORDER_PHONE_RETRY_ONLY;
    return replies.options ? ORDER_PHONE_RETRY_TEXT : ORDER_PHONE_RETRY_TYPED;
}
// WAHA can accept a send after our HTTP request times out. Check its history
// a bounded number of times instead of retrying or claiming delivery failed.
const OUTBOUND_CONFIRMATION_DELAYS_MS = [0, 1_500, 2_500, 3_500, 4_500];

const MENU_ROWS: (WahaListRow & { rowId: BotFlow })[] = [
    { title: "Ver o cardápio", rowId: "menu_link" },
    { title: "Meu pedido está chegando?", rowId: "order_status" },
    { title: "Entrega e retirada", rowId: "delivery" },
    { title: "Formas de pagamento", rowId: "payment" },
    { title: "Falar com atendente", rowId: "handoff" },
];

function numberedMenu(rows: WahaListRow[]) {
    return rows.map((row, index) => `${index + 1}. ${row.title}`).join("\n");
}

function flowEnabled(flow: BotFlow, replies: WhatsAppReplies) {
    return replies[flow === "order_status" ? "order_status_found" : flow];
}

const FLOW_BY_TEXT = new Map<string, BotFlow>([
    ["menu_link", "menu_link"],
    ["ver o cardapio", "menu_link"],
    ["cardapio", "menu_link"],
    ["fazer pedido", "menu_link"],
    ["quero pedir", "menu_link"],
    ["order status", "order_status"],
    ["order_status", "order_status"],
    ["meu pedido esta chegando", "order_status"],
    ["onde esta meu pedido", "order_status"],
    ["onde esta o meu pedido", "order_status"],
    ["meu pedido", "order_status"],
    ["status do pedido", "order_status"],
    ["acompanhar pedido", "order_status"],
    ["delivery", "delivery"],
    ["entrega e retirada", "delivery"],
    ["entrega", "delivery"],
    ["retirada", "delivery"],
    ["payment", "payment"],
    ["formas de pagamento", "payment"],
    ["forma de pagamento", "payment"],
    ["pagamento", "payment"],
    ["pagamentos", "payment"],
    ["handoff", "handoff"],
    ["falar com atendente", "handoff"],
    ["atendente", "handoff"],
    ["falar com uma pessoa", "handoff"],
]);

function normalize(value: unknown): string {
    return normalizeCrmCommand(String(value ?? ""));
}

function isExplicitCrmRequest(body: string): boolean {
    return isCrmOptOut(body) || ["crm offer", "crm_offer", "quero a promocao", "receber promocao"].includes(normalize(body));
}

function isExplicitMainMenuRequest(value: unknown): boolean {
    return ["menu", "opcoes", "opcao", "ajuda", "inicio"].includes(
        normalize(value)
    );
}

function shouldSendOnlyLink(state: ConversationState, body: string) {
    if (isCrmOptOut(body)) return false;
    return state === "welcome" || isExplicitMainMenuRequest(body) || detectFlow(body, []) === "menu_link" ||
        /^(?:(?:quero|gostaria de|pode|poderia) )?(?:me )?(?:manda|mandar|envia|enviar|ver|receber)? ?(?:o )?(?:cardapio|link(?: do cardapio)?)(?: por favor)?$/.test(normalize(body));
}

function isComandaMessage(value: unknown): boolean {
    return normalize(value).includes("comanda imenu");
}

function getComandaOrderId(value: unknown): string | null {
    const match = String(value ?? "").match(
        /c[oó]digo\s+imenu:\s*([0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12})/i
    );
    return match?.[1] || null;
}

function getConversationTimestamp(value: string | null | undefined): number | null {
    if (!value) return null;
    const timestamp = new Date(value).getTime();
    return Number.isFinite(timestamp) ? timestamp : null;
}

function isConversationWithOwner(conversation: ConversationRow | null): boolean {
    return isHumanHandoffActive(conversation);
}

function hasSessionExpired(conversation: ConversationRow | null): boolean {
    const lastInbound = getConversationTimestamp(conversation?.last_inbound_at);
    return (
        lastInbound === null ||
        Date.now() - lastInbound >= BOT_SESSION_MINUTES * 60_000
    );
}

async function getConversation(
    restaurantId: string,
    chatId: string
): Promise<ConversationRow | null> {
    const result = await query<ConversationRow>(
        `
            SELECT mode, human_until, last_inbound_at, customer_name
            FROM whatsapp_conversations
            WHERE restaurant_id = $1 AND chat_id = $2
            LIMIT 1
        `,
        [restaurantId, chatId]
    );
    return result.rows[0] || null;
}

async function canBotRespond(restaurantId: string, chatId: string): Promise<boolean> {
    if (await isRestaurantContactExcluded(restaurantId, chatId, null, "bot")) return false;
    const conversation = await getConversation(restaurantId, chatId);
    return (
        conversation?.mode !== "storm" &&
        !isConversationWithOwner(conversation)
    );
}

async function prepareConversation(
    restaurantId: string,
    chatId: string,
    customerName: string | null
): Promise<PreparedConversation> {
    return withTransaction(async (client) => {
        const previousResult = await client.query<ConversationRow>(
            `
                SELECT mode, human_until, last_inbound_at, customer_name
                FROM whatsapp_conversations
                WHERE restaurant_id = $1 AND chat_id = $2
                LIMIT 1
            `,
            [restaurantId, chatId]
        );
        const previous = previousResult.rows[0] || null;
        const humanActive = isConversationWithOwner(previous);
        const shouldWelcome = !previous || (!humanActive && hasSessionExpired(previous));

        const touched = await client.query<ConversationRow>(
            `
                INSERT INTO whatsapp_conversations (
                    restaurant_id,
                    chat_id,
                    mode,
                    customer_name,
                    last_inbound_at,
                    updated_at
                )
                VALUES ($1, $2, 'bot', NULLIF($3, ''), NOW(), NOW())
                ON CONFLICT (restaurant_id, chat_id)
                DO UPDATE SET
                    last_inbound_at = NOW(),
                    customer_name = COALESCE(
                        NULLIF(EXCLUDED.customer_name, ''),
                        whatsapp_conversations.customer_name
                    ),
                    mode = CASE
                        WHEN whatsapp_conversations.mode = 'human'
                         AND (
                            whatsapp_conversations.human_until IS NULL
                            OR whatsapp_conversations.human_until > NOW()
                         ) THEN 'human'
                        WHEN whatsapp_conversations.mode = 'storm'
                         AND whatsapp_conversations.last_inbound_at IS NOT NULL
                         AND whatsapp_conversations.last_inbound_at >
                             NOW() - ($4 * INTERVAL '1 second')
                        THEN 'storm'
                        ELSE 'bot'
                    END,
                    human_until = CASE
                        WHEN whatsapp_conversations.mode = 'human'
                         AND (
                            whatsapp_conversations.human_until IS NULL
                            OR whatsapp_conversations.human_until > NOW()
                         ) THEN whatsapp_conversations.human_until
                        ELSE NULL
                    END,
                    updated_at = NOW()
                RETURNING mode, human_until, last_inbound_at, customer_name
            `,
            [restaurantId, chatId, customerName, STORM_QUIET_SECONDS]
        );

        const mode = touched.rows[0]?.mode;
        return {
            state:
                mode === "human"
                    ? "human"
                    : mode === "storm"
                      ? "storm"
                      : shouldWelcome
                        ? "welcome"
                        : "continue",
            customerName: touched.rows[0]?.customer_name || previous?.customer_name || null,
        };
    });
}

async function handoffConversation(
    restaurantId: string,
    chatId: string,
    ownerMessage: boolean,
    phone: string | null = null,
    cartAbandoned = false
): Promise<boolean> {
    const result = await query(
        `
            INSERT INTO whatsapp_conversations (
                restaurant_id,
                chat_id,
                mode,
                human_until,
                last_owner_message_at,
                handoff_requested_at,
                handoff_reminder_sent_at,
                handoff_phone,
                updated_at
            )
            VALUES (
                $1, $2, 'human',
                NOW() + ($3 * INTERVAL '1 minute'),
                CASE WHEN $4 THEN NOW() ELSE NULL END,
                CASE WHEN $4 THEN NULL ELSE NOW() END,
                NULL, $5, NOW()
            )
            ON CONFLICT (restaurant_id, chat_id)
            DO UPDATE SET
                mode = 'human',
                ${cartAbandoned ? "order_draft = NULL," : ""}
                human_until = CASE
                    WHEN whatsapp_conversations.mode = 'human' AND whatsapp_conversations.human_until IS NULL THEN NULL
                    ELSE NOW() + ($3 * INTERVAL '1 minute')
                END,
                last_owner_message_at = CASE
                    WHEN $4 THEN NOW()
                    ELSE whatsapp_conversations.last_owner_message_at
                END,
                handoff_requested_at = CASE
                    WHEN $4 THEN whatsapp_conversations.handoff_requested_at
                    ELSE NOW()
                END,
                handoff_reminder_sent_at = CASE
                    WHEN $4 THEN whatsapp_conversations.handoff_reminder_sent_at
                    ELSE NULL
                END,
                handoff_phone = CASE
                    WHEN $4 THEN whatsapp_conversations.handoff_phone
                    ELSE $5
                END,
                updated_at = NOW()
            WHERE $4 OR whatsapp_conversations.mode <> 'human'
              OR (
                  whatsapp_conversations.human_until IS NOT NULL
                  AND whatsapp_conversations.human_until <= NOW()
              )
        `,
        [restaurantId, chatId, HUMAN_HANDOFF_MINUTES, ownerMessage, phone]
    );
    return !ownerMessage && result.rowCount > 0;
}

function providerMessageId(value: unknown): string | null {
    if (!value || typeof value !== "object") return null;
    const data = value as Record<string, any>;
    const candidate = data.id || data.key?.id || data._data?.key?.id;
    return typeof candidate === "string" && candidate.trim()
        ? candidate.trim()
        : null;
}

async function claimOutboundMessage({
    dedupeKey,
    restaurantId,
    chatId,
    messageType,
    allowHuman = false,
}: {
    dedupeKey: string;
    restaurantId: string;
    chatId: string;
    messageType: "text" | "list";
    allowHuman?: boolean;
}): Promise<boolean> {
    const result = await query(
        `
            WITH recent AS (
                SELECT
                    COUNT(*) FILTER (
                        WHERE chat_id = $3
                          AND created_at >= NOW() - INTERVAL '60 seconds'
                    )::int AS chat_count,
                    COUNT(*) FILTER (
                        WHERE created_at >= NOW() - INTERVAL '5 minutes'
                    )::int AS restaurant_count,
                    COUNT(*) FILTER (
                        WHERE chat_id = $3
                          AND created_at >= NOW() - INTERVAL '${FALLBACK_COOLDOWN_SECONDS} seconds'
                          AND RIGHT(dedupe_key, 9) = ':fallback'
                    )::int AS recent_fallback_count,
                    COUNT(*) FILTER (
                        WHERE chat_id = $3
                          AND created_at >= NOW() - INTERVAL '5 minutes'
                          AND RIGHT(dedupe_key, 9) = ':fallback'
                    )::int AS fallback_count,
                    COUNT(*) FILTER (
                        WHERE chat_id = $3
                          AND created_at >= NOW() - INTERVAL '5 minutes'
                          AND message_type = 'list'
                          AND status = 'failed'
                    )::int AS failed_list_count
                FROM whatsapp_outbound_messages
                WHERE restaurant_id = $2
                  AND created_at >= NOW() - INTERVAL '5 minutes'
            ),
            suspend_chat AS (
                UPDATE whatsapp_conversations
                SET mode = 'storm',
                    human_until = NULL,
                    updated_at = NOW()
                WHERE restaurant_id = $2
                  AND chat_id = $3
                  AND mode <> 'human'
                  AND (
                      (SELECT chat_count FROM recent) >= ${CHAT_SEND_LIMIT_PER_MINUTE}
                      OR (
                          RIGHT($1, 9) = ':fallback'
                          AND (SELECT fallback_count FROM recent) >= ${FALLBACK_SUSPEND_COUNT_5_MINUTES}
                      )
                  )
                RETURNING 1
            )
            INSERT INTO whatsapp_outbound_messages (
                dedupe_key,
                restaurant_id,
                chat_id,
                message_type,
                status,
                updated_at
            )
            SELECT $1, $2, $3, $4, 'sending', NOW()
            FROM recent
            WHERE EXISTS (SELECT 1 FROM restaurants WHERE id = $2 AND paused_at IS NULL)
              AND NOT ${restaurantChatBlacklistSql("$2", "$3::text", "NULL::text", "bot")}
              AND chat_count < ${CHAT_SEND_LIMIT_PER_MINUTE}
              AND restaurant_count < ${RESTAURANT_SEND_LIMIT_PER_5_MINUTES}
              AND (
                  RIGHT($1, 9) <> ':fallback'
                  OR recent_fallback_count = 0
              )
              AND (
                  $4::text <> 'list'
                  OR failed_list_count < ${LIST_FAILURE_LIMIT_5_MINUTES}
              )
              AND NOT EXISTS (SELECT 1 FROM suspend_chat)
              AND NOT EXISTS (
                  SELECT 1
                  FROM whatsapp_conversations
                  WHERE restaurant_id = $2
                    AND chat_id = $3
                    AND (
                        mode = 'storm'
                        OR (
                            NOT $5::boolean
                            AND mode = 'human'
                            AND (human_until IS NULL OR human_until > NOW())
                        )
                    )
              )
            ON CONFLICT (dedupe_key) DO NOTHING
            RETURNING dedupe_key
        `,
        [dedupeKey, restaurantId, chatId, messageType, allowHuman]
    );

    if (Math.random() < 0.02) {
        void query(
            `DELETE FROM whatsapp_outbound_messages
             WHERE dedupe_key NOT LIKE 'order:%'
               AND dedupe_key NOT LIKE 'support:%'
               AND created_at < NOW() - INTERVAL '48 hours'
               AND (automation_type IS NULL OR automation_type NOT IN ('cart','habit','reactivation','loyalty','campaign'))`
        ).catch((error) =>
            console.warn("[WHATSAPP_AUTOMATION] Outbound cleanup failed:", error)
        );
    }

    return result.rowCount > 0;
}

async function finishOutboundMessage(
    dedupeKey: string,
    status: "sent" | "failed" | "unconfirmed",
    resultOrError: unknown
): Promise<void> {
    const messageId = status === "sent" ? providerMessageId(resultOrError) : null;
    const errorMessage =
        status !== "sent"
            ? resultOrError instanceof Error
                ? resultOrError.message.slice(0, 500)
                : "Falha desconhecida"
            : null;

    await query(
        `
            UPDATE whatsapp_outbound_messages
            SET status = $2,
                provider_message_id = $3,
                last_error = $4,
                sent_at = CASE WHEN $2 = 'sent' THEN COALESCE(sent_at, NOW()) ELSE sent_at END,
                updated_at = NOW()
            WHERE dedupe_key = $1
              AND ($2 <> 'failed' OR status <> 'sent')
        `,
        [dedupeKey, status, messageId, errorMessage]
    );
}

async function finishOutboundSafely(
    dedupeKey: string,
    status: "sent" | "failed" | "unconfirmed",
    resultOrError: unknown
): Promise<void> {
    try {
        await finishOutboundMessage(dedupeKey, status, resultOrError);
    } catch (error) {
        console.error("[WHATSAPP_AUTOMATION] outbound_tracking_failed", {
            dedupeKey,
            status,
            error,
        });
    }
}

type OutboundText = {
    dedupeKey: string;
    restaurantId: string;
    sessionName: string;
    chatId: string;
    text: string;
};

async function sendTrackedText(message: OutboundText & { allowHuman?: boolean }): Promise<boolean> {
    const { dedupeKey, restaurantId, chatId, allowHuman = false } = message;
    const claimed = await claimOutboundMessage({
        dedupeKey,
        restaurantId,
        chatId,
        messageType: "text",
        allowHuman,
    });
    if (!claimed) return false;

    return sendClaimedText(message);
}

async function sendClaimedText({ dedupeKey, restaurantId, sessionName, chatId, text }: OutboundText): Promise<boolean> {
    const startedAt = Date.now();
    try {
        const response = await sendWahaText(sessionName, chatId, text);
        await finishOutboundSafely(dedupeKey, "sent", response);
        console.info("[WHATSAPP_AUTOMATION] outbound_sent", {
            restaurantId,
            messageType: "text",
        });
        return true;
    } catch (error) {
        const timeout = error instanceof Error &&
            (error.name === "TimeoutError" ||
                error.message === "The operation was aborted due to timeout");
        if (timeout) {
            for (const delayMs of OUTBOUND_CONFIRMATION_DELAYS_MS) {
                if (delayMs) {
                    await new Promise((resolve) => setTimeout(resolve, delayMs));
                }
                try {
                    const confirmation = await findWahaSentTextSince(
                        sessionName, chatId, text, startedAt
                    );
                    if (confirmation) {
                        await finishOutboundSafely(dedupeKey, "sent", confirmation);
                        console.info("[WHATSAPP_AUTOMATION] outbound_confirmed_after_timeout", {
                            restaurantId,
                            messageType: "text",
                        });
                        return true;
                    }
                } catch (lookupError) {
                    console.warn("[WHATSAPP_AUTOMATION] outbound_confirmation_lookup_failed", {
                        restaurantId,
                        error: lookupError,
                    });
                }
            }
            // Unknown delivery is not a failed delivery. Never auto-retry:
            // the original WAHA request may still complete after this point.
            await finishOutboundSafely(dedupeKey, "unconfirmed", error);
            console.warn("[WHATSAPP_AUTOMATION] outbound_delivery_unconfirmed", {
                restaurantId,
                messageType: "text",
            });
            return false;
        }

        await finishOutboundSafely(dedupeKey, "failed", error);
        console.warn("[WHATSAPP_AUTOMATION] outbound_send_failed", {
            restaurantId,
            messageType: "text",
            error,
        });
        return false;
    }
}

async function sendTrackedMenu({
    dedupeKey,
    restaurantId,
    sessionName,
    chatId,
    rows = MENU_ROWS,
    description,
    menuLink,
}: {
    dedupeKey: string;
    restaurantId: string;
    sessionName: string;
    chatId: string;
    rows?: WahaListRow[];
    description?: string;
    menuLink?: string;
}): Promise<boolean> {
    const claimed = await claimOutboundMessage({
        dedupeKey,
        restaurantId,
        chatId,
        messageType: "list",
    });
    const numberedOptions = numberedMenu(rows);
    const review = rows[0]?.rowId.startsWith("order_confirm:");
    const fallbackText = review && description ? description : description ? `${description}\n\n${numberedOptions}` : numberedOptions;
    // If the list circuit is open, preserve the greeting/fallback as text.
    // The same dedupe key still enforces cooldown, rate limits and handoff.
    if (!claimed) return description ? sendTrackedText({ dedupeKey, restaurantId, sessionName, chatId, text: fallbackText }) : false;

    try {
        let restaurantName: string | undefined;
        try {
            if (await hasIMenuPlusAccess(restaurantId)) {
                restaurantName = (await getRestaurantTemplateData(restaurantId))?.name?.trim();
            }
        } catch (error) {
            console.warn("[WHATSAPP_AUTOMATION] menu_title_lookup_failed", { restaurantId, error });
        }
        const response = await sendWahaList(sessionName, chatId, rows, {
            button: review ? "Revisar pedido" : rows.length === 1 ? rows[0].title : undefined,
            title: restaurantName ? `Atendimento ${restaurantName}` : undefined,
            ...(description ? { description, footer: "" } : {}),
        });
        await finishOutboundSafely(dedupeKey, "sent", response);
        console.info("[WHATSAPP_AUTOMATION] outbound_sent", {
            restaurantId,
            messageType: "list",
        });
        return true;
    } catch (error) {
        if (rows.length > 1 && isWahaListRejected473(error)) {
            try {
                const response = await sendWahaPoll(sessionName, chatId,
                    description || "Como posso ajudar?", rows.map(row => row.title), async () => {
                        await query(`UPDATE whatsapp_outbound_messages
                            SET context = context || jsonb_build_object('menu_poll_rows', $2::jsonb)
                            WHERE dedupe_key = $1`, [dedupeKey, JSON.stringify(rows)]);
                    });
                await retryWhatsAppInternalStep("registrar enquete", () =>
                    finishOutboundMessage(dedupeKey, "sent", response));
                console.info("[WHATSAPP_AUTOMATION] outbound_list_fallback_poll", { restaurantId });
                return true;
            } catch (fallbackError) {
                if (fallbackError instanceof WahaPollVotesUnavailableError ||
                    (review && [400, 404, 405, 413, 415, 422, 501].some(status => isWahaHttpErrorStatus(fallbackError, status)))) {
                    const text = menuLink && !fallbackText.includes(menuLink)
                        ? `${fallbackText}\n\n${menuLink}`
                        : fallbackText;
                    return sendClaimedText({ dedupeKey, restaurantId, sessionName, chatId, text });
                }
                await finishOutboundSafely(dedupeKey, "failed", fallbackError);
                console.warn("[WHATSAPP_AUTOMATION] outbound_send_failed", {
                    restaurantId, messageType: "list", error, fallbackError,
                });
                return false;
            }
        }
        const explicitlyRejected = [400, 404, 405, 413, 415, 422, 501].some(status => isWahaHttpErrorStatus(error, status));
        if ((rows.length === 1 && isWahaListRejected473(error)) || (description ? explicitlyRejected : chatId.endsWith("@lid"))) {
            try {
                const response = await sendWahaText(sessionName, chatId, fallbackText);
                await finishOutboundSafely(dedupeKey, "sent", response);
                console.warn("[WHATSAPP_AUTOMATION] outbound_list_fallback_text", {
                    restaurantId,
                    error,
                });
                return true;
            } catch (fallbackError) {
                await finishOutboundSafely(dedupeKey, "failed", fallbackError);
                console.warn("[WHATSAPP_AUTOMATION] outbound_send_failed", {
                    restaurantId,
                    messageType: "list",
                    error,
                    fallbackError,
                });
                return false;
            }
        }

        await finishOutboundSafely(dedupeKey, "failed", error);
        console.warn("[WHATSAPP_AUTOMATION] outbound_send_failed", {
            restaurantId,
            messageType: "list",
            error,
        });
        return false;
    }
}

function getPhoneCandidates(phone: string | null): string[] {
    const digits = String(phone ?? "").replace(/\D/g, "");
    const local = digits.startsWith("55") && (digits.length === 12 || digits.length === 13)
        ? digits.slice(2)
        : digits;
    if (!/^\d{10,11}$/.test(local)) return [];
    return [local, `55${local}`];
}

async function getLatestOrder(
    restaurantId: string,
    phone: string | null
): Promise<OrderStatusRow | null> {
    const phoneCandidates = getPhoneCandidates(phone);
    if (!phoneCandidates.length) return null;

    const result = await query<OrderStatusRow>(
        `
            SELECT id, display_id, status, is_delivery, customer_name, created_at, delivery_eta
            FROM orders
            WHERE restaurant_id = $1
              AND regexp_replace(COALESCE(customer_phone, ''), '[^0-9]', '', 'g')
                  = ANY($2::text[])
              AND created_at >= NOW() - INTERVAL '7 days'
            ORDER BY
                CASE WHEN status IN (
                    'pending_online_payment',
                    'pending_physical_payment',
                    'preparing',
                    'delivering'
                ) THEN 0 ELSE 1 END,
                created_at DESC
            LIMIT 1
        `,
        [restaurantId, phoneCandidates]
    );
    return result.rows[0] || null;
}

function isPickup(value: unknown): boolean {
    if (value === false) return true;
    return ["retirada", "pickup", "false", "0"].includes(normalize(value));
}

function getOrderStatusLabel(order: OrderStatusRow): string {
    const pickup = isPickup(order.is_delivery);
    const counterSale = normalize(order.is_delivery) === "balcao";
    const labels: Record<string, string> = {
        pending_online_payment: "aguardando a confirmação do pagamento online",
        pending_physical_payment: "recebido e aguardando o preparo",
        preparing: "em preparo 👨‍🍳",
        delivering: counterSale ? "pronto no balcão ✅" : pickup ? "pronto para retirada ✅" : "a caminho da entrega 🛵",
        done: counterSale ? "concluído ✅" : pickup ? "retirado ✅" : "entregue ✅",
        canceled: "cancelado ❌",
    };
    return labels[order.status] || order.status;
}

async function orderBelongsToRestaurant(
    restaurantId: string,
    orderId: string
): Promise<boolean> {
    const result = await query(
        `SELECT 1 FROM orders WHERE id = $1 AND restaurant_id = $2 LIMIT 1`,
        [orderId, restaurantId]
    );
    return result.rowCount > 0;
}

function detectFlow(value: unknown, rows: typeof MENU_ROWS): BotFlow | null {
    const raw = String(value ?? "").trim();
    const normalized = normalize(raw);
    const direct = FLOW_BY_TEXT.get(normalized);
    if (direct) return direct;

    const firstLine = normalize(raw.split(/\r?\n/)[0]);
    // Text fallback numbers follow the filtered list, even when an earlier row was removed.
    if (/^[1-5]$/.test(firstLine)) return rows[Number(firstLine) - 1]?.rowId ?? null;
    const firstLineFlow = FLOW_BY_TEXT.get(firstLine);
    if (firstLineFlow) return firstLineFlow;

    const prefixes: Array<[string, BotFlow]> = [
        ["ver o cardapio", "menu_link"],
        ["meu pedido esta chegando", "order_status"],
        ["onde esta meu pedido", "order_status"],
        ["entrega e retirada", "delivery"],
        ["formas de pagamento", "payment"],
        ["falar com atendente", "handoff"],
    ];
    return prefixes.find(([prefix]) => normalized.startsWith(`${prefix} `))?.[1] || null;
}

function getOrderEtaText(order: OrderStatusRow): string {
    if (!order.delivery_eta || ["done", "canceled"].includes(order.status)) return "";
    const center = new Date(order.delivery_eta).getTime();
    if (!Number.isFinite(center)) return "";

    const start = new Date(center - 10 * 60_000);
    const end = new Date(center + 10 * 60_000);
    const date = new Intl.DateTimeFormat("pt-BR", {
        day: "2-digit", month: "2-digit", timeZone: "America/Sao_Paulo",
    }).format(start);
    const clock = new Intl.DateTimeFormat("pt-BR", {
        hour: "2-digit", minute: "2-digit", timeZone: "America/Sao_Paulo",
    });
    const pickup = isPickup(order.is_delivery) || normalize(order.is_delivery) === "balcao";
    const label = pickup ? "Previsão de retirada" : "Previsão de entrega";
    const overdue = end.getTime() < Date.now() ? " (horário já ultrapassado)" : "";
    return `\n🕒 ${label}: ${date}, ${clock.format(start)}–${clock.format(end)} (estimativa)${overdue}.`;
}

function renderOrderStatus(order: OrderStatusRow, templates: WhatsAppMessageTemplates, variables: WhatsAppTemplateVariables): string {
    return renderWhatsAppTemplate(templates.order_status_found, {
        ...variables,
        NOME_DO_CLIENTE: order.customer_name?.trim() || variables.NOME_DO_CLIENTE,
        NUMERO_DO_PEDIDO: String(order.display_id ?? order.id.slice(0, 4).toUpperCase()),
        STATUS_DO_PEDIDO: getOrderStatusLabel(order),
    }) + getOrderEtaText(order);
}

async function awaitingOrderPhone(sessionName: string, chatId: string, messageId: string): Promise<boolean> {
    try {
        const messages = await getWahaRecentTextHistory(sessionName, chatId, messageId, 5, 3_000);
        const last = messages[messages.length - 1];
        return !!last?.fromMe
            && ORDER_PHONE_PROMPTS.includes(last.body)
            && Date.now() - last.timestamp * 1000 >= 0
            && Date.now() - last.timestamp * 1000 < BOT_SESSION_MINUTES * 60_000;
    } catch (error) {
        console.warn("[WHATSAPP_AUTOMATION] phone_lookup_history_failed", { error });
        return false;
    }
}

async function answerFlow({
    flow,
    templates,
    variables,
    restaurantId,
    sessionName,
    chatId,
    inboundMessageId,
    resolvedPhone,
    cartAbandoned = false,
}: {
    flow: BotFlow;
    templates: WhatsAppMessageTemplates;
    variables: WhatsAppTemplateVariables;
    restaurantId: string;
    sessionName: string;
    chatId: string;
    inboundMessageId: string;
    resolvedPhone: string | null;
    cartAbandoned?: boolean;
}): Promise<void> {
    if (flow === "handoff") {
        let phone: string | null = null;
        try {
            phone = await resolveWahaChatPhone(sessionName, chatId);
        } catch (error) {
            console.warn("[WHATSAPP_AUTOMATION] handoff_phone_lookup_failed", error);
        }
        const newHandoff = await handoffConversation(restaurantId, chatId, false, phone, cartAbandoned);
        try {
            await sendTrackedText({
                dedupeKey: `${inboundMessageId}:handoff`,
                restaurantId,
                sessionName,
                chatId,
                text: renderWhatsAppTemplate(templates.handoff, variables),
                allowHuman: true,
            });
        } finally {
            // Notify the owner even if WhatsApp rejects the confirmation message.
            if (newHandoff) {
                try {
                    await sendOwnerPush(restaurantId, {
                        title: "Atendimento humano solicitado 🔔",
                        body: cartAbandoned
                            ? `${variables.NOME_DO_CLIENTE || "Um cliente"} desistiu de um pedido no WhatsApp e precisa de atendimento.`
                            : `${variables.NOME_DO_CLIENTE || "Um cliente"} precisa de atendimento no WhatsApp.`,
                        url: "/painel/robo-whatsapp#atendimentos-humanos",
                        tag: `whatsapp-handoff-${restaurantId}-${chatId}`,
                    });
                } catch (error) {
                    console.error("[WHATSAPP_AUTOMATION] handoff_push_failed", error);
                }
            }
        }
        return;
    }

    if (flow === "order_status") {
        const order = await getLatestOrder(restaurantId, resolvedPhone);
        await sendTrackedText({
            dedupeKey: `${inboundMessageId}:${flow}`,
            restaurantId,
            sessionName,
            chatId,
            text: order ? renderOrderStatus(order, templates, variables) : ORDER_PHONE_REQUEST_TEXT,
        });
        return;
    }

    const text = renderBotFlowText(flow, templates, variables);
    await sendTrackedText({
        dedupeKey: `${inboundMessageId}:${flow}`,
        restaurantId,
        sessionName,
        chatId,
        text,
    });
}

function renderBotFlowText(flow: BotFlow, templates: WhatsAppMessageTemplates, variables: WhatsAppTemplateVariables) {
    return flow === "order_status" ? ORDER_PHONE_REQUEST_TEXT : renderWhatsAppTemplate(templates[flow], variables);
}

export async function markOwnerTookOverConversation({
    restaurantId,
    chatId,
}: {
    restaurantId: string;
    chatId: string;
}): Promise<void> {
    await handoffConversation(restaurantId, chatId, true);
    console.info("[WHATSAPP_AUTOMATION] human_takeover", { restaurantId });
}

export async function isAutomaticOwnerMessage(restaurantId: string, chatId: string, body: string): Promise<boolean> {
    if (isAutomatedRestaurantWhatsAppText(body)) return true;
    // WAHA identifies the sending device, not whether WhatsApp Business sent
    // a greeting automatically. Require repeated identical rapid replies in
    // other conversations before ignoring an otherwise unrecognised template.
    if (body.trim().length < 25) return false;
    const result = await query<{ recognized: boolean }>(
        `SELECT COUNT(*) >= 2 AS recognized FROM (
            SELECT DISTINCT m.chat_id FROM whatsapp_messages m
            WHERE m.restaurant_id=$1 AND m.chat_id<>$2 AND m.body=$3
              AND m.actor IN ('human', 'automation') AND NOT m.has_media
              AND m.created_at > NOW() - INTERVAL '30 days'
              AND NOT EXISTS (
                  SELECT 1 FROM whatsapp_outbound_messages o
                  WHERE o.restaurant_id=m.restaurant_id AND o.chat_id=m.chat_id
                    AND o.provider_message_id=m.provider_message_id
              )
              AND EXISTS (
                  SELECT 1 FROM whatsapp_messages i
                  WHERE i.restaurant_id=m.restaurant_id AND i.chat_id=m.chat_id
                    AND i.actor='customer' AND i.id<m.id
                    AND i.created_at BETWEEN m.created_at-INTERVAL '8 seconds' AND m.created_at
              )
            LIMIT 2
        ) templates`,
        [restaurantId, chatId, body.trim()],
    );
    return result.rows[0]?.recognized === true;
}

async function processIncomingWhatsAppMessageUnlocked({
    restaurantId,
    sessionName,
    chatId,
    body,
    hasMedia,
    messageId,
    customerName = null,
    replyGuard,
    aiMode = false,
}: {
    restaurantId: string;
    sessionName: string;
    chatId: string;
    body: string;
    hasMedia: boolean;
    messageId: string;
    customerName?: string | null;
    replyGuard?: () => Promise<boolean>;
    aiMode?: boolean;
}): Promise<void> {
    const paused = await query("SELECT id FROM restaurants WHERE id = $1 AND paused_at IS NOT NULL", [restaurantId]);
    if (paused.rows.length && !isCrmOptOut(body)) return;
    if (aiMode ? isAutomatedRestaurantWhatsAppText(body) : isAutomatedWhatsAppText(body)) {
        console.info("[WHATSAPP_AUTOMATION] inbound_automated_message_ignored", { restaurantId });
        return;
    }
    if (replyGuard && !(await replyGuard())) return;
    const excluded = async (phone: string | null) => {
        if (!(await isRestaurantContactExcluded(restaurantId, chatId, phone, "bot"))) return false;
        // A temporary pause in Conversas must not discard a permanent marketing opt-out.
        // Bot-only exclusions (official iMenu numbers) remain outside CRM.
        if (isCrmOptOut(body) && await isRestaurantContactExcluded(restaurantId, chatId, phone)) {
            await getCrmReply(restaurantId, phone ?? await resolveWahaChatPhone(sessionName, chatId), body, chatId);
        }
        return true;
    };
    if (await excluded(null)) return;
    const phone = await resolveWahaChatPhone(sessionName, chatId);
    if (await excluded(phone)) return;
    if (paused.rows.length) {
        // Honor the customer's opt-out after the normal contact checks, without sending a confirmation.
        await getCrmReply(restaurantId, phone, body, chatId);
        return;
    }

    const { templates, replies: savedReplies, aiEnabled } = await getWhatsAppBotSettings(restaurantId);
    const useAi = aiEnabled && await hasIMenuPlusAccess(restaurantId);
    const replies = useAi ? DEFAULT_WHATSAPP_REPLIES : savedReplies;
    const linkOnly = onlyWhatsAppMenuLink(replies);
    // Explicit opt-outs and offer requests still work when the options list is off.
    const showOptions = !linkOnly && replies.options;
    const crmReply = (!useAi && showOptions) || isExplicitCrmRequest(body)
        ? await getCrmReply(restaurantId, phone, body, chatId)
        : null;
    const prepared = await prepareConversation(restaurantId, chatId, customerName);

    if (await handleOrderNotificationReply(restaurantId, sessionName, chatId, body, phone)) return;

    if (prepared.state === "human") {
        console.info("[WHATSAPP_AUTOMATION] inbound_suppressed_human", {
            restaurantId,
        });
        return;
    }

    if (prepared.state === "storm") {
        console.info("[WHATSAPP_AUTOMATION] inbound_suppressed_storm", {
            restaurantId,
        });
        return;
    }

    if (!linkOnly && replies.order_status_found && !hasMedia && getPhoneCandidates(body).length && await awaitingOrderPhone(sessionName, chatId, messageId)) {
        const restaurant = await getRestaurantTemplateData(restaurantId);
        if (!restaurant) return;
        const variables = buildRestaurantTemplateVariables(restaurant, {
            NOME_DO_CLIENTE: prepared.customerName || customerName || "Cliente",
        });
        const order = await getLatestOrder(restaurantId, body);
        await sendTrackedText({
            dedupeKey: `${messageId}:order_phone_lookup`,
            restaurantId,
            sessionName,
            chatId,
            text: order ? renderOrderStatus(order, templates, variables) : orderPhoneRetry(replies),
        });
        return;
    }

    const crmRows = showOptions ? crmReply?.rows.filter(row => row.rowId !== "menu_link" || replies.menu_link) : undefined;
    if (crmReply && (crmReply.text || crmRows?.length)) {
        const ok = !crmReply.text || await sendTrackedText({dedupeKey:`${messageId}:crm_reply`,restaurantId,sessionName,chatId,text:crmReply.text});
        if (ok && crmRows?.length) await sendTrackedMenu({dedupeKey:`${messageId}:crm_menu`,restaurantId,sessionName,chatId,rows:crmRows});
        return;
    }

    if (isComandaMessage(body) && (linkOnly || !replies.order_tracking)) return;
    if (linkOnly && !shouldSendOnlyLink(prepared.state, body)) return;

    const typingPromise = startWahaTyping(sessionName, chatId).catch((error) => {
        console.warn("[WHATSAPP_AUTOMATION] start_typing_failed", {
            restaurantId,
            error,
        });
    });

    try {
    const restaurant = await getRestaurantTemplateData(restaurantId);
    if (!restaurant) return;

    const variables = buildRestaurantTemplateVariables(restaurant, {
        NOME_DO_CLIENTE: prepared.customerName || customerName || "Cliente",
    });

    if (isComandaMessage(body)) {
        const orderId = getComandaOrderId(body);
        if (!orderId || !(await orderBelongsToRestaurant(restaurantId, orderId))) {
            return;
        }
        await sendTrackedText({
            dedupeKey: `${messageId}:order_tracking`,
            restaurantId,
            sessionName,
            chatId,
            text: renderWhatsAppTemplate(templates.order_tracking, {
                ...variables,
                LINK_DE_ACOMPANHAMENTO: `${variables.LINK_DO_CARDAPIO}/${encodeURIComponent(orderId)}`,
            }),
        });
        return;
    }

    await respondToBotMessage({ restaurantId, sessionName, chatId, body, hasMedia, messageId,
        prepared, phone, restaurant, templates, variables, aiEnabled: useAi, replies,
        sendTrackedText, sendTrackedMenu, answerFlow, canBotRespond, replyGuard,
        getAiReply: async input => (await import("@/lib/services/whatsappAi")).getWhatsAppAiReply(input),
    });
    } finally {
        await typingPromise;
        try {
            await stopWahaTyping(sessionName, chatId);
        } catch (error) {
            console.warn("[WHATSAPP_AUTOMATION] stop_typing_failed", {
                restaurantId,
                error,
            });
        }
    }
}

type BotTransport = {
    sendTrackedText: typeof sendTrackedText;
    sendTrackedMenu: typeof sendTrackedMenu;
    answerFlow: typeof answerFlow;
    canBotRespond: typeof canBotRespond;
};

// Shared conversation routing; transport and side effects are supplied by the caller.
async function respondToBotMessage({
    restaurantId, sessionName, chatId, body, hasMedia, messageId, prepared, phone,
    restaurant, templates, variables, aiEnabled, replies, sendTrackedText, sendTrackedMenu, answerFlow,
    canBotRespond, getAiReply, replyGuard,
}: {
    restaurantId: string; sessionName: string; chatId: string; body: string; hasMedia: boolean;
    messageId: string; prepared: PreparedConversation; phone: string | null;
    restaurant: NonNullable<Awaited<ReturnType<typeof getRestaurantTemplateData>>>;
    templates: WhatsAppMessageTemplates; variables: WhatsAppTemplateVariables; aiEnabled: boolean;
    replies: WhatsAppReplies;
    getAiReply: typeof import("./whatsappAi").getWhatsAppAiReply; demoOrdering?: boolean;
    replyGuard?: () => Promise<boolean>;
} & BotTransport) {
    // AI interprets free-form messages before any keyword routing.
    if (aiEnabled) {
        if (replyGuard && !(await replyGuard())) return;
        const aiReply = await getAiReply({
            restaurantId, sessionName, chatId, messageId,
            body, hasMedia,
            variables: { ...variables, INFORMACOES_DE_ENTREGA: buildDeliveryDetails(restaurant, Infinity) },
            restaurantHours: restaurant, phone, templates, isLatest: replyGuard,
        });
        if (aiReply?.skipReply) return;
        try {
            if (!(await retryWhatsAppInternalStep("verificar permissão de resposta", () => canBotRespond(restaurantId, chatId)))) return;
            if (replyGuard && !(await replyGuard())) return;
            if (aiReply?.reviewId) {
                const id = aiReply.reviewId;
                await sendTrackedMenu({
                    dedupeKey: "order-review:" + id, restaurantId, sessionName, chatId,
                    description: aiReply.text,
                    rows: [
                        { title: "Confirmar pedido", rowId: "order_confirm:" + id },
                        { title: "Alterar pedido", rowId: "order_edit:" + id },
                    ],
                });
            } else if (aiReply?.flow) {
                const flow = aiReply.flow;
                await retryWhatsAppInternalStep("executar fluxo da resposta", () => answerFlow({
                    flow, templates: DEFAULT_WHATSAPP_MESSAGE_TEMPLATES, variables, restaurantId,
                    sessionName, chatId, inboundMessageId: messageId, resolvedPhone: phone, cartAbandoned: aiReply.cartAbandoned,
                }));
            } else {
                let text = aiReply?.text || WHATSAPP_AI_FAILURE;
                const menuLink = variables.LINK_DO_CARDAPIO;
                if (prepared.state === "welcome" && aiReply?.text && !hasMedia && menuLink && !text.includes(menuLink)) {
                    const opening = normalize(body);
                    const request = opening.replace(/^(?:(?:oi+|ola+|opa|bom dia|boa tarde|boa noite|tudo bem|tudo bom)(?: |$))+/, "");
                    const browsing = /^(?:menu|cardapio|quero pedir|(?:quero |gostaria de )?(?:fazer )?um pedido)(?: por favor)?$/.test(request);
                    if (opening && (!request || browsing)) {
                        const menu = "\n\n📲 *Cardápio*\n" + menuLink;
                        if (text.length + menu.length <= 1_600) text += menu;
                    }
                }
                // The existing outbound claim and delivery confirmation protect against duplicates.
                await retryWhatsAppInternalStep("encaminhar resposta", () => sendTrackedText({
                    dedupeKey: `${messageId}:ai`, restaurantId, sessionName, chatId, text,
                }));
            }
        } catch (error) {
            // AI tools may already have changed the cart. Do not replay the
            // entire webhook after exhausting a reply-delivery step.
            if (!(error instanceof WhatsAppInternalStepError)) throw error;
            const detail = `${error.message} · ${describeOpenAiFailure(error.cause)}`;
            console.warn("[WHATSAPP_AI] reply processing failed", { restaurantId, detail });
            await recordAiRequestFailure("whatsapp", detail, null, true);
        }
        return;
    }

    if (onlyWhatsAppMenuLink(replies)) {
        if (shouldSendOnlyLink(prepared.state, body)) {
            await sendTrackedText({
                dedupeKey: `${messageId}:menu_link`, restaurantId, sessionName, chatId,
                text: variables.LINK_DO_CARDAPIO,
            });
        }
        return;
    }

    if (hasMedia && !normalize(body)) {
        if (!replies.unsupported_media) return;
        await sendTrackedText({
            dedupeKey: `${messageId}:unsupported_media`,
            restaurantId, sessionName, chatId,
            text: !replies.handoff ? "Não consigo analisar arquivos automaticamente."
                : replies.options ? renderWhatsAppTemplate(templates.unsupported_media, variables)
                : "Não consigo analisar arquivos automaticamente. Digite *atendente* para falar com a equipe.",
        });
        return;
    }

    const rows = replies.options ? MENU_ROWS.filter(row => flowEnabled(row.rowId, replies)) : [];
    const requestMenu = isExplicitMainMenuRequest(body);
    const menuLink = replies.menu_link ? variables.LINK_DO_CARDAPIO : undefined;
    if (requestMenu && rows.length) {
        await sendTrackedMenu({
            dedupeKey: `${messageId}:main_menu`,
            restaurantId, sessionName, chatId,
            rows, menuLink,
        });
        return;
    }
    const requestedFlow = requestMenu ? "menu_link" : detectFlow(body, rows);
    if (requestedFlow && flowEnabled(requestedFlow, replies)) {
        await answerFlow({
            flow: requestedFlow,
            templates,
            variables,
            restaurantId,
            sessionName,
            chatId,
            inboundMessageId: messageId,
            resolvedPhone: phone,
        });
        return;
    }

    if (prepared.state === "welcome") {
        const greeting = replies.welcome ? renderWhatsAppTemplate(templates.welcome, variables) : "";
        if (!rows.length) {
            const text = greeting || menuLink;
            if (text) await sendTrackedText({ dedupeKey: `${messageId}:welcome`, restaurantId, sessionName, chatId, text });
            return;
        }
        await sendTrackedMenu({
            dedupeKey: `${messageId}:welcome`,
            restaurantId,
            sessionName,
            chatId,
            description: greeting ? greeting + "\n\nOu escolha uma opção abaixo:" : undefined,
            rows, menuLink,
        });
        return;
    }

    if (!replies.fallback || !rows.length) return;
    await sendTrackedMenu({
        dedupeKey: `${messageId}:fallback`,
        restaurantId,
        sessionName,
        chatId,
        description: "Não entendi essa mensagem.\n\nEscolha uma opção abaixo:",
        rows, menuLink,
    });
}

export type WhatsAppDemoMessage = { text: string; options?: WahaListRow[] };
export type WhatsAppDemoState = {
    history: WahaTextHistoryMessage[];
    order: import("./whatsappOrderTools").WhatsAppDemoOrder;
    handedOff: boolean;
};

export async function simulateWhatsAppBotMessage(restaurantId: string, body: string, aiEnabled: boolean, state: WhatsAppDemoState) {
    const messages: WhatsAppDemoMessage[] = [];
    if (state.handedOff) return { messages, handedOff: true };
    const [restaurant, { templates, replies }] = await Promise.all([
        getRestaurantTemplateData(restaurantId), getWhatsAppBotSettings(restaurantId),
    ]);
    if (!restaurant) throw new Error("Restaurante não encontrado.");
    const variables = buildRestaurantTemplateVariables(restaurant, { NOME_DO_CLIENTE: "Cliente" });
    const prepared: PreparedConversation = { state: state.history.length ? "continue" : "welcome", customerName: "Cliente" };
    const messageId = String(Date.now());
    const last = state.history[state.history.length - 1];
    if ((aiEnabled || (!onlyWhatsAppMenuLink(replies) && replies.order_status_found)) &&
        getPhoneCandidates(body).length && last?.fromMe && ORDER_PHONE_PROMPTS.includes(last.body)) {
        messages.push({ text: aiEnabled ? ORDER_PHONE_RETRY_TEXT : orderPhoneRetry(replies) });
    } else if (!(aiEnabled ? isAutomatedRestaurantWhatsAppText(body) : isAutomatedWhatsAppText(body)) && !isComandaMessage(body)) {
        await respondToBotMessage({
            restaurantId, sessionName: "", chatId: "", body, hasMedia: false, messageId, prepared,
            phone: null, restaurant, templates, variables, aiEnabled, replies, demoOrdering: true,
            sendTrackedText: async ({ text }) => { messages.push({ text }); return true; },
            sendTrackedMenu: async ({ rows = MENU_ROWS, description }) => {
                messages.push({ text: description ?? "Escolha uma opção para continuar:", options: rows }); return true;
            },
            answerFlow: async ({ flow, templates: flowTemplates }) => {
                messages.push({ text: renderBotFlowText(flow, flowTemplates, variables) });
                if (flow === "handoff") state.handedOff = true;
            },
            canBotRespond: async () => !state.handedOff,
            getAiReply: async input => (await import("./whatsappAi")).getWhatsAppAiReply({
                ...input, demo: { history: state.history, order: state.order },
            }),
        });
    }
    const timestamp = Math.floor(Date.now() / 1000);
    state.history = [...state.history, { id: messageId, timestamp, fromMe: false, body },
        ...messages.map((message, index) => ({
            id: messageId + ":" + index, timestamp, fromMe: true,
            body: message.options && !message.options[0]?.rowId.startsWith("order_confirm:")
                ? "Escolha uma opção:\n\n" + numberedMenu(message.options) : message.text,
        })),
    ].slice(-WHATSAPP_HISTORY_LIMIT);
    return { messages, handedOff: state.handedOff };
}

// The webhook captures incoming messages before reply processing. Coalesce AI
// turns before acquiring the lock; recheck immediately before actions and sends.
export async function processIncomingWhatsAppMessage(
    input: Parameters<typeof processIncomingWhatsAppMessageUnlocked>[0]
): Promise<void> {
    const { restaurantId, chatId, messageId } = input;
    const { aiEnabled } = await getWhatsAppBotSettings(restaurantId);
    const aiMode = aiEnabled && await hasIMenuPlusAccess(restaurantId);
    const explicitAction = isExplicitCrmRequest(input.body) || /^(?:confirmar(?:\s+\d{6})?|order_(?:confirm|edit|recover):[a-f0-9-]+)$/i.test(input.body.trim()) ||
        input.body.startsWith("order_reply:") || isComandaMessage(input.body) ||
        messageId.startsWith("legacy-");
    const eligible = aiMode && !explicitAction;
    const replyGuard = eligible ? () => retryWhatsAppInternalStep("verificar mensagem atual", () => isLatestWhatsAppInbound(messageId, async () => {
        const result = await query<{ provider_message_id: string | null }>(
            "SELECT provider_message_id FROM whatsapp_messages WHERE restaurant_id=$1 AND chat_id=$2 AND actor='customer' ORDER BY id DESC LIMIT 1",
            [restaurantId, chatId]
        );
        return result.rows[0]?.provider_message_id;
    })) : undefined;
    if (replyGuard) {
        await waitForWhatsAppReplyWindow();
        if (!(await replyGuard())) return;
    }
    return withAdvisoryLock(`${restaurantId}:${chatId}`, async () => {
        if (replyGuard && !(await replyGuard())) return;
        await processIncomingWhatsAppMessageUnlocked({ ...input, replyGuard, aiMode });
    });
}

export async function processWhatsAppMenuSelection({
    restaurantId,
    sessionName,
    chatId,
    selection,
}: {
    restaurantId: string;
    sessionName: string;
    chatId: string;
    selection: string;
}): Promise<void> {
    await processIncomingWhatsAppMessage({
        restaurantId,
        sessionName,
        chatId,
        body: selection,
        hasMedia: false,
        messageId: `legacy-selection:${Date.now()}`,
    });
}

export async function processWhatsAppMenuVoteFailed({
    reviewId,
    restaurantId,
    sessionName,
    chatId,
    messageId = `legacy-menu:${Date.now()}`,
}: {
    restaurantId: string;
    sessionName: string;
    chatId: string;
    messageId?: string;
    reviewId?: string;
}): Promise<void> {
    await processIncomingWhatsAppMessage({
        restaurantId,
        sessionName,
        chatId,
        body: reviewId ? "order_recover:" + reviewId : "menu",
        hasMedia: false,
        messageId,
    });
}

