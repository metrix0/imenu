import { isHumanHandoffActive } from "@/lib/services/whatsappHandoff";
import { WHATSAPP_AI_FAILURE, retryWhatsAppAiOperation } from "@/lib/services/whatsappAiRuntime";
import { trackOpenAiOperation } from "@/lib/services/openAiAlerts";
import { isLatestWhatsAppInbound, waitForWhatsAppReplyWindow } from "@/lib/services/whatsappConversationEngine";
import { isAutomatedWhatsAppText } from "@/lib/services/whatsappLoopProtection";
import { isSupportContactExcluded, SUPPORT_CONVERSATION_BLACKLISTED_SQL } from "@/lib/services/supportExclusions";
import { query, withAdvisoryLock } from "@/lib/database/sql";
import { retainSupportMedia, loadSupportMedia } from "@/lib/services/supportMedia";
import { SUPPORT_FAMILY_NAMES, SUPPORT_GIVEN_NAMES } from "@/lib/services/supportPersonNames";
import { recordDevAlert, resolveDevIncident } from "@/lib/dev/health";
import { retryOfficialWahaConnection } from "@/lib/services/wahaAlerts";
import {
    describeSupportMedia,
    generateSupportReply,
    classifySupportFollowup,
    type SupportReplyOptions,
} from "@/lib/services/supportAgent";
import {
    extractWahaPhone,
    findWahaSentTextSince,
    getWahaMessageMedia,
    type WahaDownloadedMedia,
    getWahaQrCode,
    getWahaRecentTextHistory,
    resolveWahaChatPhone,
    sendWahaText,
    SUPPORT_WAHA_SESSION_NAME,
    startWahaTyping,
    stopWahaTyping,
} from "@/lib/services/wahaClient";

export type SupportConnectionRow = {
    id: string;
    session_name: string;
    desired_state: "connected" | "disconnected";
    status: string;
    status_data: unknown;
    phone: string | null;
    push_name: string | null;
    qr_code_data: string | null;
    qr_updated_at: string | null;
    last_connected_at: string | null;
    last_disconnected_at: string | null;
    last_restart_at: string | null;
    last_event_at: string | null;
    last_error: string | null;
    bot_enabled: boolean;
    updated_at: string;
};

type ConversationRow = {
    id: string;
    chat_id: string;
    phone: string | null;
    customer_name: string | null;
    restaurant_id: string | null;
    mode: "ai" | "human";
    handoff_prompted_at: string | null;
};

function normalize(value: unknown): string {
    return String(value ?? "")
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .toLowerCase()
        .replace(/[^a-z0-9\s]/g, " ")
        .replace(/\s+/g, " ")
        .trim();
}

const SUPPORT_BULK_SILENCE_SECONDS = 20;

function getSupportScopedValue(sessionName: string, value: string): string {
    return sessionName === SUPPORT_WAHA_SESSION_NAME
        ? value
        : sessionName + ":" + value;
}

const KNOWN_INFRASTRUCTURE_QUOTA_MESSAGE =
    "Esse erro é uma indisponibilidade técnica do iMenu por limite do serviço. Não é problema da sua senha ou cadastro; o iMenu precisa restabelecê-lo.";
const QR_CODE_MESA_MESSAGE =
    "O iMenu QR Code Mesa e o Painel Garçom são gratuitos e sem limites. Ative em https://imenuapp.com.br/painel/mesas";

async function generateSupportReplyWithRetry(conversationId: string, options?: SupportReplyOptions) {
    return trackOpenAiOperation("support", () => retryWhatsAppAiOperation(
        () => options ? generateSupportReply(conversationId, options) : generateSupportReply(conversationId),
        (attempt, total, error) => console.warn(`[SUPPORT_WHATSAPP] AI reply transient failure; retrying ${attempt}/${total}:`, error)
    ));
}

export async function releaseExpiredSupportHandoffs(
    chatId?: string
): Promise<void> {
    await query(
        `
            UPDATE support_conversations c
            SET
                mode = 'ai',
                human_started_at = NULL,
                last_human_reply_at = NULL,
                handoff_prompted_at = NULL,
                updated_at = NOW()
            WHERE mode = 'human'
              AND NOT ${SUPPORT_CONVERSATION_BLACKLISTED_SQL}
              AND (ai_paused_until IS NULL OR ai_paused_until <= NOW())
              AND last_human_reply_at IS NOT NULL
              AND (
                    human_started_at <= NOW() - INTERVAL '12 hours'
                    OR last_human_reply_at <= NOW() - INTERVAL '30 minutes'
                  )
              AND ($1::text IS NULL OR chat_id = $1)
        `,
        [chatId || null]
    );
}

function phoneCandidates(value: string | null): string[] {
    let digits = String(value || "").replace(/\D/g, "");
    if (!digits) return [];

    if (digits.startsWith("0055")) digits = digits.slice(2);
    if (digits.startsWith("055") && digits.length >= 13) {
        digits = digits.slice(1);
    }
    if (
        digits.startsWith("0") &&
        (digits.length === 11 || digits.length === 12)
    ) {
        digits = digits.slice(1);
    }

    const values = new Set<string>();
    const addNational = (national: string) => {
        if (national.length !== 10 && national.length !== 11) return;
        values.add(national);
        values.add("55" + national);
    };

    if (
        digits.startsWith("55") &&
        (digits.length === 12 || digits.length === 13)
    ) {
        addNational(digits.slice(2));
    } else if (digits.length === 10 || digits.length === 11) {
        addNational(digits);
    } else {
        values.add(digits);
    }

    const nationalValues = [...values]
        .map((candidate) =>
            candidate.startsWith("55") &&
            (candidate.length === 12 || candidate.length === 13)
                ? candidate.slice(2)
                : candidate
        )
        .filter((candidate) => candidate.length === 10 || candidate.length === 11);

    for (const national of nationalValues) {
        if (national.length === 11 && national[2] === "9") {
            addNational(national.slice(0, 2) + national.slice(3));
        } else if (
            national.length === 10 &&
            /^[6-9]$/.test(national[2] || "")
        ) {
            addNational(national.slice(0, 2) + "9" + national.slice(2));
        }
    }

    return [...values];
}

type SupportContactRules = {
    phone: string | null;
    blockedHandoff: boolean;
    unresolvedLid: boolean;
};

