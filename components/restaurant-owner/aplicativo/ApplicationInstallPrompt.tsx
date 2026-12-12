"use client";

import { useEffect, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import { PanelIcon } from "@/components/ui/PanelIcon";

import {
    AUTO_POPUP_PRIORITY,
    useAutoPopup,
} from "@/components/common/AutoPopupProvider";
import Button from "@/components/ui/Button";
import Modal, { useModalExitSnapshot } from "@/components/ui/Modal";
import ShareMenuModal from "@/components/restaurant-owner/ShareMenuModal";
import { supabase } from "@/lib/database/supabaseClient";
import { Bell as LucideBell } from "lucide-react";

const MOBILE_MEDIA_QUERY = "(max-width: 767px)";
const DISMISSED_AT_KEY = "imenu:application-promo-dismissed-at:v1";
const DISMISS_FOR_MS = 30 * 24 * 60 * 60 * 1000;
const OPEN_DELAY_MS = 1200;

function isStandaloneMode() {
    return (
        window.matchMedia("(display-mode: standalone)").matches ||
        Boolean((window.navigator as Navigator & { standalone?: boolean }).standalone)
    );
}

function wasRecentlyDismissed() {
    try {
        const dismissedAt = Number(window.localStorage.getItem(DISMISSED_AT_KEY));
        return (
            Number.isFinite(dismissedAt) &&
            dismissedAt > 0 &&
            Date.now() - dismissedAt < DISMISS_FOR_MS
        );
    } catch {
        return false;
    }
}

function rememberDismissal() {
    try {
        window.localStorage.setItem(DISMISSED_AT_KEY, String(Date.now()));
    } catch {
        // The popup can still be closed if storage is unavailable.
    }
}

export default function ApplicationInstallPrompt() {
    const pathname = usePathname();
    const router = useRouter();
    const [appEligible, setAppEligible] = useState(false);
    const [onboardingMenuIdentifier, setOnboardingMenuIdentifier] = useState<
        string | null
    >(null);

    const displayedMenuIdentifier = useModalExitSnapshot(Boolean(onboardingMenuIdentifier), onboardingMenuIdentifier);
    const onboardingPopup = useAutoPopup({
        id: `onboarding-welcome:${onboardingMenuIdentifier || "none"}`,
        priority: AUTO_POPUP_PRIORITY.onboarding,
        enabled: Boolean(onboardingMenuIdentifier),
        // Registration welcome must still open after the higher-priority payment modal reloads.
        bypassSessionLimit: true,
    });
    const applicationPopup = useAutoPopup({
        id: "application-install",
        priority: AUTO_POPUP_PRIORITY.promotion,
        enabled: appEligible && !onboardingMenuIdentifier,
    });

    useEffect(() => {
        const searchParams = new URLSearchParams(window.location.search);
        const onboardingMenu =
            searchParams.get("onboarding") === "complete"
                ? searchParams.get("menu")
                : null;

        if (onboardingMenu) {
            setOnboardingMenuIdentifier(onboardingMenu);
            setAppEligible(false);
            return;
        }

        setOnboardingMenuIdentifier(null);

        if (
            pathname === "/painel/aplicativo" ||
            pathname?.startsWith("/painel/configuracoes/nova-senha")
        ) {
            setAppEligible(false);
            return;
        }

        const mediaQuery = window.matchMedia(MOBILE_MEDIA_QUERY);
        if (
            !mediaQuery.matches ||
            isStandaloneMode() ||
            wasRecentlyDismissed()
        ) {
            setAppEligible(false);
            return;
        }

        let active = true;
        let timer = 0;

        void supabase.auth.getSession().then(({ data }) => {
            if (!active || !data.session) return;
            timer = window.setTimeout(() => {
                if (
                    active &&
                    mediaQuery.matches &&
                    !isStandaloneMode() &&
                    !wasRecentlyDismissed()
                ) {
                    setAppEligible(true);
                }
            }, OPEN_DELAY_MS);
        });

        const handleInstalled = () => {
            rememberDismissal();
            setAppEligible(false);
        };
        const handleViewportChange = () => {
            if (!mediaQuery.matches || isStandaloneMode()) setAppEligible(false);
        };

        window.addEventListener("appinstalled", handleInstalled);
        mediaQuery.addEventListener("change", handleViewportChange);

        return () => {
            active = false;
            if (timer) window.clearTimeout(timer);
            window.removeEventListener("appinstalled", handleInstalled);
            mediaQuery.removeEventListener("change", handleViewportChange);
        };
    }, [pathname]);

    const close = () => {
        rememberDismissal();
        applicationPopup.dismiss();
        setAppEligible(false);
    };

    const closeOnboardingWelcome = () => {
        onboardingPopup.dismiss();
        setOnboardingMenuIdentifier(null);

        const url = new URL(window.location.href);
        url.searchParams.delete("onboarding");
        url.searchParams.delete("menu");
        window.history.replaceState(
            window.history.state,
            "",
            `${url.pathname}${url.search}${url.hash}`
        );
    };

    return (
        <>
            {displayedMenuIdentifier && (
                <ShareMenuModal
                    isOpen={Boolean(onboardingMenuIdentifier) && onboardingPopup.open}
                    onClose={closeOnboardingWelcome}
                    restaurantId={displayedMenuIdentifier}
                    variant="welcome"
                />
            )}

            <Modal
                height={500}
                open={applicationPopup.open}
                onClose={close}
                showCloseButton
                className="max-w-sm"
            >
                <div className="p-6 pt-10 text-center">
                    <video
                        src="/images/CellphoneVideo.webm"
                        autoPlay
                        loop
                        muted
                        playsInline
                        aria-hidden="true"
                        className="mx-auto h-[26dvh] max-h-56 w-full object-contain"
                    />
                    <h2 className="mt-4 text-2xl panel-type-2xl font-bold panel-weight-medium text-gray-900 panel-text-primary">
                        Tenha o app do iMenu!
                    </h2>
                    <p className="mt-3 text-sm panel-type-sm leading-6 text-gray-600 panel-text-secondary">
                        Acesse seu painel direto da tela inicial do celular.
                    </p>
                    <div className="mt-4 inline-flex items-center justify-center gap-2 rounded-full bg-brand/10 px-4 py-2 text-sm panel-type-sm font-semibold panel-weight-medium text-brand panel-accent">
                        <PanelIcon
                            icon={LucideBell}
                            className="shrink-0"
                            aria-hidden="true"
                        />
                        <span>Notificações de novos pedidos</span>
                    </div>
                    <Button
                        type="button"
                        className="mt-6 w-full"
                        onClick={() => {
                            close();
                            router.push("/painel/aplicativo");
                        }}
                    >
                        Ir para Aplicativo
                    </Button>
                </div>
            </Modal>
        </>
    );
}
