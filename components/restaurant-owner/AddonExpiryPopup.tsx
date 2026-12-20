"use client";

import { useEffect, useRef, useState } from "react";

import {
    AUTO_POPUP_PRIORITY,
    useAutoPopup,
} from "@/components/common/AutoPopupProvider";
import { PanelIcon } from "@/components/ui/PanelIcon";
import Button from "@/components/ui/Button";
import Badge from "@/components/ui/Badge";
import Card from "@/components/ui/Card";
import Modal from "@/components/ui/Modal";
import { supabase } from "@/lib/database/supabaseClient";
import { useCreationStore } from "@/lib/stores/restaurant-owner/creationStore";
import { getIMenuPlusExpiryFeatures } from "@/lib/addons/products";
import Image from "next/image";
import { ArrowRight, TriangleAlert } from "lucide-react";

type ExpiringAddonNotice = {
    addonId: string;
    productKey: string;
    productName: string;
    expiresAt: string;
    reminderKind: "pix" | "card" | "card_renewal";
};

type ExpiringAddonPayload = {
    notices?: ExpiringAddonNotice[];
    usedFeatures?: string[];
    error?: string;
};

function saoPauloDateKey(date = new Date()): string {
    const parts = new Intl.DateTimeFormat("en", {
        timeZone: "America/Sao_Paulo",
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
    }).formatToParts(date);
    const value = (type: Intl.DateTimeFormatPartTypes) =>
        parts.find((part) => part.type === type)?.value || "";
    return `${value("year")}-${value("month")}-${value("day")}`;
}

