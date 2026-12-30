"use client";

import PanelNavigation, { type PanelMenuItem } from "@/components/common/PanelNavigation";
import PanelSplash from "@/components/common/PanelSplash";
import PanelModalProvider from "@/components/restaurant-owner/PanelModalProvider";
import WhatsAppHandoffNotifications from "@/components/restaurant-owner/clientes/WhatsAppHandoffNotifications";

import { createContext, useCallback, useEffect, useRef, useState } from "react";
import { useParams, usePathname, useRouter } from "next/navigation";
import { PanelIcon, MotorRacingHelmet } from "@/components/ui/PanelIcon";

import Modal from "@/components/ui/Modal";
import Button from "@/components/ui/Button";
import Badge from "@/components/ui/Badge";
import { formatVacationDate, isManualOpeningActive, isStoreManuallyClosed, isStoreOnVacation, parseVacationPeriod, type VacationPeriod } from "@/lib/menu/storeHoursOverride";
import { Palmtree as LucidePalmtree } from "lucide-react";
import { useSalesStore } from "@/lib/stores/restaurant-owner/iaVendasStore";
import SupportButton, {
    type SupportButtonRef,
} from "@/components/common/SupportButton";
import { OrderSoundProvider } from "@/components/restaurant-owner/OrderSoundProvider";
import OrderMilestonePlusPopup from "@/components/restaurant-owner/OrderMilestonePlusPopup";
import { ensureOwnerPushSubscription, readStoredDeviceToken } from "@/lib/push/client";
import { supabase } from "@/lib/database/supabaseClient";
import { capturePanelDashboardViewed, capturePosthogLightweight } from "@/lib/api/instrumentation-client";
import { useCreationStore } from "@/lib/stores/restaurant-owner/creationStore";
import { getPlusRenewalNotice } from "@/lib/addons/expiry";
import { readPanelHours, updatePanelHours, PANEL_HOURS_CHANGED, releasePanelHours, type PanelHours } from "@/lib/stores/restaurant-owner/panelHoursCache";
import { House as LucideHouse, ExternalLink as LucideExternalLink, Package as LucidePackage, Utensils as LucideUtensils, Sparkles as LucideSparkles, MessageCircle as LucideMessageCircle, Users as LucideUsers, Armchair as LucideArmchair, Banknote as LucideBanknote, ChartNoAxesCombined as LucideChartNoAxesCombined, Store as LucideStore, Rocket as LucideRocket, Percent as LucidePercent, Megaphone as LucideMegaphone, Clock as LucideClock, Truck as LucideTruck, Gift as LucideGift, Smartphone as LucideSmartphone, Bot as LucideBot, Printer as LucidePrinter, Puzzle as LucidePuzzle, Crown as LucideCrown, Settings as LucideSettings, DoorOpen as LucideDoorOpen, DoorClosed as LucideDoorClosed, Power as LucidePower, CircleHelp as LucideCircleHelp, CirclePause as LucideCirclePause } from "lucide-react";

export const PanelStoreOpenContext = createContext<{ restaurantId: string; isOpen: boolean } | null>(null);

type ScreenWakeLockSentinel = {
    release: () => Promise<void>;
    addEventListener: (
        type: "release",
        listener: () => void,
        options?: { once?: boolean }
    ) => void;
};

type AvailabilitySlot = {
    open: string;
    close: string;
};

type Availability = Record<string, AvailabilitySlot[]>;
const MENU_SHORTCUT_DURATION = 24 * 60 * 60 * 1000;

function isStoreOpenBySchedule(
    availability: Availability | null,
    now: Date
): boolean {
    if (!availability) return false;

    const slots = availability[String(now.getDay())];
    if (!Array.isArray(slots) || slots.length === 0) return false;

    return slots.some((slot) => {
        const [openH, openM] = slot.open.split(":").map(Number);
        const [closeH, closeM] = slot.close.split(":").map(Number);

        const openDate = new Date(now);
        openDate.setHours(openH, openM, 0, 0);

        const closeDate = new Date(now);
        closeDate.setHours(closeH, closeM, 0, 0);

        return now >= openDate && now <= closeDate;
    });
}

function getParamRestaurantId(
    params: ReturnType<typeof useParams>
): string | null {
    const value = params?.restauranteId;
    if (Array.isArray(value)) return value[0] || null;
    return typeof value === "string" ? value : null;
}

