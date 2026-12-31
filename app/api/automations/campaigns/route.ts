import { NextRequest, NextResponse } from "next/server";
import { requireRestaurantOwner, RestaurantOwnerAuthError } from "@/lib/auth/restaurantOwner";
import { hasIMenuPlusAccess } from "@/lib/addons/access";
import { IA_PLUS_FEATURE_MESSAGE } from "@/lib/addons/products";
import {
  CampaignError,
  cancelCampaign,
  campaignStatus,
  scheduleCampaign,
} from "@/lib/services/marketingCampaigns";

export const dynamic = "force-dynamic";

async function handle(request: NextRequest) {
  try {
    const id = request.nextUrl.searchParams.get("restaurantId") || "";
    await requireRestaurantOwner(request, id);
    if (request.method === "DELETE") {
      await cancelCampaign(id, request.nextUrl.searchParams.get("campaign") || "");
    }
    if (request.method === "POST") {
      if (!(await hasIMenuPlusAccess(id)))
        return NextResponse.json({ error: IA_PLUS_FEATURE_MESSAGE }, { status: 402 });
      if (Number(request.headers.get("content-length")) > 6 * 1024 * 1024)
        return NextResponse.json({ error: "O envio deve ter até 6 MB." }, { status: 413 });
      const preview = request.nextUrl.searchParams.get("action");
      if (preview !== "preview" && preview !== "schedule") throw new CampaignError("Ação inválida.");
      const form = await request.formData();
      return NextResponse.json(await scheduleCampaign(id, form, preview === "preview"));
    }
    return NextResponse.json(
      { campaign: await campaignStatus(id) },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (error) {
    if (error instanceof RestaurantOwnerAuthError || error instanceof CampaignError)
      return NextResponse.json(
        { error: error.message },
        { status: error instanceof CampaignError ? 400 : error.status },
      );
    console.error("[MARKETING_CAMPAIGNS]", error instanceof Error ? error.name : "error");
    return NextResponse.json({ error: "Não foi possível processar a campanha." }, { status: 500 });
  }
}
export { handle as GET, handle as POST, handle as DELETE };
