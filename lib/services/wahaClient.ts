import { isSupportContactExcluded } from "@/lib/services/supportExclusions";
import {
    BLAST_WAHA_SESSION_NAME,
    SUPPORT_WAHA_SESSION_NAME,
    reportOfficialWahaFailure,
    resolveOfficialWahaFailure,
} from "@/lib/services/wahaAlerts";

export { BLAST_WAHA_SESSION_NAME, SUPPORT_WAHA_SESSION_NAME };
type WahaSessionStatus =
    | "STOPPED"
    | "STARTING"
    | "SCAN_QR_CODE"
    | "PASSKEY_REQUIRED"
    | "PASSKEY_CONFIRMATION_REQUIRED"
    | "WORKING"
    | "FAILED";

export type WahaSession = {
    name: string;
    status: WahaSessionStatus;
    me?: {
        id?: string | null;
        pushName?: string | null;
    } | null;
    config?: Record<string, unknown> | null;
};

export type WahaListRow = {
    title: string;
    rowId: string;
    description?: string | null;
};

type WahaQrResponse = {
    mimetype?: string;
    data?: string;
};

type WahaLidResponse = {
    lid?: string | null;
    pn?: string | null;
};

type WahaContactExistsResponse = {
    numberExists?: boolean;
    chatId?: string | null;
};

type WahaMessageMedia = {
    url?: string | null;
    mimetype?: string | null;
    filename?: string | null;
    error?: unknown;
};

type WahaMessageWithMedia = {
    media?: WahaMessageMedia | null;
    mediaUrl?: string | null;
};

export type WahaTextHistoryMessage = {
    id: string;
    timestamp: number;
    fromMe: boolean;
    body: string;
    hasMedia?: boolean;
};

export type WahaDownloadedMedia = {
    data: Buffer;
    mimetype: string;
    filename: string;
};

const WAHA_SEND_TIMEOUT_MS = 5_000;
const WAHA_MEDIA_TIMEOUT_MS = 15_000;
const MAX_WAHA_MEDIA_BYTES = 12 * 1024 * 1024;
const WAHA_TYPING_TIMEOUT_MS = 1_000;
export const WAHA_WEBHOOK_RETRIES = 6;

class WahaHttpError extends Error {
    status: number;
    responseBody: string;

    constructor(status: number, responseBody: string) {
        super(`WAHA returned HTTP ${status}`);
        this.name = "WahaHttpError";
        this.status = status;
        this.responseBody = responseBody;
    }
}

export class WahaPollVotesUnavailableError extends Error {
    constructor() {
        super("Sessão WAHA sem recebimento de respostas de enquete.");
        this.name = "WahaPollVotesUnavailableError";
    }
}

export function isWahaHttpErrorStatus(
    error: unknown,
    status: number
): boolean {
    return error instanceof WahaHttpError && error.status === status;
}

export function isWahaListRejected473(error: unknown): boolean {
    if (!(error instanceof WahaHttpError) || error.status !== 500) return false;
    try {
        const body = JSON.parse(error.responseBody);
        return body?.exception?.details === "server returned error 473" ||
            body?.exception?.message === "2 UNKNOWN: server returned error 473";
    } catch {
        return false;
    }
}

function getRequiredEnv(name: string): string {
    const value = process.env[name]?.trim();
    if (!value) {
        throw new Error(`Missing required environment variable: ${name}`);
    }
    return value;
}

function getWahaBaseUrl(): string {
    return getRequiredEnv("WAHA_API_URL").replace(/\/+$/, "");
}

function getWahaApiKey(): string {
    return getRequiredEnv("WAHA_API_KEY");
}

export function getWahaWebhookHmacKey(): string {
    return getRequiredEnv("WAHA_WEBHOOK_HMAC_KEY");
}

export function getIMenuPublicUrl(): string {
    const configured = process.env.IMENU_PUBLIC_URL?.trim();
    if (configured) return configured.replace(/\/+$/, "");

    const vercelUrl = process.env.VERCEL_PROJECT_PRODUCTION_URL?.trim();
    if (vercelUrl) return `https://${vercelUrl.replace(/\/+$/, "")}`;

    throw new Error(
        "Missing IMENU_PUBLIC_URL (for example https://app.seudominio.com)"
    );
}

export function buildWahaSessionName(restaurantId: string): string {
    return `imenu-${restaurantId.toLowerCase()}`;
}

