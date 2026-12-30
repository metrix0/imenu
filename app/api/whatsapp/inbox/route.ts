import { getWhatsAppBlacklist } from "@/lib/services/whatsappBlacklist";
import { NextRequest, NextResponse } from "next/server";
import { requireRestaurantOwner, RestaurantOwnerAuthError } from "@/lib/auth/restaurantOwner";
import { query } from "@/lib/database/sql";
import { hasIMenuPlusAccess } from "@/lib/addons/access";
import { IA_PLUS_FEATURE_MESSAGE } from "@/lib/addons/products";
import { isUuid } from "@/lib/promotions/automatic";
import { instagramInboxEnabled, InstagramInboxError, isInstagramChatId } from "@/lib/api/instagram";
import { getInstagramInboxConnection, getInstagramInboxMedia, getInstagramInboxThread, markInstagramInboxRead, sendInstagramInboxMessage } from "@/lib/services/instagramInbox";
import {
    archiveInbox,
    findWhatsAppInboxChatForOrder,
    findWhatsAppInboxChatForPhone,
    getWhatsAppInboxConnection,
    getWhatsAppInboxMedia,
    getWhatsAppInboxThread,
    isWhatsAppInboxChatId,
    listWhatsAppInbox,
    WHATSAPP_CONVERSATIONS_PAGE_SIZE,
    WHATSAPP_INBOX_MAX_OFFSET,
    markWhatsAppInboxRead,
    sendWhatsAppInboxMessage,
    setWhatsAppInboxHuman,
    setWhatsAppInboxBlacklist,
    WhatsAppInboxError,
} from "@/lib/services/whatsappInbox";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

async function authorize(request: NextRequest) {
    const restaurantId = request.nextUrl.searchParams.get("restaurantId") || "";
    if (!isUuid(restaurantId)) throw new WhatsAppInboxError("Loja inválida.");
    await requireRestaurantOwner(request, restaurantId);
    if (!(await hasIMenuPlusAccess(restaurantId))) throw new WhatsAppInboxError(IA_PLUS_FEATURE_MESSAGE, 403);
    return restaurantId;
}

function failure(error: unknown) {
    if (error instanceof WhatsAppInboxError || error instanceof RestaurantOwnerAuthError || error instanceof InstagramInboxError) {
        return NextResponse.json({ error: error.message }, { status: error.status });
    }
    console.error("[WHATSAPP_INBOX]", error);
    return NextResponse.json({ error: "Não foi possível acessar as conversas." }, { status: 500 });
}

function messageId(value: unknown): value is string {
    return typeof value === "string" && /^[1-9]\d{0,17}$/.test(value);
}

