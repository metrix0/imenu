import { NextResponse } from "next/server";
import { hasIMenuPlusAccess } from "@/lib/addons/access";
import { recordPlusFeatureTrials } from "@/lib/addons/featureTrials";
import { buildOrdersWorkbook, type ExportOrder, type ExportOrderItem } from "@/lib/analytics/ordersWorkbook";
import { requireRestaurantOwner, RestaurantOwnerAuthError } from "@/lib/auth/restaurantOwner";
import { query } from "@/lib/database/sql";
import { fiscalEnvironment } from "@/lib/nfce/sefaz";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const TIME_ZONE = "America/Sao_Paulo";
const MAX_ORDERS = 20_000;
const MAX_ITEMS = 50_000;
const STATUSES = ["all", "done", "canceled"];
const HEADERS = { "Cache-Control": "private, no-store" };

function isDate(value: string | null): value is string {
    if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value) || value.startsWith("0000")) return false;
    const date = new Date(value + "T00:00:00Z");
    return Number.isFinite(date.valueOf()) && date.toISOString().slice(0, 10) === value;
}

function exportError(error: string, status: number, code?: string) {
    return NextResponse.json({ error, code }, { status, headers: HEADERS });
}

export async function GET(request: Request, context: { params: Promise<{ id: string }> }) {
    const { id } = await context.params;
    const params = new URL(request.url).searchParams;
    const from = params.get("from");
    const to = params.get("to");
    const status = params.get("status") ?? "all";
    const includeItems = params.get("items") === "1";
    const includeCustomer = params.get("customer") === "1";

    if (!UUID.test(id) || !isDate(from) || !isDate(to) || from > to || !STATUSES.includes(status)) {
        return exportError("Restaurante, período ou situação inválidos.", 400);
    }

    try {
        await requireRestaurantOwner(request, id);
        if (!(await hasIMenuPlusAccess(id))) {
            return exportError("Baixar planilhas é uma função do iMenu Plus.", 403, "PLUS_REQUIRED");
        }

        const { rows: orders } = await query<ExportOrder>(
            `SELECT id, display_id::text, status, is_delivery, payment_method, delivery_cents, total_cents,
                    EXTRACT(EPOCH FROM (created_at AT TIME ZONE $5))::double precision / 86400 + 25569 AS excel_date,
                    CASE WHEN $6::boolean THEN customer_name END AS customer_name,
                    CASE WHEN $6::boolean THEN customer_phone END AS customer_phone
             FROM public.orders
             WHERE restaurant_id = $1
               AND created_at >= ($2::date::timestamp AT TIME ZONE $5)
               AND created_at < (($3::date + 1)::timestamp AT TIME ZONE $5)
               AND ($4 = 'all' OR status = NULLIF($4, 'all')::public.order_status)
             ORDER BY created_at DESC, id DESC
             LIMIT $7`,
            [id, from, to, status, TIME_ZONE, includeCustomer, MAX_ORDERS + 1],
        );
        if (!orders.length) return exportError("Nenhum pedido encontrado para o período e a situação selecionados.", 404);
        if (orders.length > MAX_ORDERS) return exportError("Há pedidos demais para uma planilha. Selecione um período menor.", 422);

        let items: ExportOrderItem[] | null = null;
        if (includeItems) {
            // Issued notes keep their original classification even after menu edits.
            // Never substitute today's codes for a missing archived line.
            const result = await query<ExportOrderItem>(
                `SELECT i.order_id, i.name, i.quantity, i.price_cents, i.total_cents,
                        d.order_id IS NOT NULL AS issued,
                        CASE WHEN d.order_id IS NOT NULL THEN (
                            SELECT line->'tax' FROM jsonb_array_elements(d.sale->'items') line
                            WHERE line->>'uuid' = i.item_id::text LIMIT 1
                        ) WHEN i.item_id IS NOT NULL THEN
                            COALESCE(f.data->'itemTaxes'->(i.item_id::text), f.data->'defaultTax')
                        END AS tax
                 FROM public.order_items i
                 LEFT JOIN public.nfce_documents d ON d.order_id=i.order_id AND d.restaurant_id=$3
                    AND d.environment=$4 AND d.status IN ('authorized','canceled','contingency')
                 LEFT JOIN public.nfce_issuers f ON f.restaurant_id=$3 AND f.environment=$4
                 WHERE i.order_id = ANY($1::uuid[])
                 ORDER BY i.order_id, i.id
                 LIMIT $2`,
                [orders.map(order => order.id), MAX_ITEMS + 1, id, fiscalEnvironment()],
            );
            items = result.rows;
            if (items.length > MAX_ITEMS) return exportError("Há itens demais para uma planilha. Selecione um período menor.", 422);
        }

        const workbook = buildOrdersWorkbook(orders, items, includeCustomer);
        await recordPlusFeatureTrials(id, ["orders_export"]);
        return new Response(new Uint8Array(workbook), {
            headers: {
                ...HEADERS,
                "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
                "Content-Disposition": `attachment; filename="pedidos-${from}-a-${to}.xlsx"`,
            },
        });
    } catch (error) {
        if (error instanceof RestaurantOwnerAuthError) return exportError(error.message, error.status);
        console.error("[ANALYTICS_ORDERS_EXPORT]", error);
        return exportError("Não foi possível gerar a planilha de pedidos.", 500);
    }
}
