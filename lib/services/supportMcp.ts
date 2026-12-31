import { hasNewHandoffConfirmation } from "@/lib/services/whatsappHandoff";
import { supportHandoffPrompt } from "@/lib/services/supportHandoff";
import { whatsappToolArguments } from "@/lib/services/whatsappConversationEngine";
import { normalizeSupportText, knowledgeSearchTerms, knowledgeSearchSql } from "@/lib/services/whatsappKnowledgeSearch";
import { createHmac, timingSafeEqual } from "node:crypto";

import { query } from "@/lib/database/sql";
import { isDrinkSection } from "@/lib/menu/automaticOrder";
import { isCategoryAvailable, type CategorySchedule } from "@/lib/menu/categorySchedule";
import { SUPPORT_CONVERSATION_BLACKLISTED_SQL } from "@/lib/services/supportExclusions";
import { getIMenuPlusProductKnowledge } from "@/lib/addons/products";
import { calculateOnePercentPayout } from "@/lib/services/payoutSafety";
import { getWahaWebhookHmacKey } from "@/lib/services/wahaClient";

type SupportConversation = {
    id: string;
    phone: string | null;
    restaurant_id: string | null;
    handoff_prompted_at: string | null;
    blacklisted: boolean;
    blocked_handoff: boolean;
};

type DataColumn = {
    column_name: string;
    data_type: string;
};

const BLOCKED_TABLES = new Set([
    "owner_push_subscriptions",
    "support_whatsapp_connection",
    "support_conversations",
    "support_messages",
    "support_message_media",
    "support_ai_generation_contexts",
    "support_knowledge",
    "support_blacklist",
    "support_contact_exclusions",
]);

// Explicit ownership paths for tables without a direct restaurant_id.
const INDIRECT_RESTAURANT_SCOPES = new Map<string, string>([
    ["item_subcategories", `EXISTS (SELECT 1 FROM public.items AS scope_item WHERE scope_item.id = "item_subcategories"."item_id" AND scope_item.restaurant_id = $1)`],
    ["subitems", `EXISTS (SELECT 1 FROM public.item_subcategories AS scope_group JOIN public.items AS scope_item ON scope_item.id = scope_group.item_id WHERE scope_group.id = "subitems"."item_subcategory_id" AND scope_item.restaurant_id = $1)`],
    ["item_media", `EXISTS (SELECT 1 FROM public.items AS scope_item WHERE scope_item.id = "item_media"."item_id" AND scope_item.restaurant_id = $1)`],
    ["order_items", `EXISTS (SELECT 1 FROM public.orders AS scope_order WHERE scope_order.id = "order_items"."order_id" AND scope_order.restaurant_id = $1)`],
    ["order_item_subitems", `EXISTS (SELECT 1 FROM public.order_items AS scope_order_item JOIN public.orders AS scope_order ON scope_order.id = scope_order_item.order_id WHERE scope_order_item.id = "order_item_subitems"."order_item_id" AND scope_order.restaurant_id = $1)`],
    ["restaurant_addon_payments", `EXISTS (SELECT 1 FROM public.restaurant_addons AS scope_addon WHERE scope_addon.id = "restaurant_addon_payments"."addon_id" AND scope_addon.restaurant_id = $1)`],
]);

const SENSITIVE_COLUMN_PATTERNS = [
    /password/i,
    /secret/i,
    /token/i,
    /api[_-]?key/i,
    /auth/i,
    /cookie/i,
    /qr_code/i,
    /^payment_info$/i,
    /^payment_ref$/i,
    /^user_id$/i,
    /customer_(phone|email|address|name)/i,
    /^chat_id$/i,
    /^status_data$/i,
    /^provider_message_id$/i,
    /^pix_(qr_base64|copia_cola|address_key)$/i,
    /credential/i,
    /\bcpf\b/i,
    /\bcnpj\b/i,
];

export type SupportMcpToolDefinition = {
    name: string;
    description: string;
    inputSchema: Record<string, unknown>;
};

export const SUPPORT_MENU_LINK_TOOL = "get_restaurant_menu_link";

