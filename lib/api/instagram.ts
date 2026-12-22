import { createCipheriv, createDecipheriv, createHmac, createHash, randomBytes, timingSafeEqual } from "node:crypto";

export const instagramInboxEnabled = () => process.env.INSTAGRAM_INBOX_ENABLED === "true";
const GRAPH = "https://graph.facebook.com/v27.0";
export const isInstagramId = (value: unknown): value is string => typeof value === "string" && /^\d{5,30}$/.test(value);
export const instagramChatId = (accountId: string, participantId: string) => "ig:" + accountId + ":" + participantId;
export const isInstagramChatId = (value: unknown): value is string => typeof value === "string" && /^ig:\d{5,30}:\d{5,30}$/.test(value);

// The Send API and the message webhook can encode the same Instagram DM with
// new_ig_dm_item and ig_dm_item prefixes, respectively. Match only the known
// structured ID format; all other provider IDs remain opaque.
export function instagramMessageIdentity(providerId: string) {
    const decoded = Buffer.from(providerId.replace(/Z[ABCD]/g, value => ({
        ZA: "Z", ZB: "+", ZC: "/", ZD: "=",
    })[value]!), "base64").toString("utf8");
    const match = /^(?:new_)?ig_dm_item:(\d+:IGMessageID:\d+:\d+:\d+)$/.exec(decoded);
    if (!match) return { canonical: providerId, aliases: [providerId] };
    const encode = (value: string) => Buffer.from(value, "utf8").toString("base64").replace(/[Z+/=]/g, character => ({
        Z: "ZA", "+": "ZB", "/": "ZC", "=": "ZD",
    })[character]!);
    if (encode(decoded) !== providerId) return { canonical: providerId, aliases: [providerId] };
    const canonical = encode("ig_dm_item:" + match[1]);
    return { canonical, aliases: [...new Set([canonical, encode("new_ig_dm_item:" + match[1]), providerId])] };
}

export function instagramPublicOrigin(requestOrigin: string, host: string | null) {
    if (process.env.NODE_ENV === "development") return requestOrigin;
    // Preview has two public aliases. Keep the callback on the browser's original host for the OAuth cookie.
    if (host === "preview.imenuapp.com.br" || host === "vps-stage.imenuapp.com.br") return "https://" + host;
    return new URL(process.env.IMENU_PUBLIC_URL || requestOrigin).origin;
}

export class InstagramInboxError extends Error {
    constructor(message: string, readonly status = 400) { super(message); }
}

function appSecret() {
    const secret = process.env.INSTAGRAM_APP_SECRET;
    if (!secret) throw new InstagramInboxError("Integração com o Instagram indisponível.", 503);
    return secret;
}
function appId() {
    const id = process.env.INSTAGRAM_APP_ID || "1904267647425291";
    if (!id) throw new InstagramInboxError("Integração com o Instagram indisponível.", 503);
    return id;
}
function configId() {
    const id = process.env.INSTAGRAM_CONFIG_ID || "29688609294104345";
    if (!id) throw new InstagramInboxError("Integração com o Instagram indisponível.", 503);
    return id;
}
function encryptionKey() { return createHash("sha256").update("imenu-instagram-inbox:" + appSecret()).digest(); }

export function encryptInstagramToken(token: string) {
    const iv = randomBytes(12);
    const cipher = createCipheriv("aes-256-gcm", encryptionKey(), iv);
    return Buffer.concat([iv, cipher.update(token, "utf8"), cipher.final(), cipher.getAuthTag()]).toString("base64");
}

export function decryptInstagramToken(value: string) {
    const buffer = Buffer.from(value, "base64");
    const decipher = createDecipheriv("aes-256-gcm", encryptionKey(), buffer.subarray(0, 12));
    decipher.setAuthTag(buffer.subarray(-16));
    return Buffer.concat([decipher.update(buffer.subarray(12, -16)), decipher.final()]).toString("utf8");
}

