import { fetchCoordinates } from "@/lib/api/geocodingBase";
import { lookupCnefe } from "@/lib/delivery/cnefe";
import { metrics, window28 } from "./data";
import { randomUUID } from "crypto";
import type { PoolClient } from "pg";
import { query, withTransaction } from "@/lib/database/sql";
import {
  fields,
  entityTable,
  key,
  scope,
  validate,
  validateMerged,
  PARENTS,
  SINGLETONS,
  isUuid,
} from "./catalog";
import { LIMITS } from "./config";
import { requireApplicationAccess } from "./access";
import { hasIMenuPlusAccess } from "@/lib/addons/access";
import { recordPlusFeatureTrials, type PlusTrialFeature } from "@/lib/addons/featureTrials";
import { IA_PLUS_FEATURE_MESSAGE, IA_PLUS_MENU_ORDERING } from "@/lib/addons/products";
import { AUTOMATION_KINDS, readAutomationSettings } from "@/lib/services/crmRules";
import { automationOffers } from "@/lib/services/crmAutomations";
import { loyaltyPendingExists } from "@/lib/services/loyaltyCycles";
import {
  NoProposalChanges,
  SalesError,
  object,
  same,
  operationReviewStatus,
  supportsIndividualReview,
  type Action,
  type Data,
  type Operation,
} from "./types";

function normalizeNumbers(entity: string, record: Data | null | undefined) {
  if (!record) return record;
  const normalized = { ...record };
  for (const [field, definition] of Object.entries(fields(entity))) {
    if (["numeric", "real", "integer", "smallint"].includes(definition.type) && typeof normalized[field] === "string") {
      normalized[field] = Number(normalized[field]);
    }
  }
  return normalized;
}

async function row(
  c: PoolClient,
  restaurant: string,
  entity: string,
  id: string,
) {
  if (!isUuid(id)) throw new SalesError("Identificador inválido.");
  return normalizeNumbers(entity, (
    await c.query(
      `SELECT t.* FROM ${entityTable(entity)} t WHERE ${scope(entity)} AND t.${key(entity)}=$2 FOR UPDATE`,
      [restaurant, id],
    )
  ).rows[0]);
}
async function references(
  c: PoolClient,
  restaurant: string,
  entity: string,
  value: Data,
  planned: Operation[] = [],
) {
  const refs: [string, string][] = [];
  for (const [field, parent] of Object.entries(PARENTS[entity] || {}))
    if (value[field]) refs.push([parent, value[field]]);
  for (const id of value.pizza_settings?.category_ids || [])
    refs.push(["categories", id]);
  for (const p of value.automatic_promotions || [])
    for (const r of [...p.rules, ...p.benefits])
      if (r.item_id) refs.push(["items", r.item_id]);
      else if (r.category_id) refs.push(["categories", r.category_id]);
  const rewards = entity === "loyalty_programs"
    ? [
        ...(value.reward_item_id ? [{ item_id: value.reward_item_id, subitem_ids: value.reward_subitem_ids ?? [] }] : []),
        ...(value.additional_rewards ?? []),
      ]
    : [];
  for (const reward of value.additional_rewards ?? []) refs.push(["items", reward.item_id]);
  for (const [parent, id] of refs)
    if (
      !planned.some(
        (o) => o.kind === "create" && o.entity === parent && o.id === id,
      ) &&
      !(await row(c, restaurant, parent, id))
    )
      throw new SalesError("Uma referência não pertence ao restaurante.");
  for (const { item_id, subitem_ids } of rewards) {
    if (!subitem_ids.length) continue;
    const ids = (
      await c.query(
        "SELECT s.id FROM public.subitems s JOIN public.item_subcategories g ON g.id=s.item_subcategory_id WHERE g.item_id=$1 AND s.id=ANY($2::uuid[])",
        [item_id, subitem_ids],
      )
    ).rows;
    if (ids.length !== subitem_ids.length)
      throw new SalesError("Os complementos devem pertencer à recompensa.");
  }
}
async function deletable(c: PoolClient, entity: string, id: string) {
  // Never cascade into orders, history, balances, or unrelated records.
  const refs = await c.query(
    `SELECT ns.nspname AS schema, cl.relname AS table_name, a.attname AS column_name FROM pg_constraint k JOIN pg_class cl ON cl.oid=k.conrelid JOIN pg_namespace ns ON ns.oid=cl.relnamespace JOIN pg_attribute a ON a.attrelid=k.conrelid AND a.attnum=k.conkey[1] WHERE k.contype='f' AND k.confrelid=$1::regclass`,
    [entityTable(entity)],
  );
  for (const r of refs.rows) {
    if (
      ![r.schema, r.table_name, r.column_name].every((x: string) =>
        /^[a-z_][a-z0-9_]*$/.test(x),
      )
    )
      throw new SalesError("Referência não suportada.");
    if (
      (
        await c.query(
          `SELECT 1 FROM "${r.schema}"."${r.table_name}" WHERE "${r.column_name}"=$1 LIMIT 1`,
          [id],
        )
      ).rowCount
    )
      throw new SalesError(
        "Este registro já está em uso. Proponha desativá-lo para preservar o histórico.",
      );
  }
  if (
    ["items", "categories", "subitems"].includes(entity) &&
    (
      await c.query(
        "SELECT 1 FROM public.restaurants WHERE automatic_promotions::text LIKE $1 OR pizza_settings::text LIKE $1 LIMIT 1",
        [`%${id}%`],
      )
    ).rowCount
  )
    throw new SalesError("O registro está em uso por uma configuração.");
}
const selectFields = (r: Data, names: string[]) =>
  Object.fromEntries(names.map((k) => [k, k === "automations" && r[k]
    ? readAutomationSettings(r[k]) : r[k] ?? null]));