export const SUPPORT_MCP_TOOLS: SupportMcpToolDefinition[] = [
    {
        name: "search_knowledge",
        description:
            "Search the curated iMenu support knowledge base. Use this for product behavior, terminology, setup instructions and policies.",
        inputSchema: {
            type: "object",
            properties: { query: { type: "string" } },
            required: ["query"],
            additionalProperties: false,
        },
    },
    {
        name: "list_my_restaurants",
        description:
            "List iMenu restaurants matching this support conversation. By default uses the WhatsApp number. When the customer provides another phone, email, restaurant name, pass it as identifier; supplied identifiers return candidates for the AI to interpret and do not select a restaurant automatically. An empty result means only that this search found no match; it does not prove the restaurant or account does not exist.",
        inputSchema: {
            type: "object",
            properties: { identifier: { type: "string" } },
            additionalProperties: false,
        },
    },
    {
        name: "find_restaurant_public_contact",
        description:
            "Find the public WhatsApp configured by a restaurant for its customers. Use only when an end customer wants to place an order or asks about an existing order. Search by restaurant name. This tool returns store_whatsapp only and must not be used as an owner/account lookup.",
        inputSchema: {
            type: "object",
            properties: { identifier: { type: "string" } },
            required: ["identifier"],
            additionalProperties: false,
        },
    },
    {
        name: "select_restaurant",
        description:
            "Select one restaurant for this support conversation. If the restaurant was identified from an alternate phone, email or name, pass that same value as identifier.",
        inputSchema: {
            type: "object",
            properties: {
                restaurant_id: { type: "string" },
                identifier: { type: "string" },
            },
            required: ["restaurant_id"],
            additionalProperties: false,
        },
    },
    {
        name: SUPPORT_MENU_LINK_TOOL,
        description:
            "Return the exact public iMenu menu URL for the restaurant selected in this conversation. Use only when sharing that restaurant's menu link. If no restaurant is selected, identify it with list_my_restaurants and select_restaurant first.",
        inputSchema: { type: "object", properties: {}, additionalProperties: false },
    },
    {
        name: "list_restaurant_data_sources",
        description:
            "List restaurant-scoped database tables that are safe for support diagnostics, including related complement groups, options, item media, order items, ordered complements and add-on payments. New directly restaurant-scoped tables are discovered automatically.",
        inputSchema: {
            type: "object",
            properties: {},
            additionalProperties: false,
        },
    },
    {
        name: "describe_restaurant_data_source",
        description:
            "List safe columns available in one restaurant-scoped data source.",
        inputSchema: {
            type: "object",
            properties: { table: { type: "string" } },
            required: ["table"],
            additionalProperties: false,
        },
    },
    {
        name: "query_restaurant_data",
        description:
            "Read rows from one safe restaurant-scoped data source. Every query is automatically locked to the restaurant selected for this conversation. For item_subcategories, subitems, item_media, order_items, order_item_subitems and restaurant_addon_payments, the conversation WhatsApp must also match a phone registered to that restaurant. Use item_id, item_subcategory_id, order_id, order_item_id or addon_id to filter the related records. A public restaurant name or slug alone does not authorize access to these records. When analyzing orders, `order_items.price_cents` already includes selected complements, and `total_cents` includes their quantities. Query `order_item_subitems` to identify complement charges. Do not add their prices again to the recorded item total. For menu ordering query categories or items including position. This is the saved manual sort key, not a public rank. Check menu_order and delivery_position_status before discussing a customer’s view.",
        inputSchema: {
            type: "object",
            properties: {
                table: { type: "string" },
                columns: {
                    type: "array",
                    items: { type: "string" },
                },
                filters: {
                    type: "array",
                    items: {
                        type: "object",
                        properties: {
                            column: { type: "string" },
                            operator: {
                                type: "string",
                                enum: [
                                    "eq",
                                    "neq",
                                    "gt",
                                    "gte",
                                    "lt",
                                    "lte",
                                    "ilike",
                                    "is_null",
                                    "not_null",
                                ],
                            },
                            value: {},
                        },
                        required: ["column", "operator"],
                        additionalProperties: false,
                    },
                },
                order_by: { type: "string" },
                order_direction: {
                    type: "string",
                    enum: ["asc", "desc"],
                },
                limit: {
                    type: "integer",
                    minimum: 1,
                    maximum: 50,
                },
            },
            required: ["table"],
            additionalProperties: false,
        },
    },
    {
        name: "get_pix_payout_expectation",
        description:
            "Read-only forecast for the selected restaurant's pending Pix Online payouts. Call for questions about when/what amount will be received, including when no payout record exists yet. Uses confirmed-order states, 90-minute eligibility margin, and the next daily 12:00 America/Sao_Paulo cycle. This is NOT a scheduled or completed transfer and final payment-provider verification/processing may change it. Returns Pix-key blocker and latest actual payout separately.",
        inputSchema: {
            type: "object",
            properties: {},
            additionalProperties: false,
        },
    },
    {
        name: "request_human_handoff",
        description:
            "Use when you understand from the conversation that the customer wants human support. Call at most once per customer turn. The first call records the up-to-1-business-day confirmation; only a later customer message that you interpret as a positive confirmation or renewed human-support request can complete the handoff.",
        inputSchema: {
            type: "object",
            properties: {
                reason: { type: "string" },
                integration_details: {
                    type: "string",
                    enum: ["missing", "provided"],
                    description: "Na confirmação do encaminhamento de uma nova integração, use missing se o cliente ainda não especificou qual integração deseja e provided se já especificou. Omita para outros assuntos ou para configurar integrações existentes.",
                },
            },
            additionalProperties: false,
        },
    },
];