// Resolve LIDs before matching phone aliases. If a previously unseen LID cannot
// be resolved, fail closed: no message history, media or AI processing.
async function getSupportContactRules(
    sessionName: string,
    chatId: string
): Promise<SupportContactRules> {
    const scopedChatId = getSupportScopedValue(sessionName, chatId);
    const existing = await query<{ phone: string | null }>(
        "SELECT phone FROM support_conversations WHERE chat_id = $1 LIMIT 1",
        [scopedChatId]
    );
    const resolved = await resolveWahaChatPhone(sessionName, chatId);
    const phone = resolved ||
        existing.rows[0]?.phone ||
        (!chatId.endsWith("@lid") ? chatId.split("@")[0].replace(/\D/g, "") : null) ||
        null;
    const candidates = phoneCandidates(phone);
    const flags = await query<{ blocked_handoff: boolean }>(
        `SELECT COALESCE(bool_or(blocked_handoff), false) AS blocked_handoff
         FROM support_conversations
         WHERE chat_id = $2
            OR regexp_replace(COALESCE(phone, ''), '[^0-9]', '', 'g') = ANY($1::text[])`,
        [candidates, scopedChatId]
    );
    return {
        phone,
        blockedHandoff: flags.rows[0]?.blocked_handoff || false,
        unresolvedLid: chatId.endsWith("@lid") && !candidates.length,
    };
}

export async function isSupportConversationBlacklisted(conversationId: string): Promise<boolean> {
    const current = await query<{ phone: string | null; chat_id: string }>(
        "SELECT phone, chat_id FROM support_conversations WHERE id = $1 LIMIT 1",
        [conversationId]
    );
    const conversation = current.rows[0];
    if (!conversation) return true;
    if (await isSupportContactExcluded({ phone: conversation.phone, chatId: conversation.chat_id })) return true;
    return !phoneCandidates(conversation.phone).length;
}

async function findSingleRestaurantId(
    phone: string | null
): Promise<string | null> {
    const candidates = phoneCandidates(phone);
    if (!candidates.length) return null;

    const result = await query<{ id: string }>(
        `
            SELECT DISTINCT r.id
            FROM restaurants r
            LEFT JOIN auth.users u ON u.id = r.user_id
            WHERE regexp_replace(COALESCE(r.phone, ''), '[^0-9]', '', 'g') = ANY($1::text[])
               OR regexp_replace(COALESCE(r.store_whatsapp, ''), '[^0-9]', '', 'g') = ANY($1::text[])
               OR regexp_replace(COALESCE(u.raw_user_meta_data->>'phone', ''), '[^0-9]', '', 'g') = ANY($1::text[])
            LIMIT 2
        `,
        [candidates]
    );

    return result.rows.length === 1 ? result.rows[0].id : null;
}

async function isSupportBulkSilenced(
    restaurantId: string | null,
    chatId: string
): Promise<boolean> {
    const result = await query(
        `
            SELECT 1
            FROM whatsapp_outbound_messages
            WHERE status = 'sent'
              AND dedupe_key LIKE 'support:bulk:%'
              AND updated_at >= NOW() - ($3 * INTERVAL '1 second')
              AND (
                    ($1::uuid IS NOT NULL AND restaurant_id = $1)
                    OR chat_id = $2
                  )
            LIMIT 1
        `,
        [restaurantId, chatId, SUPPORT_BULK_SILENCE_SECONDS]
    );

    return result.rowCount > 0;
}

export async function isSecondaryBlastRecipient(input: {
    sessionName: string;
    chatId: string;
}): Promise<boolean> {
    const resolvedPhone =
        (await resolveWahaChatPhone(input.sessionName, input.chatId)) ||
        String(input.chatId).split("@")[0].replace(/\D/g, "") ||
        null;
    if (await isSupportContactExcluded({ chatId: input.chatId, phone: resolvedPhone })) {
        // Keep excluded contacts eligible for incoming history storage.
        return true;
    }
    const chatIds = new Set<string>([
        input.chatId.replace("@s.whatsapp.net", "@c.us"),
    ]);
    const phones = phoneCandidates(resolvedPhone).filter(
        (candidate) => candidate.startsWith("55") &&
            (candidate.length === 12 || candidate.length === 13)
    );
    for (const phone of phones) chatIds.add(phone + "@c.us");

    const result = await query(
        `
            SELECT 1 FROM whatsapp_outbound_messages
            WHERE status = 'sent'
              AND (
                  dedupe_key LIKE 'support:bulk:blast:%'
                  OR dedupe_key LIKE 'support:bulk:abandoned:%'
                  OR dedupe_key LIKE 'support:payout:%'
              )
              AND chat_id = ANY($1::text[])
            UNION ALL
            SELECT 1 FROM support_blast_recipients r
            JOIN support_blast_campaigns c ON c.id = r.campaign_id
            WHERE r.status = 'sent' AND c.sender = 'blast'
              AND r.sent_at >= NOW() - INTERVAL '60 days'
              AND r.phone = ANY($2::text[])
            UNION ALL
            SELECT 1 FROM support_conversations
            WHERE chat_id = $3 AND mode = 'ai'
            LIMIT 1
        `,
        [[...chatIds], phones, getSupportScopedValue(input.sessionName, input.chatId)]
    );

    return result.rowCount > 0;
}

export async function getSupportConnectionForSession(
    sessionName: string
): Promise<SupportConnectionRow | null> {
    const result = await query<SupportConnectionRow>(
        "SELECT * FROM support_whatsapp_connection WHERE session_name = $1 LIMIT 1",
        [sessionName]
    );
    return result.rows[0] || null;
}