async function parseResponse<T>(response: Response): Promise<T> {
    if (response.status === 204) return undefined as T;

    const text = await response.text();
    if (!response.ok) {
        throw new WahaHttpError(response.status, text);
    }

    if (!text) return undefined as T;

    try {
        return JSON.parse(text) as T;
    } catch {
        return text as T;
    }
}

async function wahaRequest<T>(
    path: string,
    init: RequestInit = {},
    timeoutMs = 20_000
): Promise<T> {
    const headers = new Headers(init.headers);
    headers.set("X-Api-Key", getWahaApiKey());
    headers.set("Accept", "application/json");

    if (init.body && !headers.has("Content-Type")) {
        headers.set("Content-Type", "application/json");
    }

    const response = await fetch(`${getWahaBaseUrl()}${path}`, {
        ...init,
        headers,
        cache: "no-store",
        signal: AbortSignal.timeout(timeoutMs),
    });

    return parseResponse<T>(response);
}

function getSupportPublicUrl(): string {
    const configured = process.env.IMENU_SUPPORT_PUBLIC_URL?.trim();
    return configured ? configured.replace(/\/+$/, "") : getIMenuPublicUrl();
}

function sessionConfig(
    metadata: Record<string, string>,
    publicUrl = getIMenuPublicUrl()
) {
    return {
        metadata,
        ignore: {
            status: true,
            groups: true,
            channels: true,
            broadcast: true,
        },
        webhooks: [
            {
                url: `${publicUrl}/api/webhooks/waha`,
                events: ["message", "message.any", "session.status",
                    ...(metadata.restaurant_id ? ["poll.vote", "poll.vote.failed"] : [])],
                hmac: {
                    key: getWahaWebhookHmacKey(),
                },
                retries: {
                    policy: "exponential",
                    delaySeconds: 2,
                    attempts: WAHA_WEBHOOK_RETRIES,
                },
            },
        ],
    };
}
export async function checkWahaApi(): Promise<void> {
    const response = await wahaRequest<{ version?: unknown }>("/api/version", {}, 5_000);
    if (typeof response?.version !== "string") throw new Error("Resposta inválida da API do WAHA.");
}

export async function getWahaSession(
    sessionName: string,
    timeoutMs = 20_000
): Promise<WahaSession | null> {
    try {
        return await wahaRequest<WahaSession>(
            `/api/sessions/${encodeURIComponent(sessionName)}`,
            {},
            timeoutMs
        );
    } catch (error) {
        if (error instanceof WahaHttpError && error.status === 404) {
            return null;
        }
        throw error;
    }
}

async function ensureWahaSessionWithConfig(
    sessionName: string,
    config: Record<string, unknown>,
    refreshWorkingConfig = false
): Promise<WahaSession> {
    const existing = await getWahaSession(sessionName);

    if (!existing) {
        return wahaRequest<WahaSession>("/api/sessions", {
            method: "POST",
            body: JSON.stringify({
                name: sessionName,
                start: true,
                config,
            }),
        });
    }

    // Never update a healthy restaurant session during a status check or
    // repeated connect request. Updating GOWS config can restart it.
    if (existing.status === "WORKING" && !refreshWorkingConfig) {
        return existing;
    }

    if (existing.status === "WORKING" && refreshWorkingConfig) {
        const expectedWebhooks = Array.isArray(config.webhooks)
            ? config.webhooks
            : [];
        const currentWebhooks = Array.isArray(existing.config?.webhooks)
            ? existing.config.webhooks
            : [];

        const hasExpectedWebhook = expectedWebhooks.every((expected) => {
            if (!expected || typeof expected !== "object") return false;
            const expectedWebhook = expected as {
                url?: unknown;
                events?: unknown;
            };

            return currentWebhooks.some((current) => {
                if (!current || typeof current !== "object") return false;
                const currentWebhook = current as {
                    url?: unknown;
                    events?: unknown;
                };

                const expectedEvents = Array.isArray(expectedWebhook.events)
                    ? expectedWebhook.events.map(String)
                    : [];
                const currentEvents = Array.isArray(currentWebhook.events)
                    ? currentWebhook.events.map(String)
                    : [];

                return (
                    currentWebhook.url === expectedWebhook.url &&
                    expectedEvents.every((event) =>
                        currentEvents.includes(event)
                    )
                );
            });
        });

        if (hasExpectedWebhook) {
            return existing;
        }
    }

    const updated = await wahaRequest<WahaSession>(
        `/api/sessions/${encodeURIComponent(sessionName)}`,
        {
            method: "PUT",
            body: JSON.stringify({
                name: sessionName,
                config,
            }),
        }
    );

    return updated.status === "STOPPED"
        ? startWahaSession(sessionName)
        : updated;
}

