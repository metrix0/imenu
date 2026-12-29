import { CHECKOUT_PAYMENT_METHODS, LEGACY_CARD_METHOD, normalizeAllowedPaymentMethods } from "@/lib/payments/deliveryMethods";
import { normalizeMenuBrandColor } from "@/lib/menu/brandColor";
import { validateCategorySchedule } from "@/lib/menu/categorySchedule";
import { getOrderScheduleDate } from "@/lib/menu/orderAvailability";
import { parseVacationPeriod } from "@/lib/menu/storeHoursOverride";
import { FIELDS } from "./fields";
import { object, SalesError, type Data } from "./types";
import { isUuid, validateAutomaticPromotion } from "@/lib/promotions/automatic";
import { AUTOMATION_KINDS, DEFAULT_AUTOMATIONS, MAX_AUTOMATION_DAILY_LIMIT } from "@/lib/services/crmRules";
export { isUuid };
export const SINGLETONS = [
  "restaurants",
  "loyalty_programs",
  "tracking_integrations",
  "whatsapp_bot_settings",
  "automatic_upsell",
  "menu_order_settings",
];
export const PARENTS: Record<string, Record<string, string>> = {
  items: { category_id: "categories" },
  item_subcategories: { item_id: "items" },
  subitems: { item_subcategory_id: "item_subcategories" },
  upsell: { item_id: "items" },
  promotions: { item_id: "items" },
  loyalty_programs: { reward_item_id: "items" },
};
export function fields(
  entity: string,
): Record<string, { type: string; nullable: boolean; required: boolean }> {
  if (!Object.hasOwn(FIELDS, entity))
    throw new SalesError("Esta área não pode ser alterada pela IA.");
  return FIELDS[entity as keyof typeof FIELDS];
}

const UUID_SCHEMA = {
  type: "string",
  pattern:
    "^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[1-5][0-9a-fA-F]{3}-[89abAB][0-9a-fA-F]{3}-[0-9a-fA-F]{12}$",
};
const availabilitySlotSchema = {
  type: "object",
  properties: {
    open: { type: "string", pattern: "^([01]\\d|2[0-3]):[0-5]\\d$" },
    close: { type: "string", pattern: "^([01]\\d|2[0-3]):[0-5]\\d$" },
  },
  required: ["open", "close"],
  additionalProperties: false,
};
const automaticPromotionRuleSchema = {
  oneOf: [
    {
      type: "object",
      properties: {
        type: { type: "string", enum: ["weekdays"] },
        days: {
          type: "array",
          minItems: 1,
          maxItems: 7,
          items: { type: "integer", minimum: 0, maximum: 6 },
        },
      },
      required: ["type", "days"],
      additionalProperties: false,
    },
    {
      type: "object",
      properties: {
        type: { type: "string", enum: ["minimum"] },
        cents: { type: "integer", minimum: 1, maximum: 100000000 },
        comparison: { type: "string", enum: ["gte", "gt"] },
      },
      required: ["type", "cents", "comparison"],
      additionalProperties: false,
    },
    {
      type: "object",
      properties: {
        type: { type: "string", enum: ["product"] },
        item_id: UUID_SCHEMA,
        quantity: { type: "integer", minimum: 1, maximum: 99 },
      },
      required: ["type", "item_id", "quantity"],
      additionalProperties: false,
    },
    {
      type: "object",
      properties: {
        type: { type: "string", enum: ["category"] },
        category_id: UUID_SCHEMA,
        quantity: { type: "integer", minimum: 1, maximum: 99 },
      },
      required: ["type", "category_id", "quantity"],
      additionalProperties: false,
    },
  ],
};
const automaticPromotionBenefitSchema = {
  oneOf: [
    {
      type: "object",
      properties: { type: { type: "string", enum: ["delivery"] } },
      required: ["type"],
      additionalProperties: false,
    },
    {
      type: "object",
      properties: {
        type: { type: "string", enum: ["percent"] },
        value: { type: "number", exclusiveMinimum: 0, maximum: 100 },
      },
      required: ["type", "value"],
      additionalProperties: false,
    },
    {
      type: "object",
      properties: {
        type: { type: "string", enum: ["fixed"] },
        cents: { type: "integer", minimum: 1, maximum: 100000000 },
      },
      required: ["type", "cents"],
      additionalProperties: false,
    },
    {
      type: "object",
      properties: {
        type: { type: "string", enum: ["product"] },
        item_id: UUID_SCHEMA,
        quantity: { type: "integer", minimum: 1, maximum: 99 },
      },
      required: ["type", "item_id", "quantity"],
      additionalProperties: false,
    },
  ],
};
const addressFields = ["cep", "state", "city", "neighborhood", "street", "number", "complement"];