export async function searchSupportKnowledge(search: string, limit = 8, question = search) {
    const trimmedSearch = search.trim().slice(0, 500);
    if (!trimmedSearch) return [];

    // Preserve all meaningful terms, including names at the end of the question.
    const terms = knowledgeSearchTerms(trimmedSearch);
    const ranked = knowledgeSearchSql("k.title", "k.content", "$3", "$1");
    const literal = knowledgeSearchSql("k.title", "k.content", "$2", "$1");
    const safeLimit = Math.min(8, Math.max(1, limit));
    // A topical lookup (e.g. the traditional bot) can also contain a separate Plus question.
    const normalizedQuestion = normalizeSupportText(question.slice(0, 500));
    const asksAboutPlan = /\b(planos?|versao (?:gratuita e (?:a )?)?paga|recursos pagos)\b/.test(normalizedQuestion) &&
        !/\b(vivo|operadora|internet|telefonia|plano (?:de |do )?(?:celular|saude))\b/.test(normalizedQuestion) &&
        (!/\bplano (gratis|gratuito)\b/.test(normalizedQuestion) || /\bpago\b/.test(normalizedQuestion));
    const asksAboutPlus = asksAboutPlan || /\b(plus|imenuplus|bonus|beneficios)\b/.test(normalizedQuestion) ||
        /\b(multiplas fotos|video no cardapio|atendimento exclusivo|upsells automaticos|vendas ia|automacoes de marketing|robo (?:do )?whatsapp com ia)\b/.test(normalizedQuestion);
    const asksAboutPrice = /\b(precos?|valor(?:es)?|custos?|custam?|mensalidade|quanto (?:e|fica|sai|pago|pagar|por mes|o plano|o plus))\b/.test(normalizedQuestion);
    const productKnowledge = asksAboutPlus ? getIMenuPlusProductKnowledge(asksAboutPrice) : null;
    const includeProductKnowledge = (rows: KnowledgeResult[]): KnowledgeResult[] =>
        productKnowledge
            ? [productKnowledge, ...rows.filter((item) => item.id !== productKnowledge.id)].slice(0, safeLimit)
            : rows;

    type KnowledgeResult = {
        id: string;
        title: string;
        content: string;
    };

    const fullText = terms.length
        ? await query<KnowledgeResult & { relevance: number }>(
              `
                  WITH search_query AS (
                      SELECT websearch_to_tsquery('portuguese', $1) AS words
                  )
                  SELECT k.id, k.title, k.content,
                         ts_rank_cd(document.doc, sq.words, 32) AS relevance,
                          ${ranked.matchedTerms} AS matched_terms,
                          ${ranked.titleMatches} AS title_matches
                  FROM support_knowledge k
                  CROSS JOIN search_query sq
                  CROSS JOIN LATERAL (
                      SELECT ${ranked.document} AS doc
                  ) document
                  WHERE k.enabled = true AND document.doc @@ sq.words
                  ORDER BY matched_terms DESC, title_matches DESC, relevance DESC, k.updated_at DESC
                  LIMIT $2
              `,
              [terms.join(" OR "), safeLimit, terms]
          )
        : { rows: [] as (KnowledgeResult & { relevance: number })[] };

    // Use literal matches when full-text results are insufficient or weak.
    if (
        fullText.rows.length >= safeLimit &&
        Number(fullText.rows[0].relevance) >= 0.1
    ) {
        return includeProductKnowledge(fullText.rows.map(({ id, title, content }) => ({
            id,
            title,
            content,
        })));
    }

    const fallback = await query<KnowledgeResult>(
        `
            SELECT k.id, k.title, k.content
            FROM support_knowledge k
            WHERE k.enabled = true AND (
                ${literal.literalWhere}
            )
            ORDER BY
                (k.title ILIKE $1) DESC,
                (k.content ILIKE $1) DESC,
                ${literal.literalRank} DESC,
                k.updated_at DESC
            LIMIT $3
        `,
        ["%" + trimmedSearch + "%", terms, safeLimit]
    );

    const seen = new Set<string>();
    return includeProductKnowledge([...fullText.rows, ...fallback.rows]
        .filter((item) => {
            if (seen.has(item.id)) return false;
            seen.add(item.id);
            return true;
        })
        .slice(0, safeLimit)
        .map(({ id, title, content }) => ({ id, title, content })));
}

function phoneCandidates(value: string | null): string[] {
    let digits = String(value || "").replace(/\D/g, "");
    if (!digits) return [];

    if (digits.startsWith("0055")) digits = digits.slice(2);
    if (digits.startsWith("055") && digits.length >= 13) {
        digits = digits.slice(1);
    }
    if (
        digits.startsWith("0") &&
        (digits.length === 11 || digits.length === 12)
    ) {
        digits = digits.slice(1);
    }

    const values = new Set<string>();
    const addNational = (national: string) => {
        if (national.length !== 10 && national.length !== 11) return;
        values.add(national);
        values.add("55" + national);
    };

    if (
        digits.startsWith("55") &&
        (digits.length === 12 || digits.length === 13)
    ) {
        addNational(digits.slice(2));
    } else if (digits.length === 10 || digits.length === 11) {
        addNational(digits);
    } else {
        values.add(digits);
    }

    const nationalValues = [...values]
        .map((candidate) =>
            candidate.startsWith("55") &&
            (candidate.length === 12 || candidate.length === 13)
                ? candidate.slice(2)
                : candidate
        )
        .filter((candidate) => candidate.length === 10 || candidate.length === 11);

    for (const national of nationalValues) {
        if (national.length === 11 && national[2] === "9") {
            addNational(national.slice(0, 2) + national.slice(3));
        } else if (
            national.length === 10 &&
            /^[6-9]$/.test(national[2] || "")
        ) {
            addNational(national.slice(0, 2) + "9" + national.slice(2));
        }
    }

    return [...values];
}

async function getConversation(
    conversationId: string
): Promise<SupportConversation> {
    const result = await query<SupportConversation>(
        `SELECT id, phone, restaurant_id, handoff_prompted_at, (${SUPPORT_CONVERSATION_BLACKLISTED_SQL}) AS blacklisted, blocked_handoff FROM support_conversations c WHERE id = $1 LIMIT 1`,
        [conversationId]
    );

    const conversation = result.rows[0];
    if (!conversation) throw new Error("Support conversation not found.");
    return conversation;
}

