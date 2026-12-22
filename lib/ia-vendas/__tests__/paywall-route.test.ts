import { GET, POST } from "@/app/api/ia-vendas/route";
import { query } from "@/lib/database/sql";
import { apply, reviewOperation } from "../actions";
import { runChat } from "../chat";
import { beginRun } from "../runs";
import { after } from "next/server";
import { signedAttachment } from "../files";
import { IaPlusRequired } from "../access";
jest.mock("@/lib/database/sql", () => ({ query: jest.fn(), withTransaction: jest.fn() }));
jest.mock("../http", () => ({ ...jest.requireActual("../http"), authorize: jest.fn().mockResolvedValue("restaurant") }));
jest.mock("@/lib/auth/restaurantOwner", () => ({ RestaurantOwnerAuthError: class extends Error {} }));
jest.mock("../files", () => ({ signedAttachment: jest.fn() }));
jest.mock("../actions", () => ({ apply: jest.fn(), execute: jest.fn(), reviewOperation: jest.fn() }));
jest.mock("../images", () => ({ applyImages: jest.fn(), publishImage: jest.fn() }));
jest.mock("../data", () => ({ imageUrl: jest.fn() }));
jest.mock("../chat", () => ({ runChat: jest.fn().mockResolvedValue(undefined) }));
jest.mock("../runs", () => ({ ...jest.requireActual("../runs"), beginRun: jest.fn().mockResolvedValue(null), finishRun: jest.fn() }));
jest.mock("next/server", () => ({ ...jest.requireActual("next/server"), after: jest.fn() }));
jest.mock("../analysis", () => ({ analysisConversation: jest.fn().mockResolvedValue("11111111-1111-4111-8111-111111111111") }));
const conversation = "11111111-1111-4111-8111-111111111111";
const first = "22222222-2222-4222-8222-222222222222";
const second = "33333333-3333-4333-8333-333333333333";
const report = { headline: "Mais vendas", summary: "Resumo gratuito", opportunities: [
  { id: "one", title: "Prévia", action_ids: [first] },
  { id: "two", title: "OPORTUNIDADE PRIVADA", action_ids: [second] },
], review_items: [{ title: "REVISÃO PRIVADA" }], sales_snapshot: { private: true } };
let plus = false, analysis = true, used = false;
let readiness = { has_available_items: true, completed_orders: 0 };
beforeEach(() => {
  jest.clearAllMocks();
  plus = false;
  analysis = true;
  used = false;
  readiness = { has_available_items: true, completed_orders: 0 };
  (apply as jest.Mock).mockReset().mockImplementation(async (_restaurant, id) => {
    used = true;
    return { id, status: "applied" };
  });
  (query as jest.Mock).mockImplementation(async (sql: string, params: any[] = []) => ({
    rows: sql.includes("AS has_available_items") ? [readiness] : sql.includes("SELECT EXISTS") ? [{ used }]
      : sql.startsWith("SELECT kind") ? [{ kind: analysis ? "analysis" : "chat" }]
      : sql.includes("restaurant_addons") ? (plus ? [{ status: "active" }] : [])
      : sql.includes("FILTER (WHERE kind='chat')") ? [{ tokens: 0, images: 0 }]
      : sql.startsWith("SELECT id,kind,title") ? [{ id: conversation, kind: "analysis" }]
      : sql.startsWith("SELECT * FROM public.ia_vendas_actions") ? [first, second].filter(id => sql.includes("AND id=ANY($2::uuid[])") ? params[1].includes(id) : !sql.includes("AND id=$2 ") || id === params[1]).map(id => ({ id, conversation_id: conversation, status: "pending", attempts: 0, operations: [] }))
      : sql.includes("(result-'batch')") ? [{ id: "run", result: { report, reply: "TRANSCRIÇÃO PRIVADA" } }]
      : sql.startsWith("SELECT m.*") ? [{ id: "msg", content: "CONVERSA PRIVADA", attachment_ids: [], cards: [] }]
      : [],
    rowCount: sql.startsWith("SELECT 1 FROM public.ia_vendas_conversations") && analysis ? 1 : 0,
  }));
});
test("free API response returns the complete report while keeping chat and internal transcript hidden", async () => {
  const data = await (await GET(new Request("https://example.test/api/ia-vendas"))).json();
  expect(data.access.plus).toBe(false);
  expect(data.analyses[0].result.report.opportunities).toHaveLength(2);
  expect(data.analyses[0].result.report.review_items).toHaveLength(1);
  expect(data.analyses[0].result.report.sales_snapshot).toEqual({ private: true });
  expect(data.actions.map((a: any) => a.id)).toEqual([first, second]);
  expect(data.messages).toEqual([]);
  expect(JSON.stringify(data)).toMatch(/OPORTUNIDADE PRIVADA|REVISÃO PRIVADA|sales_snapshot/);
  expect(JSON.stringify(data)).not.toMatch(/TRANSCRIÇÃO PRIVADA|CONVERSA PRIVADA/);
});