export default function AddonExpiryPopup() {
    const restaurantId = useCreationStore((state) => state.restaurantId);
    const [result, setResult] = useState<{
        restaurantId: string;
        notices: ExpiringAddonNotice[];
        usedFeatures: string[];
    } | null>(null);
    const [dateKey, setDateKey] = useState(saoPauloDateKey);
    const markedShownRef = useRef<string | null>(null);
    const notices = result?.restaurantId === restaurantId ? result?.notices ?? [] : [];
    const usedFeatures = result?.restaurantId === restaurantId ? result?.usedFeatures ?? [] : [];

    useEffect(() => {
        const refreshDate = () => setDateKey(saoPauloDateKey());
        const timer = window.setInterval(refreshDate, 60_000);
        window.addEventListener("focus", refreshDate);
        document.addEventListener("visibilitychange", refreshDate);
        return () => {
            window.clearInterval(timer);
            window.removeEventListener("focus", refreshDate);
            document.removeEventListener("visibilitychange", refreshDate);
        };
    }, []);

    useEffect(() => {
        if (!restaurantId) return;
        let active = true;
        const cacheKey = `imenu:addon-expiry-empty:v4:${restaurantId}:${dateKey}`;
        const seenKey = `imenu:addon-expiry-last-shown:v1:${restaurantId}`;
        let seenExpiryDate: string | null = null;
        try {
            if (window.localStorage.getItem(cacheKey) === "true") {
                setResult(null);
                return;
            }
            seenExpiryDate = window.localStorage.getItem(seenKey);
        } catch {
            // Storage is optional; a missed notice must still be eligible.
        }

        void (async () => {
            try {
                const { data: { session } } = await supabase.auth.getSession();
                if (!session?.access_token || !active) return;
                const params = new URLSearchParams({ restaurantId });
                if (seenExpiryDate) params.set("seenExpiryDate", seenExpiryDate);
                const response = await fetch(`/api/addons/expiring?${params}`, {
                    headers: { Authorization: `Bearer ${session.access_token}` },
                    cache: "no-store",
                });
                if (!response.ok || !active) return;
                const payload = await response.json() as ExpiringAddonPayload;
                if (!active) return;
                const items = Array.isArray(payload.notices) ? payload.notices : [];
                const eligibleItems = items.filter(item => {
                    if (item.productKey === "qr_code_mesa") return false;
                    const expiryDate = saoPauloDateKey(new Date(item.expiresAt));
                    const periodKey = `${restaurantId}:${expiryDate}`;
                    if (markedShownRef.current === periodKey) return false;
                    try {
                        // Preserve existing display history for the original expiry day.
                        if (window.localStorage.getItem(`imenu:addon-expiry-shown:${periodKey}`) === "true") {
                            window.localStorage.setItem(seenKey, expiryDate);
                            return false;
                        }
                    } catch {
                        // A storage error must not suppress an unseen notice.
                    }
                    return true;
                });
                setResult({ restaurantId, notices: eligibleItems,
                    usedFeatures: Array.isArray(payload.usedFeatures) ? payload.usedFeatures : [] });
                if (eligibleItems.length === 0) {
                    try { window.localStorage.setItem(cacheKey, "true"); } catch { /* optional cache */ }
                }
            } catch {
                // A failed request is not a successful check; retry on the next visit.
            }
        })();
        return () => { active = false; };
    }, [dateKey, restaurantId]);

    const popup = useAutoPopup({
        id: `addon-expiry:${restaurantId || "unknown"}:${notices[0]?.expiresAt || "none"}`,
        priority: AUTO_POPUP_PRIORITY.addonExpiry,
        enabled: notices.length > 0,
        bypassSessionLimit: true,
    });

    useEffect(() => {
        if (!popup.open || !restaurantId || !notices[0]) return;
        const expiryDate = saoPauloDateKey(new Date(notices[0].expiresAt));
        const periodKey = `${restaurantId}:${expiryDate}`;
        if (markedShownRef.current === periodKey) return;
        markedShownRef.current = periodKey;
        try {
            window.localStorage.setItem(`imenu:addon-expiry-shown:${periodKey}`, "true");
            window.localStorage.setItem(`imenu:addon-expiry-last-shown:v1:${restaurantId}`, expiryDate);
        } catch {
            // Still show only once per period during this mount.
        }
    }, [popup.open, restaurantId, notices]);

    const close = () => {
        popup.dismiss();
        setResult(null);
    };

    const single = notices.length === 1;
    const expired = notices.length > 0 && notices.every(notice => new Date(notice.expiresAt).getTime() <= Date.now());
    const canceledCard = notices.some((notice) => notice.reminderKind === "card");
    const prepaidPix = notices.some((notice) => notice.reminderKind === "pix");
    const unpaidCardRenewal = notices.some((notice) => notice.reminderKind === "card_renewal");
    const { benefits, bonuses } = getIMenuPlusExpiryFeatures();
    const renew = () => {
        close();
        window.location.assign(prepaidPix || canceledCard ? "/painel/planos?checkout=renew" : "/painel/planos");
    };

    const hasPlus = notices.some((notice) => notice.productKey === "ia_plus");

    return (
        <Modal
            height={720}
            open={popup.open}
            onClose={close}
            className="!max-w-[680px] !overflow-hidden [&>[data-ui=modal-close]]:!rounded-full"
            bodyClassName="flex min-h-0 flex-1 flex-col !h-auto !overflow-hidden"
            showCloseButton
        >
            <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
                <header className="border-b border-[#f3d7c7] bg-[linear-gradient(115deg,#fffaf6_0%,#fff1e8_54%,#ffdfca_100%)] px-5 pb-5 pt-6 sm:px-6">
                    {hasPlus ? (
                        <Image src="/logos/PlusCombinationMarkLogo_Brand.png" alt="iMenu Plus" width={140} height={42} className="mb-4 h-7 w-auto object-contain" />
                    ) : (
                        <div className="mb-4 flex size-10 items-center justify-center rounded-full bg-brand/10 text-brand panel-accent">
                            <PanelIcon icon={TriangleAlert} className="text-xl" aria-hidden="true" />
                        </div>
                    )}
                    <h2 className="pr-8 text-2xl panel-type-2xl font-bold panel-weight-medium leading-tight text-gray-900 panel-text-primary">
                        {single
                            ? `Seu ${notices[0]?.productName} ${expired ? "venceu" : "vence hoje"}`
                            : `${notices.length} adicionais ${expired ? "venceram" : "vencem hoje"}`}
                    </h2>
                    <p className="mt-2 text-sm panel-type-sm leading-6 text-gray-600 panel-text-secondary">
                        {unpaidCardRenewal && !prepaidPix
                            ? "O pagamento da renovação não foi confirmado. Renove para recuperar seus recursos."
                            : canceledCard && !prepaidPix
                            ? (expired ? "Sua assinatura foi cancelada. Renove para recuperar seus recursos." : "Sua assinatura foi cancelada. Renove para continuar usando seus recursos.")
                            : (expired ? "O Pix não renova automaticamente. Renove para recuperar seus benefícios." : "O Pix não renova automaticamente. Renove hoje para manter seus benefícios.")}
                    </p>
                </header>

                {!single && (
                    <div className="space-y-2 px-5 pt-5 sm:px-6">
                        {notices.map((notice) => (
                            <p key={notice.addonId} className="text-sm panel-type-sm font-medium text-gray-800 panel-text-primary">
                                {notice.productName}
                            </p>
                        ))}
                    </div>
                )}

                {hasPlus && (
                    <section className="px-5 py-5 sm:px-6" aria-label={expired ? "Benefícios do Plus que você perdeu" : "Benefícios do Plus que serão perdidos"}>
                        <h3 className="mb-3 text-base panel-type-base font-semibold panel-weight-medium text-gray-900 panel-text-primary">
                            Sem renovar, você perde:
                        </h3>
                        <div className="grid gap-3 sm:grid-cols-2">
                            <Card className="!p-3.5 !shadow-none">
                                <p className="mb-3 text-xs panel-type-xs font-semibold text-gray-500 panel-text-secondary">{benefits.length} Recursos principais</p>
                                <ul className="grid gap-2.5 text-sm panel-type-sm leading-5 text-gray-800 panel-text-primary">
                                    {benefits.map(({ id, title, icon: Icon }) => (
                                        <li key={id} className="flex items-center gap-2.5">
                                            <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-brand/10 text-[#c43700]">
                                                <PanelIcon icon={Icon} iconSize={18} aria-hidden="true" />
                                            </span>
                                            <span className="min-w-0 flex-1">
                                                {title}
                                                {usedFeatures.includes(id) && (
                                                    <Badge variant="success" className="ml-2 whitespace-nowrap">Em uso</Badge>
                                                )}
                                            </span>
                                        </li>
                                    ))}
                                </ul>
                            </Card>
                            <Card className="!bg-[#f7f8fa] !p-3.5 !shadow-none">
                                <p className="mb-3 text-xs panel-type-xs font-semibold text-gray-500 panel-text-secondary">{bonuses.length} Bônus inclusos</p>
                                <ul className="grid gap-2.5 text-sm panel-type-sm leading-5 text-gray-800 panel-text-primary">
                                    {bonuses.map(({ id, title, icon: Icon }) => (
                                        <li key={id} className="flex items-center gap-2.5">
                                            <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-white text-gray-500 panel-text-secondary">
                                                <PanelIcon icon={Icon} iconSize={18} aria-hidden="true" />
                                            </span>
                                            <span className="min-w-0 flex-1">
                                                {title}
                                                {usedFeatures.includes(id) && (
                                                    <Badge variant="success" className="ml-2 whitespace-nowrap">Em uso</Badge>
                                                )}
                                            </span>
                                        </li>
                                    ))}
                                </ul>
                            </Card>
                        </div>
                    </section>
                )}
            </div>
            <footer className="flex shrink-0 flex-col gap-3 border-t border-gray-200 panel-border-standard bg-white px-5 py-4 sm:flex-row sm:items-center sm:justify-end sm:px-6">
                <Button type="button" variant="secondary" className="order-2 w-full sm:order-1 sm:w-auto sm:min-w-32" onClick={close}>
                    Agora não
                </Button>
                <Button type="button" className="order-1 w-full sm:order-2 sm:w-auto sm:min-w-56" onClick={renew} rightIcon={<PanelIcon icon={ArrowRight} aria-hidden="true" />}>
                    {hasPlus ? "Renovar iMenu Plus" : "Gerenciar pagamentos"}
                </Button>
            </footer>
        </Modal>
    );
}