async function getRestaurantMatches(
    phone: string | null,
    identifier?: string
) {
    const lookup = String(identifier || "").trim();

    if (lookup) {
        const lookupDigits = lookup.replace(/\D/g, "");
        const lookupPhones =
            lookupDigits.length >= 8 ? phoneCandidates(lookup) : [];
        const normalizedLookup = normalizeSupportText(lookup);
        const lookupTerms = [
            ...new Set(
                normalizedLookup
                    .split(" ")
                    .filter((term) => term.length >= 2)
            ),
        ].slice(0, 6);

        const result = await query<{
            id: string;
            name: string | null;
            url_slug: string | null;
        }>(
            `
                WITH candidate_restaurants AS (
                    SELECT
                        r.id,
                        r.name,
                        r.url_slug,
                        r.created_at,
                        u.email AS owner_email,
                        regexp_replace(COALESCE(r.phone, ''), '[^0-9]', '', 'g') AS restaurant_phone,
                        regexp_replace(COALESCE(r.store_whatsapp, ''), '[^0-9]', '', 'g') AS store_whatsapp,
                        regexp_replace(COALESCE(u.raw_user_meta_data->>'phone', ''), '[^0-9]', '', 'g') AS owner_phone,
                        trim(regexp_replace(
                            translate(
                                lower(COALESCE(r.name, '')),
                                'áàâãäåéèêëíìîïóòôõöúùûüçñ',
                                'aaaaaaeeeeiiiiooooouuuucn'
                            ),
                            '[^a-z0-9]+',
                            ' ',
                            'g'
                        )) AS normalized_name,
                        trim(regexp_replace(
                            translate(
                                lower(COALESCE(r.url_slug, '')),
                                'áàâãäåéèêëíìîïóòôõöúùûüçñ',
                                'aaaaaaeeeeiiiiooooouuuucn'
                            ),
                            '[^a-z0-9]+',
                            ' ',
                            'g'
                        )) AS normalized_slug
                    FROM restaurants r
                    LEFT JOIN auth.users u ON u.id = r.user_id
                )
                SELECT id, name, url_slug
                FROM candidate_restaurants
                WHERE LOWER(COALESCE(owner_email, '')) = LOWER($1)
                   OR restaurant_phone = ANY($2::text[])
                   OR store_whatsapp = ANY($2::text[])
                   OR owner_phone = ANY($2::text[])
                   OR (
                        $3 <> ''
                        AND (
                            normalized_name = $3
                            OR normalized_slug = $3
                            OR normalized_name LIKE '%' || $3 || '%'
                            OR normalized_slug LIKE '%' || $3 || '%'
                        )
                   )
                   OR EXISTS (
                        SELECT 1
                        FROM unnest($4::text[]) AS term
                        WHERE normalized_name LIKE '%' || term || '%'
                           OR normalized_slug LIKE '%' || term || '%'
                   )
                ORDER BY
                    CASE
                        WHEN LOWER(COALESCE(owner_email, '')) = LOWER($1) THEN 0
                        WHEN restaurant_phone = ANY($2::text[])
                          OR store_whatsapp = ANY($2::text[])
                          OR owner_phone = ANY($2::text[]) THEN 1
                        WHEN normalized_slug = $3 THEN 2
                        WHEN normalized_name = $3 THEN 3
                        WHEN normalized_name LIKE '%' || $3 || '%'
                          OR normalized_slug LIKE '%' || $3 || '%' THEN 4
                        ELSE 5
                    END,
                    (
                        SELECT COUNT(*)
                        FROM unnest($4::text[]) AS term
                        WHERE normalized_name LIKE '%' || term || '%'
                           OR normalized_slug LIKE '%' || term || '%'
                    ) DESC,
                    name ASC NULLS LAST,
                    created_at ASC
                LIMIT 20
            `,
            [lookup, lookupPhones, normalizedLookup, lookupTerms]
        );

        return result.rows;
    }

    const candidates = phoneCandidates(phone);
    if (!candidates.length) return [];

    const result = await query<{
        id: string;
        name: string | null;
        url_slug: string | null;
    }>(
        `
            SELECT r.id, r.name, r.url_slug
            FROM restaurants r
            LEFT JOIN auth.users u ON u.id = r.user_id
            WHERE regexp_replace(COALESCE(r.phone, ''), '[^0-9]', '', 'g') = ANY($1::text[])
               OR regexp_replace(COALESCE(r.store_whatsapp, ''), '[^0-9]', '', 'g') = ANY($1::text[])
               OR regexp_replace(COALESCE(u.raw_user_meta_data->>'phone', ''), '[^0-9]', '', 'g') = ANY($1::text[])
            ORDER BY r.name ASC NULLS LAST, r.created_at ASC
            LIMIT 20
        `,
        [candidates]
    );

    return result.rows;
}

async function getPublicRestaurantContacts(identifier: string) {
    const lookup = identifier.trim();
    if (!lookup) return [];

    const result = await query<{
        name: string | null;
        url_slug: string | null;
        store_whatsapp: string | null;
    }>(
        `
            SELECT r.name, r.url_slug, NULLIF(BTRIM(r.store_whatsapp), '') AS store_whatsapp
            FROM restaurants r
            WHERE LOWER(COALESCE(r.url_slug, '')) = LOWER($1)
               OR LOWER(COALESCE(r.name, '')) = LOWER($1)
               OR r.name ILIKE $2
            ORDER BY
                CASE
                    WHEN LOWER(COALESCE(r.url_slug, '')) = LOWER($1) THEN 0
                    WHEN LOWER(COALESCE(r.name, '')) = LOWER($1) THEN 1
                    ELSE 2
                END,
                r.name ASC NULLS LAST,
                r.created_at ASC
            LIMIT 5
        `,
        [lookup, "%" + lookup + "%"]
    );

    return result.rows.map((restaurant) => {
        let digits = String(restaurant.store_whatsapp || "").replace(/\D/g, "");
        if (
            !digits.startsWith("55") &&
            (digits.length === 10 || digits.length === 11)
        ) {
            digits = "55" + digits;
        }
        const validWhatsapp =
            digits.startsWith("55") &&
            (digits.length === 12 || digits.length === 13);

        return {
            name: restaurant.name,
            url_slug: restaurant.url_slug,
            store_whatsapp: restaurant.store_whatsapp,
            whatsapp_url: validWhatsapp ? "https://wa.me/" + digits : null,
        };
    });
}

function isSensitiveColumn(column: string): boolean {
    return SENSITIVE_COLUMN_PATTERNS.some((pattern) => pattern.test(column));
}