test("refresh restores running image cards, ready previews, and interrupted generations", async () => {
  const interrupted = "44444444-4444-4444-8444-444444444444";
  const cards = [
    { type: "image_pending", id: first, run_id: "active-run", label: "Pizza" },
    { type: "image_pending", id: second, run_id: "finished-run", label: "Suco" },
    { type: "image_pending", id: interrupted, run_id: "interrupted-run", label: "Açaí" },
  ];
  analysis = false;
  plus = true;
  (signedAttachment as jest.Mock).mockResolvedValue({ url: "https://example.test/preview" });
  const base = (query as jest.Mock).getMockImplementation()!;
  (query as jest.Mock).mockImplementation(async (sql: string, params: any[]) => {
    if (sql.startsWith("SELECT id,kind,title")) return { rows: [{ id: conversation, kind: "chat" }] };
    if (sql.startsWith("SELECT * FROM public.ia_vendas_messages")) return { rows: [{ id: "message", content: "Preparando fotos", attachment_ids: [], cards }] };
    if (sql.startsWith("SELECT * FROM public.ia_vendas_actions")) return { rows: [{ id: second, image: { attachment_id: "file" }, operations: [], status: "pending" }] };
    if (sql.startsWith("SELECT id,conversation_id,created_at,kind")) return { rows: [{ id: "active-run", kind: "chat" }] };
    if (sql.startsWith("SELECT cards FROM public.ia_vendas_messages")) return { rows: [{ cards }] };
    return base(sql, params);
  });
  const response = await GET(new Request("https://example.test/api/ia-vendas?conversation_id=" + conversation));
  expect(response.status).toBe(200);
  const data = await response.json();
  expect(data.messages[0].cards).toEqual([
    cards[0], { type: "action", id: second },
    expect.objectContaining({ type: "image_failed", id: interrupted }),
  ]);
  expect(data.actions[0].image.after).toBe("https://example.test/preview");
});
test("Plus returns the complete report and proposals", async () => {
  plus = true;
  const data = await (await GET(new Request("https://example.test/api/ia-vendas"))).json();
  expect(data.analyses[0].result.report.opportunities).toHaveLength(2);
  expect(data.actions).toHaveLength(2);
  expect(data.messages).toHaveLength(1);
});
test("Plus analysis readiness distinguishes catalog-only requests from empty restaurants", async () => {
  plus = true;
  let data = await (await GET(new Request("https://example.test/api/ia-vendas?surface=analysis"))).json();
  expect(data.analysis_readiness).toEqual({ has_available_items: true, completed_orders: 0, can_request: true });
  expect(data.analysis_requestable).toBe(true);
  readiness = { has_available_items: false, completed_orders: 0 };
  data = await (await GET(new Request("https://example.test/api/ia-vendas?surface=analysis"))).json();
  expect(data.analysis_readiness.can_request).toBe(false);
  expect(data.analysis_requestable).toBe(false);
  readiness = { has_available_items: false, completed_orders: 3 };
  data = await (await GET(new Request("https://example.test/api/ia-vendas?surface=analysis"))).json();
  expect(data.analysis_requestable).toBe(true);
});
test.each(["request_analysis", "start_analysis"])("free account cannot start a paid API analysis (%s)", async command => {
  const response = await POST(new Request("https://example.test/api/ia-vendas", {
    method: "POST",
    body: JSON.stringify({ command }),
  }));
  expect(response.status).toBe(402);
  expect(runChat).not.toHaveBeenCalled();
});
test.each(["request_analysis", "start_analysis"])("Plus starts an immediate API analysis (%s)", async command => {
  plus = true;
  const response = await POST(new Request("https://example.test/api/ia-vendas", {
    method: "POST",
    body: JSON.stringify({ command }),
  }));
  expect(response.status).toBe(202);
  expect(await response.json()).toMatchObject({ requested: true, status: "running" });
  expect(beginRun).toHaveBeenCalledWith("restaurant", conversation, expect.any(String), "analysis", { owner_requested: true });
  expect(runChat).not.toHaveBeenCalled();
  await (after as jest.Mock).mock.calls[0][0]();
  expect(runChat).toHaveBeenCalledWith(expect.objectContaining({ deep: true, immediate: true, reservedRun: true, restaurant: "restaurant" }));
});
test("owner requests return the actual existing run ID when one is in progress", async () => {
  plus = true;
  (beginRun as jest.Mock).mockResolvedValueOnce({ status: "running", id: first });
  const response = await POST(new Request("https://example.test/api/ia-vendas", {
    method: "POST", body: JSON.stringify({ command: "request_analysis" }),
  }));
  expect(await response.json()).toMatchObject({ status: "running", run_id: first });
  expect(after).not.toHaveBeenCalled();
  expect(runChat).not.toHaveBeenCalled();
});
test.each(["apply", "undo", "reject"])("direct %s requests cannot bypass the analysis paywall", async command => {
  const response = await POST(new Request("https://example.test/api/ia-vendas", { method: "POST", body: JSON.stringify({ command, ids: [first, second] }) }));
  expect(response.status).toBe(402);
  expect(await response.json()).toMatchObject({ code: "IA_PLUS_REQUIRED" });
  expect(apply).not.toHaveBeenCalled();
});
test("free account cannot apply a second Assistente IA proposal", async () => {
  analysis = false;
  used = true;
  const response = await POST(new Request("https://example.test/api/ia-vendas", {
    method: "POST",
    body: JSON.stringify({ command: "apply", ids: [first, second] }),
  }));
  expect(response.status).toBe(402);
  expect(await response.json()).toMatchObject({ code: "IA_PLUS_REQUIRED" });
  expect(apply).not.toHaveBeenCalled();
});
test("a free account applies one Assistente IA proposal then locks the next", async () => {
  analysis = false;
  const request = () => new Request("https://example.test/api/ia-vendas", {
    method: "POST", body: JSON.stringify({ command: "apply", ids: [first, second] }),
  });
  expect((await POST(request())).status).toBe(402);
  expect(apply).toHaveBeenCalledTimes(1);
});
test("a failed application leaves the first free application available", async () => {
  analysis = false;
  (apply as jest.Mock).mockRejectedValueOnce(new Error("temporary"));
  const request = () => new Request("https://example.test/api/ia-vendas", {
    method: "POST", body: JSON.stringify({ command: "apply", ids: [first, second] }),
  });
  const response = await POST(request());
  expect(response.status).toBe(200);
  expect((await response.json()).results.map((r: any) => r.ok)).toEqual([false, true]);
});