const ACTION_SPECIAL_SCHEMAS: Record<string, Data> = {
  availability_schedule: {
    type: "array",
    description: "Agenda completa de exibição deste item, no horário de Brasília. Dias de 0 (domingo) a 6 (sábado); dias vazios aplicam o intervalo a todos os dias. Para dia inteiro use start e end nulos. Use null no campo da agenda para remover o agendamento do item. A disponibilidade da categoria continua valendo.",
    minItems: 1,
    items: {
      type: "object",
      properties: {
        days: { type: "array", maxItems: 7, items: { type: "integer", minimum: 0, maximum: 6 } },
        start: { anyOf: [availabilitySlotSchema.properties.open, { type: "null" }] },
        end: { anyOf: [availabilitySlotSchema.properties.close, { type: "null" }] },
      },
      required: ["days", "start", "end"],
      additionalProperties: false,
    },
  },
  vacation_period: {
    type: "object",
    description: "Férias ou recesso da loja. Leia restaurants antes. Datas inclusivas em Brasília (AAAA-MM-DD). Use null para encerrar. Preserve os horários semanais e o fechamento manual.",
    properties: { startDate: { type: "string" }, endDate: { type: "string" } },
    required: ["startDate", "endDate"],
    additionalProperties: false,
  },
  address: {
    type: "object",
    properties: Object.fromEntries(addressFields.map(field => [field, { type: "string", maxLength: 180 }])),
    required: addressFields.filter(field => field !== "complement"),
    additionalProperties: false,
  },
  preorder_min_days: { type: "integer", minimum: 0, maximum: 59 },
  availability_json: {
    type: "object",
    description:
      "Agenda semanal completa. Atualizar substitui a agenda inteira: leia restaurants antes e preserve todos os horários não alterados. Chaves: 0=domingo, 1=segunda, 2=terça, 3=quarta, 4=quinta, 5=sexta, 6=sábado.",
    properties: Object.fromEntries(
      Array.from({ length: 7 }, (_, day) => [
        String(day),
        { type: "array", items: availabilitySlotSchema },
      ]),
    ),
    required: ["0", "1", "2", "3", "4", "5", "6"],
    additionalProperties: false,
  },
  allowed_payment_methods: {
    type: "array",
    items: {
      type: "string",
      enum: CHECKOUT_PAYMENT_METHODS,
    },
    minItems: 1,
    maxItems: CHECKOUT_PAYMENT_METHODS.length,
  },
  delivery_fee_mode: {
    type: "string",
    enum: ["radius", "neighborhood"],
  },
  delivery_fee_json: {
    type: "array",
    description:
      "Tabela completa de entrega por raio. Atualizar substitui a lista inteira; preserve entradas não alteradas.",
    maxItems: 200,
    items: {
      type: "object",
      properties: {
        radius_km: { type: "number", exclusiveMinimum: 0, maximum: 500 },
        time_minutes: { type: "number", minimum: 0, maximum: 1440 },
        fee_cents: {
          anyOf: [
            { type: "integer", minimum: 0 },
            { type: "null" },
          ],
        },
      },
      required: ["radius_km", "time_minutes"],
      additionalProperties: false,
    },
  },
  delivery_neighborhood_fee_json: {
    type: "array",
    description:
      "Tabela completa de entrega por bairro. Atualizar substitui a lista inteira; preserve entradas não alteradas.",
    maxItems: 200,
    items: {
      type: "object",
      properties: {
        neighborhood: { type: "string", minLength: 1 },
        time_minutes: { type: "number", minimum: 0, maximum: 1440 },
        fee_cents: {
          anyOf: [
            { type: "integer", minimum: 0 },
            { type: "null" },
          ],
        },
      },
      required: ["neighborhood", "time_minutes"],
      additionalProperties: false,
    },
  },
  automatic_promotions: {
    type: "array",
    description:
      "Lista completa de promoções automáticas. Atualizar substitui a lista inteira; preserve promoções não alteradas.",
    maxItems: 30,
    items: {
      type: "object",
      properties: {
        id: UUID_SCHEMA,
        name: { type: "string", minLength: 1, maxLength: 80 },
        active: { type: "boolean" },
        show_on_menu: { type: "boolean" },
        delivery: { type: "boolean" },
        mesa: { type: "boolean" },
        allow_coupon: { type: "boolean" },
        rules: {
          type: "array",
          maxItems: 20,
          items: automaticPromotionRuleSchema,
        },
        benefits: {
          type: "array",
          minItems: 1,
          maxItems: 20,
          items: automaticPromotionBenefitSchema,
        },
      },
      required: [
        "id",
        "name",
        "active",
        "show_on_menu",
        "delivery",
        "mesa",
        "allow_coupon",
        "rules",
        "benefits",
      ],
      additionalProperties: false,
    },
  },
  pizza_settings: {
    type: "object",
    description:
      "Configuração completa de pizza. Atualizar substitui o objeto inteiro.",
    properties: {
      enabled: { type: "boolean" },
      pricing_rule: { type: "string", enum: ["highest", "average"] },
      max_flavors: { type: "integer", minimum: 2, maximum: 8 },
      category_ids: { type: "array", items: UUID_SCHEMA },
    },
    required: ["enabled", "pricing_rule", "max_flavors", "category_ids"],
    additionalProperties: false,
  },
  available_days: {
    type: "array",
    items: { type: "integer", minimum: 0, maximum: 6 },
    maxItems: 7,
  },
  origins: {
    type: "array",
    items: {
      type: "string",
      enum: ["delivery", "retirada", "autoatendimento"],
    },
    maxItems: 3,
  },
  discount_type: {
    type: "string",
    enum: ["percent", "fixed", "delivery"],
  },
  type: { type: "string", enum: ["percent", "fixed"] },
  additional_rewards: {
    type: "array",
    description: "Lista completa de produtos extras da recompensa de fidelidade, resgatados junto com o item principal. Use [] para remover todos os extras. Não inclua o reward_item_id nesta lista.",
    items: {
      type: "object",
      properties: {
        item_id: UUID_SCHEMA,
        subitem_ids: { type: "array", items: UUID_SCHEMA, maxItems: 100 },
      },
      required: ["item_id", "subitem_ids"],
      additionalProperties: false,
    },
  },
  reward_subitem_ids: {
    type: "array",
    description:
      "Lista completa dos complementos da recompensa; todos devem pertencer ao reward_item_id.",
    items: UUID_SCHEMA,
    maxItems: 100,
  },
  closing: {
    type: "boolean",
    description: "Encerramento de fidelidade: active=true e closing=true encerra aos poucos; active=false e closing=false desativa imediatamente; active=true e closing=false reativa. Informe os dois campos em mudanças de estado.",
  },
  completion_expiry_days: {
    type: "integer", minimum: 1, maximum: 3650,
    description: "Prazo para completar a meta desde a primeira compra válida, em dias. null significa sem prazo.",
  },
  reward_expiry_days: {
    type: "integer", minimum: 1, maximum: 3650,
    description: "Prazo para resgatar desde a conclusão da meta, em dias. null significa sem prazo.",
  },
  automations: {
    type: "object",
    description: "Configuração COMPLETA das três automações de Marketing. Preserve mensagens, ofertas, limites e regras não alterados. Reativação usa 30 dias. Requer iMenu Plus e WhatsApp conectado.",
    properties: {
      dailyTotalLimit: { type: "integer", minimum: 1, maximum: MAX_AUTOMATION_DAILY_LIMIT },
      ...Object.fromEntries(AUTOMATION_KINDS.map(kind => [kind, {
        type: "object",
        properties: {
          enabled: { type: "boolean" },
          message: { type: "string", minLength: 1, maxLength: 1500 },
          days: { type: "integer", minimum: 1, maximum: 365, ...(kind === "reactivation" || kind === "loyalty" ? { enum: [DEFAULT_AUTOMATIONS[kind].days] } : {}) },
          cooldownDays: { type: "integer", minimum: DEFAULT_AUTOMATIONS[kind].cooldownDays, maximum: 365 },
          offer: { type: "string", maxLength: 100 },
        },
        required: ["enabled", "message", "days", "cooldownDays", "offer"],
        additionalProperties: false,
      }])),
    },
    required: ["dailyTotalLimit", ...AUTOMATION_KINDS],
    additionalProperties: false,
  },
  message_templates: {
    type: "object",
    description:
      "Objeto completo de modelos do Robô WhatsApp. Atualizar substitui o objeto inteiro; preserve modelos não alterados.",
    properties: Object.fromEntries(
      [
        "welcome",
        "menu_link",
        "delivery",
        "payment",
        "order_status_found",
        "handoff",
        "order_tracking",
        "status_notification",
      ].map((name) => [name, { type: "string", maxLength: 4000 }]),
    ),
    additionalProperties: false,
  },
};

