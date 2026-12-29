"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import dynamic from "next/dynamic";
import { PageLoader } from "@/components/ui/Loader";
import { ExternalLink } from "lucide-react";
import { PanelIcon } from "@/components/ui/PanelIcon";
import LandingDemoFailure from "./LandingDemoFailure";
import styles from "./LandingRevamp.module.css";

const PublicWhatsAppDemo = dynamic(() => import("./PublicWhatsAppDemo"), { loading: () => <PageLoader /> });

export default function DemoSurface({ children }: { children: ReactNode }) {
    const ref = useRef<HTMLDivElement>(null);
    const [ready, setReady] = useState(false);

    useEffect(() => {
        if (!ref.current || !("IntersectionObserver" in window)) {
            setReady(true);
            return;
        }
        const observer = new IntersectionObserver(([entry]) => {
            if (!entry.isIntersecting) return;
            setReady(true);
            observer.disconnect();
        }, { rootMargin: "360px" });
        observer.observe(ref.current);
        return () => observer.disconnect();
    }, []);

    return <div ref={ref} className={styles.surface}>
        {ready ? children : <PageLoader />}
    </div>;
}

type MenuStatus = "loading" | "ready" | "failed";

function MenuDemo({ src }: { src: string }) {
    const [status, setStatus] = useState<MenuStatus>("loading");
    const frame = useRef<HTMLIFrameElement>(null);
    useEffect(() => {
        if (status !== "loading") return;
        // Images and third-party scripts can delay iframe load long after the menu is usable.
        const check = window.setInterval(() => {
            const doc = frame.current?.contentDocument;
            if (!doc || doc.readyState === "loading" || doc.URL === "about:blank") return;
            if (!doc.querySelector("[data-loyalty-history-enabled]")) {
                setStatus("failed");
                return;
            }
            // The item modal locks scrolling. Keep the embedded menu the same width in both states.
            const style = doc.createElement("style");
            style.textContent = "html { scrollbar-width: none } html::-webkit-scrollbar { display: none }";
            doc.head.appendChild(style);
            setStatus("ready");
        }, 200);
        const timer = window.setTimeout(() => setStatus("failed"), 15000);
        return () => { window.clearInterval(check); window.clearTimeout(timer); };
    }, [status]);
    return (
        <div className="relative flex min-h-0 flex-1 items-center justify-center overflow-hidden rounded-lg border border-[var(--panel-border)]">
            {status === "failed" ? <LandingDemoFailure message="Não foi possível abrir o cardápio aqui." onRetry={() => setStatus("loading")}>
                <a href={src} target="_blank" rel="noopener" className="inline-flex min-h-10 items-center gap-1.5 rounded text-sm font-medium text-brand hover:text-[#c43700] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand">
                    Abrir em outra aba <PanelIcon icon={ExternalLink} iconSize={14} />
                </a>
            </LandingDemoFailure> : <>
                {status === "loading" && <PageLoader />}
                <iframe ref={frame} src={src} title="Cardápio da Pizzaria La Grucia"
                    className={"absolute inset-0 h-full w-full " + (status === "loading" ? "invisible" : "")}
                    onError={() => setStatus("failed")}
                    onLoad={event => { if (!event.currentTarget.contentDocument) setStatus("failed"); }} />
            </>}
        </div>
    );
}

export function MenuDemoSurface({ src }: { src: string }) {
    return <DemoSurface><MenuDemo src={src} /></DemoSurface>;
}

export function WhatsAppDemoSurface() {
    return <DemoSurface><PublicWhatsAppDemo suggestMessages /></DemoSurface>;
}