const parameter = (e: string, k: string, v: any) =>
  (v !== null || (k !== "availability_schedule" && k !== "vacation_period" && k !== "preorder_availability_json" && k !== "address")) && fields(e)[k]?.type === "jsonb"
    ? JSON.stringify(v) : v;
function sameStoreAddress(current: Data | null, next: Data) {
  // Map coordinates are assigned by the server and are absent from tool input.
  return ["cep", "state", "city", "neighborhood", "street", "number", "complement"].every(field => {
    const previous = String(current?.[field] ?? "").trim();
    const requested = String(next[field] ?? "").trim();
    return field === "cep" ? previous.replace("-", "") === requested.replace("-", "") : previous === requested;
  });
}

function changedValues(entity: string, current: Data, values: Data) {
  const before = selectFields(current, Object.keys(values));
  const changes = Object.fromEntries(Object.entries(values).filter(([field, value]) =>
    field === "address" && value ? !sameStoreAddress(before.address, value) : !same(before[field], value)));
  // Loyalty transitions require the explicit pair even when only one flag changes.
  if (entity === "loyalty_programs" && Object.hasOwn(values, "closing") &&
      (Object.hasOwn(changes, "active") || Object.hasOwn(changes, "closing"))) {
    changes.active = values.active;
    changes.closing = values.closing;
  }
  return changes;
}

async function requireMenuAppearanceAccess(c: PoolClient, restaurant: string, entity: string, values: Data) {
  if (entity !== "restaurants") return;
  if ((values.dark_menu_enabled === true || Object.hasOwn(values, "menu_brand_color")) &&
    !(await hasIMenuPlusAccess(restaurant, c)))
    throw new SalesError(IA_PLUS_FEATURE_MESSAGE, 402);
}
async function validateLoyaltyTransition(c: PoolClient, restaurant: string, current: Data | null, values: Data) {
  const hasActive = Object.hasOwn(values, "active");
  const hasClosing = Object.hasOwn(values, "closing");
  if (!hasActive && !hasClosing) return;
  if (hasClosing && (typeof values.active !== "boolean" || (values.closing && values.active !== true)))
    throw new SalesError("Escolha desativar agora, desativar aos poucos ou reativar o programa.");
  if (!current) return;
  if (!hasClosing && current.closing === true)
    throw new SalesError("Informe se deseja reativar ou desativar o programa que está encerrando.");
  const gradual = values.closing === true;
  const unspecifiedDisable = hasActive && values.active !== true && !hasClosing;
  if (!gradual && !unspecifiedDisable) return;
  const pending = (await c.query<{ pending: boolean }>(
    `SELECT ${loyaltyPendingExists("$1")} AS pending`, [restaurant],
  )).rows[0]?.pending === true;
  if (gradual && (current.active !== true || !pending))
    throw new SalesError("Não há um programa ativo com ciclos válidos para encerrar aos poucos. Peça uma proposta atualizada.", 409);
  if (unspecifiedDisable && pending)
    throw new SalesError("Há ciclos válidos. Escolha explicitamente desativar agora ou desativar aos poucos.");
}
function completeRestaurantSettings(values: Data, current: Data) {
  if (values.small_city_mode_enabled === true) {
    if (values.delivery_fee_mode === "radius") throw new SalesError("O CEP opcional exige entrega por bairro.");
    values.delivery_fee_mode = "neighborhood";
  }
  if (values.preorder_only === true) {
    if (values.allow_future_order_scheduling === false) throw new SalesError("Encomendas exigem agendamento.");
    values.allow_future_order_scheduling = true;
    if (current.preorder_availability_json == null)
      values.preorder_availability_json ??= current.availability_json ?? {};
  }
}

