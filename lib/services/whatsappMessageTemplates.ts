import { CARD_AT_DELIVERY_LABELS, normalizeAllowedPaymentMethods } from "@/lib/payments/deliveryMethods";
import { query } from "@/lib/database/sql";
import { readWhatsAppReplies } from "@/lib/services/whatsappReplySettings";
import { parseNeighborhoodDeliveryRules, type DeliveryFeeMode } from "@/lib/delivery/neighborhood";
import { isManualOpeningActive, isStoreManuallyClosed, isStoreOnVacation, parseVacationPeriod } from "@/lib/menu/storeHoursOverride";
import { getOrderScheduleOptions } from "@/lib/menu/orderAvailability";

export const WHATSAPP_TEMPLATE_KEYS = [
    "welcome",
    "menu_link",
    "delivery",
    "payment",
    "order_status_found",
    "order_status_not_found",
    "handoff",
    "unsupported_media",
    "fallback",
    "order_tracking",
    "status_notification",
] as const;

export const CUSTOMIZABLE_WHATSAPP_TEMPLATE_KEYS = [
    "welcome",
    "menu_link",
    "delivery",
    "payment",
    "order_status_found",
    "handoff",
    "order_tracking",
    "status_notification",
] as const;

export type WhatsAppTemplateKey = (typeof WHATSAPP_TEMPLATE_KEYS)[number];
export type WhatsAppMessageTemplates = Record<WhatsAppTemplateKey, string>;
export type WhatsAppTemplateVariables = Record<string, string>;

export const DEFAULT_WHATSAPP_MESSAGE_TEMPLATES: WhatsAppMessageTemplates = {
    welcome: [
        "Olá! 👋 Sou o atendimento automático do *{{NOME_DO_RESTAURANTE}}*.",
        "",
        "Peça online, clique aqui: {{LINK_DO_CARDAPIO}}",
    ].join("\n"),
    menu_link: [
        "🍽️ *Cardápio — {{NOME_DO_RESTAURANTE}}*",
        "Veja o cardápio e faça seu pedido aqui:",
        "{{LINK_DO_CARDAPIO}}",
    ].join("\n"),
    delivery: [
        "🛵 *Entrega e retirada — {{NOME_DO_RESTAURANTE}}*",
        "{{INFORMACOES_DE_ENTREGA}}",
        "",
        "Confira a opção exata no pedido: {{LINK_DO_CARDAPIO}}",
    ].join("\n"),
    payment: [
        "💳 *Pagamentos — {{NOME_DO_RESTAURANTE}}*",
        "{{FORMAS_DE_PAGAMENTO}}",
        "",
        "Faça o pedido aqui: {{LINK_DO_CARDAPIO}}",
    ].join("\n"),
    order_status_found: [
        "🔎 *Status do pedido — {{NOME_DO_RESTAURANTE}}*",
        "Pedido *#{{NUMERO_DO_PEDIDO}}*: {{STATUS_DO_PEDIDO}}.",
    ].join("\n"),
    order_status_not_found: [
        "🔎 *Status do pedido — {{NOME_DO_RESTAURANTE}}*",
        "Não encontrei um pedido recente vinculado a este número de WhatsApp.",
        "Caso tenha usado outro número ou precise de ajuda, escolha *Falar com atendente*.",
    ].join("\n"),
    handoff: "Certo! A conversa ficará com a equipe do restaurante. 😊",
    unsupported_media: "Não consigo analisar arquivos automaticamente. Escolha *Falar com atendente* para enviar isso à equipe.",
    fallback: "Não entendi essa mensagem. Digite *menu* para ver as opções ou *atendente* para falar com a equipe.",
    order_tracking: "Ótimo! Você pode acompanhar seu pedido por: {{LINK_DE_ACOMPANHAMENTO}}",
    status_notification: [
        "Olá, {{NOME_DO_CLIENTE}}! 👋",
        "",
        "Seu pedido *#{{NUMERO_DO_PEDIDO}}* no *{{NOME_DO_RESTAURANTE}}* {{STATUS_DO_PEDIDO}}",
    ].join("\n"),
};