export default function PainelLayout({
    children,
}: {
    children: React.ReactNode;
}) {
    const params = useParams();
    const pathname = usePathname();
    const router = useRouter();
    const restaurantId = useCreationStore(state => state.restaurantId);
    const onboardingCompletion = useCreationStore(state => state.onboardingCompletion);
    const refreshPlus = useSalesStore(state => state.refreshPlus);
    const refreshAnalysis = useSalesStore(state => state.refreshAnalysis);
    const analysisSnapshot = useSalesStore(state => state.analysisSnapshot);
    const plusSnapshot = useCreationStore(state => state.plusSnapshot);
    const cachedStoreLogo = useCreationStore(state => state.storeLogoSnapshot);
    const cachedStoreHours = useCreationStore(state => state.storeHoursSnapshot);
    const supportButtonRef = useRef<SupportButtonRef>(null);
    const productPageViewRef = useRef<string | null>(null);

    const [loadedHoursRestaurantId, setLoadedHoursRestaurantId] = useState<string | null>(null);
    const [localStoreOverride, setStoreOverride] = useState<{ is_closed: string | null; manual_open_until: string | null; paused_at?: string | null; vacation_period?: VacationPeriod | null } | null>(null);
    const storeChangeVersion = useRef(0);
    const [localAvailability, setAvailability] = useState<Availability | null>(null);
    const [storeLogo, setStoreLogo] = useState<{ restaurantId: string; path: string | null } | null>(null);
    const [scheduleNow, setScheduleNow] = useState(() => new Date());
    const [showStoreModal, setShowStoreModal] = useState(false);
    const [isTogglingStore, setIsTogglingStore] = useState(false);
    const [isChecking, setIsChecking] = useState(true);
    const [isPasswordRecoveryFlow, setIsPasswordRecoveryFlow] = useState(false);
    const [showNewAnalysisDot, setShowNewAnalysisDot] = useState(false);
    const [savedMenuShortcut, setSavedMenuShortcut] = useState<{ restaurantId: string; slug: string; expiresAt: number } | null>(null);
    const [handoffCount, setHandoffCount] = useState<{ restaurantId: string; count: number } | null>(null);

    const base = "/painel";
    const targetRestaurantId = restaurantId || getParamRestaurantId(params);
    const hasPlus = plusSnapshot?.restaurantId === targetRestaurantId ? plusSnapshot?.active ?? null : null;
    const pendingHandoffs = handoffCount?.restaurantId === targetRestaurantId ? handoffCount.count : 0;
    const handoffBadge = pendingHandoffs > 0 ? String(pendingHandoffs) : undefined;
    const handoffBadgeTitle = `${pendingHandoffs} aguardando atendimento humano`;
    const updateHandoffCount = useCallback((count: number) => {
        if (!targetRestaurantId) return;
        setHandoffCount(current => current?.restaurantId === targetRestaurantId && current.count === count
            ? current : { restaurantId: targetRestaurantId, count });
    }, [targetRestaurantId]);
    const cachedHours = cachedStoreHours?.restaurantId === targetRestaurantId ? cachedStoreHours : null;
    const localHoursKnown = !!targetRestaurantId && loadedHoursRestaurantId === targetRestaurantId;
    const storeHoursKnown = !!cachedHours || localHoursKnown;
    const storeOverride = cachedHours ?? (localHoursKnown ? localStoreOverride : null);
    const availability = cachedHours ? cachedHours.availability_json : localHoursKnown ? localAvailability : null;
    const menuShortcut = savedMenuShortcut?.restaurantId === targetRestaurantId
        ? savedMenuShortcut
        : onboardingCompletion?.restaurantId === targetRestaurantId
            ? { ...onboardingCompletion, expiresAt: Date.parse(onboardingCompletion.completedAt) + MENU_SHORTCUT_DURATION }
            : null;
    const menuShortcutExpiresAt = menuShortcut?.expiresAt ?? 0;
    const finishedAnalysisAt = analysisSnapshot?.restaurantId === targetRestaurantId ? analysisSnapshot?.finishedAt ?? null : null;
    const storePlus = plusSnapshot?.restaurantId === targetRestaurantId ? plusSnapshot : null;
    const plusDeadline = storePlus?.active ? storePlus.periodEndsAt : null;
    const renewalNotice = storePlus
        ? getPlusRenewalNotice(storePlus.periodEndsAt, storePlus.active, storePlus.renewalKind, scheduleNow)
        : null;
    const showingExpiredRenewal = hasPlus === false && renewalNotice !== null;

    useEffect(() => {
        const finished = finishedAnalysisAt ? Date.parse(finishedAnalysisAt) : NaN;
        const now = Date.now();
        const remaining = finished + 72 * 60 * 60 * 1000 - now;
        if (!Number.isFinite(finished) || finished > now || remaining <= 0) {
            setShowNewAnalysisDot(false);
            return;
        }
        setShowNewAnalysisDot(true);
        const timeout = window.setTimeout(() => setShowNewAnalysisDot(false), remaining);
        return () => window.clearTimeout(timeout);
    }, [finishedAnalysisAt]);

    useEffect(() => {
        if (!targetRestaurantId || typeof Notification === "undefined" ||
            Notification.permission !== "granted") return;

        void ensureOwnerPushSubscription(targetRestaurantId).catch((error) => {
            console.error("[OWNER_PUSH] Automatic registration repair failed:", error);
        });
    }, [targetRestaurantId]);

    // A foregrounded panel stops order reminders for this device.
    useEffect(() => {
        if (!targetRestaurantId || isChecking || typeof Notification === "undefined" ||
            Notification.permission !== "granted") return;

        let inFlight = false;
        const markOpened = async () => {
            if (document.visibilityState !== "visible" || inFlight) return;
            inFlight = true;
            try {
                const deviceToken = await readStoredDeviceToken();
                if (!deviceToken) return;
                const response = await fetch("/api/push/ack", {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({ deviceToken, opened: true }),
                });
                if (!response.ok) console.warn("[OWNER_PUSH] App-open acknowledgment failed:", response.status);
            } catch (error) {
                console.error("[OWNER_PUSH] App-open acknowledgment failed:", error);
            } finally {
                inFlight = false;
            }
        };
        void markOpened();
        window.addEventListener("focus", markOpened);
        document.addEventListener("visibilitychange", markOpened);
        const interval = window.setInterval(() => { void markOpened(); }, 15_000);
        return () => {
            window.clearInterval(interval);
            window.removeEventListener("focus", markOpened);
            document.removeEventListener("visibilitychange", markOpened);
        };
    }, [targetRestaurantId, isChecking]);

    useEffect(() => {
        if (!targetRestaurantId || isChecking) return;
        const activated = (event: Event) => {
            const id = (event as CustomEvent<{ restaurantId?: string }>).detail?.restaurantId;
            if (!id || id === targetRestaurantId) void refreshPlus(targetRestaurantId, true);
        };
        const refresh = () => {
            if (document.visibilityState === "visible") void refreshPlus(targetRestaurantId);
        };
        void refreshPlus(targetRestaurantId);
        window.addEventListener("imenu:ia-plus-activated", activated);
        window.addEventListener("focus", refresh);
        document.addEventListener("visibilitychange", refresh);
        return () => {
            window.removeEventListener("imenu:ia-plus-activated", activated);
            window.removeEventListener("focus", refresh);
            document.removeEventListener("visibilitychange", refresh);
        };
    }, [targetRestaurantId, isChecking, refreshPlus]);

    useEffect(() => {
        if (!targetRestaurantId || isChecking || !showingExpiredRenewal) return;
        const timer = window.setInterval(() => {
            if (document.visibilityState === "visible") void refreshPlus(targetRestaurantId);
        }, 60_000);
        return () => window.clearInterval(timer);
    }, [targetRestaurantId, isChecking, showingExpiredRenewal, refreshPlus]);

    useEffect(() => {
        if (!targetRestaurantId || isChecking || !plusDeadline) return;
        const deadline = Date.parse(plusDeadline);
        if (!Number.isFinite(deadline) || deadline <= Date.now()) return;
        let timer: number;
        const check = () => {
            const remaining = deadline - Date.now();
            if (remaining <= 0) { void refreshPlus(targetRestaurantId, true); return; }
            // Long billing periods exceed the browser's maximum timeout.
            timer = window.setTimeout(check, Math.min(remaining, 2_147_483_647));
        };
        check();
        return () => window.clearTimeout(timer);
    }, [targetRestaurantId, isChecking, plusDeadline, refreshPlus]);

    useEffect(() => {
        if (!targetRestaurantId || isChecking) return;
        const refresh = () => {
            if (document.visibilityState === "visible") void refreshAnalysis(targetRestaurantId);
        };
        void refreshAnalysis(targetRestaurantId);
        window.addEventListener("focus", refresh);
        return () => window.removeEventListener("focus", refresh);
    }, [targetRestaurantId, isChecking, refreshAnalysis]);

    useEffect(() => {
        const wakeLock = (
            navigator as Navigator & {
                wakeLock?: {
                    request: (
                        type: "screen"
                    ) => Promise<ScreenWakeLockSentinel>;
                };
            }
        ).wakeLock;

        if (!wakeLock) return;

        let active = true;
        let sentinel: ScreenWakeLockSentinel | null = null;

        const requestWakeLock = async () => {
            if (
                !active ||
                sentinel ||
                document.visibilityState !== "visible"
            ) {
                return;
            }

            try {
                sentinel = await wakeLock.request("screen");
                sentinel.addEventListener(
                    "release",
                    () => {
                        sentinel = null;
                    },
                    { once: true }
                );
            } catch {
                sentinel = null;
            }
        };

        const handleVisibilityChange = () => {
            if (document.visibilityState === "visible") {
                void requestWakeLock();
            }
        };

        void requestWakeLock();
        document.addEventListener("visibilitychange", handleVisibilityChange);

        return () => {
            active = false;
            document.removeEventListener(
                "visibilitychange",
                handleVisibilityChange
            );
            if (sentinel) void sentinel.release();
        };
    }, []);

    useEffect(() => {
        if (!targetRestaurantId) return;
        let active = true;
        const refresh = () => {
            const version = storeChangeVersion.current;
            void readPanelHours(targetRestaurantId, true).then(data => {
                if (!active) return;
                setAvailability(data.availability_json);
                const logo = { restaurantId: targetRestaurantId, path: data.logo_url ?? null };
                setStoreLogo(logo);
                useCreationStore.getState().rememberStoreLogo(logo);
                if (version === storeChangeVersion.current) setStoreOverride(data);
                setLoadedHoursRestaurantId(targetRestaurantId);
                const expiresAt = Date.parse(data.onboarding_completed_at ?? "") + MENU_SHORTCUT_DURATION;
                const slug = useCreationStore.getState().restaurantSlug || data.url_slug;
                setSavedMenuShortcut(data.first_time === false && slug && expiresAt > Date.now()
                    ? { restaurantId: targetRestaurantId, slug, expiresAt }
                    : null);
            }).catch(() => {
                // Failed requests must not overwrite the persisted logo.
                if (active && useCreationStore.getState().storeLogoSnapshot?.restaurantId !== targetRestaurantId) {
                    setStoreLogo(current => current?.restaurantId === targetRestaurantId ? current : { restaurantId: targetRestaurantId, path: null });
                }
            });
        };
        const changed = (event: Event) => {
            const { restaurantId: id, patch } = (event as CustomEvent<{ restaurantId: string; patch: Partial<PanelHours> }>).detail;
            if (id !== targetRestaurantId) return;
            if ("availability_json" in patch) setAvailability(patch.availability_json ?? null);
            if ("logo_url" in patch) {
                const logo = { restaurantId: targetRestaurantId, path: patch.logo_url ?? null };
                setStoreLogo(logo);
                useCreationStore.getState().rememberStoreLogo(logo);
            }
            if ("is_closed" in patch || "manual_open_until" in patch || "paused_at" in patch || "vacation_period" in patch) {
                setStoreOverride(current => ({
                    is_closed: current?.is_closed ?? null,
                    manual_open_until: current?.manual_open_until ?? null,
                    paused_at: current?.paused_at ?? null,
                    vacation_period: current?.vacation_period ?? null,
                    ...patch,
                }));
            }
            setScheduleNow(new Date());
        };
        refresh();
        window.addEventListener(PANEL_HOURS_CHANGED, changed);
        return () => {
            active = false;
            window.removeEventListener(PANEL_HOURS_CHANGED, changed);
            releasePanelHours(targetRestaurantId);
        };
    }, [targetRestaurantId]);

    useEffect(() => {
        const update = () => setScheduleNow(new Date());
        update();
        const interval = window.setInterval(update, 30_000);
        const expiresIn = Date.parse(storeOverride?.manual_open_until ?? "") - Date.now();
        const expiryTimer = expiresIn > 0 ? window.setTimeout(update, expiresIn) : undefined;
        const shortcutExpiresIn = menuShortcutExpiresAt - Date.now();
        const shortcutTimer = shortcutExpiresIn > 0 ? window.setTimeout(update, shortcutExpiresIn) : undefined;
        window.addEventListener("focus", update);

        return () => {
            window.clearInterval(interval);
            if (expiryTimer !== undefined) window.clearTimeout(expiryTimer);
            if (shortcutTimer !== undefined) window.clearTimeout(shortcutTimer);
            window.removeEventListener("focus", update);
        };
    }, [storeOverride?.manual_open_until, menuShortcutExpiresAt]);

    useEffect(() => {
        const checkAuth = async () => {
            const isRecoveryCallback =
                pathname === "/painel/configuracoes/nova-senha" &&
                (new URLSearchParams(window.location.search).has("code") ||
                    window.location.hash.includes("type=recovery"));

            if (isRecoveryCallback) {
                setIsPasswordRecoveryFlow(true);
                setIsChecking(false);
                return;
            }

            const {
                data: { session },
            } = await supabase.auth.getSession();

            if (!session) {
                router.replace("/restaurante/login");
                return;
            }

            setIsChecking(false);
            void capturePanelDashboardViewed(session.user.id);
            // The SDK excludes panel events; measure these product pages without loading it.
            if (window.location.pathname === pathname && productPageViewRef.current !== pathname) {
                productPageViewRef.current = pathname;
                if (["/painel/vendas-ia", "/painel/assistente-ia", "/painel/mesas"].includes(pathname?.replace(/\/$/, "") || "")) {
                    capturePosthogLightweight("$pageview", session.user.id, {
                        $pathname: pathname,
                    });
                }
            }
        };

        void checkAuth();
    }, [pathname, router]);

    useEffect(() => {
        const listener = (event: Event) => {
            const { restaurantId: id, pausedAt } = (event as CustomEvent<{ restaurantId: string; pausedAt: string | null }>).detail;
            if (id !== targetRestaurantId) return;
            storeChangeVersion.current += 1;
            updatePanelHours(id, { paused_at: pausedAt });
            setStoreOverride(current => ({ is_closed: current?.is_closed ?? null, manual_open_until: current?.manual_open_until ?? null, vacation_period: current?.vacation_period ?? null, paused_at: pausedAt }));
        };
        window.addEventListener("imenu:store-pause-changed", listener);
        return () => window.removeEventListener("imenu:store-pause-changed", listener);
    }, [targetRestaurantId]);

    const handleStoreToggle = async (action: "open" | "close" | "resume" | "unpause") => {
        if (!targetRestaurantId || isTogglingStore || !storeHoursKnown) return;

        storeChangeVersion.current += 1;
        setIsTogglingStore(true);
        try {
            const { data: { session } } = await supabase.auth.getSession();
            if (!session) throw new Error("Sessão expirada");
            const response = await fetch(`/api/restaurants/${targetRestaurantId}/store-hours-override`, {
                method: "PATCH",
                headers: { "Content-Type": "application/json", Authorization: `Bearer ${session.access_token}` },
                body: JSON.stringify({ action }),
            });
            if (!response.ok) throw new Error("Falha ao atualizar");

            const updatedOverride = await response.json();
            storeChangeVersion.current += 1;
            updatePanelHours(targetRestaurantId, {
                is_closed: updatedOverride.is_closed,
                manual_open_until: updatedOverride.manual_open_until,
                paused_at: updatedOverride.paused_at,
                vacation_period: updatedOverride.vacation_period,
            });
            setStoreOverride(updatedOverride);
            if (action === "unpause") window.dispatchEvent(new CustomEvent("imenu:store-pause-changed", { detail: { restaurantId: targetRestaurantId, pausedAt: updatedOverride.paused_at } }));
            setScheduleNow(new Date());
            setShowStoreModal(false);
        } catch (error) {
            console.error("Erro ao alterar status da loja:", error);
            window.alert("Erro ao alterar status da loja.");
        } finally {
            setIsTogglingStore(false);
        }
    };

    const cardapioHref = `${base}/cardapio`;
    const showMenuShortcut = menuShortcut && menuShortcut.restaurantId === targetRestaurantId &&
        menuShortcut.expiresAt > scheduleNow.getTime();

    const menuItems: PanelMenuItem[] = [
        { label: "Pedidos", icon: LucideHouse, href: `${base}/` },
        ...(showMenuShortcut ? [{
            label: "Abrir meu cardápio",
            icon: LucideExternalLink,
            href: `/${encodeURIComponent(menuShortcut.slug)}`,
            openInNewTab: true,
        }] : []),
        { label: "Histórico", icon: LucidePackage, href: `${base}/historico`, sections: [{ label: "Visão geral", id: "visao-geral" }, { label: "Fechamento caixa", id: "fechamento-caixa" }] },
        { label: "Cardápio", icon: LucideUtensils, href: cardapioHref },
        { label: "Assistente IA", icon: LucideSparkles, href: `${base}/assistente-ia` },
        {
            label: "Repasses",
            icon: LucideBanknote,
            href: `${base}/repasses`,
        },
        { type: "divider" },
        { label: "Conversas", icon: LucideMessageCircle, href: `${base}/conversas`, isNew: !handoffBadge, notification: handoffBadge, notificationTitle: handoffBadgeTitle },
        { label: "Clientes", icon: LucideUsers, href: `${base}/clientes` },
        {
            label: "Analytics",
            icon: LucideChartNoAxesCombined,
            href: `${base}/analytics`,
            sections: [{ label: "Vendas", id: "analytics-vendas" }, { label: "Cardápio", id: "analytics-cardapio" }, { label: "Clientes", id: "analytics-clientes" }],
        },
        { label: "Vendas IA", icon: LucideRocket, href: `${base}/vendas-ia`, notification: finishedAnalysisAt && showNewAnalysisDot ? "PRONTO" : undefined, notificationTitle: "Vendas IA — análise pronta" },
        { label: "Marketing", icon: LucideMegaphone, href: `${base}/marketing`, isNew: true },
        { type: "divider" },
        { label: "Loja", icon: LucideStore, href: `${base}/loja` },
        { label: "Horários", icon: LucideClock, href: `${base}/disponibilidade` },
        { label: "Taxa e Tempo", icon: LucideTruck, href: `${base}/tempo-e-taxa` },
        { label: "Mesas", icon: LucideArmchair, href: `${base}/mesas` },
        { label: "Promoções", icon: LucidePercent, href: `${base}/promocoes` },
        { label: "Fidelidade", icon: LucideGift, href: `${base}/fidelidade` },
        { label: "Motoboy e Garçom", icon: MotorRacingHelmet, href: `${base}/motoboy-garcom` },
        { type: "divider" },
        { label: "Aplicativo", icon: LucideSmartphone, href: `${base}/aplicativo` },
        { label: "Robô WhatsApp", icon: LucideBot, href: `${base}/robo-whatsapp` },
        { label: "Impressora", icon: LucidePrinter, href: `${base}/impressora` },
        { label: "Integrações", icon: LucidePuzzle, href: `${base}/integracoes` },
        { label: "iMenu Plus", icon: LucideCrown, href: `${base}/planos`, pill: "PLUS" },
        {
            label: "Configurações",
            icon: LucideSettings,
            href: `${base}/configuracoes`,
            sections: [{ label: "Visão geral", id: "configuracoes-geral" }, ...(targetRestaurantId ? [{ label: "Modos", id: "modos" }] : []), { label: "Pedidos", id: "pedidos" }],
        },
    ];

    const trackPanelTabOpen = (item: { label: string; href: string }) => {
        capturePosthogLightweight(
            "panel_tab_opened",
            targetRestaurantId || "panel_navigation",
            {
                tab: item.label,
                path: item.href,
            }
        );
    };

    if (isChecking) {
        return <><PanelSplash active /></>;
    }

    if (isPasswordRecoveryFlow) {
        return <><PanelSplash active={false} /><main className="min-h-screen bg-gray-50 panel-bg-canvas">{children}</main></>;
    }

    const vacation = parseVacationPeriod(storeOverride?.vacation_period);
    const onVacation = isStoreOnVacation(vacation, scheduleNow);
    const manuallyOpen = !onVacation && isManualOpeningActive(storeOverride?.manual_open_until, scheduleNow);
    const storeStatus = storeOverride?.paused_at ? "paused" : onVacation ? "vacation" : manuallyOpen ? "open"
        : isStoreManuallyClosed(storeOverride?.is_closed, scheduleNow) ? "manual"
        : isStoreOpenBySchedule(availability, scheduleNow) ? "open" : "scheduled-closed";
    const hasManualClosure = storeStatus === "manual";
    const canResumeSchedule = manuallyOpen || hasManualClosure;
    const storeStatusLabel = storeStatus === "paused" ? "Pausado" : storeStatus === "vacation" ? "Em férias" : manuallyOpen ? "Aberto manualmente"
        : storeStatus === "manual" ? "Fechado manualmente"
        : storeStatus === "open" ? "Aberto" : "Fechado";
    const storeStatusIcon = storeStatus === "paused" ? LucideCirclePause
        : storeStatus === "vacation" ? LucidePalmtree
        : hasManualClosure ? LucideDoorClosed
        : storeStatus === "open" ? LucideDoorOpen : LucideClock;

    const currentStoreLogo = storeLogo?.restaurantId === targetRestaurantId ? storeLogo
        : cachedStoreLogo?.restaurantId === targetRestaurantId ? cachedStoreLogo : null;
    const storeLogoUrl = currentStoreLogo?.path
        ? supabase.storage.from("restaurant-logos").getPublicUrl(currentStoreLogo.path).data.publicUrl
        : null;
    const storeStatusButton = (fullWidth: boolean) => (
        <Button
            variant="secondary"
            title={storeStatusLabel}
            aria-label={storeStatusLabel}
            data-store-status={storeHoursKnown ? storeStatus : undefined}
            style={{ visibility: storeHoursKnown ? undefined : 'hidden' }}
            data-logo-pending={!currentStoreLogo || undefined}
            leftIcon={storeLogoUrl ? <img key={storeLogoUrl} src={storeLogoUrl} alt="" className="h-6 w-6 shrink-0 rounded-full object-cover" /> : undefined}
            rightIcon={<PanelIcon icon={storeStatusIcon} />}
            type="button"
            onClick={() => setShowStoreModal(true)}
            disabled={isTogglingStore || !storeHoursKnown}
            className={`panel-store-status px-2 ${
                fullWidth ? "w-full whitespace-normal" : "whitespace-nowrap"
            } ${
                storeStatus === "paused" ? "border-yellow-300 bg-yellow-50 text-yellow-800 hover:bg-yellow-100" : storeStatus === "vacation"
                    ? "border-pink-200 bg-pink-50 text-pink-700 hover:bg-pink-100" : storeStatus === "manual"
                    ? "border-red-200 bg-red-50 text-red-600 hover:bg-red-100"
                    : storeStatus === "open"
                      ? "border-green-200 bg-green-50 text-green-700 hover:bg-green-100"
                      : "border-gray-200 panel-border-standard bg-gray-50 panel-bg-canvas text-gray-600 panel-text-secondary hover:bg-gray-100"
            }`}
        >
            <span className={`min-w-0 whitespace-nowrap text-center ${storeLogoUrl ? "flex-1" : ""}`}>{storeStatus === "paused" ? "Pausado" : storeStatus === "manual" || storeStatus === "scheduled-closed" ? "Fechado" : manuallyOpen ? "Aberto" : storeStatusLabel}</span>
        </Button>
    );

    return (
        <>
        <PanelSplash active={false} />
        <OrderSoundProvider>
            <OrderMilestonePlusPopup />
            <Modal
                open={showStoreModal}
                onClose={() => { if (!isTogglingStore) setShowStoreModal(false); }}
                height={420}
                className="max-w-[440px]"
            >
                <div className="p-4 sm:p-6">
                    <h3 className="mb-4 pr-9 text-lg panel-type-lg font-bold panel-weight-medium text-gray-900 panel-text-primary">Status da loja</h3>
                    <div className={`flex items-center gap-3 rounded-[10px] border p-4 ${
                        storeStatus === "paused" ? "border-yellow-200 bg-yellow-50 text-yellow-800"
                        : storeStatus === "vacation" ? "border-pink-200 bg-pink-50 text-pink-700"
                        : storeStatus === "open" ? "border-green-200 bg-green-50 text-green-700"
                        : hasManualClosure ? "border-red-200 bg-red-50 text-red-700"
                        : "border-gray-200 bg-gray-50 panel-bg-canvas text-gray-600 panel-text-secondary"
                    }`}>
                        <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-current/10">
                            <PanelIcon icon={storeStatusIcon} iconSize={24} />
                        </div>
                        <div className="min-w-0">
                            <h4 className="text-base panel-type-base font-bold panel-weight-medium">{storeStatusLabel}</h4>
                            <p className="mt-1 text-sm panel-type-sm">
                                {storeStatus === "paused" ? "Seu cardápio está indisponível enquanto a conta estiver pausada."
                                    : storeStatus === "vacation" && vacation ? `Loja em férias até ${formatVacationDate(vacation.endDate)}. Os horários cadastrados voltam automaticamente após o período.`
                                    : manuallyOpen ? "Aberto até 23h59, fora dos horários cadastrados."
                                    : hasManualClosure ? "Fechado temporariamente, ignorando os horários cadastrados."
                                    : storeStatus === "open" ? "Aberto conforme os horários cadastrados."
                                    : "Fora dos horários de funcionamento cadastrados."}
                            </p>
                        </div>
                    </div>

                    <div className="mt-5 flex flex-col gap-2" aria-busy={isTogglingStore}>
                        {storeStatus === "vacation" ? (
                            <Button type="button" variant="primary" leftIcon={<PanelIcon icon={LucidePalmtree} />}
                                className="w-full" onClick={() => { setShowStoreModal(false); router.push("/painel/configuracoes#tirar-ferias"); }}>
                                Gerenciar férias
                            </Button>
                        ) : <>
                        <Button
                            type="button"
                            variant="primary"
                            disabled={isTogglingStore}
                            leftIcon={<PanelIcon icon={storeStatus === "paused" ? LucidePower : storeStatus === "open" ? LucideDoorClosed : LucideDoorOpen} />}
                            onClick={() => void handleStoreToggle(storeStatus === "paused" ? "unpause" : storeStatus === "open" ? "close" : "open")}
                            className={storeStatus === "open"
                                ? "w-full border-red-700 bg-red-700 hover:border-red-800 hover:bg-red-800 focus-visible:outline-2 focus-visible:outline-offset-[3px] focus-visible:outline-red-700"
                                : "w-full border-green-700 bg-green-700 hover:border-green-800 hover:bg-green-800 focus-visible:outline-2 focus-visible:outline-offset-[3px] focus-visible:outline-green-700"}
                        >
                            {isTogglingStore ? "Atualizando..." : storeStatus === "paused" ? "Reativar conta" : storeStatus === "open" ? "Fechar loja hoje" : "Abrir loja hoje"}
                        </Button>
                        {storeStatus !== "paused" && (
                            <Button
                                type="button"
                                variant="secondary"
                                disabled={isTogglingStore}
                                leftIcon={<PanelIcon icon={canResumeSchedule ? LucideClock : storeStatus === "open" ? LucideDoorOpen : LucideDoorClosed} />}
                                onClick={() => void handleStoreToggle(canResumeSchedule ? "resume" : storeStatus === "open" ? "open" : "close")}
                                className="w-full"
                            >
                                {canResumeSchedule ? "Voltar aos horários cadastrados" : storeStatus === "open" ? "Manter aberto até 23h59" : "Manter fechado hoje"}
                            </Button>
                        )}
                        {storeStatus !== "paused" && (
                            <div className="flex flex-wrap items-center justify-center gap-2">
                                <button type="button" disabled={isTogglingStore} className="inline-flex min-h-8 cursor-pointer items-center rounded-full focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pink-600 disabled:opacity-50"
                                    onClick={() => { setShowStoreModal(false); router.push("/painel/configuracoes#tirar-ferias"); }}>
                                    <Badge variant="pink" icon={LucidePalmtree}>Tirar férias</Badge>
                                </button>
                                <button type="button" disabled={isTogglingStore} className="inline-flex min-h-8 cursor-pointer items-center rounded-full focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-yellow-600 disabled:opacity-50"
                                    onClick={() => { setShowStoreModal(false); router.push("/painel/configuracoes#pausar-conta"); }}>
                                    <Badge variant="warning" icon={LucideCirclePause}>Pausar conta</Badge>
                                </button>
                            </div>
                        )}
                        </>}
                    </div>
                    <div className="mt-4 flex items-center justify-end gap-3">
                        {storeStatus !== "paused" && storeStatus !== "vacation" && (
                            <p className="flex-1 text-sm panel-type-sm text-gray-500 panel-text-secondary">
                                Altere os horários da loja{" "}
                                <a href="/painel/disponibilidade" target="_blank" rel="noopener noreferrer" className="font-medium text-brand panel-accent hover:underline">clicando aqui.</a>
                            </p>
                        )}
                        <Button type="button" variant="secondary" className="shrink-0" disabled={isTogglingStore} onClick={() => setShowStoreModal(false)}>Cancelar</Button>
                    </div>
                </div>
            </Modal>

            {/* Keep the modal host and handoff listener outside the navigation's page-scoped save provider. */}
            <PanelStoreOpenContext.Provider value={storeHoursKnown && targetRestaurantId ? { restaurantId: targetRestaurantId, isOpen: storeStatus === "open" } : null}>
            <PanelModalProvider>
            <PanelNavigation
                base={base}
                menuItems={menuItems}
                onNavigate={trackPanelTabOpen}
                collapsePath="/painel/assistente-ia"
                hasPlus={plusSnapshot?.restaurantId === targetRestaurantId && plusSnapshot?.active === true}
                renewalNotice={renewalNotice ?? undefined}
                footerAction={{ label: "Ajuda", icon: LucideCircleHelp, onClick: () => supportButtonRef.current?.open() }}
                status={storeStatusButton(true)}
                headerAction={
                    <button
                        type="button"
                        onClick={() => setShowStoreModal(true)}
                        disabled={isTogglingStore || !storeHoursKnown}
                        style={{ visibility: storeHoursKnown ? undefined : 'hidden' }}
                        title={storeStatusLabel}
                        className={`flex h-10 items-center gap-2 rounded-lg panel-radius-card border panel-control-border px-3 text-xs panel-type-xs font-medium ${
                            storeStatus === "paused" ? "border-yellow-300 bg-yellow-50 text-yellow-800" : storeStatus === "vacation"
                                ? "border-pink-200 bg-pink-50 text-pink-700" : storeStatus === "manual"
                                ? "border-red-200 bg-red-50 text-red-600"
                                : storeStatus === "open"
                                  ? "border-green-200 bg-green-50 text-green-700"
                                  : "border-gray-200 panel-border-standard bg-gray-50 panel-bg-canvas text-gray-600 panel-text-secondary"
                        }`}
                    >
                        <PanelIcon icon={storeStatusIcon} iconSize={16} className="shrink-0" />
                        {storeStatus === "paused" ? "Pausado" : storeStatus === "vacation" ? "Em férias" : manuallyOpen ? "Aberto" : storeStatus === "manual"
                            ? "Fechado"
                            : storeStatus === "open"
                              ? "Aberto"
                              : "Fechado"}
                    </button>
                }
                overlay={
                    <SupportButton ref={supportButtonRef} showFloating={!pathname?.startsWith("/painel/ia-vendas") && pathname !== "/painel/vendas-ia" && pathname !== "/painel/conversas"}
                        floatingClassName={pathname?.startsWith("/painel/assistente-ia") ? "hidden md:flex" : ""} />
                }
            >
                {children}
            </PanelNavigation>
            {targetRestaurantId && hasPlus !== null && (
                <WhatsAppHandoffNotifications key={targetRestaurantId} restaurantId={targetRestaurantId}
                    plus={hasPlus} onPendingCount={updateHandoffCount} />
            )}
            </PanelModalProvider>
            </PanelStoreOpenContext.Provider>
        </OrderSoundProvider>
        </>
    );
}