export async function handleSupportSessionStatus(input: {
    connection: SupportConnectionRow;
    status: string;
    statusData: unknown;
    meId?: unknown;
    pushName?: unknown;
    sourceEventTime?: number | null;
}): Promise<void> {
    const {
        connection,
        status,
        statusData,
        meId,
        pushName,
        sourceEventTime,
    } = input;

    if (sourceEventTime && connection.last_event_at) {
        const lastEventTime = new Date(connection.last_event_at).getTime();
        if (
            Number.isFinite(lastEventTime) &&
            sourceEventTime + 5_000 < lastEventTime
        ) {
            return;
        }
    }

    const monitorConnection = connection.desired_state === "connected" &&
        process.env.IMENU_SUPPORT_PUBLIC_URL?.trim().replace(/\/+$/, "") === "https://www.imenuapp.com.br";
    const incidentKey = `waha:session:${connection.session_name}`;
    const disconnected = ["FAILED", "STOPPED", "SCAN_QR_CODE", "PASSKEY_REQUIRED", "PASSKEY_CONFIRMATION_REQUIRED"].includes(status);
    if (monitorConnection && connection.last_connected_at && disconnected) {
        const label = connection.session_name === SUPPORT_WAHA_SESSION_NAME ? "Suporte" : "Blast";
        await recordDevAlert({
            source: "waha",
            title: `WhatsApp ${label} desconectado`,
            message: `A sessão de WhatsApp ${label} perdeu a conexão (WAHA: ${status}). Confira a conexão no painel.`,
            severity: "critical",
            trigger: "alarm",
            operation: `Sessão WhatsApp ${label}`,
            incidentKey,
        });
    }

    let qrCode: string | null = null;
    if (status === "SCAN_QR_CODE") {
        qrCode = await getWahaQrCode(connection.session_name);
    }

    await query(
        "UPDATE support_whatsapp_connection SET status = $1, status_data = $2::jsonb, phone = COALESCE($3, phone), push_name = COALESCE($4, push_name), qr_code_data = $5, qr_updated_at = CASE WHEN $5::text IS NULL THEN NULL ELSE NOW() END, last_connected_at = CASE WHEN $1 = 'WORKING' THEN NOW() ELSE last_connected_at END, last_disconnected_at = CASE WHEN $1 IN ('FAILED','STOPPED') THEN NOW() ELSE last_disconnected_at END, last_event_at = NOW(), last_error = CASE WHEN $1 = 'FAILED' THEN 'A sessão de suporte não conseguiu se reconectar.' WHEN $1 = 'WORKING' THEN NULL ELSE last_error END, updated_at = NOW() WHERE id = $6",
        [
            status,
            JSON.stringify(statusData ?? null),
            meId ? extractWahaPhone(meId) : null,
            typeof pushName === "string" && pushName.trim()
                ? pushName.trim()
                : null,
            qrCode,
            connection.id,
        ]
    );

    if (monitorConnection && status === "WORKING") {
        await resolveDevIncident(incidentKey);
    }

    if (
        (status === "FAILED" || status === "STOPPED") &&
        connection.desired_state === "connected"
    ) {
        const lastRestart = connection.last_restart_at
            ? new Date(connection.last_restart_at).getTime()
            : 0;

        if (Date.now() - lastRestart > 60_000) {
            await retryOfficialWahaConnection(connection.session_name, status);
        }
    }
}

async function resetExpiredSupportHandoffPrompt(chatId: string): Promise<void> {
    await query(
        "UPDATE support_conversations SET handoff_prompted_at = NULL, updated_at = NOW() WHERE chat_id = $1 AND mode = 'ai' AND handoff_prompted_at IS NOT NULL AND last_inbound_at <= NOW() - INTERVAL '12 hours'",
        [chatId]
    );
}

// Fill gaps for new conversations (and phone/LID aliases) from successfully sent
// blasts already stored per recipient. No additional WhatsApp requests are needed.
async function syncSentBlastHistory(
    conversationId: string,
    phone: string | null,
    sessionName: string
): Promise<void> {
    const candidates = phoneCandidates(phone).filter((value) => value.startsWith("55"));
    if (!candidates.length) return;

    try {
        await query(
            `WITH recent_blasts AS (
                 SELECT r.id, r.message, r.sent_at
                 FROM support_blast_recipients r
                 JOIN support_blast_campaigns c ON c.id = r.campaign_id
                 WHERE r.status = 'sent' AND r.phone = ANY($2::text[])
                   AND c.sender = $3
                 ORDER BY r.sent_at DESC LIMIT 20
             )
             INSERT INTO support_messages (conversation_id, direction, body, dedupe_key, send_status, created_at)
             SELECT $1::uuid, 'outbound', b.message, 'support:blast-recipient:' || b.id::text, 'sent', b.sent_at
             FROM recent_blasts b
             WHERE NOT EXISTS (
                 SELECT 1 FROM support_messages m
                 WHERE m.conversation_id = $1::uuid AND m.direction = 'outbound' AND m.body = b.message
                   AND m.created_at BETWEEN b.sent_at - INTERVAL '5 minutes' AND b.sent_at + INTERVAL '5 minutes'
             )
             ON CONFLICT (dedupe_key) WHERE dedupe_key IS NOT NULL DO NOTHING`,
            [
                conversationId,
                candidates,
                sessionName === SUPPORT_WAHA_SESSION_NAME ? "support" : "blast",
            ]
        );
    } catch (error) {
        console.warn("[SUPPORT_WHATSAPP] blast_history_sync_failed:", error);
    }
}

async function prepareConversation(input: {
    sessionName: string;
    chatId: string;
    customerName: string | null;
    currentMessageId: string;
    rules: SupportContactRules;
}): Promise<ConversationRow> {
    const conversationChatId = getSupportScopedValue(
        input.sessionName,
        input.chatId
    );

    return withAdvisoryLock("support:" + conversationChatId, async () => {
        const resolvedPhone = input.rules.phone;

        await releaseExpiredSupportHandoffs(conversationChatId);
        await resetExpiredSupportHandoffPrompt(conversationChatId);

        const existing = await query<ConversationRow>(
            "SELECT id, chat_id, phone, customer_name, restaurant_id, mode, handoff_prompted_at FROM support_conversations WHERE chat_id = $1 LIMIT 1",
            [conversationChatId]
        );

        const current = existing.rows[0] || null;
        const restaurantId =
            current?.restaurant_id ||
            (await findSingleRestaurantId(resolvedPhone));

        if (!current) {
            const inserted = await query<ConversationRow>(
                "INSERT INTO support_conversations (chat_id, phone, customer_name, restaurant_id, blocked_handoff, last_inbound_at, updated_at) VALUES ($1, $2, $3, $4, $5, NOW(), NOW()) RETURNING id, chat_id, phone, customer_name, restaurant_id, mode, handoff_prompted_at",
                [
                    conversationChatId,
                    resolvedPhone,
                    input.customerName,
                    restaurantId,
                    input.rules.blockedHandoff,
                ]
            );
            const conversation = inserted.rows[0];

            try {
                const history = await getWahaRecentTextHistory(
                    input.sessionName,
                    input.chatId,
                    input.currentMessageId,
                    5
                );

                for (const message of history) {
                    await query(
                        "INSERT INTO support_messages (conversation_id, direction, body, provider_message_id, send_status, created_at) VALUES ($1, $2, $3, $4, $5, to_timestamp($6)) ON CONFLICT (provider_message_id) WHERE provider_message_id IS NOT NULL DO NOTHING",
                        [
                            conversation.id,
                            message.fromMe ? "outbound" : "inbound",
                            message.body,
                            getSupportScopedValue(
                                input.sessionName,
                                message.id
                            ),
                            message.fromMe ? "sent" : "received",
                            message.timestamp,
                        ]
                    );
                }
            } catch (error) {
                console.warn(
                    "[SUPPORT_WHATSAPP] history_backfill_failed:",
                    error
                );
            }

            await syncSentBlastHistory(conversation.id, resolvedPhone, input.sessionName);
            return conversation;
        }

        const updated = await query<ConversationRow>(
            "UPDATE support_conversations SET phone = COALESCE($2, phone), customer_name = COALESCE($3, customer_name), restaurant_id = COALESCE(restaurant_id, $4), blocked_handoff = blocked_handoff OR $5, followup_state = NULL, last_inbound_at = NOW(), updated_at = NOW() WHERE id = $1 RETURNING id, chat_id, phone, customer_name, restaurant_id, mode, handoff_prompted_at",
            [
                current.id,
                resolvedPhone,
                input.customerName,
                restaurantId,
                input.rules.blockedHandoff,
            ]
        );
        await syncSentBlastHistory(updated.rows[0].id, resolvedPhone, input.sessionName);
        return updated.rows[0];
    });
}

