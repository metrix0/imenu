import { isIP } from "node:net";
import { NextResponse } from "next/server";
import { getPublicWhatsAppDemoRestaurant } from "@/lib/services/whatsappPublicDemo";
import { simulateWhatsAppBotMessage, type WhatsAppDemoState } from "@/lib/services/whatsappAutomation";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

const HOUR = 60 * 60_000;
const SESSION_TTL = 30 * 60_000;
const MAX_PER_IP = 20;
const MAX_PER_HOUR = 100;
const MAX_PER_DAY = 300;
const MAX_CONCURRENT = 3;
type Session = { state: WhatsAppDemoState; expires: number; busy: boolean };
type Limit = { count: number; expires: number };
const sessions = new Map<string, Session>();
const limits = new Map<string, Limit>();
let hour: Limit = { count: 0, expires: 0 };
let day: Limit = { count: 0, expires: 0 };
let active = 0;

function sameOrigin(request: Request) {
    const origin = request.headers.get("origin");
    const host = request.headers.get("host");
    if (!origin || !host) return false;
    try {
        const url = new URL(origin);
        return url.host === host && (url.protocol === "https:" || url.hostname === "localhost" || url.hostname === "127.0.0.1");
    } catch {
        return false;
    }
}

function requestIp(request: Request) {
    // The deployed Caddy proxy sets X-Forwarded-For. Never prefer a client-supplied X-Real-IP.
    const candidate = request.headers.get("x-forwarded-for")?.split(",").at(-1)?.trim() || "";
    return isIP(candidate) ? candidate : "unknown";
}

const limited = () => NextResponse.json({ error: "Limite de testes atingido. Tente novamente mais tarde." }, { status: 429 });

export async function GET() {
    try {
        const restaurant = await getPublicWhatsAppDemoRestaurant();
        if (!restaurant) return NextResponse.json({ error: "Demonstração temporariamente indisponível." }, { status: 503 });
        return NextResponse.json({ name: restaurant.name || "Pizzaria La Grucia", logoPath: restaurant.logo_url }, {
            headers: { "Cache-Control": "public, max-age=60" },
        });
    } catch {
        return NextResponse.json({ error: "Demonstração temporariamente indisponível." }, { status: 503 });
    }
}

export async function POST(request: Request) {
    if (!sameOrigin(request)) return NextResponse.json({ error: "Origem não permitida." }, { status: 403 });
    if (Number(request.headers.get("content-length")) > 12_000) return NextResponse.json({ error: "Mensagem muito longa." }, { status: 413 });
    let body: { text?: unknown; sessionId?: unknown };
    try {
        const reader = request.body?.getReader();
        if (!reader) return NextResponse.json({ error: "Mensagem inválida." }, { status: 400 });
        const decoder = new TextDecoder();
        let raw = "";
        let bytes = 0;
        try {
            for (;;) {
                const { done, value } = await reader.read();
                if (done) break;
                bytes += value.byteLength;
                if (bytes > 12_000) {
                    await reader.cancel().catch(() => undefined);
                    return NextResponse.json({ error: "Mensagem muito longa." }, { status: 413 });
                }
                raw += decoder.decode(value, { stream: true });
            }
            raw += decoder.decode();
        } finally {
            reader.releaseLock();
        }
        body = JSON.parse(raw);
    } catch {
        return NextResponse.json({ error: "Mensagem inválida." }, { status: 400 });
    }
    const text = typeof body?.text === "string" ? body.text.trim() : "";
    const sessionId = typeof body?.sessionId === "string" ? body.sessionId : "";
    if (!text || text.length > 2000 || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(sessionId)) {
        return NextResponse.json({ error: "Mensagem inválida." }, { status: 400 });
    }

    const now = Date.now();
    for (const [key, session] of sessions) if (!session.busy && session.expires <= now) sessions.delete(key);
    for (const [ip, limit] of limits) if (limit.expires <= now) limits.delete(ip);
    if (hour.expires <= now) hour = { count: 0, expires: now + HOUR };
    if (day.expires <= now) day = { count: 0, expires: now + 24 * HOUR };
    if (hour.count >= MAX_PER_HOUR || day.count >= MAX_PER_DAY) return limited();
    if (active >= MAX_CONCURRENT) return NextResponse.json({ error: "O robô está ocupado. Tente novamente em instantes." }, { status: 503 });

    const ip = requestIp(request);
    const key = ip + ":" + sessionId;
    const existing = sessions.get(key);
    if (existing?.busy) return NextResponse.json({ error: "Aguarde a resposta anterior." }, { status: 409 });
    const limit = limits.get(ip) ?? { count: 0, expires: now + HOUR };
    if (limit.count >= MAX_PER_IP) return limited();
    if ((!existing && sessions.size >= 300) || (!limits.has(ip) && limits.size >= 1000)) return limited();
    limit.count++;
    limits.set(ip, limit);
    hour.count++;
    day.count++;
    active++;
    const session: Session = existing ?? {
        state: { history: [], order: { draft: null }, handedOff: false },
        expires: now + SESSION_TTL, busy: false,
    };
    sessions.set(key, session);
    session.busy = true;
    try {
        const restaurant = await getPublicWhatsAppDemoRestaurant();
        if (!restaurant) return NextResponse.json({ error: "Demonstração temporariamente indisponível." }, { status: 503 });
        // No restaurant ID, mode or order data can be selected by the caller.
        const reply = await simulateWhatsAppBotMessage(restaurant.id, text, true, session.state);
        return NextResponse.json(reply, { headers: { "Cache-Control": "no-store" } });
    } catch (error) {
        console.error("[WHATSAPP_PUBLIC_DEMO]", error instanceof Error ? error.name : "unknown");
        return NextResponse.json({ error: "Não foi possível testar o robô. Tente novamente." }, { status: 500 });
    } finally {
        session.busy = false;
        session.expires = Date.now() + SESSION_TTL;
        active--;
    }
}