async function listDataSources(): Promise<string[]> {
    const result = await query<{ table_name: string }>(
        "SELECT DISTINCT c.table_name FROM information_schema.columns c JOIN information_schema.tables t ON t.table_schema = c.table_schema AND t.table_name = c.table_name WHERE c.table_schema = 'public' AND (c.column_name = 'restaurant_id' OR c.table_name = ANY($1::text[])) AND t.table_type = 'BASE TABLE' ORDER BY c.table_name",
        [[...INDIRECT_RESTAURANT_SCOPES.keys()]]
    );

    const sources = result.rows
        .map((row) => row.table_name)
        .filter(
            (table) =>
                !table.startsWith("support_") && !BLOCKED_TABLES.has(table)
        );

    return [
        "restaurants",
        ...sources.filter((table) => table !== "restaurants"),
    ];
}

async function getSafeColumns(table: string): Promise<DataColumn[]> {
    const sources = await listDataSources();
    if (!sources.includes(table)) {
        throw new Error("Data source is not available to the support agent.");
    }

    const result = await query<DataColumn>(
        "SELECT column_name, data_type FROM information_schema.columns WHERE table_schema = 'public' AND table_name = $1 ORDER BY ordinal_position",
        [table]
    );

    return result.rows.filter((row) => !isSensitiveColumn(row.column_name));
}