function isQrCodeMesaQuestion(body: string): boolean {
    const value = normalize(body);
    const mentionsQrCodeMesa =
        value.includes("qr code mesa") ||
        (value.includes("qr code") && value.includes("mesa"));
    if (!mentionsQrCodeMesa) return false;

    return [
        "preco",
        "valor",
        "custa",
        "custo",
        "mensal",
        "mensalidade",
        "taxa",
        "ativar",
        "ativacao",
        "contratar",
        "assinar",
        "link",
        "pagina",
        "onde",
    ].some((term) => value.includes(term));
}

function isInitialHelpGreeting(body: string): boolean {
    return normalize(body) === "ola preciso de ajuda com o imenu";
}

function shouldIgnoreAutomatedSupportMessage(input: {
    originalBody: string;
    messageBody: string;
}): boolean {
    if (isAutomatedWhatsAppText(input.originalBody)) return true;

    if (
        !input.originalBody &&
        input.messageBody.startsWith("[Imagem]")
    ) {
        const imageValue = normalize(input.messageBody);
        const isPromotionalImage =
            imageValue.includes("imagem promocional") ||
            imageValue.includes("promocao") ||
            imageValue.includes("novidades");
        const hasPromotionalCallToAction = [
            "peca pelo link",
            "ifood",
            "instagram",
            "whatsapp",
            "cta",
        ].some((term) => imageValue.includes(term));

        if (isPromotionalImage && hasPromotionalCallToAction) {
            return true;
        }
    }

    return false;
}

function isKnownInfrastructureQuotaError(body: string): boolean {
    const raw = body.toLowerCase();
    const value = normalize(body);

    return (
        raw.includes("exceed_cached_egress_quota") ||
        value.includes("exceed cached egress quota") ||
        value.includes("exceed capped egress quota") ||
        value.includes("cota de egress em cache") ||
        value.includes("cota de trafego em cache") ||
        value.includes("cota de saida em cache")
    );
}

// A new WhatsApp ID is not a new question when the same short message
// repeats after the bot already responded. Keep genuine new messages working.
async function hasRepliedToRepeatedShortMessage(
    conversationId: string,
    messageId: string,
    body: string
): Promise<boolean> {
    const result = await query<{ already_answered: boolean }>(
        `SELECT EXISTS (
            SELECT 1 FROM support_messages previous
            WHERE previous.conversation_id = $1
              AND previous.direction = 'inbound'
              AND previous.body = $3
              AND previous.provider_message_id IS DISTINCT FROM $2
              AND previous.created_at >= NOW() - INTERVAL '30 minutes'
              AND EXISTS (
                  SELECT 1 FROM support_messages reply
                  WHERE reply.conversation_id = $1
                    AND reply.direction = 'outbound'
                    AND reply.send_status = 'sent'
                    AND reply.dedupe_key IS NOT NULL
                    AND reply.created_at > previous.created_at
              )
              AND NOT EXISTS (
                  SELECT 1 FROM support_messages different
                  WHERE different.conversation_id = $1
                    AND different.direction = 'inbound'
                    AND different.body <> $3
                    AND different.created_at > previous.created_at
                    AND different.provider_message_id IS DISTINCT FROM $2
              )
        ) AS already_answered`,
        [conversationId, messageId, body]
    );
    return result.rows[0]?.already_answered === true;
}

async function isLatestInboundMessage(
    conversationId: string,
    messageId: string
): Promise<boolean> {
    return isLatestWhatsAppInbound(messageId, async () => {
        const result = await query<{ provider_message_id: string | null }>(
            "SELECT provider_message_id FROM support_messages WHERE conversation_id = $1 AND direction = 'inbound' ORDER BY created_at DESC, id DESC LIMIT 1",
            [conversationId]
        );
        return result.rows[0]?.provider_message_id;
    });
}

const SUPPORT_BUSINESS_NAME_TERMS = new Set([
    "restaurante", "pizzaria", "hamburgueria", "lanchonete", "delivery", "loja", "bar",
    "acai", "sushi", "burger", "cafe", "padaria", "doceria", "confeitaria", "marmitaria",
    "massa", "massas", "doce", "doces", "salgado", "salgados", "lanche", "lanches",
    "sabor", "sabores", "mercearia", "mercado", "emporio", "burgers",
]);
const SUPPORT_NAME_PARTICLES = new Set(["da", "das", "de", "do", "dos", "e", "d"]);

