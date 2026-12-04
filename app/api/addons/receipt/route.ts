import { NextResponse } from "next/server";
import { requireRestaurantOwner, RestaurantOwnerAuthError } from "@/lib/auth/restaurantOwner";
import { query } from "@/lib/database/sql";
import { canDownloadPlusReceipt, type ReceiptPayment } from "@/lib/addons/receipt";
import { buildPlusReceiptPdf } from "@/lib/addons/receiptPdf";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const headers = { "Cache-Control": "private, no-store" };

export async function GET(request: Request) {
    const params = new URL(request.url).searchParams;
    const restaurantId = params.get("restaurantId");
    const paymentId = params.get("paymentId");
    if (!restaurantId || !paymentId || !UUID.test(restaurantId) || !UUID.test(paymentId)) {
        return NextResponse.json({ error: "Pagamento ou restaurante inválido." }, { status: 400, headers });
    }
    try {
        const { restaurant } = await requireRestaurantOwner(request, restaurantId);
        const result = await query<ReceiptPayment>(
            `SELECT p.id, p.amount_cents, p.status, p.billing_type, p.paid_at
             FROM public.restaurant_addon_payments p
             JOIN public.restaurant_addons a ON a.id = p.addon_id
             WHERE p.id = $1 AND a.restaurant_id = $2 AND a.product_key = 'ia_plus'
             LIMIT 1`,
            [paymentId, restaurantId],
        );
        const payment = result.rows[0];
        if (!payment) return NextResponse.json({ error: "Pagamento não encontrado." }, { status: 404, headers });
        if (!canDownloadPlusReceipt("ia_plus", payment) || !restaurant.name) {
            return NextResponse.json({ error: "Recibo indisponível para este pagamento." }, { status: 409, headers });
        }
        const pdf = await buildPlusReceiptPdf({ payment, restaurantName: restaurant.name });
        return new Response(new Uint8Array(pdf), {
            headers: {
                ...headers,
                "Content-Type": "application/pdf",
                "Content-Disposition": `attachment; filename="recibo-imenu-plus-${paymentId}.pdf"`,
            },
        });
    } catch (error) {
        const status = error instanceof RestaurantOwnerAuthError ? error.status : 500;
        if (status === 500) console.error("[PLUS_RECEIPT]", error);
        return NextResponse.json({ error: status === 500 ? "Não foi possível gerar o recibo." : (error as Error).message }, { status, headers });
    }
}
