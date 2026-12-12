import { NextRequest, NextResponse } from "next/server";
import { requireRestaurantOwner, RestaurantOwnerAuthError } from "@/lib/auth/restaurantOwner";
import { simulateWhatsAppBotMessage, type WhatsAppDemoState } from "@/lib/services/whatsappAutomation";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

const SESSION_TTL = 30 * 60_000;
const RATE_WINDOW = 60 * 60_000;
type Session = { state: WhatsAppDemoState; expires: number; busy: boolean };
const sessions = new Map<string, Session>();
const limits = new Map<string, { expires: number; count: number; ai: number }>();

export async function POST(request: NextRequest) {
    try {
        const restaurantId = request.nextUrl.searchParams.get("restaurantId") || "";
        if (!restaurantId) return NextResponse.json({ error: "Restaurante não encontrado." }, { status: 400 });
        const { user } = await requireRestaurantOwner(request, restaurantId);
        const body = await request.json();
        const text = typeof body?.text === "string" ? body.text.trim() : "";
        const sessionId = typeof body?.sessionId === "string" ? body.sessionId : "";
        if (!text || text.length > 2000 || !/^[a-f0-9-]{36}$/i.test(sessionId) || typeof body.aiEnabled !== "boolean") {
            return NextResponse.json({ error: "Mensagem inválida." }, { status: 400 });
        }
        const now = Date.now();
        for (const [id, session] of sessions) if (!session.busy && session.expires <= now) sessions.delete(id);
        for (const [id, limit] of limits) if (limit.expires <= now) limits.delete(id);
        const key = user.id + ":" + restaurantId + ":" + sessionId;
        let session = sessions.get(key);
        if (session?.busy) return NextResponse.json({ error: "Aguarde a resposta anterior." }, { status: 409 });
        let limit = limits.get(user.id);
        if (!limit) {
            if (limits.size >= 2000) return NextResponse.json({ error: "Teste temporariamente indisponível." }, { status: 503 });
            limit = { expires: now + RATE_WINDOW, count: 0, ai: 0 };
            limits.set(user.id, limit);
        }
        if (limit.count >= 60 || (body.aiEnabled && limit.ai >= 20)) {
            return NextResponse.json({ error: "Limite de testes atingido. Tente novamente mais tarde." }, { status: 429 });
        }
        if (!session) {
            if (sessions.size >= 1000) return NextResponse.json({ error: "Teste temporariamente indisponível." }, { status: 503 });
            session = { state: { history: [], order: { draft: null }, handedOff: false }, expires: now + SESSION_TTL, busy: false };
            sessions.set(key, session);
        }
        limit.count++;
        if (body.aiEnabled) limit.ai++;
        session.busy = true;
        try {
            const result = await simulateWhatsAppBotMessage(restaurantId, text, body.aiEnabled, session.state);
            return NextResponse.json(result);
        } finally {
            session.busy = false;
            session.expires = Date.now() + SESSION_TTL;
        }
    } catch (error) {
        if (error instanceof RestaurantOwnerAuthError) return NextResponse.json({ error: error.message }, { status: error.status });
        console.error("[WHATSAPP_DEMO]", error);
        return NextResponse.json({ error: "Não foi possível testar o robô. Tente novamente." }, { status: 500 });
    }
}
