import { NextRequest, NextResponse } from "next/server";

import { createSupabaseServerClient } from "@/lib/database/supabaseServerClient";
import { populateWhatsAppStorePhone } from "@/lib/services/whatsappStorePhone";
import {
    buildWahaSessionName,
    ensureWahaSession,
    extractWahaPhone,
    getWahaQrCode,
    getWahaSession,
    logoutWahaSession,
    restartWahaSession,
    requestWahaPairingCode,
    stopWahaSession,
    type WahaSession,
} from "@/lib/services/wahaClient";

import { pairingStartedAtForStatus, withWhatsAppPairingLock } from "@/lib/services/whatsappPairingCleanup";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type ConnectionAction = "connect" | "reconnect" | "refresh_qr" | "disconnect" | "request_code";

type ConnectionRow = {
    restaurant_id: string;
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
    automatic_restart_attempts: number;
    last_event_at: string | null;
    last_error: string | null;
    pairing_started_at: string | null;
    updated_at: string;
};

const CONNECTION_SELECT =
    "restaurant_id,session_name,desired_state,status,status_data,phone,push_name,qr_code_data,qr_updated_at,last_connected_at,last_disconnected_at,last_restart_at,automatic_restart_attempts,last_event_at,last_error,pairing_started_at,updated_at" as const;

function parseConnectionRow(value: unknown): ConnectionRow {
    if (!value || typeof value !== "object") {
        throw new Error("Invalid WhatsApp connection response");
    }

    return value as ConnectionRow;
}

function getBearerToken(request: NextRequest): string | null {
    const authorization = request.headers.get("authorization") || "";
    return authorization.match(/^Bearer\s+(.+)$/i)?.[1]?.trim() || null;
}

async function requireOwnedRestaurant(
    request: NextRequest,
    restaurantId: string
) {
    const token = getBearerToken(request);
    if (!token) throw new Response("Unauthorized", { status: 401 });

    const supabase = createSupabaseServerClient();
    const {
        data: { user },
        error: userError,
    } = await supabase.auth.getUser(token);

    if (userError || !user) {
        throw new Response("Unauthorized", { status: 401 });
    }

    const { data: restaurant, error } = await supabase
        .from("restaurants")
        .select("id, name, url_slug, store_whatsapp, phone")
        .eq("id", restaurantId)
        .eq("user_id", user.id)
        .maybeSingle();

    if (error) throw error;
    if (!restaurant) {
        throw new Response("Restaurant not found", { status: 404 });
    }

    return { supabase, restaurant };
}

async function readConnection(
    supabase: ReturnType<typeof createSupabaseServerClient>,
    restaurantId: string
): Promise<ConnectionRow | null> {
    const { data, error } = await supabase
        .from("whatsapp_connections")
        .select(CONNECTION_SELECT)
        .eq("restaurant_id", restaurantId)
        .maybeSingle();

    if (error) throw error;
    return data ? parseConnectionRow(data) : null;
}

async function updateFromWahaSession({
    supabase,
    restaurantId,
    sessionName,
    session,
    connection,
    storePhoneMissing,
}: {
    supabase: ReturnType<typeof createSupabaseServerClient>;
    restaurantId: string;
    sessionName: string;
    session: WahaSession;
    connection?: ConnectionRow;
    storePhoneMissing: boolean;
}): Promise<ConnectionRow> {
    const status = session.status || "STARTING";
    const now = new Date().toISOString();
    const update: Record<string, unknown> = {
        restaurant_id: restaurantId,
        session_name: sessionName,
        desired_state: "connected",
        status,
        status_data: null,
        last_event_at: now,
        last_error: null,
        updated_at: now,
        pairing_started_at: pairingStartedAtForStatus(
            status, connection?.pairing_started_at, now
        ),
    };

    const syncStorePhone = async () => {
        if (status === "WORKING" && storePhoneMissing) {
            // A contact write must not restart or reconfigure a healthy WAHA session.
            await populateWhatsAppStorePhone(restaurantId, session.me?.id).catch(error => console.warn("[WHATSAPP_STORE_PHONE]", error));
        }
    };
    const phone = extractWahaPhone(session.me?.id);
    if (phone) update.phone = phone;
    if (session.me?.pushName) update.push_name = session.me.pushName;

    if (status === "SCAN_QR_CODE") {
        const qrCode = await getWahaQrCode(sessionName);
        update.qr_code_data = qrCode;
        update.qr_updated_at = qrCode ? now : null;
    } else {
        update.qr_code_data = null;
        update.qr_updated_at = null;

        if (status === "WORKING") {
            update.last_connected_at = now;
            update.automatic_restart_attempts = 0;
        } else if (status === "FAILED" || status === "STOPPED") {
            update.last_disconnected_at = now;
        }
    }

    // Only persist WAHA reconciliation when it actually changes the connection.
    // QR codes are fetched above, so a rotated QR is still saved and shown.
    if (
        connection &&
        connection.session_name === sessionName &&
        connection.desired_state === "connected" &&
        connection.status === status &&
        connection.status_data === null &&
        connection.last_error === null &&
        connection.pairing_started_at === update.pairing_started_at &&
        (!phone || connection.phone === phone) &&
        (!session.me?.pushName || connection.push_name === session.me.pushName) &&
        connection.qr_code_data === update.qr_code_data &&
        (update.qr_updated_at !== null || connection.qr_updated_at === null) &&
        (status !== "WORKING" || (connection.last_connected_at !== null && connection.automatic_restart_attempts === 0)) &&
        ((status !== "FAILED" && status !== "STOPPED") || connection.last_disconnected_at !== null)
    ) {
        await syncStorePhone();
        return connection;
    }

    const { data, error } = await supabase
        .from("whatsapp_connections")
        .upsert(update, { onConflict: "restaurant_id" })
        .select(CONNECTION_SELECT)
        .single();

    if (error) throw error;
    await syncStorePhone();
    return parseConnectionRow(data);
}

