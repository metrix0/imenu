import { NextRequest, NextResponse } from "next/server";
import { requireRestaurantOwner, RestaurantOwnerAuthError } from "@/lib/auth/restaurantOwner";
import { isUuid } from "@/lib/promotions/automatic";
import { normalizeCustomerPhone } from "@/lib/services/crmRules";
import { blockCustomer, listCustomerBlocks, unblockCustomer } from "@/lib/services/customerBlocks";

const failure = (error: string, status: number) => NextResponse.json({ error }, { status });

async function handle(request: NextRequest) {
  const id = request.nextUrl.searchParams.get("restaurantId") ?? "";
  if (!isUuid(id)) return failure("Restaurante inválido.", 400);
  try {
    await requireRestaurantOwner(request, id);
    if (request.method !== "GET") {
      const body = await request.json().catch(() => null);
      const phone = typeof body?.phone === "string" && /^[+()\d.\s-]+$/.test(body.phone)
        ? normalizeCustomerPhone(body.phone) : null;
      if (!phone) return failure("Informe o telefone com DDD.", 400);
      if (request.method === "DELETE") {
        await unblockCustomer(id, phone);
      } else {
        if (![0, 1, 7, 30].includes(body.days) || typeof body.reason !== "string" || body.reason.length > 200)
          return failure("Verifique o motivo e a duração.", 400);
        if (!await blockCustomer(id, phone, body.days, body.reason.trim()))
          return failure("Este número já está bloqueado.", 409);
      }
    }
    return NextResponse.json(await listCustomerBlocks(id), { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    if (error instanceof RestaurantOwnerAuthError) return failure(error.message, error.status);
    return failure("Não foi possível acessar os bloqueios.", 500);
  }
}

export { handle as GET, handle as POST, handle as DELETE };