export async function ensureWahaSession(
    restaurantId: string,
    sessionName: string
): Promise<WahaSession> {
    return ensureWahaSessionWithConfig(
        sessionName,
        sessionConfig({ restaurant_id: restaurantId })
    );
}

export async function ensureWahaSupportSession(
    sessionName = SUPPORT_WAHA_SESSION_NAME
): Promise<WahaSession> {
    return ensureWahaSessionWithConfig(
        sessionName,
        sessionConfig({ support: "true" }, getSupportPublicUrl())
    );
}

export async function ensureWahaBlastSession(
    sessionName = BLAST_WAHA_SESSION_NAME
): Promise<WahaSession> {
    return ensureWahaSessionWithConfig(
        sessionName,
        sessionConfig({ blast: "true" }, getSupportPublicUrl()),
        true
    );
}

export async function startWahaSession(
    sessionName: string
): Promise<WahaSession> {
    return wahaRequest<WahaSession>(
        `/api/sessions/${encodeURIComponent(sessionName)}/start`,
        { method: "POST" }
    );
}

export async function restartWahaSession(
    sessionName: string
): Promise<WahaSession> {
    return wahaRequest<WahaSession>(
        `/api/sessions/${encodeURIComponent(sessionName)}/restart`,
        { method: "POST" }
    );
}

// Stop preserves the session's saved authorization; logout/delete do not.
export async function stopWahaSession(sessionName: string): Promise<void> {
    try {
        await wahaRequest<void>(
            `/api/sessions/${encodeURIComponent(sessionName)}/stop`,
            { method: "POST" },
            5_000
        );
    } catch (error) {
        if (isWahaHttpErrorStatus(error, 404)) return;
        throw error;
    }
}

export async function logoutWahaSession(sessionName: string): Promise<void> {
    await wahaRequest<void>(
        `/api/sessions/${encodeURIComponent(sessionName)}/logout`,
        { method: "POST" }
    );
}

export async function deleteWahaSession(sessionName: string): Promise<void> {
    try {
        await wahaRequest<void>(
            `/api/sessions/${encodeURIComponent(sessionName)}`,
            { method: "DELETE" }
        );
    } catch (error) {
        if (isWahaHttpErrorStatus(error, 404)) return;
        throw error;
    }
}

export async function requestWahaPairingCode(
    sessionName: string,
    phoneNumber: string
): Promise<string> {
    const result = await wahaRequest<{ code?: string }>(
        `/api/${encodeURIComponent(sessionName)}/auth/request-code`,
        { method: "POST", body: JSON.stringify({ phoneNumber }) }
    );
    if (!result || typeof result.code !== "string" || !/^[A-Za-z0-9]{4}-?[A-Za-z0-9]{4}$/.test(result.code)) {
        throw new Error("WAHA não retornou um código de conexão válido.");
    }
    return result.code;
}

export async function getWahaQrCode(
    sessionName: string
): Promise<string | null> {
    try {
        const qr = await wahaRequest<WahaQrResponse>(
            `/api/${encodeURIComponent(sessionName)}/auth/qr?format=image`,
            {
                headers: {
                    Accept: "application/json",
                },
            }
        );

        if (!qr?.data) return null;
        if (qr.data.startsWith("data:")) return qr.data;

        return `data:${qr.mimetype || "image/png"};base64,${qr.data}`;
    } catch (error) {
        if (
            error instanceof WahaHttpError &&
            [404, 409, 422].includes(error.status)
        ) {
            return null;
        }
        throw error;
    }
}

export async function startWahaTyping(
    sessionName: string,
    chatId: string
): Promise<void> {
    await wahaRequest<void>(
        "/api/startTyping",
        {
            method: "POST",
            body: JSON.stringify({
                session: sessionName,
                chatId,
            }),
        },
        WAHA_TYPING_TIMEOUT_MS
    );
}