function jsonError(error: unknown) {
    if (error instanceof Response) {
        const message = error.status === 401
            ? "Sessão inválida ou expirada. Saia e entre novamente no iMenu."
            : error.status === 404
                ? "Restaurante não encontrado ou sem acesso."
                : `Não foi possível concluir a solicitação (HTTP ${error.status}).`;
        return NextResponse.json(
            { error: message },
            { status: error.status }
        );
    }

    console.error("[WHATSAPP_CONNECTION]", error);
    return NextResponse.json(
        {
            error:
                error instanceof Error
                    ? error.message
                    : "Não foi possível atualizar a conexão.",
        },
        { status: 500 }
    );
}

export async function GET(request: NextRequest) {
    try {
        const restaurantId = request.nextUrl.searchParams.get("restaurantId");
        if (!restaurantId) {
            return NextResponse.json(
                { error: "restaurantId is required" },
                { status: 400 }
            );
        }

        const { supabase, restaurant } = await requireOwnedRestaurant(
            request,
            restaurantId
        );
        if (request.nextUrl.searchParams.get("statusOnly") === "1") {
            const { data, error } = await supabase
                .from("whatsapp_connections")
                .select("desired_state, status")
                .eq("restaurant_id", restaurantId)
                .maybeSingle();

            if (error) throw error;
            return NextResponse.json({
                connected: data?.desired_state === "connected" && data.status === "WORKING",
            });
        }

        return await withWhatsAppPairingLock(restaurantId, async () => {
            let connection = await readConnection(supabase, restaurantId);

            // Status checks must be read-only. Updating the WAHA session config while
            // merely opening this page can restart a healthy GOWS session and make the
            // UI incorrectly return to QR mode.
            if (connection?.desired_state === "connected") {
                try {
                    const session = await getWahaSession(connection.session_name);

                    if (session) {
                        connection = await updateFromWahaSession({
                            supabase,
                            restaurantId,
                            sessionName: connection.session_name,
                            session,
                            connection,
                            storePhoneMissing: !restaurant.store_whatsapp?.trim(),
                        });
                    } else {
                        const now = new Date().toISOString();
                        const { error } = await supabase
                            .from("whatsapp_connections")
                            .update({
                                status: "FAILED",
                                qr_code_data: null,
                                qr_updated_at: null,
                                last_disconnected_at: now,
                                last_event_at: now,
                                last_error:
                                    "A sessão não foi encontrada no servidor do WhatsApp.",
                                updated_at: now,
                            })
                            .eq("restaurant_id", restaurantId);

                        if (error) throw error;
                        connection = await readConnection(supabase, restaurantId);
                    }
                } catch (error) {
                    // A temporary WAHA/API outage must not overwrite a valid connected
                    // state in Supabase. Realtime or the next page load will reconcile it.
                    console.warn(
                        "[WHATSAPP_CONNECTION] Read-only WAHA reconciliation failed:",
                        error
                    );
                }
            }

            return NextResponse.json({ restaurant, connection });
        });
    } catch (error) {
        return jsonError(error);
    }
}