type RestaurantTemplateData = {
    id: string;
    name: string | null;
    url_slug: string | null;
    min_order_cents: number | null;
    delivery_fee_mode: DeliveryFeeMode | null;
    delivery_fee_json: unknown;
    delivery_neighborhood_fee_json: unknown;
    allowed_payment_methods: string[] | null;
    pickup_enabled: boolean | null;
    availability_json: unknown;
    is_closed: string | null;
    manual_open_until: string | null;
    vacation_period?: unknown;
    preorder_only: boolean | null;
    allow_future_order_scheduling?: boolean | null;
    preorder_availability_json?: unknown;
    preorder_min_days?: number | null;
};

export type RestaurantOpeningData = Pick<RestaurantTemplateData,
    "availability_json" | "is_closed" | "manual_open_until" | "vacation_period" | "preorder_only" |
    "allow_future_order_scheduling" | "preorder_availability_json" | "preorder_min_days">;

type DeliveryRule = {
    radius_km: number;
    time_minutes: number;
    fee_cents: number | null;
};

const DAY_LABELS = ["dom", "seg", "ter", "qua", "qui", "sex", "sáb"];

const PAYMENT_LABELS: Record<string, string> = {
    pix: "Pix online",
    "pix-entrega": "Pix na entrega",
    dinheiro: "Dinheiro",
    ...CARD_AT_DELIVERY_LABELS,
};

function formatCurrency(cents: number | null | undefined): string {
    return ((Number(cents) || 0) / 100).toLocaleString("pt-BR", {
        style: "currency",
        currency: "BRL",
    });
}