function actionFieldSchema(
  name: string,
  definition: { type: string; nullable: boolean },
): Data {
  const special = ACTION_SPECIAL_SCHEMAS[name === "preorder_availability_json" ? "availability_json" : name];
  let schema: Data;
  if (name === "menu_brand_color") schema = { type: "string", pattern: "^#[0-9a-fA-F]{6}$", description: "Cor hexadecimal #RRGGBB ou null para o laranja padrão." };
  else if (special) schema = special;
  else if (definition.type === "boolean") schema = { type: "boolean" };
  else if (definition.type === "uuid") schema = UUID_SCHEMA;
  else if (["integer", "smallint"].includes(definition.type))
    schema = { type: "integer", minimum: 0, maximum: 100000000 };
  else if (["real", "numeric"].includes(definition.type))
    schema = { type: "number", minimum: 0, maximum: 100000000 };
  else if (definition.type.startsWith("time "))
    schema = {
      type: "string",
      pattern: "^\\d{2}:\\d{2}(:\\d{2})?$",
    };
  else if (definition.type === "date")
    schema = {
      type: "string",
      pattern: "^\\d{4}-\\d{2}-\\d{2}$",
    };
  else if (definition.type.includes("timestamp"))
    schema = {
      type: "string",
      description: "Data e hora em formato ISO 8601.",
    };
  else schema = { type: "string", maxLength: 6000 };
  return definition.nullable
    ? { anyOf: [schema, { type: "null" }] }
    : schema;
}

