"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import Image from "next/image";
import { usePathname, useRouter } from "next/navigation";
import {
  Sparkles,
  Crown,
  SquarePen,
  Send,
  Paperclip,
  History,
  X,
  Pencil,
  Archive,
  MessageSquare,
  ArrowUpRight,
  Lock,
  Utensils,
  ImageIcon,
  BadgePercent,
  ScanLine,
} from "lucide-react";
import IaPlusSalesModal, { IaPlusLimitMessage } from "@/components/restaurant-owner/ia-vendas/IaPlusSalesModal";
import AiUsage from "@/components/restaurant-owner/ia-vendas/AiUsage";
import CreditPurchaseCalculator from "@/components/restaurant-owner/ia-vendas/CreditPurchaseCalculator";
import Button from "@/components/ui/Button";
import ScanMenuModal, { type ScanMenuSource } from "@/components/restaurant-owner/ScanMenuImageModal";
import { supabase } from "@/lib/database/supabaseClient";
import Dropdown from "@/components/ui/Dropdown";
import Modal from "@/components/ui/Modal";
import Tooltip from "@/components/ui/Tooltip";
import Loader from "@/components/ui/Loader";
import { recordAnalysisView, useSalesStore } from "@/lib/stores/restaurant-owner/iaVendasStore";
import { useCreationStore, useRestaurantPlus } from "@/lib/stores/restaurant-owner/creationStore";
import AnalysisReport from "@/components/restaurant-owner/ia-vendas/AnalysisReport";
import SalesMarkdown from "@/components/restaurant-owner/ia-vendas/SalesMarkdown";
import PanelTabCard from "@/components/restaurant-owner/ia-vendas/PanelTabCard";
import SalesAnalysisSuggestionCard from "@/components/restaurant-owner/ia-vendas/SalesAnalysisSuggestionCard";
import {
  ActionCard,
  PendingImageCard,
  ActionPreview,
  DataCard,
} from "@/components/restaurant-owner/ia-vendas/SalesWidgets";
import { hasNestedReviewBatches, type Action, type Data } from "@/lib/ia-vendas/types";
import { IA_PLUS_FEATURE_MESSAGE } from "@/lib/addons/products";
import { isPanelTabKey, type PanelTabKey } from "@/lib/ia-vendas/panelTabs";
import ErrorNoticeContent, { AssistantConversationLimitReply, AssistantQuotaReply } from "@/components/restaurant-owner/ia-vendas/ErrorNoticeContent";
import { SupportWhatsappBadge } from "@/components/common/SupportButton";
import { capturePosthogLightweight } from "@/lib/api/instrumentation-client";
import { usePlusExposure } from "@/lib/analytics/plusExposure";
import { PanelIcon } from "@/components/ui/PanelIcon";

type AssistantScan = {
  key: string;
  messageId: string;
  reviewReady: boolean;
  restaurant: string;
  conversation: string;
  categories: { id: string; name: string; position: number }[];
  source: ScanMenuSource;
  open: boolean;
};

type MessagePart =
  | { type: "text"; content: string }
  | { type: "action"; id: string }
  | { type: "card"; cardType: "benchmark" | "measurement" | "potential" };

function splitMessageParts(content: string): MessagePart[] {
  return content
    .split(
      /(\[\[(?:action|image|preview):[0-9a-f-]{36}\]\]|\[\[card:(?:benchmark|measurement|potential)\]\])/gi,
    )
    .filter((part) => part.trim())
    .map((part) => {
      const action = /^\[\[(?:action|image|preview):([0-9a-f-]{36})\]\]$/i.exec(part);
      if (action) return { type: "action", id: action[1] };
      const card = /^\[\[card:(benchmark|measurement|potential)\]\]$/i.exec(
        part,
      );
      if (card)
        return {
          type: "card",
          cardType: card[1].toLowerCase() as
            "benchmark" | "measurement" | "potential",
        };
      return { type: "text", content: part };
    });
}