export async function POST(request: NextRequest) {
    try {
        const body = await request.json();
        const restaurantId = String(body?.restaurantId || "");
        const action = String(body?.action || "") as ConnectionAction;

        if (
            !restaurantId ||
            !["connect", "reconnect", "refresh_qr", "disconnect", "request_code"].includes(action)
        ) {
            return NextResponse.json(
                { error: "Invalid request" },
                { status: 400 }
            );
        }

        const { supabase, restaurant } = await requireOwnedRestaurant(
            request,
            restaurantId
        );
        return await withWhatsAppPairingLock(restaurantId, async () => {
            const existing = await readConnection(supabase, restaurantId);
            const sessionName =
                existing?.session_name || buildWahaSessionName(restaurantId);
            const now = new Date().toISOString();

            if (action === "request_code") {
                const enteredPhone = String(body?.phoneNumber || "").replace(/\D/g, "");
                const phoneNumber = /^\d{10,11}$/.test(enteredPhone) ? "55" + enteredPhone : enteredPhone;
                if (!/^\d{10,15}$/.test(phoneNumber)) {
                    return NextResponse.json(
                        { error: "Informe um número com DDD e código do país." },
                        { status: 400 }
                    );
                }
                if (existing?.desired_state !== "connected") {
                    return NextResponse.json(
                        { error: "Inicie a conexão do WhatsApp primeiro." },
                        { status: 409 }
                    );
                }
                const session = await getWahaSession(sessionName);
                if (!session || !["SCAN_QR_CODE", "STARTING"].includes(session.status)) {
                    return NextResponse.json(
                        { error: "A conexão não está aguardando um código. Inicie uma nova conexão." },
                        { status: 409 }
                    );
                }
                try {
                    const code = await requestWahaPairingCode(sessionName, phoneNumber);
                    return NextResponse.json({ code });
                } catch {
                    return NextResponse.json(
                        { error: "Não foi possível gerar o código agora. Tente novamente ou use o QR Code." },
                        { status: 502 }
                    );
                }
            }

            if (action === "disconnect") {
                // Do not report success if WAHA failed to unlink the account.
                // Only change the desired state after logout succeeds, so a
                // transient provider outage cannot silently unpair customers.
                const live = await getWahaSession(sessionName);
                if (live) await logoutWahaSession(sessionName);

                const { error } = await supabase
                    .from("whatsapp_connections")
                    .upsert(
                        {
                            restaurant_id: restaurantId,
                            session_name: sessionName,
                            desired_state: "disconnected",
                            pairing_started_at: null,
                            automatic_restart_attempts: 0,
                            status: live ? "STARTING" : "STOPPED",
                            qr_code_data: null,
                            qr_updated_at: null,
                            last_disconnected_at: now,
                            last_error: null,
                            updated_at: now,
                        },
                        { onConflict: "restaurant_id" }
                    );
                if (error) throw error;

                if (live) {
                    try {
                        // Logout may start a new QR session; stop it explicitly.
                        await stopWahaSession(sessionName);
                        const after = await getWahaSession(sessionName);
                        if (after && after.status !== "STOPPED") {
                            throw new Error("WAHA did not confirm session stop");
                        }
                    } catch (stopError) {
                        await supabase.from("whatsapp_connections")
                            .update({
                                status: "FAILED",
                                last_error: "Não foi possível encerrar a sessão do WhatsApp. Tente novamente.",
                                updated_at: new Date().toISOString(),
                            })
                            .eq("restaurant_id", restaurantId);
                        throw stopError;
                    }
                    const { error: finishError } = await supabase
                        .from("whatsapp_connections")
                        .update({ status: "STOPPED", updated_at: new Date().toISOString() })
                        .eq("restaurant_id", restaurantId);
                    if (finishError) throw finishError;
                }

                return NextResponse.json({
                    restaurant,
                    connection: await readConnection(supabase, restaurantId),
                });
            }

            const { error: startingError } = await supabase
                .from("whatsapp_connections")
                .upsert(
                    {
                        restaurant_id: restaurantId,
                        session_name: sessionName,
                        desired_state: "connected",
                        pairing_started_at: now,
                        automatic_restart_attempts: 0,
                        status: "STARTING",
                        qr_code_data: null,
                        qr_updated_at: null,
                        last_restart_at:
                            action === "refresh_qr" || action === "reconnect"
                                ? now
                                : existing?.last_restart_at,
                        last_error: null,
                        updated_at: now,
                    },
                    { onConflict: "restaurant_id" }
                );

            if (startingError) throw startingError;

            if (action === "refresh_qr") {
                // An absent session is fine. Other logout failures must be
                // surfaced instead of claiming that a new QR was requested.
                if (await getWahaSession(sessionName)) {
                    await logoutWahaSession(sessionName);
                }
            }

            let session: WahaSession;
            if (action === "reconnect") {
                const savedSession = await getWahaSession(sessionName);
                session = savedSession
                    ? await restartWahaSession(sessionName)
                    : await ensureWahaSession(restaurantId, sessionName);
            } else {
                session = await ensureWahaSession(restaurantId, sessionName);
            }

            if (session.status === "STARTING") {
                await new Promise((resolve) => setTimeout(resolve, 700));
                session = (await getWahaSession(sessionName)) || session;
            }

            const connection = await updateFromWahaSession({
                supabase,
                restaurantId,
                sessionName,
                session,
                connection: await readConnection(supabase, restaurantId) || undefined,
                storePhoneMissing: !restaurant.store_whatsapp?.trim(),
            });

            return NextResponse.json({ restaurant, connection });
        });
    } catch (error) {
        return jsonError(error);
    }
}