function getOrderingUrl(slug: string | null): string {
    const base =
        process.env.IMENU_PUBLIC_URL?.trim().replace(/\/+$/, "") ||
        (process.env.VERCEL_PROJECT_PRODUCTION_URL
            ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`
            : "");

    if (!base) throw new Error("IMENU_PUBLIC_URL is not configured");
    return `${base}/${encodeURIComponent(slug || "")}`;
}

function parseDeliveryRules(value: unknown): DeliveryRule[] {
    if (!Array.isArray(value)) return [];

    return value
        .map((item) => {
            const rule = item as Record<string, unknown>;
            return {
                radius_km: Number(rule.radius_km),
                time_minutes: Number(rule.time_minutes),
                fee_cents:
                    rule.fee_cents === null || rule.fee_cents === undefined
                        ? null
                        : Number(rule.fee_cents),
            };
        })
        .filter(
            (rule) =>
                Number.isFinite(rule.radius_km) &&
                Number.isFinite(rule.time_minutes)
        )
        .sort((first, second) => first.radius_km - second.radius_km);
}

export function buildDeliveryDetails(restaurant: RestaurantTemplateData, limit = 8): string {
    const lines: string[] = [];
    const neighborhoodMode = restaurant.delivery_fee_mode === "neighborhood";
    const neighborhoods = neighborhoodMode
        ? parseNeighborhoodDeliveryRules(restaurant.delivery_neighborhood_fee_json)
        : [];
    const rules = neighborhoodMode ? [] : parseDeliveryRules(restaurant.delivery_fee_json);

    if (neighborhoodMode) {
        for (const rule of neighborhoods.slice(0, limit)) {
            const location = [rule.neighborhood, rule.city, rule.state].filter(Boolean).join(", ");
            lines.push(
                `• ${location}: ${formatCurrency(rule.fee_cents)} · cerca de ${rule.time_minutes} min`
            );
        }
        if (neighborhoods.length > limit) {
            lines.push("• Consulte os demais bairros atendidos no cardápio.");
        } else if (!neighborhoods.length) {
            lines.push("• Nenhum bairro de entrega cadastrado.");
        }
    } else if (rules.length) {
        for (const rule of rules.slice(0, limit)) {
            const fee =
                rule.fee_cents === null
                    ? "taxa calculada no pedido"
                    : formatCurrency(rule.fee_cents);
            lines.push(
                `• Até ${rule.radius_km.toLocaleString("pt-BR")} km: ${fee} · cerca de ${rule.time_minutes} min`
            );
        }
    } else {
        lines.push("• A taxa e o prazo são calculados pelo endereço no pedido.");
    }

    if (Number(restaurant.min_order_cents) > 0) {
        lines.push(`• Pedido mínimo: ${formatCurrency(restaurant.min_order_cents)}`);
    }

    lines.push(
        restaurant.pickup_enabled
            ? "• Retirada no local está disponível."
            : "• Retirada no local não está disponível neste momento."
    );

    return lines.join("\n");
}

function buildPaymentMethods(restaurant: RestaurantTemplateData): string {
    const methods = restaurant.allowed_payment_methods?.length
        ? normalizeAllowedPaymentMethods(restaurant.allowed_payment_methods)
        : [];
    const labels = methods.map((method) => PAYMENT_LABELS[method] || method);

    return labels.length
        ? `Aceitamos: ${labels.join(", ")}.`
        : "As formas disponíveis aparecem na finalização do pedido.";
}

const OPENING_TIME = /^([01]\d|2[0-3]):[0-5]\d$/;
const OPENING_DAYS = ["domingo", "segunda-feira", "terça-feira", "quarta-feira", "quinta-feira", "sexta-feira", "sábado"];
const restaurantClock = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Sao_Paulo", year: "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", minute: "2-digit", hourCycle: "h23",
});

function openingSlots(value: unknown, day: number): { open: string; close: string }[] {
    if (!value || typeof value !== "object" || Array.isArray(value)) return [];
    const slots = (value as Record<string, unknown>)[String(day)];
    if (!Array.isArray(slots)) return [];

    return slots.flatMap(slot => {
        if (!slot || typeof slot !== "object" || Array.isArray(slot)) return [];
        const open = String(slot.open || "");
        const close = String(slot.close || "");
        return OPENING_TIME.test(open) && OPENING_TIME.test(close) ? [{ open, close }] : [];
    });
}

function formatOpeningHours(value: unknown): string {
    const days = DAY_LABELS.flatMap((label, day) => {
        const slots = openingSlots(value, day);
        return slots.length ? [label + ": " + slots.map(({ open, close }) => open + "–" + close).join(" e ")] : [];
    });
    return days.length ? days.join("; ") : "Consulte os horários no cardápio.";
}

export function getWhatsAppNextScheduledOrder(restaurant: RestaurantOpeningData, opening: ReturnType<typeof buildWhatsAppOpeningContext>, now: Date) {
    const preorder = restaurant.preorder_only === true;
    const availability = (preorder ? restaurant.preorder_availability_json : restaurant.availability_json) as Parameters<typeof getOrderScheduleOptions>[0];
    const firstDay = preorder ? Math.max(0, Math.ceil(Number(restaurant.preorder_min_days) || 0)) : 0;
    const lastDay = preorder || restaurant.allow_future_order_scheduling ? 59 : 0;
    for (let offset = firstDay; offset <= lastDay; offset++) {
        const date = new Date(Date.parse(opening.data) + offset * 86_400_000).toISOString().slice(0, 10);
        const next = getOrderScheduleOptions(availability, date, now, offset === 0 && opening.fechamento_manual_agora, null, restaurant.vacation_period)
            .filter(option => Date.parse(option.value) > now.getTime())
            .sort((a, b) => a.value.localeCompare(b.value))[0];
        if (next) return { data: date, hora: next.label };
    }
    return null;
}

export function buildWhatsAppOpeningContext(restaurant: RestaurantOpeningData, now = new Date()) {
    const local = Object.fromEntries(restaurantClock.formatToParts(now).map(({ type, value }) => [type, value]));
    const date = [local.year, local.month, local.day].join("-");
    const day = new Date(date + "T00:00:00Z").getUTCDay();
    const week = OPENING_DAYS.map((_, index) => openingSlots(restaurant.availability_json, index));
    const today = week[day];
    const at = (localDate: string, time: string) => new Date(localDate + "T" + time + ":00-03:00");
    const manualUntil = restaurant.preorder_only === true ? null : restaurant.manual_open_until;
    const vacation = parseVacationPeriod(restaurant.vacation_period);
    const onVacation = isStoreOnVacation(vacation, date);
    const manuallyOpen = !onVacation && isManualOpeningActive(manualUntil, now);
    const manuallyClosed = !manuallyOpen && isStoreManuallyClosed(restaurant.is_closed, now);
    const openNow = !onVacation && (manuallyOpen || (!manuallyClosed && today.some(({ open, close }) =>
        now >= at(date, open) && now <= at(date, close)
    )));

    let nextOpening: { dia: string; data: string; hora: string } | null = null;
    if (!openNow) {
        let lastOffset = 7;
        for (let offset = 0; offset <= lastOffset && !nextOpening; offset++) {
            const nextDate = new Date(date + "T00:00:00Z");
            nextDate.setUTCDate(nextDate.getUTCDate() + offset);
            const nextDay = nextDate.getUTCDay();
            const nextDateLabel = nextDate.toISOString().slice(0, 10);
            if (vacation && isStoreOnVacation(vacation, nextDateLabel)) {
                offset = (Date.parse(vacation.endDate) - Date.parse(date)) / 86_400_000;
                lastOffset = Math.max(lastOffset, offset + 7);
                continue;
            }
            const slots = [...week[nextDay]].sort((a, b) => a.open.localeCompare(b.open));
            for (const slot of slots) {
                let time = slot.open;
                let starts = at(nextDateLabel, time);
                if (isStoreManuallyClosed(restaurant.is_closed, starts)) {
                    // A manual closing from the previous day carries over until 04:00.
                    if (time >= "04:00" || isStoreManuallyClosed(restaurant.is_closed, at(nextDateLabel, "04:00"))) continue;
                    time = "04:00";
                    starts = at(nextDateLabel, time);
                }
                if (starts <= now || starts > at(nextDateLabel, slot.close)) continue;
                nextOpening = { dia: OPENING_DAYS[nextDay], data: nextDateLabel, hora: time };
                break;
            }
        }
    }

    const closedToday = onVacation || (manuallyClosed && isStoreManuallyClosed(restaurant.is_closed, at(date, "23:59")));

    return {
        dia: OPENING_DAYS[day],
        data: date,
        hora_local: local.hour + ":" + local.minute,
        aberto_agora: openNow,
        atende_hoje: !closedToday && (manuallyOpen || today.length > 0),
        horarios_hoje: closedToday ? [] : today,
        fechamento_manual_agora: manuallyClosed,
        ferias_agora: onVacation,
        periodo_ferias: vacation && vacation.endDate >= date ? vacation : null,
        abertura_manual_ate: manuallyOpen && manualUntil ? restaurantClock.format(new Date(manualUntil)) : null,
        somente_encomendas: restaurant.preorder_only === true,
        proxima_abertura: nextOpening,
        agenda_semanal: Object.fromEntries(OPENING_DAYS.map((label, index) =>
            [label, week[index].length ? week[index] : "Fechado"]
        )),
    };
}

export function mergeWhatsAppTemplates(
    value: unknown
): WhatsAppMessageTemplates {
    const saved = value && typeof value === "object" && !Array.isArray(value)
        ? (value as Record<string, unknown>)
        : {};

    return Object.fromEntries(
        WHATSAPP_TEMPLATE_KEYS.map((key) => [
            key,
            typeof saved[key] === "string" && saved[key].trim()
                ? saved[key]
                : DEFAULT_WHATSAPP_MESSAGE_TEMPLATES[key],
        ])
    ) as WhatsAppMessageTemplates;
}

export function validateWhatsAppTemplates(
    value: unknown
): WhatsAppMessageTemplates | null {
    if (!value || typeof value !== "object" || Array.isArray(value)) return null;
    const templates = value as Record<string, unknown>;

    for (const key of WHATSAPP_TEMPLATE_KEYS) {
        if (
            typeof templates[key] !== "string" ||
            !templates[key].trim() ||
            templates[key].length > 4000
        ) {
            return null;
        }
    }

    return Object.fromEntries(
        WHATSAPP_TEMPLATE_KEYS.map((key) => [key, String(templates[key])])
    ) as WhatsAppMessageTemplates;
}

export function getWhatsAppTemplateOverrides(
    value: unknown
): Partial<WhatsAppMessageTemplates> | null {
    if (!value || typeof value !== "object" || Array.isArray(value)) return null;
    const templates = value as Record<string, unknown>;
    const overrides: Partial<WhatsAppMessageTemplates> = {};

    for (const key of CUSTOMIZABLE_WHATSAPP_TEMPLATE_KEYS) {
        const template = templates[key];
        if (
            typeof template !== "string" ||
            !template.trim() ||
            template.length > 4000
        ) {
            return null;
        }

        if (template !== DEFAULT_WHATSAPP_MESSAGE_TEMPLATES[key]) {
            overrides[key] = template;
        }
    }

    return overrides;
}

export async function getWhatsAppBotSettings(restaurantId: string) {
    const result = await query<{ message_templates: unknown; ai_enabled: boolean | null; bot_replies: unknown }>(
        `
            SELECT message_templates, automations->>'ai_enabled'='true' AS ai_enabled,
                   automations->'bot_replies' AS bot_replies
            FROM whatsapp_bot_settings
            WHERE restaurant_id = $1
            LIMIT 1
        `,
        [restaurantId]
    );
    const settings = result.rows[0];
    return {
        templates: mergeWhatsAppTemplates(settings?.message_templates),
        aiEnabled: settings?.ai_enabled === true,
        replies: readWhatsAppReplies(settings?.bot_replies),
    };
}

export async function getWhatsAppTemplates(restaurantId: string): Promise<WhatsAppMessageTemplates> {
    return (await getWhatsAppBotSettings(restaurantId)).templates;
}

export async function getRestaurantTemplateData(
    restaurantId: string
): Promise<RestaurantTemplateData | null> {
    const result = await query<RestaurantTemplateData>(
        `
            SELECT
                id,
                name,
                url_slug,
                min_order_cents,
                delivery_fee_mode,
                delivery_fee_json,
                delivery_neighborhood_fee_json,
                allowed_payment_methods,
                pickup_enabled,
                availability_json,
                to_char(is_closed, 'YYYY-MM-DD"T"HH24:MI:SS.MS') AS is_closed,
                to_char(manual_open_until AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS manual_open_until,
                vacation_period,
                preorder_only, allow_future_order_scheduling, preorder_availability_json, preorder_min_days
            FROM restaurants
            WHERE id = $1
            LIMIT 1
        `,
        [restaurantId]
    );

    return result.rows[0] || null;
}

export function buildRestaurantTemplateVariables(
    restaurant: RestaurantTemplateData,
    extra: Partial<WhatsAppTemplateVariables> = {}
): WhatsAppTemplateVariables {
    return {
        NOME_DO_RESTAURANTE: restaurant.name?.trim() || "Restaurante",
        NOME_DO_CLIENTE: "Cliente",
        HORARIOS_DE_ABERTURA: formatOpeningHours(restaurant.availability_json),
        LINK_DO_CARDAPIO: getOrderingUrl(restaurant.url_slug),
        PEDIDO_MINIMO:
            Number(restaurant.min_order_cents) > 0
                ? formatCurrency(restaurant.min_order_cents)
                : "Sem pedido mínimo",
        INFORMACOES_DE_ENTREGA: buildDeliveryDetails(restaurant),
        FORMAS_DE_PAGAMENTO: buildPaymentMethods(restaurant),
        NUMERO_DO_PEDIDO: "1234",
        STATUS_DO_PEDIDO: "está sendo preparado 👨‍🍳",
        LINK_DE_ACOMPANHAMENTO: `${getOrderingUrl(restaurant.url_slug)}/pedido`,
        ...extra,
    };
}

export function renderWhatsAppTemplate(
    template: string,
    variables: WhatsAppTemplateVariables
): string {
    return template.replace(/\{\{([A-Z0-9_]+)\}\}/g, (match, key: string) =>
        Object.prototype.hasOwnProperty.call(variables, key)
            ? variables[key]
            : match
    );
}
