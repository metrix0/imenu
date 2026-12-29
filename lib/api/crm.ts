import { supabase } from "@/lib/database/supabaseClient";
import { useCreationStore } from "@/lib/stores/restaurant-owner/creationStore";
import { IA_PLUS_FEATURE_MESSAGE } from "@/lib/addons/products";

export async function confirmPlusFeatureTrial(
    restaurantId: string,
    evidence: { feature: "automatic_upsell" } | { feature: "menu_media"; itemId: string },
) {
    await crmRequest("/api/ia-plus/feature-trial", restaurantId, {
        method: "POST",
        body: JSON.stringify(evidence),
    }).catch(error => console.error("[PLUS_FEATURE_TRIALS] Confirmation failed", error));
}
export async function crmRequest(
  path: string,
  restaurantId: string,
  init: RequestInit = {},
) {
  const {
    data: { session },
  } = await supabase.auth.getSession();
  if (!session) throw new Error("Sua sessão expirou. Entre novamente.");
  const checkedAt = Date.now();
  const response = await fetch(
    `${path}${path.includes("?") ? "&" : "?"}restaurantId=${encodeURIComponent(restaurantId)}`,
    {
      ...init,
      cache: "no-store",
      headers: {
        ...init.headers,
        ...(init.body instanceof FormData ? {} : { "Content-Type": "application/json" }),
        Authorization: `Bearer ${session.access_token}`,
      },
    },
  );
  const data = await response.json();
  if (!response.ok) {
    if (path.split("?")[0] === "/api/whatsapp/inbox" && response.status === 403 && data.error === IA_PLUS_FEATURE_MESSAGE)
      useCreationStore.getState().rememberPlus(restaurantId, false, checkedAt);
    throw new Error(data.error || "Não foi possível concluir a solicitação.");
  }
  return data;
}