export async function stopWahaTyping(
    sessionName: string,
    chatId: string
): Promise<void> {
    await wahaRequest<void>(
        "/api/stopTyping",
        {
            method: "POST",
            body: JSON.stringify({
                session: sessionName,
                chatId,
            }),
        },
        WAHA_TYPING_TIMEOUT_MS
    );
}

export async function setWahaSessionPresence(sessionName: string, presence: "online" | "offline"): Promise<void> {
    await wahaRequest<void>(`/api/${encodeURIComponent(sessionName)}/presence`, {
        method: "POST",
        body: JSON.stringify({ presence }),
    }, WAHA_TYPING_TIMEOUT_MS);
}

function inferWahaMediaMimeType(filename: string): string {
    const extension = filename.toLowerCase().split(".").pop();
    if (extension === "jpg" || extension === "jpeg") return "image/jpeg";
    if (extension === "png") return "image/png";
    if (extension === "webp") return "image/webp";
    if (extension === "gif") return "image/gif";
    if (extension === "ogg" || extension === "oga" || extension === "opus") {
        return "audio/ogg";
    }
    if (extension === "mp3") return "audio/mpeg";
    if (extension === "m4a" || extension === "mp4") return "audio/mp4";
    if (extension === "wav") return "audio/wav";
    if (extension === "webm") return "audio/webm";
    return "application/octet-stream";
}

function resolveWahaMediaUrl(value: string): URL {
    const base = new URL(getWahaBaseUrl());
    const url = new URL(value, base);

    if (
        url.pathname.startsWith("/api/files/") ||
        ["localhost", "127.0.0.1", "::1"].includes(url.hostname)
    ) {
        return new URL(url.pathname + url.search, base);
    }

    return url;
}

export async function getWahaRecentTextHistory(
    sessionName: string,
    chatId: string,
    currentMessageId: string,
    limit = 5,
    timeoutMs = 20_000,
    includeNonText = false
): Promise<WahaTextHistoryMessage[]> {
    const messages = await wahaRequest<WahaTextHistoryMessage[]>(
        `/api/${encodeURIComponent(sessionName)}/chats/${encodeURIComponent(chatId)}/messages?limit=${limit + 1}&downloadMedia=false`,
        {},
        timeoutMs
    );

    return [...messages]
        .filter(
            (message) =>
                message &&
                typeof message.id === "string" &&
                message.id !== currentMessageId &&
                typeof message.timestamp === "number" &&
                Number.isFinite(message.timestamp) &&
                message.timestamp > 0 &&
                typeof message.fromMe === "boolean"
        )
        .sort((first, second) => second.timestamp - first.timestamp)
        .slice(0, limit)
        .filter(
            (message) =>
                includeNonText || (
                    !message.hasMedia &&
                    typeof message.body === "string" &&
                    message.body.trim().length > 0
                )
        )
        .sort((first, second) => first.timestamp - second.timestamp)
        .map((message) => ({
            ...message,
            body: typeof message.body === "string" ? message.body.trim() : "",
        }));
}

export async function findWahaSentTextSince(
    sessionName: string,
    chatId: string,
    text: string,
    startedAtMs: number
): Promise<WahaTextHistoryMessage | null> {
    // This endpoint reads WAHA's own outbound message history, including
    // messages whose HTTP send returned only a timeout to the caller.
    const history = await getWahaRecentTextHistory(sessionName, chatId, "", 30, 3_000);
    const expected = text.trim();
    return history.find((message) =>
        message.fromMe &&
        message.body === expected &&
        message.timestamp * 1000 >= startedAtMs - 2_000 &&
        message.timestamp * 1000 <= Date.now() + 2_000
    ) || null;
}