export default function SalesPage() {
  const router = useRouter();
  const sales = useSalesStore(),
    pathname = usePathname(),
    isAnalysisRoute = pathname === "/painel/vendas-ia",
    restaurant = useCreationStore((s) => s.restaurantId),
    [selectedReportId, setSelectedReportId] = useState(""),
    [requestingAnalysis, setRequestingAnalysis] = useState(false),
    [opportunity, setOpportunity] = useState<Data | null>(null),
    [analysisChatOpen, setAnalysisChatOpen] = useState(false),
    [wideAnalysis, setWideAnalysis] = useState(false),
    [plusModal, setPlusModal] = useState<"sales" | "checkout" | null>(null),
    [plusContext, setPlusContext] = useState<string | undefined>(),
    [text, setText] = useState(""),
    [attachments, setAttachments] = useState<Data[]>([]),
    [uploading, setUploading] = useState(false),
    [draggingFiles, setDraggingFiles] = useState(false),
    [localError, setLocalError] = useState(""),
    [scans, setScans] = useState<AssistantScan[]>([]),
    [scanPreparing, setScanPreparing] = useState(false),
    [{ modal, renderedModal }, setModalState] = useState<{
      modal: "batch" | "history" | "instructions" | "rename" | "buy_tokens" | null;
      renderedModal: "batch" | "history" | "instructions" | "rename" | null;
    }>({ modal: null, renderedModal: null }),
    [renameConversationId, setRenameConversationId] = useState(""),
    [renameTitle, setRenameTitle] = useState(""),
    [instructions, setInstructions] = useState(""),
    [batchIds, setBatchIds] = useState<string[]>([]),
    [selectedBatchIds, setSelectedBatchIds] = useState<string[]>([]),
    [newConversation, setNewConversation] = useState(false);
  const conversationScans = scans.filter(scan => scan.restaurant === restaurant && scan.conversation === sales.conversation_id && !isAnalysisRoute);
  const scan = conversationScans.find(scan => scan.open);
  useEffect(() => {
    setScans(current => current.filter(scan => scan.restaurant === restaurant && scan.conversation === sales.conversation_id && !isAnalysisRoute));
  }, [restaurant, sales.conversation_id, isAnalysisRoute]);
  // Keep the dialog content and dimensions stable until Modal finishes its exit animation.
  const setModal = useCallback((next: typeof modal) => {
    setModalState((previous) => ({
      modal: next,
      renderedModal: next && next !== "buy_tokens" ? next : previous.renderedModal,
    }));
  }, []);
  const plus = useRestaurantPlus(restaurant);
  const analysisExposureRef = usePlusExposure("sales_section", isAnalysisRoute);
  const chatScroll = useRef<HTMLDivElement>(null),
    end = useRef<HTMLDivElement>(null),
    lastMessage = useRef<HTMLElement>(null),
    previousMessages = useRef({ conversationId: "", count: 0 }),
    emptyThreadStart = useRef(Date.now()),
    file = useRef<HTMLInputElement>(null),
    dragDepth = useRef(0),
    input = useRef<HTMLTextAreaElement>(null),
    focusChat = useRef(false);
  const scrollChat = useCallback((block: "start" | "end") => {
    const container = chatScroll.current;
    const target = block === "start" ? lastMessage.current : end.current;
    if (!container || !target || !container.contains(target)) return;
    const viewport = container.getBoundingClientRect();
    const bounds = target.getBoundingClientRect();
    // Scroll the conversation only; scrollIntoView can move the panel shell.
    const top = container.scrollTop + (block === "start"
      ? bounds.top - viewport.top - container.clientTop
      : bounds.bottom - viewport.top - container.clientTop - container.clientHeight);
    container.scrollTo({ top, behavior: "smooth" });
  }, []);
  useEffect(() => {
    const media = window.matchMedia("(min-width: 1280px)");
    const update = () => {
      setWideAnalysis(media.matches);
      setAnalysisChatOpen(false);
    };
    update();
    media.addEventListener("change", update);
    return () => media.removeEventListener("change", update);
  }, []);
  useEffect(() => {
    if (!focusChat.current || !analysisChatOpen) return;
    let frame = 0;
    const focusComposer = () => {
      // The mobile Modal mounts its portal after opening.
      if (!input.current) {
        frame = requestAnimationFrame(focusComposer);
        return;
      }
      input.current.focus({ preventScroll: wideAnalysis });
      focusChat.current = false;
    };
    frame = requestAnimationFrame(focusComposer);
    return () => cancelAnimationFrame(frame);
  }, [analysisChatOpen, wideAnalysis, opportunity?.id]);
  useEffect(() => {
    void useSalesStore.getState().load(restaurant, undefined, false, isAnalysisRoute);
  }, [restaurant, isAnalysisRoute]);
  const openPlus = useCallback((context?: string) => {
    setPlusContext(context);
    setPlusModal("sales");
  }, []);
  useEffect(() => {
    if (!sales.conversations.length || sales.loading) return;
    if (!isAnalysisRoute && (newConversation || new URLSearchParams(window.location.search).has("draft"))) return;

    const desiredKind = isAnalysisRoute ? "analysis" : "chat",
      current = sales.conversations.find(
        (conversation) => conversation.id === sales.conversation_id,
      );

    if (current?.kind === desiredKind) return;

    const target = sales.conversations.find(
      (conversation) => conversation.kind === desiredKind,
    );
    if (target) {
      void sales.load(restaurant, target.id);
      return;
    }

    if (!isAnalysisRoute) setNewConversation(true);
  }, [
    isAnalysisRoute,
    newConversation,
    restaurant,
    sales.conversation_id,
    sales.conversations,
    sales.loading,
  ]);
  useEffect(() => {
    const previous = previousMessages.current;
    const conversationId = sales.conversation_id || "";
    const sameConversation = previous.conversationId === conversationId;
    const appended = sameConversation && sales.messages.length > previous.count;
    const last = sales.messages[sales.messages.length - 1];

    if (
      sales.conversations.find((c) => c.id === sales.conversation_id)?.kind ===
      "analysis"
    ) {
      if (appended && last?.report_id)
        scrollChat("end");
    } else if (appended && last?.role === "assistant") {
      scrollChat("start");
    } else if (!sameConversation || appended) {
      scrollChat("end");
    }

    previousMessages.current = {
      conversationId,
      count: sales.messages.length,
    };
  }, [sales.messages.length, sales.conversation_id, scrollChat]);
  useEffect(() => {
    emptyThreadStart.current = Date.now();
    setText("");
    setAttachments([]);
    setSelectedReportId("");
    setOpportunity(null);
    setAnalysisChatOpen(false);
  }, [sales.conversation_id]);
  useEffect(() => {
    if (!input.current) return;
    input.current.style.height = "auto";
    if (window.matchMedia("(max-width: 767px)").matches && !text.trim()) {
      input.current.style.height = "40px";
      return;
    }
    input.current.style.height = `${input.current.scrollHeight}px`;
  }, [text, wideAnalysis, analysisChatOpen]);
  const imagePreviewsPending = sales.messages.some(message => message.cards.some(card => card.type === "image_pending"));
  useEffect(() => {
    const waiting = isAnalysisRoute
      ? sales.running?.kind === "analysis" || !!sales.analysis_requested_at
      : !!sales.running || imagePreviewsPending;
    if (!waiting || sales.busy || sales.acting) return;
    let polling = false;
    const timer = setInterval(() => {
      const current = useSalesStore.getState();
      if (polling || current.loading || current.acting || current.busy || current.restaurant_id !== restaurant) return;
      polling = true;
      void current.load(restaurant, current.conversation_id || undefined, false, isAnalysisRoute, isAnalysisRoute || imagePreviewsPending)
        .finally(() => { polling = false; });
    }, imagePreviewsPending ? 1500 : 10000);
    return () => clearInterval(timer);
  }, [sales.running?.id, sales.running?.kind, sales.busy, sales.acting, sales.conversation_id, sales.analysis_requested_at, isAnalysisRoute, restaurant, imagePreviewsPending]);
  const conversation = sales.conversations.find(
      (c) => c.id === sales.conversation_id,
    ),
    isAnalysis = isAnalysisRoute,
    modeReady =
      (!isAnalysis && newConversation) ||
      conversation?.kind === (isAnalysis ? "analysis" : "chat"),
    conversationLimit = !isAnalysis && !newConversation && modeReady ? sales.conversation_limit : null,
    disabled =
      sales.busy || sales.acting || !!(sales.running && sales.running.mode !== "batch") || !modeReady,
    analysisRunning =
      isAnalysis &&
      sales.running?.kind === "analysis" &&
      sales.running?.conversation_id === sales.conversation_id,
    selectedReport =
      sales.analyses.find((a) => a.id === selectedReportId) ||
      sales.analyses.find((a) => a.result?.report),
    threadMessages = !modeReady || (!isAnalysis && newConversation)
      ? []
      : isAnalysis
        ? sales.messages.filter(
          (m) =>
            (!analysisRunning || !!m.report_id) &&
            (!m.report_id || m.report_id === selectedReport?.id) &&
            (!opportunity || m.opportunity_id === opportunity.id) &&
            (selectedReport ?
              m.report_id ||
              Date.parse(m.created_at) >
                Date.parse(
                  selectedReport.finished_at || selectedReport.created_at,
                ) : Date.parse(m.created_at) >= emptyThreadStart.current),
          )
        : sales.messages;
  const openMenuScan = useCallback(async (card: Data, messageId: string) => {
    const current = useSalesStore.getState();
    const restaurant = current.restaurant_id;
    const conversation = current.conversation_id;
    if (!restaurant || !conversation || useCreationStore.getState().restaurantId !== restaurant) return;
    const stillCurrent = () => useCreationStore.getState().restaurantId === restaurant &&
      useSalesStore.getState().conversation_id === conversation;
    setScanPreparing(true);
    setLocalError("");
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session?.access_token) throw new Error("Entre na sua conta para usar o scanner.");
      const [categories, files] = await Promise.all([
        supabase.from("categories").select("id,name,position").eq("restaurant_id", restaurant).order("position"),
        Promise.all((Array.isArray(card.files) ? card.files : []).map(async (source: Data) => {
          const params = new URLSearchParams({ restaurant_id: restaurant, id: source.id });
          const response = await fetch("/api/ia-vendas/attachments?" + params.toString(), {
            headers: { Authorization: "Bearer " + session.access_token }, cache: "no-store",
          });
          if (!response.ok) throw new Error("Não foi possível abrir o anexo para o scanner.");
          return new File([await response.blob()], source.name, { type: source.mime });
        })),
      ]);
      if (categories.error) throw categories.error;
      if (!stillCurrent()) return;
      const next: AssistantScan = { key: crypto.randomUUID(), messageId, reviewReady: false, restaurant, conversation, categories: categories.data || [],
        source: { files, menuUrl: typeof card.menu_url === "string" ? card.menu_url : undefined }, open: true };
      setScans(current => [...current.filter(scan => scan.messageId !== messageId), next]);
    } catch (error) {
      if (stillCurrent()) setLocalError(error instanceof Error ? error.message : "Não foi possível abrir o scanner.");
    } finally {
      setScanPreparing(false);
    }
  }, []);
  const openScanFromReply = useCallback((previousId?: string) => {
    const latest = useSalesStore.getState().messages.at(-1);
    if (!latest || latest.id === previousId || latest.role !== "assistant") return;
    const card = latest.cards.find(card => card.type === "menu_scan");
    if (card) void openMenuScan(card, latest.id);
  }, [openMenuScan]);
  const sendNewConversation = useCallback(async (draft: string, pendingAttachments: Data[]) => {
    const created = await useSalesStore.getState().command("create_conversation");
    if (!created?.id || useSalesStore.getState().conversation_id !== created.id) {
      setText(draft);
      setAttachments(pendingAttachments);
      return;
    }
    setNewConversation(false);
    const previousId = useSalesStore.getState().messages.at(-1)?.id;
    const sent = await useSalesStore.getState().send(draft, pendingAttachments, false);
    if (sent && useSalesStore.getState().conversation_id === created.id) openScanFromReply(previousId);
    if (!sent) {
      setText((current) => current ? `${draft}\n${current}` : draft);
      setAttachments((current) => current.length ? current : pendingAttachments);
    }
  }, [openScanFromReply]);
  useEffect(() => {
    if (pathname !== "/painel/assistente-ia" || !restaurant || sales.restaurant_id !== restaurant || useSalesStore.getState().loading) return;

    const url = new URL(window.location.href);
    const draft = url.searchParams.get("draft")?.trim();
    if (!draft) return;
    const token = url.searchParams.get("send");
    let autoSend = false;
    try {
      autoSend = !!token && sessionStorage.getItem("imenu:assistant-auto-send") === JSON.stringify([restaurant, draft, token]);
    } catch { /* Storage unavailable: preserve a manual draft. */ }
    const current = useSalesStore.getState();
    if (autoSend && (current.busy || current.acting || (current.running && current.running.mode !== "batch"))) return;
    if (autoSend) {
      try { sessionStorage.removeItem("imenu:assistant-auto-send"); }
      catch { autoSend = false; }
    }

    setNewConversation(true);
    setAttachments([]);
    setSelectedReportId("");
    setOpportunity(null);
    setLocalError("");
    sales.clearError();
    const initialText = draft.slice(0, 8000);
    setText(autoSend ? "" : initialText);
    url.searchParams.delete("draft");
    url.searchParams.delete("send");
    window.history.replaceState(null, "", url);
    if (autoSend) void sendNewConversation(initialText, []);
  }, [pathname, restaurant, sales.restaurant_id, sales.loading, sales.conversation_id, sales.clearError, sales.busy, sales.acting, sales.running, sendNewConversation]);

  const visibleReportId = isAnalysis && modeReady && plus !== null && !sales.loading &&
    sales.restaurant_id === restaurant && selectedReport?.result?.report?.status === "complete" &&
    selectedReport?.status === "completed" && !(analysisChatOpen && !wideAnalysis)
    ? selectedReport.id as string : null;
  useEffect(() => {
    if (!restaurant || !visibleReportId) return;
    let recorded = false;
    let disposed = false;
    const capture = () => {
      if (disposed || recorded || document.visibilityState !== "visible") return;
      recorded = true;
      void recordAnalysisView(restaurant, visibleReportId).catch(() => { recorded = false; });
    };
    capture();
    document.addEventListener("visibilitychange", capture);
    return () => {
      disposed = true;
      document.removeEventListener("visibilitychange", capture);
    };
  }, [restaurant, visibleReportId]);

  const locked = plus !== true;
  const freeApply = !isAnalysis && locked && sales.access?.free_applications_remaining === 1;
  const applyLocked = locked && !freeApply;
  const actionById = new Map(sales.actions.map((action) => [action.id, action]));
  const freeLimitReached = !isAnalysis && sales.access && plus === false && (sales.upgradeRequired || Number(sales.access.tokens_remaining) <= 0);
  const openLockedApply = (ids: string[] = []) => {
    const actionIds = [...new Set(ids.filter(Boolean))];
    if (restaurant && actionIds.length) {
      capturePosthogLightweight(
        "ia_apply_blocked_clicked",
        restaurant,
        {
          surface: isAnalysis ? "vendas-ia" : "assistente-ia",
          apply_type: actionIds.length > 1 ? "batch" : "single",
          action_count: actionIds.length,
          action_ids: actionIds.join(","),
          conversation_id: sales.conversation_id || null,
          analysis_id: isAnalysis ? selectedReport?.id || null : null,
          blocked_reason: "ia_plus_required",
        },
      );
    }
    openPlus(isAnalysis
      ? "Para aplicar as recomendações do Vendas IA, assine o iMenu Plus."
      : "Para aplicar mais recomendações do Assistente IA, assine o iMenu Plus.");
  };
  useEffect(() => {
    if (sales.upgradeRequired) {
      if (isAnalysis) openPlus("O Vendas IA requer uma assinatura ativa do iMenu Plus.");
      else scrollChat("end");
    }
  }, [sales.upgradeRequired, isAnalysis, openPlus, scrollChat]);
  async function send() {
    if (isAnalysis && locked) { setPlusModal("checkout"); return; }
    if (!text.trim() || disabled || uploading || conversationLimit) return;
    const draft = text.trim(),
      pendingAttachments = attachments;
    setText("");
    setAttachments([]);
    if (!isAnalysis && newConversation) {
      await sendNewConversation(draft, pendingAttachments);
      return;
    }
    const previousId = sales.messages.at(-1)?.id;
    const sentConversation = sales.conversation_id;
    const sent = await sales.send(
      draft,
      pendingAttachments,
      false,
      isAnalysis && selectedReport
        ? { report_id: selectedReport.id, opportunity_id: opportunity?.id }
        : {},
    );
    if (sent && !isAnalysis && useSalesStore.getState().conversation_id === sentConversation) openScanFromReply(previousId);
    if (!sent) {
      setText((current) => current ? `${draft}\n${current}` : draft);
      setAttachments((current) => current.length ? current : pendingAttachments);
    }
  }
  const canAttach = !disabled && !uploading && !conversationLimit && attachments.length < 3;
  const canDrop = !isAnalysis && canAttach && !modal && !plusModal && !scan?.open;
  function resetFileDrag() {
    dragDepth.current = 0;
    setDraggingFiles(false);
  }
  async function upload(files: FileList | null) {
    if (!files?.length || !canAttach) return;
    setUploading(true);
    setLocalError("");
    try {
      const added: Data[] = [];
      for (const f of [...files].slice(0, 3 - attachments.length))
        added.push(await sales.upload(f));
      setAttachments((a) => [...a, ...added]);
    } catch (e) {
      setLocalError((e as Error).message);
    } finally {
      setUploading(false);
      if (file.current) file.current.value = "";
    }
  }
  const onAction = (command: string, ids: string[], operationIndex?: number) => {
      if (isAnalysis && locked) {
        if (command === "apply") openLockedApply(ids);
        else openPlus("Esse recurso do Vendas IA exige uma assinatura do iMenu Plus.");
        return;
      }
      if (!isAnalysis && applyLocked && command === "apply") { openLockedApply(ids); return; }
      void sales.command(command, { ids, ...(operationIndex === undefined ? {} : { operation_index: operationIndex }) });
    },
    selectedBatchActions = sales.actions.filter((action) =>
      selectedBatchIds.includes(action.id),
    ),
    batchIsImagePreviews =
      selectedBatchActions.length > 0 &&
      selectedBatchActions.every((action) => !!action.image),
    batchIsImageGeneration =
      selectedBatchActions.length > 0 &&
      selectedBatchActions.every((action) => !!action.image_jobs?.length),
    batchActionLabel = batchIsImagePreviews
      ? "Publicar selecionadas"
      : batchIsImageGeneration
        ? "Gerar imagens"
        : "Aplicar selecionadas",
    batchActionCount = batchIsImageGeneration
      ? selectedBatchActions.reduce(
          (total, action) => total + (action.image_jobs?.length || 0),
          0,
        )
      : selectedBatchIds.length;
  const openAnalysisChat = () => {
    if (locked) { openPlus("Para conversar sobre sua análise de vendas, assine o iMenu Plus."); return; }
    focusChat.current = true;
    setAnalysisChatOpen(true);
  };
  const closeAnalysisChat = () => {
    focusChat.current = false;
    setAnalysisChatOpen(false);
  };
  const chatConversations = sales.conversations.filter((c) => c.kind === "chat");
  const startNewConversation = () => {
    setNewConversation(true);
    setText("");
    setAttachments([]);
    setSelectedReportId("");
    setOpportunity(null);
    setLocalError("");
    sales.clearError();
    input.current?.focus();
  };
  const changeConversation = (conversationId: string) => {
    if (!conversationId) {
      startNewConversation();
      return;
    }
    setNewConversation(false);
    setSelectedReportId("");
    setOpportunity(null);
    void sales.load(restaurant, conversationId);
  };
  const conversationPicker = (
    <>
      <div className="w-full min-w-0 md:hidden">
        <Dropdown
          custom
          aria-label="Conversa"
          value={newConversation ? "" : sales.conversation_id || ""}
          disabled={disabled}
          options={[
            ...(newConversation ? [{ value: "", label: "Nova conversa" }] : []),
            ...chatConversations.map((c) => ({ value: c.id, label: c.title })),
          ]}
          onChange={(e) => changeConversation(e.target.value)}
          className="w-full min-w-0"
        />
      </div>
      <select
        aria-label="Conversa"
        value={newConversation ? "" : sales.conversation_id || ""}
        disabled={disabled}
        onChange={(e) => changeConversation(e.target.value)}
        className="hidden max-w-[170px] cursor-pointer rounded-[8px] border panel-control-border border-[var(--panel-border)] bg-[var(--panel-surface)] p-2 text-sm panel-type-sm outline-none focus-visible:border-[var(--panel-action)] disabled:cursor-not-allowed md:block lg:hidden"
      >
        {newConversation && <option value="">Nova conversa</option>}
        {chatConversations.map((c) => (
          <option key={c.id} value={c.id}>
            {c.title}
          </option>
        ))}
      </select>
    </>
  );
  const messageList = (
    <>
              {threadMessages.filter((m) => !(m.role === "assistant" && m.cards.some((card) => card.type === "quota_notice" && card.quota === "free"))).map((m) => {
                const parts =
                    m.role === "assistant"
                      ? splitMessageParts(m.content)
                      : [{ type: "text" as const, content: m.content }],
                  quotaNotice = m.role === "assistant" && m.cards.some((card) => card.type === "quota_notice"),
                  panelTabs = m.cards
                    .filter(
                      (card) =>
                        card.type === "panel_tab" && isPanelTabKey(card.tab),
                    )
                    .map((card) => card.tab as PanelTabKey),
                  placed = new Set<string>(
                    panelTabs
                      .filter((tab) =>
                        m.content.toLowerCase().includes(`[[tab:${tab}]]`),
                      )
                      .map((tab) => `tab:${tab}`),
                  ),
                  nestedGenerated = new Set<string>(m.cards.flatMap((card) =>
                    card.type === "action" ? actionById.get(card.id)?.generated_actions || [] : [],
                  )),
                  pendingIds = m.cards
                    .filter((card) => card.type === "action")
                    .map((card) => card.id)
                    .filter((id) =>
                      sales.actions.some(
                        (action) =>
                          action.id === id && action.status === "pending",
                      ),
                    ),
                  rejectableIds = [...new Set<string>(m.cards.filter(card => card.type === "action").flatMap(card => [card.id, ...(actionById.get(card.id)?.generated_actions || [])]))]
                    .filter(id => ["pending", "failed", "conflict"].includes(actionById.get(id)?.status || "")),
                  nestedReviewBatches = hasNestedReviewBatches([...new Set(m.cards.filter(card => card.type === "action").map(card => card.id))].map(id => actionById.get(id)));
                return (
                  <article
                    key={m.id}
                    ref={
                      m.id === sales.messages[sales.messages.length - 1]?.id
                        ? lastMessage
                        : undefined
                    }
                    className={
                      m.role === "user"
                        ? "ml-auto max-w-[85%] md:max-w-[75%]"
                        : "min-w-0"
                    }
                  >
                    <div
                      className={
                        m.role === "user"
                          ? "rounded-[18px] bg-[#e9e9e9] px-4 py-2.5"
                          : "flex items-start gap-3"
                      }
                    >
                      {m.role === "assistant" && (
                        <div
                          aria-hidden="true"
                          className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-[var(--panel-tint)] text-[var(--panel-accent-text)]"
                        >
                          <PanelIcon icon={Sparkles} iconSize={14} />
                        </div>
                      )}
                      <div className="min-w-0 flex-1">
                    {parts.map((part, i) => {
                      if (part.type === "text")
                        return quotaNotice ? (
                          <AssistantQuotaReply
                            key={`quota-${i}`}
                            message={part.content}
                            access={sales.access}
                            onBuyCredits={() => setModal("buy_tokens")}
                            onSubscribe={plus ? undefined : () => setPlusModal("checkout")}
                          />
                        ) : (
                          <SalesMarkdown
                            key={`text-${i}`}
                            content={part.content}
                            panelTabs={panelTabs}
                            mobileCompact={!isAnalysis}
                          />
                        );
                      if (part.type === "action") {
                        const action = actionById.get(part.id),
                          marker = `action:${part.id}`;
                        const imageCard = m.cards.find(card => card.id === part.id && (card.type === "image_pending" || card.type === "image_failed"));
                        if (imageCard && !placed.has(marker)) {
                          placed.add(marker);
                          return <PendingImageCard key={marker} card={imageCard} />;
                        }
                        if (!action || placed.has(marker) || nestedGenerated.has(action.id)) return null;
                        placed.add(marker);
                        return (
                          <ActionCard
                            key={marker}
                            action={action}
                            generatedActions={(action.generated_actions || [])
                              .map((id: string) => actionById.get(id))
                              .filter((generated): generated is Action => !!generated)}
                            refs={sales.references}
                            disabled={disabled}
                            onAction={onAction}
                            locked={applyLocked}
                            freeApply={freeApply}
                            lockedLabel={!isAnalysis ? "Aplicar com iMenu Plus" : undefined}
                            onUpgrade={openLockedApply}
                          />
                        );
                      }
                      const marker = `card:${part.cardType}`,
                            card = m.cards.find(
                              (c) => c.type === part.cardType,
                            );
                      if (!card || placed.has(marker)) return null;
                      placed.add(marker);
                      return <DataCard key={marker} card={card} />;
                    })}
                    {m.attachments?.map((a) => (
                      <a
                        key={a.id}
                        href={a.url}
                        target="_blank"
                        rel="noreferrer"
                        className="mt-2 flex items-center gap-2 text-xs panel-type-xs underline"
                      >
                        {a.mime.startsWith("image/") && (
                          <Image
                            src={a.url}
                            alt={a.name}
                            width={56}
                            height={56}
                            unoptimized
                            className="rounded-lg panel-radius-card"
                          />
                        )}
                        {a.name}
                      </a>
                    ))}
                    {m.cards.map((card, i) => {
                      if (card.type === "quota_notice") return null;
                      const marker =
                        card.type === "action" || card.type === "image_pending" || card.type === "image_failed"
                          ? `action:${card.id}`
                          : card.type === "panel_tab"
                            ? `tab:${card.tab}`
                            : `card:${card.type}`;
                      if (placed.has(marker)) return null;
                      if (card.type === "image_pending" || card.type === "image_failed")
                        return <PendingImageCard key={marker} card={card} />;
                      const action =
                        card.type === "action"
                          ? sales.actions.find((a) => a.id === card.id)
                          : null;
                      if (action && !nestedGenerated.has(action.id))
                        return (
                          <ActionCard
                            key={i}
                            action={action}
                            generatedActions={(action.generated_actions || [])
                              .map((id: string) => actionById.get(id))
                              .filter((generated): generated is Action => !!generated)}
                            refs={sales.references}
                            disabled={disabled}
                            onAction={onAction}
                            locked={applyLocked}
                            freeApply={freeApply}
                            lockedLabel={!isAnalysis ? "Aplicar com iMenu Plus" : undefined}
                            onUpgrade={openLockedApply}
                          />
                        );
                      if (card.type === "panel_tab")
                        return isPanelTabKey(card.tab) ? (
                          <PanelTabCard key={i} tab={card.tab} />
                        ) : null;
                      if (card.type === "menu_scan" && !isAnalysis) {
                        const cached = conversationScans.find(scan => scan.messageId === m.id && scan.reviewReady);
                        const scanDisabled = disabled || scanPreparing || Boolean(scan);
                        return <div key={i} className="mt-3 flex flex-wrap items-center gap-2">
                          <Button variant="primary" loading={scanPreparing} disabled={scanDisabled} leftIcon={<PanelIcon icon={ScanLine} />}
                            onClick={() => cached ? setScans(current => current.map(scan => scan.key === cached.key ? { ...scan, open: true } : scan)) : void openMenuScan(card, m.id)}>
                            {cached ? "Abrir scan" : "Scanear Cardápio"}
                          </Button>
                          {cached && <Button variant="secondary" disabled={scanDisabled} onClick={() => void openMenuScan(card, m.id)}>Scanear novamente</Button>}
                        </div>;
                      }
                      if (card.type === "sales_analysis_cta")
                        return <SalesAnalysisSuggestionCard key={i} />;
                      if (card.type === "image_limit")
                        return <div key={i} className="mt-3 flex flex-wrap items-center gap-2">
                          {plus
                            ? <Button variant="secondary" onClick={() => setModal("buy_tokens")}>Comprar tokens</Button>
                            : <Button variant="primary" leftIcon={<PanelIcon icon={Crown} aria-hidden="true" />} onClick={() => setPlusModal("checkout")}>iMenu Plus</Button>}
                          {plus && <SupportWhatsappBadge />}
                        </div>;
                      return card.type !== "action" ? (
                        <DataCard key={i} card={card} />
                      ) : null;
                    })}
                    {!nestedReviewBatches && (pendingIds.length > 1 || rejectableIds.length > 1) && (
                      <div className="flex flex-wrap items-center gap-2">
                      {pendingIds.length > 1 && <Tooltip
                        text={locked ? IA_PLUS_FEATURE_MESSAGE : ""}
                        parentClassName="!inline-block"
                      >
                        <Button
                          disabled={!locked && disabled}
                          onClick={() => {
                            if (locked) {
                              openLockedApply(pendingIds);
                              return;
                            }
                            setBatchIds(pendingIds);
                            setSelectedBatchIds(pendingIds);
                            setModal("batch");
                          }}
                         rightIcon={locked && <PanelIcon icon={Lock} iconSize={14} aria-hidden="true" />}>
                          Revisar e aplicar todos ({pendingIds.length})

                        </Button>
                      </Tooltip>}
                      {rejectableIds.length > 1 && <Button
                        type="button"
                        variant="secondary"
                        disabled={disabled}
                        onClick={() => onAction("reject", rejectableIds)}
                      >Rejeitar todos ({rejectableIds.length})</Button>}
                      </div>
                    )}
                      </div>
                    </div>
                  </article>
                );
              })}
              {(sales.acting || (!imagePreviewsPending && (sales.busy || sales.running))) && !analysisRunning && (
                <p
                  role="status"
                  className="flex animate-pulse items-center gap-2 py-3 text-sm panel-type-sm text-gray-500 panel-text-secondary"
                >
                  <PanelIcon icon={Sparkles} iconSize={16} />
                  {sales.status || "Processamento em andamento…"}
                </p>
              )}
              <div ref={end} />
    </>
  );
  const noticeMessage = localError || (sales.error === conversationLimit ? null : sales.error);
  const notice = (
    <>
          {noticeMessage && (
            <div
              role="alert"
              className="mx-4 mb-2 flex items-start justify-between gap-2 rounded-lg panel-radius-card bg-red-50 p-3 text-sm panel-type-sm text-red-700"
            >
              <ErrorNoticeContent message={noticeMessage} access={sales.access} onBuyCredits={() => setModal("buy_tokens")} />
              <button
                aria-label="Fechar aviso"
                className="flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded-[8px] transition-colors hover:bg-red-100"
                onClick={() => {
                  setLocalError("");
                  sales.clearError();
                }}
              >
                <PanelIcon icon={X} iconSize={16} />
              </button>
            </div>
          )}

    </>
  );
  const composer = (
          <div className={isAnalysis ? "border-t border-[var(--panel-border)] bg-[var(--panel-surface)] p-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))]" : "bg-[var(--panel-surface)] px-4 pt-4 pb-[calc(1.5rem+env(safe-area-inset-bottom))] md:px-8 md:pb-4"}>
            <div className="mx-auto max-w-3xl">
              {isAnalysis && opportunity && (
                <div className="mb-2 flex items-center justify-between gap-2 rounded-[8px] bg-[var(--panel-tint)] px-3 py-2 text-xs panel-type-xs text-[var(--panel-accent-text)]">
                  <span className="truncate">Sobre: {opportunity.title}</span>
                  <button
                    aria-label="Remover contexto da oportunidade"
                    onClick={() => setOpportunity(null)}
                    className="p-1"
                  >
                    <PanelIcon icon={X} iconSize={14} />
                  </button>
                </div>
              )}
              {(attachments.length > 0 || uploading) && (
                <div className="mb-2 flex flex-wrap items-center gap-2">
                  {attachments.map((a) => (
                    <span
                      key={a.id}
                      className="flex items-center gap-2 rounded-lg panel-radius-card bg-gray-100 panel-bg-soft px-2 py-1 text-xs panel-type-xs"
                    >
                      {a.name}
                      <button
                        aria-label={`Remover ${a.name}`}
                        className="flex h-6 w-6 cursor-pointer items-center justify-center rounded-[8px] text-gray-500 panel-text-secondary transition-colors hover:bg-gray-200 hover:text-gray-900"
                        onClick={() =>
                          setAttachments(
                            attachments.filter((x) => x.id !== a.id),
                          )
                        }
                      >
                        <PanelIcon icon={X} iconSize={12} />
                      </button>
                    </span>
                  ))}
                  {uploading && (
                    <p role="status" className="flex h-8 items-center text-xs panel-type-xs text-gray-500 panel-text-secondary">
                      Enviando anexo…
                    </p>
                  )}
                </div>
              )}
              <div className="rounded-[16px] border panel-control-border border-[var(--panel-border)] bg-[var(--panel-surface)] p-2">
                <input
                  ref={file}
                  type="file"
                  multiple
                  accept="image/jpeg,image/png,image/webp,application/pdf,.txt,.csv,.md"
                  onChange={(e) => void upload(e.target.files)}
                  className="hidden"
                />
                <div className="flex items-end gap-1">
                  <button
                    aria-label="Anexar arquivo"
                    disabled={uploading || disabled || attachments.length >= 3}
                    onClick={() => file.current?.click()}
                    className="flex h-9 w-9 shrink-0 cursor-pointer items-center justify-center rounded-[8px] text-gray-500 panel-text-secondary transition-colors hover:bg-gray-100 hover:text-gray-900 disabled:cursor-not-allowed disabled:opacity-40"
                  >
                    <PanelIcon icon={Paperclip} iconSize={19} />
                  </button>
                  <textarea
                    ref={input}
                    aria-label="Mensagem para IA Vendas"
                    value={text}
                    maxLength={8000}
                    rows={1}
                    onChange={(e) => setText(e.target.value)}
                    onKeyDown={(e) => {
                      if (
                        e.key === "Enter" &&
                        !e.shiftKey &&
                        !e.nativeEvent.isComposing
                      ) {
                        e.preventDefault();
                        void send();
                      }
                    }}
                    placeholder={
                      isAnalysis
                        ? "Pergunte sobre esta análise…"
                        : "O que podemos melhorar no seu restaurante?"
                    }
                    style={{ outline: "none" }}
                    className="max-h-40 min-h-10 min-w-0 flex-1 resize-none overflow-y-auto bg-transparent px-2 py-2.5 text-sm panel-type-sm"
                  />
                  <Button
                    aria-label="Enviar mensagem"
                    disabled={!text.trim() || disabled || uploading}
                    onClick={() => void send()}
                    className="h-10 min-h-10 w-10 shrink-0 !px-0 !py-0"
                   iconOnly leftIcon={<PanelIcon icon={Send} />}>

                  </Button>
                </div>
              </div>
            </div>
          </div>
  );
  const contextualChat = (
    <div className="relative flex h-full min-h-0 flex-col" aria-label="Conversa sobre a análise">
      <header className="flex shrink-0 items-start gap-3 border-b border-[var(--panel-border)] px-4 py-3">
        <span className="flex size-10 shrink-0 items-center justify-center rounded-[8px] bg-[var(--panel-tint)] text-[var(--panel-accent-text)]"><PanelIcon icon={MessageSquare} iconSize={20} aria-hidden="true" /></span>
        <div className="min-w-0 flex-1 self-center">
          <h2 className="text-base font-medium text-[var(--panel-text)] !p-0">Conversar sobre a análise</h2>
          <p className="mt-0.5 break-words text-xs text-[var(--panel-muted)]">{opportunity ? opportunity.title : "Pergunte sobre suas oportunidades de venda"}</p>
        </div>
        <button type="button" aria-label="Fechar conversa da análise" onClick={closeAnalysisChat}
          className="flex h-10 w-10 shrink-0 cursor-pointer items-center justify-center rounded-[8px] text-[var(--panel-muted)] transition-colors hover:bg-[var(--panel-background)] hover:text-[var(--panel-text)] focus-visible:outline-2 focus-visible:outline-[var(--panel-action)]">
          <PanelIcon icon={X} iconSize={18} />
        </button>
      </header>
      <div ref={chatScroll} className="min-h-0 flex-1 space-y-5 overflow-y-auto p-4" aria-label="Respostas contextuais">
        {sales.has_more && <Button variant="secondary" disabled={sales.loading} onClick={() => void sales.load(restaurant, sales.conversation_id || undefined, true)}>Conversas anteriores</Button>}
        {!threadMessages.length && <div className="py-6">
          <h3 className="!text-sm">{opportunity ? "Vamos entender esta oportunidade" : "Converse sobre seu relatório"}</h3>
          <p className="mt-2 text-sm panel-type-sm leading-6 text-[var(--panel-muted)]">{opportunity ? "Tire dúvidas sobre as evidências ou as mudanças propostas." : "As respostas ficam aqui, junto da análise que você está consultando."}</p>
          <div className="mt-4 flex flex-col items-start gap-2">
            {(opportunity ? ["Por que priorizar isso?", "Como aplicar essa mudança?"] : selectedReport ? ["Qual é a prioridade?", "Explique a estimativa"] : ["Como funciona a análise?", "O que será analisado?"]).map((question) => <Button key={question} variant="secondary" className="text-left" disabled={disabled} onClick={() => {
              setText(question);
              openAnalysisChat();
              input.current?.focus();
            }} rightIcon={<PanelIcon icon={ArrowUpRight} />}>{question}</Button>)}
          </div>
        </div>}
        {messageList}
      </div>
      {notice}
      {composer}
    </div>
  );
  return (
    <div
      className={
        isAnalysis
          ? "h-full max-h-full min-h-0 w-full overflow-hidden"
          : "absolute inset-x-0 top-0 h-[calc(100dvh-64px)] max-h-[calc(100dvh-64px)] min-h-0 w-full !max-w-none overflow-hidden bg-[var(--panel-surface)] md:h-dvh md:max-h-dvh"
      }
    >
      <div className="flex h-full max-h-full min-h-0 overflow-hidden">
        {!isAnalysis && (
          <aside className="hidden min-h-0 w-56 shrink-0 flex-col border-r border-[var(--panel-border)] bg-[var(--panel-background)] p-3 lg:flex">
            <div className="flex min-h-0 flex-1 flex-col">
              <Button
                variant="secondary"
                disabled={disabled}
                onClick={startNewConversation}
               leftIcon={<PanelIcon icon={SquarePen} />}>

                Nova conversa
              </Button>
              <nav
                aria-label="Conversas"
                className="mt-2 flex-1 space-y-1 overflow-y-auto"
              >
                {sales.conversations
                  .filter((c) => c.kind === "chat")
                  .map((c) => (
                    <div
                      key={c.id}
                      className={`group flex items-center rounded-[8px] ${!newConversation && c.id === sales.conversation_id ? "bg-[var(--panel-tint)] text-[var(--panel-accent-text)]" : "text-gray-600 panel-text-secondary hover:bg-[var(--panel-tint)] hover:text-[var(--panel-accent-text)]"}`}
                    >
                      <button
                        disabled={disabled}
                        aria-current={
                          !newConversation && c.id === sales.conversation_id ? "page" : undefined
                        }
                        onClick={() => changeConversation(c.id)}
                        className="min-w-0 flex-1 cursor-pointer truncate p-3 text-left text-sm panel-type-sm min-[1920px]:text-base disabled:cursor-not-allowed"
                      >
                        {c.title}
                      </button>
                      <div className="hidden pr-2 group-hover:flex">
                        <button
                          title="Renomear"
                          aria-label={`Renomear ${c.title}`}
                          disabled={disabled}
                          onClick={() => {
                            setRenameConversationId(c.id);
                            setRenameTitle(c.title);
                            setModal("rename");
                          }}
                          className="flex h-8 w-8 cursor-pointer items-center justify-center rounded-[8px] text-gray-500 panel-text-secondary transition-colors hover:bg-black/5 hover:text-gray-900 disabled:cursor-not-allowed disabled:opacity-40"
                        >
                          <PanelIcon icon={Pencil} iconSize={12} />
                        </button>
                        <button
                          title="Arquivar"
                          aria-label={`Arquivar ${c.title}`}
                          disabled={disabled}
                          onClick={() =>
                            void sales.command("archive_conversation", {
                              conversation_id: c.id,
                            })
                          }
                          className="flex h-8 w-8 cursor-pointer items-center justify-center rounded-[8px] text-gray-500 panel-text-secondary transition-colors hover:bg-black/5 hover:text-gray-900 disabled:cursor-not-allowed disabled:opacity-40"
                        >
                          <PanelIcon icon={Archive} iconSize={12} />
                        </button>
                      </div>
                    </div>
                  ))}
              </nav>
              <div className="mt-3 shrink-0">
                <AiUsage
                  access={sales.usageAccess?.restaurant_id === restaurant ? sales.usageAccess.access : null}
                  onBuyTokens={() => setModal("buy_tokens")}
                />
              </div>
              {plus === false && (
                <Button className="mt-3 shrink-0" variant="primary" onClick={() => openPlus()} leftIcon={<PanelIcon icon={Crown} />}>iMenu Plus</Button>
              )}
            </div>
          </aside>
        )}
        <section
          className="relative flex h-full max-h-full min-h-0 min-w-0 flex-1 flex-col overflow-hidden"
          onDragEnter={(event) => {
            if (isAnalysis || !event.dataTransfer.types.includes("Files") || !event.currentTarget.contains(event.target as Node)) return;
            event.preventDefault();
            if (!canDrop) return;
            dragDepth.current += 1;
            setDraggingFiles(true);
          }}
          onDragOver={(event) => {
            if (isAnalysis || !event.dataTransfer.types.includes("Files") || !event.currentTarget.contains(event.target as Node)) return;
            event.preventDefault();
            event.dataTransfer.dropEffect = canDrop ? "copy" : "none";
          }}
          onDragLeave={() => {
            if (dragDepth.current > 0 && --dragDepth.current === 0) setDraggingFiles(false);
          }}
          onDrop={(event) => {
            if (isAnalysis || !event.dataTransfer.types.includes("Files") || !event.currentTarget.contains(event.target as Node)) return;
            event.preventDefault();
            resetFileDrag();
            if (canDrop) void upload(event.dataTransfer.files);
          }}
          onDragEnd={resetFileDrag}
        >
          {canDrop && draggingFiles && (
            <div className="pointer-events-none absolute inset-3 z-20 flex flex-col items-center justify-center gap-3 rounded-[10px] border-2 border-dashed border-[var(--panel-action)] bg-[var(--panel-surface)] px-6 text-center" role="status">
              <span className="flex h-12 w-12 items-center justify-center rounded-[10px] bg-[var(--panel-tint)] text-[var(--panel-accent-text)]">
                <PanelIcon icon={Paperclip} iconSize={24} aria-hidden="true" />
              </span>
              <div>
                <p className="text-base panel-type-base font-semibold panel-weight-medium text-[var(--panel-text)]">Solte seus arquivos aqui</p>
                <p className="mt-1 text-sm panel-type-sm text-[var(--panel-muted)]">Imagens, PDF ou arquivos de texto · Até 3 anexos por mensagem</p>
              </div>
            </div>
          )}
          {isAnalysis ? (
            <div className="relative flex min-h-0 flex-1 overflow-hidden" data-analysis-workspace>
              <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden" inert={analysisChatOpen && !wideAnalysis}>
                <div ref={analysisExposureRef} className={`sales-analysis-default-shell min-h-0 flex-1 overflow-y-auto overscroll-y-contain bg-[var(--panel-background)] pb-20 ${selectedReport ? "px-3 pt-4 sm:px-7 sm:pt-7" : "px-7 pt-7"}`} aria-label="Relatório de análise">
                  {!analysisChatOpen && notice}
                  <AnalysisReport
                    locked={locked}
                    onUpgrade={(ids) => ids?.length ? openLockedApply(ids) : openPlus("Para acessar a análise e as recomendações do Vendas IA, assine o iMenu Plus.")}
                    analyses={sales.analyses}
                    selected={selectedReport}
                    actions={sales.actions}
                    refs={sales.references}
                    disabled={disabled}
                    loading={plus === null || !modeReady || (sales.loading && !sales.analyses.length && !requestingAnalysis)}
                    generating={analysisRunning || requestingAnalysis}
                    latestFinishedAt={sales.analysisSnapshot?.restaurantId === restaurant ? sales.analysisSnapshot?.finishedAt : null}
                    requestable={sales.analysis_requestable === true}
                    readiness={sales.analysis_readiness}
                    onOpenMenu={() => router.push("/painel/cardapio")}
                    requestedAt={sales.analysis_requested_at}
                    onRequest={() => {
                      if (requestingAnalysis) return;
                      setRequestingAnalysis(true);
                      void sales.command("request_analysis").then((result) => {
                        if (result?.requested) setSelectedReportId("");
                      }).finally(() => setRequestingAnalysis(false));
                    }}
                    activeOpportunityId={opportunity?.id}
                    onHistory={() => setModal("history")}
                    onChat={() => {
                      setOpportunity(null);
                      openAnalysisChat();
                    }}
                    onSelect={(id) => {
                      setSelectedReportId(id);
                      setOpportunity(null);
                      setText("");
                    }}
                    onAction={onAction}
                    onBatch={(ids) => {
                      if (locked) { openPlus("Para aplicar as recomendações em lote do Vendas IA, assine o iMenu Plus."); return; }
                      setBatchIds(ids);
                      setSelectedBatchIds(ids);
                      setModal("batch");
                    }}
                    onDiscuss={(item) => {
                      if (locked) { openPlus("Para conversar sobre esta oportunidade de vendas, assine o iMenu Plus."); return; }
                      setOpportunity(item);
                      openAnalysisChat();
                    }}
                  />
                </div>
              </div>
              {wideAnalysis && <aside role="dialog" aria-label="Conversa sobre a análise" aria-hidden={!analysisChatOpen} inert={!analysisChatOpen}
                className={`relative z-30 flex min-h-0 shrink-0 flex-col overflow-hidden bg-[var(--panel-surface)] transition-[width] duration-300 ease-out motion-reduce:transition-none ${analysisChatOpen ? "w-[360px] border-l border-[var(--panel-border)] 2xl:w-[380px]" : "pointer-events-none w-0"}`}>
                <div className="flex h-full min-h-0 w-[360px] flex-col 2xl:w-[380px]">{contextualChat}</div>
              </aside>}
              {!wideAnalysis && <Modal open={analysisChatOpen} onClose={closeAnalysisChat} height="85dvh" fixedHeight className="[&>[data-ui=modal-close]]:!hidden [&>.panel-modal-body]:!flex [&>.panel-modal-body]:!min-h-0 [&>.panel-modal-body]:!flex-1 [&>.panel-modal-body]:!p-0 max-sm:!fixed max-sm:!inset-0 max-sm:!h-dvh max-sm:!max-h-none max-sm:!rounded-none max-sm:!border-0 max-sm:!max-w-none">
                {contextualChat}
              </Modal>}
            </div>
          ) : (
            <>
          <div className="flex min-w-0 items-center gap-2 overflow-x-auto border-b border-[var(--panel-border)] bg-[var(--panel-surface)] px-4 py-3 md:overflow-visible">
            <div className="min-w-[130px] flex-1 md:flex-none">
              <h2 className="hidden truncate text-sm panel-type-sm font-medium lg:block">
                {newConversation ? "Nova conversa" : conversation?.title || "Carregando…"}
              </h2>
              {conversationPicker}
            </div>
            <div className="ml-auto flex shrink-0 gap-2">
              {plus === false && (
                <span className="hidden md:inline-flex lg:hidden">
                  <Button variant="primary" onClick={() => openPlus()} leftIcon={<PanelIcon icon={Crown} />}>iMenu Plus</Button>
                </span>
              )}
              <Button
                variant="secondary"
                className="lg:hidden"
                aria-label="Nova conversa"
                disabled={disabled}
                onClick={startNewConversation}
               iconOnly leftIcon={<PanelIcon icon={SquarePen} />}>

              </Button>
              <Button
                variant="secondary"
                aria-label="Histórico de ações"
                title="Histórico de ações"
                onClick={() => setModal("history")}
               iconOnly leftIcon={<PanelIcon icon={History} />}>

              </Button>
            </div>
          </div>
          <div ref={chatScroll} className="min-h-0 flex-1 overflow-y-auto px-4 py-5 md:px-8">
            {!modeReady || (sales.loading && !sales.messages.length) ? (
              <div className="flex h-full items-center justify-center">
                <Loader />
              </div>
            ) : null}
            {modeReady && !isAnalysis && !newConversation && sales.has_more && (
              <div className="mb-5 text-center">
                <Button
                  variant="secondary"
                  disabled={sales.loading}
                  onClick={() =>
                    void sales.load(
                      restaurant,
                      sales.conversation_id || undefined,
                      true,
                    )
                  }
                >
                  Mensagens anteriores
                </Button>
              </div>
            )}
            {modeReady && !isAnalysis && !threadMessages.length && !sales.loading && (
              <div className="mx-auto flex max-w-3xl flex-col items-center py-3 text-center sm:py-5">
                <Image
                  src="/images/ia-assistant-mascot.webp"
                  alt="Mascote do Assistente IA"
                  width={1448}
                  height={1086}
                  priority
                  unoptimized
                  className="h-44 w-auto object-contain sm:h-48"
                />
                <h2 className="mt-1 text-xl panel-type-xl font-semibold panel-weight-medium text-gray-950">
                  Seu assistente para melhorar o iMenu
                </h2>
                <div className="mt-2 flex max-w-2xl flex-wrap items-center justify-center gap-1.5 text-sm panel-type-sm leading-5 text-gray-500 panel-text-secondary">
                  <span>Me dê instruções para</span>
                  <span className="rounded-full border panel-control-border border-[#ffd4c2] bg-[#fff0e9] px-2.5 py-1 font-semibold panel-weight-medium text-[#c93600]">
                    modificar seu cardápio
                  </span>
                  <span className="rounded-full border panel-control-border border-[#ffd4c2] bg-[#fff0e9] px-2.5 py-1 font-semibold panel-weight-medium text-[#c93600]">
                    ajustar configurações do iMenu
                  </span>
                  <span className="rounded-full border panel-control-border border-[#ffd4c2] bg-[#fff0e9] px-2.5 py-1 font-semibold panel-weight-medium text-[#c93600]">
                    melhorar imagens
                  </span>
                  <span>e muito mais.</span>
                </div>
                <p className="mt-4 w-full text-left text-sm panel-type-sm font-semibold panel-weight-medium text-gray-900 panel-text-primary">
                  O que posso fazer por você
                </p>
                <div className="mt-2 grid w-full gap-2 text-left sm:grid-cols-2">
                  {[
                    {
                      title: "Melhorar imagens",
                      prompt: "Melhore as imagens dos meus produtos",
                      icon: ImageIcon,
                    },
                    {
                      title: "Editar itens",
                      prompt: "Revise meus itens e melhore meu cardápio",
                      icon: Utensils,
                    },
                    {
                      title: "Criar promoção",
                      prompt: "Crie uma promoção",
                      icon: BadgePercent,
                    },
                    {
                      title: "Ajustar configurações",
                      prompt: "Ajuste meus upsells",
                      icon: Sparkles,
                    },
                  ].map(({ title, prompt, icon: Icon }) => (
                    <button
                      key={title}
                      type="button"
                      className="group cursor-pointer rounded-[10px] border panel-control-border border-[var(--panel-border)] bg-white p-3 text-left transition-[background-color,border-color,transform] hover:border-[#f1bda8] hover:bg-[#fffaf8] active:translate-y-px focus-visible:outline-2 focus-visible:outline-[#626973] focus-visible:outline-offset-[2px]"
                      onClick={() => {
                        setText(prompt);
                        input.current?.focus();
                      }}
                    >
                      <div className="flex items-center gap-2.5">
                        <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-[8px] bg-[var(--panel-tint)] text-[var(--panel-accent-text)]">
                          <PanelIcon icon={Icon} iconSize={17} aria-hidden="true" />
                        </span>
                        <h3 className="min-w-0 flex-1 text-sm panel-type-sm font-semibold panel-weight-medium text-gray-900 panel-text-primary">
                          {title}
                        </h3>
                        <PanelIcon icon={ArrowUpRight} iconSize={14} className="shrink-0 text-gray-400 transition-colors group-hover:text-[var(--panel-accent-text)]" aria-hidden="true" />
                      </div>
                      <p className="mt-2 text-xs panel-type-xs leading-5 text-gray-500 panel-text-secondary">
                        <span className="font-semibold panel-weight-medium text-gray-700">Pedir à IA:</span>{" "}
                        “{prompt}”
                      </p>
                    </button>
                  ))}
                </div>
              </div>
            )}
            <div className="mx-auto max-w-3xl space-y-8 panel-section-spacing">
              {messageList}
              {freeLimitReached && <IaPlusLimitMessage
                onCheckout={() => setPlusModal("checkout")}
              />}
            </div>
          </div>
          {notice}
          {conversationLimit ? (
            <div className="border-t border-[var(--panel-border)] bg-[var(--panel-surface)] px-4 pt-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))] md:border-t-0 md:px-8 md:pt-4 md:pb-4">
              <div className="mx-auto max-w-3xl">
                <AssistantConversationLimitReply message={conversationLimit} onNewConversation={startNewConversation} />
              </div>
            </div>
          ) : composer}
            </>
          )}

        </section>
      </div>
      {conversationScans.map(scan => (
        <ScanMenuModal key={scan.key} open={scan.open} restaurantId={scan.restaurant} existingCategories={scan.categories} initialSource={scan.source}
          onReviewChange={reviewReady => setScans(current => current.map(entry => entry.key === scan.key && entry.reviewReady !== reviewReady ? { ...entry, reviewReady } : entry))}
          onClose={() => setScans(current => current.map(entry => entry.key === scan.key ? { ...entry, open: false } : entry))}
          onRefresh={() => { if (useCreationStore.getState().restaurantId === scan.restaurant && useSalesStore.getState().conversation_id === scan.conversation) void useSalesStore.getState().load(scan.restaurant, scan.conversation); }} />
      ))}
      {restaurant && <IaPlusSalesModal active={plus === true} open={plusModal !== null} checkout={plusModal === "checkout"} contextFeature={isAnalysis ? "sales" : "assistant"} contextMessage={plusContext} restaurantId={restaurant} onClose={() => setPlusModal(null)} onPaid={async () => { setPlusModal(null); sales.clearUpgrade(); await sales.load(restaurant, sales.conversation_id || undefined); }} />}
      <Modal
        open={modal === "buy_tokens"}
        onClose={() => setModal(null)}
        height={760}
        fixedHeight
        className="max-w-4xl !border-0 [&>[data-ui=modal-close]]:!rounded-full"
        bodyClassName="flex min-h-0 flex-1 flex-col !overflow-hidden"
        showCloseButton
      >
        {restaurant && (
          <CreditPurchaseCalculator
            restaurantId={restaurant}
            onClose={() => setModal(null)}
            onPaid={async () => {
              setModal(null);
              sales.clearUpgrade();
              await sales.load(restaurant, sales.conversation_id || undefined);
            }}
          />
        )}
      </Modal>
      <Modal
        open={modal !== null && modal !== "buy_tokens"}
        onClose={() => {
          if (!sales.acting) setModal(null);
        }}
        height={renderedModal === "rename" || (renderedModal === "history" && !sales.actions.length) ? 260 : "80dvh"}
        className={renderedModal === "rename" || (renderedModal === "history" && !sales.actions.length) ? "!max-w-md" : ""}
        showCloseButton
      >
        <div className="p-5 md:p-6">

          {renderedModal === "rename" && (
            <>
              <h2 className="text-xl panel-type-xl font-semibold panel-weight-medium">Renomear conversa</h2>
              <form
                className="mt-4"
                onSubmit={async (e) => {
                  e.preventDefault();
                  if (!renameTitle.trim()) return;
                  if (
                    await sales.command("rename_conversation", {
                      conversation_id: renameConversationId,
                      title: renameTitle.trim(),
                    })
                  )
                    setModal(null);
                }}
              >
                <input
                  autoFocus
                  aria-label="Nome da conversa"
                  maxLength={80}
                  value={renameTitle}
                  onChange={(e) => setRenameTitle(e.target.value)}
                  className="w-full rounded-[8px] border panel-control-border border-[var(--panel-border)] bg-[var(--panel-surface)] px-3 py-2.5 text-sm panel-type-sm outline-none focus-visible:border-[var(--panel-action)]"
                />
                <div className="mt-4 flex justify-end gap-2">
                  <Button
                    type="button"
                    variant="secondary"
                    disabled={sales.acting}
                    onClick={() => setModal(null)}
                  >
                    Cancelar
                  </Button>
                  <Button
                    type="submit"
                    loading={sales.acting}
                    disabled={!renameTitle.trim()}
                  >
                    Salvar
                  </Button>
                </div>
              </form>
            </>
          )}
          {renderedModal === "batch" && (
            <>
              <h2 className="text-xl panel-type-xl font-semibold panel-weight-medium">
                Revisar todas as mudanças
              </h2>
              <p className="my-3 text-sm panel-type-sm text-gray-500 panel-text-secondary">
                {batchIsImagePreviews
                  ? "Escolha quais imagens deseja publicar. As demais continuarão pendentes."
                  : batchIsImageGeneration
                    ? "As imagens serão geradas para revisão antes de serem publicadas."
                    : "Cada grupo será aplicado separadamente. Se um falhar, as mudanças concluídas serão preservadas."}
              </p>
              <div className="space-y-5">
                {batchIds
                  .map((id) => sales.actions.find((a) => a.id === id))
                  .filter(Boolean)
                  .map((a) => (
                    <section key={a!.id}>
                      <label className="mb-2 flex cursor-pointer items-center gap-2 font-medium">
                        <input
                          type="checkbox"
                          checked={selectedBatchIds.includes(a!.id)}
                          disabled={sales.acting}
                          onChange={(e) =>
                            setSelectedBatchIds((ids) =>
                              e.target.checked
                                ? [...new Set([...ids, a!.id])]
                                : ids.filter((id) => id !== a!.id),
                            )
                          }
                          className="h-4 w-4 shrink-0 cursor-pointer disabled:cursor-not-allowed"
                          style={{ accentColor: "var(--panel-action)" }}
                        />
                        <span>{a!.image ? a!.operations[0]?.label || a!.title : a!.title}</span>
                      </label>
                      <ActionPreview action={a!} refs={sales.references} showAllDetails={isAnalysis} flat={isAnalysis} />
                    </section>
                  ))}
              </div>
              <Tooltip
                text={locked ? IA_PLUS_FEATURE_MESSAGE : ""}
                parentClassName="!block"
              >
                <Button
                  className="mt-5 w-full"
                  loading={!locked && sales.acting}
                  disabled={!locked && !selectedBatchIds.length}
                  onClick={async () => {
                    if (locked) {
                      openPlus("Para aplicar as recomendações em lote, assine o iMenu Plus.");
                      return;
                    }
                    await sales.command("apply", { ids: selectedBatchIds });
                    setModal(null);
                  }}
                 rightIcon={locked && <PanelIcon icon={Lock} iconSize={14} aria-hidden="true" />}>
                  {batchActionLabel} ({batchActionCount})

                </Button>
              </Tooltip>
            </>
          )}
          {renderedModal === "history" && (
            <>
              <h2 className="text-xl panel-type-xl font-semibold panel-weight-medium">
                Histórico de ações da IA
              </h2>
              <p className="mt-1 mb-4 text-sm panel-type-sm text-gray-500 panel-text-secondary">
                Acompanhe as propostas e as alterações que a IA aplica automaticamente após sua aprovação.
              </p>
              {sales.actions.length ? (
                sales.actions.map((a) => (
                  <div key={a.id}>
                    <p className="mt-4 text-xs panel-type-xs text-gray-400">
                      {new Date(a.created_at).toLocaleString("pt-BR")}
                      {a.applied_at
                        ? ` · Aplicado em ${new Date(a.applied_at).toLocaleString("pt-BR")}`
                        : ""}
                      {a.undone_at
                        ? ` · Desfeito em ${new Date(a.undone_at).toLocaleString("pt-BR")}`
                        : ""}
                    </p>
                    <ActionCard
                      action={a}
                      refs={sales.references}
                      disabled={disabled}
                      onAction={onAction}
                      locked={locked}
                      onUpgrade={openLockedApply}
                    />
                  </div>
                ))
              ) : (
                <div className="flex flex-col items-center gap-2 py-5 text-center">
                  <span className="flex h-12 w-12 items-center justify-center rounded-full bg-[var(--panel-background)] text-[var(--panel-muted)]"><PanelIcon icon={History} iconSize={24} aria-hidden="true" /></span>
                  <h3 className="text-base panel-type-base font-semibold panel-weight-medium">Nenhuma ação registrada</h3>
                </div>
              )}
            </>
          )}
          {renderedModal === "instructions" && (
            <>
              <h2 className="text-xl panel-type-xl font-semibold panel-weight-medium">Contexto do restaurante</h2>
              <p className="my-3 text-sm panel-type-sm text-gray-500 panel-text-secondary">
                Conte seus objetivos, custos, margens, restrições e estilo. A IA
                considera estas informações em todas as conversas.
              </p>
              <textarea
                aria-label="Instruções do restaurante"
                rows={12}
                maxLength={12000}
                value={instructions}
                onChange={(e) => setInstructions(e.target.value)}
                className="w-full rounded-[8px] border panel-control-border border-[#e2e5e9] p-3 text-sm panel-type-sm outline-none focus-visible:border-[#d93d00] focus-visible:outline-none"
              />
              <Button
                className="mt-4"
                loading={sales.acting}
                onClick={async () => {
                  if (
                    await sales.command("save_instructions", { instructions })
                  )
                    setModal(null);
                }}
              >
                Salvar contexto
              </Button>
            </>
          )}
        </div>
      </Modal>
    </div>
  );
}