export function verifyInstagramSignature(body: string, signature: string | null) {
    const secret = process.env.INSTAGRAM_APP_SECRET;
    if (!secret || !signature || !/^sha256=[a-f0-9]{64}$/i.test(signature)) return false;
    return timingSafeEqual(createHmac("sha256", secret).update(body).digest(), Buffer.from(signature.slice(7), "hex"));
}

type OAuthState = { restaurantId: string; userId: string; redirectUri: string; expires: number; nonce: string };
export function createInstagramState(restaurantId: string, userId: string, redirectUri: string) {
    const data: OAuthState = { restaurantId, userId, redirectUri, expires: Date.now() + 10 * 60_000, nonce: randomBytes(24).toString("hex") };
    const payload = Buffer.from(JSON.stringify(data)).toString("base64url");
    return payload + "." + createHmac("sha256", appSecret()).update(payload).digest("hex");
}

export function parseInstagramState(state: string): OAuthState | null {
    const [payload, signature, extra] = state.split(".");
    if (!payload || !signature || extra || !verifyInstagramSignature(payload, "sha256=" + signature)) return null;
    try {
        const data = JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as OAuthState;
        if (!data.restaurantId || !data.userId || !data.redirectUri || !Number.isFinite(data.expires) || data.expires < Date.now()) return null;
        return data;
    } catch { return null; }
}

export function instagramLoginUrl(redirectUri: string, state: string) {
    return "https://www.facebook.com/dialog/oauth?" + new URLSearchParams({
        client_id: appId(), config_id: configId(), redirect_uri: redirectUri, response_type: "code",
        display: "popup", override_default_response_type: "true", prompt: "login", state,
    });
}

async function graph<T>(path: string, token?: string, init: RequestInit = {}): Promise<T> {
    const response = await fetch(GRAPH + path, {
        ...init, cache: "no-store", signal: AbortSignal.timeout(12000),
        headers: { ...(token ? { Authorization: "Bearer " + token } : {}), ...init.headers },
    });
    const value = await response.json().catch(() => null);
    if (!response.ok || !value || value.error) {
        if (value?.error?.code === 190) throw new InstagramInboxError("Conexão do Instagram expirada. Conecte novamente.", 401);
        throw new InstagramInboxError("Não foi possível concluir a solicitação ao Instagram.", 502);
    }
    return value as T;
}

export async function exchangeInstagramCode(code: string, redirectUri: string) {
    return graph<{ access_token: string; expires_in?: number }>("/oauth/access_token?" + new URLSearchParams({
        client_id: appId(), client_secret: appSecret(), code, redirect_uri: redirectUri,
    }));
}

export async function getInstagramAccount(token: string) {
    const [business, accounts] = await Promise.all([
        graph<{ client_business_id: string }>("/me?fields=client_business_id", token),
        graph<{ data: { id: string; username: string }[] }>("/me/assigned_instagram_accounts?fields=id,username&limit=2", token),
    ]);
    if (!isInstagramId(business.client_business_id) || accounts.data?.length !== 1 || !isInstagramId(accounts.data[0]?.id)) {
        throw new InstagramInboxError("Selecione somente uma conta profissional do Instagram para conectar à loja.");
    }
    return { ...accounts.data[0], businessId: business.client_business_id };
}

export async function setInstagramSubscription(accountId: string, token: string, enabled: boolean) {
    const result = await graph<{ success: boolean }>("/" + accountId + "/subscribed_apps", token, enabled
        ? { method: "POST", body: new URLSearchParams({ subscribed_fields: "messages,messaging_seen" }) }
        : { method: "DELETE" });
    if (!result.success) throw new InstagramInboxError("Não foi possível atualizar a conexão com o Instagram.", 502);
}

export async function getInstagramParticipant(token: string, id: string) {
    return graph<{ username?: string; name?: string }>("/" + id + "?fields=username,name", token);
}

export async function sendInstagramDirect(token: string, accountId: string, participantId: string, body: string) {
    const result = await graph<{ message_id: string }>("/" + accountId + "/messages", token, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ recipient: { id: participantId }, message: { text: body } }),
    });
    if (!result.message_id) throw new InstagramInboxError("O envio não foi confirmado.", 502);
    return result.message_id;
}