async function write(c: PoolClient, restaurant: string, op: Operation) {
  if (op.kind === "delete") {
    await deletable(c, op.entity, op.id);
    await c.query(
      `DELETE FROM ${entityTable(op.entity)} t WHERE ${scope(op.entity)} AND t.${key(op.entity)}=$2`,
      [restaurant, op.id],
    );
    return null;
  }
  if (op.kind === "update") {
    const entries = Object.entries(op.values);
    if (!entries.length) throw new SalesError("Alteração vazia.");
    const updateTimestamp = op.entity === "loyalty_programs" || (op.entity === "restaurants" &&
      ["dark_menu_enabled", "menu_brand_color", "vacation_period", "address", "delivery_disabled", "small_city_mode_enabled", "preorder_only", "preorder_min_days", "preorder_availability_json", "auto_accept_orders", "vitrine_enabled"].some(key => Object.hasOwn(op.values, key)));
    const updateRevision = op.entity === "menu_order_settings" ? ",revision=CASE WHEN t.enabled=$3 THEN t.revision ELSE gen_random_uuid() END" : "";
    return (
      await c.query(
        `UPDATE ${entityTable(op.entity)} t SET ${entries.map(([k], i) => op.entity === "whatsapp_bot_settings" && k === "automations"
          ? `"${k}"=COALESCE(t."${k}",'{}'::jsonb) || $${i + 3}::jsonb`
          : `"${k}"=$${i + 3}`).join(",")}${updateTimestamp ? ",updated_at=NOW()" : ""}${updateRevision} WHERE ${scope(op.entity)} AND t.${key(op.entity)}=$2 RETURNING t.*`,
        [
          restaurant,
          op.id,
          ...entries.map(([k, v]) => parameter(op.entity, k, v)),
        ],
      )
    ).rows[0];
  }
  const values: Data = { ...op.values, [key(op.entity)]: op.id };
  if (!["item_subcategories", "subitems", "restaurants", "whatsapp_bot_settings", "automatic_upsell", "menu_order_settings"].includes(op.entity))
    values.restaurant_id = restaurant;
  const entries = Object.entries(values);
  if (entries.some(([k]) => !/^[a-z_]+$/.test(k)))
    throw new SalesError("Campo inválido.");
  return (
    await c.query(
      `INSERT INTO ${entityTable(op.entity)} (${entries.map(([k]) => `"${k}"`).join(",")}) VALUES (${entries.map((_, i) => `$${i + 1}`).join(",")}) RETURNING *`,
      entries.map(([k, v]) => parameter(op.entity, k, v)),
    )
  ).rows[0];
}
// Preserve each newly created product/group and its referenced descendants in one proposal.
function splitOperationIndices(operations: unknown[]): number[][] {
  const groups: number[][] = [];
  const createdRefs = new Map<string, number[]>();
  for (const [index, raw] of operations.entries()) {
    const op = object(raw);
    const parent = typeof op.parent_ref === "string" ? createdRefs.get(op.parent_ref) : undefined;
    if (op.parent_ref !== undefined && !parent)
      throw new SalesError("Referência de criação do pai inválida.");
    const group = parent ?? [];
    if (!parent) groups.push(group);
    group.push(index);
    if (op.create_ref !== undefined) {
      if (typeof op.create_ref !== "string" || createdRefs.has(op.create_ref))
        throw new SalesError("Referência de criação inválida ou repetida.");
      createdRefs.set(op.create_ref, group);
    }
  }
  const batches: number[][] = [];
  let batch: number[] = [];
  for (const group of groups) {
    if (group.length > LIMITS.operations)
      throw new SalesError(`Um grupo de alterações dependentes excede o máximo de ${LIMITS.operations} operações por proposta.`);
    if (batch.length + group.length > LIMITS.operations) {
      batches.push(batch.sort((a, b) => a - b));
      batch = [];
    }
    batch.push(...group);
  }
  if (batch.length) batches.push(batch.sort((a, b) => a - b));
  return batches;
}

