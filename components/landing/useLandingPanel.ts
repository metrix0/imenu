"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";

const PANEL_LOGIN_CLICK_COUNT_KEY = "imenu:landing-panel-login-clicks";
const PANEL_AUTO_REDIRECT_KEY = "imenu:landing-panel-auto-redirect";
const PANEL_PROMPT_DISMISSED_KEY = "imenu:landing-panel-prompt-dismissed";
const PANEL_PROMPT_CLICK_THRESHOLD = 2;

export default function useLandingPanel() {
    const router = useRouter();
    const [showPanelShortcutPrompt, setShowPanelShortcutPrompt] = useState(false);

    useEffect(() => {
        try {
            if (new URLSearchParams(window.location.search).get("testar-robo") === "1") return;
            if (window.localStorage.getItem(PANEL_AUTO_REDIRECT_KEY) === "true") {
                router.replace("/painel");
                return;
            }

            const clickCount = Number.parseInt(
                window.localStorage.getItem(PANEL_LOGIN_CLICK_COUNT_KEY) || "0",
                10
            );
            const dismissed =
                window.localStorage.getItem(PANEL_PROMPT_DISMISSED_KEY) === "true";

            if (clickCount >= PANEL_PROMPT_CLICK_THRESHOLD && !dismissed) {
                setShowPanelShortcutPrompt(true);
            }
        } catch {
            // Browser storage can be unavailable; normal landing behavior still works.
        }
    }, [router]);

    const handlePanelLogin = () => {
        try {
            const currentCount = Number.parseInt(
                window.localStorage.getItem(PANEL_LOGIN_CLICK_COUNT_KEY) || "0",
                10
            );
            window.localStorage.setItem(
                PANEL_LOGIN_CLICK_COUNT_KEY,
                String(Number.isFinite(currentCount) ? currentCount + 1 : 1)
            );
        } catch {
            // Browser storage can be unavailable; navigation should still work.
        }

        router.push("/painel");
    };

    const handleEnablePanelShortcut = () => {
        try {
            window.localStorage.setItem(PANEL_AUTO_REDIRECT_KEY, "true");
        } catch {
            // Browser storage can be unavailable; continue to the panel anyway.
        }

        setShowPanelShortcutPrompt(false);
        router.push("/painel");
    };

    const handleDismissPanelShortcut = () => {
        try {
            window.localStorage.setItem(PANEL_PROMPT_DISMISSED_KEY, "true");
        } catch {
            // Browser storage can be unavailable; closing the prompt still works.
        }

        setShowPanelShortcutPrompt(false);
    };

    return { showPanelShortcutPrompt, handlePanelLogin, handleEnablePanelShortcut, handleDismissPanelShortcut };
}
