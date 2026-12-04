"use client";

import { useEffect, useMemo, useRef, useState } from "react";

import {
    AUTO_POPUP_PRIORITY,
    useAutoPopup,
} from "@/components/common/AutoPopupProvider";
import { PanelIcon } from "@/components/ui/PanelIcon";
import Button from "@/components/ui/Button";
import Badge from "@/components/ui/Badge";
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
    reminderKind: "pix" | "card";
};

type ExpiringAddonPayload = {
    notices?: ExpiringAddonNotice[];
    usedFeatures?: string[];
    error?: string;
};

function saoPauloDateKey(): string {
    const parts = new Intl.DateTimeFormat("en", {
        timeZone: "America/Sao_Paulo",
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
    }).formatToParts(new Date());
    const value = (type: Intl.DateTimeFormatPartTypes) =>
        parts.find((part) => part.type === type)?.value || "";
    return `${value("year")}-${value("month")}-${value("day")}`;
}

export default function AddonExpiryPopup() {
    const restaurantId = useCreationStore((state) => state.restaurantId);
    const [notices, setNotices] = useState<ExpiringAddonNotice[]>([]);
    const [eligible, setEligible] = useState(false);
    const [usedFeatures, setUsedFeatures] = useState<string[]>([]);
    const markedShownRef = useRef(false);
    const dateKey = useMemo(() => saoPauloDateKey(), []);

    useEffect(() => {
        if (!restaurantId) return;

        let active = true;
        const cacheKey = `imenu:addon-expiry-check:v3:${restaurantId}:${dateKey}`;
        const shownKey = `imenu:addon-expiry-shown:${restaurantId}:${dateKey}`;

        const useNotices = (payload: ExpiringAddonPayload) => {
            if (!active) return;
            const items = Array.isArray(payload?.notices) ? payload.notices : [];
            setUsedFeatures(Array.isArray(payload?.usedFeatures) ? payload.usedFeatures : []);
            const eligibleItems = items.filter((item) => item.productKey !== "qr_code_mesa");
            setNotices(eligibleItems);

            let alreadyShown = false;
            try {
                alreadyShown = window.localStorage.getItem(shownKey) === "true";
            } catch {
                // Show normally when storage is unavailable.
            }
            setEligible(eligibleItems.length > 0 && !alreadyShown);
        };

        try {
            const cached = window.localStorage.getItem(cacheKey);
            if (cached !== null) {
                const parsed = JSON.parse(cached) as ExpiringAddonPayload;
                useNotices(parsed);
                return () => {
                    active = false;
                };
            }
        } catch {
            // Fall through to the authenticated check.
        }

        void (async () => {
            const {
                data: { session },
            } = await supabase.auth.getSession();
            if (!session?.access_token || !active) return;

            const response = await fetch(
                `/api/addons/expiring?restaurantId=${encodeURIComponent(
                    restaurantId
                )}`,
                {
                    headers: {
                        Authorization: `Bearer ${session.access_token}`,
                    },
                    cache: "no-store",
                }
            );
            if (!response.ok || !active) return;

            const payload = (await response.json()) as ExpiringAddonPayload;
            try {
                window.localStorage.setItem(cacheKey, JSON.stringify(payload));
            } catch {
                // The notice still works without the daily browser cache.
            }
            useNotices(payload);
        })();

        return () => {
            active = false;
        };
    }, [dateKey, restaurantId]);

    const popup = useAutoPopup({
        id: `addon-expiry:${restaurantId || "unknown"}:${dateKey}`,
        priority: AUTO_POPUP_PRIORITY.addonExpiry,
        enabled: eligible && notices.length > 0,
    });

    useEffect(() => {
        if (!popup.open || !restaurantId || markedShownRef.current) return;
        markedShownRef.current = true;
        try {
            window.localStorage.setItem(
                `imenu:addon-expiry-shown:${restaurantId}:${dateKey}`,
                "true"
            );
        } catch {
            // Current display still counts even without persistence.
        }
    }, [dateKey, popup.open, restaurantId]);

    const close = () => {
        popup.dismiss();
        setEligible(false);
    };

    const single = notices.length === 1;
    const canceledCard = notices.some((notice) => notice.reminderKind === "card");
    const prepaidPix = notices.some((notice) => notice.reminderKind === "pix");
    const { benefits, bonuses } = getIMenuPlusExpiryFeatures();
    const renew = () => {
        close();
        window.location.assign(prepaidPix ? "/painel/planos?checkout=renew" : "/painel/planos");
    };

    const hasPlus = notices.some((notice) => notice.productKey === "ia_plus");

    return (
        <Modal
            height={720}
            open={popup.open}
            onClose={close}
            className="!max-w-[640px] !overflow-hidden"
            bodyClassName="flex min-h-0 flex-1 flex-col !h-auto !overflow-hidden"
            showCloseButton
        >
            <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
                <header className="bg-gradient-to-br from-[#fff1ea] to-white px-6 pb-6 pt-7 sm:px-8 sm:pt-8">
                    {hasPlus ? (
                        <Image src="/logos/PlusCombinationMarkLogo_Brand.png" alt="iMenu Plus" width={140} height={42} className="mb-5 h-7 w-auto object-contain" />
                    ) : (
                        <div className="mb-4 flex size-10 items-center justify-center rounded-full bg-brand/10 text-brand panel-accent">
                            <PanelIcon icon={TriangleAlert} className="text-xl" aria-hidden="true" />
                        </div>
                    )}
                    <h2 className="!pr-0 text-2xl panel-type-2xl font-bold panel-weight-medium leading-tight text-gray-900 panel-text-primary">
                        {single
                            ? `Seu ${notices[0]?.productName} vence hoje`
                            : `${notices.length} adicionais vencem hoje`}
                    </h2>
                    <p className="mt-2 text-sm panel-type-sm leading-6 text-gray-600 panel-text-secondary">
                        {canceledCard && !prepaidPix
                            ? "Sua assinatura foi cancelada. Renove para continuar usando seus recursos."
                            : "O Pix não renova automaticamente. Renove hoje para manter seus benefícios."}
                    </p>
                </header>

                {!single && (
                    <div className="space-y-2 px-6 pt-5 sm:px-8">
                        {notices.map((notice) => (
                            <p key={notice.addonId} className="text-sm panel-type-sm font-medium text-gray-800 panel-text-primary">
                                {notice.productName}
                            </p>
                        ))}
                    </div>
                )}

                {hasPlus && (
                    <section className="px-6 pb-6 pt-2 sm:px-8" aria-label="Benefícios do Plus que serão perdidos">
                        <h3 className="mb-5 text-base panel-type-base font-semibold panel-weight-medium text-gray-900 panel-text-primary">
                            Sem renovar, você perde:
                        </h3>
                        <div className="grid gap-5 sm:grid-cols-2 sm:gap-7">
                            <div>
                                <p className="mb-3 text-xs panel-type-xs font-semibold text-gray-500 panel-text-secondary">{benefits.length} Recursos principais</p>
                                <ul className="grid gap-3 text-sm panel-type-sm leading-5 text-gray-800 panel-text-primary">
                                    {benefits.map(({ id, title, icon: Icon }) => (
                                        <li key={id} className="flex items-start gap-3">
                                            <Icon size={18} strokeWidth={1.8} className="mt-0.5 shrink-0 text-brand panel-accent" aria-hidden="true" />
                                            <span className="min-w-0 flex-1">
                                                {title}
                                                {usedFeatures.includes(id) && (
                                                    <Badge variant="success" className="ml-2 whitespace-nowrap">Usando</Badge>
                                                )}
                                            </span>
                                        </li>
                                    ))}
                                </ul>
                            </div>
                            <div className="border-t border-gray-200 panel-border-standard pt-4 sm:border-l sm:border-t-0 sm:pl-6 sm:pt-0">
                                <p className="mb-3 text-xs panel-type-xs font-semibold text-gray-500 panel-text-secondary">{bonuses.length} Bônus inclusos</p>
                                <ul className="grid gap-3 text-sm panel-type-sm leading-5 text-gray-800 panel-text-primary">
                                    {bonuses.map(({ id, title, icon: Icon }) => (
                                        <li key={id} className="flex items-start gap-3">
                                            <Icon size={18} strokeWidth={1.8} className="mt-0.5 shrink-0 text-gray-500 panel-text-secondary" aria-hidden="true" />
                                            <span className="min-w-0 flex-1">
                                                {title}
                                                {usedFeatures.includes(id) && (
                                                    <Badge variant="success" className="ml-2 whitespace-nowrap">Usando</Badge>
                                                )}
                                            </span>
                                        </li>
                                    ))}
                                </ul>
                            </div>
                        </div>
                    </section>
                )}
            </div>
            <footer className="flex shrink-0 flex-col gap-3 border-t border-gray-100 panel-border-standard bg-white px-6 py-4 sm:flex-row sm:items-center sm:justify-end sm:px-8">
                <Button type="button" variant="secondary" className="order-2 w-full sm:order-1 sm:w-auto sm:min-w-32" onClick={close}>
                    Agora não
                </Button>
                <Button type="button" className="order-1 w-full sm:order-2 sm:w-auto sm:min-w-56" onClick={renew} rightIcon={<ArrowRight size={16} aria-hidden="true" />}>
                    {hasPlus ? "Renovar iMenu Plus" : "Gerenciar pagamentos"}
                </Button>
            </footer>
        </Modal>
    );
}
