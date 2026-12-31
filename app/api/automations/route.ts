import { NextRequest, NextResponse } from "next/server";
import {
  requireRestaurantOwner,
  RestaurantOwnerAuthError,
} from "@/lib/auth/restaurantOwner";
import { query } from "@/lib/database/sql";
import { hasIMenuPlusAccess } from "@/lib/addons/access";
import { IA_PLUS_FEATURE_MESSAGE } from "@/lib/addons/products";
import {
  AUTOMATION_KINDS,
  readAutomationSettings,
  type AutomationSettings,
  type AutomationKind,
} from "@/lib/services/crmRules";
import { automationOffers } from "@/lib/services/crmAutomations";
export const dynamic = "force-dynamic";

const HISTORY_PAGE_SIZE = 10;
type HistoryRow = {
  id: string;
  kind: AutomationKind | "campaign";
  customer_name: string;
  phone: string | null;
  offer: string | null;
  status: "sent" | "failed";
  occurred_at: string;
  demo: boolean;
};

async function getAutomationHistory(restaurantId: string, page: number) {
  const offset = page * HISTORY_PAGE_SIZE;
  const [real, total] = await Promise.all([
    query<HistoryRow>(
      `SELECT h.dedupe_key AS id, h.automation_type AS kind,
         COALESCE(NULLIF(c.name, ''), 'Cliente') AS customer_name,
         h.customer_phone AS phone, h.context->>'offer' AS offer,
         h.status, COALESCE(h.sent_at, h.created_at) AS occurred_at, false AS demo
       FROM whatsapp_outbound_messages h
       LEFT JOIN customers c ON c.restaurant_id = h.restaurant_id AND c.phone = h.customer_phone
       WHERE h.restaurant_id = $1
         AND h.automation_type IN ('cart', 'reactivation', 'habit', 'loyalty', 'campaign')
         AND h.status IN ('sent', 'failed')
       ORDER BY h.created_at DESC, h.dedupe_key DESC
       LIMIT $2 OFFSET $3`,
      [restaurantId, HISTORY_PAGE_SIZE, offset],
    ),
    query<{ total: number }>(
      `SELECT COUNT(*)::int AS total FROM whatsapp_outbound_messages
       WHERE restaurant_id = $1 AND automation_type IN ('cart', 'reactivation', 'habit', 'loyalty', 'campaign')
         AND status IN ('sent', 'failed')`,
      [restaurantId],
    ),
  ]);
  return NextResponse.json(
    { history: real.rows, total: Number(total.rows[0]?.total || 0) },
    { headers: { "Cache-Control": "no-store" } },
  );
}

async function updateAutomationToggle(request: NextRequest, id: string) {
  const body = await request.json().catch(() => null);
  const kind = AUTOMATION_KINDS.find((option) => option === body?.kind);
  const enabled = body?.enabled;
  if (!kind || typeof enabled !== "boolean") {
    return NextResponse.json({ error: "Alteração inválida." }, { status: 400 });
  }

  let expectedOffer: string | null = null;
  if (enabled) {
    const { rows } = await query<{ automations: unknown; offer: string | null }>(
      "SELECT automations, (automations->$2::text->'offer')::text AS offer FROM whatsapp_bot_settings WHERE restaurant_id=$1",
      [id, kind],
    );
    const offer = readAutomationSettings(rows[0]?.automations)[kind].offer;
    expectedOffer = rows[0]?.offer ?? null;
    if (offer && !(await automationOffers(id)).some((option) => option.value === offer)) {
      return NextResponse.json(
        { error: "Selecione uma oferta ativa na página de Marketing." },
        { status: 400 },
      );
    }
  }

  // Merge only the selected flag. If an offer changed during validation, retry with its new value.
  const { rows } = await query(
    `INSERT INTO whatsapp_bot_settings (restaurant_id, automations)
     VALUES ($1, jsonb_build_object($2::text, jsonb_build_object('enabled', $3::boolean)))
     ON CONFLICT (restaurant_id) DO UPDATE SET
       automations = COALESCE(whatsapp_bot_settings.automations, '{}'::jsonb)
         || jsonb_build_object($2::text,
           CASE WHEN jsonb_typeof(whatsapp_bot_settings.automations->$2::text) = 'object'
             THEN whatsapp_bot_settings.automations->$2::text ELSE '{}'::jsonb END
           || jsonb_build_object('enabled', $3::boolean)),
       updated_at = now()
     WHERE NOT $3::boolean OR (whatsapp_bot_settings.automations->$2::text->'offer') IS NOT DISTINCT FROM $4::jsonb
     RETURNING restaurant_id`,
    [id, kind, enabled, expectedOffer],
  );
  if (!rows.length) {
    return NextResponse.json(
      { error: "A oferta desta automação mudou. Tente novamente." },
      { status: 409 },
    );
  }
  return NextResponse.json({ enabled });
}

