import { NextResponse } from "next/server";
import { isProductionAlertRuntime } from "@/lib/dev/health";
import { recoverFailedSupportGreetings } from "@/lib/services/supportWhatsApp";
import { recoverFailedWhatsAppSessions } from "@/lib/services/whatsappPairingCleanup";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function GET(request: Request) {
    const secret = process.env.CRON_SECRET?.trim();
    if (!secret || request.headers.get("authorization") !== "Bearer " + secret)
        return NextResponse.json({ error: "Não autorizado." }, { status: 401 });
    if (!isProductionAlertRuntime()) return NextResponse.json({ skipped: true });
    try {
        const [sessions] = await Promise.all([
            recoverFailedWhatsAppSessions(),
            recoverFailedSupportGreetings().catch(error => console.error("[waha-recovery] support greetings:", error)),
        ]);
        return NextResponse.json(sessions);
    } catch (error) {
        console.error("[waha-recovery]", error);
        return NextResponse.json({ error: "Falha na reconexão do WAHA." }, { status: 500 });
    }
}