test("Plus can apply a reviewed analysis proposal", async () => {
  plus = true;
  const response = await POST(new Request("https://example.test/api/ia-vendas", { method: "POST", body: JSON.stringify({ command: "apply", ids: [first, second] }) }));
  expect(response.status).toBe(200);
  expect(apply).toHaveBeenCalledTimes(2);
});
test("Assistant action limits return the upgrade code instead of a generic action error", async () => {
  analysis = false;
  (apply as jest.Mock).mockRejectedValueOnce(new IaPlusRequired("Limite de imagens atingido."));
  const response = await POST(new Request("https://example.test/api/ia-vendas", { method: "POST", body: JSON.stringify({ command: "apply", ids: [first, second] }) }));
  expect(response.status).toBe(402);
  expect(await response.json()).toMatchObject({ code: "IA_PLUS_REQUIRED" });
});


test("an individual operation request is routed to the stored-operation review path", async () => {
  analysis = false; plus = true;
  const res = await POST(new Request("https://example.test/api/ia-vendas", {
    method: "POST", body: JSON.stringify({ command: "apply", ids: [first], operation_index: 0 }),
  }));
  expect(res.status).toBe(200);
  expect(reviewOperation).toHaveBeenCalledWith("restaurant", first, "apply", 0);
  expect(apply).not.toHaveBeenCalled();
});
test("operation indices cannot bypass analysis access or select multiple proposals", async () => {
  const req = (ids: string[]) => new Request("https://example.test/api/ia-vendas", {
    method: "POST", body: JSON.stringify({ command: "apply", ids, operation_index: 0 }),
  });
  expect((await POST(req([first]))).status).toBe(402);
  expect((await POST(req([first, second]))).status).toBe(400);
  expect(reviewOperation).not.toHaveBeenCalled();
});