function getPersonName(value: string | null): string | null {
    const raw = String(value || "").trim().normalize("NFC");
    if (!raw || raw.length > 60) return null;

    const words = raw.split(/\s+/);
    if (words.length > 4 || words.some((word) => !/^\p{L}+(?:['-]\p{L}+)*$/u.test(word))) return null;

    const firstName = words[0];
    if (!SUPPORT_GIVEN_NAMES.has(normalize(firstName))) return null;

    const normalizedWords = normalize(raw).split(" ");
    if (normalizedWords.some((word) => SUPPORT_BUSINESS_NAME_TERMS.has(word))) return null;
    if (SUPPORT_NAME_PARTICLES.has(normalizedWords[normalizedWords.length - 1])) return null;
    if (!normalizedWords.slice(1).every((word) =>
        SUPPORT_GIVEN_NAMES.has(word) || SUPPORT_FAMILY_NAMES.has(word) || SUPPORT_NAME_PARTICLES.has(word)
    )) return null;

    return firstName.charAt(0).toLocaleUpperCase("pt-BR") + firstName.slice(1).toLocaleLowerCase("pt-BR");
}

const GREETING_RETRY_DUE = "[Saudação: primeira tentativa] ";
const GREETING_RETRY_FAILED = "[Saudação: segunda tentativa] ";

export async function sendTrackedSupportText(input: {
    conversationId: string;
    sessionName: string;
    chatId: string;
    text: string;
    dedupeKey: string;
    replaceUnsentText?: boolean;
    humanIntroduction?: boolean;
    greetingAttempt?: "initial" | "retry";
    model?: string | null;
    inputTokens?: number | null;
    outputTokens?: number | null;
}): Promise<boolean> {
    if (await isSupportConversationBlacklisted(input.conversationId)) return false;
    const existing = await query<{
        id: string;
        body: string;
        send_status: string;
    }>(
        "SELECT id, body, send_status FROM support_messages WHERE dedupe_key = $1 LIMIT 1",
        [input.dedupeKey]
    );

    let messageId = existing.rows[0]?.id;
    const body = input.replaceUnsentText && existing.rows[0]?.send_status !== "sent" ? input.text : existing.rows[0]?.body || input.text;

    if (!messageId) {
        const inserted = await query<{ id: string }>(
            "INSERT INTO support_messages (conversation_id, direction, body, dedupe_key, send_status, model, input_tokens, output_tokens) VALUES ($1, 'outbound', $2, $3, 'pending', $4, $5, $6) RETURNING id",
            [
                input.conversationId,
                body,
                input.dedupeKey,
                input.model || null,
                input.inputTokens ?? null,
                input.outputTokens ?? null,
            ]
        );
        messageId = inserted.rows[0].id;
    } else if (existing.rows[0].send_status === "sent") {
        return true;
    } else if (input.humanIntroduction && existing.rows[0].send_status === "pending") {
        throw new Error("A primeira resposta ainda não teve o envio confirmado.");
    }

    if (input.replaceUnsentText && existing.rows[0] && existing.rows[0].send_status !== "sent") {
        await query("UPDATE support_messages SET body=$2 WHERE id=$1 AND send_status <> 'sent'",[messageId,body]);
    }
    let sendConfirmed = false;
    try {
        // Close the window where this contact could be blacklisted mid-reply.
        if (await isSupportConversationBlacklisted(input.conversationId)) {
            await query("DELETE FROM support_messages WHERE id = $1 AND send_status = 'pending'", [messageId]);
            return false;
        }
        if (input.greetingAttempt) {
            await sendWahaText(input.sessionName, input.chatId, body, { reportFailure: false });
        } else {
            await sendWahaText(input.sessionName, input.chatId, body);
        }
        sendConfirmed = true;
        await query(
            "UPDATE support_messages SET send_status = 'sent', error = NULL WHERE id = $1",
            [messageId]
        );
        await query(
            `UPDATE support_conversations
             SET last_outbound_at = NOW(), updated_at = NOW(),
                 human_started_at = CASE
                     WHEN mode = 'human' AND $2::boolean AND last_human_reply_at IS NULL THEN NOW()
                     ELSE human_started_at
                 END,
                 last_human_reply_at = CASE WHEN mode = 'human' AND $2::boolean THEN NOW() ELSE last_human_reply_at END
             WHERE id = $1`,
            [input.conversationId, !input.model && (input.dedupeKey.startsWith("support:human:") || input.dedupeKey.startsWith("support:draft:"))]
        );
        return true;
    } catch (error) {
        // A database failure after WAHA acknowledged the send must never queue a resend.
        if ((input.greetingAttempt || input.humanIntroduction) && sendConfirmed) throw error;
        const detail = error instanceof Error ? error.message : "WAHA send failed";
        const prefix = input.greetingAttempt === "initial" ? GREETING_RETRY_DUE
            : input.greetingAttempt === "retry" ? GREETING_RETRY_FAILED : "";
        await query(
            "UPDATE support_messages SET send_status = 'failed', error = $2 WHERE id = $1",
            [messageId, (prefix + detail).slice(0, 500)]
        );
        if (input.greetingAttempt) return false;
        throw error;
    }
}

type FailedSupportGreeting = {
    id: string;
    conversation_id: string;
    chat_id: string;
    body: string;
    dedupe_key: string;
    created_at: string;
    inbound_at: string;
    error: string;
    eligible: boolean;
};

async function hasSubsequentSupportReply(greeting: FailedSupportGreeting): Promise<boolean> {
    const { rows } = await query<{ replied: boolean }>(
        `SELECT EXISTS (
            SELECT 1 FROM support_messages reply
            WHERE reply.conversation_id = $1 AND reply.direction = 'outbound'
              AND reply.send_status = 'sent' AND reply.created_at > $2
              AND (reply.dedupe_key IS NULL OR reply.dedupe_key LIKE 'support:human:%'
                   OR reply.dedupe_key LIKE 'support:draft:%' OR EXISTS (
                       SELECT 1 FROM support_messages incoming
                       WHERE incoming.conversation_id = reply.conversation_id AND incoming.direction = 'inbound'
                         AND incoming.created_at > $3
                         AND starts_with(reply.dedupe_key, incoming.provider_message_id || ':')
                   ))
        ) AS replied`, [greeting.conversation_id, greeting.created_at, greeting.inbound_at]
    );
    return rows[0]?.replied === true;
}

export async function recoverFailedSupportGreetings(): Promise<void> {
    const { rows } = await query<FailedSupportGreeting>(
        `SELECT g.id, g.conversation_id, c.chat_id, g.body, g.dedupe_key, g.created_at, g.error,
                incoming.created_at AS inbound_at,
                (c.mode = 'ai' AND w.desired_state = 'connected' AND w.bot_enabled) AS eligible
         FROM support_messages g
         JOIN support_conversations c ON c.id = g.conversation_id
         JOIN support_messages incoming ON incoming.provider_message_id = left(g.dedupe_key, -9)
              AND incoming.conversation_id = g.conversation_id AND incoming.direction = 'inbound'
         JOIN support_whatsapp_connection w ON w.session_name = $1
         WHERE g.direction = 'outbound' AND g.send_status = 'failed' AND right(g.dedupe_key, 9) = ':greeting'
           AND g.created_at BETWEEN NOW() - INTERVAL '5 minutes' AND NOW() - INTERVAL '30 seconds'
           AND (starts_with(g.error, $2) OR starts_with(g.error, $3))
         ORDER BY g.created_at LIMIT 3`, [SUPPORT_WAHA_SESSION_NAME, GREETING_RETRY_DUE, GREETING_RETRY_FAILED]
    );

    for (const greeting of rows) {
        try {
            await withAdvisoryLock("support-reply:" + greeting.chat_id, async () => {
                const retryFailed = greeting.error.startsWith(GREETING_RETRY_FAILED);
                const detail = greeting.error.slice((retryFailed ? GREETING_RETRY_FAILED : GREETING_RETRY_DUE).length);
                const clearRecovery = () => query(
                    "UPDATE support_messages SET error = $3 WHERE id = $1 AND send_status = 'failed' AND error = $2",
                    [greeting.id, greeting.error, detail]
                );
                if (!greeting.eligible || await hasSubsequentSupportReply(greeting)) {
                    await clearRecovery();
                    return;
                }

                // A timed-out request can still have sent the message. If WAHA cannot
                // read its history, leave the failure for the next recovery run.
                const sent = await findWahaSentTextSince(
                    SUPPORT_WAHA_SESSION_NAME, greeting.chat_id, greeting.body, new Date(greeting.created_at).getTime()
                );
                if (sent) {
                    await query(
                        `WITH confirmed AS (
                             UPDATE support_messages SET send_status = 'sent', error = NULL
                             WHERE id = $1 AND send_status = 'failed' AND error = $2 RETURNING conversation_id
                         )
                         UPDATE support_conversations c SET last_outbound_at = GREATEST(last_outbound_at, to_timestamp($3)),
                             updated_at = NOW() FROM confirmed WHERE c.id = confirmed.conversation_id`,
                        [greeting.id, greeting.error, sent.timestamp]
                    );
                    return;
                }
                if (await hasSubsequentSupportReply(greeting) || await isSupportConversationBlacklisted(greeting.conversation_id)) {
                    await clearRecovery();
                    return;
                }

                if (retryFailed) {
                    const alert = await recordDevAlert({
                        source: "waha", severity: "critical", trigger: "alarm", repeatAlarm: false,
                        title: "ALARM TRIGGER · WhatsApp Suporte: falha no envio da saudação",
                        message: "A saudação automática falhou duas vezes e a conversa segue sem resposta.",
                        operation: "Envio WhatsApp Suporte", deliveryKey: "waha:support-greeting:" + greeting.id,
                    });
                    if (!alert.deliveryError) await clearRecovery();
                    return;
                }

                // Claim the one retry before calling WAHA. A concurrent job must not send it again.
                const claimed = await query(
                    `UPDATE support_messages g SET error = $3
                     WHERE g.id = $1 AND g.send_status = 'failed' AND g.error = $2
                       AND EXISTS (SELECT 1 FROM support_conversations c, support_whatsapp_connection w
                                   WHERE c.id = g.conversation_id AND c.mode = 'ai' AND w.session_name = $4
                                     AND w.desired_state = 'connected' AND w.bot_enabled)`,
                    [greeting.id, greeting.error, detail, SUPPORT_WAHA_SESSION_NAME]
                );
                if (!claimed.rowCount) return;
                await sendTrackedSupportText({
                    conversationId: greeting.conversation_id, sessionName: SUPPORT_WAHA_SESSION_NAME,
                    chatId: greeting.chat_id, text: greeting.body, dedupeKey: greeting.dedupe_key, greetingAttempt: "retry",
                });
            });
        } catch (error) {
            console.warn("[SUPPORT_WHATSAPP] greeting recovery failed:", error);
        }
    }
}

export async function markSupportHumanTakeover(input: {
    sessionName: string;
    chatId: string;
    body?: string;
}): Promise<void> {
    const conversationChatId = getSupportScopedValue(
        input.sessionName,
        input.chatId
    );
    const result = await query<{ id: string }>(
        `
            UPDATE support_conversations
            SET
                mode = 'human',
                followup_state = NULL,
                human_started_at = CASE
                    WHEN mode = 'human'
                     AND human_started_at IS NOT NULL
                     AND last_human_reply_at IS NOT NULL
                     AND human_started_at > NOW() - INTERVAL '12 hours'
                    THEN human_started_at
                    ELSE NOW()
                END,
                last_human_reply_at = NOW(),
                last_outbound_at = NOW(),
                updated_at = NOW()
            WHERE chat_id = $1
            RETURNING id
        `,
        [conversationChatId]
    );

    const conversationId = result.rows[0]?.id;
    if (conversationId && input.body?.trim()) {
        await query(
            "INSERT INTO support_messages (conversation_id, direction, body, send_status) VALUES ($1, 'outbound', $2, 'sent')",
            [conversationId, input.body.trim()]
        );
    }
}

async function getSupportAutomaticReply(input: {
    conversationId: string; customerName: string | null; originalBody: string; intentBody: string;
    messageBody: string; hasMedia: boolean; mediaProcessingFailed: boolean; unsupportedMedia: boolean;
}): Promise<{text:string;kind:string} | null> {
    if (isInitialHelpGreeting(input.intentBody)) {
        const personName = getPersonName(input.customerName);
        return {kind:"greeting", text:personName ? "Olá, " + personName + "! Como podemos ajudar você hoje?" : "Olá! Como podemos ajudar você hoje?"};
    }
    if (isKnownInfrastructureQuotaError(input.messageBody)) return {kind:"known-infrastructure",text:KNOWN_INFRASTRUCTURE_QUOTA_MESSAGE};
    if (isQrCodeMesaQuestion(input.intentBody)) return {kind:"qr-code-mesa",text:QR_CODE_MESA_MESSAGE};
    if (input.hasMedia && !input.originalBody && (input.mediaProcessingFailed || input.unsupportedMedia)) {
        return {kind:"media",text:input.unsupportedMedia
            ? "Consigo analisar imagens e áudios, mas ainda não esse tipo de arquivo. Pode explicar por texto?"
            : "Não consegui analisar essa mídia agora. Pode reenviar ou explicar por texto?"};
    }
    return null;
}

// Drafts use the same shortcuts and model, but do not send, take over, or update the live account selection.
export async function generateSupportReplyDraft(conversationId:string, mcpBaseUrl?:string):Promise<string | null> {
    if (await isSupportConversationBlacklisted(conversationId)) throw new Error("Support AI disabled for this contact.");
    const {rows:[latest]} = await query<{id:string;body:string;customer_name:string|null}>(
        `SELECT m.id,m.body,c.customer_name FROM support_messages m JOIN support_conversations c ON c.id=m.conversation_id
         WHERE m.conversation_id=$1 AND m.direction='inbound' ORDER BY m.created_at DESC,m.id DESC LIMIT 1`,[conversationId]);
    if (!latest) return null;
    const media = await loadSupportMedia(latest.id);
    let messageBody = latest.body;
    let originalBody = media?.originalBody ?? latest.body;
    let intentBody = originalBody;
    let unsupportedMedia = messageBody.includes("[Mídia não suportada:");
    let mediaProcessingFailed = messageBody.includes("[Mídia não pôde ser analisada]") || messageBody === "[Mídia enviada]";
    const isAnalyzed = messageBody.startsWith("[Imagem]\n") || messageBody.startsWith("[Áudio transcrito]\n");
    if (!media && isAnalyzed) {
        originalBody = messageBody.includes("\nLegenda: ") ? messageBody.split("\nLegenda: ")[1].split("\nAnálise: ")[0] : "";
        intentBody = originalBody;
    }
    if (messageBody.startsWith("[Áudio transcrito]\n")) intentBody = messageBody.slice("[Áudio transcrito]\n".length).split("\nLegenda: ")[0];
    if (media && (!isAnalyzed || media.mimetype.startsWith("image/"))) {
        try {
            ({messageBody,intentBody,unsupportedMedia} = await describeSupportMedia(media,originalBody));
            mediaProcessingFailed = false;
        } catch (error) {
            console.warn("[SUPPORT_WHATSAPP] draft_media_processing_failed:", error);
            mediaProcessingFailed = true;
            messageBody = (originalBody ? originalBody + "\n" : "") + "[Mídia não pôde ser analisada]";
        }
    }
    if (!media && (mediaProcessingFailed || unsupportedMedia)) {
        originalBody = originalBody.replace(/(?:\n)?\[Mídia (?:enviada|não pôde ser analisada|não suportada:[^\]]*)\]$/,"").trim();
        intentBody = originalBody;
    }
    const automatic = await getSupportAutomaticReply({conversationId,customerName:latest.customer_name,originalBody,intentBody,messageBody,
        hasMedia:!!media || mediaProcessingFailed || unsupportedMedia || isAnalyzed,mediaProcessingFailed,unsupportedMedia});
    const pendingImage = !!media?.mimetype.startsWith("image/") && !mediaProcessingFailed;
    if (automatic && !pendingImage) return automatic.text;
    const reply = await generateSupportReplyWithRetry(conversationId,{draft:true,mcpBaseUrl,
        messageOverride:{id:latest.id,body:messageBody}});
    if (reply.imageBody && !reply.handoffState) {
        if (shouldIgnoreAutomatedSupportMessage({originalBody,messageBody:reply.imageBody})) return null;
        const imageAutomatic = await getSupportAutomaticReply({conversationId,customerName:latest.customer_name,originalBody,intentBody,
            messageBody:reply.imageBody,hasMedia:true,mediaProcessingFailed:false,unsupportedMedia:false});
        if (imageAutomatic) return imageAutomatic.text;
    }
    return reply.skipReply ? null : reply.text;
}

export async function processSupportIncomingWhatsAppMessage(input: {
    sessionName: string;
    chatId: string;
    body: string;
    hasMedia: boolean;
    messageId: string;
    customerName: string | null;
    botEnabled: boolean;
}): Promise<void | "unresolved_lid"> {
    let rules = await getSupportContactRules(input.sessionName, input.chatId);
    // A new WhatsApp LID can take a moment to become resolvable.
    for (let retry = 0; rules.unresolvedLid && retry < 3; retry++) {
        await new Promise<void>(resolve => setTimeout(resolve, 2_000));
        rules = await getSupportContactRules(input.sessionName, input.chatId);
    }
    if (rules.unresolvedLid) return "unresolved_lid";
    const excluded = await isSupportContactExcluded({ chatId: input.chatId, phone: rules.phone });
    const conversation = await prepareConversation({
        sessionName: input.sessionName,
        chatId: input.chatId,
        customerName: input.customerName,
        currentMessageId: input.messageId,
        rules,
    });
    const storageMessageId = getSupportScopedValue(
        input.sessionName,
        input.messageId
    );
    const originalBody = input.body.trim();
    let messageBody =
        originalBody ||
        (input.hasMedia ? "[Mídia enviada]" : "[Mensagem vazia]");
    let intentBody = originalBody;
    let mediaProcessingFailed = false;
    let unsupportedMedia = false;

    let retainedMedia: WahaDownloadedMedia | null = null;
    if (input.hasMedia && !excluded) {
        try {
            retainedMedia = await getWahaMessageMedia(input.sessionName,input.chatId,input.messageId);
            if (!retainedMedia) throw new Error("WAHA returned no downloadable media");
            if (conversation.mode === "ai" && input.botEnabled) {
                ({messageBody,intentBody,unsupportedMedia} = await describeSupportMedia(retainedMedia,originalBody));
            }
        } catch (error) {
            console.warn("[SUPPORT_WHATSAPP] media_processing_failed:", error);
            if (conversation.mode === "ai" && input.botEnabled) {
                mediaProcessingFailed = true;
                messageBody = originalBody ? originalBody + "\n[Mídia não pôde ser analisada]" : "[Mídia não pôde ser analisada]";
            }
        }
    }

    await query(
        "INSERT INTO support_messages (conversation_id, direction, body, provider_message_id, send_status) VALUES ($1, 'inbound', $2, $3, 'received') ON CONFLICT (provider_message_id) WHERE provider_message_id IS NOT NULL DO NOTHING",
        [conversation.id, messageBody, storageMessageId]
    );

    if (retainedMedia) {
        try { await retainSupportMedia(conversation.id,storageMessageId,retainedMedia,originalBody); }
        catch (error) { console.warn("[SUPPORT_WHATSAPP] media_retention_failed:",error); }
    }

    if (excluded || isHumanHandoffActive(conversation) || !input.botEnabled) return;

    if (
        shouldIgnoreAutomatedSupportMessage({
            originalBody,
            messageBody,
        })
    ) {
        console.info("[SUPPORT_WHATSAPP] inbound_automated_message_ignored", {
            restaurantId: conversation.restaurant_id,
        });
        return;
    }

    if (
        await isSupportBulkSilenced(
            conversation.restaurant_id,
            input.chatId
        )
    ) {
        console.info("[SUPPORT_WHATSAPP] inbound_suppressed_bulk", {
            restaurantId: conversation.restaurant_id,
        });
        return;
    }

    await waitForWhatsAppReplyWindow();

    await withAdvisoryLock("support-reply:" + conversation.chat_id, async () => {
        const stateResult = await query<{ mode: "ai" | "human"; last_inbound_at: string; handoff_prompted_at: string | null }>(
            "SELECT mode, last_inbound_at::text AS last_inbound_at, handoff_prompted_at FROM support_conversations WHERE id = $1 LIMIT 1",
            [conversation.id]
        );
        if (isHumanHandoffActive(stateResult.rows[0])) return;

        if (
            !(await isLatestInboundMessage(
                conversation.id,
                storageMessageId
            ))
        ) {
            return;
        }

        if (
            !input.hasMedia &&
            [...originalBody].length <= 12 &&
            // A second short confirmation (e.g. "sim") is a new handoff step,
            // not an answered duplicate. Webhook/provider-ID dedupe still applies.
            !stateResult.rows[0]?.handoff_prompted_at &&
            (await hasRepliedToRepeatedShortMessage(
                conversation.id,
                storageMessageId,
                messageBody
            ))
        ) {
            console.info("[SUPPORT_WHATSAPP] repeated_short_message_ignored", {
                restaurantId: conversation.restaurant_id,
            });
            return;
        }

        const typingPromise = startWahaTyping(
            input.sessionName,
            input.chatId
        ).catch((error) => {
            console.warn("[SUPPORT_WHATSAPP] start_typing_failed:", error);
        });

        try {
            const automatic = await getSupportAutomaticReply({conversationId:conversation.id,
                customerName:input.customerName || conversation.customer_name, originalBody, intentBody, messageBody,
                hasMedia:input.hasMedia, mediaProcessingFailed, unsupportedMedia});
            const pendingImage = !!retainedMedia?.mimetype.startsWith("image/") && !mediaProcessingFailed;
            if (automatic && !pendingImage) {
                await sendTrackedSupportText({conversationId:conversation.id,sessionName:input.sessionName,chatId:input.chatId,
                    text:automatic.text,dedupeKey:storageMessageId+":"+automatic.kind,
                    greetingAttempt: input.sessionName === SUPPORT_WAHA_SESSION_NAME && automatic.kind === "greeting" ? "initial" : undefined,
                });
                return;
            }

            const replyKey = storageMessageId + ":ai";
            const existingReply = await query<{
                body: string;
                send_status: string;
            }>(
                "SELECT body, send_status FROM support_messages WHERE dedupe_key = $1 LIMIT 1",
                [replyKey]
            );

            if (existingReply.rows[0]) {
                await sendTrackedSupportText({
                    conversationId: conversation.id,
                    sessionName: input.sessionName,
                    chatId: input.chatId,
                    text: existingReply.rows[0].body,
                    dedupeKey: replyKey,
                });
                return;
            }

            try {
                if (await isSupportConversationBlacklisted(conversation.id)) return;
                const reply = await generateSupportReplyWithRetry(
                    conversation.id,
                    pendingImage && retainedMedia ? {incomingImage:{providerMessageId:storageMessageId,media:retainedMedia,originalBody}} : undefined
                );

                if (reply.imageBody && !reply.handoffState) {
                    if (shouldIgnoreAutomatedSupportMessage({originalBody,messageBody:reply.imageBody})) return;
                    const imageAutomatic = await getSupportAutomaticReply({conversationId:conversation.id,
                        customerName:input.customerName || conversation.customer_name,originalBody,intentBody,
                        messageBody:reply.imageBody,hasMedia:true,mediaProcessingFailed:false,unsupportedMedia:false});
                    if (imageAutomatic) {
                        if (!(await isLatestInboundMessage(conversation.id,storageMessageId))) return;
                        await sendTrackedSupportText({conversationId:conversation.id,sessionName:input.sessionName,chatId:input.chatId,
                            text:imageAutomatic.text,dedupeKey:replyKey,model:reply.model,inputTokens:reply.inputTokens,outputTokens:reply.outputTokens});
                        return;
                    }
                }

                if (reply.skipReply) {
                    console.info("[SUPPORT_WHATSAPP] ai_loop_no_reply", {
                        conversationId: conversation.id,
                    });
                    return;
                }

                if (
                    !reply.handoffState &&
                    !(await isLatestInboundMessage(
                        conversation.id,
                        storageMessageId
                    ))
                ) {
                    return;
                }

                const actuallySent = await sendTrackedSupportText({
                    conversationId: conversation.id,
                    sessionName: input.sessionName,
                    chatId: input.chatId,
                    text: reply.text,
                    dedupeKey: replyKey,
                    model: reply.model,
                    inputTokens: reply.inputTokens,
                    outputTokens: reply.outputTokens,
                });
                // Follow-up classification is independent of the reply; a model
                // failure must never send a second/fallback message.
                if (actuallySent && !reply.handoffState &&
                    input.sessionName === SUPPORT_WAHA_SESSION_NAME &&
                    stateResult.rows[0]?.last_inbound_at) {
                    try {
                        const state = await classifySupportFollowup(conversation.id);
                        await query(
                            `UPDATE support_conversations c
                             SET followup_state = $3,
                                 followup_anchor_inbound_at = $2::timestamptz,
                                 followup_last_ai_at = last_outbound_at,
                                 followup_attempted_at = CASE
                                     WHEN followup_anchor_inbound_at IS DISTINCT FROM $2::timestamptz
                                     THEN NULL ELSE followup_attempted_at END
                             WHERE id = $1 AND mode = 'ai' AND NOT ${SUPPORT_CONVERSATION_BLACKLISTED_SQL}
                               AND last_inbound_at = $2::timestamptz`,
                            [conversation.id, stateResult.rows[0].last_inbound_at, state]
                        );
                    } catch (classificationError) {
                        console.warn("[SUPPORT_WHATSAPP] followup_classification_failed:", classificationError);
                    }
                }
            } catch (error) {
                console.warn("[SUPPORT_WHATSAPP] AI reply failed:", error);

                if (
                    !(await isLatestInboundMessage(
                        conversation.id,
                        storageMessageId
                    ))
                ) {
                    return;
                }

                await sendTrackedSupportText({
                    conversationId: conversation.id,
                    sessionName: input.sessionName,
                    chatId: input.chatId,
                    text: WHATSAPP_AI_FAILURE,
                    dedupeKey: storageMessageId + ":ai-fallback",
                });
            }
        } finally {
            await typingPromise;
            try {
                await stopWahaTyping(input.sessionName, input.chatId);
            } catch (error) {
                console.warn(
                    "[SUPPORT_WHATSAPP] stop_typing_failed:",
                    error
                );
            }
        }
    });
}