export async function getWahaMessageMedia(
    sessionName: string,
    chatId: string,
    messageId: string
): Promise<WahaDownloadedMedia | null> {
    const message = await wahaRequest<WahaMessageWithMedia>(
        `/api/${encodeURIComponent(sessionName)}/chats/${encodeURIComponent(chatId)}/messages/${encodeURIComponent(messageId)}?downloadMedia=true`,
        {},
        WAHA_MEDIA_TIMEOUT_MS
    );
    const rawUrl = message.media?.url || message.mediaUrl;
    if (!rawUrl) return null;

    const url = resolveWahaMediaUrl(rawUrl);
    const wahaOrigin = new URL(getWahaBaseUrl()).origin;
    const headers = new Headers({ Accept: "*/*" });
    if (url.origin === wahaOrigin) {
        headers.set("X-Api-Key", getWahaApiKey());
    }

    const response = await fetch(url, {
        headers,
        cache: "no-store",
        signal: AbortSignal.timeout(WAHA_MEDIA_TIMEOUT_MS),
    });
    if (!response.ok) {
        throw new Error(`WAHA media download returned HTTP ${response.status}`);
    }

    const contentLength = Number(response.headers.get("content-length") || 0);
    if (
        Number.isFinite(contentLength) &&
        contentLength > MAX_WAHA_MEDIA_BYTES
    ) {
        throw new Error("WAHA media file is too large");
    }

    const data = Buffer.from(await response.arrayBuffer());
    if (data.length > MAX_WAHA_MEDIA_BYTES) {
        throw new Error("WAHA media file is too large");
    }

    const pathFilename = decodeURIComponent(
        url.pathname.split("/").pop() || ""
    );
    const filename =
        message.media?.filename?.trim() || pathFilename || "media";
    const mimetype =
        (
            message.media?.mimetype ||
            response.headers.get("content-type") ||
            inferWahaMediaMimeType(filename)
        )
            .split(";")[0]
            .trim()
            .toLowerCase() || inferWahaMediaMimeType(filename);

    return { data, mimetype, filename };
}

export async function checkWahaPhoneExists(
    sessionName: string,
    phone: string
): Promise<{ numberExists: boolean; chatId: string | null }> {
    const result = await wahaRequest<WahaContactExistsResponse>(
        `/api/contacts/check-exists?phone=${encodeURIComponent(
            phone
        )}&session=${encodeURIComponent(sessionName)}`,
        {},
        WAHA_SEND_TIMEOUT_MS
    );

    if (typeof result?.numberExists !== "boolean") {
        throw new Error("Não foi possível verificar se o número existe no WhatsApp.");
    }
    return {
        numberExists: result.numberExists,
        chatId:
            typeof result?.chatId === "string" && result.chatId.trim()
                ? result.chatId.trim()
                : null,
    };
}

async function assertWahaRecipientAllowed(sessionName: string, chatId: string): Promise<void> {
    if (await isSupportContactExcluded({ chatId })) {
        throw new Error("Contato excluído de envios pelo WhatsApp.");
    }
    if (chatId.endsWith("@lid")) {
        const phone = await resolveWahaChatPhone(sessionName, chatId);
        if (phone && await isSupportContactExcluded({ phone })) {
            throw new Error("Contato excluído de envios pelo WhatsApp.");
        }
    }
}

async function sendWahaMessage(
    sessionName: string, path: string, init: RequestInit, timeoutMs = WAHA_SEND_TIMEOUT_MS, reportFailure = true
): Promise<unknown> {
    if (sessionName !== SUPPORT_WAHA_SESSION_NAME && sessionName !== BLAST_WAHA_SESSION_NAME) {
        return wahaRequest<unknown>(path, init, timeoutMs);
    }
    try {
        const result = await wahaRequest<unknown>(path, init, timeoutMs);
        await resolveOfficialWahaFailure(sessionName, "outbound");
        return result;
    } catch (error) {
        if (!reportFailure) throw error;
        if (error instanceof WahaHttpError) {
            // Recipient errors do not indicate a failure of the sending number.
            const recipientError = /invalid (recipient|phone|chat ?id)|not registered|not on whatsapp|number does not exist/i.test(error.responseBody);
            const sessionError = [404, 409, 422].includes(error.status) &&
                /session (status|not found|is not|does not exist)/i.test(error.responseBody);
            if (!recipientError && (sessionError || [401, 403, 408, 424, 429].includes(error.status) || error.status >= 500)) {
                await reportOfficialWahaFailure(sessionName, "outbound", `O WAHA retornou HTTP ${error.status} ao tentar enviar a mensagem.`);
            }
        } else if (error instanceof TypeError || (error instanceof Error && error.name === "TimeoutError")) {
            await reportOfficialWahaFailure(sessionName, "outbound", "O WAHA não confirmou o envio por falha de rede ou tempo limite.");
        }
        throw error;
    }
}

