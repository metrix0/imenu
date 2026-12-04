import { NextResponse } from "next/server";
import { createSupabaseServerClient } from "@/lib/database/supabaseServerClient";
import { query } from "@/lib/database/sql";
import { effectiveOwnerPhone, normalizeContactPhone } from "@/lib/utils/contactPhones";

type ContactRow = { phone: string | null; store_whatsapp: string | null };
type Context = { params: Promise<{ id: string }> };

async function handle(request: Request, context: Context, update: boolean) {
    const token = request.headers.get("authorization")?.match(/^Bearer\s+(.+)$/i)?.[1];
    if (!token) return NextResponse.json({ error: "Sessão inválida ou expirada." }, { status: 401 });
    try {
        const { id } = await context.params;
        const supabase = createSupabaseServerClient();
        const { data: { user }, error: authError } = await supabase.auth.getUser(token);
        if (authError || !user) return NextResponse.json({ error: "Sessão inválida ou expirada." }, { status: 401 });
        const current = await query<ContactRow>(
            "SELECT phone, store_whatsapp FROM public.restaurants WHERE id = $1 AND user_id = $2",
            [id, user.id]
        );
        let row = current.rows[0];
        if (!row) return NextResponse.json({ error: "Restaurante não encontrado." }, { status: 404 });
        let metadataPhone = user.user_metadata?.phone;
        if (update) {
            const body = await request.json();
            const field = body?.field;
            if (field !== "store_whatsapp" && field !== "phone") {
                return NextResponse.json({ error: "Campo inválido." }, { status: 400 });
            }
            const raw = String(body?.value ?? "").trim();
            const phone = normalizeContactPhone(raw);
            if ((field === "phone" && phone?.length !== 11) || (field === "store_whatsapp" && raw && !phone)) {
                return NextResponse.json({ error: "Informe um número válido com DDD." }, { status: 400 });
            }
            const changed = await query<ContactRow>(
                `UPDATE public.restaurants SET ${field} = $3 WHERE id = $1 AND user_id = $2 RETURNING phone, store_whatsapp`,
                [id, user.id, phone]
            );
            if (!changed.rows[0]) return NextResponse.json({ error: "Restaurante não encontrado." }, { status: 404 });
            row = changed.rows[0];
            if (field === "phone" && metadataPhone !== phone) {
                // Signup and several support flows also read account metadata.
                const { error } = await supabase.auth.admin.updateUserById(user.id, { user_metadata: { phone } });
                if (error) throw error;
                metadataPhone = phone;
            }
        }
        return NextResponse.json({
            storeWhatsapp: normalizeContactPhone(row.store_whatsapp),
            ownerPhone: effectiveOwnerPhone(row.phone, metadataPhone),
        }, { headers: { "Cache-Control": "no-store" } });
    } catch (error) {
        console.error("[CONTACT_PHONES]", error);
        return NextResponse.json({ error: "Não foi possível atualizar os telefones." }, { status: 500 });
    }
}

export function GET(request: Request, context: Context) { return handle(request, context, false); }
export function PATCH(request: Request, context: Context) { return handle(request, context, true); }
