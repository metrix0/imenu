"use client";

import { useEffect, useMemo, useRef, useState } from "react";

import {
    AUTO_POPUP_PRIORITY,
    useAutoPopup,
} from "@/components/common/AutoPopupProvider";
import { PanelIcon } from "@/components/ui/PanelIcon";
import Button from "@/components/ui/Button";
import Modal from "@/components/ui/Modal";
import { supabase } from "@/lib/database/supabaseClient";
import { useCreationStore } from "@/lib/stores/restaurant-owner/creationStore";
import { getIMenuPlusExpiryFeatures } from "@/lib/addons/products";
import Image from "next/image";
import { TriangleAlert } from "lucide-react";

type ExpiringAddonNotice = {
    addonId: string;
    productKey: string;
    productName: string;
    expiresAt: string;
    reminderKind: "pix" | "card";
};

type ExpiringAddonPayload = {
    notices?: ExpiringAddonNotice[];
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
    const markedShownRef = useRef(false);
    const dateKey = useMemo(() => saoPauloDateKey(), []);

    useEffect(() => {
        if (!restaurantId) return;

        let active = true;
        const cacheKey = `imenu:addon-expiry-check:v2:${restaurantId}:${dateKey}`;
        const shownKey = `imenu:addon-expiry-shown:${restaurantId}:${dateKey}`;

        const useNotices = (items: ExpiringAddonNotice[]) => {
            if (!active) return;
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
                const parsed = JSON.parse(cached) as ExpiringAddonNotice[];
                useNotices(Array.isArray(parsed) ? parsed : []);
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
            const items = Array.isArray(payload.notices) ? payload.notices : [];

            try {
                window.localStorage.setItem(cacheKey, JSON.stringify(items));
            } catch {
                // The notice still works without the daily browser cache.
            }
            useNotices(items);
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
            height={700}
            open={popup.open}
            onClose={close}
            className="max-w-lg !overflow-hidden"
            bodyClassName="flex min-h-0 flex-1 flex-col !h-auto !overflow-hidden"
            showCloseButton
        >
            <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 pb-3 pt-5 text-center sm:px-7">
                {hasPlus ? (
                    <Image src="/logos/PlusCombinationMarkLogo_Brand.png" alt="iMenu Plus" width={140} height={42} className="mx-auto h-8 w-auto object-contain" />
                ) : (
                    <div className="mx-auto flex size-10 items-center justify-center rounded-full bg-brand/10 text-brand panel-accent">
                        <PanelIcon icon={TriangleAlert} className="text-xl" aria-hidden="true" />
                    </div>
                )}
                <h2 className="mt-3 !pr-0 text-xl panel-type-xl font-bold panel-weight-medium text-gray-900 panel-text-primary">
                    {single
                        ? `Seu ${notices[0]?.productName} vence hoje`
                        : `${notices.length} adicionais vencem hoje`}
                </h2>
                <p className="mt-2 text-sm panel-type-sm leading-5 text-gray-600 panel-text-secondary">
                    {canceledCard && !prepaidPix
                        ? "Sua assinatura foi cancelada. Renove hoje para manter seu acesso."
                        : "O Pix não renova automaticamente. Renove hoje para manter seu acesso."}
                </p>

                {!single && (
                    <div className="mt-4 space-y-2 rounded-xl panel-radius-card border panel-control-border border-gray-100 panel-border-standard bg-gray-50 panel-bg-canvas p-3 text-left">
                        {notices.map((notice) => (
                            <div key={notice.addonId} className="text-sm panel-type-sm font-medium text-gray-800 panel-text-primary">
                                {notice.productName}
                            </div>
                        ))}
                    </div>
                )}

                {hasPlus && (
                    <section className="mt-3 rounded-[10px] border panel-control-border border-gray-200 panel-border-standard bg-gray-50 panel-bg-canvas p-3 text-left" aria-label="Benefícios do Plus que serão perdidos">
                        <h3 className="text-sm panel-type-sm font-semibold panel-weight-medium text-gray-900 panel-text-primary">
                            Sem renovar, você perde:
                        </h3>
                        <ul className="mt-2 space-y-1 text-sm panel-type-sm text-gray-700 panel-text-primary">
                            {benefits.map(({ id, title, icon: Icon }) => (
                                <li key={id} className="flex items-start gap-2">
                                    <Icon size={16} className="mt-0.5 shrink-0 text-brand panel-accent" aria-hidden="true" />
                                    <span>{title}</span>
                                </li>
                            ))}
                        </ul>
                        <p className="mt-2 border-t border-gray-200 panel-border-standard pt-2 text-xs panel-type-xs font-semibold text-gray-600 panel-text-secondary">
                            +{bonuses.length} bônus
                        </p>
                        <ul className="mt-1 grid grid-cols-1 gap-x-3 gap-y-1 text-xs panel-type-xs leading-5 text-gray-600 panel-text-secondary min-[420px]:grid-cols-2">
                            {bonuses.map(({ id, title }) => (
                                <li key={id} className="flex items-start gap-2">
                                    <span className="text-brand panel-accent" aria-hidden="true">•</span>
                                    <span>{title}</span>
                                </li>
                            ))}
                        </ul>
                    </section>
                )}

            </div>
            <div className="flex shrink-0 flex-col gap-2 border-t border-gray-100 panel-border-standard bg-white px-5 py-3 sm:flex-row-reverse sm:px-7">
                <Button type="button" className="w-full sm:flex-1" onClick={renew}>
                    {hasPlus ? "Renovar iMenu Plus" : "Gerenciar pagamentos"}
                </Button>
                <Button type="button" variant="secondary" className="w-full sm:w-auto" onClick={close}>
                    Agora não
                </Button>
            </div>
        </Modal>
    );
}