export async function sendWahaText(
    sessionName: string,
    chatId: string,
    text: string,
    options?: { reportFailure?: boolean }
): Promise<unknown> {
    await assertWahaRecipientAllowed(sessionName, chatId);
    return sendWahaMessage(
        sessionName,
        "/api/sendText",
        {
            method: "POST",
            body: JSON.stringify({
                session: sessionName,
                chatId,
                text,
                linkPreview: sessionName !== SUPPORT_WAHA_SESSION_NAME && sessionName !== BLAST_WAHA_SESSION_NAME,
            }),
        },
        WAHA_SEND_TIMEOUT_MS,
        options?.reportFailure
    );
}

export async function sendWahaAttachment(
    sessionName: string, chatId: string, media: WahaDownloadedMedia, caption: string,
): Promise<unknown> {
    await assertWahaRecipientAllowed(sessionName, chatId);
    return sendWahaMessage(sessionName, "/api/sendFile", {
        method: "POST",
        body: JSON.stringify({
            session: sessionName,
            chatId,
            caption,
            file: { mimetype: media.mimetype, filename: media.filename, data: media.data.toString("base64") },
        }),
    });
}

async function sendWahaListRequest(
    sessionName: string,
    chatId: string,
    rows: WahaListRow[],
    options?: { button?: string; title?: string; description?: string; footer?: string; sectionTitle?: string }
): Promise<unknown> {
    await assertWahaRecipientAllowed(sessionName, chatId);
    return wahaRequest<unknown>(
        "/api/sendList",
        {
            method: "POST",
            body: JSON.stringify({
                session: sessionName,
                chatId,
                reply_to: null,
                message: {
                    title: options?.title || "Atendimento iMenu",
                    description: options?.description || "Escolha uma opção para continuar:",
                    footer: options?.footer ?? "Toque em uma opção abaixo",
                    button: options?.button || "Ver opções",
                    sections: [
                        {
                            title: options?.sectionTitle || "Como posso ajudar?",
                            rows: rows.map((row) => ({
                                title: row.title,
                                rowId: row.rowId,
                                description: row.description ?? null,
                            })),
                        },
                    ],
                },
            }),
        },
        WAHA_SEND_TIMEOUT_MS
    );
}

async function getPhoneChatIdForLid(
    sessionName: string,
    chatId: string
): Promise<string | null> {
    if (!chatId.endsWith("@lid")) return null;

    try {
        const result = await wahaRequest<WahaLidResponse>(
            `/api/${encodeURIComponent(sessionName)}/lids/${encodeURIComponent(chatId)}`,
            {},
            WAHA_SEND_TIMEOUT_MS
        );
        return typeof result?.pn === "string" && result.pn.trim()
            ? result.pn.trim()
            : null;
    } catch {
        return null;
    }
}

export async function resolveWahaChatPhone(
    sessionName: string,
    chatId: string
): Promise<string | null> {
    const resolvedChatId = chatId.endsWith("@lid")
        ? await getPhoneChatIdForLid(sessionName, chatId)
        : chatId;

    if (!resolvedChatId) return null;
    const digits = String(resolvedChatId)
        .split("@")[0]
        .replace(/\D/g, "");
    return digits || null;
}
export async function sendWahaList(
    sessionName: string,
    chatId: string,
    rows: WahaListRow[],
    options?: { button?: string; title?: string; description?: string; footer?: string; sectionTitle?: string }
): Promise<unknown> {
    try {
        return await sendWahaListRequest(sessionName, chatId, rows, options);
    } catch (error) {
        if (
            !(error instanceof WahaHttpError) ||
            error.status !== 500 ||
            !chatId.endsWith("@lid")
        ) {
            throw error;
        }

        const phoneChatId = await getPhoneChatIdForLid(sessionName, chatId);
        if (!phoneChatId || phoneChatId === chatId) throw error;

        try {
            return await sendWahaListRequest(sessionName, phoneChatId, rows, options);
        } catch (retryError) {
            // A poll is safe only after the list was explicitly rejected on both attempts.
            if (isWahaListRejected473(retryError) && !isWahaListRejected473(error)) throw error;
            throw retryError;
        }
    }
}