async function handle(request: NextRequest, save: boolean) {
  try {
    const id = request.nextUrl.searchParams.get("restaurantId") || "";
    await requireRestaurantOwner(request, id);
    if (!save && request.nextUrl.searchParams.get("history") === "1") {
      const requested = Number(request.nextUrl.searchParams.get("page") || 0);
      const page = Number.isFinite(requested) ? Math.min(1000, Math.max(0, Math.floor(requested))) : 0;
      return getAutomationHistory(id, page);
    }
    if (save) {
      if (!(await hasIMenuPlusAccess(id))) return NextResponse.json({ error: IA_PLUS_FEATURE_MESSAGE, code: "IA_PLUS_REQUIRED" }, { status: 402 });
      if (request.method === "PATCH") return await updateAutomationToggle(request, id);
      const body = await request.json();
      const settings = readAutomationSettings(body);
      const offers = await automationOffers(id);
      for (const kind of AUTOMATION_KINDS)
        if (
          settings[kind].enabled &&
          settings[kind].offer &&
          !offers.some((x) => x.value === settings[kind].offer)
        )
          return NextResponse.json(
            { error: "Selecione uma oferta ativa e disponível." },
            { status: 400 },
          );
      await query(
        `INSERT INTO whatsapp_bot_settings(restaurant_id,automations) VALUES($1,$2::jsonb) ON CONFLICT(restaurant_id) DO UPDATE SET automations=COALESCE(whatsapp_bot_settings.automations,'{}'::jsonb) || EXCLUDED.automations,updated_at=now()`,
        [id, JSON.stringify(Object.hasOwn(body ?? {}, "loyalty") ? settings : Object.fromEntries(Object.entries(settings).filter(([key]) => key !== "loyalty")))],
      );
      return NextResponse.json({ settings });
    }
    const [settings, offers, connection, plus] = await Promise.all([
      query<{ automations: Partial<AutomationSettings> | null }>(
        "SELECT automations FROM whatsapp_bot_settings WHERE restaurant_id=$1",
        [id],
      ),
      automationOffers(id),
      query(
        "SELECT w.status, r.name FROM restaurants r LEFT JOIN whatsapp_connections w ON w.restaurant_id=r.id WHERE r.id=$1",
        [id],
      ),
      hasIMenuPlusAccess(id),
    ]);
    const savedAutomations = settings.rows[0]?.automations;
    return NextResponse.json(
      {
        settings: readAutomationSettings(savedAutomations),
        configuredKinds: AUTOMATION_KINDS.filter((kind) => typeof savedAutomations?.[kind]?.enabled === "boolean"),
        plus,
        offers: offers.map(({ value, label }) => ({ value, label })),
        connected: connection.rows[0]?.status === "WORKING",
        restaurantName: connection.rows[0]?.name || "Restaurante",
      },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (error) {
    console.error("[CRM_SETTINGS]", error);
    return NextResponse.json(
      {
        error:
          error instanceof RestaurantOwnerAuthError
            ? error.message
            : "Não foi possível salvar as automações.",
      },
      {
        status: error instanceof RestaurantOwnerAuthError ? error.status : 500,
      },
    );
  }
}
export const GET = (r: NextRequest) => handle(r, false);
export const PUT = (r: NextRequest) => handle(r, true);
export const PATCH = (r: NextRequest) => handle(r, true);