export async function propose(
  restaurant: string,
  conversation: string,
  run: string,
  input: unknown,
  proposalId?: string,
): Promise<Action> {
  const [action] = await createProposals(restaurant, conversation, run, input, { proposalId });
  return action;
}

export function proposeSplit(
  restaurant: string,
  conversation: string,
  run: string,
  input: unknown,
  splitId: (index: number) => string,
): Promise<Action[]> {
  return createProposals(restaurant, conversation, run, input, { splitId });
}

async function createProposals(
  restaurant: string,
  conversation: string,
  run: string,
  input: unknown,
  { proposalId, splitId }: { proposalId?: string; splitId?: (index: number) => string },
): Promise<Action[]> {
  const draft = object(input);
  if (
    typeof draft.title !== "string" ||
    !draft.title.trim() ||
    draft.title.length > 180 ||
    typeof draft.reason !== "string" ||
    draft.reason.length > 3000 ||
    !Array.isArray(draft.operations) ||
    !draft.operations.length ||
    draft.operations.length > LIMITS.operations * (splitId ? LIMITS.actions : 1)
  )
    throw new SalesError("Proposta inválida.");
  // Resolve the store location before taking the transaction lock. Never accept model coordinates.
  const location = draft.operations.find((op: Data) => op?.entity === "restaurants" && op.values?.address);
  let addressPoint: Operation["addressPoint"] | null;
  if (location) {
    const { address } = validate("restaurants", { address: location.values.address });
    const { street, number, neighborhood, city, state, cep } = address;
    const fullAddress = [street, number, neighborhood, city + " - " + state, cep, "Brasil"].join(", ");
    const existing = await query("SELECT address FROM public.restaurants WHERE id=$1", [restaurant]);
    if (!sameStoreAddress(existing.rows[0]?.address, address)) {
      addressPoint = await fetchCoordinates(fullAddress, undefined, undefined, true, lookupCnefe);
      if (!addressPoint) throw new SalesError("Não consegui localizar a loja. Confira o endereço.");
    }
  }
  const plannedBatches: number[][] = splitId ? splitOperationIndices(draft.operations) : [draft.operations.map((_: unknown, index: number) => index)];
  const batchIds = splitId ? plannedBatches.map((_, index) => splitId(index)) : [];
  return withTransaction(async (c) => {
    await c.query("SELECT pg_advisory_xact_lock(hashtextextended($1,0))", [
      restaurant,
    ]);
    if (proposalId) {
      const existing = (await c.query("SELECT * FROM public.ia_vendas_actions WHERE restaurant_id=$1 AND run_id=$2 AND id=$3", [restaurant, run, proposalId])).rows[0];
      if (existing) return [existing];
    }
    if (batchIds.length) {
      const { rows } = await c.query<Action>("SELECT * FROM public.ia_vendas_actions WHERE restaurant_id=$1 AND run_id=$2 AND id=ANY($3::uuid[])", [restaurant, run, batchIds]);
      if (rows.length) {
        const existing = new Map(rows.map(action => [action.id, action]));
        // Empty batches are omitted at creation. Saved IDs form a contiguous prefix.
        const savedIds = batchIds.slice(0, rows.length);
        if (savedIds.some(id => !existing.has(id))) throw new SalesError("Revise as propostas antes de continuar.");
        return savedIds.map(id => existing.get(id)!);
      }
    }
    const ops: Operation[] = [];
    const createdRefs = new Map<string, { entity: string; id: string }>();
    for (const raw of draft.operations) {
      const d = object(raw),
        defs = fields(d.entity);
      if (!["create", "update", "delete"].includes(d.kind))
        throw new SalesError("Operação inválida.");
      if (
        (d.kind === "create" && d.entity === "restaurants") ||
        (d.kind === "delete" && SINGLETONS.includes(d.entity))
      )
        throw new SalesError("Use uma atualização nesta configuração.");
      const id =
        d.kind === "create"
          ? ["whatsapp_bot_settings", "automatic_upsell", "menu_order_settings"].includes(d.entity)
            ? restaurant
            : randomUUID()
          : d.id;
      if (ops.some((o) => o.entity === d.entity && o.id === id))
        throw new SalesError("Agrupe alterações do mesmo registro.");
      const old =
        d.kind === "create" ? null : await row(c, restaurant, d.entity, id);
      if (d.kind === "create" && SINGLETONS.includes(d.entity)) {
        const existing = d.entity === "loyalty_programs"
          ? (await c.query("SELECT id FROM public.loyalty_programs WHERE restaurant_id=$1 FOR UPDATE", [restaurant])).rows[0]
          : await row(c, restaurant, d.entity, id);
        if (existing) throw new SalesError("Configuração já existe. Use uma atualização.");
      }
      if (d.kind !== "create" && !old)
        throw new SalesError("Registro não encontrado.", 404);
      if (d.create_ref !== undefined) {
        if (d.kind !== "create" || !["items", "item_subcategories"].includes(d.entity) ||
            typeof d.create_ref !== "string" || !/^[a-zA-Z0-9_-]{1,48}$/.test(d.create_ref) ||
            createdRefs.has(d.create_ref))
          throw new SalesError("Referência de criação inválida ou repetida.");
      }
      let inputValues = d.values;
      if (d.parent_ref !== undefined) {
        const parentField = d.entity === "item_subcategories" ? "item_id"
          : d.entity === "subitems" ? "item_subcategory_id" : null;
        const parent = typeof d.parent_ref === "string" ? createdRefs.get(d.parent_ref) : undefined;
        if (d.kind !== "create" || !parentField || !parent ||
            parent.entity !== PARENTS[d.entity][parentField] || Object.hasOwn(object(d.values), parentField))
          throw new SalesError("Referência de criação do pai inválida.");
        inputValues = { ...object(d.values), [parentField]: parent.id };
      }
      let values: Data =
        d.kind === "delete"
          ? {}
          : validate(d.entity, { ...object(inputValues) }, d.kind === "create", old?.vacation_period);
      if (d.kind === "delete") await deletable(c, d.entity, id);
      else {
        if (d.entity === "restaurants" && old) completeRestaurantSettings(values, old);
        if (old) {
          values = changedValues(d.entity, old, values);
          if (values.address && !addressPoint) throw new SalesError("O endereço da loja mudou. Confira os dados.", 409);
        }
        await requireMenuAppearanceAccess(c, restaurant, d.entity, values);
        if (d.entity === "menu_order_settings" && !(await hasIMenuPlusAccess(restaurant, c)))
          throw new SalesError(IA_PLUS_FEATURE_MESSAGE, 402);
        if (d.entity === "loyalty_programs") await validateLoyaltyTransition(c, restaurant, old ?? null, values);
        validateMerged(d.entity, { ...old, ...values });
        await references(c, restaurant, d.entity, { ...old, ...values }, ops);
      }
      ops.push({
        entity: d.entity,
        kind: d.kind,
        id,
        values,
        ...(values.address && addressPoint ? { addressPoint } : {}),
        before: old
          ? d.kind === "delete"
            ? old
            : selectFields(old, values.address ? [...Object.keys(values), "latitude", "longitude"] : Object.keys(values))
          : null,
        label: String(
          old?.name || old?.code || values.name || values.code || (d.entity === "loyalty_programs" ? "Programa de fidelidade" : d.entity === "menu_order_settings" ? IA_PLUS_MENU_ORDERING.title : d.entity),
        ).slice(0, 180),
      });
      if (d.create_ref !== undefined) createdRefs.set(d.create_ref, { entity: d.entity, id });
      void defs;
    }
    // Keep original indices for dependency validation, then omit unchanged updates.
    const batches = plannedBatches.map(batch => batch.filter(index => {
      const op = ops[index];
      return op.kind !== "update" || Object.keys(op.values).length > 0;
    })).filter(batch => batch.length > 0);
    if (!batches.length) throw new NoProposalChanges();
    if (
      Number(
        (
          await c.query(
            "SELECT count(*) n FROM public.ia_vendas_actions WHERE restaurant_id=$1 AND run_id=$2",
            [restaurant, run],
          )
        ).rows[0].n,
      ) + batches.length > LIMITS.actions
    )
      throw new SalesError("Revise as propostas antes de continuar.");
    const proposals: Action[] = [];
    for (const [index, batch] of batches.entries()) {
      const suffix = batches.length > 1 ? ` (${index + 1}/${batches.length})` : "";
      proposals.push((await c.query<Action>(
        "INSERT INTO public.ia_vendas_actions (restaurant_id,conversation_id,run_id,title,reason,operations,id) VALUES ($1,$2,$3,$4,$5,$6::jsonb,$7) RETURNING *",
        [restaurant, conversation, run, draft.title.slice(0, 180 - suffix.length) + suffix,
          batch.some(i => ops[i].values.auto_accept_orders === true)
            ? draft.reason + " Pedidos podem ser aceitos mesmo sem capacidade de atendimento. A loja é responsável pelos reembolsos de Pix Online após o aceite."
            : draft.reason, JSON.stringify(batch.map(i => ops[i])), batchIds[index] || proposalId || randomUUID()],
      )).rows[0]);
    }
    return proposals;
  });
}
export async function claim(restaurant: string, id: string) {
  return (
    await query<Action>(
      `UPDATE public.ia_vendas_actions SET status='applying',attempts=attempts+1,claimed_at=now(),error=null WHERE id=$1 AND restaurant_id=$2 AND attempts<2 AND (status IN ('pending','failed') OR (status='applying' AND claimed_at<now()-interval '6 minutes')) RETURNING *`,
      [id, restaurant],
    )
  ).rows[0];
}
export async function apply(restaurant: string, id: string): Promise<Action> {
  const claimed = await claim(restaurant, id);
  if (!claimed) {
    const old = (
      await query<Action>(
        "SELECT * FROM public.ia_vendas_actions WHERE id=$1 AND restaurant_id=$2",
        [id, restaurant],
      )
    ).rows[0];
    if (old?.status === "applied") return old;
    throw new SalesError(
      "Proposta indisponível, em aplicação ou sem novas tentativas.",
      409,
    );
  }
  try {
    return await execute(restaurant, id, false);
  } catch (e: any) {
    const completed = (
      await query<Action>(
        "SELECT * FROM public.ia_vendas_actions WHERE id=$1 AND restaurant_id=$2",
        [id, restaurant],
      )
    ).rows[0];
    if (completed?.status === "applied") return completed;
    await query(
      "UPDATE public.ia_vendas_actions SET status=$3,error=$4 WHERE id=$1 AND restaurant_id=$2 AND status='applying'",
      [
        id,
        restaurant,
        e instanceof SalesError && e.status === 409 ? "conflict" : "failed",
        e instanceof SalesError
          ? e.message
          : "Não foi possível aplicar. Tente novamente uma vez.",
      ],
    );
    // Persisted attempts cap includes manual retries and survives multiple API requests.
    if (["40001", "40P01", "55P03"].includes(e.code) && claimed.attempts < 2)
      return apply(restaurant, id);
    throw e;
  }
}
async function mutateOperations(c: PoolClient, restaurant: string, operations: Operation[], undo: boolean) {
  // Previously saved proposals can contain only unchanged fields.
  if (!undo && operations.every(op => op.kind === "update" && op.before &&
      !Object.keys(changedValues(op.entity, op.before, op.values)).length))
    throw new NoProposalChanges();
  const trials = new Set<PlusTrialFeature>();
  for (const original of operations) {
    const current = await row(c, restaurant, original.entity, original.id),
      expected = undo ? original.after : original.before;
    const compared =
      current && expected
        ? selectFields(current, Object.keys(expected))
        : (current ?? null);
    if (!same(compared, expected))
      throw new SalesError(
        "O registro mudou desde a proposta. Peça uma proposta atualizada.",
        409,
      );
    const op: Operation = undo
      ? {
          ...original,
          kind:
            original.kind === "create"
              ? "delete"
              : original.kind === "delete"
                ? "create"
                : "update",
          values: original.before || {},
        }
      : original;
    if (op.kind !== "delete") {
      await requireMenuAppearanceAccess(c, restaurant, op.entity, op.values);
      if (op.entity === "automatic_upsell" && op.values.enabled === true &&
        !(await hasIMenuPlusAccess(restaurant, c)))
        throw new SalesError(IA_PLUS_FEATURE_MESSAGE, 402);
      if (op.entity === "menu_order_settings" && (!undo || op.values.enabled === true) &&
        !(await hasIMenuPlusAccess(restaurant, c)))
        throw new SalesError(IA_PLUS_FEATURE_MESSAGE, 402);
      if (op.entity === "whatsapp_bot_settings" && op.values.automations) {
        const settings = readAutomationSettings(op.values.automations);
        if (AUTOMATION_KINDS.some(kind => settings[kind].enabled)) {
          if (!(await hasIMenuPlusAccess(restaurant, c)))
            throw new SalesError(IA_PLUS_FEATURE_MESSAGE, 402);
          const offers = await automationOffers(restaurant);
          for (const kind of AUTOMATION_KINDS)
            if (settings[kind].enabled && settings[kind].offer &&
              !offers.some(offer => offer.value === settings[kind].offer))
              throw new SalesError("Selecione uma oferta ativa e disponível.");
        }
      }
      const restoringAddress = undo && op.entity === "restaurants" && original.addressPoint;
      const checked = restoringAddress
        ? Object.fromEntries(Object.entries(op.values).filter(([field]) => !["address", "latitude", "longitude"].includes(field)))
        : op.values;
      if (!(undo && op.kind === "create") && (!restoringAddress || Object.keys(checked).length))
        validate(op.entity, checked, op.kind === "create", undo ? original.before?.vacation_period : current?.vacation_period);
      if (!undo && op.entity === "loyalty_programs") await validateLoyaltyTransition(c, restaurant, current ?? null, op.values);
      validateMerged(op.entity, { ...current, ...op.values });
      await references(c, restaurant, op.entity, {
        ...current,
        ...op.values,
      });
    }
    let writeOp = op;
    if (!undo && op.entity === "restaurants" && op.values.address) {
      if (!op.addressPoint) throw new SalesError("Peça uma nova proposta para o endereço.");
      const { latitude, longitude } = op.addressPoint;
      writeOp = { ...op, values: {
        ...op.values, latitude, longitude, address: { ...op.values.address, latitude, longitude },
      } };
    }
    const updated = normalizeNumbers(op.entity, await write(c, restaurant, writeOp));
    if (!undo) {
      original.after = updated
        ? original.kind === "update"
          ? selectFields(updated, Object.keys(writeOp.values))
          : updated
        : null;
      if (updated && op.kind !== "delete") {
        if (op.entity === "automatic_upsell" && op.values.enabled === true) trials.add("automatic_upsell");
        if (op.entity === "restaurants" && (op.values.dark_menu_enabled === true || op.values.menu_brand_color)) {
          trials.add("dark_menu");
        }
      }
    }
  }
  if (
    Number(
      (
        await c.query(
          "SELECT count(*) n FROM public.upsell WHERE restaurant_id=$1",
          [restaurant],
        )
      ).rows[0].n,
    ) > 5
  )
    throw new SalesError("O carrinho permite até cinco upsells.");
  return [...trials];
}
function reviewResultStatus(action: Action) {
  const statuses = action.operations.map(op => operationReviewStatus(action, op));
  return statuses.includes("pending") ? "pending" : statuses.includes("applied") ? "applied" : statuses.includes("undone") ? "undone" : "rejected";
}
async function lockAction(c: PoolClient, restaurant: string, id: string): Promise<Action> {
  await c.query("SET LOCAL statement_timeout='15s'");
  await c.query("SELECT pg_advisory_xact_lock(hashtextextended($1,0))", [restaurant]);
  const action = (await c.query("SELECT * FROM public.ia_vendas_actions WHERE restaurant_id=$1 AND id=$2 FOR UPDATE", [restaurant, id])).rows[0] as Action;
  if (!action) throw new SalesError("Proposta não encontrada.", 404);
  return action;
}
async function proposalBaseline(c: PoolClient, restaurant: string, action: Action) {
  const window = window28();
  const baseline = action.baseline ?? await metrics(restaurant, window.start, window.end, c);
  if (baseline) delete baseline.products;
  return baseline;
}
function markApplied(action: Action, operations: Operation[]) {
  let order = Math.max(0, ...action.operations.map(op => op.review_order ?? 0));
  for (const op of operations) {
    op.review_status = "applied";
    op.review_order = ++order;
    delete op.review_error;
  }
}
async function saveReview(c: PoolClient, restaurant: string, id: string, action: Action, status: string, baseline: Action["baseline"], event: "apply" | "undo" | "reject" | "failure") {
  const stamp = event === "apply" ? ",applied_at=COALESCE(applied_at,now())" : event === "undo" ? ",undone_at=now()" : "";
  const reset = event !== "failure" ? ",error=null,attempts=CASE WHEN $3='pending' THEN 0 ELSE attempts END" : "";
  return (await c.query(
    `UPDATE public.ia_vendas_actions SET status=$3,operations=$4::jsonb,baseline=$5::jsonb${stamp}${reset} WHERE id=$1 AND restaurant_id=$2 RETURNING *`,
    [id, restaurant, status, JSON.stringify(action.operations), JSON.stringify(baseline ?? null)],
  )).rows[0] as Action;
}
/** Review stored operations without changing proposal identity or ordering. */
export async function reviewOperation(restaurant: string, id: string, command: "apply" | "reject", index?: number): Promise<Action> {
  const result = await withTransaction(async (c) => {
    const action = await lockAction(c, restaurant, id);
    if (!supportsIndividualReview(action) ||
        (index !== undefined && (!Number.isSafeInteger(index) || index < 0 || index >= action.operations.length)) ||
        (command === "apply" && index === undefined))
      throw new SalesError("Alteração inválida.");
    const selected = index === undefined ? action.operations : [action.operations[index]];
    const pending = selected.filter(op => operationReviewStatus(action, op) === "pending");
    if (!pending.length) {
      if (index === undefined || operationReviewStatus(action, selected[0]) === (command === "apply" ? "applied" : "rejected")) return { action };
      throw new SalesError("Alteração já revisada.", 409);
    }
    if (!["pending", "failed", "conflict"].includes(action.status)) throw new SalesError("Proposta indisponível ou em aplicação.", 409);
    if (command === "reject") {
      for (const op of pending) { op.review_status = "rejected"; delete op.review_error; }
      return { action: await saveReview(c, restaurant, id, action, reviewResultStatus(action), action.baseline, "reject") };
    }
    const op = pending[0];
    if ((op.review_attempts ?? 0) >= 2) throw new SalesError("Peça uma proposta atualizada para esta alteração.", 409);
    await requireApplicationAccess(restaurant, action.conversation_id, c);
    const baseline = await proposalBaseline(c, restaurant, action);
    const candidate = structuredClone(op);
    let trials: PlusTrialFeature[];
    await c.query("SAVEPOINT ia_operation_review");
    try {
      trials = await mutateOperations(c, restaurant, [candidate], false);
    } catch (error) {
      await c.query("ROLLBACK TO SAVEPOINT ia_operation_review");
      await c.query("RELEASE SAVEPOINT ia_operation_review");
      op.review_attempts = (op.review_attempts ?? 0) + 1;
      op.review_error = error instanceof SalesError ? error.message : "Não foi possível aplicar esta alteração.";
      await saveReview(c, restaurant, id, action, action.status, action.baseline, "failure");
      return { failure: error };
    }
    await c.query("RELEASE SAVEPOINT ia_operation_review");
    Object.assign(op, candidate);
    markApplied(action, [op]);
    return { action: await saveReview(c, restaurant, id, action, reviewResultStatus(action), baseline, "apply"), trials };
  });
  if ("failure" in result) throw result.failure;
  if (result.trials?.length) await recordPlusFeatureTrials(restaurant, result.trials);
  return result.action!;
}
export async function execute(restaurant: string, id: string, undo: boolean): Promise<Action> {
  const result = await withTransaction(async (c) => {
    const action = await lockAction(c, restaurant, id);
    if (action.status === (undo ? "undone" : "applied")) return { action, trials: [] };
    const individual = supportsIndividualReview(action);
    const partialUndo = undo && individual && ["pending", "failed", "conflict"].includes(action.status) && action.operations.some(op => op.review_status === "applied");
    if ((!partialUndo && action.status !== (undo ? "applied" : "applying")) || !action.operations.length)
      throw new SalesError("Estado da proposta inválido.", 409);
    if (!undo) await requireApplicationAccess(restaurant, action.conversation_id, c);
    const baseline = undo ? action.baseline : await proposalBaseline(c, restaurant, action);
    const selected = individual ? action.operations.filter(op => operationReviewStatus(action, op) === (undo ? "applied" : "pending")) : action.operations;
    const operations = undo ? [...selected].reverse().sort((a,b) => (b.review_order ?? 0) - (a.review_order ?? 0)) : selected;
    if (!operations.length) throw new SalesError("Nenhuma alteração disponível.", 409);
    const trials = await mutateOperations(c, restaurant, operations, undo);
    if (individual) {
      if (undo) for (const op of operations) op.review_status = "undone";
      else markApplied(action, operations);
    }
    const status = individual ? reviewResultStatus(action) : undo ? "undone" : "applied";
    return { action: await saveReview(c, restaurant, id, action, status, baseline, undo ? "undo" : "apply"), trials };
  });
  if (result.trials.length) await recordPlusFeatureTrials(restaurant, result.trials);
  return result.action;
}