export async function sendWahaPoll(
    sessionName: string,
    chatId: string,
    question: string,
    options: string[],
    beforeSend?: () => Promise<void>
): Promise<{ id: string }> {
    await assertWahaRecipientAllowed(sessionName, chatId);
    const session = await getWahaSession(sessionName, WAHA_SEND_TIMEOUT_MS);
    const webhooks = session?.config?.webhooks;
    const webhookUrl = `${getIMenuPublicUrl()}/api/webhooks/waha`;
    const normalizedWebhookUrl = (url: unknown) => typeof url === "string"
        ? url.replace(/^https:\/\/www\.imenuapp\.com\.br\//, "https://imenuapp.com.br/") : "";
    const subscribed = Array.isArray(webhooks) && webhooks.some(webhook =>
        normalizedWebhookUrl(webhook?.url) === normalizedWebhookUrl(webhookUrl) && Array.isArray(webhook.events) &&
        (webhook.events.includes("poll.vote") || webhook.events.includes("*"))
    );
    if (session?.status !== "WORKING") {
        throw new Error("Sessão WAHA sem recebimento de respostas de enquete.");
    }
    if (!subscribed) throw new WahaPollVotesUnavailableError();

    await beforeSend?.();
    // Keep ordering links clickable and long custom greetings within the poll question limit.
    const separateGreeting = question.length > 255 || /https?:\/\//i.test(question);
    const name = separateGreeting ? "Como posso ajudar?" : question;
    if (separateGreeting) await sendWahaText(sessionName, chatId, question);
    const response = await wahaRequest<{ id?: unknown }>("/api/sendPoll", {
        method: "POST",
        body: JSON.stringify({ session: sessionName, chatId, poll: { name, options, multipleAnswers: false } }),
    }, WAHA_SEND_TIMEOUT_MS);
    if (typeof response?.id !== "string" || !response.id.trim()) {
        throw new Error("WAHA não retornou o identificador da enquete.");
    }
    return { id: response.id.trim() };
}

export function extractWahaPhone(meId: unknown): string | null {
    const digits = String(meId || "").split("@")[0].replace(/\D/g, "");
    return digits || null;
}

export async function sendWahaImage(sessionName: string, chatId: string, url: string, caption: string): Promise<unknown> {
    await assertWahaRecipientAllowed(sessionName, chatId);
    const response = await fetch(url, {cache:"no-store",signal:AbortSignal.timeout(10_000)});
    if (!response.ok || !response.body) throw new Error("Não foi possível carregar a imagem do produto.");
    const reader = response.body.getReader(), chunks: Uint8Array[] = [];
    let size = 0;
    try {
        while (true) {
            const {done,value} = await reader.read();
            if (done) break;
            size += value.length;
            if (size > 15 * 1024 * 1024) throw new Error("Imagem do produto muito grande.");
            chunks.push(value);
        }
    } finally { await reader.cancel(); }
    const {default:sharp} = await import("sharp");
    const image = await sharp(Buffer.concat(chunks),{limitInputPixels:40_000_000}).rotate().resize({width:1200,height:1200,fit:"inside",withoutEnlargement:true}).flatten({background:"#ffffff"}).jpeg({quality:85}).toBuffer();
    return sendWahaMessage(sessionName, "/api/sendImage", { method: "POST", body: JSON.stringify({session:sessionName,chatId,file:{mimetype:"image/jpeg",filename:"produto.jpg",data:image.toString("base64")},caption}) });
}

export async function sendWahaVideo(sessionName: string, chatId: string, url: string, caption: string): Promise<unknown> {
    await assertWahaRecipientAllowed(sessionName, chatId);
    return sendWahaMessage(sessionName, "/api/sendVideo", {
        method: "POST",
        body: JSON.stringify({
            session: sessionName,
            chatId,
            caption,
            file: { mimetype: "video/mp4", filename: "video.mp4", url },
            convert: false,
        }),
    }, 12_000);
}

export async function getWahaPhoneLid(sessionName: string, phone: string): Promise<string | null> {
    const result = await wahaRequest<{ lid?: string | null }>(
        "/api/" + encodeURIComponent(sessionName) + "/lids/pn/" + encodeURIComponent(phone)
    );
    return result.lid || null;
}
export async function sendWahaOrderOptions(sessionName: string, chatId: string, text: string, rows: WahaListRow[]): Promise<unknown> {
    return sendWahaListRequest(sessionName, chatId, rows, {
        title: "Atualização do pedido", description: text, footer: "Responda abaixo",
        button: rows[0]?.title || "Responder", sectionTitle: "Seu pedido",
    });
}
