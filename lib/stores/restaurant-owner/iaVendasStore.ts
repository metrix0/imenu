"use client";
import { create } from "zustand";
import { supabase } from "@/lib/database/supabaseClient";
import { useCreationStore } from "./creationStore";
import { readPanelHours, updatePanelHours } from "./panelHoursCache";
import type { aiAccess } from "@/lib/ia-vendas/access";
import type { Action, Message, Data, AnalysisReadiness } from "@/lib/ia-vendas/types";
async function headers(json = true) {
  const { data } = await supabase.auth.getSession();
  if (!data.session) throw new Error("Sua sessão expirou. Entre novamente.");
  return {
    ...(json ? { "Content-Type": "application/json" } : {}),
    Authorization: `Bearer ${data.session.access_token}`,
  };
}
async function api(path: string, body?: Data) {
  const r = await fetch(path, {
    method: body ? "POST" : "GET",
    headers: await headers(),
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  const data = await r.json();
  if (!r.ok) throw Object.assign(new Error(data.error || "Não foi possível concluir."), { code: data.code });
  return data;
}
export async function recordAnalysisView(restaurant: string, analysisId: string) {
  await api("/api/ia-vendas", { command: "view_analysis", restaurant_id: restaurant, analysis_id: analysisId });
}

let version = 0;
const pendingPlus = new Map<string, { promise: Promise<void>; afterChange: boolean }>();
const pendingAnalysis = new Map<string, Promise<void>>();
type State = {
  access: Awaited<ReturnType<typeof aiAccess>> | null;
  usageAccess: { restaurant_id: string; access: Awaited<ReturnType<typeof aiAccess>> } | null;
  analysisSnapshot: { restaurantId: string; finishedAt: string | null; checkedAt: number } | null;
  refreshPlus: (restaurant: string, afterChange?: boolean) => Promise<void>;
  refreshAnalysis: (restaurant: string) => Promise<void>;
  analysisMode: boolean;
  upgradeRequired: boolean;
  clearUpgrade: () => void;
  restaurant_id: string | null;
  conversation_id: string | null;
  conversation_limit: string | null;
  conversations: Data[];
  messages: Message[];
  analyses: Data[];
  actions: Action[];
  instructions: string;
  analysis_available_at: string | null;
  analysis_requestable: boolean | null;
  analysis_readiness: AnalysisReadiness | null;
  analysis_requested_at: string | null;
  running: Data | null;
  references: Record<string, string>;
  has_more: boolean;
  loading: boolean;
  busy: boolean;
  acting: boolean;
  status: string;
  error: string | null;
  load: (
    restaurant?: string | null,
    conversation?: string,
    older?: boolean,
    analysisMode?: boolean,
    background?: boolean,
  ) => Promise<void>;
  send: (
    text: string,
    attachments: Data[],
    deep: boolean,
    scope?: { report_id?: string; opportunity_id?: string },
  ) => Promise<boolean>;
  command: (command: string, extra?: Data) => Promise<any>;
  upload: (file: File) => Promise<Data>;
  clearError: () => void;
};
export const useSalesStore = create<State>((set, get) => ({
  access: null,
  usageAccess: null,
  analysisSnapshot: null,
  analysisMode: false,
  refreshPlus: (restaurant, afterChange = false) => {
    const pending = pendingPlus.get(restaurant);
    // A confirmed payment or period boundary must not reuse a request started before it.
    if (pending && (!afterChange || pending.afterChange)) return pending.promise;
    const checkedAt = Date.now();
    const promise = api(`/api/ia-vendas?plus_only=1&restaurant_id=${encodeURIComponent(restaurant)}`)
      .then(data => {
        if (pendingPlus.get(restaurant)?.promise === promise && typeof data?.active === "boolean")
          useCreationStore.getState().rememberPlus(restaurant, data.active, checkedAt, data.periodEndsAt ?? null, data.renewalKind ?? null);
      }).catch(() => { /* Keep the last verified presentation snapshot. */ })
      .finally(() => {
        if (pendingPlus.get(restaurant)?.promise === promise) pendingPlus.delete(restaurant);
      });
    pendingPlus.set(restaurant, { promise, afterChange });
    return promise;
  },
  refreshAnalysis: (restaurant) => {
    const pending = pendingAnalysis.get(restaurant);
    if (pending) return pending;
    const checkedAt = Date.now();
    const promise = api(`/api/ia-vendas?analysis_only=1&restaurant_id=${encodeURIComponent(restaurant)}`)
      .then(data => {
        if (useCreationStore.getState().restaurantId !== restaurant) return;
        set(state => state.analysisSnapshot?.restaurantId === restaurant && state.analysisSnapshot.checkedAt > checkedAt
          ? state : { analysisSnapshot: { restaurantId: restaurant, finishedAt: data.latest_analysis_finished_at ?? null, checkedAt } });
      }).catch(() => { /* Keep the previous completion timestamp. */ })
      .finally(() => pendingAnalysis.delete(restaurant));
    pendingAnalysis.set(restaurant, promise);
    return promise;
  },
  upgradeRequired: false,
  clearUpgrade: () => set({ upgradeRequired: false }),
  restaurant_id: null,
  conversation_id: null,
  conversation_limit: null,
  conversations: [],
  messages: [],
  analyses: [],
  actions: [],
  instructions: "",
  analysis_available_at: null,
  analysis_requestable: null,
  analysis_readiness: null,
  analysis_requested_at: null,
  running: null,
  references: {},
  has_more: false,
  loading: false,
  busy: false,
  acting: false,
  status: "",
  error: null,
  clearError: () => set({ error: null }),
  load: async (restaurant, conversation, older = false, analysisMode = get().analysisMode, background = false) => {
    const request = ++version,
      previous = get();
    const checkedAt = Date.now();
    if (!background) set({
      loading: true,
      analysisMode,
      error: null,
      ...(restaurant && restaurant !== previous.restaurant_id
        ? {
            access: null,
            upgradeRequired: false,
            messages: [],
            analyses: [],
            analysis_requestable: null,
            analysis_readiness: null,
            analysis_requested_at: null,
            actions: [],
            conversations: [],
            instructions: "",
            references: {},
            running: null,
            conversation_id: null,
            conversation_limit: null,
          }
        : {}),
    });
    try {
      const params = new URLSearchParams();
      if (analysisMode) params.set("surface", "analysis");
      const rest = restaurant || previous.restaurant_id;
      if (rest) params.set("restaurant_id", rest);
      const id =
        conversation ||
        (rest === previous.restaurant_id ? previous.conversation_id : null);
      if (id) params.set("conversation_id", id);
      if (older && previous.messages[0])
        params.set("before", previous.messages[0].created_at);
      const data = await api(`/api/ia-vendas?${params}`);
      if (request === version && (!background || (!get().busy && !get().acting))) {
        const plus = data.plus ?? data.access?.plus;
        if (typeof plus === "boolean") useCreationStore.getState().rememberPlus(data.restaurant_id, plus, checkedAt);
        const previousAnalysis = get().analysisSnapshot;
        set({
          ...data,
          ...(background ? { error: data.error ?? null } : {}),
          conversation_limit: data.conversation_limit ?? null,
          usageAccess: data.access ? { restaurant_id: data.restaurant_id, access: data.access } : null,
          analysisSnapshot: previousAnalysis && previousAnalysis.restaurantId === data.restaurant_id && previousAnalysis.checkedAt > checkedAt
            ? previousAnalysis : { restaurantId: data.restaurant_id, finishedAt: data.latest_analysis_finished_at ?? null, checkedAt },
          messages: older
            ? [...data.messages, ...previous.messages]
            : data.messages,
          loading: false,
        });
      }
    } catch (e) {
      if (request === version && !background)
        set({ loading: false, error: (e as Error).message });
    }
  },
  send: async (text, attachments, deep, scope = {}) => {
    const current = get();
    if (current.busy || !current.conversation_id || current.conversation_limit) return false;
    const conversation = current.conversation_id;
    version += 1;
    set({
      loading: false,
      busy: true,
      error: null,
      status: "Preparando…",
      messages: [
        ...current.messages,
        {
          id: crypto.randomUUID(),
          role: "user",
          content: text,
          cards: [],
          ...scope,
          attachments,
          created_at: new Date().toISOString(),
        },
      ],
    });
    let error: string | null = null;
    let delivered = false;
    try {
      const response = await fetch("/api/ia-vendas/chat", {
        method: "POST",
        headers: await headers(),
        body: JSON.stringify({
          restaurant_id: current.restaurant_id,
          conversation_id: conversation,
          run_id: crypto.randomUUID(),
          text,
          attachments: attachments.map((a) => a.id),
          deep,
          ...scope,
        }),
      });
      if (!response.ok) {
        const d = await response.json();
        if (d.code === "IA_PLUS_REQUIRED") { set({ upgradeRequired: true }); return false; }
        throw new Error(d.error);
      }
      if (!response.body) throw new Error("Conexão interrompida.");
      const reader = response.body.getReader(),
        decoder = new TextDecoder();
      let buffer = "",
        done = false;
      while (true) {
        const read = await reader.read();
        if (read.done) break;
        buffer += decoder.decode(read.value, { stream: true });
        let end;
        while ((end = buffer.indexOf("\n\n")) !== -1) {
          const block = buffer.slice(0, end);
          buffer = buffer.slice(end + 2);
          const event = block.match(/^event: (.+)$/m)?.[1],
            raw = block.match(/^data: (.+)$/m)?.[1];
          if (!raw) continue;
          const data = JSON.parse(raw);
          if (event === "status") set({ status: data.message });
          if (event === "reply") {
            set(state => state.restaurant_id === current.restaurant_id && state.conversation_id === conversation
              ? { messages: [...state.messages.filter(message => message.id !== data.message.id), data.message], status: "" }
              : state);
          }
          if (event === "image") {
            set(state => state.restaurant_id === current.restaurant_id && state.conversation_id === conversation
              ? {
                  messages: state.messages.map(message => message.id === data.message_id
                    ? { ...message, cards: message.cards.map(card => card.id === data.card.id && card.type === "image_pending" ? data.card : card) }
                    : message),
                  actions: data.action ? [...state.actions.filter(action => action.id !== data.action.id), data.action] : state.actions,
                }
              : state);
          }
          if (event === "error") {
            if (data.code === "IA_PLUS_REQUIRED") set({ upgradeRequired: true });
            else error = data.message;
            done = true;
          }
          if (event === "done") {
            done = true;
            delivered = data.status !== "failed";
          }
        }
      }
      if (!done)
        error =
          "Conexão interrompida. A resposta continua no servidor; atualize em instantes.";
    } catch (e) {
      error = (e as Error).message;
    } finally {
      if (get().restaurant_id === current.restaurant_id && get().conversation_id === conversation)
        await get().load(current.restaurant_id, conversation);
      set({ busy: false, status: "", error });
    }
    return delivered && error === null;
  },
  command: async (command, extra = {}) => {
    const current = get();
    set({ acting: true, error: null });
    try {
      let data: any;
      if (command === "apply" && extra.ids?.length > 1) {
        const results = [];
        for (const [i, id] of extra.ids.entries()) {
          set({ status: `Aplicando ${i + 1} de ${extra.ids.length}…` });
          const r = await api("/api/ia-vendas", {
            restaurant_id: current.restaurant_id,
            command,
            ids: [id],
          });
          results.push(...r.results);
        }
        data = { results };
      } else if (command === "reject" && extra.ids?.length > 15) {
        const results = [];
        for (let offset = 0; offset < extra.ids.length; offset += 15) {
          const response = await api("/api/ia-vendas", {
            restaurant_id: current.restaurant_id,
            command,
            ids: extra.ids.slice(offset, offset + 15),
          });
          results.push(...response.results);
        }
        data = { results };
      } else
        data = await api("/api/ia-vendas", {
          restaurant_id: current.restaurant_id,
          command,
          ...extra,
        });
      // An approved or reverted hours proposal is the only AI action that needs a new hours snapshot.
      if (current.restaurant_id && (command === "apply" || command === "undo") && data.results?.some((result: Data) => result.ok && current.actions.find(action => action.id === result.id)?.operations?.some((op, index) =>
        (extra.operation_index === undefined || extra.operation_index === index) && ["availability_json", "is_closed", "vacation_period"].some(key => Object.hasOwn(op.values, key))))) {
        const id = current.restaurant_id;
        try { updatePanelHours(id, await readPanelHours(id, true)); } catch { /* A failed refresh does not undo a confirmed action. */ }
      }
      const nextConversation =
        command === "create_conversation"
          ? data.id
          : command === "archive_conversation"
            ? extra.conversation_id === current.conversation_id
              ? current.conversations.find(
                  (c) =>
                    c.kind === "chat" && c.id !== extra.conversation_id,
                )?.id ||
                current.conversations.find((c) => c.kind === "analysis")?.id
              : current.conversation_id || undefined
            : current.conversation_id || undefined;
      await get().load(current.restaurant_id, nextConversation);
      const failed = data.results?.filter((r: Data) => !r.ok && !r.image_limit_notice);
      if (failed?.length)
        set({ error: failed.map((r: Data) => r.error).join(" ") });
      return data;
    } catch (e) {
      if ((e as Error & { code?: string }).code === "IA_PLUS_REQUIRED") {
        await get().load(current.restaurant_id, current.conversation_id || undefined);
        set({ upgradeRequired: command !== "apply", error: command === "apply" ? (e as Error).message : null });
      } else set({ error: (e as Error).message });
      return null;
    } finally {
      set({ acting: false, status: "" });
    }
  },
  upload: async (file) => {
    const form = new FormData();
    form.set("file", file);
    if (get().restaurant_id) form.set("restaurant_id", get().restaurant_id!);
    const r = await fetch("/api/ia-vendas/attachments", {
      method: "POST",
      headers: await headers(false),
      body: form,
    });
    const data = await r.json();
    if (!r.ok) throw new Error(data.error);
    return data;
  },
}));