function quoteIdentifier(value: string): string {
    return '"' + value.replace(/"/g, '""') + '"';
}

const REGISTERED_PHONE_SQL = `EXISTS (
    SELECT 1 FROM public.restaurants AS scope_restaurant
    LEFT JOIN auth.users AS scope_owner ON scope_owner.id = scope_restaurant.user_id
    WHERE scope_restaurant.id = $1 AND (
        regexp_replace(COALESCE(scope_restaurant.phone, ''), '[^0-9]', '', 'g') = ANY($2::text[])
        OR regexp_replace(COALESCE(scope_restaurant.store_whatsapp, ''), '[^0-9]', '', 'g') = ANY($2::text[])
        OR regexp_replace(COALESCE(scope_owner.raw_user_meta_data->>'phone', ''), '[^0-9]', '', 'g') = ANY($2::text[])
    )
)`;

type QueryFilter = {
    column?: unknown;
    operator?: unknown;
    value?: unknown;
};

type MenuEntry = { id: string; position: number; availability_schedule: CategorySchedule };

// Fetch one scoped snapshot, including rows outside the agent's filter/limit.
// Never read a visitor's receipts or assume which ordering they were shown.
async function supportMenuOrder(conversation: SupportConversation, table: string, rows: Record<string, unknown>[]) {
    const { rows: [snapshot] } = await query<{
        enabled: boolean;
        plus_active: boolean;
        pinned: string[] | null;
        categories: (MenuEntry & { name: string; items: MenuEntry[] })[] | null;
    }>(`
        SELECT s.enabled IS TRUE AS enabled, s.pinned,
            EXISTS (SELECT 1 FROM public.restaurant_addons a WHERE a.restaurant_id = $1
                AND a.product_key = 'ia_plus' AND public.imenu_plus_has_access(a, NOW())) AS plus_active,
            (SELECT json_agg(section ORDER BY section.position) FROM (
                SELECT c.id, c.name, c.position, c.availability_schedule,
                    json_agg(json_build_object('id', i.id, 'position', i.position,
                        'availability_schedule', i.availability_schedule) ORDER BY i.position) AS items
                FROM public.categories c JOIN public.items i ON i.category_id = c.id AND i.restaurant_id = $1
                WHERE c.restaurant_id = $1 AND c.is_paused IS NOT TRUE
                    AND i.is_available IS TRUE AND i.available_for_delivery IS NOT FALSE
                GROUP BY c.id
            ) section) AS categories
        FROM public.restaurants r LEFT JOIN imenu_private.menu_order_settings s ON s.restaurant_id = r.id
        WHERE r.id = $1 AND ${REGISTERED_PHONE_SQL}
    `, [conversation.restaurant_id, phoneCandidates(conversation.phone)]);

    if (!snapshot) return {
        rows, menu_order: { verified: false, guidance: "Não foi possível verificar a ordenação pública com este WhatsApp. position é apenas a ordem salva." },
    };
    const active = snapshot.enabled && snapshot.plus_active;
    const pinned = new Set(snapshot.pinned);
    const now = new Date();
    const available = (entry: MenuEntry) => isCategoryAvailable(entry.availability_schedule, now);
    const categories = (snapshot.categories ?? []).filter(available)
        .map(c => ({ ...c, items: c.items.filter(available) })).filter(c => c.items.length);
    const positions = new Map<string, { delivery_position_now: number | null; delivery_position_status: string }>();
    const movable = categories.filter(c => !pinned.has(c.id));
    const drinkIds = new Set(movable.filter(isDrinkSection).map(c => c.id));
    function indexVisible(entries: MenuEntry[]) {
        entries.forEach(({ id, position }, i) => {
            const fixed = active && table === "categories" && pinned.has(id);
            const tied = entries[i - 1]?.position === position || entries[i + 1]?.position === position;
            const slots = table === "items" ? entries.length :
                drinkIds.has(id) ? drinkIds.size : movable.length - drinkIds.size;
            const variable = active && !fixed && slots > 1;
            positions.set(id, {
                delivery_position_now: variable || tied ? null : i + 1,
                delivery_position_status: variable ? "may_vary_by_visitor" : tied ? "tied" : fixed ? "pinned" :
                    active ? "only_matching_slot" : "manual",
            });
        });
    }
    if (table === "categories") indexVisible(categories);
    else categories.forEach(category => indexVisible(category.items));
    return {
        menu_order: {
            verified: true, automatic_enabled: snapshot.enabled, plus_active: snapshot.plus_active, automatic_active: active,
            guidance: "position é a ordem salva. delivery_position_now conta apenas as abas visíveis ou os itens visíveis dentro da categoria no delivery/retirada agora, sem busca. A busca ordena por relevância. Mesa e vitrine não usam a otimização." +
                (active ? " Só atribua possível variação por visitante ou horário à IA em may_vary_by_visitor. Bebidas e demais abas mantêm seus próprios espaços. Fixar categorias preserva a aba entre as visíveis, mas permite ordenar os produtos. Não afirme qual ordem um visitante viu." : ""),
        },
        rows: rows.map(row => ({
            ...row,
            ...(table === "categories" ? { category_pinned: active && pinned.has(String(row.id)) } : {}),
            ...(positions.get(String(row.id)) ?? { delivery_position_now: null, delivery_position_status: "hidden" }),
        })),
    };
}

async function queryRestaurantData(
    conversation: SupportConversation,
    args: Record<string, unknown>
) {
    if (!conversation.restaurant_id) {
        return {
            error:
                "No restaurant is selected for this conversation. Use list_my_restaurants and select_restaurant first.",
        };
    }

    const table = String(args.table || "");
    const safeColumns = await getSafeColumns(table);
    const allowedColumns = new Set(
        safeColumns.map((row) => row.column_name)
    );

    const requestedColumns = Array.isArray(args.columns)
        ? args.columns
              .map(String)
              .filter((column) => allowedColumns.has(column))
        : [];

    const selectedColumns =
        requestedColumns.length > 0
            ? requestedColumns
            : safeColumns.slice(0, 30).map((row) => row.column_name);

    if (!selectedColumns.length) {
        throw new Error("No safe columns are available for this data source.");
    }

    const params: unknown[] = [conversation.restaurant_id];
    const indirectScope = INDIRECT_RESTAURANT_SCOPES.get(table);
    const where: string[] = [
        indirectScope ?? (table === "restaurants"
            ? quoteIdentifier("id") + " = $1"
            : quoteIdentifier("restaurant_id") + " = $1"),
    ];

    if (indirectScope) {
        // Selection by an alternate name/slug is not proof of account ownership.
        // Check the actual conversation phone and scope the data in the same SQL query.
        const candidates = phoneCandidates(conversation.phone);
        if (!candidates.length) {
            return { error: "The conversation WhatsApp must match a registered restaurant phone to read these related records." };
        }
        params.push(candidates);
        where.push(REGISTERED_PHONE_SQL);
    }

    const filters = Array.isArray(args.filters)
        ? (args.filters as QueryFilter[])
        : [];

    for (const filter of filters.slice(0, 8)) {
        const column = String(filter.column || "");
        const operator = String(filter.operator || "");
        if (!allowedColumns.has(column)) continue;

        const identifier = quoteIdentifier(column);
        if (operator === "is_null") {
            where.push(identifier + " IS NULL");
            continue;
        }
        if (operator === "not_null") {
            where.push(identifier + " IS NOT NULL");
            continue;
        }

        const sqlOperator: Record<string, string> = {
            eq: "=",
            neq: "<>",
            gt: ">",
            gte: ">=",
            lt: "<",
            lte: "<=",
            ilike: "ILIKE",
        };
        const mapped = sqlOperator[operator];
        if (!mapped || filter.value === undefined) continue;

        params.push(
            operator === "ilike"
                ? "%" + String(filter.value ?? "") + "%"
                : filter.value
        );
        where.push(
            identifier + " " + mapped + " $" + String(params.length)
        );
    }

    const orderBy = String(args.order_by || "");
    const orderClause = allowedColumns.has(orderBy)
        ? " ORDER BY " +
          quoteIdentifier(orderBy) +
          " " +
          (String(args.order_direction || "desc") === "asc"
              ? "ASC"
              : "DESC") +
          " NULLS LAST"
        : "";

    const numericLimit = Number(args.limit);
    const limit = Math.min(
        50,
        Math.max(1, Number.isFinite(numericLimit) ? numericLimit : 20)
    );
    params.push(limit);

    const checkMenuOrder = (table === "categories" || table === "items") &&
        (selectedColumns.includes("position") || orderBy === "position");
    if (checkMenuOrder && !selectedColumns.includes("id")) selectedColumns.push("id");

    const sql =
        "SELECT " +
        selectedColumns.map(quoteIdentifier).join(", ") +
        " FROM public." +
        quoteIdentifier(table) +
        " WHERE " +
        where.join(" AND ") +
        orderClause +
        " LIMIT $" +
        String(params.length);

    const result = await query(sql, params);

    return {
        table,
        restaurant_id: conversation.restaurant_id,
        ...(checkMenuOrder && result.rows.length
            ? await supportMenuOrder(conversation, table, result.rows)
            : { rows: result.rows }),
    };
}


type PixPayoutCycle = {
    expected_at: string;
    gross_cents: number | string;
    order_count: number | string;
    failed_gross_cents: number | string;
    failed_net_cents: number | string;
};

async function getPixPayoutExpectation(conversation: SupportConversation) {
    if (!conversation.restaurant_id) {
        return {
            error: "No restaurant is selected. Use list_my_restaurants and select_restaurant first.",
        };
    }

    const restaurantId = conversation.restaurant_id;
    const [state, forecast] = await Promise.all([
        query<{
            as_of: string;
            pix_key_configured: boolean;
            latest_payout: {
                status: string;
                amount_cents: number;
                created_at: string;
                paid_at: string | null;
            } | null;
        }>(
            `
            SELECT
                NOW() AS as_of,
                NULLIF(BTRIM(r.payment_info), '') IS NOT NULL AS pix_key_configured,
                (
                    SELECT json_build_object(
                        'status', p.status, 'amount_cents', p.amount_cents,
                        'created_at', p.created_at, 'paid_at', p.paid_at
                    )
                    FROM public.payouts p
                    WHERE p.restaurant_id = r.id
                    ORDER BY p.created_at DESC
                    LIMIT 1
                ) AS latest_payout
            FROM public.restaurants r
            WHERE r.id = $1
            `,
            [restaurantId]
        ),
        query<PixPayoutCycle>(
            `
            WITH last_payout AS (
                SELECT MAX(created_at) AS last_created_at
                FROM public.payouts
                WHERE restaurant_id = $1
            ),
            unpaid_orders AS (
                SELECT
                    o.total_cents,
                    1 AS order_count,
                    NULL::bigint AS failed_net_cents,
                    GREATEST(o.created_at, COALESCE(o.payment_paid_at, o.created_at))
                        + INTERVAL '90 minutes' AS eligible_at
                FROM public.orders o
                CROSS JOIN last_payout lp
                WHERE o.restaurant_id = $1
                  AND o.payment_method = 'pix'
                  AND o.payment_ref IS NOT NULL
                  AND o.status IN ('paid', 'preparing', 'delivering', 'done')
                  AND GREATEST(o.created_at, COALESCE(o.payment_paid_at, o.created_at))
                      > COALESCE(lp.last_created_at, '-infinity'::timestamptz)
                UNION ALL
                SELECT COALESCE(p.gross_cents, p.amount_cents), COALESCE(p.order_count, 0),
                       p.amount_cents, NOW()
                FROM public.payouts p
                WHERE p.restaurant_id = $1 AND p.status = 'failed'
            ),
            local_cycles AS (
                SELECT
                    total_cents, order_count, failed_net_cents,
                    GREATEST(eligible_at, NOW()) AS eligible_from,
                    date_trunc(
                        'day',
                        GREATEST(eligible_at, NOW()) AT TIME ZONE 'America/Sao_Paulo'
                    ) + INTERVAL '12 hours' AS local_noon
                FROM unpaid_orders
            ),
            cycles AS (
                SELECT total_cents, order_count, failed_net_cents,
                    CASE
                        WHEN (local_noon AT TIME ZONE 'America/Sao_Paulo') >= eligible_from
                            THEN local_noon AT TIME ZONE 'America/Sao_Paulo'
                        ELSE (local_noon + INTERVAL '1 day') AT TIME ZONE 'America/Sao_Paulo'
                    END AS expected_at
                FROM local_cycles
            )
            SELECT expected_at, SUM(total_cents)::bigint AS gross_cents,
                   SUM(order_count)::integer AS order_count,
                   COALESCE(SUM(total_cents) FILTER (WHERE failed_net_cents IS NOT NULL), 0)::bigint AS failed_gross_cents,
                   COALESCE(SUM(failed_net_cents), 0)::bigint AS failed_net_cents
            FROM cycles
            GROUP BY expected_at
            ORDER BY expected_at
            LIMIT 50
            `,
            [restaurantId]
        ),
    ]);

    const metadata = state.rows[0];
    if (!metadata) return { error: "Restaurante selecionado não encontrado." };

    const cycles = forecast.rows.map((row) => {
        const grossCents = Number(row.gross_cents) || 0;
        return {
            expected_at: row.expected_at,
            order_count: Number(row.order_count) || 0,
            estimated_gross_cents: grossCents,
            estimated_net_cents: calculateOnePercentPayout(grossCents - (Number(row.failed_gross_cents) || 0), 0).netCents
                + (Number(row.failed_net_cents) || 0),
        };
    });

    return {
        restaurant_id: restaurantId,
        as_of: metadata.as_of,
        pix_key_configured: metadata.pix_key_configured,
        blocked_reason: metadata.pix_key_configured ? null : "Chave Pix de repasse não cadastrada.",
        latest_payout: metadata.latest_payout,
        next_expected_cycle: metadata.pix_key_configured ? (cycles[0] || null) : null,
        pending_cycles: cycles,
        forecast_only: true,
        explanation:
            "As próximas janelas de 12h são estimativas para pedidos Pix Online com status confirmado no iMenu, após margem de 90 minutos. Não são repasses agendados ou concluídos. O processamento depende de validação no provedor e disponibilidade da automação; repasses já registrados como falhos/cancelados exigem tratamento separado. Ausência de registro em payouts não significa ausência de valor a receber.",
    };
}

export function createSupportMcpToken(conversationId: string, draftId?: string): string {
    return createHmac("sha256", getWahaWebhookHmacKey())
        .update("support-mcp:" + conversationId + (draftId ? ":draft:" + draftId : ""))
        .digest("hex");
}

export function verifySupportMcpToken(
    conversationId: string,
    token: string,
    draftId?: string
): boolean {
    const expected = Buffer.from(
        createSupportMcpToken(conversationId, draftId),
        "utf8"
    );
    const received = Buffer.from(token, "utf8");

    return (
        received.length === expected.length &&
        timingSafeEqual(received, expected)
    );
}

export async function executeSupportMcpTool(
    conversationId: string,
    name: string,
    rawArgs: unknown,
    draftId?: string
): Promise<unknown> {
    const args = whatsappToolArguments(rawArgs, false, true) ?? {};
    const conversation = await getConversation(conversationId);
    if (conversation.blacklisted) return { error: "Contato bloqueado para atendimento automático." };
    if (draftId) {
        const { rows: [context] } = await query<Pick<SupportConversation, "restaurant_id" | "handoff_prompted_at">>(
            "SELECT restaurant_id,handoff_prompted_at FROM support_ai_generation_contexts WHERE id=$1 AND conversation_id=$2 AND expires_at>NOW()",
            [draftId,conversationId]);
        if (!context) throw new Error("Support AI draft expired.");
        Object.assign(conversation, context);
    }
    const selectRestaurant = async (restaurantId: string) => {
        if (draftId) {
            await query("UPDATE support_ai_generation_contexts SET restaurant_id=$3 WHERE id=$1 AND conversation_id=$2 AND expires_at>NOW()",
                [draftId,conversationId,restaurantId]);
        } else {
            await query("UPDATE support_conversations SET restaurant_id = $2, updated_at = NOW() WHERE id = $1", [conversationId,restaurantId]);
        }
    };

    if (name === "search_knowledge") {
        const search = String(args.query || "").trim();
        return {
            results: await searchSupportKnowledge(search),
        };
    }

    if (name === "list_my_restaurants") {
        const identifier = String(args.identifier || "").trim();
        const restaurants = await getRestaurantMatches(
            conversation.phone,
            identifier
        );
        let selectedRestaurantId = conversation.restaurant_id;

        if (
            restaurants.length === 1 &&
            !identifier &&
            !selectedRestaurantId
        ) {
            selectedRestaurantId = restaurants[0].id;
            if (selectedRestaurantId !== conversation.restaurant_id) {
                await selectRestaurant(selectedRestaurantId);
            }
        }

        return {
            restaurants,
            selected_restaurant_id: selectedRestaurantId,
        };
    }

    if (name === "find_restaurant_public_contact") {
        const identifier = String(args.identifier || "").trim();
        if (!identifier) return { restaurants: [] };

        return {
            restaurants: await getPublicRestaurantContacts(identifier),
        };
    }

    if (name === "select_restaurant") {
        const restaurantId = String(args.restaurant_id || "");
        const identifier = String(args.identifier || "").trim();
        const available = await getRestaurantMatches(
            conversation.phone,
            identifier
        );
        if (!available.some((restaurant) => restaurant.id === restaurantId)) {
            return {
                error:
                    "This restaurant does not match the WhatsApp number or supplied identifier.",
            };
        }

        await selectRestaurant(restaurantId);

        return { selected_restaurant_id: restaurantId };
    }

    if (name === SUPPORT_MENU_LINK_TOOL) {
        if (!conversation.restaurant_id) return { menu_url: null };

        const { rows } = await query<{ url_slug: string | null }>(
            "SELECT url_slug FROM public.restaurants WHERE id = $1",
            [conversation.restaurant_id]
        );
        const slug = rows[0]?.url_slug;
        return {
            menu_url: slug && /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug)
                ? `https://www.imenuapp.com.br/${slug}`
                : null,
        };
    }

    if (name === "list_restaurant_data_sources") {
        if (!conversation.restaurant_id) {
            return {
                error:
                    "No restaurant is selected for this conversation. Use list_my_restaurants first.",
            };
        }
        return { sources: await listDataSources() };
    }

    if (name === "describe_restaurant_data_source") {
        if (!conversation.restaurant_id) {
            return { error: "No restaurant is selected." };
        }

        const table = String(args.table || "");
        return {
            table,
            columns: await getSafeColumns(table),
        };
    }

    if (name === "query_restaurant_data") {
        return queryRestaurantData(conversation, args);
    }

    if (name === "get_pix_payout_expectation") {
        return getPixPayoutExpectation(conversation);
    }

    if (name === "request_human_handoff") {
        if (conversation.blocked_handoff) {
            return {
                state: "blocked",
                handed_off: false,
                blocked: true,
                reason:
                    "Este contato não pode ser encaminhado para atendimento humano.",
            };
        }

        if (!conversation.handoff_prompted_at) {
            if (draftId) {
                await query("UPDATE support_ai_generation_contexts SET handoff_prompted_at=COALESCE(handoff_prompted_at,NOW()) WHERE id=$1 AND conversation_id=$2 AND expires_at>NOW()", [draftId,conversationId]);
            } else {
                await query(
                    "UPDATE support_conversations SET handoff_prompted_at = COALESCE(handoff_prompted_at, NOW()), updated_at = NOW() WHERE id = $1",
                    [conversationId]
                );
            }

            return {
                state: "prompted",
                handed_off: false,
                message: supportHandoffPrompt(),
            };
        }

        const latestInboundResult = await query<{ created_at: string }>(
            "SELECT created_at FROM support_messages WHERE conversation_id = $1 AND direction = 'inbound' ORDER BY created_at DESC LIMIT 1",
            [conversationId]
        );
        const latestInboundAt = latestInboundResult.rows[0]?.created_at
            ? new Date(latestInboundResult.rows[0].created_at).getTime()
            : 0;
        const promptedAt = new Date(
            conversation.handoff_prompted_at
        ).getTime();

        if (
            !hasNewHandoffConfirmation(latestInboundAt, promptedAt)
        ) {
            return {
                state: "awaiting_confirmation",
                handed_off: false,
                reason:
                    "Aguarde uma nova mensagem do cliente antes de efetivar o encaminhamento.",
            };
        }

        if (draftId) {
            await query("UPDATE support_ai_generation_contexts SET mode='human' WHERE id=$1 AND conversation_id=$2 AND expires_at>NOW()", [draftId,conversationId]);
        } else {
            await query(
                "UPDATE support_conversations SET mode = 'human', human_started_at = NOW(), last_human_reply_at = NULL, updated_at = NOW() WHERE id = $1",
                [conversationId]
            );
        }

        const integrationDetails = args.integration_details;
        return {
            state: "handed_off",
            handed_off: true,
            ...(integrationDetails === "missing" || integrationDetails === "provided"
                ? { integration_details: integrationDetails }
                : {}),
            reason: String(args.reason || "").trim() || null,
            message:
                "A equipe de suporte já tem acesso à esta conversa e entrará em contato em breve neste chat. Para agilizarmos o atendimento, qual sua dúvida?",
        };
    }

    throw new Error("Unknown support MCP tool: " + name);
}
