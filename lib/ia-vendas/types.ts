export const ASSISTANT_CONVERSATION_LIMIT_MESSAGE =
  "Esta conversa ficou extensa. Abra uma nova conversa; suas propostas já foram salvas.";
export const ANALYSIS_REQUEST_COOLDOWN_DAYS = 7;
export const ANALYSIS_PROJECTION_MIN_ORDERS = 10;
export const AI_REVENUE_EFFECTS = ["cart", "conversion", "customer"] as const;
export const AI_REVENUE_BASES = [
  "orders", "identified_customers", "repeat_customers", "revenue_cents",
  "orders_without_beverage", "orders_without_side", "menu_views", "cart_additions", "payment_starts",
] as const;
export type AnalysisReadiness = {
  has_available_items: boolean;
  completed_orders: number;
  can_request: boolean;
};

export type Data = Record<string, any>;
export type Operation = {
  entity: string;
  kind: "create" | "update" | "delete";
  id: string;
  values: Data;
  before: Data | null;
  after?: Data | null;
  label: string;
  addressPoint?: { latitude: number; longitude: number };
  review_status?: "applied" | "rejected" | "undone";
  review_attempts?: number;
  review_error?: string;
  review_order?: number;
};
export type Action = {
  id: string;
  restaurant_id: string;
  conversation_id: string;
  run_id?: string;
  message_id?: string;
  title: string;
  reason: string;
  status: string;
  operations: Operation[];
  attempts: number;
  claimed_at?: string;
  error?: string;
  image?: Data;
  image_jobs?: Data[];
  generated_actions?: string[];
  created_at: string;
  applied_at?: string;
  undone_at?: string;
  baseline?: Data;
};
export function supportsIndividualReview(action: Action) {
  if (action.image || action.image_jobs?.length || !Array.isArray(action.operations) || action.operations.length < 2) return false;
  // A proposal with a newly created parent and its dependent options is one unit of review.
  const createdItems = new Set(action.operations.filter(op => op.kind === "create" && op.entity === "items").map(op => op.id));
  const createdGroups = new Set(action.operations.filter(op => op.kind === "create" && op.entity === "item_subcategories").map(op => op.id));
  return !action.operations.some(op => op.kind === "create" && (
    (op.entity === "item_subcategories" && createdItems.has(op.values.item_id)) ||
    (op.entity === "subitems" && createdGroups.has(op.values.item_subcategory_id))
  ));
}
export function hasNestedReviewBatches(actions: (Action | undefined)[]) {
  return actions.filter((action) => action && supportsIndividualReview(action)).length > 1;
}
export function operationReviewStatus(action: Action, op: Operation): "pending" | "applied" | "rejected" | "undone" {
  if (op.review_status) return op.review_status;
  if (action.status === "applied" || action.status === "rejected" || action.status === "undone") return action.status;
  return "pending";
}
export type Message = {
  report_id?: string;
  opportunity_id?: string;
  id: string;
  role: string;
  content: string;
  cards: Data[];
  attachments?: Data[];
  created_at: string;
};
export class SalesError extends Error {
  constructor(
    message: string,
    public status = 400,
  ) {
    super(message);
  }
}
export class NoProposalChanges extends SalesError {
  constructor() {
    super("A configuração solicitada já está em vigor. Nenhuma alteração necessária.", 409);
  }
}
export function object(value: unknown): Data {
  if (!value || typeof value !== "object" || Array.isArray(value))
    throw new SalesError("Dados inválidos.");
  return value as Data;
}
export function stable(v: any): string {
  return JSON.stringify(
    v instanceof Date
      ? v.toISOString()
      : Array.isArray(v)
        ? v.map((x) => JSON.parse(stable(x)))
        : v && typeof v === "object"
          ? Object.fromEntries(
              Object.keys(v)
                .sort()
                .map((k) => [k, JSON.parse(stable(v[k]))]),
            )
          : (v ?? null),
  );
}
export const same = (a: any, b: any) => stable(a) === stable(b);