export async function GET(request: NextRequest) {
    try {
        const restaurantId = await authorize(request);
        const params = request.nextUrl.searchParams;
        const instagramEnabled = instagramInboxEnabled();
        if (params.get("section") === "blacklist") return NextResponse.json(await getWhatsAppBlacklist(restaurantId), { headers: { "Cache-Control": "private, no-store" } });
        const mediaId = params.get("media");
        if (mediaId) {
            if (!messageId(mediaId)) throw new WhatsAppInboxError("Anexo inválido.");
            const preview = params.get("preview") === "1";
            const instagram = params.get("channel") === "instagram";
            if (instagram && !instagramEnabled) throw new InstagramInboxError("Integração indisponível.", 404);
            const media = instagram ? await getInstagramInboxMedia(restaurantId, mediaId) : await getWhatsAppInboxMedia(restaurantId, mediaId, preview);
            if (!media) throw new WhatsAppInboxError("O anexo não está disponível.", 404);
            const mime = media.mimetype.split(";")[0].trim().toLowerCase();
            if (preview && !/^(image\/(jpeg|png|gif|webp|avif|bmp)|audio\/(ogg|mpeg|mp4|wav|x-wav|webm|aac|flac|amr))$/.test(mime)) {
                throw new WhatsAppInboxError("Prévia indisponível para este anexo.", 415);
            }
            const filename = media.filename.replace(/[\r\n]/g, "").toWellFormed();
            return new Response(new Uint8Array(media.data), {
                headers: {
                    "Content-Type": preview ? mime : "application/octet-stream",
                    "Content-Disposition": (preview ? "inline" : "attachment") + "; filename*=UTF-8''" + encodeURIComponent(filename).replace(/['()*]/g, char => "%" + char.charCodeAt(0).toString(16)),
                    "X-Content-Type-Options": "nosniff",
                    "Cache-Control": "private, no-store",
                },
            });
        }

        const orderId = params.get("orderId");
        let chatId = params.get("chatId");
        if (orderId) {
            if (!isUuid(orderId)) throw new WhatsAppInboxError("Pedido inválido.");
            chatId = await findWhatsAppInboxChatForOrder(restaurantId, orderId);
            if (params.get("lookup") === "1") return NextResponse.json({ available: Boolean(chatId) });
            if (!chatId) throw new WhatsAppInboxError("Conversa não encontrada.", 404);
        }

        const phone = params.get("phone");
        if (!orderId && phone !== null) {
            chatId = await findWhatsAppInboxChatForPhone(restaurantId, phone);
            if (!chatId) throw new WhatsAppInboxError("Conversa não encontrada.", 404);
        }

        const before = params.get("before");
        const instagram = isInstagramChatId(chatId);
        if (instagram && !instagramEnabled) throw new InstagramInboxError("Integração indisponível.", 404);
        if (chatId && ((!instagram && !isWhatsAppInboxChatId(chatId)) || (before && !messageId(before)))) {
            throw new WhatsAppInboxError("Conversa inválida.");
        }
        const data = chatId
            ? instagram ? getInstagramInboxThread({ restaurantId, chatId }, before) : getWhatsAppInboxThread({ restaurantId, chatId }, before)
            : listWhatsAppInbox(restaurantId, params.get("search") || "", params.get("unread") === "1",
                Math.max(0, Math.min(WHATSAPP_INBOX_MAX_OFFSET, Math.floor(Number(params.get("offset")) || 0))),
                Math.max(WHATSAPP_CONVERSATIONS_PAGE_SIZE, Math.min(WHATSAPP_INBOX_MAX_OFFSET + WHATSAPP_CONVERSATIONS_PAGE_SIZE,
                    Math.floor(Number(params.get("limit")) || WHATSAPP_CONVERSATIONS_PAGE_SIZE))), instagramEnabled);
        const [connection, instagramConnection, inbox] = await Promise.all([getWhatsAppInboxConnection(restaurantId),
            instagramEnabled ? getInstagramInboxConnection(restaurantId, instagram ? chatId ?? undefined : undefined) : null, data]);
        const instagramConnectionState = instagramConnection?.connectionState ?? "not_connected";
        const connectionState = instagram ? instagramConnectionState : connection?.connectionState ?? "not_connected";
        return NextResponse.json({ connected: Boolean((instagram ? instagramConnection : connection)?.connected),
            connectionState, instagramEnabled, instagramConnectionState, instagramConnected: Boolean(instagramConnection?.connected), instagramUsername: instagramConnection?.connected ? instagramConnection.username : null, ...inbox }, {
            headers: { "Cache-Control": "private, no-store" },
        });
    } catch (error) {
        return failure(error);
    }
}

export async function DELETE(request: NextRequest) {
    try {
        const restaurantId = request.nextUrl.searchParams.get("restaurantId") || "";
        if (!isUuid(restaurantId)) throw new WhatsAppInboxError("Loja inválida.");
        const { user } = await requireRestaurantOwner(request, restaurantId);
        const input = await request.json().catch(() => null);
        if (input?.action !== "delete_all_whatsapp_conversations") {
            throw new WhatsAppInboxError("Confirme a exclusão de todas as conversas do WhatsApp.");
        }

        // The restaurant/chat foreign key cascades to messages and their stored attachments.
        await query(
            `DELETE FROM public.whatsapp_conversations c
             USING public.restaurants r
             WHERE c.restaurant_id = $1 AND r.id = c.restaurant_id AND r.user_id = $2`,
            [restaurantId, user.id],
        );
        return NextResponse.json({ ok: true });
    } catch (error) {
        return failure(error);
    }
}

export async function POST(request: NextRequest) {
    try {
        const restaurantId = await authorize(request);
        const multipart = request.headers.get("content-type")?.startsWith("multipart/form-data");
        if (multipart && Number(request.headers.get("content-length")) > 9 * 1024 * 1024) {
            throw new WhatsAppInboxError("O anexo deve ter até 8 MB.", 413);
        }
        const form = multipart ? await request.formData() : null;
        const input = form ? Object.fromEntries(form) : await request.json().catch(() => ({}));
        const { chatId, action } = input || {};
        if (action === "archive_all") {
            await archiveInbox(restaurantId, instagramInboxEnabled());
            return NextResponse.json({ ok: true });
        }
        if (action === "archive") {
            const instagram = isInstagramChatId(chatId);
            if (instagram && !instagramInboxEnabled()) throw new InstagramInboxError("Integração indisponível.", 404);
            if (typeof chatId !== "string" || (!instagram && !isWhatsAppInboxChatId(chatId)) ||
                (input.through !== "0" && !messageId(input.through))) throw new WhatsAppInboxError("Conversa inválida.");
            await archiveInbox(restaurantId, instagram, { chatId, through: input.through });
            return NextResponse.json({ ok: true });
        }
        if (isInstagramChatId(chatId)) {
            if (!instagramInboxEnabled()) throw new InstagramInboxError("Integração indisponível.", 404);
            const chat = { restaurantId, chatId };
            if (action === "read" && messageId(input.through)) {
                await markInstagramInboxRead(chat, input.through);
            } else if (action === "send" && isUuid(input.requestId)) {
                const body = typeof input.body === "string" ? input.body.trim() : "";
                if (form?.get("file")) throw new InstagramInboxError("Envie uma mensagem de texto.");
                if (!body || body.length > 1000) throw new InstagramInboxError("Escreva uma mensagem de até 1000 caracteres.");
                await sendInstagramInboxMessage(chat, input.requestId, body);
            } else throw new InstagramInboxError("Ação inválida.");
            return NextResponse.json({ ok: true });
        }
        if (action === "add_blacklist" || action === "remove_blacklist") {
            return NextResponse.json(await setWhatsAppInboxBlacklist(restaurantId, action === "add_blacklist", input));
        }
        if (typeof chatId !== "string" || !isWhatsAppInboxChatId(chatId)) {
            throw new WhatsAppInboxError("Conversa inválida.");
        }
        const chat = { restaurantId, chatId };

        if (action === "read" && messageId(input.through)) {
            await markWhatsAppInboxRead(chat, input.through);
        } else if (action === "takeover" || action === "resume") {
            if (!(await getWhatsAppInboxConnection(restaurantId))?.connected) {
                throw new WhatsAppInboxError("O WhatsApp está desconectado.", 409);
            }
            await setWhatsAppInboxHuman(chat, action === "takeover");
        } else if (action === "send" && typeof input.requestId === "string" && isUuid(input.requestId)) {
            const body = typeof input.body === "string" ? input.body.trim() : "";
            const file = form?.get("file");
            const attachment = file instanceof File && file.size > 0 ? file : undefined;
            if (!body && !attachment) throw new WhatsAppInboxError("Escreva uma mensagem ou selecione um anexo.");
            if (body.length > (attachment ? 1024 : 4096)) throw new WhatsAppInboxError("A mensagem é longa demais.");
            if (attachment && attachment.size > 8 * 1024 * 1024) {
                throw new WhatsAppInboxError("O anexo deve ter até 8 MB.", 413);
            }
            await sendWhatsAppInboxMessage(chat, input.requestId, body, attachment);
        } else {
            throw new WhatsAppInboxError("Ação inválida.");
        }
        return NextResponse.json({ ok: true });
    } catch (error) {
        return failure(error);
    }
}