export function actionValuesSchema(): Data {
  const properties: Data = {};
  for (const entity of Object.keys(FIELDS) as (keyof typeof FIELDS)[])
    for (const [name, definition] of Object.entries(FIELDS[entity]))
      if (!properties[name])
        properties[name] = actionFieldSchema(name, definition);
  return {
    type: "object",
    description:
      "Use somente campos pertencentes à entidade escolhida em Campos disponíveis. Campos JSON de configuração substituem o valor inteiro; leia o estado atual e preserve tudo que o usuário não pediu para mudar.",
    properties,
    additionalProperties: false,
  };
}

export const key = (e: string) =>
  ["whatsapp_bot_settings", "automatic_upsell", "menu_order_settings"].includes(e) ? "restaurant_id" : "id";
export function entityTable(entity: string) {
  fields(entity);
  return entity === "menu_order_settings" ? "imenu_private.menu_order_settings" : `public.${entity}`;
}
export function scope(entity: string, alias = "t"): string {
  fields(entity);
  if (entity === "restaurants") return `${alias}.id=$1`;
  if (entity === "item_subcategories")
    return `EXISTS (SELECT 1 FROM public.items p WHERE p.id=${alias}.item_id AND p.restaurant_id=$1)`;
  if (entity === "subitems")
    return `EXISTS (SELECT 1 FROM public.item_subcategories g JOIN public.items p ON p.id=g.item_id WHERE g.id=${alias}.item_subcategory_id AND p.restaurant_id=$1)`;
  return `${alias}.restaurant_id=$1`;
}
export function validate(entity: string, input: unknown, create = false, previousVacation?: unknown): Data {
  const defs = fields(entity),
    value = object(input);
  if (!Object.keys(value).length || JSON.stringify(value).length > 60000)
    throw new SalesError("Alteração vazia ou muito grande.");
  for (const [name, v] of Object.entries(value)) {
    const d = defs[name];
    if (!Object.hasOwn(defs, name))
      throw new SalesError(`Campo não permitido: ${name}.`);
    if (v === null) {
      if (!d.nullable) throw new SalesError(`${name} é obrigatório.`);
      continue;
    }
    if (d.type === "boolean" && typeof v !== "boolean")
      throw new SalesError(`${name}: use verdadeiro ou falso.`);
    if (
      ["integer", "real", "numeric", "smallint"].includes(d.type) &&
      (typeof v !== "number" ||
        !Number.isFinite(v) ||
        v < 0 ||
        v > 100000000 ||
        (["integer", "smallint"].includes(d.type) && !Number.isSafeInteger(v)))
    )
      throw new SalesError(`${name}: número inválido.`);
    if (d.type === "uuid" && !isUuid(v))
      throw new SalesError(`${name}: identificador inválido.`);
    if (d.type === "text" && (typeof v !== "string" || v.length > 6000))
      throw new SalesError(`${name}: texto inválido.`);
    if (d.type === "ARRAY" && (!Array.isArray(v) || v.length > 100))
      throw new SalesError(`${name}: lista inválida.`);
    if (
      (d.type.includes("timestamp") || d.type === "date") &&
      (typeof v !== "string" || !Number.isFinite(Date.parse(v)))
    )
      throw new SalesError(`${name}: data inválida.`);
    if (d.type.startsWith("time ") && !/^\d{2}:\d{2}(:\d{2})?$/.test(v))
      throw new SalesError("Horário inválido.");
    if (["name", "code"].includes(name) && !String(v).trim())
      throw new SalesError("Informe um nome.");
    if (
      ["image_path", "logo_url", "banner_url"].includes(name) &&
      v &&
      !/^https:\/\//.test(v) &&
      !/^[a-zA-Z0-9_/-]+\.(png|jpg|jpeg|webp)$/.test(v)
    )
      throw new SalesError("Imagem inválida.");
  }
  if (entity === "restaurants" && value.menu_brand_color != null) {
    if (!/^#[0-9a-f]{6}$/i.test(value.menu_brand_color))
      throw new SalesError("Use uma cor no formato #RRGGBB ou a cor padrão.");
    value.menu_brand_color = normalizeMenuBrandColor(value.menu_brand_color);
  }
  if (create)
    for (const [name, d] of Object.entries(defs))
      if (d.required && value[name] == null)
        throw new SalesError(`Informe ${name}.`);
  if (value.url_slug && !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(value.url_slug))
    throw new SalesError("Link público inválido.");
  if (value.allowed_payment_methods) {
    if (value.allowed_payment_methods.length === 0 ||
        value.allowed_payment_methods.some((method: string) => method !== LEGACY_CARD_METHOD && !CHECKOUT_PAYMENT_METHODS.includes(method))) {
      throw new SalesError("Forma de pagamento inválida.");
    }
    value.allowed_payment_methods = normalizeAllowedPaymentMethods(value.allowed_payment_methods);
  }
  if (
    value.origins &&
    value.origins.some(
      (x: string) => !["delivery", "retirada", "autoatendimento"].includes(x),
    )
  )
    throw new SalesError("Canal inválido.");
  if (
    value.available_days &&
    value.available_days.some(
      (x: number) => !Number.isInteger(x) || x < 0 || x > 6,
    )
  )
    throw new SalesError("Dia inválido.");
  if (
    value.delivery_fee_mode &&
    !["radius", "neighborhood"].includes(value.delivery_fee_mode)
  )
    throw new SalesError("Modo de entrega inválido.");
  for (const field of ["delivery_fee_json", "delivery_neighborhood_fee_json"])
    if (value[field] != null) {
      if (!Array.isArray(value[field]) || value[field].length > 200)
        throw new SalesError("Taxas de entrega inválidas.");
      for (const row of value[field]) {
        object(row);
        if (
          !Number.isFinite(row.time_minutes) ||
          row.time_minutes < 0 ||
          row.time_minutes > 1440 ||
          (row.fee_cents != null &&
            (!Number.isInteger(row.fee_cents) || row.fee_cents < 0))
        )
          throw new SalesError("Taxa ou prazo inválido.");
        if (
          field === "delivery_fee_json" &&
          (!Number.isFinite(row.radius_km) ||
            row.radius_km <= 0 ||
            row.radius_km > 500)
        )
          throw new SalesError("Raio inválido.");
        if (
          field.includes("neighborhood") &&
          (typeof row.neighborhood !== "string" || !row.neighborhood.trim())
        )
          throw new SalesError("Bairro obrigatório.");
      }
    }
  if (value.vacation_period != null) {
    const period = parseVacationPeriod(value.vacation_period);
    const today = getOrderScheduleDate(new Date());
    if (!period || Object.keys(value.vacation_period).length !== 2 || period.endDate < today ||
        (period.startDate < today && period.startDate !== parseVacationPeriod(previousVacation)?.startDate))
      throw new SalesError("Selecione um período de férias válido.");
  }
  if (value.availability_schedule !== undefined) {
    const error = validateCategorySchedule(value.availability_schedule);
    if (error) throw new SalesError(error);
  }
  if (value.address !== undefined) {
    const address = object(value.address);
    if (Object.keys(address).some(key => !addressFields.includes(key)) ||
        addressFields.some(key => {
          if (key === "complement" && address[key] === undefined) return false;
          const part = address[key];
          return typeof part !== "string" || part.length > 180 || (key !== "complement" && !part.trim());
        }) || !/^\d{5}-?\d{3}$/.test(address.cep) || !/^[A-Z]{2}$/.test(address.state))
      throw new SalesError("Confira o endereço completo da loja, incluindo CEP, UF e número.");
  }
  if (value.preorder_min_days > 59) throw new SalesError("Informe entre 0 e 59 dias.");
  for (const schedule of [value.availability_json, value.preorder_availability_json]) {
    if (schedule == null) continue;
    for (const [day, slots] of Object.entries(object(schedule))) {
      if (!/^[0-6]$/.test(day) || !Array.isArray(slots))
        throw new SalesError("Horários inválidos.");
      for (const slot of slots)
        if (
          !/^([01]\d|2[0-3]):[0-5]\d$/.test(slot.open) ||
          !/^([01]\d|2[0-3]):[0-5]\d$/.test(slot.close) ||
          slot.open >= slot.close
        )
          throw new SalesError("Horário inválido.");
    }
  }
  if (entity === "loyalty_programs") {
    for (const days of [value.completion_expiry_days, value.reward_expiry_days])
      if (days != null && (!Number.isInteger(days) || days < 1 || days > 3650))
        throw new SalesError("Informe um prazo entre 1 e 3650 dias ou sem prazo.");
    if (value.closing === true && (create || value.active === false))
      throw new SalesError("O encerramento gradual exige um programa ativo.");
  }
  if (
    value.reward_subitem_ids != null &&
    (!Array.isArray(value.reward_subitem_ids) ||
      value.reward_subitem_ids.length > 100 ||
      !value.reward_subitem_ids.every(isUuid))
  )
    throw new SalesError("Complementos da recompensa inválidos.");
  if (value.additional_rewards !== undefined) {
    if (!Array.isArray(value.additional_rewards))
      throw new SalesError("Itens extras da recompensa inválidos.");
    for (const reward of value.additional_rewards) {
      const entry = object(reward);
      if (!isUuid(entry.item_id) ||
        !Array.isArray(entry.subitem_ids) ||
        entry.subitem_ids.length > 100 ||
        !entry.subitem_ids.every(isUuid) ||
        new Set(entry.subitem_ids).size !== entry.subitem_ids.length ||
        Object.keys(entry).some(key => key !== "item_id" && key !== "subitem_ids"))
        throw new SalesError("Itens extras da recompensa inválidos.");
    }
  }
  if (value.automatic_promotions != null) {
    if (
      !Array.isArray(value.automatic_promotions) ||
      value.automatic_promotions.length > 30
    )
      throw new SalesError("Promoções inválidas.");
    for (const p of value.automatic_promotions) {
      const error = validateAutomaticPromotion(p);
      if (error) throw new SalesError(error);
    }
  }
  if (value.pizza_settings != null) {
    const p = object(value.pizza_settings);
    if (
      typeof p.enabled !== "boolean" ||
      !["highest", "average"].includes(p.pricing_rule) ||
      !Number.isInteger(p.max_flavors) ||
      p.max_flavors < 2 ||
      p.max_flavors > 8 ||
      !Array.isArray(p.category_ids) ||
      !p.category_ids.every(isUuid)
    )
      throw new SalesError("Configuração de pizza inválida.");
  }
  if (value.automations != null) {
    const settings = object(value.automations);
    const unknown = Object.keys(settings).filter(k => k !== "dailyTotalLimit" && !AUTOMATION_KINDS.includes(k as typeof AUTOMATION_KINDS[number]));
    if (unknown.length) throw new SalesError(`Campos não permitidos em automations: ${unknown.join(", ")}. Use somente dailyTotalLimit, ${AUTOMATION_KINDS.join(", ")}.`);
    if (!Number.isInteger(settings.dailyTotalLimit) || settings.dailyTotalLimit < 1 || settings.dailyTotalLimit > MAX_AUTOMATION_DAILY_LIMIT)
      throw new SalesError(`automations.dailyTotalLimit deve ser um inteiro de 1 a ${MAX_AUTOMATION_DAILY_LIMIT}.`);
    for (const kind of AUTOMATION_KINDS) {
      if (!settings[kind] || typeof settings[kind] !== "object" || Array.isArray(settings[kind]))
        throw new SalesError(`Informe a configuração completa de automations.${kind}.`);
      const rule = object(settings[kind]);
      const extra = Object.keys(rule).filter(k => !["enabled", "message", "days", "cooldownDays", "offer"].includes(k));
      const path = `automations.${kind}`;
      if (extra.length) throw new SalesError(`Campos não permitidos em ${path}: ${extra.join(", ")}.`);
      if (typeof rule.enabled !== "boolean") throw new SalesError(`${path}.enabled deve ser verdadeiro ou falso.`);
      if (typeof rule.message !== "string" || !rule.message.trim() || rule.message.length > 1500)
        throw new SalesError(`${path}.message deve ter entre 1 e 1500 caracteres.`);
      if ((kind === "reactivation" || kind === "loyalty") && rule.days !== DEFAULT_AUTOMATIONS[kind].days)
        throw new SalesError(`${path}.days deve ser ${DEFAULT_AUTOMATIONS[kind].days}.`);
      if (!Number.isInteger(rule.days) || rule.days < 1 || rule.days > 365)
        throw new SalesError(`${path}.days deve ser um inteiro de 1 a 365.`);
      if (!Number.isInteger(rule.cooldownDays) || rule.cooldownDays < DEFAULT_AUTOMATIONS[kind].cooldownDays || rule.cooldownDays > 365)
        throw new SalesError(`${path}.cooldownDays deve ser um inteiro de ${DEFAULT_AUTOMATIONS[kind].cooldownDays} a 365.`);
      if (typeof rule.offer !== "string" || rule.offer.length > 100)
        throw new SalesError(`${path}.offer deve ser um texto de até 100 caracteres.`);
    }
  }
  if (value.message_templates != null) {
    const allowed = [
      "welcome",
      "menu_link",
      "delivery",
      "payment",
      "order_status_found",
      "handoff",
      "order_tracking",
      "status_notification",
    ];
    for (const [k, v] of Object.entries(object(value.message_templates)))
      if (!allowed.includes(k) || typeof v !== "string" || v.length > 4000)
        throw new SalesError("Modelo de mensagem inválido.");
  }
  return value;
}
export function validateMerged(entity: string, v: Data) {
  if (entity === "restaurants") {
    if (v.small_city_mode_enabled && v.delivery_fee_mode !== "neighborhood")
      throw new SalesError("O CEP opcional exige entrega por bairro.");
    if (v.preorder_only && !v.allow_future_order_scheduling)
      throw new SalesError("O modo de encomendas exige agendamento.");
  }
  if (
    entity === "promotions" &&
    (!["percent", "fixed"].includes(v.type) ||
      Number(v.value) <= 0 ||
      (v.type === "percent" && Number(v.value) > 100))
  )
    throw new SalesError("Desconto inválido.");
  if (
    entity === "coupons" &&
    (!["percent", "fixed", "delivery"].includes(v.discount_type) ||
      (v.discount_type !== "delivery" && Number(v.discount_value) <= 0) ||
      (v.discount_type === "percent" && Number(v.discount_value) > 1))
  )
    throw new SalesError("Cupom percentual usa fração: 0,10 = 10%.");
  if (entity === "item_subcategories" && v.min_select > v.max_select)
    throw new SalesError("Mínimo maior que máximo.");
  if (
    entity === "loyalty_programs" &&
    (v.goal_count < 1 || v.goal_count > 100 || (v.active && !v.reward_item_id))
  )
    throw new SalesError("Configure a meta e a recompensa.");
  if (entity === "loyalty_programs") {
    const itemIds = [v.reward_item_id, ...(v.additional_rewards ?? []).map((reward: Data) => reward.item_id)]
      .filter(Boolean);
    if (new Set(itemIds).size !== itemIds.length)
      throw new SalesError("Selecione itens de recompensa diferentes.");
    if (!v.reward_item_id && (v.reward_subitem_ids?.length || v.additional_rewards?.length))
      throw new SalesError("Selecione o item principal da recompensa.");
  }
  if (
    v.prep_time_min_minutes != null &&
    v.prep_time_max_minutes != null &&
    v.prep_time_min_minutes > v.prep_time_max_minutes
  )
    throw new SalesError("Prazo mínimo maior que máximo.");
  for (const [a, b] of [
    ["start_date", "end_date"],
    ["starts_at", "ends_at"],
  ])
    if (v[a] && v[b] && new Date(v[a]) > new Date(v[b]))
      throw new SalesError("O término deve ser posterior ao início.");
}
